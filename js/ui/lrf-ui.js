// Telas da LRF e do calendário (etapa 7, PR 1, #17; contrato: regras de população e fiscal, seção 21.3): cartão do Painel e bloco de
// Cenários. Só apresenta o que o motor devolveu em `resultado.lrf` e `resultado.calendario`; nenhuma conta é refeita aqui.
// A ferramenta informa; quem decide é o órgão. Citação legal sempre com o selo "a conferir" até o usuário conferir (plano 2.7).
import { abrirDialogo, anunciar, botao, campo, selo, tabela } from './componentes.js';
import { contaLrf } from '../motor/lrf.js';
import { criar, linkRota } from './dom.js';
import { estado, trocarBaseLrf } from './estado.js';
import { avisarSelecao } from './selecao.js';
import { podeEditar } from './perfil.js';
import { FRASE_LRF, NOME_ALERTA, agruparAlertas, baseLegalEhNorma, calendarioNaoCalculado, humanizarConta, lrfNaoCalculada, mesesDoGrupo, nomePoder, seloHipotese, textoBaseLegal, dataBr, TEXTO_ND, rotuloOrigemRcl, textoCompletadoPelaBase, TIPO_FAIXA, TIPO_GRAVIDADE, avisosLrf, mesCurto, nomeCenarioLrf, nomeFaixa, nomeGravidade, pct, piorFaixa, rotuloQuadrimestre, temCalendario, temLrf, todosAlertas, valor } from './lrf-formato.js';
export * from './lrf-formato.js';

export const seloFaixa = (f) => selo(nomeFaixa(f), TIPO_FAIXA[f] ?? 'neutro');

/** Legenda única: faixa da LRF e tipo de aviso são coisas diferentes (revisão visual, M2). */
export const LEGENDA_FAIXAS = 'Faixas da LRF, pela despesa em relação ao limite: Normal (até 90%), Alerta (de 90% a 95%), Prudencial (de 95% ao limite, com vedações) e Excedido (acima do limite). Os avisos abaixo dizem o que isso significa.';
const legenda = () => criar('p', { class: 'small muted', id: 'lrf-legenda' }, LEGENDA_FAIXAS);

/** Um grupo de avisos iguais (mesmo código, cenário e tipo): título, meses, texto do primeiro, base legal e os demais recolhidos. */
export function itemAlerta(g) {
  const { primeiro: a, todos } = g.todos ? g : { primeiro: g, todos: [g] };
  const meses = mesesDoGrupo({ todos });
  const hip = seloHipotese(a);
  return criar('li', { class: 'alerta-lrf', 'data-codigo': a.codigo, 'data-gravidade': a.gravidade },
    criar('div', { class: 'alerta-lrf-cab' }, selo(nomeGravidade(a.gravidade), TIPO_GRAVIDADE[a.gravidade] ?? 'neutro'), ' ',
      criar('strong', {}, `${NOME_ALERTA[a.codigo] ?? a.codigo} · ${nomeCenarioLrf(a.cenario)}`), hip ? [' ', selo(hip, 'info')] : null),
    meses.length ? criar('p', { class: 'small', 'data-meses-alerta': '' }, `${todos.length > 1 ? `Em ${todos.length} ocasiões: ` : 'Em '}${meses.join(', ')}.`) : null,
    criar('p', { class: 'small' }, a.texto),
    criar('p', { class: 'small muted' }, `Base legal: ${textoBaseLegal(a)} `, baseLegalEhNorma(a) ? selo('a conferir', 'aviso') : null),
    todos.length > 1 ? criar('details', { class: 'recolhida' }, criar('summary', {}, criar('span', {}, `Ver o texto de cada ocasião (${todos.length})`)),
      criar('div', { class: 'recolhida-corpo' }, todos.map((x) => criar('p', { class: 'small' }, x.texto)))) : null);
}

export function listaAlertas(alertas, { id = null, vazio = 'Nenhum aviso.', max = null } = {}) {
  const grupos = agruparAlertas(alertas);
  if (!grupos.length) return criar('p', { class: 'small muted', id }, vazio);
  return criar('ul', { class: 'lista-sem-marcador lista-alertas-lrf', id }, (max ? grupos.slice(0, max) : grupos).map(itemAlerta));
}

