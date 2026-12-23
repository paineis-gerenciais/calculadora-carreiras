// Constantes do motor de cálculo (demanda #9). Módulo puro: sem DOM, sem Firebase, sem relógio, sem aleatoriedade.

/** Componentes de custo, na ordem de exibição (visão geral, seção 5.2). */
export const COMPONENTES = Object.freeze(["vencimento", "parcelas", "decimo_terceiro", "terco_ferias", "encargos", "total"]);

export const FORMATO = "simulador-carreiras/estudo";
export const VERSAO_FORMATO = 2;
export const VERSAO_ESPECIFICACAO = "2026-10-23";

/** Casas decimais com que se guarda r^(t-1), o fator de permanência (ADR 0001, decisão N3). */
export const CASAS_FATOR = 40;

/**
 * Tetos de tamanho e de contagem. Parecer de segurança da G2 (MS-1, item 6) pede que existam tetos;
 * os valores são `[HIPÓTESE]` do parecer, aqui fixados pelo data-bi-engineer e documentados em
 * docs/dados/modelo-parametros.md, seção 15.
 */
export const LIMITES = Object.freeze({
  bytesArquivo: 10 * 1024 * 1024,
  profundidadeJson: 20,
  carreiras: 20,
  cenariosPorCarreira: 10,
  versoes: 20,
  rotulosPorEixo: 60,
  tetoConjuntoPctMax: 1000, // % máximo do teto conjunto do ADE com parcelas por tempo (regras v2, seção 9.1)
  trilhas: 6, // por cenário (#19: várias por eixo; a v1 aceitava 2)
  parcelas: 20,
  codigosPorParcela: 200,
  revisoesGerais: 60,
  mapaDepara: 3600,
  linhasBase: 5000,
  quantidadeMax: 100000,
  tempoServicoMax: 720,
  mesesCumpridosMax: 100000,
  exerciciosMin: 3,
  exerciciosMax: 30,
  mesesHorizonte: 720,
  passosMax: 100,
  intersticioMax: 1200,
  atrasoMax: 120,
  blocoMesesMax: 720,
  maxBlocosMax: 100,
  parcelaFixaMaxCentavos: 100000000n, // R$ 1.000.000,00
  celulaMaxCentavos: 99999999999n, // R$ 999.999.999,99 (mesma faixa do formato do dinheiro)
  anoMin: 2000,
  anoMax: 2200,
  nome: 80,
  nomeEixo: 40,
  rotulo: 30,
  codigoTitulacao: 20,
  nomeParcela: 60,
  notas: 2000,
  errosRelatados: 500,
  // mecanismos da v2, etapa 2 (docs/dados/regras-calculo-v2-carreira.md, seções 3 a 7 e 20.3)
  cargasPorCarreira: 6, // tabelas por carga horária (#14)
  cargaHorariaMax: 80, // horas por semana
  horasAulaMax: 400, // horas-aula por mês (#27)
  duracaoEstagioMax: 120, // meses (#11)
  primeiroIntersticioMax: 1200, // meses (#13)
  aposTopoCadaMax: 1200, // meses entre ganhos (#12)
  aposTopoVezesMax: 100, // ganhos no máximo (#12)
  estadosLinha: 500, // estados de massa por linha quando há ganho depois do topo ou VPNI absorvível (regras v2, seção 2.1)
  // mecanismos da v2, etapa 3 (regras v2, seções 8 a 12)
  idTrilhaMax: 20, // caracteres do id de trilha no formato novo [a-z0-9_] (seção 8.1)
  faixasAde: 20, // faixas do adicional de desempenho (#21)
  avaliacoesMax: 200, // avaliacoes_acumuladas (#21)
  suspensoes: 3, // suspensões da contagem por carreira (#24)
  suspensaoMesesMax: 120,
  // mecanismos da v2, etapa 4 (regras v2, seções 14 a 16)
  faixasSalto: 10, // faixas de salto por tempo no cargo (#28)
  saltoTempoMax: 720, // meses
  saltoPassosMax: 100,
  parcelamentoItens: 10, // itens do parcelamento do ganho (#28)
  parcelamentoMesesMax: 120,
  eventos: 10, // eventos extraordinários por cenário (#29)
  cargos: 50, // cargos por cenário (#30)
  valorVpniMaxCentavos: 100000000n, // R$ 1.000.000,00 por servidor (#23)
  // memória de cálculo (ADR 0003): tetos calculados antes de alocar
  valoresLinhas: 4000000, // valores de `Resultado.linhas` (L x E x K x C), cerca de 32 MB
  alvosRastreio: 50, // linhas por pedido de rastreio
  nosMemoria: 300000, // teto rígido de nós de uma memória rastreada (contado de verdade no rastreador; cerca de 12 KB por ponto com detalhe, 2 KB sem)
  nosPorPonto: 18, // nós de um ponto (linha x mês x cenário) com o detalhe dos passos, no máximo
  nosPontoResumo: 6, // nós de um ponto sem o detalhe (total e cinco componentes)
  mesesDetalhe: 60, // meses com o detalhe dos passos, por linha pedida
  mesesChaveLinha: 3, // meses-chave da conta escrita de uma linha (especificação, seção 9.1)
  mesesExtrasLinha: 6, // meses a mais que o usuário marca por linha (seção 9.2): `alvos[].mesesExtras` do rastreio
  // pacotes por grupo (etapa 7, PR 3, #34; regras de população e fiscal, seção 23.1)
  gruposNos: 60, // nós de grupo na árvore do estudo (20 carreiras x 3 níveis)
  gruposIrmaos: 20, // nós por lista (filhos ou carreiras de um nó)
  gruposNiveis: 3, // profundidade da árvore de grupos
  pacotes: 10, // pacotes guardados no estudo
  pacoteCenarios: 20, // escolhas (carreira, cenário) de um pacote: uma por carreira
});

