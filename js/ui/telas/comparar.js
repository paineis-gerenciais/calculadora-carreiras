// T6. Comparar carreiras e agregados (F5; CA-11): composição do custo por carreira, custo médio por servidor e agregado
// (soma, calculada por agregacoes.agregado, igual à soma das carreiras por exercício).
import { comAjuda } from '../ajuda.js';
import { CORES_CARREIRA as CORES, agregadoAnual, linhasCustoMedio, seriesComposicao, specComposicao, specCustoMedio } from '../../exportacao/graficos.js';
import { abas, campo, faixa, secao, tabela, vazio } from '../componentes.js';
import { criar, esvaziar, linkRota } from '../dom.js';
import { estado } from '../estado.js';
import { fraseInativosCurta } from './resultado-v2.js';
import { FRASE_AVISO, reais, reaisMedio, rotuloExercicio } from '../formatar.js';
import { desenharGrafico } from '../graficos.js';
import { valoresMemoria } from '../memoria-painel.js';
import { assinarSelecao, cenarioAtivo, normalizarSelecao, sel } from '../selecao.js';
import { prepararResultado } from './calculo-ui.js';

const cp = { estudo: null, escolhidas: null, papel: 'atual', nomeGrupo: 'Agregado: carreiras escolhidas', visao: 'composicao', ano: null };
const MAX_CARREIRAS_GRAFICO = 6;
const soma = (xs) => xs.reduce((s, x) => s + x, 0);

/**
 * `opcoes.visao` ('composicao' ou 'medio'): usada pela tela Análises (v2), que tem uma aba por visão. Nesse modo não há abas
 * internas nem seletor de cenário: o cenário comparado é o da barra do estudo (atual ou a proposta escolhida).
 */
