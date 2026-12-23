// Sensibilidade (etapa 7, #18): passos da conta escrita de cada rodada (regras de população e fiscal, seção 22.9). Só na tabela de método.
import { criarFabrica } from "./fabrica.js";

const passo = criarFabrica("sensibilidade");
const R = (secao) => `regras-calculo-v2-populacao-fiscal, seção ${secao}`;

export const PASSOS_SENSIBILIDADE = Object.freeze([
  passo("sensibilidade.rodada", "info", "Medidas de uma rodada", "M1 = Σ exercícios (proposta − atual); M2 = M1 dos três exercícios da vigência; M3 = maior %limite da LRF", null,
    { M1: "impacto acumulado no horizonte", M2: "impacto do exercício da vigência e dos dois seguintes", M3: "maior percentual do limite da LRF entre os quadrimestres da proposta" }, R("9.2")),
  passo("sensibilidade.extremos", "info", "Cenário-limite combinado", "cada parâmetro vai ao lado (mínimo ou máximo) que mais aumenta, ou mais reduz, o impacto acumulado medido nas rodadas individuais", null,
    { lado: "mínimo ou máximo da faixa do parâmetro" }, R("9.2")),
]);
