// Textos e linhas dos pacotes por grupo (etapa 7, PR 3, #34), compartilhados pela tela, pelo Excel e pelo slide. Puro: sem DOM.
// Os números vêm do motor (regras de população e fiscal, seção 23.3); aqui só se apresenta. Dinheiro em centavos; percentual em texto
// com 4 casas ou "n/d"; custo médio em centavos ou null (n/d). Nada aqui calcula nem protege: a proteção de grupos pequenos (10.1) é do motor.
import { avisoNoPequeno, avisoNoPequenoInativos } from '../motor/pacotes.js';
import { percentual, reais } from './formatar.js';

export const FRASE_PACOTES = 'Pacote: cada carreira entra com o cenário que você escolher (o atual ou uma proposta). Subtotais, participações e custos médios são somas e razões de somas de resultados já calculados, sem média de médias.';
export const NOTA_PROTECAO = 'Carreira ou grupo com poucas pessoas (menos de 3, ou o limite do estudo) aparece com aviso: o total dele identifica o custo de poucas pessoas; cuidado ao compartilhar. Os totais não mudam.';
export const MAX_PACOTES = 10;
export const MAX_NIVEIS = 3;
export const ID_ATUAL = 'pronto-atual'; // ids dos pacotes prontos: no formato dos ids do motor ([A-Za-z0-9][A-Za-z0-9_-]*), senão o motor os recusa
export const ID_PROPOSTAS = 'pronto-propostas';
export const NOME_ATUAL = 'Todas as carreiras no cenário atual';
export const NOME_PROPOSTAS = 'Todas as carreiras na primeira proposta';

export const ND = 'n/d';
export const pct = (t) => (t === null || t === undefined || t === ND ? ND : percentual(t));
/** "n/d" com o motivo, para o gestor não ficar sem saber (revisão de design, M3). */
const pctMotivo = (t, motivo) => (t === null || t === undefined || t === ND ? `${ND} (${motivo})` : percentual(t));
const SEM_IMPACTO = 'o impacto do grupo é zero';
const SEM_TOTAL = 'o total do grupo é zero';
/** Diferença de dois percentuais em pontos percentuais, com sinal; "-" se algum lado é n/d. */
function difPontos(a, b) {
  if ([a, b].some((t) => t === null || t === undefined || t === ND)) return '-';
  const d = Number(b) - Number(a);
  return `${d > 0 ? '+' : ''}${new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(d)} p.p.`;
}
const comSinal = (c) => (c === null || c === undefined ? ND : `${c > 0 ? '+' : ''}${reais(c)}`);
/** Em colunas estreitas o "R$" pode ficar numa linha e o número na outra (espaço comum no lugar do sem quebra). */
export const dinheiroQuebravel = (t) => String(t).replace(/\u00a0/g, ' ');

/** Legenda de como ler as medidas (revisão de design, M3). */
export const LEGENDA_MEDIDAS = [
  ['Total no pacote', 'o custo do grupo no horizonte (ou no exercício), com o cenário que o pacote escolheu para cada carreira.'],
  ['Impacto', 'total no pacote menos o total no cenário atual.'],
  ['Participação', 'quanto o grupo pesa no total do grupo de cima, no pacote.'],
  ['Contribuição ao impacto', 'quanto do impacto do grupo de cima vem deste grupo. "n/d" quando o impacto do grupo de cima é zero.'],
  ['Custo médio', 'a soma do custo dividida pela soma de servidores-mês (ou beneficiários-mês, nos inativos); não é média de médias. "n/d" quando não há servidores.'],
];
export const dinheiro = (c) => (c === null || c === undefined ? ND : reais(c));

/** Nome do nó na tela e nos arquivos; a raiz é o total do estudo. */
export const nomeDoNo = (no) => (no.tipo === 'raiz' ? 'Total do estudo' : no.nome);
export const tipoDoNo = (no) => ({ raiz: 'Total', grupo: 'Grupo', carreira: 'Carreira' })[no.tipo] ?? no.tipo;
/**
 * Avisos de nó pequeno (decisão do usuário, 2026-12-18; regras 23.4): o total é mostrado, com o texto do motor. `bloco` é o da visão
 * (`total`, `ativos` ou `inativos`). Um nó pode ter dois avisos: poucas pessoas (`pequeno`; na visão dos inativos o texto é o dos inativos) e,
 * na visão `total`, poucos inativos dentro de um total maior (`pequenoInativos`, revisão de segurança A10-1). Lista de `{ parte, texto }`.
 */
export function avisosDoNo(no, k, bloco = 'total') {
  const lista = [];
  if (no.pequeno) lista.push(bloco === 'inativos' ? { parte: 'inativos', texto: avisoNoPequenoInativos(no.tipo, k) } : { parte: bloco === 'ativos' ? 'ativos' : 'total', texto: avisoNoPequeno(no.tipo, k) });
  if (no.pequenoInativos && bloco === 'total') lista.push({ parte: 'inativos', texto: avisoNoPequenoInativos(no.tipo, k) });
  return lista;
}
/** Os avisos do nó num texto só (Excel e slide). Vazio se não há. */
export const avisoDoNo = (no, k, bloco = 'total') => avisosDoNo(no, k, bloco).map((a) => a.texto).join(' | ');
export const temAvisoNo = (no, bloco = 'total') => avisosDoNo(no, 3, bloco).length > 0;

/** Texto do exercício: "2028" ou "2028 (6 meses)". */
export const exercicioTexto = (ex) => (ex.meses < 12 ? `${ex.ano} (${ex.meses} meses)` : String(ex.ano));

