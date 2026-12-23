// Adicional de desempenho por faixas (ADE, #21; docs/dados/regras-calculo-v2-carreira.md, seção 9). O percentual esperado do mês
// é uma fração exata (BigInt), independente da posição: as avaliações anuais são tratadas como independentes da trajetória.
// Módulo puro: sem DOM, sem Firebase, sem relógio, sem aleatoriedade.
import { E8, mdc, microPercentual } from "./numero.js";

const E16 = E8 * E8;

/** Compila a parcela `faixas_avaliacoes` do JSON. `tempos` = parcelas por tempo já compiladas do mesmo cenário (por nome). */
export function compilarAde(json, janela, tempos) {
  const micro = microPercentual(json.taxa_satisfatoria ?? "100");
  const pn = BigInt(micro);
  const g = mdc(pn, E8) || 1n;
  const teto = json.teto_conjunto ?? null;
  return {
    nome: json.nome, integra: json.integra_remuneracao, soApos: json.so_apos_estagio === true, ...janela,
    faixas: json.faixas.map((f) => ({ min: f.avaliacoes_minimas, micro: microPercentual(f.pct) })),
    mes: json.mes_avaliacao, pn: pn / g, pd: E8 / g, exige: json.exige_ultima_satisfatoria !== false, pdm: BigInt(microPercentual(json.pct_do_maximo)),
    teto: teto === null ? null : { parcelas: teto.com_parcelas.map((nome) => tempos.get(nome)), pctMax: microPercentual(teto.pct_max) },
    cache: new Map(),
  };
}

/** Percentual (micro-percentual) da faixa mais alta com `avaliacoes_minimas ≤ n`; 0 abaixo da primeira faixa. */
export function faixaDe(ade, n) {
  let r = 0;
  for (const f of ade.faixas) {
    if (f.min <= n) r = f.micro;
    else break;
  }
  return r;
}

/** Valor aplicado `A'(n)` com a fração sobre E16 (= 10^16): `min( pct_do_maximo × A(n), max(0, pct_max − pct_tempo) )`. */
function aplicado(ade, n, capMicro) {
  const a = ade.pdm * BigInt(faixaDe(ade, n));
  if (capMicro === null) return a;
  const c = BigInt(capMicro) * E8;
  return c < a ? c : a;
}

/** Linha do triângulo de Pascal `n` (coeficientes binomiais C(n, j), j = 0..n), BigInt. */
function binomios(n) {
  const l = [1n];
  for (let j = 1; j <= n; j++) l.push((l[j - 1] * BigInt(n - j + 1)) / BigInt(j));
  return l;
}

/**
 * Percentual esperado do mês como fração `[num, den]` (do valor de 0 a 1; den > 0), para `N0` avaliações acumuladas, `y` resultados
 * já em vigor e `capMicro` (null sem teto conjunto; senão `max(0, pct_max − pct_tempo)` em micro-percentual). Com cache por cenário.
 */
export function percentualAde(ade, N0, y, capMicro) {
  const chave = `${N0}|${y}|${capMicro}`;
  let r = ade.cache.get(chave);
  if (r) return r;
  let num;
  let den;
  if (y === 0) {
    num = aplicado(ade, N0, capMicro);
    den = E16;
  } else {
    const { pn, pd } = ade;
    const q = pd - pn;
    const k = ade.exige ? y - 1 : y;
    const C = binomios(k);
    let soma = 0n;
    for (let j = 0; j <= k; j++) {
      const peso = C[j] * pn ** BigInt(j) * q ** BigInt(k - j);
      soma += peso * aplicado(ade, ade.exige ? N0 + j + 1 : N0 + j, capMicro);
    }
    num = ade.exige ? pn * soma : soma;
    den = pd ** BigInt(y) * E16;
  }
  const g = mdc(num, den) || 1n;
  r = [num / g, den / g];
  ade.cache.set(chave, r);
  return r;
}

/** Resultados já em vigor no mês `t`: meses `u` de 1 a `t` com mês-do-ano igual ao de avaliação (`m % 12 + 1`, `m = P + u`). */
export function resultadosEmVigor(ctx, mesAvaliacao) {
  let y = ctx.yAde?.get(mesAvaliacao);
  if (y) return y;
  y = new Int32Array(ctx.n + 1);
  for (let t = 1; t <= ctx.n; t++) y[t] = y[t - 1] + ((ctx.P + t) % 12 + 1 === mesAvaliacao ? 1 : 0);
  (ctx.yAde ??= new Map()).set(mesAvaliacao, y);
  return y;
}

/**
 * Detalhe do percentual do mês, para a memória de cálculo: pares (peso `c_j`, valor aplicado `A'`) cuja soma, multiplicada por `p`
 * (com `exige_ultima_satisfatoria`), dá o percentual esperado. Cada peso e cada valor é `[num, den]` (frações do valor de 0 a 1).
 */
export function detalheAde(ade, N0, y, capMicro) {
  if (y === 0) return { y, p: null, itens: [{ j: 0, n: N0, w: [1n, 1n], A: [aplicado(ade, N0, capMicro), E16] }] };
  const { pn, pd } = ade;
  const q = pd - pn;
  const k = ade.exige ? y - 1 : y;
  const C = binomios(k);
  const itens = [];
  for (let j = 0; j <= k; j++) {
    const n = ade.exige ? N0 + j + 1 : N0 + j;
    const num = C[j] * pn ** BigInt(j) * q ** BigInt(k - j);
    itens.push({ j, n, w: [num, pd ** BigInt(k)], A: [aplicado(ade, n, capMicro), E16] });
  }
  return { y, p: ade.exige ? [pn, pd] : null, itens };
}
