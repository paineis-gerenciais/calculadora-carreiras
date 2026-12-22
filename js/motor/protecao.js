// Proteção de grupos pequenos nas saídas (ADR 0002, seção 4, R-A estendida; MS2-7). Função única, pura, sem DOM nem relógio:
// toda saída por linha ou por grupo (tela, Excel, documento e painel da Memória de Cálculo) decide aqui o que mostra.
// Não muda nenhum cálculo: só diz quais linhas aparecem sozinhas, quais são juntadas e quando o valor juntado é omitido.
import { K_MINIMO } from "./constantes.js";

export const K_PADRAO = K_MINIMO;
export const K_LIMITE_MIN = 3;
export const K_LIMITE_MAX = 10;
/** Avisos e notas das saídas protegidas: uma redação só para cada situação (tela, documento e Excel). */
export const avisoValorOmitido = (k) => `grupo pequeno: valor omitido (menos de ${k} pessoas; omitido para ninguém ser identificado)`;
export const avisoGrupoJuntado = (k) => `linhas com menos de ${k} pessoas, juntadas`;
export const NOTA_SOMA_COM_OMITIDOS = "inclui grupos pequenos omitidos";

/** `k` do estudo (`estudo.estudo.protecao.k_minimo`, inteiro de 3 a 10). Ausente ou inválido vale o padrão, 3. Aceita o estudo inteiro ou o bloco `estudo`. */
export function kDoEstudo(estudo) {
  const k = (estudo?.estudo ?? estudo)?.protecao?.k_minimo;
  return Number.isSafeInteger(k) && k >= K_LIMITE_MIN && k <= K_LIMITE_MAX ? k : K_PADRAO;
}

/** Texto da linha que junta os grupos pequenos: "Grupos pequenos (n linhas, m pessoas)". */
export function rotuloGruposPequenos(p) {
  return `Grupos pequenos (${p.n} ${p.n === 1 ? "linha" : "linhas"}, ${p.m} ${p.m === 1 ? "pessoa" : "pessoas"})`;
}

/**
 * Decide a proteção de um conjunto de linhas. `quantidades[i]` = pessoas reais da linha i (soma de `quantidade` da base).
 * Retorna `{k, nivelLinha, visiveis, protegido, motivo}`:
 *  - `k` nulo ou menor que 2: nada é protegido;
 *  - carreira inteira abaixo de `k`: sem nível de linha (`nivelLinha: false`, nenhuma linha visível);
 *  - linhas com menos de `k` pessoas viram um nó `protegido` `{indices, n, m, omitido}`. A soma é mostrada se `m >= k`;
 *    se `m < k` o valor é omitido (`omitido: true`, aviso `AVISO_VALOR_OMITIDO`).
 * `opcoes.completar` (usado pela Memória de Cálculo, ADR 0003): em vez de omitir, junta a menor linha visível ao nó até ele ter
 * `m >= k` e `n >= 2`, uma de cada vez (empate pelo menor índice).
 */
export function protegerGrupos(quantidades, k = K_PADRAO, { completar = false, projetadas = null } = {}) {
  const q = quantidades;
  const fixas = new Set(projetadas ?? []); // linhas de ingressantes projetados: não são pessoas reais, sempre visíveis e fora da contagem
  const n = q.length;
  const todas = Array.from({ length: n }, (_, i) => i);
  if (!Number.isSafeInteger(k) || k < 2) return { k: null, nivelLinha: true, visiveis: todas, protegido: null, motivo: null };
  let total = 0;
  q.forEach((x, i) => { if (!fixas.has(i)) total += x; });
  if (total < k) return { k, nivelLinha: false, visiveis: [], protegido: null, motivo: "CARREIRA_ABAIXO_DE_K" };
  const juntar = [];
  const pool = [];
  for (let i = 0; i < n; i++) if (!fixas.has(i)) (q[i] < k ? juntar : pool).push(i);
  if (juntar.length === 0) return { k, nivelLinha: true, visiveis: todas, protegido: null, motivo: null };
  let m = 0;
  for (const i of juntar) m += q[i];
  if (completar) {
    pool.sort((a, b) => q[a] - q[b] || a - b);
    while ((m < k || juntar.length < 2) && pool.length) {
      const i = pool.shift();
      juntar.push(i);
      m += q[i];
    }
  }
  const dentro = new Set(juntar);
  return {
    k, nivelLinha: true, visiveis: todas.filter((i) => !dentro.has(i)),
    protegido: { indices: juntar.slice().sort((a, b) => a - b), n: juntar.length, m, omitido: m < k }, motivo: null,
  };
}

/**
 * Aplica `protegerGrupos` a linhas com valores. `itens[i] = {q, valores: number[]}`; retorna `{linhas, grupo, total}`:
 * `linhas` = itens visíveis (com `indice`), `grupo` = `{n, m, indices, omitido, valores}` (soma dos pequenos; `valores` nulo se omitido)
 * ou nulo, e `total` = soma de TODOS os itens (igual antes e depois, porque a proteção só muda a apresentação).
 */
export function protegerComValores(itens, k = K_PADRAO) {
  const p = protegerGrupos(itens.map((x) => x.q), k, { projetadas: itens.flatMap((x, i) => (x.projetada ? [i] : [])) });
  const nv = itens.length ? itens[0].valores.length : 0;
  const total = Array.from({ length: nv }, () => 0);
  for (const it of itens) for (let j = 0; j < nv; j++) total[j] += it.valores[j];
  if (!p.nivelLinha) return { linhas: [], grupo: null, total, protecao: p };
  const linhas = p.visiveis.map((i) => ({ indice: i, q: itens[i].q, valores: itens[i].valores }));
  let grupo = null;
  if (p.protegido) {
    const soma = Array.from({ length: nv }, () => 0);
    for (const i of p.protegido.indices) for (let j = 0; j < nv; j++) soma[j] += itens[i].valores[j];
    grupo = { ...p.protegido, valores: p.protegido.omitido ? null : soma };
  }
  return { linhas, grupo, total, protecao: p };
}

/** Aviso das saídas de resultado quando uma carreira inteira tem menos de `k` pessoas: o total continua aparecendo (decisão do usuário, 2026-12-17). */
export const avisoCarreiraPequena = (k) => `carreira com menos de ${k} pessoas: o total identifica o custo de poucas pessoas; cuidado ao compartilhar`;

/**
 * Carreiras do estudo com pessoas reais, mas menos de `k`: `[{id, nome, pessoas}]`. Carreira sem linhas na base não entra.
 * Pura: lê só `carreiras[].base` (`colunas` e `linhas`); `quantidade` ausente vale 1, como na proteção por linha.
 */
export function carreirasAbaixoDeK(estudo) {
  const k = kDoEstudo(estudo);
  const saida = [];
  for (const c of estudo?.carreiras ?? []) {
    const linhas = c.base?.linhas ?? [];
    if (!linhas.length) continue;
    const iq = (c.base.colunas ?? []).indexOf("quantidade");
    let pessoas = 0;
    for (const l of linhas) {
      const v = iq < 0 ? 1 : l[iq];
      pessoas += v === null || v === undefined || v === "" ? 1 : Number(v);
    }
    if (pessoas < k) saida.push({ id: c.id, nome: c.nome, pessoas });
  }
  return saida;
}

/** Texto único do aviso para a carreira `c` (de `carreirasAbaixoDeK`), com o `k` do estudo. */
export const textoAvisoCarreira = (estudo, c) => `${c.nome}: ${avisoCarreiraPequena(kDoEstudo(estudo))}`;
