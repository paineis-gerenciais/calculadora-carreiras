// 13º salário, adicional de 1/3 de férias e encargos por parcela (regras-calculo.md, seção 8A), em centavos (BigInt).
import { deltaPonto } from "./delta.js";
import { E8, E12, rdiv, rdivS, microPercentual } from "./numero.js";

/**
 * Configuração compilada a partir do bloco `estudo` do JSON v1.
 * `rm` = 10^12 - rn: parte do fator mensal que sai (1 - r = rm / 10^12).
 */
export function compilarDecimoFerias(estudo, rn) {
  const d = estudo.decimo_terceiro;
  const f = estudo.ferias_terco;
  const d13 = { ativo: d.ativo === true, mes1: null, A: 0n };
  if (d13.ativo && d.mes_primeira_parcela !== null) {
    d13.mes1 = d.mes_primeira_parcela;
    d13.A = BigInt(microPercentual(d.pct_primeira_parcela));
  }
  const fer = { ativo: f.ativo === true, fn: new Array(13).fill(0n), fd: new Array(13).fill(1n) };
  if (fer.ativo) {
    if (f.distribuicao === "uniforme") {
      for (let k = 1; k <= 12; k++) {
        fer.fn[k] = 1n;
        fer.fd[k] = 12n;
      }
    } else {
      for (let k = 1; k <= 12; k++) fer.fd[k] = E8;
      for (const item of f.meses) fer.fn[item.mes] = BigInt(microPercentual(item.percentual));
    }
  }
  return {
    d13,
    fer,
    rm: E12 - rn,
    enB: BigInt(microPercentual(estudo.encargos_patronais)),
    enc13: estudo.encargos_incidem.decimo_terceiro === true,
    encFer: estudo.encargos_incidem.terco_ferias === true,
    fixaIntegra: estudo.fixa_integra_remuneracao === true,
  };
}

/**
 * 13º do mês (centavos, BigInt; negativo só se a remuneração cair depois da 1ª parcela, arredondado pelo valor absoluto).
 * k = mês do ano (1 a 12); rb = remuneração-base do mês; rbI e Ri = remuneração-base e fator de permanência do mês de
 * referência do adiantamento (mês da 1ª parcela do exercício, ou o mês 1 se ela cai antes do horizonte); tM1 = índice do
 * mês da 1ª parcela do exercício (`t === tM1` paga a 1ª parcela); Rt = fator de permanência do mês.
 * `rastro` (opcional, memória de cálculo): recebe o ramo usado, os termos e o valor exato; não muda nenhum número.
 * `dl` (opcional, δ da memória de cálculo): objeto em que a função grava `dl.d`, a diferença de arredondamento do mês (unidades de `delta.js`).
 */
export function decimoTerceiro(cfg, t, k, tM1, rb, rbI, Rt, Ri, rastro = null, dl = null, rmX = null) {
  const c = cfg.d13;
  if (!c.ativo) {
    if (rastro) rastro.passo("nucleo.d13_desligado", [], 0n, [0n, 1n]);
    if (dl) dl.d = 0;
    return 0n;
  }
  const rm = rmX ?? cfg.rm;
  if (c.mes1 !== null && Ri === 0n) {
    // linha sem ativos no mês de referência (aposentados ou ainda não nascidos): nada a pagar
    if (dl) dl.d = 0;
    return 0n;
  }
  if (c.mes1 === null) {
    const kb = BigInt(k);
    if (k === 12) {
      if (rastro) rastro.passo("nucleo.d13_dezembro", [["RB", vc(rb), "RB"]], rb, [rb, 1n]);
      if (dl) dl.d = 0;
      return rb;
    }
    const den = 12n * E12;
    const v = rm === 0n ? 0n : rdiv(rb * rm * kb, den);
    if (rastro) rastro.passo("nucleo.d13_proporcional", termosProporcional(rb, rm, k), v, [rb * rm * kb, den]);
    if (dl) dl.d = deltaPonto(v, rb * rm * kb, den);
    return v;
  }
  const A = c.A;
  if (k === 12) {
    // rb - A x rbI x Rt / (E8 x Ri)
    const num = rb * E8 * Ri - A * rbI * Rt;
    const v = rdivS(num, E8 * Ri);
    if (rastro) rastro.passo("nucleo.d13_parcelado_dezembro", termosParcelado(rb, rbI, A, Rt, Ri, rm, k), v, [num, E8 * Ri]);
    if (dl) dl.d = deltaPonto(v, num, E8 * Ri);
    return v;
  }
  if (k >= c.mes1) {
    // x + rm/E12 x (rb k/12 - adiantamento), com x = A rb / E8 apenas no mês da 1ª parcela
    const kb = BigInt(k);
    let num = rm * (rb * kb * E8 * Ri - 12n * A * rbI * Rt);
    const den = E12 * 12n * E8 * Ri;
    if (t === tM1) num += A * rb * E12 * 12n * Ri;
    const v = rdivS(num, den);
    if (rastro) rastro.passo(t === tM1 ? "nucleo.d13_parcelado_primeira" : "nucleo.d13_parcelado_meio", termosParcelado(rb, rbI, A, Rt, Ri, rm, k), v, [num, den]);
    if (dl) dl.d = deltaPonto(v, num, den);
    return v;
  }
  const kb = BigInt(k);
  const den = 12n * E12;
  const v = rm === 0n ? 0n : rdiv(rb * rm * kb, den);
  if (rastro) rastro.passo("nucleo.d13_proporcional", termosProporcional(rb, rm, k), v, [rb * rm * kb, den]);
  if (dl) dl.d = deltaPonto(v, rb * rm * kb, den);
  return v;
}