/** Versão da estrutura do envelope da memória de cálculo (ADR 0003, seção 5.3). */
export const MEMORIA_VERSAO = 1;

/** Chaves que nunca podem aparecer em objetos vindos de arquivo ou do banco (poluição de protótipo, CWE-1321). */
export const CHAVES_PROIBIDAS = Object.freeze(new Set(["__proto__", "constructor", "prototype"]));

/** Colunas da planilha da base (docs/dados/planilha-base.md, seção 2). */
export const COLUNAS_PLANILHA = Object.freeze([
  "codigo_registro", "carreira", "carga_horaria", "posicao_eixo1", "posicao_eixo2",
  "meses_cumpridos_eixo1", "meses_cumpridos_eixo2", "quantidade", "mes_posicao", "tipo_dados",
  "tempo_servico_meses", "titulacao", "valor_parcela_fixa",
]);
export const COLUNAS_OBRIGATORIAS = Object.freeze(["codigo_registro", "carreira", "posicao_eixo1", "posicao_eixo2", "mes_posicao", "tipo_dados"]);

/** Colunas da base dentro do JSON v1 (carreira, mes_posicao e tipo_dados ficam implícitos; visão geral, seção 4, regra 2). */
export const COLUNAS_BASE_JSON = Object.freeze([
  "codigo_registro", "carga_horaria", "posicao_eixo1", "posicao_eixo2", "meses_cumpridos_eixo1",
  "meses_cumpridos_eixo2", "quantidade", "tempo_servico_meses", "titulacao", "valor_parcela_fixa",
]);
/**
 * Colunas da base que os mecanismos da v2 acrescentam (etapa 2). Ficam fora de `COLUNAS_BASE_JSON` de propósito: a tela
 * monta as linhas por posição com as 10 colunas da v1, e o modelo novo de carreira continua com elas. A validação aceita
 * estas colunas, mais `primeiro_ciclo_<id>` (uma por trilha com primeiro interstício), quando o JSON ou a planilha as traz.
 */
export const COLUNAS_BASE_EXTRAS = Object.freeze([
  "meses_estagio_cumpridos", "ganhos_topo_recebidos", "meses_topo_cumpridos", "avaliacoes_acumuladas", "valor_vpni",
  "cargo", "tempo_cargo_meses", // etapa 4 (#30 e #28)
  "coorte", "meses_ate_aposentadoria", // etapa 6 (#22 e #16)
]);
/** Prefixo da coluna de meses cumpridos de cada trilha (#19): `meses_cumpridos_<id>`. As colunas `_eixo1` e `_eixo2` da v1 valem só com uma trilha no eixo. */
export const PREFIXO_MESES_CUMPRIDOS = "meses_cumpridos_";
export const PREFIXO_PRIMEIRO_CICLO = "primeiro_ciclo_";
export const COLUNAS_OBRIGATORIAS_JSON = Object.freeze(["codigo_registro", "posicao_eixo1", "posicao_eixo2"]);

