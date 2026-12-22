// Diferença de arredondamento (δ) por ponto de arredondamento (especificação da memória de cálculo, seção 4.1; ADR 0003,
// Emenda 2). δ de um ponto = valor arredondado − valor exato local, em unidades inteiras de UM NANOREAL (10^-9 R$ = 10^-7 centavo):
// inteiros somam sem erro em qualquer camada (aditivo), e o limite de um ponto (meio centavo = 5 × 10^6 unidades) deixa a soma de
// um consolidado de milhões de pontos bem abaixo de 2^53. O valor exato de cada ponto é arredondado a esta unidade (erro de
// no máximo meia unidade por ponto, 5 × 10^-10 R$); δ é definido como o inteiro obtido, então `valor = soma exata + δ` fecha
// exatamente em unidades. Módulo puro.

/** Unidades de δ por centavo (1 unidade = 1 nanoreal). */
export const UNIDADES_POR_CENTAVO = 10000000n;
const DUAS_UNIDADES = 2n * UNIDADES_POR_CENTAVO;
/** Unidades de δ por real. */
export const UNIDADES_POR_REAL = 1000000000n;
/** Nome da unidade nos contratos (nós, resultado e documentação). */
export const UNIDADE_DELTA = "nanoreal";

/** δ (inteiro, Number) de um ponto: `valor` (BigInt, centavos) arredondado de `num/den` (centavos exatos, den > 0). */
export function deltaPonto(valor, num, den) {
  // trunca em meias unidades (uma só divisão de BigInt) e arredonda ao inteiro, metade para longe do zero
  const h = Number(((valor * den - num) * DUAS_UNIDADES) / den);
  return h >= 0 ? Math.floor((h + 1) / 2) : -Math.floor((1 - h) / 2);
}

/** Valor exato de uma soma, em nanoreais (BigInt): valor em centavos × 10^7 − δ. */
export function exatoEmUnidades(centavos, delta) {
  return BigInt(centavos) * UNIDADES_POR_CENTAVO - BigInt(delta);
}

/** Texto em pt-BR de uma quantidade de nanoreais (BigInt ou inteiro) com `casas` casas de real, metade para cima; com sinal "−". */
export function textoReais(unidades, casas) {
  const u = BigInt(unidades);
  const neg = u < 0n;
  const a = neg ? -u : u;
  const passo = 10n ** BigInt(9 - casas);
  const n = (a + passo / 2n) / passo; // metade para cima
  const esc = 10n ** BigInt(casas);
  const i = String(n / esc).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  const t = `${i},${String(n % esc).padStart(casas, "0")}`;
  return neg && n !== 0n ? `−${t}` : t;
}
