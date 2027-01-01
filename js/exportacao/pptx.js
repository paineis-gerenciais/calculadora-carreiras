// Exportação para PowerPoint (M5, CA-18, CA-19, CA-20): os 8 slides do modelo (docs/design/slides.md), 16:9, texto e tabelas
// nativos em Arial, gráficos como imagem desenhada da mesma especificação da tela (exportacao/graficos.js), os dois logos
// da raiz do site, selo "Dados fictícios" e impressão digital do estudo no slide de premissas.
// Os números vêm das mesmas funções da tela (agregacoes.js) e do Resultado do motor (CA-17).
//
// gerarPptx não conhece o navegador: `desenhar(spec, { largura, altura, larguraPol })` devolve o PNG como data URL e
// `logos` vem de exportacao/logos.js. Assim o gerador roda em Node nos testes.
import { blocoAParte, decomposicao, rotuloInativos } from '../ui/inativos.js';
import { AVISO_A_PARTE_APOSENTADORIA, temAposentadoriaPorRegra } from '../ui/telas/config-inativos.js';
import { carreirasInativosPequenos, textoAvisoInativos } from './inativos-pequenos.js';
import { agregado, porExercicio, relativo } from '../motor/agregacoes.js';
import { carreirasAbaixoDeK, textoAvisoCarreira } from '../motor/protecao.js';
import { FRASE_AVISO, milhoes, percentual, reais } from '../ui/formatar.js';
import { NOME_ALERTA, FRASE_LRF, dataBr, mesCurto, nomeFaixa, piorFaixa, todosAlertas } from '../ui/lrf-formato.js';
import { FRASE_SENSIBILIDADE, NOTA_EXITO, anosTexto, tornadoDoResultado } from '../ui/sensibilidade-formato.js';
import { montarSelecao } from '../ui/pacotes-estado.js';
import { avisosDoNo, dinheiro as dinPac, nomeDoNo, pct as pctPac } from '../ui/pacotes-formato.js';
import { abreviar, avisoAConferir, carreiraPrincipal, cenariosDe, indiceVigencia, premissasResumidas, tabelaImpacto } from './dados.js';
import {
  agregadoAnual, componentesAnuais, dadosImpacto, seriesComposicao, specComponentes, specComposicao, specCusto, specEvolucao, specImpacto, dinheiroNaUnidade, unidadeTornado, corEMarcaDoCenario,
} from './graficos.js';

// Tokens (tokens.css), sem "#".
const COR = {
  accent: '65266D', accentSoft: 'F0E9F0', accentTint: 'E0D4E2', ink: '242321', inkSoft: '494745', borda: 'D1BED3', branco: 'FFFFFF',
  warnSoft: 'F8ECD6', warnDark: '7A4B0A',
};
const FONTE = 'Arial';
const LARGURA_PAGINA = 13.333;
const MARGEM = 0.5;
const LARGURA_UTIL = 12.33;
const LOGO_MAX = { esquerda: { l: 2.4, a: 0.6 }, direita: { l: 1.65, a: 0.6 } };
const IMG = { largura: 2400 };
const MAX_LINHAS_TABELA = 8;

const soma = (xs) => xs.reduce((s, x) => s + x, 0);
const maiuscula = (t) => t.charAt(0).toUpperCase() + t.slice(1);

