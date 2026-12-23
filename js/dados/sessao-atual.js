// Estado da sessão em memória (sem Firebase), compartilhado entre autenticacao.js e firestore.js. Nada vai para o
// armazenamento do navegador daqui: o único dado persistido é o token do Authentication, na sessão da aba, pelo SDK.
export const PERFIS = Object.freeze({ EDITOR: 'editor', LEITOR: 'leitor', SEM_ACESSO: 'sem_acesso' });

export class ErroSemPermissao extends Error {
  constructor(mensagem = 'Seu perfil não permite esta ação.') { super(mensagem); this.name = 'ErroSemPermissao'; }
}

let atual = null;

/** `sessao` = { uid, perfil, rotulo, perfil_erro } ou null (sem login). Uso interno de autenticacao.js. */
export function definirSessao(sessao) {
  atual = sessao ? Object.freeze({ uid: sessao.uid, perfil: sessao.perfil ?? null, rotulo: sessao.rotulo ?? null, perfil_erro: sessao.perfil_erro === true }) : null;
  return atual;
}

export const usuarioAtual = () => atual;
export const perfilAtual = () => (atual ? atual.perfil : null);
export const uidAtual = () => (atual ? atual.uid : null);

/** Lança ErroSemPermissao se a sessão não for de Editor. A tela chama antes de exportar JSON do estudo e CSV da base. */
export function exigirEditor() {
  if (!atual || atual.perfil !== PERFIS.EDITOR) throw new ErroSemPermissao();
  return atual.uid;
}
