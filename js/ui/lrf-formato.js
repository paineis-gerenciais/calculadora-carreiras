// Nomes, formatos e agrupamentos puros da LRF e do calendário (etapa 7, #17), sem DOM: as telas, o Excel e os slides usam os mesmos textos.
import { limitePadrao } from '../motor/lrf.js';
import { decimalParaCampo, percentual, reais } from './formatar.js';

export const FRASE_LRF = 'A ferramenta informa; quem decide é o órgão. A validação jurídica é do órgão.';
const NOME_FAIXA = { normal: 'Normal', alerta: 'Alerta', prudencial: 'Prudencial', excedido: 'Excedido' };
export const TIPO_FAIXA = { normal: 'ok', alerta: 'aviso', prudencial: 'prudencial', excedido: 'erro' };
const NOME_GRAVIDADE = { informativo: 'Informação', atencao: 'Cuidado', vedacao: 'Vedação' };
export const TIPO_GRAVIDADE = { informativo: 'info', atencao: 'aviso', vedacao: 'erro' };
const NOME_CENARIO = { atual: 'Cenário atual', proposta: 'Proposta', ambos: 'Atual e proposta' };
const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

/** "2028-08" -> "ago/2028". */
export const mesCurto = (mes) => { const m = /^(\d{4})-(\d{2})$/.exec(String(mes ?? '')); return m ? `${MESES[Number(m[2]) - 1]}/${m[1]}` : String(mes ?? '-'); };
/** Rótulo do quadrimestre: "ago/2028 (2º quadrimestre)". */
export const rotuloQuadrimestre = (q) => `${mesCurto(q.mes)} (${q.q}º quadrimestre)`;
export const nomeFaixa = (f) => NOME_FAIXA[f] ?? '-';
export const nomeCenarioLrf = (c) => NOME_CENARIO[c] ?? c;
export const nomeGravidade = (g) => NOME_GRAVIDADE[g] ?? g;
/** "93.8889" -> "93,89%"; `null` -> "n/d". */
export const pct = (t) => (t === null || t === undefined ? 'n/d' : percentual(t));
export const valor = (c) => (c === null || c === undefined ? 'n/d' : reais(c));

/** O resultado traz a verificação da LRF? */
export const temLrf = (res) => Boolean(res?.lrf);
/** O resultado traz o calendário (confirmado ou não)? */
export const temCalendario = (res) => Boolean(res?.calendario);
const PRIORIDADE_CODIGO = ['L3', 'L2', 'C1', 'C2', 'L5', 'L4', 'E2', 'E1', 'L1', 'C3'];
const ORDEM_CENARIO = { atual: 0, ambos: 1, proposta: 2 };
/** Nome do aviso na tela, no lugar do código (o código fica no atributo `data-codigo` e no Excel). */
export const NOME_ALERTA = {
  L1: 'Faixa de alerta da LRF', L2: 'Faixa prudencial: vedações', L3: 'Limite da LRF excedido', L4: 'A proposta piora a faixa', L5: 'Ingressos em faixa prudencial',
  C1: 'Aumento nos 180 dias antes do fim do mandato', C2: 'Parcelas depois do fim do mandato', C3: 'Aumento nos 180 dias antes do fim do mandato (informação)',
  E1: 'Revisão geral em período eleitoral', E2: 'Nomeações em período eleitoral',
};
/** Todos os alertas (LRF e calendário): vedação, cuidado e informação; dentro de cada um, excesso primeiro, cenário atual antes da proposta e mês. */
export function todosAlertas(res) {
  const peso = { vedacao: 0, atencao: 1, informativo: 2 };
  const pc = (c) => { const i = PRIORIDADE_CODIGO.indexOf(c); return i < 0 ? 99 : i; };
  return [...(res?.lrf?.alertas ?? []), ...(res?.calendario?.alertas ?? [])].map((a, i) => ({ a, i }))
    .sort((x, y) => (peso[x.a.gravidade] ?? 3) - (peso[y.a.gravidade] ?? 3) || pc(x.a.codigo) - pc(y.a.codigo)
      || (ORDEM_CENARIO[x.a.cenario] ?? 3) - (ORDEM_CENARIO[y.a.cenario] ?? 3) || String(x.a.mes ?? '').localeCompare(String(y.a.mes ?? '')) || x.i - y.i).map((x) => x.a);
}
/** Agrupa alertas repetidos (mesmo código, cenário e tipo, em quadrimestres diferentes): `[{ primeiro, todos }]`, na ordem recebida. */
export function agruparAlertas(alertas) {
  const mapa = new Map();
  for (const a of alertas) {
    const k = `${a.codigo}|${a.cenario}|${a.subtipo ?? ''}`;
    if (!mapa.has(k)) mapa.set(k, { primeiro: a, todos: [] });
    mapa.get(k).todos.push(a);
  }
  return [...mapa.values()];
}
/** Meses do grupo, em "jul/2028, ago/2028" (os `meses` do alerta ou o `mes`). */
export function mesesDoGrupo(g) {
  const todos = [...new Set(g.todos.flatMap((a) => (a.meses?.length ? a.meses : a.mes ? [a.mes] : [])))];
  return todos.map(mesCurto);
}
/** Texto do selo de hipótese pelo campo `origemHipotese` do motor, ou `null`. */
export const seloHipotese = (a) => ({ interpretacao_do_app: 'interpretação do app (hipótese)', leitura_do_orgao: 'leitura do órgão (hipótese)' })[a?.origemHipotese] ?? (a?.hipotese ? 'hipótese' : null);
/** Base legal que é citação de lei? `L4` compara os cenários e não cita norma. */
export const baseLegalEhNorma = (a) => !/^derivado/i.test(String(a?.baseLegal ?? ''));
export const textoBaseLegal = (a) => (baseLegalEhNorma(a) ? a.baseLegal : 'Comparação entre os cenários (cálculo do app)');

