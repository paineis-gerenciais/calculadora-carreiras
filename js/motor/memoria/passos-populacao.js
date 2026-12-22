// População (etapa 6, #16, #20, #22): aposentadoria por regra, provento, ingressos, cotas e coortes. Eventos que explicam, não somam;
// a conta do 13º do ingressante e a do provento seguem as regras de população (docs/dados/regras-calculo-v2-populacao-fiscal.md, seções 3, 4, 5 e 7).
import { criarFabrica } from "./fabrica.js";

const passo = criarFabrica("populacao");
const R = (secao) => `regras-calculo-v2-populacao-fiscal, seção ${secao}`;

export const PASSOS_POPULACAO = Object.freeze([
  passo("populacao.coorte", "info", "Coorte da linha", "a coorte escolhe a regra de aposentadoria e as parcelas que a linha recebe", null,
    { coorte: "código da coorte da linha na base", regra: "regra de aposentadoria da coorte" }, R("3")),
  passo("populacao.aposentadoria", "info", "Aposentadoria no mês", "Ret_t = Q × r^(t−1) × (g_{t−1} − g_t); A_t = Q × r^(t−1) × g_t", null,
    {
      mes_aposentadoria: "primeiro mês de provento", aposentados_do_mes: "servidores esperados que deixam os ativos neste mês", adesao_anual: "parte dos elegíveis que se aposenta por ano",
      ativos_restantes: "servidores esperados que seguem ativos",
    }, R("4.2")),
  passo("populacao.provento", "info", "Provento dos aposentados gerados", "provento = percentual × (V × (1 + pct_int congelado) + parcela fixa)", null,
    {
      paridade: "com paridade o provento acompanha a tabela; sem paridade fica congelado e segue o índice", percentual_provento: "parte da remuneração que vira provento", extincao_anual: "extinção anual dos benefícios",
      fonte_do_valor: "de onde vem o valor por pessoa no mês", indice_do_mes: "índice dos benefícios sem paridade no mês", decimo_terceiro: "13º dos aposentados no mês", encargos: "encargos dos aposentados no mês",
    }, R("4.2, passo 5")),
  passo("populacao.ingresso", "info", "Ingresso de servidores no mês", "Ing_t = plano_t + reposição × saídas e aposentadorias (L_{t−atraso})", null,
    { mes_ingresso: "mês do ingresso", plano: "servidores do plano de concurso", reposicao: "servidores de reposição", ingressantes: "servidores esperados que entram no mês", coorte: "coorte do ingresso" }, R("5.2")),
  passo("populacao.cota", "info", "Rateio da cota de vagas", "f = vagas ÷ candidatos (no máximo 1); cada candidato avança pela fração f", null,
    { vagas: "vagas da janela", candidatos: "servidores que cumpriram os requisitos e aguardam vaga", fracao: "fração de cada candidato que avança", movidos: "servidores esperados que avançam", ficaram: "candidatos que ficam para a próxima janela", pool: "grupo da cota" }, R("7.3")),
]);
