// Modo reunião completo (#493, etapa R, parte 2; prototypes/v2-prototipo/reuniao.html): uma região de tela cheia, só leitura, com
// quatro telas (Resumo, Composição, Mensal e Premissas), navegação Anterior e Próxima (e setas do teclado), seletor de cenário,
// Memória de Cálculo e Exportar sempre à mão e Esc para sair. Os números vêm do mesmo resultado das demais telas (nada é recalculado
// aqui): todo valor continua abrindo a Memória de Cálculo. O estado "ligado" é o de reuniao.js (classe `modo-reuniao` no <html>).
import { kDoEstudo } from '../motor/protecao.js';
import { NOME_COMP_INATIVOS, componentesAnuais } from '../exportacao/graficos.js';
import { COMP_VANTAGENS, NOME_MEMORIA } from '../exportacao/memoria-dados.js';
import { botao, campo, selo, seloTipo } from './componentes.js';
import { anexar, criar, esvaziar, linkRota } from './dom.js';
import { assinar, estado, estudoAberto } from './estado.js';
import { percentual, reais } from './formatar.js';
import { icone } from './icones.js';
import { abrirJanelaExportar } from './janela-exportar.js';
import { abrirPainel, valoresMemoria } from './memoria-painel.js';
import { assinarReuniao, definirReuniao, emReuniao } from './reuniao.js';
import { assinarSelecao, escolher, normalizarSelecao, sel } from './selecao.js';
import { carreirasSemBase, prepararResultado } from './telas/calculo-ui.js';
import { temBlocoAParte } from './inativos.js';
import { premissasInativosResumo, premissasLrfResumo } from '../exportacao/premissas-etapa6.js';
import { avisoCarreirasPequenas, blocoInativosAParte, decomposicaoInativos, campoCarreira, comSinal, dadosDoCenario, fraseDoImpacto, soma, tabelaResumo, avisoPeriodo, marcaCenario } from './telas/resultado-v2.js';
import { porExercicio, relativo } from '../motor/agregacoes.js';
import { periodoDoResultado, somando, textoPeriodo } from './periodo.js';

/** Telas do palco, na ordem: "Carreiras" (comparação) só aparece com 2 ou mais carreiras no estudo. */
export function telasDaReuniao(nCarreiras) {
  return [
    { id: 'resumo', titulo: 'Resumo' },
    { id: 'composicao', titulo: 'Composição' },
    { id: 'mensal', titulo: 'Mensal' },
    ...(nCarreiras >= 2 ? [{ id: 'carreiras', titulo: 'Carreiras' }] : []),
    { id: 'premissas', titulo: 'Premissas' },
  ];
}