function mesEAno(data) {
  return maiuscula(data.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' }));
}

/** N4: espaço sem quebra (U+00A0) entre "R$" e o número e entre o número e "mi", para o título não quebrar no meio do valor. */
const valorSemQuebra = (t) => t.replace(/R\$ (?=\d)/g, 'R$\u00a0').replace(/(\d) mi\b/g, '$1\u00a0mi');

/** Texto de impacto em milhões, sem sinal ("R$ 3,5 mi"). */
const mi = (centavos) => milhoes(Math.abs(centavos));

class Construtor {
  constructor(PptxGenJS, m, logos) {
    this.pptx = new PptxGenJS();
    this.pptx.layout = 'LAYOUT_WIDE';
    this.pptx.title = m.estudo.estudo.nome;
    this.pptx.author = 'Simulador de carreiras';
    this.pptx.subject = 'Proposta de plano de carreira: impacto financeiro';
    // Mestres com o título como espaço reservado: o PowerPoint e os leitores de tela reconhecem o título de cada slide.
    const titulo = (o) => ({ placeholder: { options: { name: 'titulo', type: 'title', fontFace: FONTE, margin: 0, valign: 'middle', align: 'left', ...o }, text: '' } });
    this.pptx.defineSlideMaster({
      title: 'MODELO', background: { color: COR.branco },
      objects: [titulo({ x: MARGEM, y: 1.2, w: LARGURA_UTIL, h: 0.9, fontSize: 28, bold: true, color: COR.accent })],
    });
    this.pptx.defineSlideMaster({
      title: 'CAPA', background: { color: COR.branco },
      objects: [titulo({ x: MARGEM, y: 2.2, w: LARGURA_UTIL, h: 1.6, fontSize: 36, bold: true, color: COR.branco })],
    });
    this.m = m;
    this.logos = logos;
    this.ficticio = m.estudo.tipo_dados === 'ficticio';
    this.n = 0;
    this.avisos = [];
    for (const lado of ['esquerda', 'direita']) {
      if (!logos[lado]) this.avisos.push(`O arquivo do logo ${lado} não foi encontrado na raiz do site: os slides mostram uma caixa no lugar.`);
    }
  }

  texto(slide, texto, opcoes) {
    slide.addText(texto, { fontFace: FONTE, lang: 'pt-BR', margin: 0, ...opcoes });
  }

  logo(slide, lado) {
    const max = LOGO_MAX[lado];
    const y0 = 0.3;
    const alturaCab = 0.7;
    const l = this.logos[lado];
    if (l) {
      const k = Math.min(max.l / l.largura, max.a / l.altura);
      const w = l.largura * k;
      const h = l.altura * k;
      const x = lado === 'esquerda' ? MARGEM : MARGEM + LARGURA_UTIL - w;
      slide.addImage({ data: l.dados, x, y: y0 + (alturaCab - h) / 2, w, h, altText: `Logo ${lado}` });
    } else {
      const x = lado === 'esquerda' ? MARGEM : MARGEM + LARGURA_UTIL - max.l;
      this.texto(slide, `Logo ${lado} (arquivo a fornecer)`, {
        x, y: y0 + (alturaCab - max.a) / 2, w: max.l, h: max.a, shape: this.pptx.ShapeType.rect, line: { color: COR.inkSoft, width: 1, dashType: 'dash' },
        fill: { color: COR.branco }, fontSize: 12, color: COR.inkSoft, align: 'center', valign: 'middle', margin: 0.05,
      });
    }
  }

  selo(slide) {
    const o = { x: 8.4, y: 6.8, w: 3.0, h: 0.34, shape: this.pptx.ShapeType.roundRect, rectRadius: 0.05, fontSize: 12, bold: true, align: 'center', valign: 'middle' };
    if (this.ficticio) this.texto(slide, '▲ Dados fictícios', { ...o, fill: { color: COR.warnSoft }, line: { color: COR.warnDark, width: 1 }, color: COR.warnDark });
    else this.texto(slide, 'Real anonimizado', { ...o, fill: { color: COR.accentTint }, line: { color: COR.accent, width: 1 }, color: COR.accent });
  }

  /** Slide com cabeçalho (2 logos), filete, título, rodapé (nota, selo, número). */
  novo({ titulo, nota, capa = false }) {
    const slide = this.pptx.addSlide({ masterName: capa ? 'CAPA' : 'MODELO' });
    this.n++;
    this.logo(slide, 'esquerda');
    this.logo(slide, 'direita');
    slide.addShape(this.pptx.ShapeType.rect, { x: MARGEM, y: 1.05, w: LARGURA_UTIL, h: 0.04, fill: { color: COR.accent }, line: { color: COR.accent, width: 0 } });
    if (!capa) slide.addText(valorSemQuebra(abreviar(titulo, 118)), { placeholder: 'titulo', lang: 'pt-BR' });
    this.texto(slide, abreviar(nota, 165), { x: MARGEM, y: 6.75, w: 7.7, h: 0.5, fontSize: 12, color: COR.inkSoft, valign: 'middle' });
    this.selo(slide);
    this.texto(slide, String(this.n), { x: 12.0, y: 6.75, w: 0.83, h: 0.5, fontSize: 12, color: COR.inkSoft, align: 'right', valign: 'middle' });
    return slide;
  }

  /** Desenha a especificação como PNG (mínimo de 1920 px de largura, slides.md seção 6) e a insere com texto alternativo. */
  async imagem(slide, spec, { x, y, w, h }) {
    const pxPorPol = Math.max(IMG.largura / LARGURA_UTIL, 1920 / w);
    const url = await this.m.desenhar(spec, { largura: Math.round(w * pxPorPol), altura: Math.round(h * pxPorPol), larguraPol: w });
    slide.addImage({ data: url.replace(/^data:/, ''), x, y, w, h, altText: spec.textoAlternativo });
  }
}

/** `cenario` (índice na carreira): cabeçalho com a cor e a marca fixas do cenário (CA-9), sempre com o nome escrito. */
function celulaTab(texto, { num = false, negrito = false, fundo = null, cenario = null } = {}) {
  const o = { fontFace: FONTE, fontSize: 14, color: COR.ink, align: num ? 'right' : 'left', valign: 'middle', bold: negrito, lang: 'pt-BR' };
  if (fundo) o.fill = { color: fundo };
  if (cenario === null) return { text: texto, options: o };
  const { cor, marca } = corEMarcaDoCenario(cenario);
  o.color = cor.slice(1).toUpperCase();
  return { text: `${marca} ${texto}`, options: o };
}

/** Nome em título e legenda: sem o "(Dados fictícios)" do fim, que o selo de cada slide já diz, e cortado em `max`. */
function nomeCurto(t, max = 30) { return abreviar(String(t).replace(/\s*\(Dados fictícios\)\s*$/i, '') || t, max); }
/** Nome da proposta no título: mais curto quando o título leva também o nome da carreira, para o valor não ser cortado. */
const nomeProp = (c, nome) => nomeCurto(nome, c.m.daCarreira ? 18 : 30);

// ----------------------------------------------------------------------------------------------------- slides

function capa(c) {
  const { estudo } = c.m;
  const s = c.novo({ capa: true, nota: c.m.notaFonte });
  s.addShape(c.pptx.ShapeType.rect, { x: 0, y: 1.4, w: LARGURA_PAGINA, h: 4.9, fill: { color: COR.accent }, line: { color: COR.accent, width: 0 } });
  s.addText(abreviar(estudo.estudo.nome, 90), { placeholder: 'titulo', lang: 'pt-BR' });
  c.texto(s, 'Proposta de plano de carreira: impacto financeiro', { x: MARGEM, y: 4.0, w: LARGURA_UTIL, h: 0.5, fontSize: 20, color: COR.branco, valign: 'middle' });
  c.texto(s, mesEAno(c.m.geradoEm), { x: MARGEM, y: 4.6, w: LARGURA_UTIL, h: 0.5, fontSize: 20, color: COR.branco, valign: 'middle' });
}

function premissas(c) {
  const itens = premissasResumidas(c.m.estudo, c.m.res, c.m.impressao);
  const s = c.novo({
    titulo: 'As premissas do estudo definem o resultado: confira antes de usar os números',
    nota: 'Estimativa de apoio à decisão; não é peça oficial. Premissas completas e memória de cálculo no arquivo Excel.',
  });
  const coluna = (lista, x) => {
    const runs = [];
    lista.forEach((it, i) => {
      runs.push({ text: `${it.rotulo}: `, options: { bold: true, color: COR.ink } });
      runs.push({ text: it.valor, options: { color: COR.ink, breakLine: i < lista.length - 1 } });
    });
    c.texto(s, runs, { x, y: 2.2, w: 6.0, h: 4.4, fontSize: itens.length > 14 ? 15 : 18, valign: 'top', paraSpaceAfter: itens.length > 14 ? 5 : 8 });
  };
  coluna(itens.slice(0, 7), MARGEM);
  coluna(itens.slice(7, 17), MARGEM + 6.33);
}

/** Formata os valores da tabela de impacto: reais com centavos, ou milhares inteiros se não couber. */
function formatadorDeTabela(valores) {
  const longo = valores.some((v) => reais(v).length > 17);
  return longo
    ? { fmt: (v) => new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 0 }).format(Math.round(v / 100000)), unidade: 'R$ mil' }
    : { fmt: (v) => reais(v), unidade: 'R$' };
}

