// Evolução individual com atraso médio decimal (etapa 7, PR 2, #18; regras de população e fiscal, seção 22.1.1): o servidor percorre os dois
// grupos exatos (atraso inteiro menor e maior) e a tela mostra as duas trajetórias e a média ponderada. Funções puras, sem DOM.
import { reais } from './formatar.js';
import { nomeTrajetoria, rotuloPosicao } from '../exportacao/graficos.js';

export { nomeTrajetoria };

/** `res.atrasoDecimal` do motor, ou null quando nenhuma trilha do estudo usa atraso decimal. */
export const temAtrasoDecimal = (res) => Boolean(res?.atrasoDecimal?.trajetorias?.length);

/** Frase de explicação (curta) das moedas, com o texto do motor. */
export function explicacaoAtrasoDecimal(res) {
  if (!temAtrasoDecimal(res)) return '';
  const moedas = res.atrasoDecimal.moedas.map((m) => `Trilha ${m.rotulo ?? m.trilha}: ${m.texto}`).join('; ');
  return `O atraso médio decimal divide o servidor em grupos exatos. ${moedas}. As linhas tracejadas e a tabela mostram cada grupo; a linha cheia do gráfico é a média ponderada, que é o valor esperado usado no resto do simulador.`;
}

const primeiraMudanca = (eventos) => (eventos ?? []).find((e) => e.efeito === 'aplicada')?.mes ?? null;

/** Colunas da tabela dos grupos: o mês da primeira mudança de posição de cada grupo é o que os distingue. */
export const COLUNAS_ATRASO_DECIMAL = ['Grupo', 'Primeira mudança de posição', 'Posição ao fim', 'Vencimento ao fim'];

/**
 * Linhas da tabela dos grupos e da média ponderada: mês da primeira mudança, posição e valor esperado ao fim do horizonte. A média não
 * tem mês próprio: mostra o intervalo entre os grupos.
 */
export function linhasAtrasoDecimal(res) {
  if (!temAtrasoDecimal(res)) return [];
  const ad = res.atrasoDecimal;
  const n = res.meses.length;
  const varias = ad.moedas.length > 1;
  const meses = ad.trajetorias.map((t) => primeiraMudanca(t.eventos));
  const linhas = ad.trajetorias.map((t, i) => [nomeTrajetoria(t, varias), meses[i] ?? 'Nenhuma no horizonte', rotuloPosicao(t.posicaoProvavel[n - 1]), reais(t.valorEsperado[n - 1])]);
  const achados = meses.filter(Boolean).sort();
  const intervalo = !achados.length ? 'Nenhuma no horizonte' : achados[0] === achados[achados.length - 1] ? achados[0] : `entre ${achados[0]} e ${achados[achados.length - 1]}`;
  linhas.push(['Média ponderada', intervalo, rotuloPosicao(ad.mediaPonderada.posicaoProvavel[n - 1]), reais(ad.mediaPonderada.valorEsperado[n - 1])]);
  return linhas;
}

/** Colunas extras da tabela "Mês a mês": o valor de cada grupo (até 3) além da média; mais grupos ficam só na tabela dos grupos. */
export function gruposMesAMes(res) {
  if (!temAtrasoDecimal(res)) return [];
  const varias = res.atrasoDecimal.moedas.length > 1;
  return res.atrasoDecimal.trajetorias.slice(0, 3).map((t) => ({ titulo: nomeTrajetoria(t, varias), valores: t.valorEsperado }));
}

/** Eventos de todos os grupos, com a coluna do grupo, para a tabela "Mudanças de posição". */
export function eventosPorGrupo(res) {
  if (!temAtrasoDecimal(res)) return null;
  const varias = res.atrasoDecimal.moedas.length > 1;
  return res.atrasoDecimal.trajetorias.flatMap((t) => (t.eventos ?? []).map((e) => ({ grupo: nomeTrajetoria(t, varias), ...e })));
}
