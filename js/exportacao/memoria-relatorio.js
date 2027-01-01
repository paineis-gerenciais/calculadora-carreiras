// Relatório da Memória de Cálculo (etapa 1A, PR 2; ADR 0003, seção 8; docs/dados/memoria-calculo.md, seções 8 e 9): escolhe as
// linhas (marcadas e amostra automática), reduz cada rastreio a dados compactos e monta o relatório que o Excel (abas M0 a M11)
// e o documento para imprimir usam. Sem DOM. Cada tabela traz a soma das partes e a diferença contra o valor de cima.
import { COMPONENTES } from '../motor/constantes.js';
import { NOTA_SOMA_COM_OMITIDOS, avisoGrupoJuntado, avisoValorOmitido, protegerGrupos, rotuloGruposPequenos } from '../motor/protecao.js';
import { mesesChaveDeLinha } from '../motor/memoria.js';
import { CATALOGO } from '../motor/memoria/catalogo.js';
import { premissasCompletas } from './premissas-etapa6.js';
import { contaLrf } from '../motor/lrf.js';
import { contaAtrasoDecimal } from '../motor/atraso.js';
import { humanizarConta } from '../ui/lrf-formato.js';
import { porExercicio } from '../motor/agregacoes.js';
import {
  avisoGrupoPequeno, COMP_SOMAVEIS, linhaPodeAparecer, quantidadesDaBase, FRASE_USO, LIMITE_CONTAS_DOCUMENTO, LIMITE_MARCADAS, VERSAO_APP, VERSAO_ESPECIFICACAO,
  NOME_INATIVOS_A_PARTE, nomeInativos, linhasDosInativos, fonteAParte, fonteTemBlocoInativos, amostraDaBase, baseIdDe, fonteTemInativos, componentesDoMes, insumosDoMes, contaDoMes, deltaDe, deltaEmReais, indiceNos, infoLinha, nomeComp, resultadoComLinhas, valorDe,
} from './memoria-dados.js';

/** Linhas da base de inativos com conta escrita no relatório. */
export const LIMITE_LINHAS_INATIVOS = 30;
/**
 * Linhas da base de inativos (`INAT-`) que ganham conta escrita: só as com `k` beneficiários ou mais, até `LIMITE_LINHAS_INATIVOS`.
 * `{porCarreira: {carreiraId: [índice na base]}, corte}`; o relatório e `gerarRelatorio` usam a mesma escolha.
 */
export function linhasParaContaInativos(f) {
  const porCarreira = {};
  let contadas = 0;
  let corte = false;
  for (const car of f.res.carreiras) {
    const lin = linhasDosInativos(car.cenarios.find((x) => x.papel === 'atual') ?? car.cenarios[0]);
    if (!lin) continue;
    for (let l = 0; l < lin.n && String(lin.codigos[l]).startsWith('INAT-'); l++) {
      if (lin.quantidades[l] < f.k) continue;
      if (contadas >= LIMITE_LINHAS_INATIVOS) { corte = true; break; }
      (porCarreira[car.id] ??= []).push(l);
      contadas++;
    }
  }
  return { porCarreira, corte };
}
export const COLUNAS_M5 = 19; // colunas da aba M5 (memoria-excel.js)
export const LIMITE_CELULAS_M5 = 2000000; // células da aba M5 (ADR 0003, seção 8.1), contadas antes de montar; acima, só os 3 primeiros exercícios e, se ainda passar, sem a aba
export const LIMITE_MESES_EXTRAS = 6; // meses que o usuário pode acrescentar a cada linha marcada (docs/dados/memoria-calculo.md, seção 9.2)
export const LINHAS_POR_LOTE = 10;
const K = COMPONENTES.length;

const FRASES_ORIGEM = Object.freeze({ marcada: 'marcada pelo usuário', amostra: 'amostra automática' });

/** Meses acrescentados pelo usuário a uma linha marcada: só meses do horizonte, sem repetição, no máximo `LIMITE_MESES_EXTRAS`. */
export function mesesExtrasValidos(res, extras = []) {
  return [...new Set((extras ?? []).filter((m) => res.meses.includes(m)))].sort().slice(0, LIMITE_MESES_EXTRAS);
}

/**
 * Planejamento do relatório: linhas marcadas (até 20) primeiro, depois a amostra automática (até 12). Cada alvo traz os meses
 * com a conta escrita (os 3 meses-chave e até 6 meses a mais por linha marcada, `marcadas[i].meses`). Uma linha marcada e também
 * da amostra entra uma vez, com as duas origens. `opcoes.amostra`: amostra já escolhida (estudo acima do teto de `linhas`,
 * quando o conjunto inteiro das linhas não pode ser montado de uma vez).
 */
