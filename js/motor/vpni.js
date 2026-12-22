// VPNI absorvível (#23; docs/dados/regras-calculo-v2-carreira.md, seção 10): valor em reais por servidor que o servidor mantém e que
// certos aumentos da célula absorvem. Estado por massa `u` = o que resta da VPNI por servidor, em centavos, como fração exata
// `[num, den]`. A chave da massa é `base + B × uid`: `base` = posição e ganho depois do topo; `uid` = índice do valor de `u` na tabela
// de valores da linha (`uid` 0 = zero, nenhum estado a mais para quem não tem VPNI). Módulo puro: sem DOM, sem Firebase, sem relógio.
import { E8, mdc, microPercentual, rdiv } from "./numero.js";

const TIPOS = ["movimento", "tabela_nova", "enquadramento", "revisao_geral"];

/** Compila o bloco `vpni` do cenário (`null` = sem VPNI). `estado`: algum tipo absorve e a absorção é maior que 0 (há estado por massa). */
export function compilarVpni(json, janela) {
  if (json === undefined || json === null) return null;
  const tipos = new Set(json.tipos_que_absorvem);
  const a = BigInt(microPercentual(json.absorcao_pct ?? "100"));
  return {
    tipos, a, integra: json.integra_remuneracao !== false, ...janela,
    abs: Object.fromEntries(TIPOS.map((t) => [t, tipos.has(t) && a > 0n])),
    // há estado por massa se algum aumento absorve ou se a revisão geral (que não corrige quando está na lista) está na lista
    estado: tipos.has("revisao_geral") || (tipos.size > 0 && a > 0n),
  };
}

/** Tabela de valores de `u` de uma linha (percurso): `uid` ↔ `[num, den]` reduzido. */
export function criarTabelaU() {
  return { num: [0n], den: [1n], idx: new Map([["0/1", 0]]) };
}

export function internarU(tab, num, den) {
  if (num === 0n) return 0;
  const g = mdc(num, den);
  const n = num / g;
  const d = den / g;
  const k = `${n}/${d}`;
  let i = tab.idx.get(k);
  if (i === undefined) {
    i = tab.num.length;
    tab.num.push(n);
    tab.den.push(d);
    tab.idx.set(k, i);
  }
  return i;
}

/** `u` depois de absorver a fração `a/E8` do aumento `[dn, dd]` (centavos): `max(0, u − a × Δ)`; `Δ ≤ 0` não muda `u`. Devolve o `uid`. */
export function absorverU(tab, uid, a, dn, dd) {
  if (uid === 0 || dn <= 0n) return uid;
  const un = tab.num[uid];
  const ud = tab.den[uid];
  // u − a/E8 × dn/dd = (un × E8 × dd − a × dn × ud) / (ud × E8 × dd)
  const num = un * E8 * dd - a * dn * ud;
  return num <= 0n ? 0 : internarU(tab, num, ud * E8 * dd);
}

/** Correção pela revisão geral: `arred(u × (1 + r))` ao centavo (regras v2, seção 10.2, item 1). */
export function corrigirU(tab, uid, micro) {
  if (uid === 0) return uid;
  return internarU(tab, rdiv(tab.num[uid] * (E8 + BigInt(micro)), tab.den[uid] * E8), 1n);
}
