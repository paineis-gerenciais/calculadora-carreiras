// VPNI absorvível (#23): passos da memória de cálculo. O pagamento entra em `PAR` ao lado das parcelas percentuais e da parcela fixa;
// a VPNI não é base de parcela percentual (sem cascata) e integra a remuneração-base só se o bloco `vpni` marca `integra_remuneracao`.
import { criarFabrica, regraV2 } from "./fabrica.js";

const passo = criarFabrica("vpni");

export const PASSOS_VPNI = Object.freeze([
  passo("vpni.pagamento", "PAR_vpni", "VPNI paga no mês", "PAR_vpni = arred( q_t × u_esp )", "PAR_vpni = arred( {q_t} × {u_esp} )",
    { PAR_vpni: "VPNI paga no mês, ao centavo", q_t: "servidores esperados", u_esp: "valor esperado da VPNI por servidor, depois das absorções" }, regraV2("10.2, pagamento"), "P10"),
  passo("vpni.parcelas", "PAR", "Parcelas com VPNI", "PAR = PAR_pct + PAR_fixa + PAR_vpni", "PAR = {PAR_pct} + {PAR_fixa} + {PAR_vpni}",
    { PAR: "parcelas do mês", PAR_pct: "parcelas percentuais", PAR_fixa: "parcela fixa", PAR_vpni: "VPNI" }, regraV2("10.2, pagamento")),
  passo("vpni.remuneracao_base", "RB", "Remuneração-base com VPNI", "RB = VEN + PARB_pct + [fixa integra] × PAR_fixa + [VPNI integra] × PAR_vpni",
    "RB = {VEN} + {PARB_pct} + {PAR_fixa × [integra]} + {PAR_vpni × [integra]}",
    {
      RB: "remuneração-base do mês (base do 13º e do 1/3, não é paga)", VEN: "vencimento", PARB_pct: "parcelas percentuais que integram",
      "PAR_fixa × [integra]": "parcela fixa, se integra", "PAR_vpni × [integra]": "VPNI, se integra",
    }, regraV2("10.2 e 2.4")),
  passo("vpni.absorcao", "evento", "Correção ou absorção da VPNI no mês", "revisão geral: u = arred(u × (1 + r)) ou, se absorve, u = max(0, u − a × Δ); demais tipos: u = max(0, u − a × Δ)", null,
    { tipo: "o que mexeu na VPNI neste mês", absorcao_pct: "fração de cada aumento que absorve a VPNI", u_antes: "valor esperado da VPNI antes, por servidor", u_depois: "valor esperado da VPNI depois, por servidor" },
    regraV2("10.2, itens 1 a 4")),
]);
