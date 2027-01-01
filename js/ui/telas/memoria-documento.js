// Documento da Memória de Cálculo para imprimir ou salvar em PDF (etapa 1A, PR 2; docs/dados/memoria-calculo.md, seção 8.3).
// Página do próprio app, sem biblioteca nova: o CSS de impressão (A4 em retrato, cabeçalho e rodapé em cada página, tabelas sem corte)
// faz o resto, e o PDF sai do "Salvar como PDF" do navegador. Todo texto entra por textContent (dom.js).
import { LIMITE_CONTAS_DOCUMENTO, NOME_MEMORIA, avisoGrupoPequeno, centavosTexto, mesBr, nomeComp, reaisTexto, rotuloEstudo } from '../../exportacao/memoria-dados.js';
import { CATALOGO } from '../../motor/memoria/catalogo.js';
import { COMPONENTES } from '../../motor/constantes.js';
import { botao, faixa, tabela, vazio } from '../componentes.js';
import { criar, linkRota } from '../dom.js';
import { NOTA_SOMA_COM_OMITIDOS } from '../../motor/protecao.js';
import { estado } from '../estado.js';
import { dataHora, premissaPtBr } from '../formatar.js';
import { ultimoRelatorio } from '../memoria-geracao.js';

const COMP5 = COMPONENTES.filter((c) => c !== 'total');
const c2 = (v) => centavosTexto(v);

function tabelaCamadas(legenda, colunas, linhas, classe = '') {
  return tabela({ legenda, colunas, linhas, rolagem: true, classe });
}

const LINHAS_POR_CARREIRA = 15;
const listaMeses = (meses) => meses.map(mesBr).join('; ');
/** Soma exata e δ (reais; 6 casas) de uma camada, ou "sem δ" quando o resultado não tem δ (nunca zero). */
const pt6 = (n) => `${n < 0 ? '−' : ''}${Math.abs(n).toLocaleString('pt-BR', { minimumFractionDigits: 6, maximumFractionDigits: 6 })}`;
const exato = (ed) => (ed ? pt6(ed.exato) : 'sem δ');
const delta = (ed) => (ed ? `${ed.delta > 0 ? '+' : ''}${pt6(ed.delta)}` : 'sem δ');

/**
 * Monta o corpo do documento a partir do relatório (`montarRelatorio`). Exportada para os testes. Todas as páginas são em retrato
 * (A4): as tabelas largas foram divididas em duas e a letra das tabelas fica em 8 pt ou mais (revisão visual, D2 e D8).
 */