function tabelaDeImpacto(c, { atual, proposta, res }) {
  const nomeP = nomeCurto(proposta.nome, 18);
  const t = tabelaImpacto(res, atual, proposta);
  const vig = indiceVigencia(res);
  const linhas = t.linhas.slice(vig, vig + MAX_LINHAS_TABELA);
  const cortou = vig + MAX_LINHAS_TABELA < t.linhas.length;
  const todos = [...t.linhas.flatMap((l) => [l.atual, l.proposta, l.dif, l.acum]), t.total.atual, t.total.proposta, t.total.dif, t.total.acum];
  const { fmt, unidade } = formatadorDeTabela(todos);
  const cabecalho = ['Exercício', 'Meses', `Atual (${unidade})`, `${nomeP} (${unidade})`, `Diferença (${unidade})`, `Acumulado (${unidade})`]
    .map((h, i) => celulaTab(h, { negrito: true, fundo: COR.accentSoft, num: h !== 'Exercício', cenario: i === 2 ? 0 : i === 3 ? proposta.estilo : null }));
  const corpo = linhas.map((l) => [
    celulaTab(String(l.ano)),
    celulaTab(l.mesesImpacto > 0 && l.mesesImpacto < l.meses ? `${l.meses} (${l.mesesImpacto} com impacto)` : String(l.meses), { num: true }),
    celulaTab(fmt(l.atual), { num: true }), celulaTab(fmt(l.proposta), { num: true }), celulaTab(fmt(l.dif), { num: true, negrito: true }), celulaTab(fmt(l.acum), { num: true }),
  ]);
  const tot = [`Total${cortou ? ' (todos os exercícios)' : ''}`, String(t.total.meses), fmt(t.total.atual), fmt(t.total.proposta), fmt(t.total.dif), fmt(t.total.acum)]
    .map((x, i) => celulaTab(x, { negrito: true, fundo: COR.accentTint, num: i > 0 }));
  return { linhas: [cabecalho, ...corpo, tot], cortou, t, vig };
}

function slideTabela(c, ctx) {
  const { res, atual, propostas } = ctx;
  const p = propostas[0];
  if (!p) {
    const exAt = porExercicio(atual.mensal.total, res);
    const vig = indiceVigencia(res);
    const linhas = exAt.slice(vig, vig + MAX_LINHAS_TABELA);
    const todos = exAt.map((x) => x.valor);
    const { fmt, unidade } = formatadorDeTabela(todos);
    const s = c.novo({
      titulo: `${c.m.daCarreira}O cenário atual custa ${mi(exAt[exAt.length - 1].valor)} em ${exAt[exAt.length - 1].ano}; não há proposta para comparar`,
      nota: c.m.notaCarreira,
    });
    const corpo = linhas.map((l) => [celulaTab(String(l.ano)), celulaTab(String(l.meses), { num: true }), celulaTab(fmt(l.valor), { num: true })]);
    s.addTable([
      ['Exercício', 'Meses', `Atual (${unidade})`].map((h, i) => celulaTab(h, { negrito: true, fundo: COR.accentSoft, num: h !== 'Exercício', cenario: i === 2 ? 0 : null })), ...corpo,
      ['Total', String(soma(exAt.map((x) => x.meses))), fmt(soma(todos))].map((x, i) => celulaTab(x, { negrito: true, fundo: COR.accentTint, num: i > 0 })),
    ], { x: MARGEM, y: 2.2, w: LARGURA_UTIL, colW: [3, 3, 6.33], rowH: 0.4, border: { type: 'solid', pt: 0.5, color: COR.borda } });
    return;
  }
  const { linhas, cortou, t, vig } = tabelaDeImpacto(c, { atual, proposta: p, res });
  const lv = t.linhas[vig];
  const sinal = (v) => (v >= 0 ? 'a mais' : 'a menos');
  const s = c.novo({
    titulo: `${c.m.daCarreira}${nomeProp(c, p.nome)} custa ${mi(lv.dif)} ${sinal(lv.dif)} em ${lv.ano} e ${mi(t.total.acum)} ${sinal(t.total.acum)} acumulados até ${res.exercicios[res.exercicios.length - 1].ano}`,
    nota: c.m.notaCarreira,
  });
  s.addTable(linhas, { x: MARGEM, y: 2.2, w: LARGURA_UTIL, colW: [1.4, 2.4, 2.1, 2.1, 2.2, 2.13], rowH: 0.4, border: { type: 'solid', pt: 0.5, color: COR.borda } });
  if (cortou) {
    c.texto(s, 'Demais exercícios no arquivo Excel.', { x: MARGEM, y: 6.3, w: LARGURA_UTIL, h: 0.3, fontSize: 14, color: COR.inkSoft, valign: 'middle' });
  }
}