/** Termos de identificação direta proibidos em nomes de coluna (planilha-base.md, seção 4). */
export const TERMOS_PROIBIDOS = Object.freeze([
  "nome", "cpf", "matricula", "nascimento", "endereco", "email", "telefone", "celular", "rg", "pis", "nis",
  "lotacao", "mae", "pai", "conjuge", "dependente", "cep", "bairro", "cidade", "foto", "idade",
  "obito", "numerobeneficio", "numerodobeneficio", "concessao", // base de inativos e pensionistas (data de óbito, número do benefício, data de concessão)
]);

export const TIPOS_DADOS = Object.freeze(["ficticio", "real_anonimizado"]);
/** Limiar de aviso de reidentificação (planilha-base.md, seção 6; `[HIPÓTESE]`). */
export const K_MINIMO = 3;

/** Códigos estáveis de erro e aviso (visão geral, seção 5.6, mais os acrescentados pelo data-bi-engineer). */
export const CODIGOS = Object.freeze({
  erros: [
    "JSON_INVALIDO", "ARQUIVO_GRANDE_DEMAIS", "JSON_PROFUNDO_DEMAIS", "FORMATO_DESCONHECIDO", "VERSAO_NAO_SUPORTADA",
    "CAMPO_PROIBIDO", "CAMPO_DESCONHECIDO", "CAMPO_AUSENTE", "FORMATO_INVALIDO", "TEXTO_INVALIDO", "VALOR_FORA_DO_LIMITE",
    "VALOR_DUPLICADO", "TIPO_DADOS_DIVERGENTE", "SEM_VERSAO_VIGENTE", "POSICAO_INEXISTENTE", "CONTADOR_ACIMA_DO_CICLO",
    "TRILHA_INVALIDA", "GERADOR_INVALIDO", "ENQUADRAMENTO_INVALIDO", "VIGENCIA_INVALIDA", "PRIMEIRA_PARCELA_13_EXCEDE",
    "FERIAS_NAO_SOMAM_100", "HORIZONTE_INVALIDO", "BASE_VAZIA", "CODIGO_REGISTRO_INVALIDO", "CSV_INVALIDO",
    "TITULACAO_INEXISTENTE", "RESULTADO_GRANDE_DEMAIS", "ERRO_INTERNO",
    "ALVO_INVALIDO", "ALVOS_DEMAIS", "LINHA_PROTEGIDA", "MEMORIA_GRANDE_DEMAIS", "DETALHE_GRANDE_DEMAIS", "DERIVADOS_INVALIDOS", "LINHAS_INDISPONIVEIS",
    "ESTAGIO_INVALIDO", "CARGA_HORARIA_INVALIDA", "TABELA_CARGA_AUSENTE", "UNIDADE_INVALIDA", "APOS_TOPO_INVALIDO", "ESTADOS_DEMAIS",
    "VPNI_INVALIDA", "SUSPENSAO_INVALIDA", "JANELA_INVALIDA", "EVENTO_INVALIDO", "CARGO_INVALIDO",
  ],
  avisos: [
    "GRUPO_PEQUENO", "POSICAO_NO_TOPO", "PRIMEIRO_MAIOR_SEM_DESTINO", "ENQUADRAMENTO_SEM_DESTINO",
    "ENQUADRAMENTO_REDUZ_VALOR", "LINHAS_AGRUPADAS", "ESPECIFICACAO_DIFERENTE", "BASE_VAZIA", "ERROS_OMITIDOS",
    "ESTAGIO_ENCERRADO_NO_ENQUADRAMENTO", "GANHO_TOPO_PERDIDO_NO_ENQUADRAMENTO",
    "SUSPENSAO_SEM_TRILHA", "MECANISMO_INATIVO_NO_HORIZONTE", "PREMISSA_SUSPENSAO", "VPNI_ENCERRADA_NO_ENQUADRAMENTO",
    "ADE_LINHAS_SEM_AVALIACOES", "SALTO_SEM_TEMPO_CARGO", "CARGO_E_POSICAO_INFORMADOS",
  ],
});

/** Erro com lista estruturada, lançado pelo motor quando não há como calcular. */
export class ErroMotor extends Error {
  constructor(erros) {
    const lista = Array.isArray(erros) ? erros : [erros];
    super(lista.length ? lista[0].mensagem : "erro do motor");
    this.name = "ErroMotor";
    this.erros = lista;
  }
}