export function montarDocumento(r) {
  const m = r.meta;
  const raiz = criar('article', { class: 'documento-memoria', 'aria-label': `${NOME_MEMORIA}: documento` });
  // capa
  raiz.append(criar('h2', { class: 'doc-titulo' }, NOME_MEMORIA), criar('p', { class: 'doc-estudo' }, m.nomeEstudo));
  if (m.ficticio) raiz.append(criar('p', { class: 'doc-faixa-fic' }, 'Dados fictícios. Todos os dados deste estudo são inventados.'));
  const cartoes = [
    ['Posição da base', mesBr(m.posicao), ''], ['Horizonte', `${m.horizonte.split(' a ').map(mesBr).join(' a ')} (${m.meses} meses)`, ''], ['Gerado em', dataHora(m.geradoEm), ''],
    ['Linhas escolhidas', `${m.nMarcadas} marcadas e ${m.nAmostra} da amostra`, ''],
    ['Versão do app', m.versaoApp, ''], ['Versão da especificação', m.versaoEspecificacao, ''], ['Impressão digital', m.impressao, 'dobro'],
    ['Cenários', m.cenarios.join('; ') || '-', 'inteiro'],
  ];
  raiz.append(criar('dl', { class: 'conferencia doc-cartoes' },
    ...cartoes.map(([t, v, cls]) => criar('div', { class: cls ? `doc-cartao--${cls}` : null }, criar('dt', {}, t), criar('dd', {}, v)))));
  raiz.append(criar('p', {}, m.fraseUso));
  const pequenas = r.amostra.filter((a) => a.aviso);
  if (pequenas.length) {
    raiz.append(faixa('aviso', criar('strong', {}, 'Grupos pequenos. '), `${pequenas.map((a) => a.codigo).join(', ')}: ${avisoGrupoPequeno(m.k)}.`));
  }

  raiz.append(criar('h2', {}, '1. Finalidade e como ler'),
    criar('p', {}, `A ${NOME_MEMORIA} responde a uma pergunta: como chegamos a este número? Ela parte de um valor do resultado e o desce, camada a camada, até a conta de um mês de uma linha da base, com a fórmula escrita e os números no lugar das letras.`),
    criar('p', {}, 'As camadas são: 1 consolidado, 2 exercício, 3 componente, 4 carreira, 5 linha da base e 6 mês. Em qualquer camada, a soma das partes é igual ao valor da camada de cima, com diferença de R$ 0,00. Nenhuma linha de "ajuste" faz a conta fechar.'),
    criar('p', {}, 'Em cada ponto de arredondamento a conta mostra o valor exato, o valor arredondado ao centavo e a diferença de arredondamento (δ = arredondado menos exato). δ é informação, não parcela. Nas contas por camada (seção 4), cada valor traz também a soma exata e o δ: soma exata = valor arredondado − δ, e a soma do δ das partes é o δ do todo. "sem δ" quer dizer que o δ não foi calculado; nunca é zero.'));

  raiz.append(criar('h2', {}, '2. Método'),
    criar('p', {}, 'O custo de cada linha da base, em cada mês, é calculado pelos passos abaixo, na ordem. Cada servidor da linha tem a mesma posição inicial; o simulador calcula o valor esperado, não a história de uma pessoa.'),
    tabelaCamadas('Passos da conta do mês', [{ texto: 'Passo' }, { texto: 'Fórmula' }, { texto: 'Regra' }],
      Object.values(CATALOGO).filter((p) => !['evento', 'enquadramento', 'ref', 'celula'].includes(p.papel)).map((p) => [p.nome, p.formula, p.regra]), 'tab-metodo'));

  raiz.append(criar('h2', {}, '3. Premissas'),
    tabelaCamadas('Premissas do estudo', [{ texto: 'Grupo' }, { texto: 'Item' }, { texto: 'Valor' }, { texto: 'Origem' }],
      r.premissas.map((x) => [x.grupo, x.item, premissaPtBr(x.valor), x.origem === 'padrao' ? 'padrão' : 'definido'])));
  if (r.avisos.length) raiz.append(criar('h3', {}, 'Avisos do cálculo'), criar('ul', { class: 'lista-simples' }, r.avisos.slice(0, 30).map((a) => criar('li', {}, a.mensagem ?? String(a)))));

  // camadas
  const camadas = criar('section', { class: 'doc-secao' });
  camadas.append(criar('h2', {}, '4. Contas por camada'));
  camadas.append(criar('h3', {}, '4.1 Consolidado'),
    tabelaCamadas('Consolidado no horizonte (R$)', [{ texto: 'Cenário' }, { texto: 'Componente' }, { texto: 'Valor', num: true }, { texto: 'Soma dos exercícios', num: true }, { texto: 'Diferença', num: true }],
      r.consolidado.map((c) => [c.cenario, c.componente, c2(c.valor), c2(c.somaPartes), c2(c.dif)])),
    tabelaCamadas('Consolidado: soma exata e δ (R$)', [{ texto: 'Cenário' }, { texto: 'Componente' }, { texto: 'Valor arredondado', num: true }, { texto: 'Soma exata', num: true }, { texto: 'δ', num: true }],
      r.consolidado.map((c) => [c.cenario, c.componente, c2(c.valor), exato(c.ed), delta(c.ed)])));
  const rotuloEx = (e) => `${e.ano ?? e.ex}${e.obs ? ` (${e.obs})` : ''}`;
  camadas.append(criar('h3', {}, '4.2 Exercícios'),
    tabelaCamadas('Custo por exercício e componente (R$)', [{ texto: 'Cenário' }, { texto: 'Exercício' }, ...COMP5.map((c) => ({ texto: nomeComp(c), num: true }))],
      r.exercicios.map((e) => [e.cenario, rotuloEx(e), ...COMP5.map((c) => c2(e.comps[c]))])),
    tabelaCamadas('Total do exercício e soma dos componentes (R$)', [{ texto: 'Cenário' }, { texto: 'Exercício' }, { texto: r.temInativos ? 'Total dos ativos' : 'Total', num: true }, ...(r.temInativos ? [{ texto: 'Inativos gerados', num: true }, { texto: 'Total com inativos', num: true }] : []), { texto: 'Soma dos componentes', num: true }, { texto: 'Diferença', num: true }],
      r.exercicios.map((e) => [e.cenario, rotuloEx(e), c2(e.total), ...(r.temInativos ? [e.inativos === null ? '' : c2(e.inativos), e.totalComInativos === null ? '' : c2(e.totalComInativos)] : []), c2(e.somaPartes), c2(e.dif)])),
    tabelaCamadas('Total do exercício: soma exata e δ (R$)', [{ texto: 'Cenário' }, { texto: 'Exercício' }, { texto: 'Total arredondado', num: true }, { texto: 'Soma exata', num: true }, { texto: 'δ', num: true }],
      r.exercicios.map((e) => [e.cenario, rotuloEx(e), c2(e.total), exato(e.ed), delta(e.ed)])));
  camadas.append(criar('h3', {}, '4.3 Componentes e termos'),
    tabelaCamadas('Componentes: valor e soma das carreiras (R$)', [{ texto: 'Cenário' }, { texto: 'Exercício' }, { texto: 'Componente' }, { texto: 'Fórmula do termo' }, { texto: 'Valor', num: true }, { texto: 'Soma das carreiras', num: true }, { texto: 'Diferença', num: true }],
      r.componentes.map((c) => [c.cenario, String(c.ex), c.componente, c.formula, c2(c.valor), c2(c.somaPartes), c2(c.dif)])),
    tabelaCamadas('Componentes: soma exata e δ (R$)', [{ texto: 'Cenário' }, { texto: 'Exercício' }, { texto: 'Componente' }, { texto: 'Arredondado', num: true }, { texto: 'Soma exata', num: true }, { texto: 'δ', num: true }],
      r.componentes.map((c) => [c.cenario, String(c.ex), c.componente, c2(c.valor), exato(c.ed), delta(c.ed)])));
  camadas.append(criar('h3', {}, '4.4 Carreiras'),
    tabelaCamadas('Custo por carreira e exercício (R$)', [{ texto: 'Cenário' }, { texto: 'Carreira' }, { texto: 'Exercício' }, { texto: 'Total', num: true }, { texto: 'Linhas na base', num: true }, { texto: 'Pessoas', num: true }, { texto: 'Soma das linhas', num: true }, { texto: 'Diferença', num: true }],
      r.carreiras.map((c) => [c.cenario, c.carreira, String(c.ex), c2(c.total), String(c.nLinhas), String(c.pessoas), c.somaLinhas === null ? 'n/a' : c2(c.somaLinhas), c.dif === null ? 'n/a' : c2(c.dif)])),
    ...(r.carreiras.some((c) => c.inclOmitido) ? [criar('p', { class: 'small', 'data-nota-soma': '' }, `A soma das linhas ${NOTA_SOMA_COM_OMITIDOS}.`)] : []),
    tabelaCamadas('Carreiras: soma exata e δ do total (R$)', [{ texto: 'Cenário' }, { texto: 'Carreira' }, { texto: 'Exercício' }, { texto: 'Total arredondado', num: true }, { texto: 'Soma exata', num: true }, { texto: 'δ', num: true }],
      r.carreiras.map((c) => [c.cenario, c.carreira, String(c.ex), c2(c.total), exato(c.ed), delta(c.ed)])));
  camadas.append(criar('h3', {}, '4.5 Linhas da base'));
  if (!r.linhas.length) {
    camadas.append(criar('p', { class: 'small' }, r.linhasAviso ?? 'As linhas da base não entram neste documento.'));
  } else {
    camadas.append(criar('p', { class: 'small' }, `As ${LINHAS_POR_CARREIRA} linhas de maior custo de cada carreira, nos três primeiros exercícios; as demais viram "Demais linhas". A lista completa está na aba M5 do Excel.`));
  }
  const porCarr = new Map();
  for (const l of r.linhas) {
    const chave = `${l.cenario}|${l.carreira}`;
    if (!porCarr.has(chave)) porCarr.set(chave, []);
    porCarr.get(chave).push(l);
  }
  for (const [chave, ls] of porCarr) {
    const anos = [...new Set(ls.map((l) => l.ex))].slice(0, 3);
    const por = new Map();
    const grupos = new Map();
    for (const l of ls) {
      if (!anos.includes(l.ex)) continue;
      if (l.grupoPequeno) { const g = grupos.get(chave) ?? { codigo: l.codigo, q: l.q, obs: l.obs, v: {}, omitido: l.total === null }; g.v[l.ex] = l.total; grupos.set(chave, g); continue; }
      const x = por.get(l.codigo) ?? { codigo: l.codigo, q: l.q, obs: l.obs, v: {} };
      x.v[l.ex] = l.total;
      por.set(l.codigo, x);
    }
    const todas = [...por.values()].sort((a, b) => Object.values(b.v).reduce((s, x) => s + x, 0) - Object.values(a.v).reduce((s, x) => s + x, 0));
    const top = todas.slice(0, LINHAS_POR_CARREIRA);
    const resto = todas.slice(LINHAS_POR_CARREIRA);
    const linhas = top.map((x) => [`${x.codigo}${x.obs ? ` — ${x.obs}` : ''}`, String(x.q), ...anos.map((a) => c2(x.v[a] ?? 0))]);
    if (resto.length) linhas.push([`Demais linhas (${resto.length} itens, ${resto.reduce((s, x) => s + x.q, 0)} pessoas)`, String(resto.reduce((s, x) => s + x.q, 0)), ...anos.map((a) => c2(resto.reduce((s, x) => s + (x.v[a] ?? 0), 0)))]);
    const g = grupos.get(chave);
    if (g) linhas.push([`${g.codigo}${g.obs ? ` — ${g.obs}` : ''}`, String(g.q), ...anos.map((a) => (g.omitido || g.v[a] === undefined ? 'omitido (grupo pequeno)' : c2(g.v[a])))]);
    camadas.append(tabelaCamadas(`Linhas: ${chave.replace('|', ' · ')} (R$)`, [{ texto: 'Linha' }, { texto: 'Pessoas', num: true }, ...anos.map((a) => ({ texto: String(a), num: true }))], linhas));
  }
  raiz.append(camadas);

  // contas do mês
  const contas = criar('section', { class: 'doc-secao' });
  contas.append(criar('h2', {}, '5. Contas do mês'));
  if (!r.amostra.length) contas.append(criar('p', {}, 'Nenhuma linha foi escolhida: todas as linhas têm menos pessoas que o mínimo.'));
  if (r.contasForaDoDocumento > 0) contas.append(faixa('aviso', `Este documento traz as primeiras ${LIMITE_CONTAS_DOCUMENTO} contas do mês (linhas marcadas primeiro, depois a amostra). As outras ${r.contasForaDoDocumento} ficam só no Excel, na aba "M7 Conta do mês".`));
  contas.append(tabelaCamadas('Linhas escolhidas', [{ texto: 'N.º' }, { texto: 'Linha' }, { texto: 'Carreira' }, { texto: 'Posição inicial' }, { texto: 'Pessoas', num: true }, { texto: 'Origem' }, { texto: 'Motivo' }, { texto: 'Meses com a conta escrita' }],
    r.amostra.map((a) => [String(a.n), `${a.codigo}${a.aviso ? ' (grupo pequeno)' : ''}`, a.carreira, a.posicao, a.q === null ? '-' : String(a.q), a.origem, a.motivo, listaMeses(a.meses)]), 'tab-escolhidas'));
  for (const s of r.semAmostra) contas.append(criar('p', { class: 'small' }, `${s.carreira}: ${s.motivo}.`));
  r.contas.slice(0, LIMITE_CONTAS_DOCUMENTO).forEach((c, i) => {
    const bloco = criar('section', { class: 'doc-conta', 'aria-label': `Conta ${i + 1}` });
    bloco.append(criar('h3', {}, `5.${i + 1} Linha ${c.codigo} · ${c.carreira} · ${mesBr(c.mes)}`), criar('p', { class: 'small muted' }, `Motivo: ${c.motivo} (${c.origem}).`));
    if (c.aviso) bloco.append(criar('p', { class: 'small doc-aviso-grupo' }, c.aviso));
    for (const cen of c.cenarios) {
      bloco.append(criar('p', {}, criar('strong', {}, cen.cenario), cen.referencia ? ' · igual ao cenário atual neste mês' : ` · total do mês ${reaisTexto(cen.total)}`));
      for (const e of cen.eventos ?? []) bloco.append(criar('p', { class: 'small' }, e));
      if (cen.passos?.length) {
        bloco.append(tabelaCamadas(`Passos da conta (${cen.cenario}, ${mesBr(c.mes)}) (R$)`, [{ texto: 'Passo' }, { texto: 'Com números' }, { texto: 'Valor exato', num: true }, { texto: 'Arredondado', num: true }, { texto: 'δ', num: true }],
          cen.passos.map((p) => [p.nome, p.conta, p.exato ?? '', p.valor, p.delta ?? '']), 'tab-passos'));
      }
      if (cen.posicoes?.length) bloco.append(tabelaCamadas(`Posições e massas (${cen.cenario}, ${mesBr(c.mes)})`, [{ texto: 'Posição' }, { texto: 'Massa' }, { texto: 'Valor da célula', num: true }], cen.posicoes.map((p) => [p.rotulo, `${p.massa} (${p.massaDecimal})`, c2(p.valor)])));
    }
    contas.append(bloco);
  });
  raiz.append(contas);

  raiz.append(criar('h2', {}, '6. Conferências'),
    criar('p', {}, r.confere ? 'Todas as somas conferem: diferença de R$ 0,00 em todas as camadas.' : 'ATENÇÃO: há soma que NÃO CONFERE. Não use este documento.'),
    tabelaCamadas('Conferência das camadas (R$)', [{ texto: 'Camada' }, { texto: 'Nó' }, { texto: 'Valor de cima', num: true }, { texto: 'Soma das partes', num: true }, { texto: 'Diferença', num: true }, { texto: 'Resultado' }],
      r.conferencias.slice(0, 200).map((c) => [c.camada, c.no, c2(c.pai), c2(c.somaPartes), c2(c.dif), c.nota ? `${c.resultado} — soma ${c.nota}` : c.resultado])));
  if (r.conferencias.length > 200) raiz.append(criar('p', { class: 'small' }, `As primeiras 200 conferências de ${r.conferencias.length}; todas estão na aba "M11 Conferência" do Excel.`));
  raiz.append(criar('h2', {}, '7. Limites'), criar('ul', { class: 'lista-simples' }, r.limites.map((t) => criar('li', {}, t))));
  raiz.append(criar('h2', {}, 'Anexo A. Como refazer uma conta à mão'),
    criar('p', {}, 'Escolha uma conta do mês da seção 5. Multiplique os servidores esperados (q_t) pelo valor médio esperado (E) e arredonde ao centavo: é o vencimento. Some as parcelas, o 13º, o 1/3 de férias e os encargos, cada um com a fórmula escrita. O total do mês é a soma dos cinco componentes.'));
  if (r.lrfContas?.length) {
    raiz.append(criar('h2', {}, 'Anexo B. Limites da LRF: conta por quadrimestre'),
      criar('p', {}, 'Despesa total com pessoal (ativos e inativos), contra o limite do Poder. A ferramenta informa; quem decide é o órgão.'));
    for (const c of r.lrfContas.slice(0, 24)) {
      raiz.append(tabelaCamadas(`${c.titulo}${c.fecha ? ' (fecha com o total)' : ' (NÃO FECHA)'}`, [{ texto: 'Passo' }, { texto: 'Conta' }], c.passos.map((p) => [p.nome, p.conta])));
    }
    if (r.lrfContas.length > 24) raiz.append(criar('p', { class: 'small' }, `As primeiras 24 contas de ${r.lrfContas.length}; todas estão na aba "M13 LRF" do Excel.`));
  }
  if (r.atrasoContas?.length) {
    raiz.append(criar('h2', {}, 'Anexo C. Atraso médio decimal: divisão em grupos exatos'),
      criar('p', {}, 'Uma trilha com atraso médio decimal (por exemplo, 1,5 mês) divide cada linha da base em dois grupos exatos: parte dos servidores com o atraso inteiro de baixo e parte com o de cima. O valor da linha é a soma das sub-linhas, ao centavo.'));
    for (const c of r.atrasoContas) {
      raiz.append(tabelaCamadas(`${c.carreira}: grupos por trilha`, [{ texto: 'Trilha' }, { texto: 'Atraso médio (meses)' }, { texto: 'Grupo de baixo' }, { texto: 'Grupo de cima' }],
        c.moedas.map((x) => [String(x.rotulo ?? x.trilha), String(x.mu).replace('.', ','), `${100 - x.f}% com ${x.a} ${x.a === 1 ? 'mês' : 'meses'}`, `${x.f}% com ${x.a + 1} meses`])));
      if (c.subLinhas.length) raiz.append(tabelaCamadas(`${c.carreira}: sub-linhas`, [{ texto: 'Sub-linha' }, { texto: 'Peso' }, { texto: 'Atrasos' }],
        c.subLinhas.slice(0, 16).map((sl) => [String(sl.numero), String(sl.peso), Object.entries(sl.atrasos ?? {}).map(([t, v]) => `${t}: ${v}`).join('; ')])));
    }
  }
  if (m.ficticio) repetirSeloNasPaginas(raiz);
  return raiz;
}