async function slideCusto(c, ctx) {
  const { res, atual, propostas } = ctx;
  const sels = [atual, ...propostas.slice(0, 3)];
  const spec = specCusto(res, sels, c.ficticio);
  const fim = res.exercicios.length - 1;
  const ano = res.exercicios[fim].ano;
  const valorFim = (cen) => porExercicio(cen.mensal.total, res)[fim].valor;
  const titulo = propostas.length
    ? `${c.m.daCarreira}O custo anual de ${nomeProp(c, propostas[0].nome)} chega a ${mi(valorFim(propostas[0]))} em ${ano}, contra ${mi(valorFim(atual))} no cenário atual`
    : `${c.m.daCarreira}O custo anual do cenário atual vai de ${mi(porExercicio(atual.mensal.total, res)[0].valor)} em ${res.exercicios[0].ano} a ${mi(valorFim(atual))} em ${ano}`;
  const s = c.novo({ titulo, nota: c.m.notaCarreira });
  await c.imagem(s, spec, { x: MARGEM, y: 2.2, w: LARGURA_UTIL, h: 4.4 });
  const dec = decomposicao(atual);
  if (dec) { // aposentadoria por regra: o total soma os inativos gerados; a queda dos ativos não é economia
    c.texto(s, `O custo inclui ${rotuloInativos(res) === 'inativos e pensionistas' ? 'os inativos e pensionistas' : 'os inativos gerados pelas aposentadorias'}. Cenário atual no horizonte: ativos ${mi(dec.ativos)} e ${rotuloInativos(res) === 'inativos e pensionistas' ? 'inativos e pensionistas' : 'inativos gerados'} ${mi(dec.inativos)}.`,
      { x: MARGEM, y: 6.62, w: LARGURA_UTIL, h: 0.3, fontSize: 12, color: COR.inkSoft, valign: 'middle' });
  } else if (blocoAParte(atual)) { // conta à parte: o gráfico é só dos ativos
    c.texto(s, 'Só ativos. Inativos e pensionistas estão à parte, no slide dedicado.', { x: MARGEM, y: 6.62, w: LARGURA_UTIL, h: 0.3, fontSize: 12, color: COR.inkSoft, valign: 'middle' });
  }
}

/**
 * Slide "Inativos e pensionistas (conta à parte)": custo e impacto próprios do bloco, sem soma com os ativos (regras de população, 6.8).
 * Só existe no modo `a_parte`.
 */
function slideInativosAParte(c, ctx) {
  const { res, atual, propostas } = ctx;
  if (!blocoAParte(atual)) return;
  const p = propostas[0];
  const comoTotal = (x) => ({ ...x, mensal: { ...x.mensal, total: x.mensal.inativos } });
  const aviso = `Conta à parte: este bloco não soma com os ativos. ${temAposentadoriaPorRegra(c.m.estudo) ? AVISO_A_PARTE_APOSENTADORIA : ''}`.trim();
  const fim = res.exercicios.length - 1;
  if (!p || !blocoAParte(p)) {
    const exAt = porExercicio(atual.mensal.inativos, res).map((x) => x.valor);
    const { fmt, unidade } = formatadorDeTabela(exAt);
    const s = c.novo({ titulo: `${c.m.daCarreira}Inativos e pensionistas (conta à parte): ${mi(exAt[fim])} em ${res.exercicios[fim].ano}, sem somar aos ativos`, nota: c.m.notaCarreira });
    const corpo = res.exercicios.slice(0, MAX_LINHAS_TABELA).map((ex, i) => [celulaTab(String(ex.ano)), celulaTab(String(ex.meses), { num: true }), celulaTab(fmt(exAt[i]), { num: true })]);
    s.addTable([['Exercício', 'Meses', `Inativos e pensionistas (${unidade})`].map((h) => celulaTab(h, { negrito: true, fundo: COR.accentSoft, num: h !== 'Exercício' })), ...corpo],
      { x: MARGEM, y: 2.2, w: LARGURA_UTIL, colW: [3, 3, 6.33], rowH: 0.4, border: { type: 'solid', pt: 0.5, color: COR.borda } });
    c.texto(s, aviso, { x: MARGEM, y: 6.2, w: LARGURA_UTIL, h: 0.6, fontSize: 12, color: COR.inkSoft, valign: 'middle' });
    return;
  }
  const { linhas, cortou, t, vig } = tabelaDeImpacto(c, { atual: comoTotal(atual), proposta: comoTotal(p), res });
  const lv = t.linhas[vig];
  const sinal = (v) => (v >= 0 ? 'a mais' : 'a menos');
  const s = c.novo({
    titulo: `${c.m.daCarreira}Inativos e pensionistas (conta à parte): ${nomeProp(c, p.nome)} custa ${mi(lv.dif)} ${sinal(lv.dif)} em ${lv.ano} e ${mi(t.total.acum)} ${sinal(t.total.acum)} acumulados`,
    nota: c.m.notaCarreira,
  });
  s.addTable(linhas, { x: MARGEM, y: 2.2, w: LARGURA_UTIL, colW: [1.4, 2.4, 2.1, 2.1, 2.2, 2.13], rowH: 0.4, border: { type: 'solid', pt: 0.5, color: COR.borda } });
  c.texto(s, `${aviso}${cortou ? ' Demais exercícios no arquivo Excel.' : ''}`, { x: MARGEM, y: 6.2, w: LARGURA_UTIL, h: 0.6, fontSize: 12, color: COR.inkSoft, valign: 'middle' });
}

/**
 * Slide "Limites da LRF" (etapa 7, #17): faixa por quadrimestre, atual e proposta, margem até o prudencial, os alertas principais e a
 * situação das datas do calendário. Só existe com a LRF ligada. A ferramenta informa; quem decide é o órgão.
 */
