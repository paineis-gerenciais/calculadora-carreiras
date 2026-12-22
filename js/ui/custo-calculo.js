// Custo estimado do cálculo (revisão de segurança da etapa 3, M1; decisão do usuário: "Aviso e Cancelar agora"). Antes de calcular,
// a tela estima o tempo (linhas × meses × cenários × custo por linha e mês) e, se passar de cerca de 1 minuto, avisa em linguagem
// simples, com "Calcular assim mesmo" e "Cancelar". A estimativa é propositalmente conservadora (acima do medido).
//
// Calibração (Node 22, docs/dados/desempenho.md e docs/seguranca/revisao-etapa3.md, 2026-12-16; segundos por linha, mês e cenário):
//   sem mecanismo novo: 5.000 linhas × 360 meses × 2 cenários = 6,93 s (1,9e-6)            -> usa 3e-6
//   VPNI absorvível, 4 trilhas, ADE e 1 suspensão: 100 linhas × 96 meses = 10,7 s (1,1e-3)    -> usa 7e-4 × (1 + suspensões) = 1,4e-3
//   pior caso: 1 linha × 360 meses, 6 trilhas, VPNI, ADE e 3 suspensões = 0,52 s (1,4e-3)     -> usa 7e-4 × 4 = 2,8e-3
//   5 linhas × 10 cenários, mesmo caso = 29,75 s (1,65e-3)                                     -> usa 2,8e-3
//   ganho depois do topo com VPNI: 1 linha = 1,23 s (2,4 vezes o pior caso sem ele)           -> multiplica por 2,5
// Etapa 4 (revisão de segurança, M1): com o motor linear nas incorporações (desempenho.md), 1.000 linhas com 10 incorporações no atual e 10
// na proposta levam 5,73 s, o que dá cerca de 0,13 por incorporação; usa 0,3 (conservador, cerca de 2 vezes o medido): multiplica por
// (1 + 0,3 × incorporações). A proposta herda as incorporações do cenário atual. Reinício da
// contagem, saltos por tempo no cargo e parcelamento do ganho não têm medida própria: usam 1e-4 (conservador).
// Sem VPNI, mas com trilhas no mesmo eixo, ADE ou suspensões, não há medida própria: usa 1e-4 (conservador).
import { moedasDaCarreira } from '../motor/atraso.js';
import { horizonte } from '../motor/validacao.js';
import { botao, faixa } from './componentes.js';
import { criar } from './dom.js';
import { estado } from './estado.js';

export const LIMIAR_PADRAO_SEGUNDOS = 60;
const CUSTO_BASE = 3e-6;
const CUSTO_MECANISMOS = 1e-4;
const CUSTO_VPNI = 7e-4;
const FATOR_TOPO_COM_VPNI = 2.5;
const FATOR_INCORPORACAO = 0.3;
// Etapa 6 (desempenho.md): a aposentadoria com adesão parcial custa cerca de 13 vezes mais por linha (0,3 a 0,4 s para 1.000 linhas sem
// ela; 3,5 a 5 s com a etapa completa no estresse). Sem medida própria para adesão de 100%, ingressos e cota (a cota repete o percurso
// até cada janela): usa o mesmo fator da aposentadoria, 2 para os ingressos (linhas novas) e 3 para a cota. Conservador.
const FATOR_APOSENTADORIA = 13;
const FATOR_INGRESSOS = 2;
const FATOR_COTA = 3;
// Revisão de segurança da etapa 6 (A6-3): os ingressantes que se aposentam com adesão parcial custam perto de meses³ × grupos × cenários e não
// dependem das linhas da base (1 linha, plano cheio, reposição de 200%, 5 grupos, adesão de 1%: 120 meses 2,22 s, 240 meses 13,8 s, 360 meses
// 44,1 s, os três com 2 cenários; 240 meses e 10 cenários 78,3 s). Por cenário isso dá 0,95e-7 a 1,3e-7 s por mês³ e grupo; usa 3e-7 (cerca de 2,3 vezes o medido).
const CUSTO_INGRESSANTES_APOSENTAM = 3e-7;
// Etapa 6, PR 2 (desempenho.md, "estresse dos inativos"): 5.000 linhas de inativos, 360 meses e 2 cenários levam 1,6 s (4,5e-7 s por linha, mês e
// cenário, com 13º em duas parcelas, índice e extinção); usa 1,5e-6 (cerca de 3 vezes o medido).
const CUSTO_INATIVOS = 1.5e-6;
// Etapa 7, PR 2 (A9-1): o atraso médio decimal divide cada linha (da base e dos ingressantes) em 2^moedas sub-linhas, cada uma com percurso próprio;
// a estimativa multiplica o custo das linhas ativas por esse número (o fator de mecanismos e de população continua valendo por sub-linha).

