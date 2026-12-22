// Perfil de acesso da sessão (ADR 0002, seção 3.2): "editor", "leitor" ou nenhum. Ponto único das perguntas "pode editar?",
// "vê o Histórico?" e "exporta JSON?". A interface esconde o que o perfil não pode usar; quem garante é o banco (regras do Firestore).
// Sem perfil definido (app ainda sem login) ninguém edita: a recusa é o padrão.
let perfil = null;
let rotulo = null;
const ouvintes = new Set();

export const PERFIS = ['editor', 'leitor'];

/** Define o perfil da sessão. Valor fora de PERFIS vale como "sem acesso". `nome`: rótulo curto para exibir (nunca o e-mail). */
export function definirPerfil(valor, nome = null) {
  perfil = PERFIS.includes(valor) ? valor : null;
  rotulo = perfil && typeof nome === 'string' && nome ? nome.slice(0, 40) : null;
  for (const f of [...ouvintes]) f(perfil);
}
export const assinarPerfil = (fn) => { ouvintes.add(fn); return () => ouvintes.delete(fn); };
export const perfilAtual = () => perfil;
export const rotuloAtual = () => rotulo;

export const podeEditar = () => perfil === 'editor';
export const podeVerHistorico = () => perfil === 'editor';
/** O Leitor exporta Excel, CSV de resultados e PowerPoint; JSON do estudo e CSV da base são só do Editor. */
export const podeExportarJson = () => perfil === 'editor';
export const podeExportarBase = () => perfil === 'editor';
export const nomeDoPerfil = (p = perfil) => (p === 'editor' ? 'Editor' : p === 'leitor' ? 'Leitor' : '');