function slideLrf(c, ctx) {
  const l = ctx.res.lrf;
  if (!l || l.naoCalculada) return;
  const pc = (t) => (t === null || t === undefined ? 'n/d' : `${percentual(t)}`);
  const calculados = l.quadrimestres.filter((q) => !q.nd);
  const pior = piorFaixa(l.resumo);
  const titulo = l.resumo.semDados || !pior
    ? 'Limites da LRF: nenhum quadrimestre tem 12 meses calculados (n/d)'
    : `Limites da LRF: a pior faixa do horizonte é ${nomeFaixa(pior).toLowerCase()}${l.resumo.mudaDeFaixa ? ', e a proposta muda a faixa do cenário atual' : ''}`;
  const s = c.novo({ titulo, nota: c.m.notaFonte });
  const comProposta = ctx.propostas.length > 0;
  const cab = ['Quadrimestre', 'Atual: % do limite', 'Atual: faixa', ...(comProposta ? ['Proposta: % do limite', 'Proposta: faixa', 'Margem até o prudencial (R$)'] : [])];
  const maximo = Math.min(calculados.length, MAX_LINHAS_TABELA);
  const corpo = calculados.slice(0, maximo).map((q) => [celulaTab(`${mesCurto(q.mes)} (${q.q}º)`), celulaTab(pc(q.cenarios.atual.pctLimite), { num: true }), celulaTab(nomeFaixa(q.cenarios.atual.faixa)),
    ...(comProposta ? [celulaTab(pc(q.cenarios.proposta.pctLimite), { num: true }), celulaTab(nomeFaixa(q.cenarios.proposta.faixa)), celulaTab(reais(q.cenarios.proposta.margemPrudencial), { num: true })] : [])]);
  if (corpo.length) {
    s.addTable([cab.map((h, i) => celulaTab(h, { negrito: true, fundo: COR.accentSoft, num: h.includes('%') || h.includes('R$'), cenario: h.startsWith('Atual') ? 0 : h.startsWith('Proposta') ? 1 : null })), ...corpo],
      { x: MARGEM, y: 2.0, w: LARGURA_UTIL, colW: comProposta ? [2.2, 2.0, 1.8, 2.1, 1.8, 2.43] : [4, 4, 4.33], rowH: 0.34, border: { type: 'solid', pt: 0.5, color: COR.borda } });
  }
  const alertas = todosAlertas(ctx.res);
  const vistos = new Set();
  const principais = alertas.filter((a) => { const k = `${a.codigo}|${a.cenario}`; if (vistos.has(k)) return false; vistos.add(k); return true; }).slice(0, 3);
  const cal = ctx.res.calendario;
  const linhas = [
    `Limite do Poder: ${percentual(l.limite.pct)} da RCL (${l.limite.origem === 'padrao' ? 'padrão da LRF' : 'informado'}). Despesa com ativos e inativos.${l.somenteEstudo ? ' Só o estudo: sem as outras despesas do Poder.' : ''}`,
    ...(principais.length ? principais.map((a) => `${NOME_ALERTA[a.codigo] ?? a.codigo} (${a.cenario === 'proposta' ? 'proposta' : a.cenario === 'atual' ? 'atual' : 'atual e proposta'}, ${a.mes ? mesCurto(a.mes) : a.exercicio}): ${abreviar(a.texto, 120)}`) : ['Nenhum alerta da LRF.']),
    ...(cal ? [cal.situacao === 'confirmado' ? `Datas do calendário confirmadas pelo usuário em ${dataBr(cal.confirmadoEm)}.` : 'Datas do calendário sugeridas e não confirmadas: sem alertas de calendário.'] : []),
    `${FRASE_LRF} Base legal e textos da lei a conferir; detalhes no Excel.${calculados.length > maximo ? ' Demais quadrimestres no Excel.' : ''}`,
  ];
  c.texto(s, linhas.join('\n'), { x: MARGEM, y: 2.0 + 0.34 * (corpo.length + 1) + 0.15, w: LARGURA_UTIL, h: Math.max(1.2, 6.9 - (2.0 + 0.34 * (corpo.length + 1) + 0.15)), fontSize: 11, color: COR.inkSoft, valign: 'top', paraSpaceAfter: 3 });
}

/**
 * Slide "Sensibilidade" (etapa 7, #18): o gráfico tornado do impacto acumulado (M1) por parâmetro, com a linha da base e a faixa combinada.
 * Só existe se a análise foi rodada nesta versão do estudo (`m.sensibilidade`); a exportação não dispara os cálculos sozinha.
 */
const dinheiroTornado = (sens, v) => {
  const vals = [...sens.tornado.flatMap((t) => [t.minimo, t.maximo]), sens.base.m1, ...(sens.extremos?.faixaM1 ? [sens.extremos.faixaM1.minimo, sens.extremos.faixaM1.maximo] : [])];
  return dinheiroNaUnidade(v, unidadeTornado(vals));
};

async function slideSensibilidade(c) {
  const sens = c.m.sensibilidade;
  if (!sens?.tornado?.length) return;
  const f = sens.extremos?.faixaM1;
  const titulo = f
    ? `O impacto acumulado fica entre ${dinheiroTornado(sens, f.minimo)} e ${dinheiroTornado(sens, f.maximo)} nos cenários-limite; pesa mais: ${abreviar(sens.tornado[0].rotulo, 60)}`
    : `Sensibilidade do impacto acumulado: pesa mais ${abreviar(sens.tornado[0].rotulo, 60)}`;
  const s = c.novo({ titulo: abreviar(titulo, 150), nota: c.m.notaFonte });
  await c.imagem(s, tornadoDoResultado(sens, c.ficticio), { x: MARGEM, y: 2.0, w: LARGURA_UTIL, h: 3.9 });
  c.texto(s, `${FRASE_SENSIBILIDADE} Linha tracejada: base (${dinheiroTornado(sens, sens.base.m1)}); faixa clara com contorno: cenários-limite; barra: faixa do impacto de cada parâmetro, do valor mínimo ao máximo. ${NOTA_EXITO} M2 (${anosTexto(sens.base.m2Exercicios)}) e M3 no Excel.`,
    { x: MARGEM, y: 6.0, w: LARGURA_UTIL, h: 0.75, fontSize: 12, color: COR.inkSoft, valign: 'top' });
}

/**
 * Slides "Pacotes" (etapa 7, #34): um por visão do pacote (ou da comparação) que a tela mostrou. Tabela do total e dos nós do primeiro nível,
 * com o aviso de nó pequeno (23.4): o valor é mostrado e o aviso vem na nota do slide. Detalhe dos demais níveis no Excel.
 */
