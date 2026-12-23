// Catálogo de passos do núcleo do cálculo (v1): dado puro, congelado (ADR 0003, seção 5.4; conteúdo em
// docs/dados/memoria-calculo.md, seção 3). Cada passo traz o nome, a fórmula com símbolos, o modelo com marcadores `{símbolo}`
// que a conta com valores preenche, os símbolos e a regra de origem. Nenhum texto começa por `=`, `+`, `-`, `@`, tabulação
// ou retorno de carro (parecer de segurança, P4/M1A-2). Os textos ficam aqui, fora dos nós: tela, Excel e PDF usam os mesmos.
//
// `papel` diz onde o passo entra na árvore de um mês; `arredonda` marca os pontos P1 a P9 da especificação (seção 4.1).
const MEC = "nucleo";
const R = (secao) => `regras-calculo, seção ${secao}`;

// `extras`: `modeloNao` (texto da conta quando o termo `incide` vale "não": a conta escrita nunca mostra aritmética que não
// reproduz o resultado) e `expansao` ("pares" ou "parcelas": a conta lista os termos que o nó traz, em número variável).
const passo = (id, papel, nome, formula, modelo, simbolos, regra, arredonda = null, extras = {}) => Object.freeze({
  id, versao: 1, mecanismo: MEC, papel, nome, formula, modelo, simbolos: Object.freeze(simbolos), regra, arredonda,
  modeloNao: extras.modeloNao ?? null, expansao: extras.expansao ?? null,
});

const D13_SIMBOLOS = {
  D13: "13º salário do mês, ao centavo", RB: "remuneração-base do mês", "1−r": "parte dos servidores que sai no mês",
  k: "mês do ano (1 a 12)", p_1: "percentual da primeira parcela", RB_ref: "remuneração-base do mês da primeira parcela",
  "q_t/q_ref": "servidores esperados no mês sobre os do mês de referência",
};

