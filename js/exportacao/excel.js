// Exportação para Excel (M4, CA-17): abas de resultados, evolução individual, comparação, premissas e avisos. Os números
// vêm do Resultado do motor e das agregações (motor/agregacoes.js), os mesmos da tela. Valores monetários saem como
// número (centavos / 100) com formato de 2 casas; todo texto sai como célula de texto, nunca como fórmula (MS-1).
import { agregado, custoPorServidorMes, janela12, porExercicio } from '../motor/agregacoes.js';
import { corEMarcaDoCenario } from './graficos.js';
import { carreirasAbaixoDeK, textoAvisoCarreira } from '../motor/protecao.js';
import { gerarXlsx } from '../externos/xlsx-escrita.js';
import { FRASE_AVISO, SEM_ATIVOS, premissaPtBr } from '../ui/formatar.js';
import { premissasCompletas } from './premissas-etapa6.js';
import { carreirasInativosPequenos, textoAvisoInativos } from './inativos-pequenos.js';
import { AVISO_A_PARTE_APOSENTADORIA, blocoAParte, decomposicao, rotuloInativos, temAposentadoriaPorRegra, temBlocoAParte, temInativosNoTotal as temInativos } from '../ui/inativos.js';
import { avisoAConferir, cenariosDe, evolucaoPorAno, indiceVigencia, tabelaImpacto } from './dados.js';
import { montarDoId, montarSelecao, pacotesDoEstudo } from '../ui/pacotes-estado.js';
import { FRASE_PACOTES, NOTA_PROTECAO, achatar, exercicioTexto, avisoDoNo, nomeDoNo, pct as pctPac, tipoDoNo } from '../ui/pacotes-formato.js';
import { FRASE_SENSIBILIDADE, MEDIDAS, textoBaseComparacao, NOTA_EXITO, anosTexto, variacaoTexto } from '../ui/sensibilidade-formato.js';
import { NOME_ALERTA, dataBr, seloHipotese, textoBaseLegal, TEXTO_ND, rotuloOrigemRcl, textoCompletadoPelaBase, FRASE_LRF, avisosLrf, mesCurto, nomeCenarioLrf, nomeFaixa, nomeGravidade, rotuloQuadrimestre, temCalendario, temLrf, todosAlertas } from '../ui/lrf-formato.js';

export const FUNDO_CAB = '#f0e9f0'; // accent-soft
const FUNDO_FIC = '#f8ecd6'; // warn-soft
const COR_FIC = '#7a4b0a'; // warn-dark

export const R = (centavos) => ({ numero: centavos / 100, formato: 'dinheiro' });
export const RN = (centavos, negrito = false) => ({ numero: centavos / 100, formato: 'dinheiro', negrito });
export const INT = (n) => ({ numero: n, formato: 'inteiro' });
const PCT = (texto) => (texto === 'n/d' ? 'n/d' : { numero: Number(texto), formato: 'num2' });
const N2 = (texto) => ({ numero: Number(texto), formato: 'num2' });
export const B = (texto) => ({ texto, negrito: true });
export const cab = (...colunas) => colunas.map((t) => ({ texto: t, negrito: true, fundo: FUNDO_CAB, quebra: true }));
/**
 * Nome de cenário com a cor fixa dele (CA-9). `indice`: posição na carreira (0 = atual). Só a cor muda: o texto da célula é o
 * mesmo. A marca (quadrado, círculo) não entra no Excel, porque a biblioteca só a poria dentro do texto.
 */
const doCenario = (indice, texto, negrito = false) => ({ texto, cor: corEMarcaDoCenario(indice).cor, ...(negrito ? { negrito: true } : {}) });
/** Cabeçalhos com a cor nas colunas de um cenário: `marcadas` = { posição: índice do cenário }. */
const cabCen = (marcadas, ...colunas) => cab(...colunas).map((c, i) => (i in marcadas ? { ...c, cor: corEMarcaDoCenario(marcadas[i]).cor } : c));

const pad = (n) => String(n).padStart(2, '0');
export const dataHora = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;

/** Linhas do topo de toda aba: aviso "Dados fictícios" (se for o caso) e título. Devolve a lista de linhas. */
export function topo(m, titulo) {
  const linhas = [];
  if (m.ficticio) linhas.push([{ texto: 'Dados fictícios. Todos os dados deste estudo são inventados.', negrito: true, fundo: FUNDO_FIC, cor: COR_FIC }]);
  linhas.push([B(titulo)]);
  return linhas;
}

/** Linhas de aviso (uma por carreira com menos de `k` pessoas), para o topo das abas que mostram o total da carreira. */
export function avisosCarreiraPequena(m) {
  const faixa = (t) => [{ texto: `Atenção, ${t}.`, negrito: true, fundo: FUNDO_FIC, cor: COR_FIC }];
  return [...carreirasAbaixoDeK(m.estudo).map((c) => faixa(textoAvisoCarreira(m.estudo, c))), ...carreirasInativosPequenos(m.res, m.estudo).map((c) => faixa(textoAvisoInativos(m.estudo, c)))];
}

/** Aba com topo, cabeçalho e linhas. Congela as linhas até o cabeçalho. */
export function aba(m, nome, titulo, cabecalho, linhas, larguras, extraTopo = []) {
  const t = topo(m, titulo);
  const todas = [...t, ...extraTopo, [], cabecalho, ...linhas];
  return { nome, larguras, linhas: todas, congelarLinhas: t.length + extraTopo.length + 2 };
}

