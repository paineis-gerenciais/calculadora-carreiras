// Abas da Memória de Cálculo no Excel (M0 a M11; docs/dados/memoria-calculo.md, seção 8.2). Somam-se às abas atuais. Regras:
// nenhuma célula de fórmula (o adaptador `externos/xlsx-escrita.js` só cria texto e número); texto que começaria por "=", "+",
// "-", "@" ou tabulação leva um apóstrofo na frente (injeção de fórmula, parecer A7/M1A-2); "Dados fictícios" no topo de cada aba.
import { NOTA_SOMA_COM_OMITIDOS } from '../motor/protecao.js';
import { iniciaComoFormula } from '../motor/texto.js';
import { formatarFracao } from '../motor/numero.js';
import { COMPONENTES } from '../motor/constantes.js';
import { FRASE_AVISO } from '../ui/formatar.js';
import { INT, R, B, aba, cab, dataHora } from './excel.js';
import { NOME_MEMORIA, LIMITE_CONTAS_DOCUMENTO, nomeComp } from './memoria-dados.js';

const COMP = COMPONENTES.filter((c) => c !== 'total');
const NOMES_COMP5 = COMP.map(nomeComp);
const N6 = (n) => (n === null || n === undefined ? '' : { numero: n, formato: 'num6' });
const RR = (v) => (v === null || v === undefined ? '' : R(v));
const dif = (v) => (v === null || v === undefined ? '' : R(v));
/** Soma exata e δ (6 casas) de uma camada; célula vazia quando o resultado não tem δ. */
const EXATO = (ed) => (ed ? N6(ed.exato) : '');
const DELTA = (ed) => (ed ? N6(ed.delta) : '');
const CAB_DELTA = ['Soma exata (R$, 6 casas)', 'δ (R$, 6 casas)'];

/** Texto seguro para a planilha: prefixa apóstrofo se começar como fórmula. */
export function textoSeguro(t) {
  const s = String(t);
  return iniciaComoFormula(s) ? `'${s}` : s;
}

function neutralizar(abas) {
  const cel = (c) => {
    if (typeof c === 'string') return textoSeguro(c);
    if (c && typeof c === 'object' && typeof c.texto === 'string') return { ...c, texto: textoSeguro(c.texto) };
    return c;
  };
  return abas.map((a) => ({ ...a, linhas: a.linhas.map((l) => l.map(cel)) }));
}

function m0(m, r) {
  const lin = [
    ['O que é', `A ${NOME_MEMORIA} responde "como chegamos a este número?": parte de um valor do resultado e o desce, camada a camada, até a conta de um mês de uma linha da base.`],
    ['Camadas', '1 consolidado; 2 exercício; 3 componente; 4 carreira; 5 linha da base; 6 mês (a conta com fórmula e números).'],
    ['Regra de soma', 'Em qualquer camada, a soma das partes é igual ao valor da camada de cima (diferença de R$ 0,00). Nenhuma linha de "ajuste" faz a conta fechar.'],
    ['δ (diferença de arredondamento)', 'Em cada ponto de arredondamento a conta mostra o valor exato, o valor arredondado ao centavo e δ = arredondado menos exato. δ é informação, não parcela. Nas abas M1 a M5 as colunas "Soma exata" e "δ" trazem o mesmo de cada camada (do total, nas abas M2, M4 e M5); soma exata = valor arredondado − δ, e δ é aditivo: a soma do δ das partes é o δ do todo. Célula vazia = sem δ.'],
    ['Fórmulas', 'As fórmulas e as contas estão escritas em texto: nenhuma célula desta planilha é fórmula do Excel.'],
    ['Aviso de uso', FRASE_AVISO],
    ['Estudo', r.meta.nomeEstudo],
    ['Impressão digital do estudo', r.meta.impressao],
    ['Versão do app', r.meta.versaoApp],
    ['Versão da especificação', r.meta.versaoEspecificacao],
    ['Gerado em', dataHora(m.geradoEm)],
    ['Posição da base', r.meta.posicao],
    ['Horizonte', `${r.meta.horizonte} (${r.meta.meses} meses)`],
    ['Linhas marcadas pelo usuário', INT(r.meta.nMarcadas)],
    ['Linhas da amostra automática', INT(r.meta.nAmostra)],
    ['Grupos pequenos', `Linhas com menos de ${r.meta.k} pessoas não aparecem sozinhas: a aba M5 as junta numa linha "Grupos pequenos (n linhas, m pessoas)" com a soma, e o valor é omitido ("grupo pequeno: valor omitido", com o motivo) se a soma ainda tiver menos de ${r.meta.k} pessoas. Elas também não entram na amostra nem podem ser marcadas. Os totais da carreira e do estudo não mudam.`],
    ['Cenários nas camadas 1 a 3', r.meta.cenarios.join('; ') || '-'],
    ['Abas', 'M1 Consolidado; M2 Exercício; M3 Componente; M4 Carreira; M5 Linha; M6 Mês; M7 Conta do mês; M8 Posições; M9 Células; M10 Amostra; M11 Conferência.'],
    ['Limites', r.limites.join(' ')],
  ];
  if (r.linhasAviso) lin.push(['Aviso de tamanho', r.linhasAviso]);
  for (const a of r.avisos.slice(0, 50)) lin.push(['Aviso do cálculo', a.mensagem ?? String(a)]);
  return aba(m, `M0 ${NOME_MEMORIA}`, `${NOME_MEMORIA}: como ler`, cab('Item', 'Conteúdo'), lin, [34, 120]);
}

