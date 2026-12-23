// Textos e linhas da análise de sensibilidade (etapa 7, PR 2, #18), compartilhados pela tela, pelo Excel e pelo slide. Puro: sem DOM.
// Os números vêm do motor (regras de população e fiscal, seção 22.5); aqui só se apresenta. Dinheiro em centavos; M3 em texto com 4 casas.
import { specTornado } from '../exportacao/graficos.js';
import { percentual, reais } from './formatar.js';

export const FRASE_SENSIBILIDADE = 'Faixa de sensibilidade, não previsão: cada parâmetro foi variado sozinho, e os extremos combinados são cenários-limite.';
export const MEDIDAS = {
  m1: 'Impacto acumulado no horizonte',
  m2: 'Impacto da vigência e dos dois exercícios seguintes',
  m3: 'Maior % do limite da LRF',
};
export const NOTA_EXITO = 'Premissa (hipótese): a taxa de êxito varia igual no cenário atual e na proposta, porque é comportamento dos servidores.';
export const MAX_PARAMETROS = 6;

/** Variável padrão de cada parâmetro com mais de uma forma (S6 e S7), para comparar a configuração com o catálogo. */
const VARIAVEL_PADRAO = { S6: 'reposicao_pct', S7: 'adesao' };
export const chaveDoParametro = (p) => `${p.id}|${p.variavel ?? VARIAVEL_PADRAO[p.id] ?? ''}|${JSON.stringify(p.alvo ?? null)}`;

/** Número de cálculos completos para `k` parâmetros: a base, o mínimo e o máximo de cada um e os dois extremos combinados (22.4). */
export const rodadasPara = (k) => (k > 0 ? 1 + 2 * k + 2 : 0);

/** "93.8889" -> "93,89%"; null -> "n/d" (sem LRF ligada ou sem quadrimestre calculado). */
export const m3Texto = (m3) => (m3 === null || m3 === undefined ? 'n/d' : percentual(m3));
/** Variação em texto do motor ("-10", "0.5") para exibição, com sinal e vírgula: "+10", "-0,5". */
export function variacaoTexto(v) {
  const t = String(v ?? '').trim().replace('.', ',');
  if (t === '') return '';
  return /^[+-]/.test(t) ? t : `+${t}`;
}
/** "2028 a 2030". */
export const anosTexto = (anos) => (Array.isArray(anos) && anos.length ? (anos.length === 1 ? String(anos[0]) : `${anos[0]} a ${anos[anos.length - 1]}`) : '');

/** Diferença para a base, em centavos, com sinal ("+ R$ 10,00" não: usa o formato de reais do app, com "-" para negativo). */
export const centavos = (v) => (v === null || v === undefined ? 'n/d' : reais(v));

/**
 * Linhas da tabela do resultado (tela e Excel): a base, cada parâmetro (do maior para o menor efeito) e os dois cenários-limite.
 * Cada linha: `{ nome, valores: [mínimo, base, máximo] | null, m1: [mín, base, máx], m2: [...], m3: [...] , semEfeito }`; o texto já vem
 * formatado em pt-BR. M1 e M2 em reais; M3 em percentual.
 */
export function linhasDoResultado(res) {
  const b = res.base;
  const base = { nome: 'Base (nenhum parâmetro variado)', valores: null, m1: [null, centavos(b.m1), null], m2: [null, centavos(b.m2), null], m3: [null, m3Texto(b.m3), null], semEfeito: false, tipo: 'base' };
  const ordem = res.tornado.map((t) => t.indice);
  const porIndice = new Map(res.parametros.map((p) => [p.indice, p]));
  const linhas = [base];
  for (const i of ordem) {
    const p = porIndice.get(i);
    if (!p) continue;
    linhas.push({
      nome: p.rotulo, valores: [p.valores.minimo, p.valores.base, p.valores.maximo], unidade: p.unidade, variacao: [variacaoTexto(p.variacao.minimo), variacaoTexto(p.variacao.maximo)],
      m1: [centavos(p.minimo.m1), centavos(p.baseMedidas.m1), centavos(p.maximo.m1)],
      m2: [centavos(p.minimo.m2), centavos(p.baseMedidas.m2), centavos(p.maximo.m2)],
      m3: [m3Texto(p.minimo.m3), m3Texto(p.baseMedidas.m3), m3Texto(p.maximo.m3)],
      semEfeito: Boolean(p.semEfeito), tipo: 'parametro',
    });
  }
  const ext = res.extremos;
  for (const [chave, nome] of [['baixo', 'Cenário-limite baixo (todos os parâmetros no lado que reduz o impacto)'], ['alto', 'Cenário-limite alto (todos os parâmetros no lado que aumenta o impacto)']]) {
    const x = ext[chave];
    linhas.push({ nome, valores: null, m1: [null, centavos(x.m1), null], m2: [null, centavos(x.m2), null], m3: [null, m3Texto(x.m3), null], semEfeito: false, tipo: 'extremo' });
  }
  return linhas;
}

/** Especificação do gráfico tornado (M1) a partir do resultado do motor. */
export function tornadoDoResultado(res, ficticio) {
  const linhas = res.tornado.map((t) => ({ nome: t.rotulo, minimo: t.minimo, maximo: t.maximo }));
  const f = res.extremos?.faixaM1;
  return specTornado(linhas, res.base.m1, f ? [f.minimo, f.maximo] : null, ficticio);
}

/** Frase única do resultado para o leitor de tela e o slide: o que mais move o impacto. */
export function destaqueDoResultado(res) {
  const primeiro = res.tornado[0];
  const f = res.extremos?.faixaM1;
  if (!primeiro) return 'Sem parâmetros variados.';
  const ef = primeiro.amplitude === 0 ? 'Nenhum parâmetro mudou o impacto acumulado.' : `O parâmetro que mais move o impacto acumulado é "${primeiro.rotulo}" (amplitude de ${reais(primeiro.amplitude)}).`;
  return `${ef}${f ? ` Os cenários-limite dão de ${reais(f.minimo)} a ${reais(f.maximo)}.` : ''}`;
}

/** Base de comparação do impacto (M1 e M2), a mesma da LRF (regras 21.7): `comparacao` do resultado ou, antes de rodar, o estudo. */
export function textoBaseComparacao(comparacao) {
  return comparacao?.tipo === 'pacote' ? `comparado com o pacote ${comparacao.pacoteNome}` : 'comparado com a primeira proposta de cada carreira';
}
/** Base escolhida no estudo (antes de rodar): `lrf.pacote` existente vale; senão, a primeira proposta. */
export function comparacaoDoEstudo(estudo) {
  const id = estudo?.estudo?.lrf?.pacote;
  const p = id ? (estudo.estudo.pacotes ?? []).find((x) => x.id === id) : null;
  return p ? { tipo: 'pacote', pacoteId: p.id, pacoteNome: p.nome } : { tipo: 'primeira_proposta' };
}