function abaResumo(m) {
  const { estudo, res } = m;
  const e = estudo.estudo;
  const linhas = [
    ...topo(m, 'Simulador de carreiras: resultados do estudo'),
    ['Estudo', e.nome],
    ['Tipo de dados', m.ficticio ? 'Dados fictícios' : 'Real anonimizado'],
    ['Impressão digital do estudo', m.impressao ?? '-'],
    ['Gerado em', dataHora(m.geradoEm)],
    ['Posição da base', e.mes_posicao],
    ['Horizonte', `${e.exercicios} exercícios (${res.meses[0]} a ${res.meses[res.meses.length - 1]})`],
    [FRASE_AVISO],
    ...avisosCarreiraPequena(m),
    ['Premissas e memória de cálculo (LRF, art. 16, § 2º): aba Premissas. Valores nominais, em R$.'],
    [],
    [B('Impacto das propostas sobre o cenário atual (R$)')],
    cab('Carreira', 'Proposta', 'Início da vigência', 'Impacto no exercício da vigência', 'Impacto nos 3 primeiros exercícios da vigência', 'Acumulado no horizonte'),
  ];
  const vig = indiceVigencia(res);
  let achou = false;
  for (const car of estudo.carreiras) {
    const { atual, propostas } = cenariosDe(res, car.id);
    for (const p of propostas) {
      achou = true;
      const t = tabelaImpacto(res, atual, p);
      const tres = t.linhas.slice(vig, vig + 3).reduce((s, x) => s + x.dif, 0);
      linhas.push([car.nome, doCenario(p.estilo, p.nome), p.inicioVigencia, R(t.linhas[vig].dif), R(tres), R(t.total.dif)]);
    }
  }
  if (!achou) linhas.push(['Nenhuma carreira do estudo tem proposta: não há impacto a comparar.']);
  if (temInativos(res)) {
    linhas.push([], [B(`Decomposição do custo no horizonte: ativos e ${rotuloInativos(res)} (R$)`)], ...notaInativos(m),
      cab('Carreira', 'Cenário', 'Ativos', colInativos(res), 'Total'));
    for (const car of estudo.carreiras) {
      for (const c of cenariosDe(res, car.id).todos) {
        const d = decomposicao(c);
        if (d) linhas.push([car.nome, doCenario(c.estilo, c.nome), R(d.ativos), R(d.inativos), R(d.ativos + d.inativos)]);
      }
    }
  }
  if (temBlocoAParte(res)) {
    linhas.push([], [B('Inativos e pensionistas (conta à parte, R$)')], ['Os totais e impactos acima são só dos ativos. Os inativos e pensionistas ficam na aba "Inativos à parte", com custo e impacto próprios, sem soma com os ativos.'],
      cab('Carreira', 'Cenário', 'Inativos e pensionistas no horizonte (bloco à parte)'));
    for (const car of estudo.carreiras) {
      for (const c of cenariosDe(res, car.id).todos) {
        const b = blocoAParte(c);
        if (b) linhas.push([car.nome, doCenario(c.estilo, c.nome), R(b.total.reduce((x, y) => x + y, 0))]);
      }
    }
  }
  return { nome: 'Resumo', larguras: [34, 30, 20, 26, 30, 24], linhas, congelarLinhas: 0 };
}

const colInativos = (res) => (rotuloInativos(res) === 'inativos e pensionistas' ? 'Inativos e pensionistas' : 'Inativos gerados (aposentadorias)');
/** Nota das abas de custo quando há aposentadoria por regra: o total soma ativos e inativos gerados (modo "somar"). */
const notaInativos = (m) => (temInativos(m.res) ? [[`O total soma os ativos e os ${rotuloInativos(m.res)} (coluna "${colInativos(m.res)}"): a queda dos ativos não é economia, porque o provento dos aposentados continua na conta.`]] : []);

function abaPorExercicio(m) {
  const { estudo, res } = m;
  const temIn = temInativos(res);
  const linhas = [];
  for (const car of estudo.carreiras) {
    for (const c of cenariosDe(res, car.id).todos) {
      const venc = porExercicio(c.mensal.vencimento, res);
      const par = porExercicio(c.mensal.parcelas, res);
      const d13 = porExercicio(c.mensal.decimo_terceiro, res);
      const fer = porExercicio(c.mensal.terco_ferias, res);
      const enc = porExercicio(c.mensal.encargos, res);
      const tot = porExercicio(c.mensal.total, res);
      const ina = temIn && c.mensal.inativos ? porExercicio(c.mensal.inativos, res) : null; // inativos gerados pela aposentadoria por regra (ui/inativos.js)
      const tt = { meses: 0, vv: 0, d13: 0, fer: 0, enc: 0, ina: 0, tot: 0 };
      res.exercicios.forEach((ex, i) => {
        const vv = venc[i].valor + par[i].valor;
        linhas.push([car.nome, doCenario(c.estilo, c.nome), c.papel, INT(ex.ano), INT(ex.meses), R(vv), R(d13[i].valor), R(fer[i].valor), R(enc[i].valor), ...(temIn ? [R(ina ? ina[i].valor : 0)] : []), R(tot[i].valor)]);
        tt.meses += ex.meses; tt.vv += vv; tt.d13 += d13[i].valor; tt.fer += fer[i].valor; tt.enc += enc[i].valor; tt.ina += ina ? ina[i].valor : 0; tt.tot += tot[i].valor;
      });
      linhas.push([B(car.nome), doCenario(c.estilo, c.nome, true), B(c.papel), B('Total'), { numero: tt.meses, formato: 'inteiro', negrito: true }, RN(tt.vv, true), RN(tt.d13, true), RN(tt.fer, true), RN(tt.enc, true), ...(temIn ? [RN(tt.ina, true)] : []), RN(tt.tot, true)]);
    }
  }
  return aba(m, 'Por exercício', 'Custo por exercício e por componente (R$)',
    cab('Carreira', 'Cenário', 'Papel', 'Exercício', 'Meses calculados', 'Vencimentos e vantagens', '13º salário', '1/3 de férias', 'Encargos patronais', ...(temIn ? [colInativos(res)] : []), 'Total'),
    linhas, [26, 26, 10, 11, 12, 22, 16, 16, 18, ...(temIn ? [22] : []), 18],
    [...avisosCarreiraPequena(m), ['"Meses calculados" mostra os meses do exercício que entram no cálculo; nada é anualizado em silêncio.'], ...notaInativos(m)]);
}