function m1(m, r) {
  const linhas = r.consolidado.map((c) => [c.cenario, c.componente, R(c.valor), R(c.somaPartes), dif(c.dif), INT(c.meses), EXATO(c.ed), DELTA(c.ed)]);
  if (!linhas.length) linhas.push(['Não há cenário presente em todas as carreiras: veja M4.']);
  return aba(m, 'M1 Consolidado', 'Camada 1: consolidado do estudo no horizonte (R$)', cab('Cenário', 'Componente', 'Valor no horizonte (R$)', 'Soma dos exercícios (R$)', 'Diferença (R$)', 'Meses', ...CAB_DELTA), linhas, [26, 20, 24, 24, 16, 10, 24, 18],
    [['Soma dos exercícios = valor do horizonte. As medidas que são razão (impacto relativo, custo por servidor-mês) mostram numerador e denominador nas abas de resultados.']]);
}

function m2(m, r) {
  const ti = r.temInativos && r.exercicios.some((e) => e.inativos !== null);
  const linhas = r.exercicios.map((e) => [e.cenario, INT(e.ex), INT(e.meses), ...COMP.map((c) => R(e.comps[c])), R(e.total), ...(ti ? [e.inativos === null ? '' : R(e.inativos), e.totalComInativos === null ? '' : R(e.totalComInativos)] : []), R(e.somaPartes), dif(e.dif), e.obs, EXATO(e.ed), DELTA(e.ed)]);
  return aba(m, 'M2 Exercício', 'Camada 2: custo por exercício e componente (R$)', cab('Cenário', 'Exercício', 'Meses calculados', ...NOMES_COMP5, ti ? 'Total dos ativos' : 'Total', ...(ti ? ['Inativos gerados', 'Total com inativos'] : []), 'Soma dos componentes (ativos)', 'Diferença', 'Observação', 'Soma exata do total dos ativos (R$, 6 casas)', 'δ do total dos ativos (R$, 6 casas)'), linhas, [24, 11, 12, 18, 16, 16, 16, 16, 18, ...(ti ? [18, 18] : []), 20, 14, 20, 26, 20],
    ti ? [['Com aposentadoria por regra, o total do resto do arquivo soma ativos e inativos gerados. Aqui "Total dos ativos" é só o que o motor rastreia; a coluna "Total com inativos" é a que bate com a aba "Por exercício".']] : []);
}

function m3(m, r) {
  const linhas = r.componentes.map((c) => [c.cenario, INT(c.ex), c.componente, c.componente, c.formula, R(c.valor), R(c.somaPartes), dif(c.dif), EXATO(c.ed), DELTA(c.ed)]);
  return aba(m, 'M3 Componente', 'Camada 3: componente do exercício, soma das carreiras (R$)', cab('Cenário', 'Exercício', 'Componente', 'Termo', 'Fórmula escrita do termo', 'Valor (R$)', 'Soma das carreiras (R$)', 'Diferença', ...CAB_DELTA), linhas, [24, 11, 20, 20, 44, 18, 22, 14, 24, 18]);
}