/** Algum lote de ingressantes se aposenta com adesão abaixo de 100% (`ingressantes_meses` preenchido e adesão parcial em alguma coorte)? */
export function ingressantesAposentamParcial(mov) {
  const ap = mov?.aposentadorias;
  if (!mov?.ingressos?.ativo || !ap?.ativa || ap.ingressantes_meses === null || ap.ingressantes_meses === undefined) return false;
  return Object.keys(ap.por_coorte ?? {}).some((k) => Number(ap.por_coorte[k]?.adesao_anual_pct) < 100);
}

/** Limiar de teste: `?limiar_custo=<segundos>` na URL (lido uma vez, ao carregar). Só muda quando o aviso aparece; sem efeito no cálculo. */
function limiarDaUrl() {
  try {
    const v = new URLSearchParams(globalThis.location?.search ?? '').get('limiar_custo');
    const n = v === null || v.trim() === '' ? NaN : Number(v);
    return Number.isFinite(n) && n >= 0 ? n : null;
  } catch {
    return null;
  }
}
const LIMIAR_URL = limiarDaUrl();
export const limiarSegundos = () => LIMIAR_URL ?? LIMIAR_PADRAO_SEGUNDOS;

/** Número de atrasos médios decimais da carreira (0 se o formato do estudo não permite contar). */
function moedasSeguras(c) {
  try {
    return Math.min(moedasDaCarreira(c).length, 3);
  } catch {
    return 0;
  }
}

/** Custo por linha e por mês de um cenário (segundos), pelos mecanismos que ele liga e pelas suspensões da carreira. */
function custoDoCenario(regras, suspensoes, enquadramento = null, incorporacoesHerdadas = 0) {
  const trilhas = Array.isArray(regras?.trilhas) ? regras.trilhas : [];
  const multi = [1, 2].some((e) => trilhas.filter((t) => t.eixo === e).length > 1);
  const ade = (regras?.parcelas ?? []).some((p) => p.tipo === 'faixas_avaliacoes');
  const topo = trilhas.some((t) => t.apos_topo);
  const eventos = Array.isArray(regras?.eventos) ? regras.eventos : [];
  const incorp = eventos.filter((e) => e?.tipo === 'incorporacao').length + incorporacoesHerdadas;
  const etapa4 = eventos.length > 0 || incorp > 0 || Boolean(enquadramento?.saltos) || Array.isArray(enquadramento?.parcelamento_ganho);
  let custo = CUSTO_BASE;
  if (regras?.vpni) custo = CUSTO_VPNI * (topo ? FATOR_TOPO_COM_VPNI : 1);
  else if (multi || ade || etapa4 || suspensoes > 0) custo = CUSTO_MECANISMOS;
  const cota = trilhas.some((t) => t.cota) ? FATOR_COTA : 1;
  return custo * (1 + suspensoes) * (1 + FATOR_INCORPORACAO * incorp) * cota;
}

/** `{ segundos, linhas, meses, cenarios }`: estimativa do cálculo do estudo (0 se o horizonte não pode ser medido). */
export function estimarCusto(estudo) {
  const h = horizonte(estudo);
  const meses = h ? h.n : 0;
  let segundos = 0;
  let linhas = 0;
  let cenarios = 0;
  for (const c of estudo?.carreiras ?? []) {
    const n = Array.isArray(c.base?.linhas) ? c.base.linhas.length : 0;
    const susp = Array.isArray(c.suspensoes) ? c.suspensoes.length : 0;
    linhas += n;
    const nInativos = Array.isArray(c.base_inativos?.linhas) ? c.base_inativos.linhas.length : 0;
    linhas += nInativos;
    const atual = (c.cenarios ?? []).find((x) => x.papel === 'atual');
    const mov = c.movimentacao;
    const fatorSub = 2 ** moedasSeguras(c);
    const fatorMov = (mov?.aposentadorias ? FATOR_APOSENTADORIA : 1) * (mov?.ingressos ? FATOR_INGRESSOS : 1) * fatorSub;
    const ingressantesAposentam = ingressantesAposentamParcial(mov);
    const herdadas = (Array.isArray(atual?.regras?.eventos) ? atual.regras.eventos : []).filter((e) => e?.tipo === 'incorporacao').length;
    for (const cen of c.cenarios ?? []) {
      cenarios += 1;
      segundos += CUSTO_INATIVOS * nInativos * meses;
      segundos += fatorMov * n * meses * custoDoCenario(cen.regras, susp, cen.enquadramento, cen.papel === 'proposta' ? herdadas : 0);
      if (ingressantesAposentam) segundos += CUSTO_INGRESSANTES_APOSENTAM * Math.max(1, mov.ingressos.grupos?.length ?? 1) * meses ** 3 * fatorSub;
    }
  }
  return { segundos, linhas, meses, cenarios };
}