/** Resumo de um cenário: faixa do pior quadrimestre, o maior valor com o mês dele e, se diferente, o primeiro mês na faixa (revisão visual, A1). */
function linhaCenarioResumo(r, rotulo, papel) {
  const x = r?.[papel];
  if (!x) return null;
  if (!x.pior) return criar('li', { 'data-cenario': papel }, criar('strong', {}, `${rotulo}: `), 'sem quadrimestre calculado (n/d).');
  const texto = [`pior faixa do horizonte. `];
  if (x.mesDoMaximo) texto.push(`Maior valor: ${pct(x.pctLimite)} do limite em ${mesCurto(x.mesDoMaximo)}.`);
  if (x.mesPrimeiroNaFaixa && x.mesPrimeiroNaFaixa !== x.mesDoMaximo) texto.push(` Primeiro na faixa ${nomeFaixa(x.pior).toLowerCase()} em ${mesCurto(x.mesPrimeiroNaFaixa)}${x.pctLimitePrimeiroNaFaixa ? ` (${pct(x.pctLimitePrimeiroNaFaixa)})` : ''}.`);
  return criar('li', { 'data-cenario': papel }, criar('strong', {}, `${rotulo}: `), seloFaixa(x.pior), ` ${texto.join('')}`);
}

/** Aviso de que a verificação da LRF ou do calendário não pôde ser calculada (o resto do resultado não é afetado). */
function avisoNaoCalculado(res) {
  const msgs = [];
  if (lrfNaoCalculada(res)) msgs.push(...(res.lrf.avisos ?? []).filter((a) => a.codigo === 'LRF_NAO_CALCULADA').map((a) => a.mensagem));
  if (calendarioNaoCalculado(res)) msgs.push(...(res.calendario.avisos ?? []).filter((a) => a.codigo === 'CALENDARIO_NAO_CALCULADO').map((a) => a.mensagem));
  return msgs.length ? criar('div', { class: 'faixa faixa-aviso', id: 'lrf-nao-calculada' }, criar('span', { 'aria-hidden': 'true' }, '▲'), criar('div', { class: 'faixa-texto' }, msgs.map((m) => criar('p', {}, m)),
    criar('p', {}, 'Corrija em ', linkRota('Configurações', '#/configuracoes'), '. Os demais resultados do estudo não foram afetados.'))) : null;
}

/**
 * Base de comparação da "proposta" na LRF (PR 3 da etapa 7, #34; regras 21.7): "primeira proposta de cada carreira" (padrão) ou um dos
 * pacotes do estudo. O Editor troca (grava `lrf.pacote` no estudo e o resultado é recalculado); o Leitor só vê qual base foi usada.
 * Só mostra o seletor quando o estudo tem pacote; sem pacote, só diz qual é a base.
 */
export function seletorBaseLrf(res) {
  const l = res.lrf;
  const pacotes = estado.estudo?.estudo?.pacotes ?? [];
  const usada = l?.comparacao?.tipo === 'pacote' ? `o pacote "${l.comparacao.pacoteNome}"` : 'a primeira proposta de cada carreira';
  if (!pacotes.length || !podeEditar()) {
    return criar('div', { class: 'lrf-base' }, criar('p', { class: 'small', id: 'lrf-base-usada' }, `Proposta usada no limite: ${usada}.`),
      !pacotes.length && podeEditar() ? criar('p', { class: 'small muted' }, 'Para usar um pacote no lugar, crie-o em Análises, aba Pacotes.') : null);
  }
  const atual = estado.estudo.estudo.lrf?.pacote ?? '';
  const c = campo({ rotulo: 'Proposta usada no limite da LRF', ajuda: 'O cenário atual entra sempre. Padrão: a primeira proposta de cada carreira; ou escolha um pacote para comparar com ele.', tipo: 'selecao', valor: pacotes.some((p) => p.id === atual) ? atual : '', opcoes: [{ valor: '', texto: 'Primeira proposta (padrão)' }, ...pacotes.map((p) => ({ valor: p.id, texto: `Pacote: ${p.nome}` }))],
    aoMudar: (v) => { trocarBaseLrf(v || null); anunciar(`Proposta usada no limite da LRF: ${v ? `pacote ${pacotes.find((p) => p.id === v)?.nome ?? ''}` : 'primeira proposta de cada carreira'}. Resultado recalculado.`); avisarSelecao(); } });
  c.entrada.setAttribute('data-lrf-base', '');
  return criar('div', { class: 'lrf-base' }, c.no);
}