/**
 * Firefox e outros navegadores ignoram as caixas de margem do `@page`, que levam "Dados fictícios" ao alto de cada página. O que mais é
 * essencial (nome do estudo, aviso de uso, versão e impressão digital) está na capa. Para o selo não depender delas, ele entra como linha
 * do cabeçalho de cada tabela, que o navegador repete quando a tabela passa de página. Só aparece na impressão.
 */
function repetirSeloNasPaginas(raiz) {
  for (const thead of raiz.querySelectorAll('thead')) {
    const colunas = thead.rows[0].cells.length;
    thead.prepend(criar('tr', { class: 'so-impressao' }, criar('th', { colspan: String(colunas), class: 'doc-faixa-fic' }, 'Dados fictícios')));
  }
}

/** Texto como string de CSS (entre aspas), sem controles, com `\` e `"` escapados. */
export function cssTexto(t) {
  return `"${String(t).replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, ' ').replace(/[\\"]/g, '\\$&')}"`;
}

/**
 * Cabeçalho e rodapé de cada página impressa: caixas de margem do `@page` (nome do estudo e "Dados fictícios" no alto; aviso de uso,
 * versão e impressão digital embaixo). O texto vai por folha de estilo construída em script (a CSP `style-src 'self'` não admite
 * estilo embutido no HTML, mas admite CSSOM). Retorna a função que remove a folha ao sair da tela.
 */