export function planejar(f, estudo, marcadas = [], opcoes = {}) {
  if (marcadas.length > LIMITE_MARCADAS) throw new Error(`No máximo ${LIMITE_MARCADAS} linhas marcadas.`);
  // proteção de grupos pequenos: uma linha de grupo pequeno não pode ser escolhida (a conta mostraria a situação de poucas pessoas)
  const permitidas = marcadas.filter((m) => linhaPodeAparecer(f, m.carreiraId, m.linha));
  const marcadasOmitidas = marcadas.length - permitidas.length;
  marcadas = permitidas;
  const amostra = opcoes.amostra ?? amostraDaBase(resultadoComLinhas(f), { k: f.k, estudo });
  const alvos = new Map();
  const entrar = (carreiraId, linha, origem, meses, motivos = [], extras = []) => {
    const chave = `${carreiraId}|${linha}`;
    let a = alvos.get(chave);
    if (!a) {
      a = { carreiraId, linha, meses: new Set(), mesesExtras: new Set(), origens: [], motivos: [] };
      alvos.set(chave, a);
    }
    if (!a.origens.includes(origem)) a.origens.push(origem);
    for (const m of meses) a.meses.add(m);
    for (const m of extras) a.mesesExtras.add(m);
    for (const m of motivos) a.motivos.push(m.frase);
  };
  for (const m of marcadas) entrar(m.carreiraId, m.linha, 'marcada', mesesChaveDeLinha(f.res, m.carreiraId, m.linha, { estudo }), [], mesesExtrasValidos(f.res, m.meses));
  for (const l of amostra.linhas) entrar(l.carreiraId, l.linha, 'amostra', l.mesesChave, l.motivos);
  // `meses`: meses-chave (K1 a K3); `mesesExtras`: os que o usuário acrescentou, sem repetir os chave (rastreio: `alvos[].mesesExtras`)
  const lista = [...alvos.values()].map((a) => ({ ...a, meses: [...a.meses].sort(), mesesExtras: [...a.mesesExtras].filter((m) => !a.meses.has(m)).sort() }));
  return { amostra, alvos: lista, marcadasOmitidas };
}

/** Lotes de pedidos de rastreio (`rastrearLinhas`): até LINHAS_POR_LOTE linhas por pedido, só com os meses que têm conta escrita. */
export function lotes(alvos, tamanho = LINHAS_POR_LOTE) {
  const l = [];
  for (let i = 0; i < alvos.length; i += tamanho) l.push(alvos.slice(i, i + tamanho));
  return l;
}

/**
 * Reduz a resposta de um rastreio aos dados do relatório: para cada linha e cenário, o total e os cinco componentes de todos
 * os meses e a conta escrita dos meses-chave. A `Memoria` inteira é descartada em seguida (limite de memória, Emenda 1).
 */
export function extrairRastro(f, memoria, alvos) {
  const nos = indiceNos(memoria);
  const saida = [];
  for (const a of alvos) {
    const { i, carr } = f.porId.get(a.carreiraId);
    const cenarios = carr.cenarios.map((cen, ci) => {
      const base = `${i}/${a.linha}/${ci}`;
      // atraso médio decimal (22.1): a linha vale a soma das sub-linhas (ids `.../<linha>~s<n>/...`); sem sub-linha, o id simples
      const bases = [];
      for (let n = 1; n <= 8; n++) { const b = `${i}/${a.linha}~s${n}/${ci}`; if (f.res.meses.some((mes) => nos.has(`${b}/${mes}`))) bases.push(b); else break; }
      if (!bases.length) bases.push(base);
      const mesAMes = f.res.meses.map((mes, t) => {
        const partes = bases.map((b) => componentesDoMes(nos, b, mes));
        const c = partes.length === 1 ? partes[0] : (partes.some((x) => x === null) ? null
          : Object.fromEntries(['total', ...COMP_SOMAVEIS].map((k) => [k, partes.reduce((s, x) => s + x[k], 0)])));
        return { mes, ex: f.res.exercicios.find((e) => t >= e.inicio && t <= e.fim).ano, ...c, insumos: insumosDoMes(nos, bases, mes) };
      });
      const contas = {};
      for (const mes of [...a.meses, ...(a.mesesExtras ?? [])]) {
        if (bases.length === 1) {
          const c = contaDoMes(nos, bases[0], mes);
          if (c) contas[mes] = c;
        } else {
          // a conta escrita é de cada sub-linha (aba M14 traz a divisão): aqui só o total do mês, sem passos
          const cs = bases.map((b) => contaDoMes(nos, b, mes));
          if (cs.every(Boolean)) contas[mes] = { mes, total: cs.reduce((s, x) => s + x.total, 0), semDetalhe: true, subLinhas: cs.length, passos: [], posicoes: [], celulas: [], eventos: [] };
        }
      }
      return { cenarioId: cen.id, papel: cen.papel, nome: cen.nome, inicioVigencia: cen.inicioVigencia ?? null, mesAMes, contas };
    });
    saida.push({ carreiraId: a.carreiraId, linha: a.linha, cenarios });
  }
  return saida;
}

