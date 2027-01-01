// T5. Projeção da base e comparação proposta × atual (F3, F4; CA-07, CA-09 a CA-16): resumo, quatro visões com gráfico e
// tabela de valores exatos, parâmetros do estudo e duplicação de cenário. Os números vêm do motor e das agregações
// (motor/agregacoes.js): a tela só apresenta.
import { ligarGradeDeValores } from '../grade-teclado.js';
import { decomposicaoInativos } from './painel.js';
import { blocoInativosAParte } from './resultado-v2.js';
import { acumulado, impacto, janela12, porExercicio, relativo } from '../../motor/agregacoes.js';
import { abas, abrirDialogo, acoes, botao, campo, faixa, razao, secao, tabela } from '../componentes.js';
import { criar, esvaziar } from '../dom.js';
import { assinar, editar, estado, resultadoAtual } from '../estado.js';
import { FRASE_AVISO, milhoes, percentual, reais, rotuloExercicio } from '../formatar.js';
import { NOME_COMP_INATIVOS, componentesAnuais, dadosImpacto, specComponentes, specCusto, specImpacto, specMensal } from '../../exportacao/graficos.js';
import { COMP_VANTAGENS } from '../../exportacao/memoria-dados.js';
import { desenharGrafico } from '../graficos.js';
import { valoresMemoria } from '../memoria-painel.js';
import { MAX_PROPOSTAS, cenarioDuplicado } from '../modelo.js';
import { avisoCarreirasPequenas } from './resultado-v2.js';
import { prepararResultado } from './calculo-ui.js';
import { escolherAmbos } from '../selecao.js';
import { dialogoParametros } from './parametros-dialogo.js';

const pj = { estudo: null, a: 0, visao: 'custo', ocultos: new Set() };

const VISOES = [
  { id: 'custo', titulo: 'Custo por exercício' }, { id: 'impacto', titulo: 'Impacto incremental' },
  { id: 'componentes', titulo: 'Componentes' }, { id: 'mensal', titulo: 'Mensal e janelas de 12 meses' },
];

const MARCAS = ['marca-quadrado', 'marca-circulo', 'marca-triangulo', 'marca-losango'];

/** Estrutura de dados da carreira escolhida: cenários na ordem do estudo, com índice de estilo. */
function cenariosDe(res, carreiraId) {
  const car = res.carreiras.find((c) => c.id === carreiraId);
  const lista = car.cenarios.map((c, idx) => ({ ...c, estilo: idx }));
  return { atual: lista.find((c) => c.papel === 'atual'), propostas: lista.filter((c) => c.papel === 'proposta') };
}

const soma = (xs) => xs.reduce((s, x) => s + x, 0);

/** Meses com impacto no exercício de vigência da proposta. */
function mesesComImpacto(res, ex, proposta) {
  return res.meses.slice(ex.inicio, ex.fim + 1).filter((m) => m >= proposta.inicioVigencia).length;
}