export const PASSOS_NUCLEO = Object.freeze([
  passo("nucleo.permanencia", "q_t", "Servidores esperados no mês", "q_t = Q × r^(t−1)", "q_t = {Q} × {r^(t−1)}",
    { q_t: "servidores esperados no mês", Q: "servidores da linha na posição inicial", "r^(t−1)": "parte que permanece até o mês" }, R("9")),
  passo("nucleo.valor_esperado", "E", "Valor médio esperado da posição", "E = Σ w(s) × V(s,m)", null,
    { E: "valor médio esperado das posições", "w(s)": "parte dos servidores na posição s", "V(s,m)": "valor da célula s no mês m", desconto_pendente: "parte do ganho do enquadramento ainda não paga, descontada (só com ganho parcelado)" }, R("5"), null, { expansao: "pares" }),
  passo("nucleo.celula", "celula", "Valor da célula no mês", "V(s,m) = valor da versão, depois de cada revisão geral", null,
    { "V(s,m)": "valor da célula s no mês m" }, R("3")),
  passo("nucleo.evento_trilha", "evento", "Vencimento de trilha no mês", "contador ≥ ciclo: a trilha vence; êxito p", null,
    { contador: "meses cumpridos no eixo", ciclo: "interstício mais atraso", p: "taxa de êxito" }, R("4.4")),
  passo("nucleo.enquadramento", "enquadramento", "Enquadramento no mês da vigência", "posição na proposta = regra de enquadramento(posição no atual)", null,
    { w: "parte dos servidores que muda de posição" }, R("7")),
  passo("nucleo.vencimento", "VEN", "Vencimento do mês", "VEN = arred( q_t × E )", "VEN = arred( {q_t} × {E} )",
    { VEN: "vencimento do mês, ao centavo", q_t: "servidores esperados no mês", E: "valor médio esperado" }, R("8"), "P1"),
  passo("nucleo.pct_parcelas", "pct_t", "Percentual das parcelas do mês", "pct_t = Σ percentuais das parcelas do mês", null,
    { pct_t: "soma dos percentuais das parcelas", pct_int_t: "parte que integra a remuneração" }, R("6"), null, { expansao: "parcelas" }),
  passo("nucleo.parcelas_pct", "PAR_pct", "Parcelas percentuais", "PAR_pct = arred( q_t × pct_t × E )", "PAR_pct = arred( {q_t} × {pct_t} × {E} )",
    { PAR_pct: "parcelas percentuais, ao centavo", q_t: "servidores esperados", pct_t: "percentual das parcelas", E: "valor médio esperado" }, R("8"), "P2"),
  passo("nucleo.parcela_fixa", "PAR_fixa", "Parcela fixa", "PAR_fixa = arred( q_t × fixa_m )", "PAR_fixa = arred( {q_t} × {fixa_m} )",
    { PAR_fixa: "parcela fixa, ao centavo", q_t: "servidores esperados", fixa_m: "parcela fixa do mês, com as revisões gerais" }, R("6"), "P3"),
  passo("nucleo.parcelas", "PAR", "Parcelas", "PAR = PAR_pct + PAR_fixa", "PAR = {PAR_pct} + {PAR_fixa}",
    { PAR: "parcelas do mês", PAR_pct: "parcelas percentuais", PAR_fixa: "parcela fixa" }, R("8")),
  passo("nucleo.parcela_base_pct", "PARB_pct", "Parcelas percentuais que integram a remuneração", "PARB_pct = arred( q_t × pct_int_t × E )", "PARB_pct = arred( {q_t} × {pct_int_t} × {E} )",
    { PARB_pct: "parte das parcelas que integra a remuneração (não é paga)", q_t: "servidores esperados", pct_int_t: "percentual que integra", E: "valor médio esperado" }, R("8"), "P4"),
  passo("nucleo.remuneracao_base", "RB", "Remuneração-base", "RB = VEN + PARB_pct + [fixa integra] × PAR_fixa", "RB = {VEN} + {PARB_pct} + {PAR_fixa × [integra]}",
    { RB: "remuneração-base do mês (base do 13º e do 1/3, não é paga)", VEN: "vencimento", PARB_pct: "parcelas percentuais que integram", "PAR_fixa × [integra]": "parcela fixa, se integra" }, R("8A")),
  passo("nucleo.d13_mes", "D13", "13º salário do mês", "D13 = 13º salário do mês, ao centavo", null,
    { D13: "13º salário do mês" }, R("8A.2")),
  passo("nucleo.d13_desligado", "D13", "13º salário desligado", "D13 = 0 (sem 13º)", null, { D13: "13º salário do mês" }, R("8A")),
  passo("nucleo.d13_dezembro", "D13", "13º salário em dezembro", "D13 = arred( RB )", "D13 = arred( {RB} )", D13_SIMBOLOS, R("8A.2"), "P5"),
  passo("nucleo.d13_proporcional", "D13", "13º salário proporcional de quem sai", "D13 = arred( RB × (1−r) × k/12 )", "D13 = arred( {RB} × {1−r} × {k}/12 )", D13_SIMBOLOS, R("8A.2"), "P5"),
  passo("nucleo.d13_parcelado_primeira", "D13", "13º salário: primeira parcela", "D13 = arred( p_1 × RB + (1−r) × ( RB × k/12 − p_1 × RB_ref × q_t/q_ref ) )",
    "D13 = arred( {p_1} × {RB} + {1−r} × ( {RB} × {k}/12 − {p_1} × {RB_ref} × {q_t/q_ref} ) )", D13_SIMBOLOS, R("8A.2"), "P5"),
  passo("nucleo.d13_parcelado_meio", "D13", "13º salário: proporcional de quem sai depois da primeira parcela", "D13 = arred( (1−r) × ( RB × k/12 − p_1 × RB_ref × q_t/q_ref ) )",
    "D13 = arred( {1−r} × ( {RB} × {k}/12 − {p_1} × {RB_ref} × {q_t/q_ref} ) )", D13_SIMBOLOS, R("8A.2"), "P5"),
  passo("nucleo.d13_parcelado_dezembro", "D13", "13º salário: acerto de dezembro", "D13 = arred( RB − p_1 × RB_ref × q_t/q_ref )",
    "D13 = arred( {RB} − {p_1} × {RB_ref} × {q_t/q_ref} )", D13_SIMBOLOS, R("8A.2"), "P5"),
  passo("nucleo.ferias", "FER", "1/3 de férias", "FER = arred( RB × f_k / 3 )", "FER = arred( {RB} × {f_k} / 3 )",
    { FER: "1/3 de férias do mês, ao centavo", RB: "remuneração-base", f_k: "participação do mês nas férias" }, R("8A.3"), "P6"),
  passo("nucleo.encargos_base", "ENC_base", "Encargos sobre vencimento e parcelas", "ENC_base = arred( e × (VEN + PAR) )", "ENC_base = arred( {e} × {VEN + PAR} )",
    { ENC_base: "encargos sobre vencimento e parcelas", e: "percentual de encargos", "VEN + PAR": "vencimento mais parcelas" }, R("8A.4"), "P7"),
  passo("nucleo.encargos_13", "ENC_13", "Encargos sobre o 13º", "ENC_13 = arred( e × D13 )", "ENC_13 = arred( {e} × {D13} )",
    { ENC_13: "encargos sobre o 13º", e: "percentual de encargos", D13: "13º do mês", incide: "o estudo marca que incidem" }, R("8A.4"), "P8", { modeloNao: "não incide: ENC_13" }),
  passo("nucleo.encargos_ferias", "ENC_fer", "Encargos sobre o 1/3 de férias", "ENC_fer = arred( e × FER )", "ENC_fer = arred( {e} × {FER} )",
    { ENC_fer: "encargos sobre o 1/3 de férias", e: "percentual de encargos", FER: "1/3 de férias do mês", incide: "o estudo marca que incidem" }, R("8A.4"), "P9", { modeloNao: "não incide: ENC_fer" }),
  passo("nucleo.encargos", "ENC", "Encargos", "ENC = ENC_base + ENC_13 + ENC_fer", "ENC = {ENC_base} + {ENC_13} + {ENC_fer}",
    { ENC: "encargos do mês" }, R("8A.4")),
  passo("nucleo.total", "TOT", "Total do mês", "Total = VEN + PAR + D13 + FER + ENC", "Total = {VEN} + {PAR} + {D13} + {FER} + {ENC}",
    { Total: "custo do mês da linha no cenário" }, R("10")),
  passo("nucleo.referencia_atual", "ref", "Proposta igual ao cenário atual neste mês", "proposta = cenário atual antes da vigência", null,
    { atual: "valor do cenário atual no mesmo mês" }, R("7")),
]);