// ------------------------------------------------------------------------------------------- montagem

const soma = (xs) => xs.reduce((s, x) => s + x, 0);
const FORMULA_COMP = Object.freeze({
  vencimento: CATALOGO['nucleo.vencimento'].formula, parcelas: CATALOGO['nucleo.parcelas'].formula,
  decimo_terceiro: CATALOGO['nucleo.d13_dezembro'].formula, terco_ferias: CATALOGO['nucleo.ferias'].formula, encargos: CATALOGO['nucleo.encargos'].formula,
});

export function posicaoInicial(estudo, carrId, linha) {
  const car = estudo.carreiras.find((c) => c.id === carrId);
  const cols = car.base.colunas;
  const cel = car.base.linhas[linha];
  const g = (n) => { const i = cols.indexOf(n); return i < 0 || cel[i] === null || cel[i] === '' ? null : cel[i]; };
  let p1 = g('posicao_eixo1');
  let p2 = g('posicao_eixo2');
  // ingressante pelo cargo (#30): sem posição na base, vale a posição do cargo no cenário atual, como no motor
  const cargo = g('cargo');
  if (p1 === null && p2 === null && cargo !== null) {
    const atual = car.cenarios.find((c) => c.papel === 'atual');
    const gc = (atual?.regras?.cargos ?? []).find((x) => x.codigo === cargo);
    if (gc) { p1 = gc.posicao_eixo1; p2 = gc.posicao_eixo2; }
  }
  const posicao = p1 === null && p2 === null && cargo !== null ? `cargo ${cargo}` : `${p1}-${p2}`;
  return { posicao, mc1: g('meses_cumpridos_eixo1'), mc2: g('meses_cumpridos_eixo2') };
}

/**
 * Monta o relatório. `entrada`: `{f, estudo, impressao, geradoEm, plano, rastros}` com `plano` de `planejar` e `rastros` (lista de
 * `extrairRastro`). Retorna os blocos usados pelo Excel e pelo documento; nenhum número é calculado aqui além de somas de
 * valores já arredondados, sempre conferidas contra o valor de cima.
 */
