// Fábrica de passos do catálogo para os mecanismos da v2 (ADR 0003, seção 5.5, regra R1: um arquivo `passos-<mecanismo>.js` por
// mecanismo, registrado em `catalogo.js`). Mesmo formato dos passos do núcleo (`passos-nucleo.js`); dado puro e congelado.
// Nenhum texto começa por `=`, `+`, `-`, `@`, tabulação ou retorno de carro (parecer de segurança, P4/M1A-2).

/** `regra(secao)`: texto da regra de origem nas regras v2. */
export const regraV2 = (secao) => `regras-calculo-v2-carreira, seção ${secao}`;

/**
 * Devolve a função `passo(id, papel, nome, formula, modelo, simbolos, regra, arredonda?, extras?)` do mecanismo `mecanismo`.
 * `papel` diz onde o passo entra na árvore do mês; `arredonda` marca um ponto de arredondamento novo (nenhum nesta etapa).
 */
export function criarFabrica(mecanismo) {
  return (id, papel, nome, formula, modelo, simbolos, regra, arredonda = null, extras = {}) => Object.freeze({
    id, versao: 1, mecanismo, papel, nome, formula, modelo, simbolos: Object.freeze(simbolos), regra, arredonda,
    modeloNao: extras.modeloNao ?? null, expansao: extras.expansao ?? null,
  });
}
