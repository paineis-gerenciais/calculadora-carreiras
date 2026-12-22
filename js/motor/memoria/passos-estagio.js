// Estágio probatório (#11): passos da memória de cálculo (docs/dados/memoria-calculo.md, seção 7.3).
import { criarFabrica, regraV2 } from "./fabrica.js";

const passo = criarFabrica("estagio");

export const PASSOS_ESTAGIO = Object.freeze([
  passo("estagio.estado", "info", "Estágio probatório no mês", "conclui(t) ⇔ ce ≥ duração + atraso", null,
    {
      ce: "meses de estágio cumpridos no início do mês", duracao_mais_atraso: "duração do estágio mais atraso do efeito, em meses",
      concluido: "o estágio conclui neste mês", "trilha": "modo da trilha durante o estágio (adia ou inicia_apos)",
      "parcela só após o estágio": "parcela que só é paga depois do estágio",
    }, regraV2("3.2, itens 1, 2, 4, 5 e 6")),
  passo("estagio.efeito", "evento", "Efeito do estágio no mês da conclusão", "w·p → destino; w·(1 − p) fica", null,
    {
      eixo: "eixo em que o efeito anda", passos: "posições que o efeito anda", p: "taxa de êxito do efeito",
      de: "posição mais provável antes do efeito", para: "posição mais provável depois do efeito",
    }, regraV2("3.2, item 3")),
]);