/**
 * Aba "Inativos à parte" (conta à parte, regras de população 6.8): bloco `inativos` com componentes e total próprios por exercício e o
 * impacto próprio. Não existe linha de total geral: o bloco nunca soma com os ativos.
 */
function abaInativosAParte(m) {
  const { estudo, res } = m;
  const linhas = [];
  const impacto = [];
  for (const car of estudo.carreiras) {
    const { atual, propostas, todos } = cenariosDe(res, car.id);
    for (const c of todos) {
      const b = blocoAParte(c);
      if (!b) continue;
      const comp = (k) => (b[k] ? porExercicio(b[k], res) : null);
      const pv = comp('proventos');
      const d13 = comp('decimo_terceiro');
      const enc = comp('encargos');
      const tot = porExercicio(b.total, res);
      const tt = { meses: 0, pv: 0, d13: 0, enc: 0, tot: 0 };
      res.exercicios.forEach((ex, i) => {
        linhas.push(['inativos', car.nome, doCenario(c.estilo, c.nome), c.papel, INT(ex.ano), INT(ex.meses), R(pv ? pv[i].valor : 0), R(d13 ? d13[i].valor : 0), R(enc ? enc[i].valor : 0), R(tot[i].valor)]);
        tt.meses += ex.meses; tt.pv += pv ? pv[i].valor : 0; tt.d13 += d13 ? d13[i].valor : 0; tt.enc += enc ? enc[i].valor : 0; tt.tot += tot[i].valor;
      });
      linhas.push([B('inativos'), B(car.nome), doCenario(c.estilo, c.nome, true), B(c.papel), B('Total do bloco'), { numero: tt.meses, formato: 'inteiro', negrito: true }, RN(tt.pv, true), RN(tt.d13, true), RN(tt.enc, true), RN(tt.tot, true)]);
    }
    if (!blocoAParte(atual)) continue;
    for (const p of propostas) {
      const t = tabelaImpacto(res, { ...atual, mensal: { ...atual.mensal, total: atual.mensal.inativos } }, { ...p, mensal: { ...p.mensal, total: p.mensal.inativos } });
      for (const l of t.linhas) impacto.push(['inativos', car.nome, doCenario(p.estilo, p.nome), INT(l.ano), R(l.atual), R(l.proposta), R(l.dif), R(l.acum), PCT(l.pct)]);
      impacto.push([B('inativos'), B(car.nome), doCenario(p.estilo, p.nome, true), B('Total'), RN(t.total.atual, true), RN(t.total.proposta, true), RN(t.total.dif, true), RN(t.total.acum, true), t.total.pct === 'n/d' ? 'n/d' : { numero: Number(t.total.pct), formato: 'num2', negrito: true }]);
    }
  }
  const extra = [...avisosCarreiraPequena(m),
    ['Inativos e pensionistas (conta à parte): custo e impacto próprios. Este bloco não soma com os ativos: não há total geral entre os dois.'],
    ...(temAposentadoriaPorRegra(estudo) ? [[AVISO_A_PARTE_APOSENTADORIA]] : [])];
  const a = aba(m, 'Inativos à parte', 'Inativos e pensionistas (conta à parte), em R$', cab('Bloco', 'Carreira', 'Cenário', 'Papel', 'Exercício', 'Meses calculados', 'Proventos', '13º salário', 'Encargos sobre proventos', 'Total do bloco'),
    linhas, [10, 26, 26, 10, 16, 12, 18, 16, 20, 18], extra);
  if (impacto.length) {
    a.linhas.push([], [B('Impacto próprio dos inativos e pensionistas: proposta menos cenário atual (R$)')],
      cabCen({ 4: 0, 5: 1 }, 'Bloco', 'Carreira', 'Proposta', 'Exercício', 'Cenário atual', 'Proposta', 'Diferença', 'Diferença acumulada', 'Diferença (%)'), ...impacto);
  }
  return a;
}

/**
 * Aba "LRF e alertas" (etapa 7, #17): despesa total com pessoal por quadrimestre e cenário, faixa e margens, linha de base, alertas
 * (LRF e calendário, com base legal "a conferir") e a situação das datas do calendário. Os números são os do motor (`resultado.lrf`).
 */