const vc = (x) => ({ u: "centavos", v: Number(x) });
const vf = (num, den) => ({ u: "fracao", num: num.toString(), den: den.toString() });

function termosProporcional(rb, rm, k) {
  return [["RB", vc(rb), "RB"], ["1−r", vf(rm, E12)], ["k", { u: "quantidade", v: String(k) }]];
}

function termosParcelado(rb, rbI, A, Rt, Ri, rm, k) {
  return [
    ["RB", vc(rb), "RB"], ["p_1", vf(A, E8)], ["RB_ref", vc(rbI)], ["q_t/q_ref", vf(Rt, Ri)],
    ["1−r", vf(rm, E12)], ["k", { u: "quantidade", v: String(k) }],
  ];
}

/** 1/3 de férias do mês: arred(rb x f_k / 3). */
export function tercoFerias(cfg, k, rb, rastro = null, dl = null) {
  const f = cfg.fer;
  if (!f.ativo || f.fn[k] === 0n) {
    if (rastro) rastro.passo("nucleo.ferias", [["RB", vc(rb), "RB"], ["f_k", vf(0n, 1n)]], 0n, [0n, 1n]);
    if (dl) dl.d = 0;
    return 0n;
  }
  const v = rdiv(rb * f.fn[k], 3n * f.fd[k]);
  if (dl) dl.d = deltaPonto(v, rb * f.fn[k], 3n * f.fd[k]);
  if (rastro) rastro.passo("nucleo.ferias", [["RB", vc(rb), "RB"], ["f_k", vf(f.fn[k], f.fd[k])]], v, [rb * f.fn[k], 3n * f.fd[k]]);
  return v;
}

/** Encargos: arred(e x (VEN+PAR)) + [incide no 13º] arred(e x 13º) + [incide no 1/3] arred(e x 1/3). `partes` (opcional): recebe as três. */
export function encargos(cfg, vencPar, d13, fer, rastro = null, dl = null, partes = null) {
  const base = rdiv(cfg.enB * vencPar, E8);
  let enc = base;
  let e13 = 0n;
  if (cfg.enc13 && d13 !== 0n) e13 = rdivS(cfg.enB * d13, E8);
  enc += e13;
  let efe = 0n;
  if (cfg.encFer && fer !== 0n) efe = rdiv(cfg.enB * fer, E8);
  enc += efe;
  if (partes) partes.push(base, e13, efe);
  if (dl) {
    // os três pontos P7, P8 e P9; encargo que não incide tem valor e exato zero (δ = 0)
    dl.d = deltaPonto(base, cfg.enB * vencPar, E8) + (cfg.enc13 && d13 !== 0n ? deltaPonto(e13, cfg.enB * d13, E8) : 0) + (cfg.encFer && fer !== 0n ? deltaPonto(efe, cfg.enB * fer, E8) : 0);
  }
  if (rastro) {
    const e = vf(cfg.enB, E8);
    rastro.passo("nucleo.encargos_base", [["e", e], ["VEN + PAR", vc(vencPar)]], base, [cfg.enB * vencPar, E8]);
    rastro.passo("nucleo.encargos_13", [["e", e], ["D13", vc(d13), "D13"], ["incide", { u: "texto", v: cfg.enc13 ? "sim" : "não" }]], e13, [cfg.enc13 ? cfg.enB * d13 : 0n, E8]);
    rastro.passo("nucleo.encargos_ferias", [["e", e], ["FER", vc(fer), "FER"], ["incide", { u: "texto", v: cfg.encFer ? "sim" : "não" }]], efe, [cfg.encFer ? cfg.enB * fer : 0n, E8]);
  }
  return enc;
}
