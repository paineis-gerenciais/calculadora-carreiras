// Cenários (v2): cenário atual e proposta lado a lado, impacto por exercício, tabela por componente recolhida e as ações
// "Editar regras desta proposta", "Duplicar esta proposta" e "Editar parâmetros do estudo". O cenário vem da barra do estudo.
// Substitui, na navegação, as quatro abas de "Projeção e propostas" (que seguem acessíveis em "Ver gráficos e tabelas completos").
import { podeEditar } from '../perfil.js';
import { ajuda, comAjuda } from '../ajuda.js';
import { NOME_COMP_INATIVOS, componentesAnuais } from '../../exportacao/graficos.js';
import { COMP_VANTAGENS } from '../../exportacao/memoria-dados.js';
import { botao, vazio } from '../componentes.js';
import { anexar, criar, esvaziar, linkRota } from '../dom.js';
import { estado } from '../estado.js';
import { percentual, reais, reaisMedio } from '../formatar.js';
import { icone } from '../icones.js';
import { valoresMemoria } from '../memoria-painel.js';
import { assinarSelecao, escolher, escolherCadastro, normalizarSelecao, sel } from '../selecao.js';
import { periodoDoResultado, somando, textoPeriodo } from '../periodo.js';
import { criarProposta, podeCriarProposta } from '../acoes-estudo.js';
import { prepararResultado } from './calculo-ui.js';
import { blocoLrfCenarios } from '../lrf-ui.js';
import { avisoCarreirasPequenas, blocoInativosAParte, linhaInativosAParte, decomposicaoInativos, campoCarreira, dadosDoCenario, avisoPeriodo, marcaCenario, faixaDesatualizado, comSinal, soma, tabelaResumo } from './resultado-v2.js';
import { dialogoParametros } from './parametros-dialogo.js';
import { abrirAbaAnalises } from './analises.js';
import { tabela } from '../componentes.js';
import { custoPorServidorMes } from '../../motor/agregacoes.js';

/** Link para a aba Sensibilidade da tela Análises (a aba abre já selecionada). */
function sensLink() {
  const a = linkRota('Análises', '#/analises', { id: 'link-sensibilidade' });
  a.addEventListener('click', () => abrirAbaAnalises('sensibilidade'));
  return a;
}

const ROTULOS_REGRAS = { eixos: 'Eixos da carreira', versoes: 'Tabela de vencimentos e versões', trilhas: 'Progressão e promoção', nao_acumulacao: 'Regras de não acumulação', parcelas: 'Parcelas' };

/** Lista, em palavras, o que a proposta muda em relação ao cenário atual. */
export function regrasAlteradas(atual, proposta) {
  const itens = [];
  for (const [chave, rotulo] of Object.entries(ROTULOS_REGRAS)) {
    if (JSON.stringify(atual.regras[chave]) !== JSON.stringify(proposta.regras[chave])) itens.push(rotulo);
  }
  // O cenário atual não tem enquadramento e toda proposta nasce com "mesma posição": só o que difere desse padrão é mudança.
  const { tipo = 'mesma_posicao', ...opcoes } = proposta.enquadramento ?? {};
  if (tipo !== 'mesma_posicao' || Object.values(opcoes).some((v) => v !== null && v !== undefined && v !== false)) itens.push('Enquadramento');
  return itens;
}

