// Acesso (ADR 0002, seções 3.1 a 3.3): tela de entrada, tela "sem acesso" e Sair. Sem sessão, só esta área aparece: a casca, o menu,
// a barra e os estudos nem são carregados (main.js só liga o aplicativo depois do aviso "ok"). Mensagens de erro são genéricas: não
// dizem se o e-mail existe. Dados só entram no DOM por textContent (dom.js).
//
// A sessão vem da camada de dados (dados/sessao.js) por um objeto com esta forma, registrado em `definirSessao`:
//   observar(fn)   fn({ situacao: 'sem_login' | 'sem_acesso' | 'ok' | 'erro', perfil?: 'editor'|'leitor', rotulo?: string }); chamada a cada mudança
//   entrar(email, senha) -> { ok: true } | { ok: false, codigo }      (codigos de dados/autenticacao.js: credenciais, muitas_tentativas, rede, ...)
//   redefinirSenha(email) -> { ok: true } | { ok: false, codigo }
//   sair() -> Promise<void>                                            (encerra a sessão da aba)
import { criar, esvaziar } from './dom.js';
import { faixa } from './componentes.js';
import { estado } from './estado.js';
import { definirPerfil } from './perfil.js';

let sessao = null;
export function definirSessao(obj) { sessao = obj; }

export const MENSAGENS = {
  credenciais: 'E-mail ou senha incorretos. Se esqueceu a senha, use "Esqueci a senha".',
  muitas: 'Muitas tentativas. Aguarde alguns minutos e tente de novo.',
  rede: 'Sem conexão com o serviço de login. Confira a internet e tente de novo.',
  generica: 'Não foi possível entrar agora. Tente de novo em instantes. Se continuar, avise o responsável.',
  emailInvalido: 'Digite um e-mail válido.',
  faltaEmail: 'Digite o seu e-mail para receber o link.',
  faltaCampos: 'Digite o e-mail e a senha.',
  link: 'Se o e-mail estiver cadastrado, você receberá um link para criar uma nova senha. Se não chegar em alguns minutos, olhe a caixa de spam.',
  semAcesso: 'Sua conta não tem acesso. Peça ao responsável.',
};

/** Código do Firebase Auth -> mensagem ao usuário. Não distingue "e-mail não existe" de "senha errada" (evita descobrir contas). */
export function mensagemDeLogin(codigo) {
  switch (codigo) {
    case 'muitas_tentativas': case 'auth/too-many-requests': return MENSAGENS.muitas;
    case 'rede': case 'auth/network-request-failed': return MENSAGENS.rede;
    case 'entrada_invalida': return MENSAGENS.faltaCampos;
    case 'credenciais': case 'auth/invalid-credential': case 'auth/wrong-password': case 'auth/user-not-found': case 'auth/invalid-email':
    case 'auth/user-disabled': case 'auth/missing-password': case 'auth/invalid-login-credentials':
      return MENSAGENS.credenciais;
    default: return MENSAGENS.generica;
  }
}

/** Mensagem do "Esqueci a senha": a mesma haja ou não conta; só limite de envios e falta de rede são ditos. */
export function mensagemDeRedefinicao(resultado) {
  if (resultado?.ok) return { tipo: 'ok', texto: MENSAGENS.link };
  if (['muitas_tentativas', 'auth/too-many-requests'].includes(resultado?.codigo)) return { tipo: 'erro', texto: MENSAGENS.muitas };
  if (['rede', 'auth/network-request-failed'].includes(resultado?.codigo)) return { tipo: 'erro', texto: MENSAGENS.rede };
  if (resultado?.codigo === 'entrada_invalida') return { tipo: 'erro', texto: MENSAGENS.emailInvalido };
  return { tipo: 'ok', texto: MENSAGENS.link };
}

function campoTexto({ nome, rotulo, tipo, autocomplete }) {
  const id = `login-${nome}`;
  const entrada = criar('input', { id: `login-${nome}`, type: tipo, autocomplete, 'aria-required': 'true', name: nome });
  entrada.spellcheck = false;
  return { entrada, no: criar('div', { class: 'campo' }, criar('label', { for: id }, rotulo), entrada) };
}