function slidesPacotes(c) {
  const sel = c.m.pacotesSelecao;
  if (!sel?.a) return;
  const r = montarSelecao(c.m.res, c.m.estudo, sel);
  if (r.erro) return;
  const MAXN = 7;
  const alvo = r.comparacao ?? r.a;
  for (const vis of alvo.visoes) {
    const raiz = vis.raiz;
    const nos = [raiz, ...raiz.filhos.slice(0, MAXN)];
    const cortou = raiz.filhos.length > MAXN;
    const benef = vis.bloco === 'inativos'; // visão dos inativos: o custo médio é por beneficiário-mês (D3)
    const chaveCusto = benef ? 'beneficiario' : 'servidor';
    const th = (t, num) => celulaTab(t, { negrito: true, fundo: COR.accentSoft, num });
    let titulo; let cabeca; let corpo; let colW;
    if (r.comparacao) {
      const cmp = r.comparacao;
      titulo = `${nomeCurto(cmp.b.nome, 36)} custa ${mi(raiz.diferenca.total)} ${raiz.diferenca.total >= 0 ? 'a mais' : 'a menos'} que ${nomeCurto(cmp.a.nome, 36)} no horizonte`;
      cabeca = ['Grupo', `Total: ${nomeCurto(cmp.a.nome, 14)}`, `Total: ${nomeCurto(cmp.b.nome, 14)}`, 'Diferença (B menos A)', `Custo médio por ${benef ? 'beneficiário' : 'servidor'}-mês (A / B)`].map((t, i) => th(t, i > 0));
      corpo = nos.map((no, i) => [nomeCurto(nomeDoNo(no), 34), dinPac(no.a.pacote.total), dinPac(no.b.pacote.total), dinPac(no.diferenca.total), `${dinPac(no.a.custoMedio?.[chaveCusto])} / ${dinPac(no.b.custoMedio?.[chaveCusto])}`]
        .map((t, j) => celulaTab(t, { num: j > 0, negrito: i === 0, fundo: i === 0 ? COR.accentTint : null })));
      colW = [3.4, 2.2, 2.2, 2.2, 2.33];
    } else {
      titulo = `${nomeCurto(r.a.pacote.nome, 40)}: impacto acumulado de ${raiz.impacto.total < 0 ? '-' : ''}${mi(raiz.impacto.total)} sobre o cenário atual`;
      cabeca = ['Grupo', 'Total no pacote', 'Impacto acumulado', 'Participação', 'Contribuição ao impacto', `Custo médio por ${benef ? 'beneficiário' : 'servidor'}-mês`].map((t, i) => th(t, i > 0));
      corpo = nos.map((no, i) => [nomeCurto(nomeDoNo(no), 30), dinPac(no.pacote.total), dinPac(no.impacto.total), pctPac(no.participacao.total), pctPac(no.contribuicao.total), dinPac(no.custoMedio?.[chaveCusto]?.pacote.total)]
        .map((t, j) => celulaTab(t, { num: j > 0, negrito: i === 0, fundo: i === 0 ? COR.accentTint : null })));
      colW = [3.0, 2.15, 2.15, 1.5, 1.7, 1.83];
    }
    if (alvo.visoes.length > 1) titulo = `${vis.rotulo}: ${titulo}`;
    const s = c.novo({ titulo: abreviar(titulo, 150), nota: c.m.notaFonte });
    s.addTable([cabeca, ...corpo], { x: MARGEM, y: 2.0, w: LARGURA_UTIL, colW, rowH: 0.42, fontSize: 12, border: { type: 'solid', pt: 0.5, color: COR.borda } });
    const notas = [];
    const pequenos = nos.map((no) => ({ no, avisos: avisosDoNo(no, alvo.k, vis.bloco) })).filter((x) => x.avisos.length);
    if (pequenos.length) notas.push(`Atenção: ${pequenos.slice(0, 3).map((x) => `${nomeCurto(nomeDoNo(x.no), 24)}, ${x.avisos[0].texto}`).join('; ')}${pequenos.length > 3 ? '; e outros nós no Excel' : ''}.`);
    if (cortou) notas.push('Demais grupos e níveis no arquivo Excel, aba Pacotes.');
    notas.push(`Participação e contribuição ao impacto são sobre o total do grupo de cima; custo médio é a soma do custo dividida pela soma de ${benef ? 'beneficiários' : 'servidores'}-mês (não é média de médias).`);
    c.texto(s, notas.join(' '), { x: MARGEM, y: 6.0, w: LARGURA_UTIL, h: 0.7, fontSize: 12, color: COR.inkSoft, valign: 'top' });
  }
}

async function slideImpacto(c, ctx) {
  const { res, atual, propostas } = ctx;
  if (!propostas.length) {
    const s = c.novo({ titulo: 'Esta carreira não tem proposta: não há impacto incremental a mostrar', nota: c.m.notaCarreira });
    c.texto(s, 'Cadastre uma proposta na tela Carreiras ou duplique um cenário na tela Projeção para comparar com o cenário atual.', {
      x: MARGEM, y: 2.4, w: LARGURA_UTIL, h: 1.2, fontSize: 20, color: COR.inkSoft, valign: 'top',
    });
    return;
  }
  const props = propostas.slice(0, 3);
  const atuais = porExercicio(atual.mensal.total, res).map((x) => x.valor);
  const dados = dadosImpacto(res, props, atuais);
  const fim = res.exercicios.length - 1;
  const ano = res.exercicios[fim].ano;
  let titulo;
  if (dados.length === 1) {
    const v = dados[0].acum[fim];
    titulo = `${c.m.daCarreira}O impacto acumulado de ${nomeProp(c, dados[0].p.nome)} chega a ${v < 0 ? '-' : ''}${mi(v)} em ${ano}`;
  } else {
    const acs = dados.map((d) => d.acum[fim]);
    titulo = `${c.m.daCarreira}O impacto acumulado até ${ano} vai de ${milhoes(Math.min(...acs))} a ${milhoes(Math.max(...acs))}, conforme a proposta`;
  }
  const s = c.novo({
    titulo,
    nota: c.m.daCarreira ? c.m.notaCarreira : 'Impacto = proposta menos cenário atual, mesma revisão geral nos dois (art. 16–17 da LRF aplicável; validação do órgão).',
  });
  await c.imagem(s, specImpacto(res, dados, c.ficticio), { x: MARGEM, y: 2.2, w: LARGURA_UTIL, h: 4.4 });
}