function situacaoCalendario(cal, id) {
  if (cal.naoCalculado) return null;
  if (cal.situacao === 'confirmado') return criar('p', { class: 'small', id }, `Datas do calendário confirmadas pelo usuário em ${dataBr(cal.confirmadoEm)}.`);
  return criar('p', { class: 'small', id }, selo(cal.situacao === 'vazio' ? 'Sem datas' : 'Datas não confirmadas', 'aviso'),
    cal.situacao === 'vazio' ? ' O calendário não tem datas.' : ' As datas são sugestões: os avisos de calendário só aparecem depois da confirmação, em Configurações.');
}

const nomeLimite = (l) => `${nomePoder(l.poder) ? `${nomePoder(l.poder)}: limite` : 'Limite'} de ${l.limite?.pct ? pct(l.limite.pct) : '-'} da RCL${l.limite?.origem === 'padrao' ? ' (padrão da LRF)' : ' (informado)'}`;

/** Cartão do Painel: faixa do pior quadrimestre de cada cenário, maior valor com o mês, e os avisos mais graves. Vazio se não há LRF nem calendário. */
export function cartaoLrfPainel(res) {
  if (!temLrf(res) && !temCalendario(res)) return document.createDocumentFragment();
  const l = res.lrf;
  const cal = res.calendario;
  const corpo = [];
  const nc = avisoNaoCalculado(res);
  if (nc) corpo.push(nc);
  if (l && !l.naoCalculada) {
    const r = l.resumo ?? {};
    if (r.semDados) corpo.push(criar('p', { id: 'lrf-sem-dados' }, selo('n/d', 'neutro'), ' Nenhum quadrimestre pôde ser calculado: faltam 12 meses calculados ou a despesa da linha de base.'));
    else {
      corpo.push(criar('ul', { class: 'lista-sem-marcador', id: 'lrf-resumo-cenarios' }, linhaCenarioResumo(r, 'Cenário atual', 'atual'), linhaCenarioResumo(r, 'Proposta', 'proposta')));
      if (r.mudaDeFaixa) corpo.push(criar('p', { class: 'small', id: 'lrf-muda-faixa' }, selo('A proposta muda a faixa', 'aviso'), ' A faixa da proposta é diferente da do cenário atual.'));
    }
    if (l.base) corpo.push(criar('p', { class: 'small muted' }, `Linha de base em ${mesCurto(l.base.mes)}: ${l.base.dtp === null ? 'n/d (sem a despesa informada)' : `${pct(l.base.pctLimite)} do limite`}.`));
  }
  if (cal) { const sit = situacaoCalendario(cal, 'cal-situacao'); if (sit) corpo.push(sit); }
  if (l && !l.naoCalculada) corpo.push(seletorBaseLrf(res));
  const alertas = todosAlertas(res);
  const grupos = agruparAlertas(alertas);
  corpo.push(criar('h3', { class: 'titulo-pequeno' }, 'Avisos da LRF e do calendário'),
    listaAlertas(alertas, { id: 'lrf-alertas-painel', vazio: 'Nenhum aviso da LRF nem do calendário.', max: 4 }));
  if (grupos.length > 4 || alertas.length > grupos.length) corpo.push(criar('p', { class: 'small muted', id: 'lrf-mais-alertas' }, `${grupos.length} ${grupos.length === 1 ? 'tipo de aviso' : 'tipos de aviso'} no total, com o primeiro mês de cada um. `, linkRota('Ver todos em Cenários', '#/cenarios')));
  if (l && !l.naoCalculada) corpo.push(criar('p', { class: 'small muted' }, `${nomeLimite(l)}. Despesa com ativos e inativos, nos quadrimestres. ${FRASE_LRF}`));
  else corpo.push(criar('p', { class: 'small muted' }, FRASE_LRF));
  return criar('section', { class: 'cartao cartao-v2', id: 'cartao-lrf-painel', 'aria-labelledby': 'h-lrf-painel' },
    criar('div', { class: 'cartao-titulo' }, criar('h2', { id: 'h-lrf-painel' }, l ? 'Limites da LRF' : 'Calendário de mandato e eleições'),
      l && !l.naoCalculada && !l.resumo?.semDados ? seloFaixa(piorFaixa(l.resumo)) : null), corpo);
}