export async function telaComparar(container, ctx = null, opcoes = {}) {
  const daBarra = Boolean(opcoes.visao);
  if (cp.estudo !== estado.estudo) Object.assign(cp, { estudo: estado.estudo, escolhidas: null, papel: 'atual', nomeGrupo: 'Agregado: carreiras escolhidas', visao: 'composicao', ano: null });
  const estudo = estado.estudo;
  if (estudo.carreiras.length < 2) {
    container.append(vazio('Escolha duas ou mais carreiras', 'A comparação precisa de pelo menos duas carreiras no estudo. Cadastre outra carreira na tela Carreiras.',
      linkRota('Ir para Carreiras', '#/carreiras')));
    return undefined;
  }
  if (daBarra) { normalizarSelecao(); Object.assign(cp, { visao: opcoes.visao, papel: cenarioAtivo().papel }); }
  if (cp.escolhidas === null) cp.escolhidas = new Set(estudo.carreiras.slice(0, MAX_CARREIRAS_GRAFICO).map((c) => c.id));
  const controles = criar('div');
  const area = criar('div', { class: 'area-comparacao' });
  container.append(controles, area);
  let graficos = [];
  const limpa = () => { graficos.forEach((g) => g?.destruir?.()); graficos = []; };

  let res0 = null;
  const desenhar = async () => {
    limpa();
    const res = await prepararResultado(area, desenhar);
    if (!res) return;
    res0 = res;
    esvaziar(area);
    desenharControles(res);
    desenharResultado(res);
  };

  function desenharControles() {
    esvaziar(controles);
    // M5: a cor da carreira só aparece onde o gráfico a usa (composição); no custo médio o gráfico é por cenário, sem cor de carreira
    const grupo = criar('fieldset', { class: `grupo-carreiras${cp.visao === 'composicao' ? '' : ' sem-cor'}`, id: 'grupo-carreiras' }, criar('legend', {}, 'Carreiras a comparar'));
    estudo.carreiras.forEach((c, i) => {
      const ck = campo({
        rotulo: c.nome, tipo: 'caixa', valor: cp.escolhidas.has(c.id), classe: 'campo-caixa-linha',
        aoMudar: (v) => { if (v) cp.escolhidas.add(c.id); else cp.escolhidas.delete(c.id); desenharResultado(res0); },
      });
      grupo.append(criar('div', { class: 'item-carreira' }, criar('span', { class: `faixa-cor cor-${i % CORES.length}`, 'aria-hidden': 'true' }), ck.no));
    });
    const papel = daBarra ? null : campo({
      rotulo: 'Cenário comparado', tipo: 'selecao', valor: cp.papel, classe: 'campo-curto',
      opcoes: [{ valor: 'atual', texto: 'Cenário atual' }, { valor: 'proposta', texto: 'Primeira proposta de cada carreira' }],
      aoMudar: (v) => { cp.papel = v; desenharResultado(res0); },
    });
    const nome = campo({
      rotulo: 'Nome do agrupamento (soma das carreiras escolhidas)', valor: cp.nomeGrupo, maxlength: 60,
      aoMudar: (v) => { cp.nomeGrupo = v.trim() || 'Agregado'; desenharResultado(res0); },
    });
    controles.append(secao('Seleção', grupo, criar('div', { class: 'grade g2' }, papel?.no, nome.no)));
  }

  function desenharResultado(res) {
    limpa();
    esvaziar(area);
    const fraseInativos = fraseInativosCurta(res);
    if (fraseInativos) area.append(fraseInativos);
    const ids = estudo.carreiras.filter((c) => cp.escolhidas.has(c.id)).map((c) => c.id);
    if (ids.length < 2) {
      area.append(vazio('Escolha duas ou mais carreiras', 'Marque pelo menos duas carreiras para comparar.'));
      return;
    }
    if (ids.length > MAX_CARREIRAS_GRAFICO) {
      area.append(faixa('aviso', `O gráfico mostra até ${MAX_CARREIRAS_GRAFICO} carreiras. Desmarque algumas ou use o agregado.`));
    }
    const usouAtual = [];
    const sels = ids.map((id) => {
      const car = res.carreiras.find((c) => c.id === id);
      let cen = car.cenarios.find((c) => c.papel === cp.papel);
      if (daBarra) {
        // Seguindo a barra: a carreira ativa usa exatamente o cenário escolhido; carreira sem proposta entra com o cenário atual (e o aviso diz).
        const escolhido = id === estado.estudo.carreiras[sel.a].id ? car.cenarios.find((c) => c.id === cenarioAtivo().id) : null;
        const semProposta = cp.papel === 'proposta' && !cen && !escolhido;
        cen = escolhido ?? (semProposta ? car.cenarios.find((c) => c.papel === 'atual') : cen);
        if (semProposta) usouAtual.push(car.nome);
      }
      return { id, nome: car.nome, indice: estudo.carreiras.findIndex((c) => c.id === id), cen, atual: car.cenarios.find((c) => c.papel === 'atual'), proposta: car.cenarios.find((c) => c.papel === 'proposta') };
    });
    if (usouAtual.length) area.append(faixa('info', criar('strong', {}, 'Sem proposta nesta carreira: '), `${usouAtual.join(', ')} aparece com o cenário atual.`));
    const semCenario = sels.filter((s) => !s.cen);
    if (semCenario.length) {
      area.append(faixa('aviso', criar('strong', {}, 'Carreira sem esse cenário: '), `${semCenario.map((s) => s.nome).join(', ')} ficam fora da soma e do gráfico.`));
    }
    const validas = sels.filter((s) => s.cen);
    // aviso: meses de referência diferentes (IND-09, limitações)
    const refs = new Set();
    for (const s of validas) {
      const car = estudo.carreiras.find((c) => c.id === s.id);
      const cen = car.cenarios.find((c) => c.id === s.cen.id);
      for (const v of cen.regras.versoes) refs.add(v.referencia_valores);
    }
    if (refs.size > 1) {
      area.append(faixa('aviso', criar('strong', {}, 'Tabelas em moedas de meses diferentes.'),
        ` As tabelas das carreiras escolhidas se referem aos meses ${[...refs].sort().join(', ')}. A soma mistura poderes de compra diferentes; confira antes de apresentar.`));
    }
    if (validas.length < 2) return;

    if (daBarra) {
      const painel = criar('div', { class: 'painel-visao' });
      area.append(painel, criar('p', { class: 'small muted' }, FRASE_AVISO));
      if (cp.visao === 'composicao') composicao(painel, res, validas); else medio(painel, res, validas);
      return;
    }
    const comAbas = abas({
      rotulo: 'Visões da comparação',
      itens: [{ id: 'composicao', titulo: 'Composição por exercício' }, { id: 'medio', titulo: 'Custo médio por servidor' }],
      ativa: cp.visao,
      aoTrocar: (id, painel) => {
        cp.visao = id;
        document.getElementById('grupo-carreiras')?.classList.toggle('sem-cor', id !== 'composicao');
        limpa();
        if (id === 'composicao') composicao(painel, res, validas);
        else medio(painel, res, validas);
      },
    });
    area.append(comAbas.lista, comAbas.painel, criar('p', { class: 'small muted' }, FRASE_AVISO));
  }

  const ficticio = () => estado.estudo.tipo_dados === 'ficticio';

  function composicao(painel, res, validas) {
    const series = seriesComposicao(validas, res);
    const aggAnual = agregadoAnual(res, validas.map((s) => s.id), cp.papel);
    const graf = criar('div', { class: 'grafico' });
    desenharGrafico(graf, specComposicao(res, series, aggAnual, ficticio()))
      .then((g) => graficos.push(g));
    const mem = valoresMemoria(res);
    const mesmoCen = validas.every((s) => s.cen.id === validas[0].cen.id);
    const alvoCarr = (s, ano) => ({ cen: s.cen.id, carr: s.id, ex: ano, comp: 'total' });
    const alvoAgg = (ano) => ({ cen: validas[0].cen.id, carrs: validas.map((s) => s.id), ex: ano, comp: 'total' });
    const agg = (texto, ano) => (mesmoCen ? mem(texto, alvoAgg(ano)) : texto);
    const linhas = res.exercicios.map((ex, i) => [String(ex.ano), ...series.map((s, k) => mem(reais(s.valores[i]), alvoCarr(validas[k], ex.ano))), agg(reais(aggAnual[i]), ex.ano)]);
    linhas.push({ celulas: ['Total', ...series.map((s, k) => mem(reais(soma(s.valores)), alvoCarr(validas[k], null))), agg(reais(soma(aggAnual)), null)], total: true });
    painel.append(secao('Composição do custo por carreira', criar('div', { class: 'duas' }, graf, tabela({
      legenda: ficticio() ? `Custo anual por carreira e ${cp.nomeGrupo} (R$) (Dados fictícios)` : `Custo anual por carreira e ${cp.nomeGrupo} (R$)`,
      colunas: [{ texto: 'Exercício' }, ...series.map((s) => ({ texto: s.nome, num: true })), { texto: cp.nomeGrupo, num: true }],
      linhas,
    })), criar('p', { class: 'small muted' }, `${cp.nomeGrupo} = soma das carreiras escolhidas, por exercício.`)));
  }

  function medio(painel, res, validas) {
    const anos = res.exercicios.map((e) => e.ano);
    if (cp.ano === null || !anos.includes(cp.ano)) cp.ano = anos[anos.length - 1];
    const alvo = criar('div');
    const desenharAno = () => {
      limpa();
      esvaziar(alvo);
      const linhasBase = linhasCustoMedio(res, validas, cp.ano);
      const graf = criar('div', { class: 'grafico' });
      desenharGrafico(graf, specCustoMedio(linhasBase, cp.ano, ficticio()))
        .then((g) => graficos.push(g));
      alvo.append(criar('div', { class: 'duas' }, graf, tabela({
        legenda: ficticio() ? `Custo médio por servidor-mês em ${cp.ano} (R$) (Dados fictícios)` : `Custo médio por servidor-mês em ${cp.ano} (R$)`,
        colunas: [{ texto: 'Carreira' }, { texto: 'Cenário atual', num: true }, { texto: 'Proposta', num: true }],
        linhas: linhasBase.map((l) => [l.nome, reaisMedio(l.atual), l.proposta === null ? (l.temProposta ? reaisMedio(null) : '-') : reais(l.proposta)]),
      })));
    };
    const cartaoMedio = secao('Custo médio por servidor', criar('p', { class: 'small muted' }, 'Total do exercício (com 13º, 1/3 de férias e encargos) dividido pelos servidores-mês esperados.'),
      campo({ rotulo: 'Exercício', tipo: 'selecao', valor: String(cp.ano), classe: 'campo-curto', opcoes: anos.map((a) => ({ valor: String(a), texto: String(a) })), aoMudar: (v) => { cp.ano = Number(v); desenharAno(); } }).no, alvo);
    comAjuda(cartaoMedio.querySelector('h2'), 'servidormes');
    painel.append(cartaoMedio);
    desenharAno();
  }

  const parar = daBarra ? assinarSelecao(() => { normalizarSelecao(); cp.papel = cenarioAtivo().papel; desenhar(); }) : () => {};
  await desenhar();
  return () => { parar(); limpa(); };
}
