// Login por e-mail e senha (ADR 0002, 3.1 a 3.3). Única porta do Authentication: nenhuma outra parte do app importa
// vendor/firebase. initializeAuth com sessão por aba (só o token, na sessão da aba) e SEM resolvedor de popup: não usar
// getAuth(), que liga popup e as persistências de armazenamento local do navegador (parecer ADR 0002, ponto 3).
// Perfil: documento membros/{uid} = {papel: 'editor' | 'leitor', rotulo}, gravado só pelo console. Mensagens de erro são
// genéricas e nunca repetem o texto do SDK. Contrato para a tela: docs/adr/0002..., "Implementação (etapa 5, PR 1)".
import {
  browserSessionPersistence, connectAuthEmulator, initializeAuth, onAuthStateChanged, sendPasswordResetEmail,
  signInWithEmailAndPassword, signOut,
} from '../../vendor/firebase/13.0.0/firebase-auth.js';
import { obterApp, registrarEncerramento } from './app-firebase.js';
import { iniciar as iniciarBanco, lerMembro } from './firestore.js';
import {
  ErroSemPermissao, PERFIS, definirSessao, exigirEditor, perfilAtual, uidAtual, usuarioAtual,
} from './sessao-atual.js';

export { ErroSemPermissao, PERFIS, exigirEditor, perfilAtual, uidAtual, usuarioAtual };
export { ErroAmbienteLocal, ErroSemConfiguracao } from './app-firebase.js';

export const MENSAGENS = Object.freeze({
  credenciais: 'E-mail ou senha incorretos.',
  muitas_tentativas: 'Muitas tentativas. Aguarde alguns minutos.',
  rede: 'Sem conexão. Tente de novo.',
  entrada_invalida: 'Informe e-mail e senha.',
  desconhecido: 'Não foi possível entrar.',
  redefinicao: 'Se o e-mail estiver cadastrado, você receberá um link.',
});

const RE_EMAIL = /^[^\s@]+@[^\s@]+$/;

let auth = null;
let cancelarOuvinte = null;
let resolvida = false; // o estado inicial (usuário e perfil) já foi resolvido
let ordem = 0; // descarta respostas de perfil atrasadas (troca de usuário durante a leitura)
const ouvintes = new Set();

function notificar() {
  const s = usuarioAtual();
  for (const f of [...ouvintes]) {
    try { f(s); } catch { /* um ouvinte com defeito não derruba os outros */ }
  }
}

/** Lê membros/{uid}: perfil 'editor' | 'leitor' | 'sem_acesso'. Erro de rede não vira sem_acesso (lança). */
export async function lerPerfil(uid) {
  const m = await lerMembro(uid);
  if (m && (m.papel === PERFIS.EDITOR || m.papel === PERFIS.LEITOR)) {
    return { perfil: m.papel, rotulo: typeof m.rotulo === 'string' ? m.rotulo : null };
  }
  return { perfil: PERFIS.SEM_ACESSO, rotulo: null };
}

async function resolverUsuario(user) {
  const minha = ++ordem;
  if (!user) { definirSessao(null); resolvida = true; notificar(); return; }
  let s;
  try {
    const p = await lerPerfil(user.uid);
    s = { uid: user.uid, perfil: p.perfil, rotulo: p.rotulo, perfil_erro: false };
  } catch {
    s = { uid: user.uid, perfil: null, rotulo: null, perfil_erro: true };
  }
  if (minha !== ordem) return;
  definirSessao(s);
  resolvida = true;
  notificar();
}

/**
 * Inicia o Authentication (idempotente). Com ?emulador=host:porta liga também o emulador de Auth (127.0.0.1:9099, ou
 * ?emulador_auth=host:porta), só na máquina local. Lança ErroAmbienteLocal e ErroSemConfiguracao como o Firestore.
 */
