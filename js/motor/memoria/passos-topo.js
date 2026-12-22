// Ganho depois do topo (#12): passos da memória de cálculo. O dinheiro sai pelos passos normais do mês: o valor da célula do
// estado `(posição, k)` entra como último elo da cadeia da célula (`nucleo.celula`) e pelo valor esperado (`nucleo.valor_esperado`).
import { criarFabrica, regraV2 } from "./fabrica.js";

const passo = criarFabrica("apos_topo");

export const PASSOS_TOPO = Object.freeze([
  passo("apos_topo.ganho", "evento", "Ganho depois do topo no mês", "quem está no topo e completou o intervalo passa de k a k + 1 ganhos", null,
    {
      forma: "somado: 1 + k × x; composto: (1 + x)^k", pct: "percentual de cada ganho", cada_meses: "meses entre ganhos",
      max_vezes: "máximo de ganhos",
    }, regraV2("4.2, itens 3 e 4")),
  passo("apos_topo.inicial", "info", "Ganhos depois do topo de quem já está no topo na base", "k e g vêm da base; sem a coluna, k = 0 e g = 0", null,
    {
      ganhos_recebidos: "ganhos já recebidos", origem_ganhos: "de onde vem o número de ganhos (coluna da base ou padrão 0)",
      meses_desde_ultimo: "meses desde a chegada ao topo ou desde o último ganho", origem_meses: "de onde vem o número de meses (coluna da base ou padrão 0)",
    }, regraV2("4.2, item 2 e CA-12.2")),
  passo("apos_topo.celula", "celula", "Valor da célula com ganhos depois do topo", "V_ef(s, k) = arred( V(s, m) × F_k )", null,
    { V_ef: "valor da célula com os ganhos, ao centavo", V: "valor da célula sem os ganhos", F_k: "fator dos k ganhos" }, regraV2("4.2, item 4")),
]);
