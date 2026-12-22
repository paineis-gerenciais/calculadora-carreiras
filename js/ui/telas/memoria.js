// Tela "Memória de Cálculo" (etapa 1A, PR 2): escolha de até 20 linhas da base, amostra automática (sempre incluída) e geração do
// relatório em Excel (abas M0 a M14) e em documento para imprimir ou salvar em PDF. Hoje todos os usuários podem abrir e baixar
// (o acesso do Leitor, CA-492.16, só passa a valer com os papéis da etapa 5).
import { LIMITE_CONTAS_DOCUMENTO, LIMITE_MARCADAS, NOME_MEMORIA, mesBr } from '../../exportacao/memoria-dados.js';
import { LIMITE_MESES_EXTRAS } from '../../exportacao/memoria-relatorio.js';
import { mesesChaveDeLinha } from '../../motor/memoria.js';
import { impressaoDigital } from '../../dados/estudo-io.js';
import { botao, campo, faixa, secao } from '../componentes.js';
import { criar, esvaziar } from '../dom.js';
import { baixar } from '../download.js';
import { estado } from '../estado.js';
import { mensagemDeErro } from '../memoria-cliente.js';
import { gerarRelatorio, montarExcelDaMemoria, ultimoRelatorio } from '../memoria-geracao.js';
import { kDoEstudo, protegerGrupos, rotuloGruposPequenos } from '../../motor/protecao.js';
import { prepararResultado } from './calculo-ui.js';

const mm = { estudo: null, marcadas: [], carreira: 0, busca: '' };
const MAX_RESULTADOS = 30;

/**
 * Linhas da base que podem ser escolhidas: só as com `k` pessoas ou mais (proteção de grupos pequenos). As demais aparecem
 * juntas, numa linha só, sem código nem conta. `protecao`: `{grupo, abaixoDeK}` para o texto da tela.
 */
function linhasDaBase(carreira, filtro, k) {
  const ic = carreira.base.colunas.indexOf('codigo_registro');
  const iq = carreira.base.colunas.indexOf('quantidade');
  const qDe = (cel) => (iq < 0 || cel[iq] === null || cel[iq] === '' ? 1 : Number(cel[iq]));
  const qs = carreira.base.linhas.map(qDe);
  const prot = protegerGrupos(qs, k);
  const visiveis = new Set(prot.visiveis);
  const f = filtro.trim().toLowerCase();
  const out = [];
  let protegidaNaBusca = false;
  for (let l = 0; l < carreira.base.linhas.length && out.length < MAX_RESULTADOS; l++) {
    const codigo = String(carreira.base.linhas[l][ic]);
    if (f && !codigo.toLowerCase().includes(f)) continue;
    if (!visiveis.has(l)) { if (f) protegidaNaBusca = true; continue; }
    out.push({ l, codigo, q: qs[l] });
  }
  const grupo = prot.protegido ?? (prot.nivelLinha ? null : { n: qs.length, m: qs.reduce((s, x) => s + x, 0), omitido: true });
  return { achadas: out, grupo, abaixoDeK: !prot.nivelLinha, protegidaNaBusca };
}