/**
 * Conta escrita da despesa total com pessoal de um quadrimestre e cenário (Memória de Cálculo da LRF, regras 21.5): RCL, ativos e inativos
 * por carreira, ajuste de competência, DTP, limite e faixa, com a conferência "fecha ao centavo". A conta é refeita pelo motor a partir
 * das séries do resultado (o `bruto`, sem a visão dos inativos da tela). Nomes de carreira no lugar dos ids (revisão de QA, D3).
 */
export function abrirContaLrf(res, indice, papel) {
  const bruto = res.bruto ?? res;
  let c;
  try { c = contaLrf(bruto, indice, papel); } catch (e) {
    abrirDialogo({ titulo: 'Memória de Cálculo da LRF', corpo: criar('p', {}, e?.erros?.[0]?.mensagem ?? e?.mensagem ?? 'Não foi possível montar a conta.'), acoes: [{ texto: 'Fechar', variante: 'prim' }] });
    return;
  }
  const linhas = c.passos.map((p) => [humanizarConta(p.nome, estado.estudo), humanizarConta(p.conta, estado.estudo)]);
  const fecha = c.fecha === null ? null : c.fecha
    ? criar('p', { id: 'lrf-conta-fecha' }, selo('Fecha com o total', 'ok'), ' A soma refeita a partir das séries do resultado é igual à despesa mostrada: R$ 0,00 de diferença.')
    : criar('p', { id: 'lrf-conta-fecha' }, selo('Não fecha', 'erro'), ' A soma refeita difere da despesa mostrada. Não use este número.');
  abrirDialogo({
    titulo: c.titulo, largo: true,
    corpo: criar('div', { id: 'lrf-conta' }, tabela({ legenda: 'Conta da despesa total com pessoal', legendaVisivel: false, colunas: [{ texto: 'Passo' }, { texto: 'Conta' }], linhas, lista: true }), fecha,
      criar('p', { class: 'small muted' }, FRASE_LRF)),
    acoes: [{ texto: 'Fechar', variante: 'prim' }],
  });
}

/** Despesa e % do limite, com o botão que abre a conta escrita logo abaixo (não dobra a linha da tabela). */
function celulaDespesa(res, q, iq, papel, rotulo) {
  const x = q.cenarios[papel];
  const b = botao('Ver a conta', { variante: 'fant', atributos: { 'data-conta-lrf': `${iq}-${papel}`, 'aria-haspopup': 'dialog', 'aria-label': `Ver a conta da despesa, ${rotuloQuadrimestre(q)}, ${rotulo}` } });
  b.addEventListener('click', () => abrirContaLrf(res, iq, papel));
  return criar('span', { class: 'valor-e-pct' }, seloFaixa(x.faixa), ' ', valor(x.dtp), criar('span', { class: 'small muted' }, ` · ${pct(x.pctLimite)} do limite`), b);
}

