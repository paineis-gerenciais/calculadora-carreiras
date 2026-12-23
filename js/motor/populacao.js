// Etapa 6 da v2, PR 1 (#22, #16, #20): população da carreira (aposentadoria por regra e ingressos), em valor esperado.
// Regras: docs/dados/regras-calculo-v2-populacao-fiscal.md, seções 1 a 5 e 19. Aritmética exata em BigInt; fatores na escala `ctx.escala`.
import { ErroMotor } from "./constantes.js";
import { E8, E12, fatorPermanencia, indiceMes, microPercentual, rdiv } from "./numero.js";
import { COORTE_UNICA } from "./movimentacao.js";

const microDe = (txt) => BigInt(microPercentual(txt));

/** Compila `carreira.movimentacao` (já validada) para o cálculo. `null` = nenhum mecanismo de população. */
export function compilarPop(ctx, carr) {
  const mov = carr.json.movimentacao ?? null;
  const lista = mov && Array.isArray(mov.coortes) ? mov.coortes : [];
  const ap = mov?.aposentadorias ?? null;
  const ing = mov?.ingressos ?? null;
  const pop = {
    coortes: lista.map((c) => ({ codigo: c.codigo, nome: c.nome, de: c.ingresso_de ? indiceMes(c.ingresso_de) : -Infinity, ate: c.ingresso_ate ? indiceMes(c.ingresso_ate) : Infinity })),
    temCoortes: lista.length > 0,
    apos: null, ing: null,
  };
  if (ap !== null && ap.ativa === true) {
    pop.apos = {
      regime: ap.regime ?? "rpps", atraso: ap.atraso_concessao_meses ?? 0, ingressantesMeses: ap.ingressantes_meses ?? null,
      porCoorte: new Map(Object.keys(ap.por_coorte).map((k) => {
        const r = ap.por_coorte[k];
        // fp: fator mensal de continuar ativo depois de elegível, 1 − λ = (1 − h)^(1/12), 12 casas (seção 4.2, passo 2)
        return [k, { fp: fatorPermanencia(Number(microDe(r.adesao_anual_pct ?? "100"))), pp: microDe(r.percentual_provento ?? "100"), paridade: r.paridade === true }];
      })),
    };
  }
  if (ing !== null && ing.ativo === true) {
    pop.ing = {
      plano: new Map((ing.plano ?? []).map((x) => [indiceMes(x.mes) - ctx.P, x.quantidade])),
      pct: microDe(ing.reposicao?.pct ?? "0"), motivos: ing.reposicao?.motivos ?? "ambos", atraso: ing.reposicao?.atraso_meses ?? 0,
      grupos: ing.grupos.map((g) => ({ ...g, share: microDe(g.percentual) })),
    };
  }
  if (!pop.apos && !pop.ing && !pop.temCoortes) return null;
  return pop;
}

/** Coorte de um ingressante do mês `t` (seção 3, passo 1). */
export function coorteDoMes(ctx, pop, t) {
  if (!pop.temCoortes) return COORTE_UNICA;
  const m = ctx.P + t;
  for (const c of pop.coortes) if (m >= c.de && m <= c.ate) return c.codigo;
  throw new ErroMotor({ codigo: "INGRESSO_SEM_COORTE", mensagem: `Ingresso no mês ${t}: nenhuma coorte cobre o mês de ingresso; ajuste os intervalos das coortes.`, caminho: "" });
}

const cacheFat = new WeakMap();

/**
 * Fatores de uma linha nascida em `t0` (1 = linha da base) com aposentadoria a partir do mês `te` (null = nunca) e fator `fp`.
 * Rg[t] = R[t − t0 + 1] · g_t (ativos esperados por servidor inicial); Rgp[t] = R[t − t0 + 1] · g_{t−1}; rm[t] = parte que não
 * continua ativa no mês t + 1 (ρ_t, 12 casas), para o 13º dos que saem no fim do mês t. Antes de `t0` tudo vale 0.
 */