export async function telaMemoria(container) {
  if (mm.estudo !== estado.estudo) Object.assign(mm, { estudo: estado.estudo, marcadas: [], carreira: 0, busca: '' });
  const area = criar('div', { class: 'area-memoria' });
  container.append(area);
  let cancelarGeracao = null;
  const desenhar = async () => {
    const res = await prepararResultado(area, desenhar);
    if (!res) return;
    esvaziar(area);
    desenharTela(res);
  };

  function desenharTela(res) {
    const estudo = estado.estudo;
    area.append(criar('p', {}, `A ${NOME_MEMORIA} mostra como o simulador chegou a cada número, camada por camada, até a conta de um mês de uma linha da base. Na tela de resultados, toque em qualquer valor com o ícone de calculadora para abrir o painel. Aqui você monta o relatório completo, em Excel ou em documento para imprimir.`));
    area.append(faixa('info', `O relatório sempre traz uma amostra automática de até 12 linhas, escolhidas por regra fixa (maior custo e maior impacto do estudo e a de maior custo de cada carreira). Você pode marcar até ${LIMITE_MARCADAS} linhas a mais.`));

    // ---- escolha das linhas
    const nomeCarr = (i) => estudo.carreiras[i].nome;
    const listaMarcadas = criar('ul', { class: 'lista-marcadas', 'aria-label': 'Linhas marcadas' });
    const resultados = criar('div', { class: 'cartao-linhas' });
    const contador = criar('p', { class: 'small', id: 'contador-marcadas', role: 'status' });
    const desenharMarcadas = () => {
      esvaziar(listaMarcadas);
      contador.textContent = `${mm.marcadas.length} de ${LIMITE_MARCADAS} linhas marcadas.`;
      if (!mm.marcadas.length) listaMarcadas.append(criar('li', {}, 'Nenhuma linha marcada: o relatório traz só a amostra automática.'));
      mm.marcadas.forEach((m, i) => {
        const c = estudo.carreiras.find((x) => x.id === m.carreiraId);
        const b = botao('Desmarcar', { aoClicar: () => { mm.marcadas.splice(i, 1); desenharMarcadas(); desenharResultados(); }, atributos: { 'aria-label': `Desmarcar a linha ${m.codigo} da carreira ${c.nome}` } });
        // o Editor pode ter subido o k depois de marcar: a linha passou a ser protegida e não entra no relatório (nunca some em silêncio)
        const qsC = c.base.linhas.map((l) => { const q = c.base.colunas.indexOf('quantidade'); return q < 0 || l[q] === null || l[q] === '' ? 1 : Number(l[q]); });
        const protegida = !protegerGrupos(qsC, kDoEstudo(estudo)).visiveis.includes(m.linha);
        listaMarcadas.append(criar('li', { class: 'marcada', 'data-marcada': `${m.carreiraId}-${m.linha}` },
          criar('div', { class: 'marcada__topo' }, criar('span', {}, `${m.codigo} · ${c.nome}`), b),
          protegida ? criar('p', { class: 'small', 'data-marcada-protegida': '' }, 'Esta linha passou a ser protegida (grupo pequeno) e não entra no relatório.') : null,
          protegida ? null : mesesExtras(m)));
      });
    };
    const focarLinha = (m) => { const li = [...listaMarcadas.children].find((x) => x.dataset.marcada === `${m.carreiraId}-${m.linha}`); (li?.querySelector('select') ?? li?.querySelector('button'))?.focus(); };
    /** Meses a mais (até 6) com a conta escrita, além dos meses-chave da linha (docs/dados/memoria-calculo.md, seção 9.2). */
    const mesesExtras = (m) => {
      const caixa = criar('div', { class: 'marcada__meses' });
      const chaves = mesesChaveDeLinha(res, m.carreiraId, m.linha, { estudo });
      caixa.append(criar('p', { class: 'small muted' }, `A conta escrita sai nos meses-chave (${chaves.map(mesBr).join(', ')}) e nos meses que você acrescentar (até ${LIMITE_MESES_EXTRAS}).`));
      if (m.meses.length) {
        const ul = criar('ul', { class: 'chips-meses', 'aria-label': `Meses a mais da linha ${m.codigo}` });
        for (const mes of m.meses) {
          ul.append(criar('li', {}, criar('span', {}, mesBr(mes)),
            botao('Remover', { variante: 'link', aoClicar: () => { m.meses = m.meses.filter((x) => x !== mes); desenharMarcadas(); focarLinha(m); }, atributos: { 'aria-label': `Remover o mês ${mesBr(mes)} da linha ${m.codigo}` } })));
        }
        caixa.append(ul);
      }
      if (m.meses.length >= LIMITE_MESES_EXTRAS) { caixa.append(criar('p', { class: 'small muted' }, `Limite de ${LIMITE_MESES_EXTRAS} meses a mais nesta linha.`)); return caixa; }
      const livres = res.meses.filter((x) => !chaves.includes(x) && !m.meses.includes(x));
      const sel = campo({
        rotulo: `Mês a acrescentar à linha ${m.codigo}`, tipo: 'selecao', valor: '', classe: 'campo-curto',
        opcoes: [{ valor: '', texto: 'Escolha um mês' }, ...livres.map((x) => ({ valor: x, texto: mesBr(x) }))],
      });
      const add = botao('Acrescentar mês', { aoClicar: () => {
        const v = sel.entrada.value;
        if (!v || m.meses.length >= LIMITE_MESES_EXTRAS) return;
        m.meses = [...m.meses, v].sort();
        desenharMarcadas();
        focarLinha(m);
      }, atributos: { 'aria-label': `Acrescentar o mês escolhido à linha ${m.codigo}` } });
      caixa.append(criar('div', { class: 'acoes' }, sel.no, add));
      return caixa;
    };
    const desenharResultados = () => {
      esvaziar(resultados);
      const car = estudo.carreiras[mm.carreira];
      const k = kDoEstudo(estudo);
      const { achadas, grupo, abaixoDeK, protegidaNaBusca } = linhasDaBase(car, mm.busca, k);
      const notaGrupo = grupo ? criar('p', { class: 'small', 'data-grupos-pequenos': '' }, `${rotuloGruposPequenos(grupo)}: ${abaixoDeK ? `esta carreira tem menos de ${k} pessoas, e as linhas dela` : `as linhas com menos de ${k} pessoas`} não podem ser marcadas, porque a conta mostraria a situação de poucas pessoas.`) : null;
      if (notaGrupo) resultados.append(notaGrupo);
      if (!achadas.length) { resultados.append(criar('p', { class: 'muted small', 'data-busca-vazia': '' }, protegidaNaBusca ? 'Linha protegida (grupo pequeno): não pode ser marcada.' : 'Nenhuma linha encontrada com esse código.')); return; }
      const cheio = mm.marcadas.length >= LIMITE_MARCADAS;
      const ul = criar('ul', { class: 'lista-marcadas' });
      for (const a of achadas) {
        const marcada = mm.marcadas.some((m) => m.carreiraId === car.id && m.linha === a.l);
        const b = botao(marcada ? 'Marcada' : 'Marcar', {
          desabilitado: marcada || cheio, atributos: { 'aria-label': `${marcada ? 'Linha já marcada' : 'Marcar'}: ${a.codigo}, carreira ${car.nome}` },
          aoClicar: () => { mm.marcadas.push({ carreiraId: car.id, linha: a.l, codigo: a.codigo, meses: [] }); desenharMarcadas(); desenharResultados(); },
        });
        ul.append(criar('li', {}, criar('span', {}, `${a.codigo} · ${a.q} ${a.q === 1 ? 'pessoa' : 'pessoas'}`), b));
      }
      resultados.append(ul);
      if (cheio) resultados.append(criar('p', { class: 'small muted' }, `O limite é de ${LIMITE_MARCADAS} linhas por relatório. Desmarque uma para marcar outra.`));
      if (achadas.length === MAX_RESULTADOS) resultados.append(criar('p', { class: 'small muted' }, `Mostrando as primeiras ${MAX_RESULTADOS} linhas. Digite parte do código para achar outra.`));
    };
    const selCarr = campo({
      rotulo: 'Carreira', tipo: 'selecao', valor: String(mm.carreira), classe: 'campo-curto',
      opcoes: estudo.carreiras.map((c, i) => ({ valor: String(i), texto: nomeCarr(i) })), aoMudar: (v) => { mm.carreira = Number(v); desenharResultados(); },
    });
    const busca = campo({ rotulo: 'Buscar pelo código da linha', valor: mm.busca, classe: 'campo-curto', maxlength: 40, aoMudar: (v) => { mm.busca = v; desenharResultados(); } });
    area.append(secao('Linhas da base para o relatório', selCarr.no, busca.no, resultados, criar('h3', {}, 'Linhas marcadas'), contador, listaMarcadas));
    desenharMarcadas();
    desenharResultados();

    // ---- geração
    const status = criar('div', { 'aria-live': 'polite', class: 'area-exportacao' });
    const barra = criar('progress', { max: '100', value: '0', 'aria-label': 'Progresso do relatório', hidden: true });
    const texto = criar('p', { class: 'small muted', hidden: true });
    const cancelar = botao('Cancelar', { atributos: { id: 'btn-cancelar-memoria', hidden: true }, aoClicar: () => cancelarGeracao?.() });
    const bExcel = botao('Baixar Excel da Memória de Cálculo', { variante: 'prim', atributos: { id: 'btn-memoria-excel' } });
    const bDoc = botao('Abrir documento para imprimir ou salvar em PDF', { variante: 'fant', atributos: { id: 'btn-memoria-documento' } });
    const ocupado = (sim, msg = '') => {
      bExcel.disabled = sim; bDoc.disabled = sim;
      barra.hidden = !sim; texto.hidden = !sim; cancelar.hidden = !sim;
      texto.textContent = msg;
    };
    async function executar(tipo) {
      esvaziar(status);
      ocupado(true, 'Preparando a Memória de Cálculo…');
      const edicao = estado.edicao;
      let cancelado = false;
      let g = null;
      // "Cancelar" vale desde o primeiro instante (antes mesmo de o pedido ao motor existir) e até o fim da montagem do Excel
      cancelarGeracao = () => { cancelado = true; g?.cancelar(); };
      try {
        const impressao = await impressaoDigital(estudo);
        if (cancelado) throw { cancelado: true };
        g = gerarRelatorio({
          estudo, res, marcadas: mm.marcadas, impressao, geradoEm: new Date(),
          aoProgresso: ({ fracao, texto: t }) => { barra.value = Math.round(fracao * 100); texto.textContent = `${t}…`; },
        });
        const { relatorio, fonte } = await g.promessa;
        if (cancelado) throw { cancelado: true };
        if (tipo === 'excel') {
          barra.value = 100;
          const { blob, nome } = await montarExcelDaMemoria({ estudo, res, relatorio, edicao, cancelado: () => cancelado, aoProgresso: (t) => { texto.textContent = `${t}.`; } });
          Object.assign(ultimoRelatorio, { relatorio, fonte, estudo, edicao });
          baixar(nome, blob);
          status.append(faixa('ok', `Excel gerado: ${nome}.`));
        } else {
          Object.assign(ultimoRelatorio, { relatorio, fonte, estudo, edicao });
          status.append(faixa('ok', 'Documento pronto. Abrindo a página de impressão.'));
          window.location.hash = '#/memoria-documento';
        }
        if (!relatorio.confere) status.append(faixa('erro', 'A memória não confere com o total em alguma camada. Veja a aba "M11 Conferência" e não use este relatório.'));
        if (relatorio.linhasAviso) status.append(faixa('aviso', relatorio.linhasAviso));
        if (relatorio.meta.marcadasOmitidas) status.append(faixa('aviso', `${relatorio.meta.marcadasOmitidas} ${relatorio.meta.marcadasOmitidas === 1 ? 'linha marcada ficou' : 'linhas marcadas ficaram'} de fora do relatório por serem de grupo pequeno.`));
        if (tipo === 'excel' && relatorio.contasForaDoDocumento > 0) status.append(faixa('info', `O documento para imprimir traz até ${LIMITE_CONTAS_DOCUMENTO} contas do mês; as outras ${relatorio.contasForaDoDocumento} ficam só no Excel.`));
      } catch (e) {
        if (e?.cancelado) status.append(faixa('info', 'Geração cancelada. Nada foi alterado no estudo e nenhum arquivo foi baixado.'));
        else status.append(faixa('erro', criar('strong', {}, 'Não foi possível montar o relatório. '), e?.erros ? mensagemDeErro(e) : 'Tente de novo; se continuar, exporte o JSON do estudo para não perder o trabalho.'));
      } finally {
        cancelarGeracao = null;
        ocupado(false);
      }
    }
    bExcel.addEventListener('click', () => executar('excel'));
    bDoc.addEventListener('click', () => executar('documento'));
    area.append(secao('Gerar o relatório', criar('p', {}, 'O Excel traz as abas M0 a M14 (M12 e M13 só quando há base de inativos ou LRF; M14 só quando alguma trilha tem atraso médio decimal) depois das abas de resultados, com a fórmula escrita em texto (nenhuma célula é fórmula do Excel). O documento traz método, premissas, contas por camada e a conta mês a mês das linhas escolhidas.'),
      criar('div', { class: 'acoes' }, bExcel, bDoc), barra, texto, criar('div', { class: 'acoes' }, cancelar), status));
    area.append(criar('p', { class: 'small muted' }, `Dados do relatório: ${estudo.tipo_dados === 'ficticio' ? 'Dados fictícios' : 'Real anonimizado'}. Nenhum nome ou documento de pessoa entra no relatório; as linhas aparecem pelo código, pela carreira, pela posição e pela quantidade.`));
  }

  await desenhar();
  return () => { cancelarGeracao?.(); };
}