/**
 * Custo da análise de sensibilidade (22.4): cada rodada é um cálculo completo, então o custo é `rodadas × estimarCusto`.
 * `{ segundos, rodadas, porRodada, linhas, meses, cenarios }`.
 */
export function estimarCustoSensibilidade(estudo) {
  const k = Array.isArray(estudo?.estudo?.sensibilidade?.parametros) ? Math.min(estudo.estudo.sensibilidade.parametros.length, 6) : 0;
  const rodadas = k === 0 ? 1 : 1 + 2 * k + 2;
  const est = estimarCusto(estudo);
  return { ...est, porRodada: est.segundos, rodadas, segundos: est.segundos * rodadas };
}

/** Estimativa da sensibilidade quando passa do limiar (padrão: 1 minuto); senão `null`. */
export function custoAltoSensibilidade(estudo, limiar = limiarSegundos()) {
  const est = estimarCustoSensibilidade(estudo);
  return est.segundos > limiar ? est : null;
}

/** "cerca de 3 minutos", "cerca de 2 horas"... (arredonda para cima; nunca menos de 1 minuto). */
export function textoDuracao(segundos) {
  const min = Math.max(1, Math.ceil(segundos / 60));
  if (min < 60) return `cerca de ${min} ${min === 1 ? 'minuto' : 'minutos'}`;
  const h = Math.ceil(min / 60);
  if (h < 48) return `cerca de ${h} ${h === 1 ? 'hora' : 'horas'}`;
  return `mais de ${Math.floor(h / 24)} dias`;
}

/** Como `textoDuracao`, mas proporcional abaixo de 1 minuto: "cerca de 5 segundos" (a estimativa não infla uma análise curta para 1 minuto). */
export function textoDuracaoProporcional(segundos) {
  if (segundos >= 60) return textoDuracao(segundos);
  const s = Math.max(1, Math.ceil(segundos));
  return `cerca de ${s} ${s === 1 ? 'segundo' : 'segundos'}`;
}

/** Estimativa quando passa do limiar (padrão: 1 minuto); senão `null`. */
export function custoAlto(estudo, limiar = limiarSegundos()) {
  const est = estimarCusto(estudo);
  return est.segundos > limiar ? est : null;
}

/** Texto do aviso (vale para o Painel e para a faixa "Impacto da proposta"). */
export function textoDoAviso(est) {
  const rodadas = est.rodadas ? `, ${est.rodadas} cálculos completos` : '';
  return [criar('strong', {}, 'Este cálculo pode demorar.'),
    ` Pela estimativa, ele leva ${textoDuracao(est.segundos)} (${est.linhas} linhas, ${est.meses} meses, ${est.cenarios} cenários${rodadas}). É uma estimativa para mais: no seu computador pode ser menos. A tela continua livre e você pode cancelar a qualquer momento.`];
}

/** Faixa de aviso com os botões "Calcular assim mesmo" e "Cancelar". */
export function avisoDeCusto(est, { aoAceitar, aoCancelar }) {
  return faixa('aviso', ...textoDoAviso(est),
    criar('div', { class: 'acoes' },
      botao('Calcular assim mesmo', { variante: 'prim', aoClicar: aoAceitar, atributos: { id: 'btn-calcular-assim-mesmo' } }),
      botao('Cancelar', { aoClicar: aoCancelar, atributos: { id: 'btn-cancelar-aviso-custo' } })));
}

// "Calcular assim mesmo" vale para a edição atual do estudo: qualquer mudança no estudo pergunta de novo.
let edicaoAceita = null;
export const custoJaAceito = () => edicaoAceita === estado.edicao;
export const aceitarCusto = () => { edicaoAceita = estado.edicao; };
