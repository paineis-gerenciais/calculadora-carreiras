import { E8 } from "./numero.js";
// Inativos e pensionistas (etapa 6, PR 2, #15): partes puras do cálculo. Regras: docs/dados/regras-calculo-v2-populacao-fiscal.md, seções 6 e 20.5.

/**
 * 13º dos inativos no mês `m` (índice 1 a n), no cronograma do 13º dos ativos do estudo (seção 20.5).
 * `ta`: mês do horizonte em que o grupo passou a receber (aposentados gerados) ou 0 para quem já recebia na posição (base de inativos).
 * Devolve `null` (nada a pagar no mês) ou `{ w12, par, adv, iRef }`:
 *  - `w12`: peso em doze avos, 12 para quem recebeu o ano todo e `13 − k_a` para quem começou no ano (k_a = mês do ano da 1ª parcela de provento);
 *  - `par`: o mês paga a 1ª parcela (`p1 × provento do mês`);
 *  - `adv`: dezembro desconta a antecipação (`p1 × valor por beneficiário em iRef × beneficiários vivos em dezembro`);
 *  - `iRef`: mês do horizonte do valor antecipado (mês da 1ª parcela, ou o mês 1 se ela cai antes do horizonte).
 */
export function plano13(ctx, m, ta) {
  const c = ctx.cfg.d13;
  if (!c.ativo) return null;
  const k = ctx.k[m];
  const mesmoAno = ta > 0 && ctx.exDe[m] === ctx.exDe[ta];
  const w12 = mesmoAno ? BigInt(13 - ctx.k[ta]) : 12n;
  if (c.mes1 === null) return k === 12 ? { w12, par: false, adv: false, iRef: 0 } : null;
  // quem começou a receber depois do mês da 1ª parcela recebeu a antecipação como ativo (entra no 13º dos que saem)
  const jaRecebia = !mesmoAno || ctx.k[ta] <= c.mes1;
  if (k === 12) return { w12, par: false, adv: jaRecebia, iRef: ctx.iRef[m] };
  if (ctx.tM1[m] === m && m >= 1 && jaRecebia && m >= Math.max(ta, 1)) return { w12, par: true, adv: false, iRef: m };
  return null;
}

/** Numerador do 13º do mês sobre o denominador `den × 12 × E8` (`den` = o do provento), dado o valor exato `termo` do mês. */
export function numerador13(ctx, plano, termo, antecipado) {
  const A = ctx.cfg.d13.A;
  if (plano.par) return A * plano.w12 * termo;
  return E8 * plano.w12 * termo - (plano.adv ? A * plano.w12 * antecipado : 0n);
}