/** Tela de entrada. `aoEntrar(email, senha)` e `aoRedefinir(email)` devolvem os resultados de `sessao`. */
export function desenharEntrada(area, { aoEntrar, aoRedefinir }) {
  esvaziar(area);
  const email = campoTexto({ nome: 'email', rotulo: 'E-mail', tipo: 'email', autocomplete: 'username' });
  const senha = campoTexto({ nome: 'senha', rotulo: 'Senha', tipo: 'password', autocomplete: 'current-password' });
  // Duas regiões vivas fixas, criadas vazias e preenchidas depois: só assim o leitor de tela anuncia o texto (revisão visual M2).
  const regiaoStatus = criar('div', { id: 'login-status', role: 'status', 'aria-live': 'polite', 'aria-atomic': 'true' });
  const regiaoAlerta = criar('div', { id: 'login-alerta', role: 'alert', 'aria-atomic': 'true' });
  const aviso = criar('div', { class: 'acesso-aviso', id: 'login-aviso' }, regiaoStatus, regiaoAlerta);
  const entrar = criar('button', { type: 'submit', class: 'btn btn-prim', id: 'btn-entrar' }, 'Entrar');
  const esqueci = criar('button', { type: 'button', class: 'btn btn-fant', id: 'btn-esqueci-senha' }, 'Esqueci a senha');
  const form = criar('form', { id: 'form-login', class: 'acesso-form', 'aria-labelledby': 'acesso-titulo' }, email.no, senha.no,
    criar('div', { class: 'acoes' }, entrar, esqueci), aviso);
  area.append(criar('div', { class: 'acesso-cartao cartao' },
    criar('h1', { id: 'acesso-titulo', class: 'titulo-tela', tabindex: '-1' }, 'Entrar'),
    criar('p', { class: 'muted' }, 'Use o e-mail e a senha que o responsável criou para você.'), form));

  const mostrar = (tipo, texto) => {
    esvaziar(regiaoStatus);
    esvaziar(regiaoAlerta);
    if (!texto) return;
    const f = faixa(tipo === 'erro' ? 'erro' : 'info', texto);
    f.removeAttribute('role'); // o papel está na região viva, não na faixa (sem anunciar duas vezes)
    (tipo === 'erro' ? regiaoAlerta : regiaoStatus).append(f);
  };
  const ocupar = (v) => { entrar.disabled = v; esqueci.disabled = v; if (v) form.setAttribute('aria-busy', 'true'); else form.removeAttribute('aria-busy'); };

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const e1 = email.entrada.value.trim();
    const s1 = senha.entrada.value;
    if (!e1 || !s1) { mostrar('erro', MENSAGENS.faltaCampos); (e1 ? senha : email).entrada.focus(); return; }
    ocupar(true);
    mostrar('info', 'Entrando…');
    let r;
    try { r = await aoEntrar(e1, s1); } catch { r = { ok: false, codigo: 'erro' }; }
    senha.entrada.value = '';
    if (r.ok) return; // a tela troca sozinha quando a sessão avisar
    ocupar(false);
    mostrar('erro', mensagemDeLogin(r.codigo));
    senha.entrada.focus();
  });
  esqueci.addEventListener('click', async () => {
    const e1 = email.entrada.value.trim();
    if (!e1) { mostrar('erro', MENSAGENS.faltaEmail); email.entrada.focus(); return; }
    ocupar(true);
    let r;
    try { r = await aoRedefinir(e1); } catch { r = { ok: false, codigo: 'erro' }; }
    ocupar(false);
    esqueci.focus(); // o botão foi desabilitado enquanto enviava: o foco volta a ele (revisão visual M3)
    const m = mensagemDeRedefinicao(r);
    mostrar(m.tipo, m.texto);
  });
  return { foco: () => email.entrada.focus() };
}