export function montarRelatorio({ f, estudo, impressao, geradoEm, plano, rastros, limiteCelulasM5 = LIMITE_CELULAS_M5 }) {
  const res = f.res;
  const ficticio = estudo.tipo_dados === 'ficticio';
  const porRastro = new Map(rastros.map((r) => [`${r.carreiraId}|${r.linha}`, r]));
  const nomeCarr = (id) => res.carreiras.find((c) => c.id === id).nome;
  const comuns = res.carreiras[0].cenarios.filter((c) => res.carreiras.every((x) => x.cenarios.some((y) => y.id === c.id && y.papel === c.papel)));
  const exs = res.exercicios;
  const R = { ficticio, avisos: res.avisos ?? [], limites: [] };
  /** Soma exata e δ (reais) de um valor da camada, ou null se o resultado não tem δ (a planilha deixa a célula vazia; o documento diz "sem δ"). */
  const dl = (valor, endereco) => deltaEmReais(valor, deltaDe(f, endereco));
  R.meta = {
    nomeEstudo: estudo.estudo.nome, ficticio, posicao: estudo.estudo.mes_posicao, geradoEm, impressao: impressao ?? '-', versaoApp: VERSAO_APP,
    versaoEspecificacao: VERSAO_ESPECIFICACAO, horizonte: `${res.meses[0]} a ${res.meses[res.meses.length - 1]}`, meses: res.meses.length,
    exercicios: exs.map((e) => e.ano), fraseUso: FRASE_USO, cenarios: comuns.map((c) => c.nome),
    nMarcadas: plano.alvos.filter((a) => a.origens.includes('marcada')).length, nAmostra: plano.amostra.linhas.length, k: f.k, marcadasOmitidas: plano.marcadasOmitidas ?? 0,
  };
  R.premissas = premissasCompletas(estudo, res);
  // aposentadoria por regra: o total do resto do arquivo (aba "Por exercício") soma ativos e inativos gerados; M2, M3, M4 e M11 mostram os dois
  R.temInativos = fonteTemInativos(f);
  const cenTem = (cenId) => R.temInativos && res.carreiras.every((c) => Array.isArray(c.cenarios.find((x) => x.id === cenId)?.totalComInativos));
  const inativosDe = (cenId, ex, carrId = null) => {
    const a = { cen: cenId, comp: 'total', ex, base: 'inativos' };
    return valorDe(f, carrId ? { ...a, carr: carrId } : a);
  };

  // camada 1
  R.consolidado = [];
  R.exercicios = [];
  R.componentes = [];
  for (const cen of comuns) {
    for (const c of COMPONENTES) {
      const v = valorDe(f, { cen: cen.id, comp: c });
      const s = soma(exs.map((e) => valorDe(f, { cen: cen.id, comp: c, ex: e.ano })));
      R.consolidado.push({ cenario: cen.nome, componente: nomeComp(c), valor: v, somaPartes: s, dif: s - v, meses: res.meses.length, ed: dl(v, { cen: cen.id, comp: c }) });
    }
    if (fonteTemInativos(f)) {
      // aposentadoria por regra: o total com inativos = ativos + inativos gerados (seção 19.5.1); os nós de inativos não têm δ
      const parte = (base) => ({ valor: valorDe(f, { cen: cen.id, comp: 'total', base }), soma: soma(exs.map((e) => valorDe(f, { cen: cen.id, comp: 'total', ex: e.ano, base }))) });
      const ina = parte('inativos');
      const com = parte('com_inativos');
      const ati = valorDe(f, { cen: cen.id, comp: 'total' });
      R.consolidado.push({ cenario: cen.nome, componente: nomeInativos(f), valor: ina.valor, somaPartes: ina.soma, dif: ina.soma - ina.valor, meses: res.meses.length, ed: null });
      R.consolidado.push({ cenario: cen.nome, componente: 'Total com inativos (ativos + inativos gerados)', valor: com.valor, somaPartes: ati + ina.valor, dif: ati + ina.valor - com.valor, meses: res.meses.length, ed: null });
    }
    if (fonteAParte(f) && fonteTemBlocoInativos(f)) {
      // conta à parte (regras de população, 6.8 e 20.4): o bloco dos inativos tem total próprio e não soma ao dos ativos
      const v = valorDe(f, { cen: cen.id, comp: 'total', base: 'inativos' });
      const s = soma(exs.map((e) => valorDe(f, { cen: cen.id, comp: 'total', ex: e.ano, base: 'inativos' })));
      R.consolidado.push({ cenario: cen.nome, componente: NOME_INATIVOS_A_PARTE, valor: v, somaPartes: s, dif: s - v, meses: res.meses.length, ed: null });
    }
    for (const e of exs) {
      const comps = Object.fromEntries(COMPONENTES.map((c) => [c, valorDe(f, { cen: cen.id, comp: c, ex: e.ano })]));
      const s = soma(COMP_SOMAVEIS.map((c) => comps[c]));
      const ina = cenTem(cen.id) ? inativosDe(cen.id, e.ano) : null;
      R.exercicios.push({ cenario: cen.nome, ex: e.ano, meses: e.meses, comps, total: comps.total, inativos: ina, totalComInativos: ina === null ? null : comps.total + ina, somaPartes: s, dif: s - comps.total, obs: e.anteriorVigencia ? 'anterior à vigência' : e.meses < 12 ? 'parcial' : '', ed: dl(comps.total, { cen: cen.id, comp: 'total', ex: e.ano }) });
      for (const c of COMP_SOMAVEIS) {
        const v = comps[c];
        const s2 = soma(res.carreiras.map((x) => valorDe(f, { cen: cen.id, comp: c, ex: e.ano, carr: x.id })));
        R.componentes.push({ cenario: cen.nome, ex: e.ano, componente: nomeComp(c), formula: FORMULA_COMP[c], valor: v, somaPartes: s2, dif: s2 - v, ed: dl(v, { cen: cen.id, comp: c, ex: e.ano }) });
      }
      if (cenTem(cen.id)) {
        const v = inativosDe(cen.id, e.ano);
        const s2 = soma(res.carreiras.map((x) => inativosDe(cen.id, e.ano, x.id)));
        R.componentes.push({ cenario: cen.nome, ex: e.ano, componente: nomeInativos(f), formula: 'proventos, 13º e encargos dos aposentados gerados (linha do componente "Inativos gerados")', valor: v, somaPartes: s2, dif: s2 - v, ed: null });
      }
    }
  }
  // camadas 4 e 5
  R.carreiras = [];
  R.linhas = [];
  R.linhasAviso = null;
  // aba M5: células contadas antes de montar (teto de 2 milhões; ADR 0003, 8.1). Sem `linhas` de todas as carreiras, a aba não é montada.
  let linhasSemDetalhe = false;
  let linhasPorExercicio = 0;
  for (const car of res.carreiras) {
    for (const cen of car.cenarios) {
      const l = f.linhasDe(car.id, cen.id);
      if (l) linhasPorExercicio += l.n; else linhasSemDetalhe = true;
    }
  }
  const celulasM5 = (nEx) => linhasPorExercicio * nEx * COLUNAS_M5;
  const fmt = (n) => n.toLocaleString('pt-BR');
  let exLinhas = exs;
  if (linhasSemDetalhe) {
    exLinhas = [];
    R.linhasAviso = 'A aba "M5 Linha" não foi gerada: o estudo é grande demais para montar o custo de todas as linhas no navegador. As abas M1 a M4, M6 a M11 estão completas, com a amostra e as linhas marcadas; para ver todas as linhas, divida o estudo em partes menores.';
  } else if (celulasM5(exs.length) > limiteCelulasM5) {
    exLinhas = exs.slice(0, 3);
    R.linhasAviso = `A aba "M5 Linha" teria ${fmt(celulasM5(exs.length))} células, acima do limite de ${fmt(limiteCelulasM5)}: ela traz só os 3 primeiros exercícios (${exLinhas.map((e) => e.ano).join(', ')}).`;
    if (celulasM5(exLinhas.length) > limiteCelulasM5) {
      R.linhasAviso = `A aba "M5 Linha" não foi gerada: mesmo com 3 exercícios teria ${fmt(celulasM5(exLinhas.length))} células, acima do limite de ${fmt(limiteCelulasM5)}. As outras abas estão completas.`;
      exLinhas = [];
    }
  }
  for (const car of res.carreiras) {
    const ec = estudo.carreiras.find((c) => c.id === car.id);
    const qs = quantidadesDaBase(estudo, car.id);
    const prot = protegerGrupos(qs, f.k);
    const todasLinhas = qs.map((_, i) => i);
    const grupoPequeno = prot.protegido ?? (prot.nivelLinha ? null : { indices: todasLinhas, n: qs.length, m: soma(qs), omitido: true });
    for (const cen of car.cenarios) {
      const lin = f.linhasDe(car.id, cen.id);
      for (const e of exs) {
        const comps = Object.fromEntries(COMPONENTES.map((c) => [c, valorDe(f, { cen: cen.id, comp: c, ex: e.ano, carr: car.id })]));
        let somaL = null;
        if (lin) { somaL = 0; const ei = exs.indexOf(e); for (let l = 0; l < lin.n; l++) somaL += lin.valores[(l * lin.exercicios + ei) * K + K - 1]; }
        const inaC = cenTem(cen.id) ? inativosDe(cen.id, e.ano, car.id) : null;
        R.carreiras.push({
          cenario: cen.nome, carreira: car.nome, ex: e.ano, comps, total: comps.total, inativos: inaC, totalComInativos: inaC === null ? null : comps.total + inaC, nLinhas: ec.base.linhas.length, pessoas: soma(qs),
          somaLinhas: somaL, inclOmitido: Boolean(grupoPequeno?.omitido), dif: somaL === null ? null : somaL - comps.total, ed: dl(comps.total, { cen: cen.id, comp: 'total', ex: e.ano, carr: car.id }),
        });
      }
      if (!lin) continue;
      for (const e of exLinhas) {
        const ei = exs.indexOf(e);
        const compsDe = (l) => { const c = {}; for (let k = 0; k < K; k++) c[COMPONENTES[k]] = lin.valores[(l * lin.exercicios + ei) * K + k]; return c; };
        for (const l of prot.visiveis) {
          const comps = compsDe(l);
          const p = posicaoInicial(estudo, car.id, l);
          const rastreada = porRastro.get(`${car.id}|${l}`)?.cenarios.find((x) => x.cenarioId === cen.id);
          let somaMeses = null;
          if (rastreada) somaMeses = soma(rastreada.mesAMes.filter((m) => m.ex === e.ano).map((m) => m.total));
          R.linhas.push({
            cenario: cen.nome, carreira: car.nome, ex: e.ano, codigo: String(lin.codigos[l]), ...p, q: qs[l], comps, total: comps.total,
            somaMeses, dif: somaMeses === null ? null : somaMeses - comps.total, ed: dl(comps.total, { cen: cen.id, comp: 'total', ex: e.ano, carr: car.id, linha: l }), obs: '',
          });
        }
        // ingressantes projetados (ING-...): sempre visíveis e fora da contagem de pessoas; sem conta rastreável
        for (const l of lin.projetadas ?? []) {
          const comps = compsDe(l);
          R.linhas.push({
            cenario: cen.nome, carreira: car.nome, ex: e.ano, codigo: String(lin.codigos[l]), posicao: 'Ingressantes (projeção)', mc1: null, mc2: null, q: 0, comps, total: comps.total,
            somaMeses: null, dif: null, ed: dl(comps.total, { cen: cen.id, comp: 'total', ex: e.ano, carr: car.id, linha: l }), obs: 'Ingressantes projetados: não são pessoas da base.',
          });
        }
        if (grupoPequeno) {
          // as linhas com menos de k pessoas viram uma só; se a soma ainda tem menos de k pessoas, o valor é omitido
          const comps = {};
          for (const c of COMPONENTES) comps[c] = 0;
          for (const l of grupoPequeno.indices) { const x = compsDe(l); for (const c of COMPONENTES) comps[c] += x[c]; }
          R.linhas.push({
            cenario: cen.nome, carreira: car.nome, ex: e.ano, codigo: rotuloGruposPequenos(grupoPequeno), posicao: '-', mc1: null, mc2: null, q: grupoPequeno.m,
            comps: grupoPequeno.omitido ? null : comps, total: grupoPequeno.omitido ? null : comps.total, somaMeses: null, dif: null, ed: null,
            obs: grupoPequeno.omitido ? avisoValorOmitido(f.k) : avisoGrupoJuntado(f.k), grupoPequeno: true,
          });
        }
      }
    }
  }
  // amostra e contas
  R.amostra = [];
  let n = 0;
  const ordem = [...plano.alvos].sort((a, b) => (a.origens[0] === b.origens[0] ? 0 : a.origens[0] === 'marcada' ? -1 : 1));
  for (const a of ordem) {
    const info = infoLinha(f, a.carreiraId, a.linha);
    const p = posicaoInicial(estudo, a.carreiraId, a.linha);
    const atual = res.carreiras.find((c) => c.id === a.carreiraId).cenarios.find((c) => c.papel === 'atual');
    n += 1;
    R.amostra.push({
      n, codigo: info.codigo, carreira: nomeCarr(a.carreiraId), posicao: p.posicao, q: info.q,
      origem: a.origens.map((o) => FRASES_ORIGEM[o]).join(' e '), motivo: a.motivos.length ? a.motivos.join('; ') : 'escolha do usuário',
      custoHorizonte: valorDe(f, { cen: atual.id, carr: a.carreiraId, linha: a.linha, comp: 'total' })
        ?? soma(porRastro.get(`${a.carreiraId}|${a.linha}`)?.cenarios.find((c) => c.papel === 'atual')?.mesAMes.map((x) => x.total) ?? []),
      meses: [...a.meses, ...a.mesesExtras].sort(),
      aviso: info.q !== null && info.q < f.k ? avisoGrupoPequeno(f.k) : '',
    });
  }
  R.semAmostra = plano.amostra.semAmostra.map((s) => ({
    carreira: nomeCarr(s.carreiraId),
    motivo: { LIMITE: 'sem amostra por limite (só as 10 carreiras de maior custo entram)', TODAS_ABAIXO_DE_K: `sem amostra: todas as linhas têm menos de ${f.k} pessoas`, SEM_LINHA_VISIVEL: 'sem linha visível' }[s.motivo] ?? s.motivo,
  }));
  R.mesAMes = [];
  R.contas = [];
  ordem.forEach((a, idx) => {
    const r = porRastro.get(`${a.carreiraId}|${a.linha}`);
    if (!r) return;
    const info = infoLinha(f, a.carreiraId, a.linha);
    for (const cen of r.cenarios) {
      for (const m of cen.mesAMes) R.mesAMes.push({ cenario: cen.nome, carreira: nomeCarr(a.carreiraId), codigo: info.codigo, ...m });
    }
    for (const mes of [...a.meses, ...a.mesesExtras].sort()) {
      const cenarios = r.cenarios.filter((c) => c.papel === 'atual' || (c.inicioVigencia && mes >= c.inicioVigencia)).map((c) => ({ cenario: c.nome, ...c.contas[mes] })).filter((c) => c.mes);
      if (cenarios.length) {
        R.contas.push({
          n: idx + 1, carreira: nomeCarr(a.carreiraId), codigo: info.codigo, mes, aviso: info.q !== null && info.q < f.k ? avisoGrupoPequeno(f.k) : '', origem: a.origens.map((o) => FRASES_ORIGEM[o]).join(' e '),
          motivo: a.motivos.length ? a.motivos.join('; ') : 'escolha do usuário', cenarios,
        });
      }
    }
  });
  R.contasNoDocumento = Math.min(R.contas.length, LIMITE_CONTAS_DOCUMENTO);
  R.contasForaDoDocumento = Math.max(0, R.contas.length - LIMITE_CONTAS_DOCUMENTO);
  // conferências (M11)
  R.conferencias = [];
  const conf = (camada, no, pai, somaPartes, comparado = '', valorLa = null, nota = null) => {
    R.conferencias.push({
      camada, no, pai, somaPartes, dif: somaPartes - pai, resultado: somaPartes === pai ? 'confere' : 'NÃO CONFERE',
      comparado, nota, valorLa, difLa: valorLa === null ? null : pai - valorLa,
    });
  };
  for (const cen of comuns) {
    const totais = res.carreiras.map((c) => porExercicio(c.cenarios.find((x) => x.id === cen.id).mensal.total, res).map((x) => x.valor));
    const tem = cenTem(cen.id);
    // com inativos, a aba "Por exercício" mostra o total com inativos: os valores dos ativos comparam com ele menos a coluna de inativos
    const totaisCom = tem ? res.carreiras.map((c) => porExercicio(c.cenarios.find((x) => x.id === cen.id).totalComInativos, res).map((x) => x.valor)) : null;
    const inativosLa = tem ? exs.map((e) => inativosDe(cen.id, e.ano)) : null;
    const compAba = tem ? 'aba "Por exercício": total com inativos menos a coluna "Inativos gerados" (total dos ativos)' : null;
    const ativosLa = (i) => (tem ? soma(totaisCom.map((t) => t[i])) - inativosLa[i] : soma(totais.map((t) => t[i])));
    conf('1 Consolidado', `${cen.nome} · horizonte (total dos ativos)`, valorDe(f, { cen: cen.id, comp: 'total' }), soma(exs.map((e) => valorDe(f, { cen: cen.id, comp: 'total', ex: e.ano }))), compAba ?? 'soma das carreiras na aba "Por exercício"', soma(exs.map((_, i) => ativosLa(i))));
    if (tem) conf('1 Consolidado', `${cen.nome} · horizonte (total com inativos)`, valorDe(f, { cen: cen.id, comp: 'total', base: 'com_inativos' }), soma(exs.map((e) => valorDe(f, { cen: cen.id, comp: 'total', ex: e.ano, base: 'com_inativos' }))), 'soma das carreiras na aba "Por exercício" (total com inativos)', soma(totaisCom.flat()));
    exs.forEach((e, i) => {
      const v = valorDe(f, { cen: cen.id, comp: 'total', ex: e.ano });
      conf('2 Exercício', `${cen.nome} · ${e.ano}${tem ? ' (total dos ativos)' : ''}`, v, soma(COMP_SOMAVEIS.map((c) => valorDe(f, { cen: cen.id, comp: c, ex: e.ano }))), compAba ?? 'aba "Por exercício" (soma das carreiras)', ativosLa(i));
      if (tem) conf('2 Exercício', `${cen.nome} · ${e.ano} (total com inativos)`, valorDe(f, { cen: cen.id, comp: 'total', ex: e.ano, base: 'com_inativos' }), v + inativosLa[i], 'aba "Por exercício" (total com inativos, soma das carreiras)', soma(totaisCom.map((t) => t[i])));
      for (const c of COMP_SOMAVEIS) conf('3 Componente', `${cen.nome} · ${e.ano} · ${nomeComp(c)}`, valorDe(f, { cen: cen.id, comp: c, ex: e.ano }), soma(res.carreiras.map((x) => valorDe(f, { cen: cen.id, comp: c, ex: e.ano, carr: x.id }))));
    });
  }
  for (const c of R.carreiras) if (c.somaLinhas !== null) conf('4 Carreira', `${c.cenario} · ${c.carreira} · ${c.ex}`, c.total, c.somaLinhas, '', null, c.inclOmitido ? NOTA_SOMA_COM_OMITIDOS : null);
  for (const l of R.linhas) if (l.somaMeses !== null) conf('5 Linha', `${l.cenario} · ${l.carreira} · ${l.codigo} · ${l.ex}`, l.total, l.somaMeses);
  // conta escrita das linhas da base de inativos (`INAT-`), mês a mês, só das linhas com `k` beneficiários ou mais (regras de população, 20.4).
  // As contas vêm do worker (`gerarRelatorio` pede só estas linhas antes de montar o relatório: A7-2); sem elas a aba M12 não existe.
  R.inativosContas = [];
  R.inativosContasNota = null;
  const alvosIna = linhasParaContaInativos(f);
  if (alvosIna.corte) R.inativosContasNota = `A conta escrita cobre até ${LIMITE_LINHAS_INATIVOS} linhas da base de inativos; as demais ficam só nos totais.`;
  for (const car of res.carreiras) {
    for (const cen of comuns) {
      const lin = linhasDosInativos(car.cenarios.find((x) => x.id === cen.id));
      for (const l of alvosIna.porCarreira[car.id] ?? []) {
        const feita = f.contasInativos?.get(`${car.id}|${l}`);
        const det = feita?.cenarios.find((x) => x.id === cen.id);
        if (!det) continue;
        exs.forEach((e) => {
          const meses = det.meses.filter((m) => m.mes >= res.meses[e.inicio] && m.mes <= res.meses[e.fim]);
          const tot = soma(meses.map((m) => m.total));
          R.inativosContas.push({ cenario: cen.nome, carreira: car.nome, codigo: lin.codigos[l], q: lin.quantidades[l], ex: e.ano, meses, total: tot });
          conf('12 Conta dos inativos', `${cen.nome} · ${car.nome} · ${lin.codigos[l]} · ${e.ano}`, valorDe(f, { cen: cen.id, comp: 'total', ex: e.ano, carr: car.id, linha: l, base: 'inativos' }), tot);
        });
      }
    }
  }
  // Limites da LRF (etapa 7, #17): a conta escrita da despesa total com pessoal de cada quadrimestre e cenário, refeita pelo motor a partir
  // das séries do resultado. Cada uma entra nas conferências ("13 LRF"): a despesa mostrada contra a soma refeita, ao centavo.
  R.lrfContas = [];
  if (res.lrf && !res.lrf.naoCalculada) {
    res.lrf.quadrimestres.forEach((qd, iq) => {
      if (qd.nd) return;
      for (const papel of ['atual', 'proposta']) {
        const c = contaLrf(res, iq, papel);
        R.lrfContas.push({ titulo: c.titulo, fecha: c.fecha, passos: c.passos.map((x) => ({ nome: humanizarConta(x.nome, estudo), conta: humanizarConta(x.conta, estudo) })) });
        conf('13 LRF', c.titulo, qd.cenarios[papel].dtp, Number(c.dtpMotor));
      }
    });
  }
  // Atraso médio decimal (etapa 7, #18): como cada trilha com atraso decimal divide os servidores em dois grupos exatos e quantas sub-linhas
  // saem disso. Só existe se alguma trilha tem atraso decimal; a soma das sub-linhas é o total da linha (conferido pelo motor).
  R.atrasoContas = [];
  const ad = contaAtrasoDecimal(estudo);
  if (ad?.ok) {
    for (const c of ad.carreiras ?? []) {
      if (!c.moedas?.length) continue;
      const nome = estudo.carreiras.find((x) => x.id === c.carreiraId)?.nome ?? c.carreiraId;
      R.atrasoContas.push({ carreira: nome, moedas: c.moedas, subLinhas: c.subLinhas ?? [] });
    }
  }
  R.confere = R.conferencias.every((c) => c.resultado === 'confere');
  R.limites = [
    'Valor esperado, não previsão de pessoa: a posição mostrada é uma distribuição de massa (regras-calculo.md, seção 5).',
    'Método, não parecer: a Memória de Cálculo mostra como o simulador chegou ao número; não é peça oficial da LRF nem validação jurídica ou atuarial.',
    `A conta mês a mês escrita cobre os meses-chave de cada linha (até 3), os meses que você acrescentou às linhas marcadas (até ${LIMITE_MESES_EXTRAS} por linha) e a amostra automática (até 12 linhas); o total e os cinco componentes de todos os meses das linhas escolhidas estão na aba "M6 Mês".`,
    `O documento traz até ${LIMITE_CONTAS_DOCUMENTO} contas do mês; as demais ficam só no Excel (aba "M7 Conta do mês").`,
  ];
  return R;
}