function abaLrf(m) {
  const { res } = m;
  const l = res.lrf && !res.lrf.naoCalculada ? res.lrf : null;
  const cal = res.calendario;
  const centavos = (c) => (c === null || c === undefined ? 'n/d' : R(c));
  const extra = [[FRASE_LRF]];
  for (const a of [...(res.lrf?.naoCalculada ? res.lrf.avisos : []), ...(cal?.naoCalculado ? cal.avisos : [])]) extra.push([a.mensagem]);
  if (l) {
    extra.push([`Limite do Poder: ${PCT_TXT(l.limite.pct)} da RCL (${l.limite.origem === 'padrao' ? 'padrão da LRF' : 'informado'}; ${l.limite.baseLegal}; texto da lei a conferir).`],
      ['Despesa total com pessoal = ativos + inativos (sempre) + ajuste de competência − proventos não computados − deduções + outras despesas do Poder. Apuração nos quadrimestres de abril, agosto e dezembro, com os 12 meses anteriores.'],
      [`RCL: ${l.rotuloRcl}. Em abril e agosto a RCL é ponderada pelos meses de cada exercício (premissa do simulador).`]);
    if (l.somenteEstudo) extra.push(['Só o estudo: sem as outras despesas com pessoal do Poder, o total só tem as carreiras do estudo e tende a ficar abaixo do real.']);
    if (l.base) extra.push([`Linha de base em ${l.base.mes}: despesa ${l.base.dtp === null ? 'n/d' : `${PCT_TXT(l.base.pctRcl)} da RCL e ${PCT_TXT(l.base.pctLimite)} do limite (faixa ${nomeFaixa(l.base.faixa)})`}.`]);
  }
  if (cal && !cal.naoCalculado) extra.push([cal.situacao === 'confirmado' ? `Datas do calendário confirmadas pelo usuário em ${dataBr(cal.confirmadoEm)}.` : 'Datas do calendário SUGERIDAS e NÃO confirmadas: os alertas de calendário não valem até a confirmação do usuário.']);
  const linhas = [];
  for (const q of l?.quadrimestres ?? []) {
    if (q.nd) { linhas.push([rotuloQuadrimestre(q), TEXTO_ND]); continue; }
    for (const c of ['atual', 'proposta']) {
      const x = q.cenarios[c];
      linhas.push([`${rotuloQuadrimestre(q)}${textoCompletadoPelaBase(q) ? `; ${textoCompletadoPelaBase(q)}` : ''}`, doCenario(c === 'atual' ? 0 : 1, nomeCenarioLrf(c)), R(q.rcl.centavos), rotuloOrigemRcl(q.rcl.origem), R(q.limite), R(x.ativos + x.ajusteAtivos), R(x.inativos + x.ajusteInativos), R(x.naoComputados), R(x.deducoes), R(x.outras), R(x.daBase ?? 0),
        RN(x.dtp, true), PCT(x.pctRcl), PCT(x.pctLimite), nomeFaixa(x.faixa), R(x.margemAlerta), R(x.margemPrudencial), R(x.margemMaxima), R(x.excesso), R(x.minimoPrimeiroQuadrimestre)]);
    }
  }
  const a = aba(m, 'LRF e alertas', 'Limites da LRF e alertas de calendário', cab('Quadrimestre', 'Cenário', 'RCL', 'Origem da RCL', 'Limite', 'Ativos', 'Inativos', 'Proventos não computados', 'Deduções', 'Outras despesas do Poder', 'Completado pela linha de base',
    'Despesa total com pessoal', '% da RCL', '% do limite', 'Faixa', 'Margem até o alerta (90%)', 'Margem até o prudencial (95%)', 'Margem até o limite', 'Excesso', 'Mínimo no 1º quadrimestre (1/3)'),
  linhas.length ? linhas : [['A LRF não está ligada neste estudo.']], [30, 20, 18, 16, 18, 18, 18, 20, 16, 22, 22, 22, 11, 12, 12, 22, 24, 20, 16, 22], extra);
  a.linhas.push([], [B('Avisos da LRF e do calendário')], cab('Código', 'Aviso', 'Cenário', 'Mês', 'Gravidade', 'Texto', 'Base legal', 'Situação do texto da lei'));
  const alertas = todosAlertas(res);
  if (!alertas.length) a.linhas.push(['Nenhum aviso.']);
  for (const x of alertas) a.linhas.push([x.codigo, NOME_ALERTA[x.codigo] ?? x.codigo, nomeCenarioLrf(x.cenario), x.mes ? mesCurto(x.mes) : String(x.exercicio ?? '-'), nomeGravidade(x.gravidade), x.texto, textoBaseLegal(x), seloHipotese(x) ? `a conferir; ${seloHipotese(x)}` : /^derivado/i.test(String(x.baseLegal)) ? 'cálculo do app' : 'a conferir']);
  if (cal?.janelas?.length && !cal.naoCalculado) {
    a.linhas.push([], [B('Janelas do calendário')], cab('Tipo', 'De', 'Até', 'Referência'));
    const nome = { mandato_180: '180 dias antes do fim do mandato', revisao_geral: 'Revisão geral (prazo da Lei 9.504, art. 73, VIII)', nomeacoes: 'Nomeações e admissões (Lei 9.504, art. 73, V)' };
    for (const j of cal.janelas) a.linhas.push([nome[j.tipo] ?? j.tipo, dataBr(j.de), dataBr(j.ate), dataBr(j.fim ?? j.eleicao ?? '-')]);
  }
  const avisos = avisosLrf(res).filter((x) => !/NAO_CALCULAD/.test(x.codigo));
  if (avisos.length) a.linhas.push([], [B('Avisos do cálculo')], ...avisos.map((x) => [x.codigo, x.mensagem]));
  return a;
}
const PCT_TXT = (t) => (t === null || t === undefined ? 'n/d' : `${String(t).replace('.', ',')}%`);

/**
 * Aba "Sensibilidade" (etapa 7, #18): a configuração (parâmetros e faixas) e, se a análise foi rodada nesta edição do estudo, a tabela com
 * M1, M2 e M3 por parâmetro, os dois cenários-limite e os dados do gráfico tornado. Sem resultado, a aba só traz a configuração e diz
 * como rodar: a exportação não dispara cálculo longo por conta própria. Os números são os do motor (`m.sensibilidade`).
 */
