// Adicional de desempenho por faixas (ADE, #21): passo da memória de cálculo. O dinheiro sai pelos passos normais do mês: o percentual
// do ADE entra em `pct_t` (`nucleo.pct_parcelas`) e o pagamento em `PAR_pct` (`nucleo.parcelas_pct`), com um único arredondamento.
import { criarFabrica, regraV2 } from "./fabrica.js";

const passo = criarFabrica("ade");

export const PASSOS_ADE = Object.freeze([
  passo("ade.percentual", "evento", "Percentual esperado do ADE no mês",
    "ade_m = p × Σ c(j) × A'(N0 + j + 1) (a última avaliação é satisfatória) ou Σ c(j) × A'(N0 + j)", null,
    {
      N0: "avaliações acumuladas da linha na base", y: "resultados de avaliação já em vigor no mês", p: "chance de cada avaliação anual ser satisfatória",
      "w(j)": "chance de j das avaliações anteriores serem satisfatórias", "A(j)": "percentual aplicado com as avaliações acumuladas correspondentes",
      teto_conjunto: "o que sobra do teto conjunto com as parcelas por tempo", pct_do_maximo: "parte da tabela de faixas que vira valor efetivo",
    }, regraV2("9.2"), null, { expansao: "ade" }),
]);