export function fatores(ctx, fp, te, t0) {
  let c = cacheFat.get(ctx);
  if (!c) cacheFat.set(ctx, (c = new Map()));
  const chave = `${t0}|${te}|${fp}`;
  let r = c.get(chave);
  if (r) return r;
  const n = ctx.n;
  const Rg = new Array(n + 2).fill(0n);
  const Rgp = new Array(n + 2).fill(0n);
  const rm = new Array(n + 2).fill(0n);
  const temAp = te !== null && te <= n;
  let num = 1n;
  let den = 1n;
  for (let t = 1; t <= n; t++) {
    const numAnt = num;
    const denAnt = den;
    if (temAp && t >= te) {
      num *= fp;
      den *= E12;
    }
    const rel = t - t0 + 1;
    if (rel < 1) continue;
    const base = ctx.R[rel];
    Rg[t] = rdiv(base * num, den);
    Rgp[t] = rdiv(base * numAnt, denAnt);
  }
  for (let t = t0; t <= n; t++) {
    const fpProx = temAp && t + 1 >= te ? fp : E12;
    rm[t] = E12 - rdiv(ctx.rn * fpProx, E12);
  }
  r = { Rg, Rgp, rm, te: temAp ? te : null, t0, fp };
  c.set(chave, r);
  return r;
}

export const fatoresSem = (ctx, t0) => fatores(ctx, E12, null, t0);

/** Regra de aposentadoria da linha da base: `{ fat, te, regra }` ou null (não se aposenta no horizonte). */
export function regraAposentadoria(ctx, pop, coorte, mesesAteAp) {
  if (!pop || !pop.apos || mesesAteAp === null || mesesAteAp === undefined) return null;
  const regra = pop.apos.porCoorte.get(coorte);
  if (!regra) return null;
  const te = mesesAteAp + pop.apos.atraso + 1;
  if (te > ctx.n) return null;
  return { fat: fatores(ctx, regra.fp, te, 1), te, regra };
}

/**
 * Fluxo de pessoas da carreira (igual nos dois cenários), em servidores na escala `ctx.escala`.
 * `linhasBase`: [{ q, fat (fatores da linha ou null) }]. Devolve os lotes de ingressantes e os totais mensais.
 */
export function fluxoPopulacao(ctx, pop, linhasBase) {
  const n = ctx.n;
  const ESC = ctx.escala;
  const semFat = fatoresSem(ctx, 1);
  const grupos = new Map();
  for (const l of linhasBase) {
    const f = l.fat ?? semFat;
    const g = grupos.get(f);
    if (g) g.q += BigInt(l.q);
    else grupos.set(f, { f, q: BigInt(l.q) });
  }
  const ativos = new Array(n + 1).fill(0n);
  const ret = new Array(n + 1).fill(0n);
  const ingTot = new Array(n + 1).fill(0n);
  const Ls = new Array(n + 1).fill(0n);
  const Lr = new Array(n + 1).fill(0n);
  const lotes = [];
  const ing = pop?.ing ?? null;
  for (let t = 1; t <= n; t++) {
    let s = 0n;
    let r = 0n;
    let a = 0n;
    for (const g of grupos.values()) {
      const f = g.f;
      s += g.q * ((t === 1 ? ESC : f.Rg[t - 1]) - f.Rgp[t]);
      r += g.q * (f.Rgp[t] - f.Rg[t]);
      a += g.q * f.Rg[t];
    }
    for (const lt of lotes) {
      const f = lt.fat;
      if (t === lt.t0) continue;
      s += lt.ingS * (f.Rg[t - 1] - f.Rgp[t]) / ESC;
      r += lt.ingS * (f.Rgp[t] - f.Rg[t]) / ESC;
      a += lt.ingS * f.Rg[t] / ESC;
    }
    Ls[t] = s;
    Lr[t] = r;
    ret[t] = r;
    if (ing) {
      const u = t - ing.atraso;
      let rep = 0n;
      if (u >= 1) {
        const base = ing.motivos === "saidas" ? Ls[u] : ing.motivos === "aposentadorias" ? Lr[u] : Ls[u] + Lr[u];
        rep = rdiv(base * ing.pct, E8);
      }
      const plano = BigInt(ing.plano.get(t) ?? 0) * ESC;
      const qt = plano + rep;
      if (qt > 0n) {
        const coorte = coorteDoMes(ctx, pop, t);
        const regra = pop.apos?.porCoorte.get(coorte) ?? null;
        const meses = pop.apos?.ingressantesMeses ?? null;
        const te = regra && meses !== null ? t + meses + pop.apos.atraso : null;
        const fat = regra && te !== null && te <= n ? fatores(ctx, regra.fp, te, t) : fatoresSem(ctx, t);
        lotes.push({ t0: t, ingS: qt, coorte, te: fat.te, fat, regra: fat.te !== null ? regra : null, plano, rep });
        ingTot[t] = qt;
        a += qt * fat.Rg[t] / ESC;
      }
    }
    ativos[t] = a;
  }
  return { lotes, ativos, ret, ingTot };
}