export function abaSensibilidade(m) {
  const s = m.sensibilidade;
  const cfg = m.estudo.estudo?.sensibilidade?.parametros ?? [];
  const M1 = (v) => (v === null || v === undefined ? 'n/d' : R(v));
  const M3 = (t) => (t === null || t === undefined ? 'n/d' : PCT(String(t)));
  const extra = [[FRASE_SENSIBILIDADE], [NOTA_EXITO]];
  if (!s) {
    extra.push(['Sem resultado: a análise não foi rodada nesta versão do estudo. Rode a sensibilidade na tela Análises, aba Sensibilidade, e exporte de novo para incluir a tabela.']);
    const linhas = cfg.map((p) => [`${p.id}${p.alvo?.carreira ? ` (${p.alvo.carreira}${p.alvo.trilha ? `, ${p.alvo.trilha}` : ''})` : ''}`, variacaoTexto(p.minimo), variacaoTexto(p.maximo)]);
    return aba(m, 'Sensibilidade', 'Análise de sensibilidade: configuração', cab('Parâmetro', 'Variação mínima', 'Variação máxima'), linhas.length ? linhas : [['Nenhum parâmetro configurado.']], [48, 18, 18], extra);
  }
  extra.push([`Impacto (M1 e M2) ${textoBaseComparacao(s.comparacao)}.`]);
  for (const a of s.avisos ?? []) extra.push([a.mensagem]);
  extra.push([`${MEDIDAS.m1}: soma, mês a mês, da proposta menos o cenário atual (primeira proposta de cada carreira). ${MEDIDAS.m2} (${anosTexto(s.base.m2Exercicios)}). ${MEDIDAS.m3}${s.temLrf ? '' : ' (n/d: a LRF não está ligada)'}.`]);
  const linhas = [['Base (nenhum parâmetro variado)', '', '', '', '', '', '', '', '', M1(s.base.m1), '', '', M1(s.base.m2), '', '', M3(s.base.m3), '']];
  for (const t of s.tornado) {
    const p = s.parametros.find((x) => x.indice === t.indice);
    if (!p) continue;
    linhas.push([`${p.rotulo}${p.semEfeito ? ' (sem efeito)' : ''}`, p.unidade, variacaoTexto(p.variacao.minimo), variacaoTexto(p.variacao.maximo), p.valores.minimo, p.valores.base, p.valores.maximo, '',
      M1(p.minimo.m1), M1(p.baseMedidas.m1), M1(p.maximo.m1), M1(p.minimo.m2), M1(p.baseMedidas.m2), M1(p.maximo.m2), M3(p.minimo.m3), M3(p.baseMedidas.m3), M3(p.maximo.m3)]);
  }
  const a = aba(m, 'Sensibilidade', 'Análise de sensibilidade: faixas e impacto por parâmetro',
    cab('Parâmetro', 'Unidade da variação', 'Variação mínima', 'Variação máxima', 'Valor mínimo', 'Valor base', 'Valor máximo', '', 'M1 mínimo (R$)', 'M1 base (R$)', 'M1 máximo (R$)', 'M2 mínimo (R$)', 'M2 base (R$)', 'M2 máximo (R$)', 'M3 mínimo (% do limite)', 'M3 base (% do limite)', 'M3 máximo (% do limite)'),
    linhas, [52, 22, 14, 14, 16, 16, 16, 2, 18, 18, 18, 18, 18, 18, 16, 16, 16], extra);
  a.linhas.push([], [B('Cenários-limite (todos os parâmetros juntos)')], cab('Cenário', 'M1 (R$)', 'M2 (R$)', 'M3 (% do limite)', 'Lados escolhidos'));
  for (const [chave, nome] of [['baixo', 'Limite baixo (reduz o impacto)'], ['alto', 'Limite alto (aumenta o impacto)']]) {
    const x = s.extremos[chave];
    a.linhas.push([nome, M1(x.m1), M1(x.m2), M3(x.m3), x.ajustes.map((j) => `${s.parametros.find((p) => p.indice === j.parametroIndice)?.rotulo ?? j.parametroIndice}: ${j.lado === 'minimo' ? 'mínimo' : 'máximo'}`).join('; ')]);
  }
  a.linhas.push([], [B('Dados do gráfico tornado (M1, do maior para o menor efeito)')], cab('Parâmetro', 'M1 mínimo (R$)', 'M1 base (R$)', 'M1 máximo (R$)', 'Amplitude (R$)'));
  for (const t of s.tornado) a.linhas.push([t.rotulo, M1(t.minimo), M1(t.base), M1(t.maximo), M1(t.amplitude)]);
  if (s.extremos.faixaM1) a.linhas.push(['Faixa combinada (limites baixo e alto)', M1(s.extremos.faixaM1.minimo), M1(s.base.m1), M1(s.extremos.faixaM1.maximo), M1(s.extremos.faixaM1.maximo - s.extremos.faixaM1.minimo)]);
  if (s.premissas?.length) {
    a.linhas.push([], [B('Premissas da sensibilidade')], cab('Item', 'Valor', 'Origem'));
    for (const p of s.premissas) a.linhas.push([p.item, p.valor, p.rotulo === 'hipotese' ? 'hipótese' : p.origem === 'usuario' ? 'definido pelo usuário' : String(p.origem ?? '')]);
  }
  return a;
}

/**
 * Aba "Pacotes" (etapa 7, #34): cada pacote guardado (e o mostrado na tela, se for um dos prontos) como árvore de grupos com subtotais,
 * participação, contribuição ao impacto e custo médio ponderado; por exercício; e, se a tela comparava dois pacotes, a comparação.
 * Tudo vem do motor; nó com poucas pessoas (ou poucos inativos) mostra o valor com o aviso do motor (23.4), na coluna "Aviso".
 */