export async function telaCenarios(container, ctx) {
  const topo = criar('div', { class: 'cenarios-topo' });
  const area = criar('div', { class: 'area-cenarios' });
  container.append(topo, area);
  let pararAviso = () => {};
  let ativa = true;
  let seq = 0;

  const irCarreiras = () => ctx.irPara('carreiras');
  const novaProposta = () => { if (criarProposta()) irCarreiras(); };

  const desenhar = async () => {
    const meu = ++seq;
    pararAviso();
    pararAviso = () => {};
    esvaziar(topo);
    normalizarSelecao();
    desenharTopo();
    const res = await prepararResultado(area, desenhar);
    if (!res || !ativa || meu !== seq) return;
    esvaziar(area);
    desenharResultado(res);
  };

  /** Botão "Editar parâmetros do estudo" (posição da base, horizonte, encargos, saída): fica no cartão do cenário atual. */
  function botaoParametros() {
    const b = botao('', { grava: true, variante: 'fant', aoClicar: () => dialogoParametros(() => desenhar()), atributos: { id: 'btn-editar-parametros', class: 'btn btn-fant editar-only' } });
    b.append(icone('cfg', true), 'Editar parâmetros do estudo');
    return b;
  }

  function desenharTopo() {
    anexar(topo, campoCarreira());
  }

  const textoParametros = (carreira) => {
    const e = estado.estudo.estudo;
    // o "?" do horizonte fica no texto de abertura da tela
    return [`Posição da base: ${e.mes_posicao} `, ajuda('posicaobase'), ` · horizonte: ${e.exercicios} exercícios · encargos ${percentual(e.encargos_patronais)} `, ajuda('encargos'),
      ` · saída anual ${percentual(e.taxa_saida_anual)} `, ajuda('saida'), estado.estudo.carreiras.length > 1 ? ` · carreira: ${carreira.nome}` : null];
  };
  const acoesSimples = (...bs) => criar('div', { class: 'acoes' }, bs);

  function desenharResultado(res) {
    const d = dadosDoCenario(res);
    const mem = valoresMemoria(res);
    const estudo = estado.estudo;
    const ficticio = estudo.tipo_dados === 'ficticio';
    const carr = d.carreira.id;
    const desat = faixaDesatualizado(() => desenhar(), 'btn-atualizar-cenarios');
    pararAviso = desat.parar;
    const periodo = textoPeriodo(periodoDoResultado(res));
    const soma_ = somando(res);
    anexar(area, criar('p', { class: 'lead', id: 'cenarios-lead' }, d.proposta
      ? [criar('strong', {}, d.proposta.nome), ' contra o cenário atual', d.inicioVigencia ? [`, vigência ${d.inicioVigencia} `, ajuda('vigencia')] : null, `, ${soma_}. `]
      : ['Cenário atual ', ajuda('atual'), `, ${soma_}. `], ajuda('horizonte')), avisoPeriodo(), desat.no);
    const frase = decomposicaoInativos(d, 'small', null);
    if (frase) area.append(frase);
    area.append(linhaInativosAParte(res, d));
    area.append(avisoCarreirasPequenas(carr)); // aposentados ou carreira com menos de k pessoas: o valor fica, com aviso (plano 2.5 e 2.6)

    if (!d.proposta) {
      const propostas = d.carreira.cenarios.filter((c) => c.papel === 'proposta');
      // Com proposta, a tela oferece ver o impacto dela; só sem proposta oferece criar (CA-1).
      let acoesVazio = propostas.map((p, i) => botao(`Ver o impacto da ${p.nome}`, {
        variante: i === 0 ? 'prim' : 'fant', aoClicar: () => escolher(sel.a, d.carreira.cenarios.findIndex((c) => c.id === p.id)), atributos: { id: `btn-ver-proposta-${i}` } }));
      if (!propostas.length) {
        const novo = botao('', { grava: true, variante: 'prim', desabilitado: !podeCriarProposta(), aoClicar: novaProposta, atributos: { id: 'btn-cenarios-nova-proposta' } });
        novo.append(icone('plus', true), 'Nova proposta');
        acoesVazio = [novo];
      }
      area.append(criar('section', { class: 'vazio vazio-v2' },
        criar('span', { class: 'vazio-ic' }, icone('cenarios')),
        criar('h2', {}, propostas.length ? 'Você está no cenário atual' : 'Nenhuma proposta ainda'),
        criar('p', {}, propostas.length ? 'O impacto aparece com uma proposta escolhida.' : 'Uma proposta copia o cenário atual, muda só as regras que você escolher e mostra o impacto em reais e em percentual.'),
        criar('div', { class: 'acoes' }, acoesVazio)));
      area.append(criar('p', { class: 'small muted', id: 'parametros-estudo' }, textoParametros(d.carreira)), acoesSimples(botaoParametros()));
      // Mesmo sem proposta, o cenário atual tem resumo e tabela por componente.
      area.append(criar('section', { class: 'cartao cartao-v2', 'aria-labelledby': 'h-custo-atual' },
        criar('div', { class: 'cartao-titulo' }, comAjuda(criar('h2', { id: 'h-custo-atual' }, 'Custo do cenário atual por exercício'), 'exercicio'), criar('span', { class: 'muted small' }, 'R$')),
        tabelaResumo(res, d, mem, { legenda: `Custo do cenário atual por exercício, em R$` })));
      area.append(blocoInativosAParte(res, d, mem));
      area.append(blocoLrfCenarios(res));
      area.append(cartaoCustoMedio(res, d));
      area.append(tabelaPorComponente(res, d.atual, mem, carr, ficticio));
      area.append(criar('p', { class: 'small muted' }, 'Para variar uma premissa, use a aba Sensibilidade em ', sensLink(), '.'));
      return;
    }

    const alteradas = regrasAlteradas(d.carreira.cenarios.find((c) => c.papel === 'atual'), d.carreira.cenarios[sel.b]);
    const bEditar = linkRota('', '#/carreiras', { class: 'btn btn-prim', id: 'link-editar-regras' });
    bEditar.append(icone('carreiras', true), `${podeEditar() ? 'Editar' : 'Ver'} regras desta proposta`);
    bEditar.addEventListener('click', () => { escolherCadastro(sel.a, sel.b, 'estrutura'); });
    const bDup = botao('Duplicar esta proposta', { grava: true, desabilitado: !podeCriarProposta(), aoClicar: () => { if (criarProposta({ origemId: d.proposta.id })) irCarreiras(); }, atributos: { id: 'btn-duplicar-cenario' } });
    area.append(
      criar('div', { class: 'comparacao' },
        criar('article', { class: 'cartao cartao-v2 cartao-cen cartao-cen-0', 'aria-labelledby': 'c-atual' },
          comAjuda(criar('h2', { id: 'c-atual' }, marcaCenario(d.atual.estilo), 'Cenário atual'), 'atual'),
          criar('p', { class: 'muted small' }, 'Regras vigentes, sem mudança.'),
          criar('dl', {}, criar('dt', {}, `Custo, ${periodo}`), criar('dd', {}, mem(reais(d.totalAtual), { cen: d.atual.id, carr, ex: null, comp: 'total' })),
            criar('dt', {}, 'Posição da base', ajuda('posicaobase')), criar('dd', {}, estudo.estudo.mes_posicao),
            criar('dt', {}, 'Encargos patronais', ajuda('encargos')), criar('dd', {}, percentual(estudo.estudo.encargos_patronais)),
            criar('dt', {}, 'Saída anual', ajuda('saida')), criar('dd', {}, percentual(estudo.estudo.taxa_saida_anual))),
          criar('div', { class: 'acoes' }, botaoParametros())),
        criar('article', { class: `cartao cartao-v2 cartao-cen cartao-cen-${d.proposta.estilo}`, 'aria-labelledby': 'c-proposta' },
          comAjuda(criar('h2', { id: 'c-proposta' }, marcaCenario(d.proposta.estilo), d.proposta.nome), 'proposta'),
          criar('p', { class: 'muted small' }, `Vigência ${d.inicioVigencia ?? '-'} · copiada do cenário atual.`),
          criar('dl', {}, criar('dt', {}, `Custo, ${periodo}`), criar('dd', {}, mem(reais(d.totalProp), { cen: d.proposta.id, carr, ex: null, comp: 'total' })),
            criar('dt', {}, `Impacto, ${periodo}`, ajuda('impacto')), criar('dd', {}, mem(comSinal(d.impTotal), { medida: 'impacto', cen: d.proposta.id, carr, ex: null }), ' (', mem(percentual(d.pctTotal), { medida: 'pct', cen: d.proposta.id, carr, ex: null }), ')')),
          criar('div', { class: 'regras-alteradas' }, criar('strong', {}, 'Regras alteradas'),
            alteradas.length ? criar('ul', {}, alteradas.map((a) => criar('li', {}, a))) : criar('p', { class: 'small muted' }, 'Nenhuma regra alterada ainda.')),
          criar('div', { class: 'acoes' }, bEditar, bDup))),
      criar('section', { class: 'cartao cartao-v2', 'aria-labelledby': 'h-impacto' },
        criar('div', { class: 'cartao-titulo' }, comAjuda(criar('h2', { id: 'h-impacto' }, 'Impacto por exercício'), 'exercicio'), criar('span', { class: 'muted small' }, 'R$')),
        tabelaResumo(res, d, mem, { legenda: `Impacto da ${d.proposta.nome} por exercício, em R$` })),
      blocoInativosAParte(res, d, mem),
      blocoLrfCenarios(res),
      cartaoCustoMedio(res, d),
      tabelaPorComponente(res, d.proposta, mem, carr, ficticio, d.atual),
      criar('p', { class: 'small muted' }, 'Para variar uma premissa, use a aba Sensibilidade em ', sensLink(), '. ', linkRota('Ver gráficos e tabelas completos', '#/projecao', { id: 'link-projecao-completa' })));
  }

  /**
   * Custo médio por servidor-mês (J2: aparece aqui, sem ir a Análises): frase com o último exercício e tabela recolhida por exercício.
   * Total do exercício (com 13º, 1/3 de férias e encargos) dividido pelos servidores-mês esperados (motor/agregacoes.js).
   */
  function cartaoCustoMedio(res, d) {
    const atual = custoPorServidorMes(res, d.carreira.id, d.atual.id);
    const prop = d.proposta ? custoPorServidorMes(res, d.carreira.id, d.proposta.id) : null;
    const ult = atual.length - 1;
    const frase = prop
      ? ['Em ', String(atual[ult].ano), ', o custo médio por servidor-mês vai de ', criar('strong', {}, reaisMedio(atual[ult].valor)), ' (atual) para ', criar('strong', {}, reaisMedio(prop[ult].valor)), ` (${d.proposta.nome}).`]
      : ['Em ', String(atual[ult].ano), ', o custo médio por servidor-mês do cenário atual é ', criar('strong', {}, reaisMedio(atual[ult].valor)), '.'];
    const linhas = atual.map((x, i) => (prop ? [String(x.ano), reaisMedio(x.valor), reaisMedio(prop[i].valor)] : [String(x.ano), reaisMedio(x.valor)]));
    const colunas = [{ texto: 'Exercício' }, { texto: 'Atual', num: true }, ...(prop ? [{ texto: d.proposta.nome, num: true }] : [])];
    return criar('section', { class: 'cartao cartao-v2', id: 'custo-medio', 'aria-labelledby': 'h-custo-medio' },
      criar('div', { class: 'cartao-titulo' }, comAjuda(criar('h2', { id: 'h-custo-medio' }, estado.estudo.estudo.inativos?.ativo ? 'Custo médio por servidor-mês (ativos)' : 'Custo médio por servidor-mês'), 'servidormes'), criar('span', { class: 'muted small' }, 'R$')),
      criar('p', {}, ...frase),
      criar('details', { class: 'recolhida', id: 'tabela-custo-medio' },
        criar('summary', {}, criar('span', {}, 'Ver a tabela de custo médio'), icone('baixo', true)),
        criar('div', { class: 'recolhida-corpo' }, tabela({ legenda: 'Custo médio por servidor-mês de cada exercício (R$): total do exercício dividido pelos servidores-mês', colunas, linhas, lista: true }))),
      criar('p', { class: 'small muted' }, 'Comparação entre carreiras e por ano: ', linkRota('Análises, Custo médio', '#/analises')));
  }

  /** Tabela por componente do cenário (recolhida por padrão); com `comparar`, mostra também o cenário atual. */
  function tabelaPorComponente(res, c, mem, carr, ficticio, comparar = null) {
    const lista = comparar ? [comparar, c] : [c];
    const blocos = lista.map((cen) => {
      const { vv, d13, fer, enc, tot, ina } = componentesAnuais(res, cen);
      const colunas = [{ texto: 'Exercício' }, { texto: 'Vencimentos e vantagens', num: true }, { texto: '13º salário', num: true }, { texto: '1/3 de férias', num: true },
        { texto: `Encargos (${percentual(estado.estudo.estudo.encargos_patronais)})`, num: true }, ...(ina ? [{ texto: NOME_COMP_INATIVOS, num: true }] : []), { texto: 'Total', num: true }];
      const al = (comp, ex = null) => ({ cen: cen.id, carr, ex, comp });
      const alI = (ex = null) => ({ ...al('total', ex), base: 'inativos' });
      const linhas = res.exercicios.map((ex, i) => [String(ex.ano), mem(reais(vv[i]), al(COMP_VANTAGENS, ex.ano)), mem(reais(d13[i]), al('decimo_terceiro', ex.ano)),
        mem(reais(fer[i]), al('terco_ferias', ex.ano)), mem(reais(enc[i]), al('encargos', ex.ano)), ...(ina ? [mem(reais(ina[i]), alI(ex.ano))] : []), mem(reais(tot[i]), al('total', ex.ano))]);
      linhas.push({ celulas: ['Total', mem(reais(soma(vv)), al(COMP_VANTAGENS)), mem(reais(soma(d13)), al('decimo_terceiro')), mem(reais(soma(fer)), al('terco_ferias')),
        mem(reais(soma(enc)), al('encargos')), ...(ina ? [mem(reais(soma(ina)), alI())] : []), mem(reais(soma(tot)), al('total'))], total: true });
      return tabela({ legenda: `Componentes do custo: ${cen.nome} (R$)`, colunas, linhas });
    });
    return criar('details', { class: 'recolhida', id: 'tabela-componentes' },
      criar('summary', {}, criar('span', {}, `Ver a tabela por componente${comparar ? ': atual e proposta' : ''}`), icone('baixo', true)),
      criar('div', { class: 'recolhida-corpo' }, blocos));
  }

  const parar = assinarSelecao(() => { if (ativa) desenhar(); });
  await desenhar();
  return () => { ativa = false; pararAviso(); parar(); };
}
