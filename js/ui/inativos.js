// Totais com os inativos gerados pela aposentadoria por regra (etapa 6, regras de população, seções 4 e 19.3; decisão do usuário: a chave
// `somar` é o padrão). O motor devolve `mensal.total` só com os ativos e `totalComInativos` com os dois; as telas e as exportações leem
// `mensal.total`, então o resultado que elas veem é este: `mensal.total` já com os inativos, `mensal.inativos` (proventos, 13º e encargos
// dos aposentados gerados) e `mensal.ativosTotal` (o total só dos ativos). Sem aposentadoria nada muda: o resultado volta igual.
// O resultado original fica em `bruto`: a Memória de Cálculo conta o que o motor rastreia (os ativos) e confere com ele.

/**
 * Resultado com a visão dos inativos (regras de população, 20.3). Modo `somar`: `mensal.total` já com os inativos (base e aposentados
 * gerados), `mensal.ativosTotal` e `mensal.inativos`. Modo `a_parte`: `mensal.total` fica só com os ativos (`ativosTotal` igual a ele),
 * `mensal.inativos` traz o total do bloco da conta à parte e `cen.inativos.mensal` os componentes. Sem inativos, o resultado volta igual.
 */
export function comInativos(res) {
  if (!res?.carreiras?.some((c) => c.cenarios.some((x) => Array.isArray(x.totalComInativos)))) return res;
  const aParte = res.inativos?.modo === "a_parte";
  return {
    ...res,
    bruto: res,
    carreiras: res.carreiras.map((c) => ({
      ...c,
      cenarios: c.cenarios.map((x) => {
        if (!Array.isArray(x.totalComInativos)) return x;
        const bloco = x.inativos?.mensal?.total ?? x.inativosGerados?.mensal?.total ?? x.totalComInativos.map(() => 0);
        return { ...x, contaAParte: aParte, mensal: { ...x.mensal, total: aParte ? x.mensal.total : x.totalComInativos, ativosTotal: x.mensal.total, inativos: bloco } };
      }),
    })),
  };
}

/** O resultado está no modo da conta à parte (os inativos não somam ao total)? */
export const contaAParte = (res) => res?.inativos?.modo === "a_parte";

/** O resultado que a Memória de Cálculo rastreia (só os ativos): o `bruto` do motor. */
export const resultadoDoMotor = (res) => res?.bruto ?? res;

/** Série mensal dos inativos que SOMA ao total do cenário (modo `somar`); `null` na conta à parte ou sem inativos. */
export const inativosNoTotal = (cen) => (Array.isArray(cen?.mensal?.inativos) && !cen.contaAParte ? cen.mensal.inativos : null);

/** Algum cenário do resultado tem o bloco dos inativos (base ou aposentados gerados), em qualquer modo (contrato, regras de população 20.3)? */
export const temInativos = (res) => Boolean(res?.carreiras?.some((c) => c.cenarios.some((x) => Array.isArray(x.mensal?.inativos))));

/** Algum cenário soma os inativos ao total (modo `somar`: a decomposição Ativos e Inativos e a coluna dos inativos aparecem)? */
export const temInativosNoTotal = (res) => Boolean(res?.carreiras?.some((c) => c.cenarios.some((x) => inativosNoTotal(x))));

/** Algum cenário tem o bloco "Inativos e pensionistas (conta à parte)" (modo `a_parte`)? */
export const temBlocoAParte = (res) => Boolean(res?.carreiras?.some((c) => c.cenarios.some((x) => x.contaAParte && Array.isArray(x.mensal?.inativos))));

/** O resultado tem inativos da base (planilha) em algum cenário? Muda o texto: "inativos e pensionistas" em vez de "inativos gerados". */
export const temBaseInativos = (res) => Boolean(res?.carreiras?.some((c) => c.cenarios.some((x) => x.inativosBase)));

/** Rótulo dos inativos nas telas, planilhas e slides: com base de inativos, "inativos e pensionistas"; só com aposentadorias, "inativos gerados". */
export const rotuloInativos = (res) => (temBaseInativos(res) ? 'inativos e pensionistas' : 'inativos gerados (aposentadorias)');

/** Soma de uma série mensal. */
const soma = (xs) => xs.reduce((s, v) => s + v, 0);

/** `{ ativos, inativos }` no horizonte inteiro (centavos) de um cenário; `null` sem inativos somados ao total (inclui a conta à parte). */
export function decomposicao(cen) {
  const ina = inativosNoTotal(cen);
  if (!ina) return null;
  return { ativos: soma(cen.mensal.ativosTotal), inativos: soma(ina) };
}

/**
 * Bloco "Inativos e pensionistas (conta à parte)" de um cenário: série mensal (centavos), componentes e beneficiários; `null` se o
 * cenário não está na conta à parte. Nenhum número daqui entra no total dos ativos.
 */
export function blocoAParte(cen) {
  if (!cen?.contaAParte || !Array.isArray(cen.mensal?.inativos)) return null;
  const m = cen.inativos?.mensal ?? {};
  return { total: cen.mensal.inativos, proventos: m.proventos ?? null, decimo_terceiro: m.decimo_terceiro ?? null, encargos: m.encargos ?? null, beneficiarios: cen.inativos?.beneficiarios ?? null };
}

export const AVISO_A_PARTE_APOSENTADORIA = 'Com aposentadorias por regra ligadas e a conta à parte, os ativos caem e a despesa migra para o bloco dos inativos: o total dos ativos sozinho não mostra economia real.';

/** Alguma carreira tem aposentadoria por regra ligada? */
export const temAposentadoriaPorRegra = (estudo) => (estudo?.carreiras ?? []).some((c) => c.movimentacao?.aposentadorias?.ativa);