export function abaPacotes(m) {
  // o pacote mostrado na tela (A) vem primeiro, e a aba diz qual é; depois o B da comparação e os demais pacotes guardados (QA D1)
  const sel = m.pacotesSelecao ?? null;
  const ids = [];
  for (const id of [sel?.a, sel?.b, ...pacotesDoEstudo(m.estudo).map((p) => p.id)]) if (id && !ids.includes(id)) ids.push(id);
  const montados = ids.map((id) => montarDoId(m.res, m.estudo, id)).filter((x) => x.montado).map((x) => x.montado);
  const cabHor = cab('Nó', 'Tipo', 'Cenário', 'Pessoas na base', 'Total no pacote (R$)', 'Total no cenário atual (R$)', 'Impacto acumulado (R$)', 'Impacto relativo', 'Participação', 'Contribuição ao impacto', 'Custo médio por servidor-mês, pacote (R$)', 'Custo médio por servidor-mês, atual (R$)', 'Custo médio por beneficiário-mês, pacote (R$)', 'Custo médio por beneficiário-mês, atual (R$)', 'Aviso');
  const M = (c) => (c === null || c === undefined ? 'n/d' : R(c));
  const med = (x, ch) => ({ p: M(x?.[ch]?.pacote.total), a: M(x?.[ch]?.atual.total) });
  const recuo = (no) => `${'    '.repeat(Math.max(0, no.nivel))}${nomeDoNo(no)}`;
  const cenarioDoNo = (no) => {
    if (!no.cenario) return '';
    const indice = m.estudo.carreiras.find((c) => c.id === no.carreiraId)?.cenarios.findIndex((c) => c.id === no.cenario.id) ?? -1;
    return indice < 0 ? no.cenario.nome : doCenario(indice, no.cenario.nome);
  };
  const extra = [[FRASE_PACOTES], [NOTA_PROTECAO]];
  const linhas = [];
  const nomeDe = (id) => montados.find((x) => x.pacote.id === id)?.pacote.nome;
  if (sel?.a && nomeDe(sel.a)) extra.push([B(`Pacote mostrado na tela: ${nomeDe(sel.a)}${sel.b && nomeDe(sel.b) ? `; comparado com: ${nomeDe(sel.b)}` : ''}. Os outros pacotes do estudo vêm depois.`)]);
  let k = 3;
  if (!montados.length) {
    extra.push(['Nenhum pacote guardado no estudo. Crie pacotes na tela Análises, aba Pacotes, e exporte de novo.']);
    return aba(m, 'Pacotes', 'Pacotes por grupo', cab('Pacote'), [['Nenhum pacote.']], [60], extra);
  }
  for (const pm of montados) {
    k = pm.k;
    linhas.push([], [B(`Pacote: ${pm.pacote.nome}`)], [`Cenário de cada carreira: ${pm.pacote.cenarios.map((c) => `${c.carreiraNome}: ${c.cenarioNome}`).join('; ')}`]);
    for (const vis of pm.visoes) {
      linhas.push([B(vis.rotulo)], cabHor);
      for (const { no } of achatar(vis.raiz)) {
        const s = med(no.custoMedio, 'servidor');
        const b = med(no.custoMedio, 'beneficiario');
        linhas.push([recuo(no), tipoDoNo(no), cenarioDoNo(no), no.pessoas, M(no.pacote.total), M(no.atual.total), M(no.impacto.total), pctPac(no.impacto.relativo.total), pctPac(no.participacao.total), pctPac(no.contribuicao.total), s.p, s.a, b.p, b.a, avisoDoNo(no, pm.k, vis.bloco)]);
      }
      linhas.push([], [B(`Por exercício: ${vis.rotulo}`)], cab('Nó', 'Exercício', 'Total no pacote (R$)', 'Impacto no exercício (R$)', 'Participação', 'Contribuição ao impacto'));
      for (const { no } of achatar(vis.raiz)) {
        no.pacote.exercicios.forEach((ex, i) => linhas.push([recuo(no), exercicioTexto(ex), M(ex.valor), M(no.impacto.exercicios[i]?.valor), pctPac(no.participacao.exercicios[i]), pctPac(no.contribuicao.exercicios[i])]));
      }
    }
    for (const a of pm.avisos ?? []) linhas.push([a.mensagem]);
  }
  if (sel?.b) {
    const r = montarSelecao(m.res, m.estudo, sel);
    if (r.comparacao) {
      const c = r.comparacao;
      linhas.push([], [B(`Comparação: A = ${c.a.nome}; B = ${c.b.nome} (diferença = B menos A)`)]);
      for (const vis of c.visoes) {
        linhas.push([B(vis.rotulo)], cab('Nó', 'Tipo', 'Total A (R$)', 'Total B (R$)', 'Diferença (R$)', 'Diferença relativa', 'Impacto A (R$)', 'Impacto B (R$)', 'Custo médio por servidor-mês, A (R$)', 'Custo médio por servidor-mês, B (R$)', 'Custo médio por beneficiário-mês, A (R$)', 'Custo médio por beneficiário-mês, B (R$)', 'Aviso'));
        for (const { no } of achatar(vis.raiz)) {
          linhas.push([recuo(no), tipoDoNo(no), M(no.a.pacote.total), M(no.b.pacote.total), M(no.diferenca.total), pctPac(no.diferenca.relativo), M(no.a.impacto.total), M(no.b.impacto.total),
            M(no.a.custoMedio?.servidor), M(no.b.custoMedio?.servidor), M(no.a.custoMedio?.beneficiario), M(no.b.custoMedio?.beneficiario), avisoDoNo(no, c.k, vis.bloco)]);
        }
      }
    }
  }
  return aba(m, 'Pacotes', 'Pacotes por grupo: subtotais, participação, contribuição ao impacto e custo médio ponderado', cab('Resultado'), linhas, [58, 16, 24, 14, 20, 20, 20, 14, 14, 16, 22, 22, 22, 22, 70], extra);
}