export async function telaProjecao(container, ctx) {
  if (pj.estudo !== estado.estudo) Object.assign(pj, { estudo: estado.estudo, a: 0, visao: 'custo', ocultos: new Set() });
  const area = criar('div', { class: 'area-projecao' });
  container.append(area);
  let limparPainel = [];
  let parar = () => {};
  const limpaGraficos = () => { limparPainel.forEach((g) => g?.destruir?.()); limparPainel = []; };


  const desenhar = async () => {
    limpaGraficos();
    parar();
    parar = () => {};
    const res = await prepararResultado(area, desenhar);
    if (!res) return;
    esvaziar(area);
    desenharResultado(res);
  };

  function desenharResultado(res) {
    const estudo = estado.estudo;
    pj.a = Math.min(pj.a, estudo.carreiras.length - 1);
    const carreira = estudo.carreiras[pj.a];
    const { atual, propostas } = cenariosDe(res, carreira.id);
    const mem = valoresMemoria(res);
    /** Acumulado do impacto de um cenário do primeiro exercício até `ano`. */
    const acumuladoAte = (cen, ano) => ({ medida: 'impacto', cen, carr: carreira.id, exDe: res.exercicios[0].ano, exAte: ano });
    const bannerNo = criar('div');
    const topo = criar('div');
    const resumoNo = criar('div');
    const abasNo = criar('div');
    area.append(bannerNo, avisoCarreirasPequenas(), topo, resumoNo, abasNo);

    // ---- aviso de resultado desatualizado
    const atualizarBanner = () => {
      esvaziar(bannerNo);
      const r = resultadoAtual();
      if (r?.desatualizado) {
        bannerNo.append(faixa('aviso', criar('strong', {}, 'Os dados mudaram desde o último cálculo.'), ' ',
          botao('Recalcular', { variante: 'prim', aoClicar: () => desenhar(), atributos: { id: 'btn-recalcular' } })));
      }
    };
    parar = assinar((tipo) => { if (tipo === 'estudo') atualizarBanner(); });
    atualizarBanner();

    // ---- parâmetros do estudo
    const e = estudo.estudo;
    const vigencias = carreira.cenarios.filter((c) => c.papel === 'proposta').map((c) => `${c.nome}: ${c.inicio_vigencia}`);
    const linhaParametros = criar('p', { class: 'small muted', id: 'parametros-estudo' },
      `Posição da base: ${e.mes_posicao} · ${vigencias.length ? `vigência: ${vigencias.join('; ')}` : 'sem proposta'} · horizonte: ${e.exercicios} exercícios · encargos ${percentual(e.encargos_patronais)} · saída anual ${percentual(e.taxa_saida_anual)} · `,
      botao('Editar parâmetros', { grava: true, variante: 'link', aoClicar: () => dialogoParametros(desenhar), atributos: { id: 'btn-editar-parametros', class: 'btn btn-link editar-only' } }));

    // ---- cenários
    const seletor = criar('div', { class: 'chips', role: 'group', 'aria-label': 'Cenários exibidos' });
    const todos = [atual, ...propostas];
    for (const c of todos) {
      const ligado = c.papel === 'atual' || !pj.ocultos.has(c.id);
      const chip = criar('button', {
        type: 'button', class: `chip${ligado ? ' chip-ligado' : ''}`, 'aria-pressed': String(ligado), disabled: c.papel === 'atual',
        'data-cenario': c.id,
      }, criar('span', { class: `marca ${MARCAS[c.estilo]} serie-${c.estilo}`, 'aria-hidden': 'true' }), c.nome);
      chip.addEventListener('click', () => {
        if (pj.ocultos.has(c.id)) pj.ocultos.delete(c.id); else pj.ocultos.add(c.id);
        desenharResumoEVisao();
        chip.setAttribute('aria-pressed', String(!pj.ocultos.has(c.id)));
        chip.classList.toggle('chip-ligado', !pj.ocultos.has(c.id));
      });
      seletor.append(chip);
    }
    const nProp = propostas.length;
    const bDup = botao('Duplicar cenário', { grava: true,
      desabilitado: nProp >= MAX_PROPOSTAS, atributos: { id: 'btn-duplicar-projecao', class: 'btn btn-fant editar-only' },
      aoClicar: () => {
        const car = estado.estudo.carreiras[pj.a];
        const origem = [...car.cenarios].reverse().find((c) => c.papel === 'proposta') ?? car.cenarios.find((c) => c.papel === 'atual');
        const novo = cenarioDuplicado(estado.estudo, car, origem.id);
        if (!novo) return;
        editar((x) => { x.carreiras[pj.a].cenarios.push(novo); });
        escolherAmbos(pj.a, estado.estudo.carreiras[pj.a].cenarios.length - 1, 'estrutura');
        ctx.irPara('carreiras');
      },
    });
    if (estudo.carreiras.length > 1) {
      topo.append(campo({
        rotulo: 'Carreira', tipo: 'selecao', valor: String(pj.a), classe: 'campo-curto editar-only',
        opcoes: estudo.carreiras.map((c, i) => ({ valor: String(i), texto: c.nome })),
        aoMudar: (v) => { pj.a = Number(v); pj.ocultos = new Set(); desenhar(); },
      }).no);
    }
    topo.append(linhaParametros, seletor, acoes(bDup, nProp >= MAX_PROPOSTAS ? razao(bDup, `No máximo ${MAX_PROPOSTAS} propostas por carreira.`) : null));
    const dProj = { carreira, atual, proposta: propostas[0] ?? null };
    for (const no of [decomposicaoInativos(dProj, 'small'), blocoInativosAParte(res, dProj, mem, { id: 'bloco-inativos-a-parte-projecao' })]) if (no) topo.append(no);

    // ---- resumo e visões
    const ficticio = () => estado.estudo.tipo_dados === 'ficticio';
    const legendaFic = (t) => (ficticio() ? `${t} (Dados fictícios)` : t);
    const selecionados = () => [atual, ...propostas.filter((p) => !pj.ocultos.has(p.id))];
    const exAtual = porExercicio(atual.mensal.total, res);

    const desenharResumo = () => {
      esvaziar(resumoNo);
      const vigIdx = res.exercicios.findIndex((x) => !x.anteriorVigencia);
      const mostradas = propostas.filter((p) => !pj.ocultos.has(p.id));
      if (!mostradas.length) {
        resumoNo.append(faixa('info', 'Esta carreira não tem proposta. Use "Duplicar cenário" para criar uma e comparar com o cenário atual.'));
        return;
      }
      for (const p of mostradas) {
        const imp = impacto(porExercicio(p.mensal.total, res).map((x) => x.valor), exAtual.map((x) => x.valor));
        const exVig = res.exercicios[vigIdx];
        const nMeses = mesesComImpacto(res, exVig, p);
        const tres = soma(imp.slice(vigIdx, vigIdx + 3));
        const ate = res.exercicios[res.exercicios.length - 1].ano;
        const fic = estado.estudo.tipo_dados === 'ficticio' ? ' (Dados fictícios)' : '';
        resumoNo.append(criar('section', { class: 'cartao-resumo', 'aria-label': `Resumo: ${p.nome}` },
          criar('h2', { class: 'resumo-titulo' }, p.nome, ' ', criar('span', { class: `marca ${MARCAS[p.estilo]} serie-${p.estilo}`, 'aria-hidden': 'true' })),
          criar('dl', { class: 'resumo' },
            criar('div', { 'data-resumo': 'vigencia' }, criar('dt', {}, `Impacto em ${exVig.ano}${nMeses < 12 ? ` (${nMeses} meses com impacto)` : ''}${fic}`), criar('dd', {}, mem(milhoes(imp[vigIdx]), { medida: 'impacto', cen: p.id, carr: carreira.id, ex: exVig.ano }))),
            criar('div', { 'data-resumo': 'tres' }, criar('dt', {}, `Impacto de ${res.exercicios[vigIdx].ano} a ${res.exercicios[Math.min(vigIdx + 2, res.exercicios.length - 1)].ano}${fic}`), criar('dd', {}, mem(milhoes(tres), { medida: 'impacto', cen: p.id, carr: carreira.id, exDe: exVig.ano, exAte: res.exercicios[Math.min(vigIdx + 2, res.exercicios.length - 1)].ano }))),
            criar('div', { 'data-resumo': 'acumulado' }, criar('dt', {}, `Acumulado até ${ate}${fic}`), criar('dd', {}, mem(milhoes(soma(imp)), { medida: 'impacto', cen: p.id, carr: carreira.id, ex: null }))))));
      }
    };

    const painelVisao = (id, painel) => {
      pj.visao = id;
      limpaGraficos();
      const sels = selecionados();
      if (id === 'custo') visaoCusto(painel, res, sels);
      else if (id === 'impacto') visaoImpacto(painel, res, sels.filter((s) => s.papel === 'proposta'), exAtual);
      else if (id === 'componentes') visaoComponentes(painel, res, sels);
      else visaoMensal(painel, res, sels);
    };
    let comAbas;
    const desenharVisao = () => {
      esvaziar(abasNo);
      comAbas = abas({ rotulo: 'Visões', itens: VISOES, ativa: pj.visao, aoTrocar: (id, painel) => painelVisao(id, painel) });
      abasNo.append(comAbas.lista, comAbas.painel);
    };
    function desenharResumoEVisao() { desenharResumo(); desenharVisao(); }
    desenharResumoEVisao();
    area.append(criar('p', { class: 'small muted' }, FRASE_AVISO));

    // ---- visões

    function visaoCusto(painel, resultado, sels) {
      const graf = criar('div', { class: 'grafico' });
      desenharGrafico(graf, specCusto(resultado, sels, ficticio()))
        .then((g) => limparPainel.push(g));
      const valores = sels.map((c) => porExercicio(c.mensal.total, resultado));
      // M6: diferença, acumulado e diferença % por proposta, os mesmos valores da aba "Impacto incremental" (dadosImpacto)
      const props = sels.filter((c) => c.papel === 'proposta');
      const atuais = exAtual.map((x) => x.valor);
      const dadosProp = new Map(dadosImpacto(resultado, props, atuais).map((d) => [d.p.id, d]));
      const fim = resultado.exercicios.length - 1;
      const colunas = [{ texto: 'Exercício' }, { texto: 'Meses', num: true }];
      sels.forEach((c) => {
        colunas.push({ texto: c.nome, num: true });
        if (dadosProp.has(c.id)) colunas.push({ texto: `${c.nome}: diferença`, num: true }, { texto: `${c.nome}: acumulado`, num: true }, { texto: `${c.nome}: diferença %`, num: true });
      });
      const linhas = resultado.exercicios.map((ex, i) => {
        const proposta = props[0];
        const notaMeses = proposta && !ex.anteriorVigencia && res.exercicios.findIndex((x) => !x.anteriorVigencia) === i && mesesComImpacto(resultado, ex, proposta) < ex.meses
          ? `${ex.meses} (${mesesComImpacto(resultado, ex, proposta)} com impacto)` : String(ex.meses);
        const celulas = [String(ex.ano), notaMeses];
        sels.forEach((c, k) => {
          celulas.push(mem(reais(valores[k][i].valor), { cen: c.id, carr: carreira.id, ex: ex.ano, comp: 'total' }));
          const d = dadosProp.get(c.id);
          if (d) celulas.push(mem(reais(d.anual[i]), { medida: 'impacto', cen: c.id, carr: carreira.id, ex: ex.ano }), mem(reais(d.acum[i]), acumuladoAte(c.id, ex.ano)), mem(percentual(d.pct[i]), { medida: 'pct', cen: c.id, carr: carreira.id, ex: ex.ano }));
        });
        return celulas;
      });
      const totalCelulas = ['Total', String(soma(resultado.exercicios.map((x) => x.meses)))];
      sels.forEach((c, k) => {
        totalCelulas.push(mem(reais(soma(valores[k].map((x) => x.valor))), { cen: c.id, carr: carreira.id, ex: null, comp: 'total' }));
        const d = dadosProp.get(c.id);
        if (d) totalCelulas.push(mem(reais(soma(d.anual)), { medida: 'impacto', cen: c.id, carr: carreira.id, ex: null }), mem(reais(d.acum[fim]), { medida: 'impacto', cen: c.id, carr: carreira.id, ex: null }), mem(percentual(relativo(soma(d.anual), soma(atuais))), { medida: 'pct', cen: c.id, carr: carreira.id, ex: null }));
      });
      linhas.push({ celulas: totalCelulas, total: true });
      painel.append(secao('Custo por exercício', criar('div', { class: 'duas' }, graf, tabela({
        legenda: legendaFic('Custo anual (R$)'),
        colunas,
        linhas,
      })), criar('p', { class: 'small muted' }, '"Diferença" é a proposta menos o atual, com a mesma revisão geral nos dois; "n/d" quando o custo atual é zero. "Meses" mostra os meses calculados e, no exercício da vigência, os meses com impacto: nada é anualizado em silêncio. Antes da vigência, atual e proposta são iguais.')));
    }

    function visaoImpacto(painel, resultado, props, exAt) {
      if (!props.length) { painel.append(faixa('info', 'Selecione ou crie uma proposta para ver o impacto incremental.')); return; }
      const graf = criar('div', { class: 'grafico' });
      const atuais = exAt.map((x) => x.valor);
      const dados = dadosImpacto(resultado, props, atuais);
      const fim = resultado.exercicios.length - 1;
      desenharGrafico(graf, specImpacto(resultado, dados, ficticio()))
        .then((g) => limparPainel.push(g));
      const cols = [{ texto: 'Exercício' }];
      for (const d of dados) cols.push({ texto: `${d.p.nome}: anual`, num: true }, { texto: `${d.p.nome}: acumulado`, num: true }, { texto: `${d.p.nome}: %`, num: true });
      const linhas = resultado.exercicios.map((ex, i) => [String(ex.ano), ...dados.flatMap((d) => [mem(reais(d.anual[i]), { medida: 'impacto', cen: d.p.id, carr: carreira.id, ex: ex.ano }), mem(reais(d.acum[i]), acumuladoAte(d.p.id, ex.ano)), mem(percentual(d.pct[i]), { medida: 'pct', cen: d.p.id, carr: carreira.id, ex: ex.ano })])]);
      linhas.push({ celulas: ['Total', ...dados.flatMap((d) => [mem(reais(soma(d.anual)), { medida: 'impacto', cen: d.p.id, carr: carreira.id, ex: null }), mem(reais(d.acum[fim]), { medida: 'impacto', cen: d.p.id, carr: carreira.id, ex: null }), mem(percentual(relativo(soma(d.anual), soma(atuais))), { medida: 'pct', cen: d.p.id, carr: carreira.id, ex: null })])], total: true });
      painel.append(secao('Impacto incremental: proposta menos cenário atual', criar('div', { class: 'duas' }, graf, tabela({
        legenda: legendaFic('Impacto (R$)'), colunas: cols, linhas,
      })), criar('p', { class: 'small muted' }, 'Impacto = proposta menos atual, com a mesma revisão geral nos dois. "n/d" quando o custo atual é zero.')));
    }

    function visaoComponentes(painel, resultado, sels) {
      let escolhido = Math.min(sels.length - 1, sels.length > 1 ? 1 : 0);
      const alvo = criar('div');
      const desenharComp = () => {
        limpaGraficos();
        esvaziar(alvo);
        const c = sels[escolhido];
        const comp = componentesAnuais(resultado, c);
        const { vv, d13, fer, enc, tot, ina } = comp;
        const graf = criar('div', { class: 'grafico' });
        desenharGrafico(graf, specComponentes(resultado, c, comp, ficticio()))
          .then((g) => limparPainel.push(g));
        const al = (comp, ex = null) => ({ cen: c.id, carr: carreira.id, ex, comp });
        const alI = (ex = null) => ({ ...al('total', ex), base: 'inativos' });
        const linhas = resultado.exercicios.map((ex, i) => [String(ex.ano), mem(reais(vv[i]), al(COMP_VANTAGENS, ex.ano)), mem(reais(d13[i]), al('decimo_terceiro', ex.ano)), mem(reais(fer[i]), al('terco_ferias', ex.ano)), mem(reais(enc[i]), al('encargos', ex.ano)),
          ...(ina ? [mem(reais(ina[i]), alI(ex.ano))] : []), mem(reais(tot[i]), al('total', ex.ano))]);
        linhas.push({ celulas: ['Total', mem(reais(soma(vv)), al(COMP_VANTAGENS)), mem(reais(soma(d13)), al('decimo_terceiro')), mem(reais(soma(fer)), al('terco_ferias')), mem(reais(soma(enc)), al('encargos')),
          ...(ina ? [mem(reais(soma(ina)), alI())] : []), mem(reais(soma(tot)), al('total'))], total: true });
        alvo.append(criar('div', { class: 'duas' }, graf, tabela({
          legenda: legendaFic(`Componentes do custo: ${c.nome} (R$)`),
          colunas: [{ texto: 'Exercício' }, { texto: 'Vencimentos e vantagens', num: true }, { texto: '13º salário', num: true }, { texto: '1/3 de férias', num: true },
            { texto: `Encargos (${percentual(estado.estudo.estudo.encargos_patronais)})`, num: true }, ...(ina ? [{ texto: NOME_COMP_INATIVOS, num: true }] : []), { texto: 'Total', num: true }],
          linhas,
        })));
      };
      painel.append(secao('Componentes do custo', campo({
        rotulo: 'Cenário', tipo: 'selecao', valor: String(escolhido), classe: 'campo-curto',
        opcoes: sels.map((c, i) => ({ valor: String(i), texto: c.nome })), aoMudar: (v) => { escolhido = Number(v); desenharComp(); },
      }).no, alvo));
      desenharComp();
    }

    function visaoMensal(painel, resultado, sels) {
      const graf = criar('div', { class: 'grafico' });
      desenharGrafico(graf, specMensal(resultado, sels, ficticio()))
        .then((g) => limparPainel.push(g));
      const janelas = sels.map((c) => janela12(c.mensal.total));
      const cols = [{ texto: 'Mês' }];
      sels.forEach((c) => cols.push({ texto: `${c.nome}: mês`, num: true }, { texto: `${c.nome}: 12 meses`, num: true }));
      const anoDoMes = (i) => resultado.exercicios.find((x) => i >= x.inicio && i <= x.fim).ano;
      const linhas = resultado.meses.map((m, i) => [m, ...sels.flatMap((c, k) => [
        mem(reais(c.mensal.total[i]), { cen: c.id, carr: carreira.id, ex: anoDoMes(i), mes: m, comp: 'total' }),
        janelas[k][i] === null ? '-' : mem(reais(janelas[k][i]), { cen: c.id, carr: carreira.id, ex: anoDoMes(i), mes: m, mesDe: resultado.meses[i - 11], comp: 'total' }),
      ])]);
      // Um botão por valor (centenas ou milhares): a tabela é uma parada de Tab só, com setas por dentro (grade-teclado.js).
      const mensal = tabela({ legenda: legendaFic('Custo mensal e janela móvel de 12 meses (R$)'), colunas: cols, linhas, classe: 'tabela-longa' });
      ligarGradeDeValores(mensal);
      painel.append(secao('Mensal e janelas de 12 meses',
        criar('p', { class: 'small' }, 'A janela de 12 meses fica disponível a partir do 12º mês projetado; nos 11 primeiros meses a tela mostra "-", nunca zero.'),
        criar('p', { class: 'small muted' }, 'Pelo teclado, a tabela é uma parada de Tab: as setas andam entre os valores, Home e End vão às pontas da linha, Ctrl+Home e Ctrl+End às pontas da tabela, e Enter abre a Memória de Cálculo.'),
        graf, mensal));
    }
  }

  parar = () => {};
  await desenhar();
  return () => { limpaGraficos(); parar(); };
}
