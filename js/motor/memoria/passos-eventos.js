// Eventos extraordinários (#29): reinício da contagem e incorporação de parcelas em valor fixo (regras v2, seção 15).
// A parcela incorporada entra em `PAR` ao lado das parcelas percentuais, da parcela fixa e da VPNI.
import { criarFabrica, regraV2 } from "./fabrica.js";

const passo = criarFabrica("eventos");

export const PASSOS_EVENTOS = Object.freeze([
  passo("eventos.reinicio", "evento", "Reinício da contagem", "no mês do evento o contador das trilhas indicadas volta a 0; o primeiro vencimento seguinte é daqui a um ciclo", null,
    { trilhas: "trilhas que reiniciam a contagem", contador_depois: "contador depois do reinício" }, regraV2("15.2, reinício")),
  passo("eventos.incorporacao", "evento", "Incorporação de parcelas em valor fixo", "Ī = pct_incorporado × E_mes", null,
    {
      parcelas: "parcelas incorporadas", pct_incorporado: "percentual que as parcelas pagariam no mês do evento", E_mes: "valor médio esperado do vencimento no mês do evento",
      valor_incorporado: "valor fixo por servidor, daí em diante corrigido só pela revisão geral",
    }, regraV2("15.2, incorporação")),
  passo("eventos.incorporacao_herdada", "evento", "Incorporação herdada do cenário atual", "Ī herdado = valor fixo incorporado no cenário atual antes da vigência", null,
    {
      parcelas: "parcelas incorporadas no cenário atual", mes_incorporacao: "mês da incorporação no cenário atual",
      valor_incorporado: "valor fixo por servidor herdado pela proposta, corrigido só pela revisão geral desde esse mês",
    }, regraV2("15.5, herança; 23.5, item 12")),
  passo("eventos.parcela_incorporada", "PAR_inc", "Parcela incorporada paga no mês", "PAR_inc = arred( q_t × Ī_corrigido )", "PAR_inc = arred( {q_t} × {valor_incorporado_corrigido} )",
    { PAR_inc: "parcela incorporada, ao centavo", q_t: "servidores esperados no mês", valor_incorporado_corrigido: "soma dos valores incorporados por servidor, depois das revisões gerais" },
    regraV2("15.2, item 2"), "P11"),
  passo("eventos.parcelas", "PAR", "Parcelas com incorporação", "PAR = PAR_pct + PAR_fixa + PAR_vpni + PAR_inc", "PAR = {PAR_pct} + {PAR_fixa} + {PAR_vpni} + {PAR_inc}",
    { PAR: "parcelas do mês", PAR_pct: "parcelas percentuais", PAR_fixa: "parcela fixa", PAR_vpni: "VPNI", PAR_inc: "parcela incorporada" }, regraV2("15.2")),
  passo("eventos.remuneracao_base", "RB", "Remuneração-base com parcela incorporada", "RB = VEN + PARB_pct + [fixa integra] × PAR_fixa + [VPNI integra] × PAR_vpni + [incorporada integra] × PAR_inc",
    "RB = {VEN} + {PARB_pct} + {PAR_fixa × [integra]} + {PAR_vpni × [integra]} + {PAR_inc × [integra]}",
    {
      RB: "remuneração-base do mês (base do 13º e do 1/3, não é paga)", VEN: "vencimento", PARB_pct: "parcelas percentuais que integram",
      "PAR_fixa × [integra]": "parcela fixa, se integra", "PAR_vpni × [integra]": "VPNI, se integra", "PAR_inc × [integra]": "parcela incorporada, se as parcelas integravam a remuneração",
    }, regraV2("15.2, item 2")),
]);
