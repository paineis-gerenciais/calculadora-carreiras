// Várias trilhas no mesmo eixo (#19) e janelas por data (#25): passos da memória de cálculo.
import { criarFabrica, regraV2 } from "./fabrica.js";

const passoT = criarFabrica("trilhas");
const passoJ = criarFabrica("janela");

export const PASSOS_TRILHAS = Object.freeze([
  passoT("trilhas.mesmo_eixo", "evento", "Trilhas do mesmo eixo vencendo no mesmo mês", "as trilhas aplicam-se em sequência, na ordem de cadastro; a não acumulação descarta as demais da lista", null,
    { eixo: "eixo das trilhas", aplicadas: "trilhas que valeram, em ordem", descartadas: "trilhas descartadas pela não acumulação" }, regraV2("8.2")),
  passoT("trilhas.atraso_decimal", "info", "Atraso médio decimal: dois grupos exatos", "μ = a + φ; peso (1 − φ) com atraso a e peso φ com atraso a + 1; cada sub-linha é uma linha comum com a quantidade multiplicada pelo peso", null,
    { μ: "atraso médio da trilha, em meses", a: "parte inteira de μ", φ: "parte fracionária de μ" }, "regras-calculo-v2-populacao-fiscal, seção 9.1"),
]);

export const PASSOS_JANELAS = Object.freeze([
  passoJ("janela.estado", "evento", "Mecanismo ligado ou desligado por data", "ativo(m) = desde ≤ m ≤ ate; fora da janela o mecanismo não conta, não vence e não paga", null,
    { mecanismo: "trilha, parcela, ganho depois do topo, ADE ou VPNI", desde: "primeiro mês ativo (vazio = sem limite)", ate: "último mês ativo (vazio = sem limite)" }, regraV2("12.2")),
]);