function abaMensal(m) {
  const { estudo, res } = m;
  const temIn = temInativos(res);
  const linhas = [];
  for (const car of estudo.carreiras) {
    for (const c of cenariosDe(res, car.id).todos) {
      const jan = janela12(c.mensal.total);
      res.meses.forEach((mes, i) => {
        linhas.push([car.nome, doCenario(c.estilo, c.nome), mes, R(c.mensal.vencimento[i] + c.mensal.parcelas[i]), R(c.mensal.decimo_terceiro[i]), R(c.mensal.terco_ferias[i]),
          R(c.mensal.encargos[i]), ...(temIn ? [R(temIn && c.mensal.inativos ? c.mensal.inativos[i] : 0)] : []), R(c.mensal.total[i]), jan[i] === null ? '-' : R(jan[i]), N2(c.servidoresEsperados[i])]);
      });
    }
  }
  return aba(m, 'Mensal', 'Custo mensal por componente e janela móvel de 12 meses (R$)',
    cab('Carreira', 'Cenário', 'Mês', 'Vencimentos e vantagens', '13º salário', '1/3 de férias', 'Encargos patronais', ...(temIn ? [colInativos(res)] : []), 'Total do mês', 'Janela de 12 meses', 'Servidores esperados'),
    linhas, [26, 26, 10, 22, 16, 16, 18, ...(temIn ? [22] : []), 18, 20, 18],
    [...avisosCarreiraPequena(m), ...notaInativos(m), ['A janela de 12 meses fica disponível a partir do 12º mês projetado; antes disso mostra "-", nunca zero.']]);
}

function abaImpacto(m) {
  const { estudo, res } = m;
  const linhas = [];
  for (const car of estudo.carreiras) {
    const { atual, propostas } = cenariosDe(res, car.id);
    for (const p of propostas) {
      const t = tabelaImpacto(res, atual, p);
      for (const l of t.linhas) {
        linhas.push([car.nome, doCenario(p.estilo, p.nome), INT(l.ano), INT(l.meses), INT(l.mesesImpacto), R(l.atual), R(l.proposta), R(l.dif), R(l.acum), PCT(l.pct)]);
      }
      linhas.push([B(car.nome), doCenario(p.estilo, p.nome, true), B('Total'), { numero: t.total.meses, formato: 'inteiro', negrito: true }, '', RN(t.total.atual, true), RN(t.total.proposta, true),
        RN(t.total.dif, true), RN(t.total.acum, true), t.total.pct === 'n/d' ? 'n/d' : { numero: Number(t.total.pct), formato: 'num2', negrito: true }]);
    }
  }
  if (!linhas.length) linhas.push(['Nenhuma carreira do estudo tem proposta.']);
  return aba(m, 'Impacto', 'Impacto incremental: proposta menos cenário atual, mesma revisão geral nos dois (R$)',
    cabCen({ 5: 0, 6: 1 }, 'Carreira', 'Proposta', 'Exercício', 'Meses calculados', 'Meses com impacto', 'Cenário atual', 'Proposta', 'Diferença', 'Diferença acumulada', 'Diferença (%)'),
    linhas, [26, 26, 11, 12, 12, 18, 18, 18, 20, 14],
    [...avisosCarreiraPequena(m), ['Impacto = proposta menos atual. "n/d" quando o custo atual é zero.']]);
}

function abaCompararCarreiras(m) {
  const { estudo, res } = m;
  const extra = [...avisosCarreiraPequena(m)];
  const linhas = [];
  let cabecalho;
  let larguras;
  if (estudo.carreiras.length < 2) {
    extra.push(['A comparação entre carreiras exige duas ou mais carreiras no estudo.']);
    cabecalho = cab('Informação');
    larguras = [60];
  } else {
    const ids = estudo.carreiras.map((c) => c.id);
    const agg = agregado(res, ids, 'atual');
    const aggAnual = porExercicio(agg.mensal.total, res).map((x) => x.valor);
    const porCar = estudo.carreiras.map((c) => {
      const cen = res.carreiras.find((x) => x.id === c.id).cenarios.find((x) => x.papel === 'atual');
      return porExercicio(cen.mensal.total, res).map((x) => x.valor);
    });
    const medios = estudo.carreiras.map((c) => {
      const { atual, propostas } = cenariosDe(res, c.id);
      return { nome: c.nome, a: custoPorServidorMes(res, c.id, atual.id), p: propostas[0] ? custoPorServidorMes(res, c.id, propostas[0].id) : null };
    });
    res.exercicios.forEach((ex, i) => {
      linhas.push([INT(ex.ano), ...porCar.map((s) => R(s[i])), R(aggAnual[i])]);
    });
    linhas.push([]);
    linhas.push([B('Custo médio por servidor-mês (R$): total do exercício com 13º, 1/3 de férias e encargos, dividido pelos servidores-mês esperados')]);
    linhas.push(cabCen({ 2: 0, 3: 1 }, 'Exercício', 'Carreira', 'Cenário atual', 'Primeira proposta'));
    for (const md of medios) {
      md.a.forEach((x, i) => linhas.push([INT(x.ano), md.nome, x.valor === null ? SEM_ATIVOS : R(x.valor), md.p ? (md.p[i].valor === null ? SEM_ATIVOS : R(md.p[i].valor)) : '-']));
    }
    cabecalho = cabCen(Object.fromEntries([...estudo.carreiras, null].map((_, i) => [i + 1, 0])), 'Exercício', ...estudo.carreiras.map((c) => `${c.nome} (atual)`), 'Agregado (soma das carreiras, atual)');
    larguras = [11, ...estudo.carreiras.map(() => 24), 30];
    extra.push(['Composição do custo anual por carreira no cenário atual (R$) e agregado; abaixo, o custo médio por servidor-mês.']);
  }
  return aba(m, 'Comparar carreiras', 'Comparação entre carreiras (R$)', cabecalho, linhas, larguras, extra);
}