/** A verificação da LRF não foi calculada (o motor guardou só o aviso)? */
export const lrfNaoCalculada = (res) => Boolean(res?.lrf?.naoCalculada);
export const calendarioNaoCalculado = (res) => Boolean(res?.calendario?.naoCalculado);

const NOME_PODER = { legislativo: 'Legislativo', judiciario: 'Judiciário', executivo: 'Executivo', ministerio_publico: 'Ministério Público' };
export const nomePoder = (p) => NOME_PODER[p] ?? '';

/** Troca ids e códigos internos da conta escrita pelo nome da carreira e por rótulos de leitura (revisão de QA, D3 e D4). */
export function humanizarConta(texto, estudo) {
  let t = String(texto ?? '');
  for (const c of estudo?.carreiras ?? []) {
    const id = String(c.id).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    t = t.replace(new RegExp(`(ATIV|INAT)_${id}`, 'g'), (_, k) => `${k === 'ATIV' ? 'Ativos' : 'Inativos'} de ${c.nome}`).replace(new RegExp(id, 'g'), c.nome);
  }
  return t.replace(/\(informada_quadrimestre, exercício (\d{4})\)/g, '(RCL do RGF do quadrimestre)').replace(/\((ponderada|projetada), exercício (\d{4})\)/g, '(RCL estimada, exercício $2)')
    .replace(/\(informada, exercício (\d{4})\)/g, '(RCL informada, exercício $1)').replace(/n\/d: exige 12 meses calculados(?! ou)/g, TEXTO_ND);
}

/** Avisos do cálculo da LRF e do calendário: um por código e mensagem (o mesmo aviso de vários meses aparece uma vez). */
export function avisosLrf(res) {
  const todos = [...(res?.lrf?.avisos ?? []), ...(res?.calendario?.avisos ?? [])];
  const vistos = new Set();
  return todos.filter((a) => { const k = `${a.codigo}|${a.mensagem}`; if (vistos.has(k)) return false; vistos.add(k); return true; });
}

const ORDEM = ['normal', 'alerta', 'prudencial', 'excedido'];
/** A pior das faixas do resumo (atual e proposta), ou `null`. */
export function piorFaixa(resumo) {
  const fs = [resumo?.atual?.pior, resumo?.proposta?.pior].filter(Boolean);
  return fs.sort((a, b) => ORDEM.indexOf(b) - ORDEM.indexOf(a))[0] ?? null;
}


/** Data de hoje no formato AAAA-MM-DD (fuso local): é a tela, não o motor, que lê o relógio. */
export function hoje(agora = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${agora.getFullYear()}-${p(agora.getMonth() + 1)}-${p(agora.getDate())}`;
}

/** Primeiro dia do mês seguinte a `mes_posicao` e último ano do horizonte, para `sugerirCalendario`. */
export function janelaDaSugestao(mesPosicao, exercicios) {
  const [a, m] = String(mesPosicao).split('-').map(Number);
  const ano = m === 12 ? a + 1 : a;
  const mes = m === 12 ? 1 : m + 1;
  return { a_partir_de: `${ano}-${String(mes).padStart(2, '0')}-01`, ate_ano: ano + Math.max(1, Number(exercicios) || 1) - 1 };
}


/** Limite da lei para a esfera e o Poder (texto pt-BR, sem "%"), ou `null` se faltar um deles ou a combinação não existe. */
export function limiteDaLei(esfera, poder, comTcm = false) {
  const x = limitePadrao(esfera, poder, comTcm);
  return x ? decimalParaCampo(x.pct) : null;
}

/** Rótulo da origem da RCL do quadrimestre: o que é estimativa e o que veio do RGF. */
export const rotuloOrigemRcl = (origem) => ({ ponderada: 'RCL estimada', projetada: 'RCL estimada', informada: 'RCL informada', informada_quadrimestre: 'RCL do RGF' })[origem] ?? 'RCL';
/** Texto do quadrimestre completado com a linha de base (premissa), ou `null` se ele tem os 12 meses calculados. */
export const textoCompletadoPelaBase = (q) => (q?.completadoPelaBase ? `completado com a linha de base: ${q.mesesCalculados} ${q.mesesCalculados === 1 ? 'mês calculado' : 'meses calculados'} e ${q.mesesDaBase} da base (premissa)` : null);
export const TEXTO_ND = 'n/d: exige 12 meses calculados ou a despesa da linha de base';

/** "2026-12-17" -> "17/12/2026"; texto que não é data fica como está. */
export const dataBr = (iso) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso ?? '')); return m ? `${m[3]}/${m[2]}/${m[1]}` : String(iso ?? ''); };
