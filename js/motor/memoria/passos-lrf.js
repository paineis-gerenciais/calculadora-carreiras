// LRF (etapa 7, #17): passos da conta escrita da despesa com pessoal por quadrimestre. Só aparecem na tabela de método; a conta com
// valores vem de `contaLrf` (lrf.js), refeita a partir das séries do resultado (regras de população, seção 21.5).
import { criarFabrica } from "./fabrica.js";

const passo = criarFabrica("lrf");
const R = (secao) => `regras-calculo-v2-populacao-fiscal, seção ${secao}`;

export const PASSOS_LRF = Object.freeze([
  passo("lrf.rcl", "info", "RCL do quadrimestre", "RCL = (8 × RCL(y−1) + 4 × RCL(y)) ÷ 12 em abril; (4 × RCL(y−1) + 8 × RCL(y)) ÷ 12 em agosto; RCL(y) em dezembro", null,
    { RCL: "receita corrente líquida dos 12 meses do quadrimestre (hipótese de receita igual em todos os meses)", "RCL(y)": "RCL do exercício, informada ou projetada" }, R("8.3")),
  passo("lrf.competencia", "info", "Ajuste de competência", "AJ = Σ (meses do exercício na janela ÷ 12) × X(exercício) − X pago na janela", null,
    { AJ: "ajuste do 13º e do 1/3 de férias ao regime de competência", X: "13º e 1/3 de férias dos ativos; 13º dos inativos" }, R("8.3")),
  passo("lrf.dtp", "info", "Despesa total com pessoal", "DTP = ATIV + AJ + INAT + AJ − NC − DED + OUT", null,
    { ATIV: "despesa com ativos nos 12 meses", INAT: "despesa com inativos e pensionistas nos 12 meses (sempre somada)", NC: "inativos não computados", DED: "deduções informadas", OUT: "outras despesas com pessoal informadas" }, R("8.3")),
  passo("lrf.limite", "info", "Limite do Poder", "L = limite% × RCL", null, { L: "limite de despesa com pessoal do Poder", "limite%": "percentual do art. 20 ou o informado" }, R("8.2")),
  passo("lrf.faixa", "info", "Percentual do limite e faixa", "%limite = DTP ÷ L; normal até 90%, alerta até 95%, prudencial até 100%, excedido acima", null,
    { "%limite": "despesa sobre o limite", faixa: "normal, alerta, prudencial ou excedido (comparações estritas, frações exatas)" }, R("8.2")),
]);