function m4(m, r) {
  const ti = r.temInativos && r.carreiras.some((c) => c.inativos !== null);
  const linhas = r.carreiras.map((c) => [c.cenario, INT(c.ex), c.carreira, ...COMP.map((k) => R(c.comps[k])), R(c.total), ...(ti ? [c.inativos === null ? '' : R(c.inativos), c.totalComInativos === null ? '' : R(c.totalComInativos)] : []), INT(c.nLinhas), INT(c.pessoas), RR(c.somaLinhas), dif(c.dif), EXATO(c.ed), DELTA(c.ed)]);
  return aba(m, 'M4 Carreira', 'Camada 4: custo por carreira, exercício e componente (R$)', cab('Cenário', 'Exercício', 'Carreira', ...NOMES_COMP5, ti ? 'Total dos ativos' : 'Total', ...(ti ? ['Inativos gerados', 'Total com inativos'] : []), 'Linhas na base', 'Pessoas (Q)', 'Soma das linhas (total dos ativos)', 'Diferença', 'Soma exata do total (R$, 6 casas)', 'δ do total (R$, 6 casas)'), linhas, [24, 11, 28, 18, 16, 16, 16, 16, 18, ...(ti ? [18, 18] : []), 12, 12, 22, 14, 26, 20],
    [...(r.carreiras.some((c) => c.inclOmitido) ? [[`A soma das linhas ${NOTA_SOMA_COM_OMITIDOS}.`]] : []), ...(ti ? [['As linhas da base somam o total dos ativos; os inativos gerados estão na coluna própria (linhas APOS-, no painel da Memória).']] : [])]);
}

function m5(m, r) {
  const linhas = r.linhas.map((l) => [l.cenario, INT(l.ex), l.carreira, l.codigo, l.posicao, l.mc1 === null ? '' : INT(Number(l.mc1)), l.mc2 === null ? '' : INT(Number(l.mc2)), INT(l.q),
    ...COMP.map((k) => (l.comps ? R(l.comps[k]) : '')), l.total === null ? '' : R(l.total), l.somaMeses === null ? 'n/a' : R(l.somaMeses), l.dif === null ? '' : dif(l.dif), l.obs, EXATO(l.ed), DELTA(l.ed)]);
  return aba(m, 'M5 Linha', 'Camada 5: custo por linha da base, exercício e componente (R$)', cab('Cenário', 'Exercício', 'Carreira', 'Código', 'Posição inicial (eixo 1-eixo 2)', 'Meses cumpridos eixo 1', 'Meses cumpridos eixo 2', 'Q', ...NOMES_COMP5, 'Total', 'Soma dos meses', 'Diferença', 'Observação', 'Soma exata do total (R$, 6 casas)', 'δ do total (R$, 6 casas)'), linhas,
    [24, 11, 26, 18, 18, 14, 14, 8, 18, 16, 16, 16, 16, 18, 16, 12, 34, 26, 20], r.linhasAviso ? [[r.linhasAviso]] : []);
}

/**
 * Colunas da aba M6 (especificação da memória, 8.2): `[título, largura, fórmula escrita com o ponto de arredondamento, célula]`.
 * `x` = mês da linha; `i` = insumos do mês (`insumosDoMes`), ausente só se o mês não veio do rastreio. Os cinco componentes mantêm o nome.
 */