async function slideComparacao(c, ctx) {
  const { res, estudo } = c.m;
  const MAX = 6;
  if (estudo.carreiras.length >= 2) {
    const ids = estudo.carreiras.map((x) => x.id);
    const validas = estudo.carreiras.map((x) => ({
      id: x.id, nome: nomeCurto(x.nome, 24), cen: res.carreiras.find((r) => r.id === x.id).cenarios.find((k) => k.papel === 'atual'),
    }));
    let grupo = validas;
    if (validas.length > MAX) {
      const resto = validas.slice(MAX - 1);
      const agg = agregado(res, resto.map((r) => r.id), 'atual');
      grupo = [...validas.slice(0, MAX - 1), { id: 'demais', nome: 'Demais carreiras', cen: { mensal: agg.mensal } }];
    }
    const series = seriesComposicao(grupo, res);
    const aggAnual = agregadoAnual(res, ids, 'atual');
    const fim = res.exercicios.length - 1;
    const maior = validas.map((v) => ({ nome: v.nome, valor: porExercicio(v.cen.mensal.total, res)[fim].valor })).sort((a, b) => b.valor - a.valor)[0];
    const s = c.novo({
      titulo: `As ${estudo.carreiras.length} carreiras somam ${mi(aggAnual[fim])} em ${res.exercicios[fim].ano}; a maior é ${maior.nome}`,
      nota: 'Cenário atual de cada carreira; mesmo estudo e mesma data de tabela. Detalhe por carreira no arquivo Excel.',
    });
    await c.imagem(s, specComposicao(res, series, aggAnual, c.ficticio), { x: MARGEM, y: 2.2, w: LARGURA_UTIL, h: 4.4 });
    return;
  }
  // uma só carreira: componentes do custo do último cenário (proposta, se houver)
  const cen = ctx.propostas[0] ?? ctx.atual;
  const comp = componentesAnuais(res, cen);
  const fim = res.exercicios.length - 1;
  const s = c.novo({
    titulo: `Em ${res.exercicios[fim].ano}, ${nomeCurto(cen.nome)} custa ${mi(comp.tot[fim])}, dos quais ${mi(comp.vv[fim])} em vencimentos e vantagens${comp.ina ? ` e ${mi(comp.ina[fim])} em ${rotuloInativos(res) === 'inativos e pensionistas' ? 'inativos e pensionistas' : 'inativos gerados'}` : ''}`,
    nota: 'Componentes do custo por exercício. O estudo tem uma só carreira: não há comparação entre carreiras.',
  });
  await c.imagem(s, specComponentes(res, cen, comp, c.ficticio), { x: MARGEM, y: 2.2, w: LARGURA_UTIL, h: 4.4 });
}

async function slideEvolucao(c) {
  const ev = c.m.evolucao;
  if (!ev) {
    const s = c.novo({ titulo: 'A evolução individual não pôde ser calculada para este estudo', nota: c.m.notaFonte });
    c.texto(s, 'Use a tela Evolução individual para escolher a posição inicial e simular.', { x: MARGEM, y: 2.4, w: LARGURA_UTIL, h: 1, fontSize: 20, color: COR.inkSoft, valign: 'top' });
    return;
  }
  const r = ev.resultado;
  const n = r.meses.length;
  const ini = r.valorEsperado[0];
  const fim = r.valorEsperado[n - 1];
  const rotValor = ev.certo ? 'Vencimento da tabela' : 'Valor esperado do vencimento';
  const anos = ev.anos;
  const s = c.novo({
    titulo: `${c.m.daCarreira && ev.carreiraNome ? `${nomeCurto(ev.carreiraNome, 24)}: ` : ''}${rotValor} vai de ${reais(ini)} a ${reais(fim)} em ${anos} ${anos === 1 ? 'ano' : 'anos'}`,
    nota: `${ev.padrao ? 'Simulação padrão: ingresso' : 'Simulação: início'} em ${ev.posicao.eixo1}-${ev.posicao.eixo2}, ${ev.cenarioNome}. Premissas de êxito e de revisão geral na aba Evolução individual do Excel.`,
  });
  await c.imagem(s, specEvolucao(r, rotValor, c.ficticio, ev.cenarioIndice ?? 0), { x: MARGEM, y: 2.2, w: 8.2, h: 4.4 });
  const cartoes = [
    ['Valor inicial', reais(ini)],
    [`Valor após ${anos} ${anos === 1 ? 'ano' : 'anos'}`, reais(fim)],
    ['Variação', percentual(relativo(fim - ini, ini))],
  ];
  cartoes.forEach(([rotulo, valor], i) => {
    const y = 2.2 + i * 1.5;
    s.addShape(c.pptx.ShapeType.rect, { x: 8.95, y, w: 3.88, h: 1.3, fill: { color: COR.branco }, line: { color: COR.borda, width: 1 } });
    c.texto(s, [{ text: rotulo, options: { color: COR.inkSoft, breakLine: true } }, { text: valor, options: { bold: true, color: COR.ink } }], {
      x: 9.1, y: y + 0.1, w: 3.58, h: 1.1, fontSize: 18, valign: 'middle', paraSpaceAfter: 6,
    });
  });
}

