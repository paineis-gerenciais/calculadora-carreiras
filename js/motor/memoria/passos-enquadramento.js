// Enquadramento avançado (#28) e posição de ingresso por cargo (#30): passos de evento da memória de cálculo.
import { criarFabrica, regraV2 } from "./fabrica.js";

const enq = criarFabrica("enquadramento");
const cargos = criarFabrica("cargos");

export const PASSOS_ENQUADRAMENTO = Object.freeze([
  enq("enquadramento.busca", "evento", "Busca por eixo no enquadramento", "destino = a primeira célula, no eixo de prioridade e depois no outro eixo, com valor igual ou maior que o da origem", null,
    { criterio: "critério de busca da proposta", eixo_prioridade: "eixo percorrido primeiro" }, regraV2("14.2, item a")),
  enq("enquadramento.salto", "evento", "Saltos por tempo no cargo", "destino = destino achado + passos da faixa de tempo atingida, limitado ao topo do eixo", null,
    {
      tempo_base: "tempo no cargo (ou de serviço) na base, em meses", coluna: "coluna da base usada", tempo_na_vigencia: "tempo base mais os meses até a vigência",
      passos: "passos da faixa atingida (0 = nenhuma)", eixo_saltos: "eixo em que os passos são somados", faixas: "faixas do cadastro (tempo mínimo: passos)",
    }, regraV2("14.2, item b")),
  enq("enquadramento.parcela_pendente", "evento", "Parte do ganho do enquadramento ainda não paga", "desconto = (1 − f) × ganho; o vencimento esperado é o valor da célula menos o desconto", null,
    {
      ganho: "ganho esperado do enquadramento por servidor (valor de destino menos valor de origem, só se positivo)", f: "parte do ganho já paga neste mês",
      pendente: "parte ainda não paga (1 − f)", desconto: "valor descontado do vencimento esperado; não é corrigido pela revisão geral",
    }, regraV2("14.2, item c")),
]);

export const PASSOS_CARGOS = Object.freeze([
  cargos("cargos.posicao", "evento", "Posição de ingresso pelo cargo", "a linha sem posição entra na posição do cargo no cenário atual, como ingressante (contadores em 0)", null,
    { cargo: "código do cargo na base", posicao: "posição do cargo no cenário atual", estado: "estado inicial de ingressante" }, regraV2("16.2")),
]);