/** Bloco de Cenários: tabela por quadrimestre (atual e proposta), premissas da RCL, avisos agrupados e avisos do cálculo. Vazio sem LRF nem calendário. */
export function blocoLrfCenarios(res) {
  if (!temLrf(res) && !temCalendario(res)) return document.createDocumentFragment();
  const l = res.lrf;
  const partes = [legenda()];
  const nc = avisoNaoCalculado(res);
  if (nc) partes.push(nc);
  if (l && !l.naoCalculada) partes.push(seletorBaseLrf(res));
  if (l && !l.naoCalculada) {
    const comProposta = Boolean(res.carreiras?.some((c) => c.cenarios.some((x) => x.papel === 'proposta')));
    const colunas = [{ texto: 'Quadrimestre' }, { texto: 'RCL e limite' }, { texto: 'Cenário atual' },
      ...(comProposta ? [{ texto: 'Proposta' }, { texto: 'Margem até o prudencial', num: true }] : [])];
    const linhas = l.quadrimestres.map((q, iq) => {
      if (q.nd) return { celulas: [rotuloQuadrimestre(q), ...colunas.slice(1).map((c, i) => (i === 0 ? TEXTO_ND : 'n/d'))] };
      const p = q.cenarios.proposta;
      const compl = textoCompletadoPelaBase(q);
      return [criar('span', {}, rotuloQuadrimestre(q), compl ? criar('span', { class: 'small', 'data-completado-base': '' }, ' ', selo('completado com a linha de base', 'aviso'), ` ${q.mesesCalculados} + ${q.mesesDaBase} meses`) : null),
        criar('span', { class: 'valor-e-pct' }, `RCL ${valor(q.rcl.centavos)} `, criar('span', { class: 'small muted', 'data-origem-rcl': q.rcl.origem }, `(${rotuloOrigemRcl(q.rcl.origem)})`), criar('span', {}, `Limite ${valor(q.limite)}`)),
        celulaDespesa(res, q, iq, 'atual', 'cenário atual'),
        ...(comProposta ? [celulaDespesa(res, q, iq, 'proposta', 'proposta'), valor(p.margemPrudencial)] : [])];
    });
    partes.push(criar('p', { class: 'small' }, `Despesa total com pessoal = ativos + inativos (sempre) − proventos não computados − deduções + outras despesas do Poder${l.somenteEstudo ? ' (sem valor informado: só o estudo)' : ''}. ${nomeLimite(l)}; ${l.limite?.baseLegal ?? ''} `, selo('a conferir', 'aviso')),
      tabela({ legenda: 'Despesa total com pessoal por quadrimestre (R$), com a faixa da LRF', colunas, linhas, lista: true, classe: 'tabela-lrf' }));
    for (const q of l.quadrimestres.filter((x) => !x.nd)) for (const c of ['atual', 'proposta']) if (q.cenarios[c].excesso > 0) {
      partes.push(criar('p', { class: 'small', 'data-excesso': '' }, `${rotuloQuadrimestre(q)}, ${nomeCenarioLrf(c)}: excesso de ${valor(q.cenarios[c].excesso)}. O art. 23 manda eliminá-lo nos dois quadrimestres seguintes, sendo pelo menos um terço (${valor(q.cenarios[c].minimoPrimeiroQuadrimestre)}) no primeiro `, selo('a conferir', 'aviso')));
    }
    const origens = l.quadrimestres.find((q) => !q.nd)?.rcl;
    if (l.rotuloRcl || origens) partes.push(criar('p', { class: 'small muted', id: 'lrf-nota-rcl' }, `RCL: ${l.rotuloRcl ?? ''}. Onde não há o valor do RGF, a RCL de abril e agosto é estimada, ponderada pelos meses de cada exercício (premissa).`));
    if (l.quadrimestres.some((q) => q.completadoPelaBase)) partes.push(criar('p', { class: 'small', id: 'lrf-nota-base' }, selo('Premissa', 'info'), ' Quadrimestre completado com a linha de base: os meses anteriores ao primeiro mês calculado valem a despesa da base dividida por 12, já líquida (hipótese, sem sazonalidade).'));
  }
  partes.push(criar('h3', {}, 'Avisos da LRF e do calendário'), listaAlertas(todosAlertas(res), { id: 'lrf-alertas-cenarios', vazio: 'Nenhum aviso da LRF nem do calendário.' }));
  const cal = res.calendario;
  if (cal && cal.situacao !== 'confirmado' && !cal.naoCalculado) {
    partes.push(criar('p', { class: 'small', id: 'cal-aviso-cenarios' }, selo(cal.situacao === 'vazio' ? 'Sem datas' : 'Datas não confirmadas', 'aviso'),
      cal.situacao === 'vazio' ? ' O calendário não tem datas.' : ' As datas do calendário são sugestões. Confirme-as em Configurações para ver os avisos de calendário.'));
  }
  // avisos do cálculo: os "não calculado" já aparecem na faixa acima; mensagens iguais de meses diferentes viram uma só
  const avisos = avisosLrf(res).filter((a) => !/NAO_CALCULAD/.test(a.codigo));
  if (avisos.length) partes.push(criar('ul', { class: 'lista-avisos', id: 'lrf-avisos' }, avisos.map((a) => criar('li', { 'data-codigo': a.codigo }, a.mensagem))));
  partes.push(criar('p', { class: 'small muted' }, FRASE_LRF));
  return criar('section', { class: 'cartao cartao-v2', id: 'bloco-lrf', 'aria-labelledby': 'h-bloco-lrf' },
    criar('div', { class: 'cartao-titulo' }, criar('h2', { id: 'h-bloco-lrf' }, l ? 'Limites da LRF e calendário' : 'Calendário de mandato e eleições'), l && !l.naoCalculada && !l.resumo?.semDados ? seloFaixa(piorFaixa(l.resumo)) : null), partes);
}
