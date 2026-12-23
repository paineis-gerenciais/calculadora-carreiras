// Geração do relatório da Memória de Cálculo (etapa 1A, PR 2; ADR 0003, Emenda 1): pede ao worker o detalhe por carreira (se o
// resultado não guardou as linhas), escolhe a amostra, rastreia as linhas em lotes de 10 (só os meses-chave e os meses extras têm a
// conta escrita) e monta o relatório. Cada lote é reduzido a dados compactos antes do próximo (limite de memória). "Cancelar"
// encerra o worker e vale também na montagem do Excel (entre as etapas e, na gravação do arquivo, ao terminar: nada é baixado).
//
// Estudo acima do teto de valores de `linhas` (parecer de segurança, C1): o detalhe de todas as carreiras NÃO é juntado na thread
// principal. A amostra é escolhida carreira a carreira (só as melhores linhas de cada uma ficam guardadas), a aba M5 sai do
// relatório com aviso e o número de pedidos ao worker fica em no máximo dois por carreira.
import { COMPONENTES, LIMITES } from '../motor/constantes.js';
import { kDoEstudo } from '../motor/protecao.js';
import { protegerLinhas } from '../motor/memoria.js';
import { resultadoDoMotor } from './inativos.js';
import { pedirDelta, temDelta } from './memoria-delta.js';
import { amostraDaBase, criarFonte, linhasFaltando } from '../exportacao/memoria-dados.js';
import { extrairRastro, linhasParaContaInativos, lotes, montarRelatorio, planejar } from '../exportacao/memoria-relatorio.js';
import { guardarContas, pedirContasInativos } from './conta-inativos-cliente.js';
import { detalharCarreira, rastrear } from './memoria-cliente.js';

/** Último relatório gerado, para a tela do documento (some se o estudo mudar). */
export const ultimoRelatorio = { relatorio: null, estudo: null, edicao: null };

const K = COMPONENTES.length;
/** Cede a vez à tela (uma tarefa nova do navegador): cliques em "Cancelar" e o desenho do progresso passam a ser tratados. */
export const ceder = () => new Promise((ok) => setTimeout(ok, 0));

/** Valores de `linhas` que faltam (linhas × exercícios × componentes de cada par carreira e cenário sem detalhe), contados antes de pedir. */
export function valoresFaltando(f, estudo) {
  let total = 0;
  for (const x of linhasFaltando(f)) {
    const car = estudo.carreiras.find((c) => c.id === x.carreiraId);
    total += (car?.base.linhas.length ?? 0) * f.res.exercicios.length * K;
  }
  return total;
}

const totalDaLinha = (lin, l) => {
  let s = 0;
  for (let e = 0; e < lin.exercicios; e++) s += lin.valores[(l * lin.exercicios + e) * lin.componentes + K - 1];
  return s;
};

/**
 * Cópia de `linhas` que guarda o valor só das linhas `mantidas`; as demais valem 0 (a amostra só olha as melhores, escolhidas antes).
 * Os códigos e as quantidades ficam inteiros (são pequenos): a proteção de grupos pequenos vê a base toda.
 */
function linhasEsparsas(lin, mantidas) {
  const guardado = {};
  for (const l of mantidas) {
    for (let e = 0; e < lin.exercicios; e++) {
      for (let k = 0; k < lin.componentes; k++) { const i = (l * lin.exercicios + e) * lin.componentes + k; guardado[i] = lin.valores[i]; }
    }
  }
  return {
    n: lin.n, codigos: lin.codigos, quantidades: lin.quantidades, projetadas: lin.projetadas, exercicios: lin.exercicios, componentes: lin.componentes,
    valores: new Proxy(guardado, { get: (alvo, chave) => alvo[chave] ?? 0 }),
  };
}

/**
 * Amostra automática sem juntar o detalhe de todas as carreiras: para cada carreira pede o detalhe do cenário atual e da primeira
 * proposta (um par por vez), escolhe a linha de maior custo e a de maior impacto entre as visíveis (empate: menor índice), guarda só
 * essas e solta o resto. Em seguida a regra da amostra (motor) roda sobre os valores guardados e dá o mesmo resultado do conjunto inteiro.
 */