/** Tela de conta sem perfil: não lê nada; só deixa sair. */
export function desenharSemAcesso(area, { aoSair }) {
  esvaziar(area);
  const sair = criar('button', { type: 'button', class: 'btn btn-prim', id: 'btn-sair-sem-acesso' }, 'Sair');
  sair.addEventListener('click', () => aoSair());
  area.append(criar('div', { class: 'acesso-cartao cartao' },
    criar('h1', { id: 'acesso-titulo', class: 'titulo-tela', tabindex: '-1' }, 'Sem acesso'),
    criar('p', { id: 'sem-acesso-texto' }, MENSAGENS.semAcesso),
    criar('p', { class: 'muted' }, 'Depois de liberado, entre de novo.'),
    criar('div', { class: 'acoes' }, sair)));
  return { foco: () => area.querySelector('#acesso-titulo')?.focus() };
}

function desenharAviso(area, titulo, texto, botoes = [], papel = 'status') {
  esvaziar(area);
  area.append(criar('div', { class: 'acesso-cartao cartao' },
    criar('h1', { id: 'acesso-titulo', class: 'titulo-tela', tabindex: '-1' }, titulo),
    criar('p', { role: papel }, texto), botoes.length ? criar('div', { class: 'acoes' }, botoes) : null));
}

/** Sair: encerra a sessão e recarrega a página, para limpar estudo, base e resultados da memória (ADR 0002, 3.3). */
export async function sairDaConta(janela = window) {
  try { await sessao?.sair(); } catch { /* recarregar mesmo assim */ }
  janela.location.hash = '';
  janela.location.reload();
}

/**
 * Liga o acesso: mostra a tela certa para cada situação da sessão e chama `aoPronto({ perfil, rotulo })` uma vez, quando há perfil.
 * Se a sessão acabar depois disso (por exemplo, a conta foi desativada), recarrega a página.
 */
export function iniciarAcesso({ raiz = document, janela = window, aoPronto }) {
  const area = raiz.getElementById('acesso');
  let pronto = false;
  const exibir = (nome) => raiz.body.classList.toggle('sem-sessao', nome !== 'ok');
  raiz.body.dataset.sessao = 'carregando';
  desenharAviso(area, 'Entrar', 'Verificando o seu acesso…');
  sessao.observar((s) => {
    if (pronto) { if (s.situacao !== 'ok') janela.location.reload(); return; }
    raiz.body.dataset.sessao = { sem_login: 'anonimo', carregando: 'carregando', erro: 'erro' }[s.situacao] ?? 'logado';
    let ligacao = null;
    if (s.situacao === 'carregando') return;
    if (s.situacao === 'ok') {
      pronto = true;
      definirPerfil(s.perfil, s.rotulo);
      estado.sessao = { estado: 'logado', perfil: s.perfil, rotulo: s.rotulo ?? null };
      esvaziar(area);
      exibir('ok');
      // o formulário saiu da página: o foco volta ao começo, para o primeiro Tab ir para "Ir para o conteúdo"
      raiz.body.setAttribute('tabindex', '-1');
      raiz.body.focus({ preventScroll: true });
      raiz.body.removeAttribute('tabindex');
      aoPronto({ perfil: s.perfil, rotulo: s.rotulo ?? null });
      return;
    }
    exibir(s.situacao);
    if (s.situacao === 'sem_acesso') ligacao = desenharSemAcesso(area, { aoSair: () => sairDaConta(janela) });
    else if (s.situacao === 'erro') {
      const de_novo = criar('button', { type: 'button', class: 'btn btn-prim', id: 'btn-acesso-de-novo' }, 'Tentar de novo');
      de_novo.addEventListener('click', () => janela.location.reload());
      desenharAviso(area, 'Não foi possível verificar o acesso', s.mensagem ?? 'O serviço não respondeu. Confira a internet e tente de novo.', [de_novo], 'alert');
    } else {
      ligacao = desenharEntrada(area, { aoEntrar: (e, p) => sessao.entrar(e, p), aoRedefinir: (e) => sessao.redefinirSenha(e) });
    }
    (ligacao?.foco ?? (() => area.querySelector('#acesso-titulo')?.focus()))();
  });
}