export function cabecalhoRodapeDeImpressao(m, documento = globalThis.document) {
  if (typeof CSSStyleSheet === 'undefined' || !documento.adoptedStyleSheets) return () => {};
  const folha = new CSSStyleSheet();
  const topo = `${NOME_MEMORIA} · ${rotuloEstudo(m.nomeEstudo, m.ficticio)}`;
  const rodape = `${cssTexto(m.fraseUso)} "\\A" ${cssTexto(`Versão ${m.versaoApp} · Impressão digital ${m.impressao}`)}`; // duas linhas: aviso de uso; versão e impressão digital
  folha.replaceSync(`@page { @top-left { content: ${cssTexto(topo)}; font: 8pt sans-serif; width: 100%; } @bottom-left { content: ${rodape}; white-space: pre-line; font: 7pt sans-serif; width: 80%; } }`);
  documento.adoptedStyleSheets = [...documento.adoptedStyleSheets, folha];
  return () => { documento.adoptedStyleSheets = documento.adoptedStyleSheets.filter((x) => x !== folha); };
}

export function telaMemoriaDocumento(container) {
  const r = ultimoRelatorio.relatorio;
  // só reaproveita o relatório guardado se o estudo não mudou desde a geração (a `edicao` carrega, entre outras coisas, o k de proteção)
  const desatualizado = Boolean(r) && ultimoRelatorio.estudo === estado.estudo && ultimoRelatorio.edicao !== estado.edicao;
  if (!r || ultimoRelatorio.estudo !== estado.estudo || desatualizado) {
    container.append(vazio(desatualizado ? 'O estudo mudou depois que o documento foi gerado' : 'O documento ainda não foi gerado',
      desatualizado ? 'Por segurança, o documento antigo não é mostrado: gere de novo na tela Memória de Cálculo.' : 'Gere o documento na tela Memória de Cálculo, escolhendo as linhas.', linkRota('Ir para a Memória de Cálculo', '#/memoria')));
    return undefined;
  }
  const barra = criar('div', { class: 'acoes no-print' },
    botao('Imprimir ou salvar em PDF', { variante: 'prim', aoClicar: () => window.print(), atributos: { id: 'btn-imprimir-memoria' } }),
    linkRota('Voltar à Memória de Cálculo', '#/memoria', { class: 'btn btn-fant' }));
  container.append(barra,
    criar('p', { class: 'small muted no-print' }, 'No diálogo de impressão, escolha "Salvar como PDF", papel A4 e deixe os cabeçalhos do navegador desligados.'),
    montarDocumento(r));
  return cabecalhoRodapeDeImpressao(r.meta);
}
