// Suspensões da contagem (#24): passo da memória de cálculo. A premissa (`PREMISSA_SUSPENSAO`) aparece como aviso do resultado e da linha.
import { criarFabrica, regraV2 } from "./fabrica.js";

const passo = criarFabrica("suspensoes");

export const PASSOS_SUSPENSOES = Object.freeze([
  passo("suspensoes.coortes", "info", "Suspensão da contagem em curso (premissa)", "a coorte afetada não conta o mês; a linha é a soma das coortes antes do arredondamento", null,
    {
      suspensao: "nome da suspensão", pct_servidores: "parte dos servidores afastados (premissa, não vem da base)", efeito: "congela: retoma de onde parou; zera: recomeça do 0",
      mes_da_suspensao: "mês da suspensão", meses: "duração da suspensão, em meses", trilhas: "trilhas afetadas",
    }, regraV2("11.2")),
]);