function abaEvolucao(m) {
  const ev = m.evolucao;
  if (!ev) {
    return aba(m, 'Evolução individual', 'Evolução individual de um servidor', cab('Informação'),
      [['Não foi possível calcular a evolução individual deste estudo. Use a tela Evolução individual.']], [80]);
  }
  const r = ev.resultado;
  const rotValor = ev.certo ? 'Vencimento da tabela' : 'Valor esperado do vencimento da tabela';
  const rotPos = ev.certo ? 'Posição' : 'Posição mais provável';
  const extra = [
    [ev.padrao ? 'Simulação padrão: ingresso na primeira posição de cada eixo, no cenário atual (nenhuma simulação feita na tela evolução individual desde a última alteração do estudo).' : 'Simulação feita na tela Evolução individual.'],
    ['Carreira', ev.carreiraNome],
    ['Cenário simulado', doCenario(ev.cenarioIndice ?? 0, ev.cenarioNome)],
    ['Posição inicial', `${ev.posicao.eixo1}-${ev.posicao.eixo2}`],
    ['Meses já cumpridos no interstício (eixo 1; eixo 2)', `${ev.mesesCumpridos.eixo1}; ${ev.mesesCumpridos.eixo2}`],
    ['Horizonte', `${ev.anos} ano(s)`],
    ['Premissas usadas', ev.premissas],
    ['Vencimento da tabela da posição, sem parcelas, 13º, 1/3 de férias nem encargos.'],
    [],
    [B('Por exercício')],
    cab('Exercício', 'Meses', `${rotPos} ao fim`, `${rotValor} ao fim (R$)`, 'Soma no exercício (R$)'),
    ...evolucaoPorAno(r).map((x) => [x.ano, INT(x.meses), x.posicaoFim, R(x.valorFim), R(x.soma)]),
    [],
    [B('Mudanças de posição')],
    cab('Mês', 'Trilha', 'De', 'Para', 'Efeito'),
    ...(r.eventos.length
      ? r.eventos.map((e) => [e.mes, e.trilha, `${e.de.eixo1}-${e.de.eixo2}`, `${e.para.eixo1}-${e.para.eixo2}`, { aplicada: 'Mudou de posição', descartada: 'Não ocorreu (descartada)', topo: 'Já estava no topo: sem efeito' }[e.efeito] ?? e.efeito])
      : [['Nenhuma trilha venceu dentro do horizonte.']]),
    [],
    [B('Mês a mês')],
  ];
  const linhas = r.meses.map((mes, i) => [mes, `${r.posicaoProvavel[i].eixo1}-${r.posicaoProvavel[i].eixo2}`, R(r.valorEsperado[i])]);
  return aba(m, 'Evolução individual', 'Evolução individual de um servidor', cab('Mês', rotPos, `${rotValor} (R$)`), linhas, [30, 30, 28, 28, 26], extra);
}

function abaPremissas(m) {
  const memoria = premissasCompletas(m.estudo, m.res);
  const selo = avisoAConferir(m.estudo);
  const extra = [
    ...(selo ? [[selo]] : []),
    ['Impressão digital do estudo', m.impressao ?? '-'],
    ['Código de 12 caracteres do conteúdo do estudo (SHA-256). Se não bater com o do último JSON guardado, o estudo foi alterado.'],
    [FRASE_AVISO],
    ['Memória de cálculo e premissas, conforme a LRF, art. 16, § 2º.'],
  ];
  const linhas = memoria.map((x) => [x.grupo, x.item, premissaPtBr(x.valor), ({ hipotese: 'hipótese', sugerido: 'sugerido', projetado: 'projetado' })[x.rotulo] ?? (x.origem === 'padrao' ? 'padrão' : 'definido')]);
  return aba(m, 'Premissas', 'Premissas e memória de cálculo', cab('Grupo', 'Item', 'Valor', 'Origem'), linhas, [40, 36, 80, 12], extra);
}

function abaAvisos(m) {
  const { estudo, res } = m;
  const nome = (carId, cenId) => {
    const car = estudo.carreiras.find((c) => c.id === carId);
    const cen = car?.cenarios.find((c) => c.id === cenId);
    return [car?.nome ?? '-', cen ? doCenario(car.cenarios.indexOf(cen), cen.nome) : '-'];
  };
  const linhas = res.avisos.length
    ? res.avisos.map((a) => [a.mes ?? '-', ...nome(a.carreiraId, a.cenarioId), a.codigo ?? '-', a.mensagem])
    : [['Nenhum aviso.']];
  return aba(m, 'Avisos', 'Avisos do cálculo', cab('Mês', 'Carreira', 'Cenário', 'Código', 'Mensagem'), linhas, [10, 26, 26, 28, 90]);
}

/** Abas do XLSX (listas de células do adaptador). `m`: { estudo, res, impressao, geradoEm, evolucao }. */
export function montarAbas(m) {
  const modelo = { ...m, ficticio: m.estudo.tipo_dados === 'ficticio' };
  return [
    abaResumo(modelo), abaPorExercicio(modelo), abaMensal(modelo), abaImpacto(modelo),
    ...(temBlocoAParte(m.res) ? [abaInativosAParte(modelo)] : []),
    ...(temLrf(m.res) || temCalendario(m.res) ? [abaLrf(modelo)] : []),
    ...(m.sensibilidade || m.estudo.estudo?.sensibilidade?.parametros?.length ? [abaSensibilidade(modelo)] : []),
    ...(pacotesDoEstudo(m.estudo).length || m.pacotesSelecao ? [abaPacotes(modelo)] : []),
    abaCompararCarreiras(modelo), abaEvolucao(modelo), abaPremissas(modelo), abaAvisos(modelo),
  ];
}

/** Gera o XLSX (Blob). */
export function gerarExcel(m, opcoes = {}) {
  return gerarXlsx(montarAbas(m), opcoes);
}