/** Itens do slide final sobre o que entra e o que fica fora do cálculo (S8), conforme os mecanismos ligados no estudo. */
export function foraDoCalculo(estudo) {
  const carr = estudo.carreiras ?? [];
  const aposenta = carr.some((c) => c.movimentacao?.aposentadorias?.ativa);
  const rpps = carr.some((c) => c.movimentacao?.aposentadorias?.ativa && c.movimentacao.aposentadorias.regime !== 'rgps');
  const ingressa = carr.some((c) => c.movimentacao?.ingressos?.ativo);
  const entra = [];
  if (aposenta) entra.push(rpps ? `aposentados gerados pela regra de aposentadoria (provento, 13º e encargos, ${estudo.estudo?.inativos?.modo === 'a_parte' ? 'no bloco dos inativos, à parte' : 'somados ao total'})` : 'aposentadoria por regra (RGPS: o provento sai da conta do ente)');
  if (ingressa) entra.push('ingressos projetados de novos servidores (plano e reposição das saídas)');
  // Mecanismos da v2.0 que o estudo liga, no atual ou numa proposta: o slide dizia que estavam fora do cálculo.
  const regras = carr.flatMap((c) => (c.cenarios ?? []).map((x) => x.regras ?? {}));
  const trilhas = regras.flatMap((r) => r.trilhas ?? []);
  if (regras.some((r) => r.estagio)) entra.push('estágio probatório');
  if (trilhas.some((t) => t.apos_topo)) entra.push('ganho depois do topo da carreira');
  if (trilhas.some((t) => typeof t.primeiro_intersticio_meses === 'number')) entra.push('primeiro interstício diferente dos seguintes');
  const fora = [];
  const temBase = carr.some((c) => c.base_inativos);
  if (temBase) entra.push(`base de inativos e pensionistas (${estudo.estudo?.inativos?.modo === 'a_parte' ? 'conta à parte, sem somar aos ativos' : 'somada ao total'}; sem extinção de benefícios se a taxa for 0%)`);
  if (!aposenta && !temBase && !estudo.estudo?.inativos?.ativo) fora.push('servidores inativos');
  if (!ingressa) fora.push('novos ingressos (a base é fechada, com taxa de saída opcional)');
  fora.push('requisitos pessoa a pessoa (só a taxa de êxito os representa)');
  const lista = (xs) => (xs.length > 1 ? `${xs.slice(0, -1).join(', ')} e ${xs[xs.length - 1]}` : xs[0]);
  return [...(entra.length ? [`No cálculo, por premissa definida no estudo: ${lista(entra)}.`] : []), `Fora do cálculo: ${lista(fora)}.`];
}

function fonteELimites(c) {
  const nome = abreviar(c.m.estudo.estudo.nome, 60);
  const s = c.novo({
    titulo: 'Estimativa de apoio à decisão: o que o cálculo inclui e o que fica de fora',
    nota: 'Não é peça oficial; a validação jurídica é do órgão.',
  });
  const itens = [
    'No cálculo: tabela salarial, progressão e promoção por trilhas, parcelas, revisão geral, 13º salário, 1/3 de férias e encargos patronais, conforme as premissas.',
    ...foraDoCalculo(c.m.estudo),
    `Fonte: ${nome}, simulador de carreiras; base de ${c.m.estudo.estudo.mes_posicao}; valores nominais, em R$.`,
    ...(avisoAConferir(c.m.estudo) ? [avisoAConferir(c.m.estudo)] : []),
    FRASE_AVISO,
    `Impressão digital do estudo: ${c.m.impressao ?? '-'}. Premissas completas e memória de cálculo no arquivo Excel.`,
  ];
  const pequenas = [
    ...carreirasAbaixoDeK(c.m.estudo).slice(0, 3).map((x) => `Atenção, ${textoAvisoCarreira(c.m.estudo, x)}.`),
    ...carreirasInativosPequenos(c.m.res, c.m.estudo).slice(0, 3).map((x) => `Atenção, ${textoAvisoInativos(c.m.estudo, x)}.`),
  ];
  itens.unshift(...pequenas);
  c.texto(s, itens.map((t, i) => ({ text: t, options: { bullet: { indent: 18 }, breakLine: i < itens.length - 1 } })), {
    x: MARGEM, y: 2.2, w: LARGURA_UTIL, h: 4.4, // com 6 itens ou mais (caso do modelo de Taubaté), 18 pt quase encosta no rodapé: 16 pt deixa folga para nome longo e outra fonte
    fontSize: pequenas.length ? 14 : itens.length > 5 ? 16 : 18, color: COR.ink, valign: 'top', paraSpaceAfter: 6,
  });
}

/**
 * Gera o PPTX (Blob). `m`: { estudo, res, impressao, geradoEm, evolucao, desenhar }; `logos`: { esquerda, direita } (ou null);
 * `PptxGenJS`: construtor da biblioteca. Devolve { blob, avisos }.
 */
export async function gerarPptx(m, { logos, PptxGenJS }) {
  const { estudo, res } = m;
  const i = carreiraPrincipal(estudo);
  const car = estudo.carreiras[i];
  const { atual, propostas } = cenariosDe(res, car.id);
  const versoes = car.cenarios.find((x) => x.papel === 'atual').regras.versoes.slice().sort((a, b) => (a.inicio_vigencia < b.inicio_vigencia ? -1 : 1));
  const v = versoes[versoes.length - 1];
  const varias = estudo.carreiras.length > 1;
  const modelo = {
    ...m,
    // Os slides de custo e impacto mostram uma carreira só: com várias no estudo, o título diz qual é e o rodapé diz que há outras,
    // para o valor não ser lido como o total (QA da v2.1.0, B1). Vazio com uma carreira.
    daCarreira: varias ? `${nomeCurto(car.nome, 24)}: ` : '',
    notaCarreira: varias
      ? `Só a carreira ${abreviar(car.nome, 45)}, uma das ${estudo.carreiras.length} do estudo; as outras estão no Excel. Base de ${estudo.estudo.mes_posicao}; valores nominais, em R$.` : null,
    notaFonte: `Fonte: ${abreviar(estudo.estudo.nome, 45)}, simulador de carreiras; base de ${estudo.estudo.mes_posicao}; tabela vigente em ${v.inicio_vigencia}; valores nominais, em R$.`,
  };
  modelo.notaCarreira ??= modelo.notaFonte;
  const c = new Construtor(PptxGenJS, modelo, logos);
  const ctx = { res, atual, propostas };
  capa(c);
  premissas(c);
  slideTabela(c, ctx);
  await slideCusto(c, ctx);
  await slideImpacto(c, ctx);
  slideInativosAParte(c, ctx);
  slideLrf(c, ctx);
  await slideSensibilidade(c);
  slidesPacotes(c);
  await slideComparacao(c, ctx);
  await slideEvolucao(c);
  fonteELimites(c);
  const blob = await c.pptx.write({ outputType: 'blob' });
  return { blob, avisos: c.avisos };
}
