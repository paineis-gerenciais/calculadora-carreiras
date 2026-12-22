// Liga o acesso (acesso.js) ao módulo de login da camada de dados (dados/autenticacao.js, ADR 0002, "Implementação", seção A).
// Carregado sob demanda, só aqui: o resto da interface não importa o Firebase.
import { classificarErro } from '../dados/erros.js';

/** Traduz a sessão do módulo de dados para a situação que a tela entende. */
export function situacaoDe(s) {
  if (!s) return { situacao: 'sem_login' };
  if (s.perfil_erro) return { situacao: 'erro' };
  if (s.perfil === 'editor' || s.perfil === 'leitor') return { situacao: 'ok', perfil: s.perfil, rotulo: s.rotulo ?? null };
  if (s.perfil === 'sem_acesso') return { situacao: 'sem_acesso' };
  return { situacao: 'carregando' };
}

function mensagemDeAmbiente(e) {
  if (e?.name === 'ErroAmbienteLocal') return 'Este endereço local não está ligado a nenhum banco de dados. Abra o aplicativo com o parâmetro ?emulador=127.0.0.1:8081 (veja o CLAUDE.md do projeto).';
  if (e?.name === 'ErroSemConfiguracao') return 'O acesso ainda não foi configurado nesta versão.';
  return classificarErro(e, 'listar').mensagem;
}

/** Devolve o objeto de sessão de acesso.js. Falha de ambiente (sem banco, sem configuração) vira a situação 'erro', com a mensagem. */
export async function criarSessaoApp() {
  try {
    const aut = await import('../dados/autenticacao.js');
    await aut.iniciarSessao();
    return {
      observar: (fn) => aut.aoMudarSessao((s) => fn(situacaoDe(s))),
      entrar: (email, senha) => aut.entrar(email, senha),
      redefinirSenha: (email) => aut.esqueciASenha(email),
      sair: () => aut.sair({ recarregar: false }),
    };
  } catch (e) {
    const mensagem = mensagemDeAmbiente(e);
    return {
      observar: (fn) => fn({ situacao: 'erro', mensagem }),
      entrar: async () => ({ ok: false, codigo: 'desconhecido' }),
      redefinirSenha: async () => ({ ok: false, codigo: 'desconhecido' }),
      sair: async () => {},
    };
  }
}