export function iniciarSessao(localizacao = window.location) {
  const ctx = obterApp(localizacao);
  if (auth) return { emulador: ctx.emuladorAuth !== null };
  iniciarBanco(localizacao);
  auth = initializeAuth(ctx.app, { persistence: browserSessionPersistence });
  if (ctx.emuladorAuth) connectAuthEmulator(auth, `http://${ctx.emuladorAuth.host}:${ctx.emuladorAuth.porta}`, { disableWarnings: true });
  cancelarOuvinte = onAuthStateChanged(auth, (user) => { resolverUsuario(user); });
  return { emulador: ctx.emuladorAuth !== null };
}

registrarEncerramento(() => {
  if (cancelarOuvinte) cancelarOuvinte();
  cancelarOuvinte = null;
  auth = null;
  resolvida = false;
  ordem++;
  definirSessao(null);
  ouvintes.clear();
});

/** Chama `callback(sessao)` (sessao = null sem login) quando o estado inicial estiver resolvido e a cada mudança. Devolve o cancelamento. */
export function aoMudarSessao(callback) {
  ouvintes.add(callback);
  if (resolvida) queueMicrotask(() => { if (ouvintes.has(callback)) callback(usuarioAtual()); });
  return () => ouvintes.delete(callback);
}

function classificar(e) {
  const c = String(e?.code ?? '');
  if (c === 'auth/too-many-requests') return 'muitas_tentativas';
  if (c === 'auth/network-request-failed') return 'rede';
  if (['auth/invalid-credential', 'auth/wrong-password', 'auth/user-not-found', 'auth/invalid-email', 'auth/user-disabled', 'auth/invalid-login-credentials'].includes(c)) return 'credenciais';
  return 'desconhecido';
}

const falha = (codigo) => ({ ok: false, codigo, mensagem: MENSAGENS[codigo] });

function entradaOk(email, senha = 'x') {
  return typeof email === 'string' && email.length >= 3 && email.length <= 254 && RE_EMAIL.test(email.trim())
    && typeof senha === 'string' && senha.length >= 1 && senha.length <= 4096;
}

/** Entra com e-mail e senha. Aguarda o perfil. Nunca distingue e-mail inexistente de senha errada. */
export async function entrar(email, senha) {
  if (!entradaOk(email, senha)) return falha('entrada_invalida');
  if (!auth) iniciarSessao();
  try {
    const cred = await signInWithEmailAndPassword(auth, email.trim(), senha);
    await resolverUsuario(cred.user);
    const s = usuarioAtual();
    return s ? { ok: true, sessao: s } : falha('desconhecido');
  } catch (e) {
    return falha(classificar(e));
  }
}

/** Pede o e-mail de redefinição. Mesmo resultado para e-mail cadastrado ou não (sem enumeração). */
export async function esqueciASenha(email) {
  if (!entradaOk(email)) return falha('entrada_invalida');
  if (!auth) iniciarSessao();
  try {
    await sendPasswordResetEmail(auth, email.trim());
  } catch (e) {
    const codigo = classificar(e);
    if (codigo === 'muitas_tentativas' || codigo === 'rede') return falha(codigo);
    // e-mail inexistente, inválido para o servidor ou qualquer outro motivo: resposta igual à de sucesso
  }
  return { ok: true, mensagem: MENSAGENS.redefinicao };
}

/**
 * Sai e, por padrão, recarrega a página para limpar estudo, base, resultados e o cache em memória (S11).
 * `recarregar: false` nos testes.
 */
export async function sair({ recarregar = true } = {}) {
  ordem++;
  if (auth) await signOut(auth);
  definirSessao(null);
  notificar();
  if (recarregar && typeof window !== 'undefined' && window.location) window.location.reload();
}

/** Relê membros/{uid} (botão "tentar de novo" quando a verificação falhou por rede). */
export async function recarregarPerfil() {
  if (!auth?.currentUser) return usuarioAtual();
  await resolverUsuario(auth.currentUser);
  return usuarioAtual();
}