const COMPONENTES = [
  { chave: 'vv', comp: COMP_VANTAGENS, nome: 'Vencimentos e vantagens' },
  { chave: 'd13', comp: 'decimo_terceiro', nome: '13º salário' },
  { chave: 'fer', comp: 'terco_ferias', nome: '1/3 de férias' },
  { chave: 'enc', comp: 'encargos', nome: 'Encargos' },
];
const MES_CURTO = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const pct1 = (parte, todo) => (todo ? Math.round((parte * 1000) / todo) / 10 : 0);
const pctTexto = (n) => `${n.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;
const milTexto = (centavos) => (centavos / 100000).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const larguraMax = (el, nome, p) => el.style.setProperty(nome, `${Math.max(0, Math.min(100, p))}%`); // CSSOM: permitido pela CSP (style-src 'self')

/** Liga o Modo reunião: abre e fecha o palco quando o estado de reuniao.js muda, e trata as setas e o Esc. */
export function iniciarPalcoReuniao(raiz = document) {
  let palco = null;
  let atual = 0;
  let exercicio = null; // índice do exercício escolhido nas telas Composição e Mensal
  let seq = 0;
  let res = null;
  let pararSelecao = () => {};
  let pararEstado = () => {};
  let partes = null;
  let focoPendente = false; // o foco vai ao palco no primeiro desenho que terminar (um desenho em curso pode ser trocado por outro)
  let telasAtivas = telasDaReuniao(1);

  const cenarioDoResultado = (d) => d.proposta ?? d.atual;
  const alvoConsolidado = (d) => ({ cen: cenarioDoResultado(d).id, carr: d.carreira.id, ex: null, comp: 'total' });

  function abrir() {
    if (palco || !estudoAberto()) return;
    telasAtivas = telasDaReuniao(estado.estudo.carreiras.length);
    atual = 0;
    exercicio = null;
    res = null;
    const marca = criar('h1', { class: 'reuniao-marca', id: 'reuniao-titulo' }, 'Modo reunião');
    const grupoCenario = criar('div', { class: 'reuniao-cenario' });
    const bMemoria = botao('', { variante: 'fant', desabilitado: true, atributos: { id: 'btn-reuniao-memoria', 'aria-haspopup': 'dialog', 'aria-label': NOME_MEMORIA } });
    bMemoria.append(icone('calc', true), criar('span', { class: 'texto-longo' }, NOME_MEMORIA), criar('span', { class: 'texto-curto' }, 'Memória'));
    bMemoria.addEventListener('click', () => { if (res) abrirPainel(res, alvoConsolidado(dadosDoCenario(res)), bMemoria); });
    const bExportar = botao('', { variante: 'fant', atributos: { id: 'btn-reuniao-exportar', 'aria-haspopup': 'dialog', 'aria-label': 'Exportar' } });
    bExportar.append(icone('exportar', true), criar('span', { class: 'texto-rot' }, 'Exportar'));
    bExportar.addEventListener('click', () => abrirJanelaExportar());
    const bSair = botao('', { variante: 'prim', atributos: { id: 'btn-sair-reuniao', 'aria-label': 'Sair da reunião' } });
    bSair.append(icone('fechar', true), criar('span', { class: 'texto-longo' }, 'Sair da reunião'), criar('span', { class: 'texto-curto' }, 'Sair'));
    bSair.addEventListener('click', () => definirReuniao(false));
    const barra = criar('header', { class: 'reuniao-barra' }, marca, seloTipo(estado.estudo.tipo_dados), grupoCenario,
      criar('span', { class: 'barra-espaco' }), bMemoria, bExportar, bSair);

    const aviso = criar('p', { class: 'so-leitor', role: 'status', 'aria-live': 'polite', id: 'reuniao-anuncio' });
    const resultadoExportar = criar('div', { class: 'reuniao-aviso', id: 'reuniao-aviso', role: 'status' }); // resultado da exportação feita dentro da reunião
    const telas = criar('div', { class: 'reuniao-telas' });
    const bAnt = botao('', { variante: 'fant', atributos: { id: 'reuniao-anterior', 'aria-label': 'Anterior' } });
    bAnt.append(icone('voltar', true), criar('span', { class: 'texto-rot' }, 'Anterior'));
    const bProx = botao('', { variante: 'fant', atributos: { id: 'reuniao-proxima', 'aria-label': 'Próxima' } });
    bProx.append(criar('span', { class: 'texto-rot' }, 'Próxima'), icone('seta', true));
    const lista = criar('ol', {}, telasAtivas.map((t, i) => {
      const b = criar('button', { type: 'button', 'data-ir-tela': String(i), 'data-n': String(i + 1) }, t.titulo);
      b.addEventListener('click', () => ir(i));
      return criar('li', {}, b);
    }));
    bAnt.addEventListener('click', () => ir(atual - 1));
    bProx.addEventListener('click', () => ir(atual + 1));
    const nav = criar('nav', { class: 'reuniao-nav', 'aria-label': 'Telas da reunião' }, bAnt, lista, bProx);
    const principal = criar('main', { class: 'reuniao-palco', id: 'reuniao-palco', tabindex: '-1' }, telas);

    palco = criar('div', { class: 'reuniao', id: 'reuniao', role: 'region', 'aria-labelledby': 'reuniao-titulo' }, barra, principal, resultadoExportar, nav, aviso);
    partes = { grupoCenario, bMemoria, telas, bAnt, bProx, lista, aviso, principal, marca };
    raiz.body.append(palco);
    desenharCenario();
    pararSelecao = assinarSelecao(() => { if (palco) { desenharCenario(); desenharTelas(); } });
    pararEstado = assinar((tipo) => { if (tipo === 'resultado' && palco && !res) desenharTelas(); });
    focoPendente = true;
    desenharTelas();
  }

  function fechar() {
    if (!palco) return;
    seq++;
    pararSelecao();
    pararEstado();
    const tinhaFoco = palco.contains(raiz.activeElement);
    palco.remove();
    palco = null;
    partes = null;
    res = null;
    // O foco volta ao botão "Modo reunião" da barra do estudo (quando houver), senão ao título da tela.
    if (tinhaFoco || raiz.activeElement === raiz.body) queueMicrotask(() => (raiz.getElementById('btn-modo-reuniao') ?? raiz.querySelector('.titulo-tela'))?.focus());
  }

  /** Seletor de cenário (e de carreira, com 2 ou mais) da carreira ativa: o mesmo estado das demais telas. */
  function desenharCenario() {
    const foco = partes.grupoCenario.contains(raiz.activeElement) ? raiz.activeElement : null;
    const chave = foco?.dataset?.cenarioIndice !== undefined ? `[data-cenario-indice="${foco.dataset.cenarioIndice}"]` : foco?.matches?.('select') ? 'select' : null;
    esvaziar(partes.grupoCenario);
    normalizarSelecao();
    const carreiraCampo = campoCarreira({ redesenha: false });
    const car = estado.estudo.carreiras[sel.a];
    const seg = criar('div', { class: 'seg', role: 'group', 'aria-label': 'Cenário' }, car.cenarios.map((c, i) => {
      const ativo = i === sel.b;
      const b = criar('button', { type: 'button', class: 'seg-item', 'aria-current': ativo ? 'true' : null, 'data-cenario-indice': String(i) },
        ativo ? icone('ok', true) : null, criar('span', { class: 'seg-marca' }, marcaCenario(i)), c.papel === 'atual' ? 'Atual' : c.nome);
      if (c.papel === 'atual') b.setAttribute('aria-label', ativo ? 'Atual (cenário escolhido)' : 'Atual');
      b.addEventListener('click', () => escolher(sel.a, i));
      return b;
    }));
    anexar(partes.grupoCenario, carreiraCampo, seg);
    if (chave) partes.grupoCenario.querySelector(chave)?.focus();
  }

  async function desenharTelas() {
    const meu = ++seq;
    const { telas } = partes;
    esvaziar(telas);
    partes.bMemoria.disabled = true;
    res = null;
    const carregando = criar('div', {});
    telas.append(carregando);
    if (carreirasSemBase().length || !estado.validacao.ok) {
      const r = await prepararResultado(carregando, () => desenharTelas());
      if (meu === seq) { focoPendente = false; partes.principal.focus(); }
      return r;
    }
    const dados = await prepararResultado(carregando, () => desenharTelas());
    if (!palco || meu !== seq) return null;
    if (!dados) return null; // a própria prepararResultado mostrou o motivo (erro, cancelado)
    res = dados;
    normalizarSelecao();
    esvaziar(telas);
    const d = dadosDoCenario(res);
    if (exercicio === null || exercicio >= res.exercicios.length) exercicio = res.exercicios.length - 1;
    const mem = valoresMemoria(res);
    const fabrica = { resumo: () => telaResumo(res, d, mem), composicao: () => telaComposicao(res, d, mem),
      mensal: () => telaMensal(res, d, mem), carreiras: () => telaCarreiras(res, mem), premissas: () => telaPremissas(res, d) };
    telasAtivas.forEach((t, i) => {
      const no = fabrica[t.id]();
      no.dataset.tela = String(i);
      no.setAttribute('aria-labelledby', `reuniao-t${i}`);
      no.querySelector(':scope > h2').id = `reuniao-t${i}`;
      no.hidden = i !== atual;
      telas.append(no);
    });
    partes.bMemoria.disabled = false;
    atualizarNav();
    if (focoPendente) { focoPendente = false; partes.principal.focus(); }
    return dados;
  }

  function atualizarNav() {
    if (!partes) return;
    const { bAnt, bProx, lista } = partes;
    const fim = telasAtivas.length - 1;
    const tinha = raiz.activeElement;
    bAnt.disabled = atual === 0;
    bProx.disabled = atual === fim;
    lista.querySelectorAll('button').forEach((b) => { if (Number(b.dataset.irTela) === atual) b.setAttribute('aria-current', 'step'); else b.removeAttribute('aria-current'); });
    // um botão que fica desabilitado não pode ficar com o foco: ele passa para o outro lado
    if ((tinha === bAnt && bAnt.disabled) || (tinha === bProx && bProx.disabled)) (tinha === bAnt ? bProx : bAnt).focus();
  }

  function ir(n) {
    if (!partes) return;
    const novo = Math.max(0, Math.min(telasAtivas.length - 1, n));
    if (novo === atual) return;
    atual = novo;
    [...partes.telas.querySelectorAll('[data-tela]')].forEach((t) => { t.hidden = Number(t.dataset.tela) !== atual; });
    atualizarNav();
    partes.aviso.textContent = `Tela ${atual + 1} de ${telasAtivas.length}: ${telasAtivas[atual].titulo}`;
    partes.principal.scrollTop = 0;
  }

  // o índice e o id do título são atribuídos em desenharTelas, conforme a posição da tela na ordem ativa
  const secaoTela = (_indice, titulo, ...filhos) => criar('section', { class: 'reuniao-tela' }, criar('h2', {}, titulo), ...filhos);

  /** Seletor "Exercício" das telas Composição e Mensal (compartilhado: trocar numa tela vale para a outra). */
  function seletorExercicio(rotuloTela) {
    const c = campo({
      rotulo: 'Exercício', tipo: 'selecao', valor: String(exercicio), classe: 'campo-curto',
      opcoes: res.exercicios.map((e, i) => ({ valor: String(i), texto: String(e.ano) })),
      aoMudar: (v) => { exercicio = Number(v); desenharTelas().then(() => partes?.telas.querySelector(`[data-seletor-exercicio="${rotuloTela}"]`)?.focus()); },
    });
    c.entrada.setAttribute('data-seletor-exercicio', rotuloTela);
    return c.no;
  }

  /** Impacto ano a ano, como a reunião da v1 mostrava: mesmas colunas de Painel e Cenários, com a Memória de Cálculo em cada valor. */
  /** Subtítulo "Ativos" que separa os dois blocos do Resumo na conta à parte; fragmento vazio nos demais casos. */
  function rotuloSecao(r, texto) {
    return temBlocoAParte(r) ? criar('h3', { class: 'reuniao-sub' }, texto) : document.createDocumentFragment();
  }
  /** Nota das telas de composição e mensal: na conta à parte, o total e as barras são só dos ativos. */
  function notaSoAtivos(r) {
    return temBlocoAParte(r) ? criar('p', { class: 'small muted', 'data-so-ativos': '' }, 'Só ativos. Inativos e pensionistas estão à parte (tela Resumo).') : document.createDocumentFragment();
  }

  function tabelaAnual(r, d, mem) {
    return criar('div', { class: 'reuniao-tabela reuniao-anual' }, tabelaResumo(r, d, mem, {
      legenda: d.proposta ? 'Custo por exercício: cenário atual, proposta, impacto e percentual' : 'Custo por exercício do cenário atual' }));
  }

  function telaResumo(r, d, mem) {
    const carr = d.carreira.id;
    const periodo = textoPeriodo(periodoDoResultado(r));
    const kpi = (rotulo, conteudo) => criar('div', { class: 'kpi' }, criar('span', { class: 'kpi-rotulo' }, rotulo), criar('span', { class: 'kpi-valor' }, conteudo));
    if (d.proposta) {
      // o de maior valor absoluto: numa proposta mais barata, é a maior redução
      const iMax = d.imp.reduce((m, x, i) => (Math.abs(x) > Math.abs(d.imp[m]) ? i : m), 0);
      const anoMax = r.exercicios[iMax].ano;
      return secaoTela(0, 'Resumo',
        avisoPeriodo({ focoDepois: '#reuniao-palco' }),
        criar('p', { class: 'reuniao-lead' }, `Impacto acumulado da ${d.proposta.nome}${d.inicioVigencia ? `, vigência ${d.inicioVigencia}` : ''}`),
        criar('p', { class: 'reuniao-grande', id: 'reuniao-impacto' }, mem(comSinal(d.impTotal), { medida: 'impacto', cen: d.proposta.id, carr, ex: null }),
          criar('span', { class: 'reuniao-grande-pct' }, ' (', mem(percentual(d.pctTotal), { medida: 'pct', cen: d.proposta.id, carr, ex: null }), ')')),
        criar('p', { class: 'reuniao-frase' }, fraseDoImpacto(d, r)),
        decomposicaoInativos(d, 'reuniao-frase', null),
        avisoCarreirasPequenas(carr),
        criar('div', { class: 'reuniao-kpis' },
          kpi([marcaCenario(d.atual.estilo), `Cenário atual, ${periodo}`], mem(reais(d.totalAtual), { cen: d.atual.id, carr, ex: null, comp: 'total' })),
          kpi([marcaCenario(d.proposta.estilo), `${d.proposta.nome}, ${periodo}`], mem(reais(d.totalProp), { cen: d.proposta.id, carr, ex: null, comp: 'total' })),
          kpi(d.imp[iMax] < 0 ? 'Maior redução' : 'Maior impacto', [`${anoMax} · `, mem(comSinal(d.imp[iMax]), { medida: 'impacto', cen: d.proposta.id, carr, ex: anoMax })])),
        rotuloSecao(r, 'Ativos'), tabelaAnual(r, d, mem), blocoInativosAParte(r, d, mem, { id: 'bloco-inativos-a-parte-reuniao' }));
    }
    const iMax = d.exAtual.reduce((m, x, i) => (x > d.exAtual[m] ? i : m), 0);
    const n = r.exercicios.length;
    const primeira = d.carreira.cenarios.findIndex((c) => c.papel === 'proposta');
    return secaoTela(0, 'Resumo',
      avisoPeriodo({ focoDepois: '#reuniao-palco' }),
      criar('p', { class: 'reuniao-lead' }, `Cenário atual, ${somando(r)}`),
      criar('p', { class: 'reuniao-grande', id: 'reuniao-custo' }, mem(reais(d.totalAtual), { cen: d.atual.id, carr, ex: null, comp: 'total' })),
      criar('p', { class: 'reuniao-frase' }, `Custo do estudo em ${r.meses.length} meses, de ${r.meses[0]} a ${r.meses[r.meses.length - 1]}.${primeira < 0 ? ' Esta carreira ainda não tem proposta.' : ''}`),
      primeira < 0 ? null : criar('p', {}, botao(`Ver o impacto da ${d.carreira.cenarios[primeira].nome}`, {
        variante: 'prim', atributos: { id: 'btn-reuniao-ver-proposta' },
        aoClicar: () => { escolher(sel.a, primeira); partes?.principal.focus(); },
      })),
      decomposicaoInativos(d, 'reuniao-frase', null),
      avisoCarreirasPequenas(carr),
      criar('div', { class: 'reuniao-kpis' },
        kpi('Exercícios', `${r.exercicios[0].ano} a ${r.exercicios[n - 1].ano}`),
        kpi('Maior custo', [`${r.exercicios[iMax].ano} · `, mem(reais(d.exAtual[iMax]), { cen: d.atual.id, carr, ex: r.exercicios[iMax].ano, comp: 'total' })]),
        kpi('Avisos do cálculo', String((r.avisos ?? []).length))),
      rotuloSecao(r, 'Ativos'), tabelaAnual(r, d, mem), blocoInativosAParte(r, d, mem, { id: 'bloco-inativos-a-parte-reuniao' }));
  }

  function telaComposicao(r, d, mem) {
    const cen = cenarioDoResultado(d);
    const carr = d.carreira.id;
    const comp = componentesAnuais(r, cen);
    const ex = r.exercicios[exercicio];
    const tot = comp.tot[exercicio];
    // Cada linha é texto e botão (a Memória de Cálculo abre de cada valor); a barra é só desenho, escondida dos leitores de tela.
    const grafico = criar('ul', { class: 'reuniao-barras', 'aria-label': `Composição do custo de ${ex.ano}, por componente` },
      [...COMPONENTES, ...(comp.ina ? [{ chave: 'ina', comp: 'total', base: 'inativos', nome: NOME_COMP_INATIVOS }] : [])].map((c) => {
        const valor = comp[c.chave][exercicio];
        const trilho = criar('span', { class: 'barra-h-trilho', 'aria-hidden': 'true' }, criar('i', {}));
        larguraMax(trilho.firstChild, '--p', (valor * 100) / (tot || 1));
        return criar('li', { class: 'barra-h' }, criar('span', { class: 'barra-h-nome' }, c.nome), trilho,
          criar('strong', {}, mem(reais(valor), { cen: cen.id, carr, ex: ex.ano, comp: c.comp, ...(c.base ? { base: c.base } : {}) }), ` · ${pctTexto(pct1(valor, tot))}`));
      }));
    return secaoTela(1, `Composição do custo de ${ex.ano}`,
      notaSoAtivos(r),
      criar('div', { class: 'reuniao-linha' }, seletorExercicio('composicao'),
        criar('p', { class: 'muted' }, `${cen.papel === 'atual' ? 'Cenário atual' : cen.nome}. Total: `, mem(reais(tot), { cen: cen.id, carr, ex: ex.ano, comp: 'total' }))),
      grafico);
  }

  function telaMensal(r, d, mem) {
    const cen = cenarioDoResultado(d);
    const carr = d.carreira.id;
    const ex = r.exercicios[exercicio];
    const idx = [];
    for (let i = ex.inicio; i <= ex.fim; i++) idx.push(i);
    const valores = idx.map((i) => cen.mensal.total[i]);
    const maior = Math.max(1, ...valores);
    const rotulo = (i) => MES_CURTO[Number(r.meses[i].slice(5, 7)) - 1] ?? r.meses[i];
    const grade = criar('ol', { class: 'reuniao-meses', 'aria-label': `Custo de cada mês de ${ex.ano}, em reais` }, idx.map((i, k) => {
      const alvo = { cen: cen.id, carr, ex: ex.ano, mes: r.meses[i], comp: 'total' };
      const barra = criar('span', { class: 'mes-barra', 'aria-hidden': 'true' }, criar('i', {}));
      larguraMax(barra.firstChild, '--p', (valores[k] * 100) / maior);
      return criar('li', {}, criar('span', { class: 'mes-nome' }, rotulo(i), criar('span', { class: 'so-leitor' }, ` de ${ex.ano}`)), barra,
        criar('span', { class: 'mes-valor' },
          criar('span', { class: 'so-largo' }, mem(milTexto(valores[k]), alvo)),
          criar('span', { class: 'so-estreito' }, mem(reais(valores[k]), alvo))));
    }));
    return secaoTela(2, `Custo mês a mês em ${ex.ano}`,
      notaSoAtivos(r),
      criar('div', { class: 'reuniao-linha' }, seletorExercicio('mensal'),
        criar('p', { class: 'muted' }, `${cen.papel === 'atual' ? 'Cenário atual' : cen.nome}, em R$ mil no computador e em R$ no celular.`)),
      grade,
      criar('p', { class: 'small muted' }, 'Barras a partir de zero. A tabela mensal completa vem na exportação.'));
  }

  /** Comparação das carreiras do estudo (só com 2 ou mais): total do horizonte de cada uma, no cenário atual e na primeira proposta. */
  function telaCarreiras(r, mem) {
    const total = (cen) => soma(porExercicio(cen.mensal.total, r).map((x) => x.valor));
    const linhas = r.carreiras.map((c) => {
      const atual = c.cenarios.find((x) => x.papel === 'atual');
      const prop = c.cenarios.find((x) => x.papel === 'proposta') ?? null;
      const ta = total(atual);
      const tp = prop ? total(prop) : null;
      const nome = estado.estudo.carreiras.find((x) => x.id === c.id)?.nome ?? c.id;
      return { nome, ta, tp, imp: tp === null ? null : tp - ta, pct: tp === null ? null : relativo(tp - ta, ta), carr: c.id, atual, prop };
    });
    const comProp = linhas.filter((l) => l.tp !== null);
    const celula = (rotulo, conteudo) => criar('td', { class: 'n', 'data-rotulo': rotulo }, conteudo);
    const tr = (l) => criar('tr', {}, criar('th', { scope: 'row', 'data-rotulo': 'Carreira' }, l.nome),
      celula('Cenário atual', mem(reais(l.ta), { cen: l.atual.id, carr: l.carr, ex: null, comp: 'total' })),
      celula('Primeira proposta', l.tp === null ? '—' : mem(reais(l.tp), { cen: l.prop.id, carr: l.carr, ex: null, comp: 'total' })),
      celula('Impacto', l.imp === null ? '—' : mem(comSinal(l.imp), { medida: 'impacto', cen: l.prop.id, carr: l.carr, ex: null })),
      celula('%', l.pct === null ? '—' : mem(percentual(l.pct), { medida: 'pct', cen: l.prop.id, carr: l.carr, ex: null })));
    const sa = soma(linhas.map((l) => l.ta));
    const sp = comProp.length ? soma(linhas.map((l) => l.tp ?? l.ta)) : null; // carreira sem proposta entra com o cenário atual
    const total_ = criar('tr', { class: 'total' }, criar('th', { scope: 'row', 'data-rotulo': 'Carreira' }, 'Soma das carreiras'),
      celula('Cenário atual', reais(sa)), celula('Primeira proposta', sp === null ? '—' : reais(sp)),
      celula('Impacto', sp === null ? '—' : comSinal(sp - sa)), celula('%', sp === null ? '—' : percentual(relativo(sp - sa, sa))));
    const cab = ['Carreira', 'Cenário atual', 'Primeira proposta', 'Impacto', '%'].map((c, i) => criar('th', { scope: 'col', class: i > 0 ? 'n' : null }, c));
    return secaoTela(4, 'Comparação das carreiras',
      criar('p', { class: 'muted reuniao-legenda' }, `Custo de cada carreira, ${somando(r)}, de ${r.meses[0]} a ${r.meses[r.meses.length - 1]}, em R$. Carreira sem proposta entra na soma com o cenário atual.`),
      criar('div', { class: 'reuniao-tabela' }, criar('table', { class: 'tabela-resumo' },
        criar('caption', { class: 'so-leitor' }, 'Custo no horizonte por carreira: cenário atual, primeira proposta, impacto e percentual'),
        criar('thead', {}, criar('tr', {}, cab)), criar('tbody', {}, linhas.map(tr)), criar('tfoot', {}, total_))));
  }

  function telaPremissas(r, d) {
    const e = estado.estudo.estudo;
    const itens = [
      ['Posição da base', e.mes_posicao],
      ['Horizonte', `${r.meses.length} meses (${r.meses[0]} a ${r.meses[r.meses.length - 1]})`],
      ['13º salário e 1/3 de férias', 'Incluídos'],
      ['Encargos patronais', percentual(e.encargos_patronais)],
      ['Taxa de saída anual', Number(e.taxa_saida_anual) === 0 ? 'Desligada' : percentual(e.taxa_saida_anual)],
      [`Grupos com menos de ${kDoEstudo(estado.estudo)} pessoas`, 'Juntados nas saídas por linha; entram no total'],
      ['Arredondamento', 'Ao centavo, a cada passo'],
      ...premissasInativosResumo(estado.estudo).map((x) => [x.rotulo, x.valor]),
      ...premissasLrfResumo(estado.estudo, r).map((x) => [x.rotulo, x.valor]),
      ['Avisos do cálculo', String((r.avisos ?? []).length)],
    ];
    const bMem = botao('', { variante: 'prim', atributos: { id: 'btn-reuniao-premissas-memoria', 'aria-haspopup': 'dialog' } });
    bMem.append(icone('calc', true), `Abrir a ${NOME_MEMORIA}`);
    bMem.addEventListener('click', () => abrirPainel(r, alvoConsolidado(d), bMem));
    return secaoTela(3, 'Premissas',
      criar('dl', { class: 'reuniao-premissas' }, itens.map(([k, v]) => criar('div', {}, criar('dt', {}, k), criar('dd', {}, v)))),
      criar('p', { class: 'reuniao-rodape' }, 'Tipo de dados: ', e.tipo_dados === 'ficticio' || estado.estudo.tipo_dados === 'ficticio' ? selo('Dados fictícios', 'ficticio') : selo('Real anonimizado', 'real'),
        ' · Impressão digital: ', criar('code', {}, estado.impressao ?? '—')),
      criar('div', { class: 'acoes' }, bMem, linkRota('Ver todas as premissas e o método', '#/premissas', { class: 'btn btn-fant', id: 'link-reuniao-premissas' })));
  }

  // Teclado: setas trocam de tela; Esc sai. Nada acontece com uma janela aberta (painel da Memória, Exportar) nem em campos de formulário.
  raiz.addEventListener('keydown', (ev) => {
    if (!palco || ev.defaultPrevented || ev.altKey || ev.ctrlKey || ev.metaKey) return;
    if (raiz.querySelector('dialog[open]')) return;
    if (ev.key === 'Escape') { ev.preventDefault(); definirReuniao(false); return; }
    if (/^(INPUT|SELECT|TEXTAREA)$/.test(ev.target?.tagName ?? '')) return;
    if (ev.key === 'ArrowRight') { ev.preventDefault(); ir(atual + 1); } else if (ev.key === 'ArrowLeft') { ev.preventDefault(); ir(atual - 1); }
  });

  assinarReuniao((ligada) => { if (ligada) abrir(); else fechar(); });
  if (emReuniao()) abrir();
}
