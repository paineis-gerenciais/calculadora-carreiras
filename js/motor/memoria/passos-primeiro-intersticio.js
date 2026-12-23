// Primeiro interstício diferente (#13): passo da memória de cálculo. O vencimento em si aparece em `nucleo.evento_trilha`.
import { criarFabrica, regraV2 } from "./fabrica.js";

const passo = criarFabrica("primeiro_intersticio");

export const PASSOS_PRIMEIRO_INTERSTICIO = Object.freeze([
  passo("primeiro_intersticio.ciclo", "evento", "Primeiro interstício da trilha", "ciclo = primeiro interstício + atraso enquanto primeiro_ciclo = sim; depois, interstício + atraso", null,
    {
      trilha: "trilha que venceu", primeiro_ciclo: "a linha ainda estava no primeiro período da trilha", contador: "meses cumpridos no início do mês",
      ciclo_primeiro: "primeiro interstício mais atraso, em meses", ciclo_normal: "interstício mais atraso das vezes seguintes, em meses",
    }, regraV2("5.2")),
]);