const COL_M6 = (extras) => {
  const din = (c) => (x, i) => (i ? R(i[c]) : '');
  const num = (c) => (x, i) => (i ? N6(i[c]) : '');
  return [
    ['q_t (servidores esperados)', 18, 'q_t = Q × r^(t−1)', num('q')],
    ['E (valor médio esperado, R$)', 20, 'E = soma de w × V nas posições', num('E')],
    ['Vencimentos (VEN)', 18, 'VEN = arred( q_t × E ) [P1]', (x) => R(x.vencimento ?? 0)],
    ['pct_t (%)', 12, 'pct_t = soma dos percentuais do mês', num('pct')],
    ['PAR_pct', 16, 'PAR_pct = arred( q_t × pct_t × E ) [P2]', din('PAR_pct')],
    ['fixa_m (por servidor, R$)', 18, 'parcela fixa da linha no mês', din('fixa')],
    ['PAR_fixa', 16, 'PAR_fixa = arred( q_t × fixa_m ) [P3]', din('PAR_fixa')],
    ...(extras.vpni ? [['PAR_vpni', 16, 'PAR_vpni = arred( q_t × VPNI esperada )', din('PAR_vpni')]] : []),
    ...(extras.inc ? [['PAR_inc', 16, 'PAR_inc = arred( q_t × valor incorporado corrigido )', din('PAR_inc')]] : []),
    ['Parcelas', 16, `PAR = PAR_pct + PAR_fixa${extras.vpni ? ' + PAR_vpni' : ''}${extras.inc ? ' + PAR_inc' : ''}`, (x) => R(x.parcelas ?? 0)],
    ['RB (remuneração-base)', 20, 'RB = VEN + parcelas que integram a remuneração', din('RB')],
    ['k (mês do ano)', 12, 'k = 1 a 12', (x, i) => (i ? INT(i.k) : '')],
    ['13º salário (D13)', 18, 'D13 (conta em M7) [P5]', (x) => R(x.decimo_terceiro ?? 0)],
    ['f_k', 12, 'fração do 1/3 de férias paga no mês k', num('f')],
    ['1/3 de férias (FER)', 18, 'FER = arred( RB × f_k / 3 ) [P6]', (x) => R(x.terco_ferias ?? 0)],
    ['ENC_base', 16, 'ENC_base = arred( e × (VEN + PAR) ) [P7]', din('ENC_base')],
    ['ENC_13', 14, 'ENC_13 = arred( e × D13 ) [P8]', din('ENC_13')],
    ['ENC_fer', 14, 'ENC_fer = arred( e × FER ) [P9]', din('ENC_fer')],
    ['Encargos', 16, 'ENC = ENC_base + ENC_13 + ENC_fer', (x) => R(x.encargos ?? 0)],
    ['Total', 20, 'Total = VEN + PAR + D13 + FER + ENC', (x) => R(x.total)],
    ['Δ (R$, 6 casas)', 16, 'Δ = soma de (valor arredondado − valor exato)', (x, i) => (i && i.delta !== null ? N6(i.delta / 1e9) : '')],
  ];
};

function m6(m, r) {
  const tem = (c) => r.mesAMes.some((x) => x.insumos && x.insumos[c] !== 0);
  const colunas = COL_M6({ vpni: tem('PAR_vpni'), inc: tem('PAR_inc') });
  const linhas = r.mesAMes.map((x) => [x.cenario, x.carreira, x.codigo, x.mes, INT(x.ex), ...colunas.map((c) => c[3](x, x.insumos))]);
  const formulas = ['', '', '', '', '', ...colunas.map((c) => ({ texto: c[2], negrito: false }))];
  return aba(m, 'M6 Mês', 'Camada 6: mês a mês das linhas marcadas e da amostra (R$)', cab('Cenário', 'Carreira', 'Código', 'Mês', 'Exercício', ...colunas.map((c) => c[0])),
    [formulas, ...linhas], [24, 26, 18, 10, 11, ...colunas.map((c) => c[1])],
    [['A primeira linha abaixo do cabeçalho traz a fórmula escrita de cada coluna. A conta com os números dos meses-chave está em "M7 Conta do mês".'],
      ...(r.atrasoContas?.length ? [['Com atraso médio decimal, a linha soma os grupos da aba "M14 Atraso médio": a coluna E fica em branco, porque cada grupo tem a sua posição.']] : [])]);
}

function passosLinhas(r) {
  const out = [];
  const posicoes = [];
  const celulas = [];
  for (const c of r.contas) {
    for (const cen of c.cenarios) {
      const base = [cen.cenario, c.carreira, c.codigo, c.mes];
      if (cen.referencia) out.push([...base, 'Referência', 'Proposta igual ao cenário atual neste mês', 'proposta = cenário atual antes da vigência', '', '', R(cen.total), '', '', '', c.motivo]);
      for (const e of cen.eventos ?? []) out.push([...base, 'Evento', e, '', '', '', '', '', '', '', c.motivo]);
      for (const p of cen.passos ?? []) {
        out.push([...base, p.papel, p.nome, p.formula, p.conta, p.exatoNumero === null ? '' : N6(p.exatoNumero), p.valorCentavos === null ? p.valor : R(p.valorCentavos),
          p.deltaNumero === null ? '' : N6(p.deltaNumero), p.componente ? nomeComp(p.componente) : '', p.regra, c.motivo]);
      }
      for (const p of cen.posicoes ?? []) {
        const [num, den] = p.massa.split('/').map(BigInt);
        const mv = formatarFracao(BigInt(p.valorNum ?? p.valor) * num, 100n * den * BigInt(p.valorDen ?? 1), 6);
        posicoes.push([...base, p.rotulo, p.massa, p.massaDecimal, R(p.valor), mv.replace('.', ',')]);
      }
      for (const ce of cen.celulas ?? []) for (const x of ce.passos) celulas.push([cen.cenario, c.carreira, ce.rotulo, x.nome, `${x.nome}: ${(x.valor / 100).toFixed(2).replace('.', ',')}`, R(x.valor)]);
    }
  }
  return { out, posicoes, celulas };
}