export async function amostraPorCarreira({ f, estudo, pedirDetalhe, checar, aoProgresso = null }) {
  const res = f.res;
  const esparsas = new Map();
  for (const [i, car] of res.carreiras.entries()) {
    checar();
    const atual = car.cenarios.find((c) => c.papel === 'atual');
    const prop = car.cenarios.find((c) => c.papel === 'proposta') ?? null;
    const linAtual = atual.linhas ?? await pedirDetalhe(car.id, atual.id);
    const linProp = prop ? (prop.linhas ?? await pedirDetalhe(car.id, prop.id)) : null;
    let melhorCusto = null;
    let melhorImpacto = null;
    const projetadas = new Set(linAtual.projetadas ?? []); // ingressantes projetados não têm conta rastreável: nunca entram na amostra
    for (const l of protegerLinhas(linAtual, kDoEstudo(estudo)).visiveis) {
      if (projetadas.has(l)) continue;
      const c = totalDaLinha(linAtual, l);
      if (melhorCusto === null || c > melhorCusto.v) melhorCusto = { l, v: c };
      if (linProp) {
        const d = Math.abs(totalDaLinha(linProp, l) - c);
        if (melhorImpacto === null || d > melhorImpacto.v) melhorImpacto = { l, v: d };
      }
    }
    const mantidas = [...new Set([melhorCusto?.l, melhorImpacto?.l].filter((x) => x !== undefined))];
    esparsas.set(car.id, { atual: linhasEsparsas(linAtual, mantidas), proposta: linProp ? linhasEsparsas(linProp, mantidas) : null, propId: prop?.id ?? null });
    aoProgresso?.((i + 1) / res.carreiras.length);
  }
  const reduzido = {
    ...res,
    carreiras: res.carreiras.map((c) => {
      const e = esparsas.get(c.id);
      return { ...c, cenarios: c.cenarios.map((cen) => (cen.papel === 'atual' ? { ...cen, linhas: e.atual } : cen.id === e.propId ? { ...cen, linhas: e.proposta } : cen)) };
    }),
  };
  return amostraDaBase(reduzido, { k: kDoEstudo(estudo), estudo });
}

/**
 * Gera o relatório. `entrada`: `{estudo, res, marcadas, impressao, geradoEm, aoProgresso, tetoValores}`; `criar` só para testes
 * (fábrica de worker). `marcadas[i]`: `{carreiraId, linha, meses?}` (até 6 meses extras por linha). Retorna `{promessa, cancelar}`;
 * a promessa resolve com `{relatorio, fonte, reduzido}` ou rejeita com `{erros}` ou `{cancelado: true}`.
 */
