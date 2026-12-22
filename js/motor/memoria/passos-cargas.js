// Tabelas por carga horária (#14) e hora-aula (#27): passos da memória de cálculo.
import { criarFabrica, regraV2 } from "./fabrica.js";

const passoCarga = criarFabrica("carga_horaria");
const passoHora = criarFabrica("hora_aula");

export const PASSOS_CARGAS = Object.freeze([
  passoCarga("carga_horaria.tabela", "info", "Tabela da carga horária da linha", "a linha usa a tabela da sua carga horária", null,
    { carga: "carga horária semanal da linha, em horas", versao: "início de vigência da versão de tabela usada" }, regraV2("6.2")),
]);

export const PASSOS_HORA_AULA = Object.freeze([
  passoHora("hora_aula.valor_mensal", "celula", "Valor mensal da hora-aula", "V_mensal = V × h", "V_mensal = {V} × {h}",
    { V_mensal: "valor mensal da célula, sem arredondar", V: "valor da hora-aula da célula, com as revisões gerais", h: "horas-aula por mês da carga" }, regraV2("7.2")),
]);