function m7(m, r) {
  const { out } = passosLinhas(r);
  if (!out.length) out.push(['Nenhuma conta do mês foi pedida.']);
  return aba(m, 'M7 Conta do mês', 'Camada 6: conta do mês (passos S1 a S14) dos meses-chave', cab('Cenário', 'Carreira', 'Código', 'Mês', 'Passo', 'Nome', 'Fórmula em notação', 'Com números', 'Valor exato (6 casas)', 'Valor arredondado (R$)', 'δ (6 casas)', 'Soma para', 'Regra', 'Motivo da escolha'),
    out, [24, 24, 16, 10, 10, 34, 40, 64, 20, 20, 14, 18, 22, 40]);
}

function m8(m, r) {
  const { posicoes } = passosLinhas(r);
  return aba(m, 'M8 Posições', 'Camada 6: posições, massas e valor da célula nos meses-chave', cab('Cenário', 'Carreira', 'Código', 'Mês', 'Posição (eixo 1-eixo 2)', 'Massa (fração exata)', 'Massa (decimal, 6 casas)', 'Valor da célula (R$)', 'Massa × valor (R$, 6 casas)'), posicoes, [24, 24, 16, 10, 22, 22, 22, 20, 24]);
}

function m9(m, r) {
  const { celulas } = passosLinhas(r);
  return aba(m, 'M9 Células', 'Camada 6: valor de cada célula usada nas contas (versão e revisões gerais)', cab('Cenário', 'Carreira', 'Posição', 'Passo', 'Fórmula com números', 'Valor arredondado (R$)'), celulas, [24, 24, 14, 26, 50, 22]);
}

function m10(m, r) {
  const linhas = r.amostra.map((a) => [INT(a.n), a.codigo, a.carreira, a.posicao, a.q === null ? '' : INT(a.q), a.origem, a.motivo, R(a.custoHorizonte), a.meses.join('; '), a.aviso]);
  for (const s of r.semAmostra) linhas.push(['', '', s.carreira, '', '', 'sem amostra', s.motivo, '', '', '']);
  if (!r.amostra.length) linhas.unshift([`Nenhuma linha marcada nem amostra: todas as linhas têm menos de ${r.meta.k} pessoas.`]);
  return aba(m, 'M10 Amostra', 'Linhas marcadas pelo usuário e amostra automática', cab('N.º', 'Código', 'Carreira', 'Posição inicial', 'Q', 'Origem', 'Motivo', 'Custo da linha no horizonte, cenário atual (R$)', 'Meses-chave', 'Aviso'), linhas, [6, 18, 26, 16, 8, 30, 50, 26, 40, 40]);
}

function m11(m, r) {
  const linhas = r.conferencias.map((c) => [c.camada, c.no, R(c.pai), R(c.somaPartes), dif(c.dif), c.resultado, [c.comparado, c.nota].filter(Boolean).join('; '), RR(c.valorLa), c.difLa === null ? '' : dif(c.difLa)]);
  return aba(m, 'M11 Conferência', 'Conferência: soma das partes contra o valor de cima e contra a aba de resultados', cab('Camada', 'Nó', 'Valor do pai (R$)', 'Soma das partes (R$)', 'Diferença (R$)', 'Resultado', 'Comparado com', 'Valor lá (R$)', 'Diferença (R$)'), linhas, [16, 54, 20, 20, 16, 14, 40, 18, 16],
    [[r.confere ? 'Todas as somas conferem (diferença de R$ 0,00).' : 'ATENÇÃO: há soma que NÃO CONFERE. Não use este relatório.']]);
}

