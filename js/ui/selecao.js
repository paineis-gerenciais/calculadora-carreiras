// Seleção compartilhada pelas telas do estudo: carreira e cenário ativos (o seletor único da barra do estudo), mais o
// estado da aba da tela Carreiras. Os índices valem para `estado.estudo.carreiras[a].cenarios[b]` (o cenário atual é o 0).
// Há duas escolhas de cenário, guardadas em separado por carreira (especificação v2.1, seção 2):
//   consulta (Painel, Cenários, Análises, Premissas, Modo reunião): começa na primeira proposta; sem proposta, no atual.
//   cadastro (Carreiras, Base de servidores): começa no atual.
// `sel.b` é sempre o cenário que a tela em exibição usa: a casca avisa qual é a tela (`definirTela`) antes de desenhá-la, e o
// Modo reunião vale como consulta. Nunca escreva em `sel.b` direto: use `escolher`, `escolherCadastro` ou `escolherAmbos`.
// Reinicia quando outro estudo é aberto. Notifica quem assina (a barra) quando a seleção muda.
import { estado } from './estado.js';
import { assinarReuniao, emReuniao } from './reuniao.js';

export const sel = { estudo: null, a: 0, b: 0, aba: 'estrutura', versao: 0, carga: 0 };
const ouvintes = new Set();

export function assinarSelecao(fn) { ouvintes.add(fn); return () => ouvintes.delete(fn); }
const avisar = () => { for (const f of [...ouvintes]) f(); };
/** Avisa a barra depois de mudar `sel` direto (a tela Carreiras ainda mexe em `sel.a`, `sel.versao` e `sel.carga`). */
export const avisarSelecao = avisar;

const TELAS_DE_CADASTRO = new Set(['carreiras', 'base']);
export const grupoDaRota = (id) => (TELAS_DE_CADASTRO.has(id) ? 'cadastro' : 'consulta');

/** Escolhas feitas pela pessoa: id da carreira -> id do cenário. Sem escolha, vale o padrão do grupo. */
const escolhas = { consulta: new Map(), cadastro: new Map() };
let grupoDaTela = 'consulta';
const grupoAtual = () => (globalThis.document?.documentElement?.classList && emReuniao() ? 'consulta' : grupoDaTela);

/** Índice do cenário com que a carreira abre no grupo. */
export function indicePadrao(carreira, grupo) {
  if (grupo === 'consulta') {
    const p = carreira.cenarios.findIndex((c) => c.papel === 'proposta');
    if (p >= 0) return p;
  }
  return Math.max(0, carreira.cenarios.findIndex((c) => c.papel === 'atual'));
}

function indiceDe(carreira, grupo) {
  const id = escolhas[grupo].get(carreira.id);
  const i = id === undefined ? -1 : carreira.cenarios.findIndex((c) => c.id === id);
  return i >= 0 ? i : indicePadrao(carreira, grupo);
}

const limitar = (n, max) => Math.max(0, Math.min(n, max));

/** Mantém `sel` dentro dos limites do estudo aberto (e reinicia se for outro estudo). */
export function normalizarSelecao() {
  if (!estado.estudo) return sel;
  const cs = estado.estudo.carreiras;
  if (sel.estudo !== estado.estudo) {
    escolhas.consulta.clear();
    escolhas.cadastro.clear();
    // Abre na primeira carreira que tem proposta (senão, na primeira): é dela o resultado que o estudo mostra ao abrir.
    const comProposta = cs.findIndex((c) => c.cenarios.some((x) => x.papel === 'proposta'));
    Object.assign(sel, { estudo: estado.estudo, a: Math.max(0, comProposta), b: 0, aba: 'estrutura', versao: 0, carga: 0 });
  }
  sel.a = limitar(sel.a, cs.length - 1);
  const b = indiceDe(cs[sel.a], grupoAtual());
  if (b !== sel.b) Object.assign(sel, { b, versao: 0, carga: 0 });
  sel.versao = limitar(sel.versao, cs[sel.a].cenarios[sel.b].regras.versoes.length - 1);
  sel.carga = limitar(sel.carga, Math.max(0, (cs[sel.a].cargas_horarias?.length ?? 0) - 1));
  return sel;
}

function definir(grupos, a, b, aba) {
  normalizarSelecao();
  const cs = estado.estudo.carreiras;
  const ia = limitar(a, cs.length - 1);
  const cenario = cs[ia].cenarios[limitar(b, cs[ia].cenarios.length - 1)];
  for (const g of grupos) escolhas[g].set(cs[ia].id, cenario.id);
  Object.assign(sel, { a: ia, versao: 0, carga: 0 });
  if (aba) sel.aba = aba;
  normalizarSelecao();
  avisar();
}

/** Escolhe carreira e cenário (índices) no grupo da tela em exibição e avisa a barra. `aba`: seção de Carreiras a abrir (opcional). */
export const escolher = (a, b, aba) => definir([grupoAtual()], a, b, aba);
/** Escolha que vale para Carreiras e Base (ex.: "Editar regras desta proposta" em Cenários). */
export const escolherCadastro = (a, b, aba) => definir(['cadastro'], a, b, aba);
/** Escolha que vale para consulta e cadastro (nova proposta e duplicar). */
export const escolherAmbos = (a, b, aba) => definir(['consulta', 'cadastro'], a, b, aba);

/** Troca a carreira; o cenário é o que ela já tinha no grupo da tela, ou o padrão. */
export function escolherCarreira(a) {
  normalizarSelecao();
  Object.assign(sel, { a, versao: 0, carga: 0 });
  normalizarSelecao();
  avisar();
}

/** A casca chama ao trocar de tela, antes de desenhar a nova: se o cenário em uso mudar, a barra é redesenhada. */
export function definirTela(id) {
  grupoDaTela = grupoDaRota(id);
  if (!estado.estudo) return;
  const antes = sel.b;
  normalizarSelecao();
  if (sel.b !== antes) avisar();
}

// Entrar ou sair do Modo reunião troca o grupo: quem está por baixo do palco é redesenhado com o cenário certo.
assinarReuniao(() => {
  if (!estado.estudo) return;
  const antes = sel.b;
  normalizarSelecao();
  if (sel.b !== antes) avisar();
});

export const carreiraAtiva = () => estado.estudo.carreiras[normalizarSelecao().a];
export const cenarioAtivo = () => carreiraAtiva().cenarios[sel.b];
/** O cenário ativo é uma proposta (e não o atual)? */
export const ehProposta = () => cenarioAtivo().papel === 'proposta';