const doPeriodo = (serie, i) => (i === null ? serie.total : serie.exercicios[i]?.valor ?? serie.exercicios[i]);
const medTexto = (med, i) => {
  if (!med) return null;
  const v = i === null ? med.total : med.exercicios[i]?.valor;
  return v === null || v === undefined ? ND : reais(v);
};

/**
 * Medidas de um nó para a tela de um pacote só. `periodo`: null (todo o horizonte) ou o índice do exercício.
 * Devolve `[{ id, rotulo, texto }]`; medidas que não existem na visão (custo por beneficiário sem inativos) não entram.
 */
export function medidasDoNo(no, periodo = null) {
  const i = periodo;
  const por = (serie) => (i === null ? serie.total : serie.exercicios[i]);
  const lista = [
    { id: 'pacote', rotulo: 'Total no pacote', texto: dinheiro(i === null ? no.pacote.total : no.pacote.exercicios[i]?.valor) },
    { id: 'atual', rotulo: 'Total no cenário atual', texto: dinheiro(i === null ? no.atual.total : no.atual.exercicios[i]?.valor) },
    { id: 'impacto', rotulo: i === null ? 'Impacto acumulado no horizonte' : 'Impacto no exercício', texto: dinheiro(i === null ? no.impacto.total : no.impacto.exercicios[i]?.valor) },
    ...(no.tipo === 'raiz' ? [] : [ // o total do estudo é 100% dele mesmo: não há o que mostrar (revisão de design, B1)
      { id: 'participacao', rotulo: 'Participação no total do grupo', texto: pctMotivo(por(no.participacao), SEM_TOTAL) },
      { id: 'contribuicao', rotulo: 'Contribuição ao impacto do grupo', texto: pctMotivo(por(no.contribuicao), SEM_IMPACTO) }]),
  ];
  const s = medTexto(no.custoMedio?.servidor?.pacote, i);
  if (s !== null) lista.push({ id: 'custo_servidor', rotulo: 'Custo médio por servidor-mês, no pacote', texto: s });
  const sa = medTexto(no.custoMedio?.servidor?.atual, i);
  if (sa !== null) lista.push({ id: 'custo_servidor_atual', rotulo: 'Custo médio por servidor-mês, no cenário atual', texto: sa });
  const b = medTexto(no.custoMedio?.beneficiario?.pacote, i);
  if (b !== null) lista.push({ id: 'custo_beneficiario', rotulo: 'Custo médio por beneficiário-mês, no pacote', texto: b });
  const ba = medTexto(no.custoMedio?.beneficiario?.atual, i);
  if (ba !== null) lista.push({ id: 'custo_beneficiario_atual', rotulo: 'Custo médio por beneficiário-mês, no cenário atual', texto: ba });
  return lista;
}

/** Medidas de um nó comparado (`NoComparado`, 23.3.1), no horizonte todo: cada uma com o lado A, o lado B e a diferença (B − A). */
export function medidasComparadas(no) {
  const d = no.diferenca;
  const dif = comSinal;
  const lista = [
    { id: 'pacote', rotulo: 'Total no pacote', a: dinheiro(no.a.pacote.total), b: dinheiro(no.b.pacote.total), dif: dif(d.total), difRel: pct(d.relativo) },
    { id: 'impacto', rotulo: 'Impacto acumulado no horizonte', a: dinheiro(no.a.impacto.total), b: dinheiro(no.b.impacto.total), dif: dif(no.b.impacto.total - no.a.impacto.total) },
    ...(no.tipo === 'raiz' ? [] : [
      { id: 'participacao', rotulo: 'Participação no total do grupo', a: pctMotivo(no.a.participacao.total, SEM_TOTAL), b: pctMotivo(no.b.participacao.total, SEM_TOTAL), dif: difPontos(no.a.participacao.total, no.b.participacao.total) },
      { id: 'contribuicao', rotulo: 'Contribuição ao impacto do grupo', a: pctMotivo(no.a.contribuicao.total, SEM_IMPACTO), b: pctMotivo(no.b.contribuicao.total, SEM_IMPACTO), dif: difPontos(no.a.contribuicao.total, no.b.contribuicao.total) }]),
  ];
  const cm = (chave, rotulo) => {
    const x = no.a.custoMedio?.[chave];
    const y = no.b.custoMedio?.[chave];
    if (x === undefined && y === undefined) return;
    if (x === null && y === null && d.custoMedio?.[chave] === null) return;
    lista.push({ id: `custo_${chave}`, rotulo, a: dinheiro(x), b: dinheiro(y), dif: dif(d.custoMedio?.[chave]) });
  };
  cm('servidor', 'Custo médio por servidor-mês');
  cm('beneficiario', 'Custo médio por beneficiário-mês');
  return lista;
}

/** Percorre a árvore em ordem (raiz primeiro): `[{ no, nivel }]`. `nivel` do contrato (raiz 0). */
export function achatar(no, saida = []) {
  saida.push({ no, nivel: no.nivel });
  for (const f of no.filhos ?? []) achatar(f, saida);
  return saida;
}

/** Texto de "A: nome" e "B: nome" da comparação (nomes repetidos ficam distintos pela letra). */
export const ladoA = (c) => `A: ${c.a.nome}`;
export const ladoB = (c) => `B: ${c.b.nome}`;
/** Legenda única da comparação (revisão de design, A2): uma vez no topo, em vez do nome dos pacotes em cada medida. */
export const legendaComparacao = (c) => `A = ${c.a.nome}. B = ${c.b.nome}. Dif. = B menos A (positivo: B custa mais).`;

/** Nome do cenário escolhido para a carreira no pacote: "Atual" ou o nome da proposta. */
export const cenarioDaCarreira = (pacoteMontado, carreiraId) => pacoteMontado.pacote.cenarios.find((c) => c.carreiraId === carreiraId)?.cenarioNome ?? '';

export { doPeriodo };
