// Estado dos pacotes por grupo (etapa 7, PR 3, #34), em memória: qual pacote (A) e qual comparação (B) a tela mostra, e o período. A mesma
// seleção diz à exportação (Excel e slide) o que exportar. Os resultados não são guardados: o motor monta o pacote sobre o resultado já
// calculado (soma de séries prontas), então a tela e os arquivos chamam `montarPacote` na hora.
import { compararPacotes, montarPacote, pacoteDosPapeis } from '../motor/pacotes.js';
import { ID_ATUAL, ID_PROPOSTAS, NOME_ATUAL, NOME_PROPOSTAS } from './pacotes-formato.js';

const selecao = { estudoId: null, a: null, b: null, periodo: null, visto: false };

export const pacoteDosPapeisDe = (estudo, papel, ref) => pacoteDosPapeis(estudo, papel, ref);
export const pacotesDoEstudo = (estudo) => estudo?.estudo?.pacotes ?? [];
export const gruposDoEstudo = (estudo) => estudo?.estudo?.grupos ?? [];

/** Opções de pacote para escolher: os guardados e os dois prontos (não guardados). */
export function opcoesDePacote(estudo) {
  return [
    ...pacotesDoEstudo(estudo).map((p) => ({ id: p.id, nome: p.nome })),
    { id: ID_ATUAL, nome: NOME_ATUAL, pronto: true },
    { id: ID_PROPOSTAS, nome: NOME_PROPOSTAS, pronto: true },
  ];
}

/** O pacote (objeto do motor) de um id da lista acima; null se não existe mais. */
export function pacoteDoId(estudo, id) {
  if (id === ID_ATUAL) return pacoteDosPapeis(estudo, 'atual', { id: ID_ATUAL, nome: NOME_ATUAL });
  if (id === ID_PROPOSTAS) return pacoteDosPapeis(estudo, 'proposta', { id: ID_PROPOSTAS, nome: NOME_PROPOSTAS });
  return pacotesDoEstudo(estudo).find((p) => p.id === id) ?? null;
}

/** Seleção atual, corrigida para o estudo aberto (outro estudo ou pacote apagado volta ao primeiro pacote guardado, ou ao atual). */
export function selecaoAtual(estudoId, estudo) {
  if (selecao.estudoId !== estudoId) Object.assign(selecao, { estudoId, a: null, b: null, periodo: null, visto: false });
  selecao.visto = true;
  const ids = new Set(opcoesDePacote(estudo).map((o) => o.id));
  if (!selecao.a || !ids.has(selecao.a)) selecao.a = pacotesDoEstudo(estudo)[0]?.id ?? ID_PROPOSTAS;
  if (selecao.b && (!ids.has(selecao.b) || selecao.b === selecao.a)) selecao.b = null;
  return { ...selecao };
}
export function definirSelecao(parte) { Object.assign(selecao, parte); }
export function zerarSelecao() { Object.assign(selecao, { estudoId: null, a: null, b: null, periodo: null, visto: false }); }

/** Monta o pacote do id sobre o resultado. Devolve `{ montado }` ou `{ erro }` (mensagens do motor, em lista). */
export function montarDoId(res, estudo, id) {
  try {
    const p = pacoteDoId(estudo, id);
    if (!p) return { erro: ['O pacote não existe mais.'] };
    return { montado: montarPacote(res, estudo, p) };
  } catch (e) {
    return { erro: (e?.erros ?? [e]).map((x) => x?.mensagem ?? String(x?.message ?? x)) };
  }
}

/** Monta A e, se houver, B e a comparação. Para a tela e para as exportações. */
export function montarSelecao(res, estudo, sel) {
  const a = montarDoId(res, estudo, sel.a);
  if (a.erro) return { erro: a.erro };
  if (!sel.b) return { a: a.montado };
  const b = montarDoId(res, estudo, sel.b);
  if (b.erro) return { erro: b.erro };
  try {
    return { a: a.montado, b: b.montado, comparacao: compararPacotes(a.montado, b.montado) };
  } catch (e) {
    return { erro: (e?.erros ?? [e]).map((x) => x?.mensagem ?? String(x?.message ?? x)) };
  }
}

/** O que a exportação leva: o pacote (ou a comparação) que a tela mostrou; sem ter aberto a aba, o primeiro pacote guardado; sem pacote, nada. */
export function selecaoParaExportar(estudoId, estudo) {
  if (selecao.estudoId === estudoId && selecao.visto) { const s = selecaoAtual(estudoId, estudo); return { a: s.a, b: s.b }; }
  const primeiro = pacotesDoEstudo(estudo)[0];
  return primeiro ? { a: primeiro.id, b: null } : null;
}