/** M12: conta escrita das linhas da base de inativos, mês a mês (só existe quando o estudo tem base de inativos). */
function m12(m, r) {
  const c2 = (x) => R(x);
  const linhas = [];
  for (const c of r.inativosContas) {
    for (const x of c.meses) {
      linhas.push([c.cenario, c.carreira, c.codigo, INT(c.ex), x.mes, x.tipo, x.paridade === true || x.paridade === 'sim' ? 'sim' : 'não', String(x.percentual), String(x.tabela ?? ''), x.cargaHoraria ?? '', c2(Math.round(Number(x.valorPorBeneficiario))), Number(x.indiceDoMes ?? 0).toFixed(4), String(x.beneficiarios), c2(Math.round(Number(x.ganhoPendente ?? 0))), c2(x.provento), c2(x.decimoTerceiro), c2(x.encargos), c2(x.total)]);
    }
  }
  return aba(m, 'M12 Inativos', 'Conta escrita das linhas da base de inativos, mês a mês', cab('Cenário', 'Carreira', 'Linha', 'Exercício', 'Mês', 'Tipo', 'Paridade', 'Percentual do benefício (%)', 'Tabela', 'Carga horária', 'Valor por beneficiário (R$)', 'Índice do mês (%)', 'Beneficiários', 'Ganho pendente por beneficiário (R$)', 'Provento (R$)', '13º (R$)', 'Encargos (R$)', 'Total (R$)'),
    linhas, [26, 26, 18, 10, 10, 12, 10, 14, 12, 10, 18, 12, 16, 18, 16, 14, 14, 16],
    [...(r.inativosContasNota ? [[r.inativosContasNota]] : []), ['Linhas com menos de k beneficiários ficam de fora (proteção de grupos pequenos). A soma dos meses de cada exercício fecha com o valor da linha, ao centavo (aba M11).']]);
}

/** M13: conta escrita da despesa total com pessoal por quadrimestre e cenário (LRF; só existe com a LRF ligada). */
function m13(m, r) {
  const linhas = [];
  for (const c of r.lrfContas) {
    c.passos.forEach((p, i) => linhas.push([i === 0 ? c.titulo : '', p.nome, p.conta, i === 0 ? (c.fecha ? 'fecha' : 'NÃO FECHA') : '']));
  }
  return aba(m, 'M13 LRF', 'Conta escrita da despesa total com pessoal, por quadrimestre e cenário', cab('Quadrimestre e cenário', 'Passo', 'Conta', 'Fecha com o total'), linhas, [54, 34, 120, 16],
    [['A ferramenta informa; quem decide é o órgão. A soma é refeita a partir das séries do resultado e fecha ao centavo (aba M11, camada "13 LRF").']]);
}

/** M14: divisão em dois grupos exatos das trilhas com atraso médio decimal (só existe com atraso decimal no estudo). */
function m14(m, r) {
  const linhas = [];
  for (const c of r.atrasoContas) {
    for (const x of c.moedas) {
      linhas.push([c.carreira, 'Trilha', String(x.rotulo ?? x.trilha), `${x.texto} (2 grupos exatos: ${100 - x.f}% e ${x.f}%)`, String(x.ciclos ?? '')]);
    }
    for (const sl of c.subLinhas) linhas.push([c.carreira, `Sub-linha ${sl.numero}`, `peso ${sl.peso}`, Object.entries(sl.atrasos ?? {}).map(([t, v]) => `${t}: atraso ${v}`).join('; '), '']);
  }
  return aba(m, 'M14 Atraso médio', 'Atraso médio decimal: divisão dos servidores em grupos exatos', cab('Carreira', 'Item', 'Trilha ou peso', 'Divisão', 'Ciclos'), linhas, [30, 18, 26, 100, 22],
    [['Cada linha da base é dividida em sub-linhas, uma por combinação dos grupos de cada trilha; o valor da linha é a soma das sub-linhas, ao centavo (aba M11).']]);
}

/** Abas M0 a M11 (listas de células do adaptador). `m`: `{estudo, res, impressao, geradoEm}`; `r`: `montarRelatorio`. */
export function montarAbasMemoria(m, r) {
  const modelo = { ...m, ficticio: r.ficticio };
  return neutralizar([m0, m1, m2, m3, m4, m5, m6, m7, m8, m9, m10, m11, ...(r.inativosContas?.length ? [m12] : []), ...(r.lrfContas?.length ? [m13] : []), ...(r.atrasoContas?.length ? [m14] : [])].map((f) => f(modelo, r)));
}

export { B, LIMITE_CONTAS_DOCUMENTO };