export function gerarRelatorio({ estudo, res: resultado, marcadas = [], impressao = null, geradoEm = new Date(), aoProgresso = null, tetoValores = LIMITES.valoresLinhas }, criar = undefined) {
  const res = resultadoDoMotor(resultado); // a Memória conta o que o motor rastreia (os ativos); ver ui/inativos.js
  let cancelado = false;
  let pedido = null;
  const cancelar = () => { cancelado = true; pedido?.cancelar(); };
  const checar = () => { if (cancelado) throw { cancelado: true }; };
  const promessa = (async () => {
    const f = criarFonte(res, estudo);
    const prog = (fracao, texto) => aoProgresso?.({ fracao, texto });
    // `comDelta`: o detalhe traz também o δ das linhas (só quando a aba M5 vai existir; a amostra por carreira não precisa dele)
    const pedirDetalhe = async (carreiraId, cenarioId, comDelta = false) => {
      checar();
      pedido = detalharCarreira(estudo, carreiraId, cenarioId, null, criar, comDelta);
      const det = await pedido.promessa;
      checar();
      if (comDelta && det.deltaLinhas) f.deltaDetalhes.set(`${carreiraId}|${cenarioId}`, det.deltaLinhas);
      return det.linhas;
    };
    // δ de todas as camadas: segundo cálculo no worker (Emenda 2), com progresso; o resultado guarda o δ até o estudo mudar
    if (!temDelta(res)) {
      prog(0, 'Calculando a diferença de arredondamento (δ)');
      pedido = pedirDelta(estudo, res, ({ feitas, total }) => prog(total ? 0.1 * (feitas / total) : 0, 'Calculando a diferença de arredondamento (δ)'), criar);
      await pedido.promessa;
    }
    checar();
    prog(0.1, 'Preparando as linhas da base');
    const faltando = linhasFaltando(f);
    // teto calculado antes de pedir qualquer detalhe: acima dele, o conjunto inteiro das linhas não é montado
    const reduzido = faltando.length > 0 && valoresFaltando(f, estudo) > tetoValores;
    let amostra;
    if (reduzido) {
      amostra = await amostraPorCarreira({ f, estudo, pedirDetalhe, checar, aoProgresso: (x) => prog(0.1 + 0.3 * x, 'Escolhendo a amostra, carreira a carreira') });
    } else {
      for (const [i, x] of faltando.entries()) {
        f.detalhes.set(`${x.carreiraId}|${x.cenarioId}`, await pedirDetalhe(x.carreiraId, x.cenarioId, true));
        prog(0.1 + 0.3 * ((i + 1) / faltando.length), 'Preparando as linhas da base');
      }
    }
    checar();
    const plano = planejar(f, estudo, marcadas, { amostra });
    const grupos = lotes(plano.alvos);
    const rastros = [];
    for (const [i, grupo] of grupos.entries()) {
      checar();
      pedido = rastrear(estudo, grupo.map((a) => ({ carreiraId: a.carreiraId, linha: a.linha, meses: a.meses, mesesExtras: a.mesesExtras })), null, criar);
      const memoria = await pedido.promessa;
      rastros.push(...extrairRastro(f, memoria, grupo));
      prog(0.4 + 0.6 * ((i + 1) / grupos.length), `Conferindo as contas do mês (${i + 1} de ${grupos.length})`);
    }
    // conta escrita das linhas da base de inativos: no worker, só das linhas que o relatório mostra (A7-2)
    const alvosIna = linhasParaContaInativos(f);
    for (const [carreiraId, linhas] of Object.entries(alvosIna.porCarreira)) {
      checar();
      prog(0.95, `Calculando a conta dos inativos (${linhas.length} ${linhas.length === 1 ? 'linha' : 'linhas'})`);
      pedido = pedirContasInativos(estudo, carreiraId, linhas, null);
      guardarContas(f, await pedido.promessa);
    }
    checar();
    const relatorio = montarRelatorio({ f, estudo, impressao, geradoEm, plano, rastros });
    prog(1, 'Pronto');
    return { relatorio, fonte: f, reduzido };
  })();
  return { promessa, cancelar };
}

/**
 * Monta o arquivo Excel (abas de resultados, M0 a M11 e gravação) cedendo a vez à tela entre as etapas, para que "Cancelar" valha
 * de verdade. `cancelado()` diz se o usuário cancelou. A gravação do arquivo (biblioteca) é uma tarefa só e não dá para interrompê-la
 * no meio: quando ela termina, a tela trata o clique que ficou na fila e, se foi cancelado, o arquivo é descartado (nada é baixado).
 * Retorna `{blob, nome}`. `modulos` só para testes.
 */
export async function montarExcelDaMemoria({ estudo, res, relatorio, edicao, cancelado, aoProgresso = null }, modulos = null) {
  const checar = () => { if (cancelado()) throw { cancelado: true }; };
  const prog = (texto) => aoProgresso?.(texto);
  prog('Montando as abas do Excel');
  const [{ gerarXlsx }, { montarAbas }, { montarAbasMemoria }, { evolucaoParaExportar, nomeArquivo }] = modulos ?? await Promise.all([
    import('../externos/xlsx-escrita.js'), import('../exportacao/excel.js'), import('../exportacao/memoria-excel.js'), import('../exportacao/dados.js'),
  ]);
  await ceder();
  checar();
  const m = { estudo, res, impressao: relatorio.meta.impressao, geradoEm: relatorio.meta.geradoEm, evolucao: evolucaoParaExportar(estudo, edicao) };
  const abasResultados = montarAbas(m);
  await ceder();
  checar();
  const abasMemoria = montarAbasMemoria(m, relatorio);
  prog('Gravando o arquivo Excel (se você cancelar agora, o arquivo é descartado ao terminar)');
  await ceder();
  checar();
  const blob = await gerarXlsx([...abasResultados, ...abasMemoria]);
  await ceder(); // deixa o clique em "Cancelar" feito durante a gravação ser tratado antes de baixar
  checar();
  return { blob, nome: nomeArquivo('memoria-de-calculo', estudo.estudo.nome, 'xlsx', relatorio.meta.impressao, relatorio.meta.geradoEm) };
}
