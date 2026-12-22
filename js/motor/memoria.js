// Memória de cálculo: funções puras que montam as camadas, protegem grupos pequenos, escolhem a amostra automática,
// conferem a árvore e escrevem a conta com os valores (ADR 0003, seções 5, 6.1 e 9.2; conteúdo em
// docs/dados/memoria-calculo.md). Sem DOM, sem relógio, sem aleatoriedade; só importa de `motor/`.
import { COMPONENTES, ErroMotor, K_MINIMO, LIMITES, MEMORIA_VERSAO, VERSAO_ESPECIFICACAO } from "./constantes.js";
import { deltaPonto, exatoEmUnidades, textoReais } from "./delta.js";
import { CATALOGO, VERSAO_CATALOGO } from "./memoria/catalogo.js";
import { FORMATO_MEMORIA } from "./memoria/rastreador.js";
import { protegerGrupos } from "./protecao.js";
import { formatarFracao, indiceMes, mdc, microPercentual, textoMes } from "./numero.js";
import { atrasoInteiro } from "./atraso.js";

const COMP_SOMAVEIS = COMPONENTES.filter((c) => c !== "total");
const K = COMPONENTES.length;

// ------------------------------------------------------------------------------------------- proteção (P1)

/**
 * Regra única de proteção de grupos pequenos (ADR 0003, seção 9.2). `linhas.quantidades[i]` = pessoas da linha i.
 * Retorna `{k, nivelLinha, visiveis, protegido, motivo}`:
 *  - sem `k` (nulo ou menor que 2) nada é protegido;
 *  - carreira inteira abaixo de `k`: sem nível de linha (`nivelLinha: false`, nenhuma linha visível);
 *  - linhas com menos de `k` pessoas viram um nó protegido `{indices, n, m}`, que só existe com `m >= k` e `n >= 2`:
 *    se as linhas pequenas não bastam, junta-se a menor linha visível (empate pelo menor índice), uma de cada vez.
 */
export function protegerLinhas(linhas, k = K_MINIMO) {
  const p = protegerGrupos(linhas.quantidades, k, { completar: true, projetadas: linhas.projetadas ?? null });
  if (p.protegido) delete p.protegido.omitido;
  return p;
}

// ------------------------------------------------------------------------------------------- camadas

const centavos = (x) => ({ u: "centavos", v: x });

function erro(codigo, mensagem) {
  return new ErroMotor({ codigo, mensagem, caminho: "" });
}

function somaSerie(serie, de, ate) {
  let s = 0;
  for (let i = de; i <= ate; i++) s += serie[i];
  return s;
}

/** δ (nanoreais) do componente de um cenário de carreira entre dois meses; `null` se o resultado não trouxe `delta` (opção `delta` do cálculo). */
function deltaSerie(cen, comp, de, ate) {
  return cen.delta ? somaSerie(cen.delta.mensal[comp], de, ate) : null;
}
const somaDelta = (xs) => (xs.some((x) => x === null) ? null : xs.reduce((a, x) => a + x, 0));

/**
 * Linhas do bloco dos inativos de um cenário (regras de população, 20.4): as da base (`INAT-<codigo_registro>`) e as dos aposentados
 * gerados (`APOS-`), na mesma indexação por exercício e componente. `null` se alguma das partes não trouxe as linhas.
 */
function linhasDosInativos(cen) {
  const b = cen.inativosBase ?? null;
  const g = cen.inativosGerados ?? null;
  if ((b !== null && !b.linhas) || (g !== null && !g.linhas)) return null;
  if (b === null) return g.linhas;
  if (g === null) return { ...b.linhas, codigos: b.linhas.codigos.map((c) => `INAT-${c}`) };
  const lb = b.linhas;
  const lg = g.linhas;
  const valores = new Float64Array(lb.valores.length + lg.valores.length);
  valores.set(lb.valores, 0);
  valores.set(lg.valores, lb.valores.length);
  const r = {
    n: lb.n + lg.n, codigos: [...lb.codigos.map((c) => `INAT-${c}`), ...lg.codigos], quantidades: [...lb.quantidades, ...lg.quantidades], componentes: 4,
    nomesComponentes: lb.nomesComponentes, exercicios: lb.exercicios, valores,
  };
  if (lg.projetadas) r.projetadas = lg.projetadas.map((i) => i + lb.n);
  return r;
}

/**
 * Camadas consolidado, exercício, componente, carreira e linha de um cenário (ADR 0003, seção 5; especificação, seção 2),
 * como `Memoria` (lista plana de nós; `pai` forma a árvore). Todo valor sai das mesmas séries e dos mesmos arranjos que
 * formam o `Resultado`; `conferirArvore` prova que cada nível soma o de cima, ao centavo.
 * `endereco`: `{medida: "custo"|"impacto", cenario: {id}, carreiraId, exercicio}`. Padrão: custo do primeiro cenário atual.
 * O nível "linha" só desce na carreira de `endereco.carreiraId` (e no exercício de `endereco.exercicio`, se informado).
 * `opcoes.k`: limiar de grupos pequenos (nulo = desligado); linhas pequenas viram um nó `protegido`.
 */
export function montarCamadas(resultado, endereco = {}, opcoes = {}) {
  const k = opcoes.k ?? null;
  const medida = endereco.medida === "impacto" ? "impacto" : "custo";
  const cenarioId = endereco.cenario?.id ?? null;
  const nos = [];
  let limite = LIMITES.nosMemoria;
  const novo = (n) => {
    if (--limite < 0) throw erro("MEMORIA_GRANDE_DEMAIS", "A memória pedida tem passos demais. Escolha uma carreira ou um exercício.");
    nos.push(n);
    return n;
  };
  const arvore = (papelId) => {
    const base = resultado.carreiras.map((c) => ({ carr: c, cen: c.cenarios.find((x) => x.id === papelId) }));
    if (base.some((b) => !b.cen)) throw erro("ALVO_INVALIDO", "Cenário inexistente em alguma carreira.");
    return base;
  };
  const exs = resultado.exercicios;
  const raizDe = (cenId, papel, pai) => {
    const itens = arvore(cenId);
    const end = (extra) => ({ medida: "custo", cenario: { papel, id: cenId }, carreiraId: null, base: "ativos", exercicio: null, componente: null, linha: null, mes: null, ...extra });
    const idBase = `custo/${cenId}`;
    const serieTotalDe = (it, comp) => it.cen.mensal[comp];
    const somaTodas = (comp, de, ate) => itens.reduce((s, it) => s + somaSerie(serieTotalDe(it, comp), de, ate), 0);
    const deltaTodas = (comp, de, ate) => somaDelta(itens.map((it) => deltaSerie(it.cen, comp, de, ate)));
    // aposentados gerados (etapa 6): o total com inativos = ativos + inativos gerados; a árvore de ativos segue com os mesmos ids
    // conta à parte (regras de população, 20.4): o total do cenário é só dos ativos; o bloco dos inativos é uma raiz própria (`endereco.base = "inativos"`)
    const aParte = resultado.inativos?.modo === "a_parte";
    const soInativos = endereco.base === "inativos";
    const itensI = itens.filter((it) => it.cen.inativos);
    if (soInativos) {
      if (itensI.length === 0) throw erro("ALVO_INVALIDO", "O resultado não tem inativos e pensionistas.");
      return inativosDaRaiz(itensI, pai, cenId, end, novo, endereco, k, true);
    }
    let nTodos = null;
    if (itensI.length > 0 && !aParte) {
      const serieCom = (it) => it.cen.totalComInativos ?? it.cen.mensal.total;
      nTodos = novo({
        id: `custo/${cenId}/com_inativos/*/total`, pai, tipo: "soma", nivel: "consolidado", endereco: end({ componente: "total", base: "com_inativos" }), mecanismo: "populacao", passo: null,
        valor: centavos(itens.reduce((s, it) => s + somaSerie(serieCom(it), 0, resultado.meses.length - 1), 0)), termos: null, avisos: null, delta: null,
      });
    }
    const nRaiz = novo({
      id: `${idBase}/*/*/total`, pai: nTodos ? nTodos.id : pai, tipo: "soma", nivel: "consolidado", endereco: end({ componente: "total" }), mecanismo: "nucleo", passo: null,
      valor: centavos(somaTodas("total", 0, resultado.meses.length - 1)), termos: null, avisos: null, delta: deltaTodas("total", 0, resultado.meses.length - 1),
    });
    exs.forEach((ex) => {
      const idEx = `${idBase}/*/${ex.ano}/total`;
      novo({
        id: idEx, pai: nRaiz.id, tipo: "soma", nivel: "exercicio", endereco: end({ exercicio: ex.ano, componente: "total" }), mecanismo: "nucleo", passo: null,
        valor: centavos(somaTodas("total", ex.inicio, ex.fim)), termos: null, avisos: null, delta: deltaTodas("total", ex.inicio, ex.fim),
      });
      for (const comp of COMP_SOMAVEIS) {
        const idComp = `${idBase}/*/${ex.ano}/${comp}`;
        novo({
          id: idComp, pai: idEx, tipo: "soma", nivel: "componente", endereco: end({ exercicio: ex.ano, componente: comp }), mecanismo: "nucleo", passo: null,
          valor: centavos(somaTodas(comp, ex.inicio, ex.fim)), termos: null, avisos: null, delta: deltaTodas(comp, ex.inicio, ex.fim),
        });
        for (const it of itens) {
          const idCarr = `${idBase}/${it.carr.id}/${ex.ano}/${comp}`;
          const nCarr = novo({
            id: idCarr, pai: idComp, tipo: "soma", nivel: "carreira", endereco: end({ exercicio: ex.ano, componente: comp, carreiraId: it.carr.id }),
            mecanismo: "nucleo", passo: null, valor: centavos(somaSerie(it.cen.mensal[comp], ex.inicio, ex.fim)), termos: null, avisos: null,
            delta: deltaSerie(it.cen, comp, ex.inicio, ex.fim),
          });
          const desce = endereco.carreiraId === it.carr.id && (endereco.exercicio == null || endereco.exercicio === ex.ano);
          if (!desce) continue;
          const lin = it.cen.linhas;
          if (!lin) {
            nCarr.avisos = ["LINHAS_INDISPONIVEIS"];
            continue;
          }
          const prot = protegerLinhas(lin, k);
          if (!prot.nivelLinha) {
            nCarr.avisos = ["CARREIRA_ABAIXO_DE_K"];
            continue;
          }
          const e = exs.indexOf(ex);
          const kc = COMPONENTES.indexOf(comp);
          const valorDe = (l) => lin.valores[(l * lin.exercicios + e) * lin.componentes + kc];
          const dl = it.cen.delta ? it.cen.delta.linhas : null;
          const deltaLinha = (l) => (dl ? dl[(l * lin.exercicios + e) * lin.componentes + kc] : null);
          for (const l of prot.visiveis) {
            novo({
              id: `${idCarr}/${l}`, pai: idCarr, tipo: "soma", nivel: "linha", endereco: end({ exercicio: ex.ano, componente: comp, carreiraId: it.carr.id, linha: l }),
              mecanismo: "nucleo", passo: null, valor: centavos(valorDe(l)), termos: [{ simbolo: "código", valor: { u: "texto", v: String(lin.codigos[l]) }, ref: null }], avisos: null,
              delta: deltaLinha(l),
            });
          }
          if (prot.protegido) {
            let soma = 0;
            for (const l of prot.protegido.indices) soma += valorDe(l);
            const dProt = somaDelta(prot.protegido.indices.map(deltaLinha));
            novo({
              id: `${idCarr}/protegido`, pai: idCarr, tipo: "protegido", nivel: "linha", endereco: end({ exercicio: ex.ano, componente: comp, carreiraId: it.carr.id }),
              mecanismo: "nucleo", passo: null, valor: centavos(soma),
              termos: [
                { simbolo: "linhas", valor: { u: "quantidade", v: String(prot.protegido.n) }, ref: null },
                { simbolo: "pessoas", valor: { u: "quantidade", v: String(prot.protegido.m) }, ref: null },
                { simbolo: "k", valor: { u: "quantidade", v: String(prot.k) }, ref: null },
              ],
              avisos: ["GRUPOS_PEQUENOS"], delta: dProt,
            });
          }
        }
      }
    });
    if (nTodos) {
      inativosDaRaiz(itensI, nTodos.id, cenId, end, novo, endereco, k, false);
      return nTodos;
    }
    return nRaiz;
  };
  const exsI = exs;
  const COMP_INATIVOS = ["proventos", "decimo_terceiro", "encargos"];
  /** Árvore dos aposentados gerados (camadas consolidado, exercício, componente, carreira e linha `APOS-`), filha do total com inativos. */
  function inativosDaRaiz(itensI, paiId, cenId, end, novo2, alvo, k2, raizPropria) {
    const idI = `custo/${cenId}/inativos`;
    const endI = (extra) => end({ base: "inativos", ...extra });
    const somaI = (comp, de, ate) => itensI.reduce((s, it) => s + somaSerie(it.cen.inativos.mensal[comp], de, ate), 0);
    const nI = novo2({
      id: `${idI}/*/*/total`, pai: paiId, tipo: "soma", nivel: "consolidado", endereco: endI({ componente: "total" }), mecanismo: "populacao", passo: null,
      valor: centavos(somaI("total", 0, resultado.meses.length - 1)), termos: null, avisos: null, delta: null,
    });
    exsI.forEach((ex, e) => {
      const idEx = `${idI}/*/${ex.ano}/total`;
      novo2({
        id: idEx, pai: nI.id, tipo: "soma", nivel: "exercicio", endereco: endI({ exercicio: ex.ano, componente: "total" }), mecanismo: "populacao", passo: null,
        valor: centavos(somaI("total", ex.inicio, ex.fim)), termos: null, avisos: null, delta: null,
      });
      for (const comp of COMP_INATIVOS) {
        const idComp = `${idI}/*/${ex.ano}/${comp}`;
        novo2({
          id: idComp, pai: idEx, tipo: "soma", nivel: "componente", endereco: endI({ exercicio: ex.ano, componente: comp }), mecanismo: "populacao", passo: null,
          valor: centavos(somaI(comp, ex.inicio, ex.fim)), termos: null, avisos: null, delta: null,
        });
        for (const it of itensI) {
          const idCarr = `${idI}/${it.carr.id}/${ex.ano}/${comp}`;
          const nCarr = novo2({
            id: idCarr, pai: idComp, tipo: "soma", nivel: "carreira", endereco: endI({ exercicio: ex.ano, componente: comp, carreiraId: it.carr.id }), mecanismo: "populacao", passo: null,
            valor: centavos(somaSerie(it.cen.inativos.mensal[comp], ex.inicio, ex.fim)), termos: null, avisos: null, delta: null,
          });
          const desce = alvo.carreiraId === it.carr.id && (alvo.exercicio == null || alvo.exercicio === ex.ano);
          if (!desce) continue;
          const lin = linhasDosInativos(it.cen);
          if (!lin) {
            nCarr.avisos = ["LINHAS_INDISPONIVEIS"];
            continue;
          }
          if (lin.n === 0) continue;
          const prot = protegerLinhas(lin, k2);
          if (!prot.nivelLinha) {
            nCarr.avisos = ["CARREIRA_ABAIXO_DE_K"];
            continue;
          }
          const kc = lin.nomesComponentes.indexOf(comp);
          const valorDe = (l) => lin.valores[(l * lin.exercicios + e) * lin.componentes + kc];
          for (const l of prot.visiveis) {
            novo2({
              id: `${idCarr}/${l}`, pai: idCarr, tipo: "soma", nivel: "linha", endereco: endI({ exercicio: ex.ano, componente: comp, carreiraId: it.carr.id, linha: l }),
              mecanismo: "populacao", passo: null, valor: centavos(valorDe(l)),
              termos: [{ simbolo: "código", valor: { u: "texto", v: String(lin.codigos[l]) }, ref: null }, { simbolo: "pessoas", valor: { u: "quantidade", v: String(lin.quantidades[l]) }, ref: null }], avisos: null, delta: null,
            });
          }
          if (prot.protegido) {
            let soma = 0;
            for (const l of prot.protegido.indices) soma += valorDe(l);
            novo2({
              id: `${idCarr}/protegido`, pai: idCarr, tipo: "protegido", nivel: "linha", endereco: endI({ exercicio: ex.ano, componente: comp, carreiraId: it.carr.id }),
              mecanismo: "populacao", passo: null, valor: centavos(soma),
              termos: [
                { simbolo: "linhas", valor: { u: "quantidade", v: String(prot.protegido.n) }, ref: null },
                { simbolo: "pessoas", valor: { u: "quantidade", v: String(prot.protegido.m) }, ref: null },
                { simbolo: "k", valor: { u: "quantidade", v: String(prot.k) }, ref: null },
              ],
              avisos: ["GRUPOS_PEQUENOS"], delta: null,
            });
          }
        }
      }
    });
    return nI;
  }
  let raiz;
  if (medida === "impacto") {
    const propostaId = cenarioId ?? resultado.carreiras[0].cenarios.find((c) => c.papel === "proposta")?.id;
    const atualId = resultado.carreiras[0].cenarios.find((c) => c.papel === "atual").id;
    if (!propostaId || !resultado.carreiras[0].cenarios.some((c) => c.id === propostaId && c.papel === "proposta")) throw erro("ALVO_INVALIDO", "Informe uma proposta para o impacto.");
    const idRaiz = `impacto/${propostaId}`;
    const reservado = novo({ id: idRaiz, pai: null, tipo: "diferenca", nivel: "consolidado", endereco: null, mecanismo: "nucleo", passo: null, valor: null, termos: null, avisos: null, delta: null });
    const p = raizDe(propostaId, "proposta", idRaiz);
    const a = raizDe(atualId, "atual", idRaiz);
    reservado.valor = centavos(p.valor.v - a.valor.v);
    reservado.delta = p.delta === null || a.delta === null ? null : p.delta - a.delta;
    reservado.endereco = { ...p.endereco, medida: "impacto", cenario: { papel: "proposta", id: propostaId } };
    raiz = reservado.endereco;
  } else {
    const id = cenarioId ?? resultado.carreiras[0].cenarios.find((c) => c.papel === "atual").id;
    const papel = resultado.carreiras[0].cenarios.find((c) => c.id === id)?.papel;
    if (!papel) throw erro("ALVO_INVALIDO", "Cenário inexistente.");
    raiz = raizDe(id, papel, null).endereco;
  }
  return { formato: FORMATO_MEMORIA, versao: MEMORIA_VERSAO, versaoCatalogo: VERSAO_CATALOGO, versaoEspecificacao: VERSAO_ESPECIFICACAO, raiz, nos, truncado: null };
}

// ------------------------------------------------------------------------------------------- conferência

function arredondarSinal(num, den) {
  const a = num < 0n ? -num : num;
  const r = (a * 2n + den) / (den * 2n);
  return num < 0n ? -r : r;
}

/**
 * Confere as invariantes da árvore (ADR 0003, seção 6.3, T5): ids únicos e pais existentes; `soma` = soma dos filhos que
 * são parcelas (os que têm componente e não são eventos); `diferenca` = proposta menos atual; `referencia` = valor do nó
 * apontado; `protegido` com pelo menos 2 linhas e `k` pessoas; e, nos nós de fórmula com valor exato, valor = exato arredondado.
 * Retorna `{ok, erros: [texto]}` (no máximo 20).
 */
export function conferirArvore(memoria) {
  const erros = [];
  const falha = (t) => {
    if (erros.length < 20) erros.push(t);
  };
  const porId = new Map();
  for (const n of memoria.nos) {
    if (porId.has(n.id)) falha(`id repetido: ${n.id}`);
    porId.set(n.id, n);
  }
  const filhos = new Map();
  for (const n of memoria.nos) {
    if (n.pai === null) continue;
    if (!porId.has(n.pai)) falha(`pai inexistente: ${n.id}`);
    const l = filhos.get(n.pai);
    if (l) l.push(n);
    else filhos.set(n.pai, [n]);
  }
  const parcela = (f) => f.tipo !== "evento" && f.endereco && f.endereco.componente !== null && f.valor && f.valor.u === "centavos";
  for (const n of memoria.nos) {
    const fs = filhos.get(n.id) ?? [];
    if (n.tipo === "soma") {
      const p = fs.filter(parcela);
      if (p.length) {
        const s = p.reduce((a, f) => a + f.valor.v, 0);
        if (s !== n.valor.v) falha(`soma não fecha em ${n.id}: ${n.valor.v} contra ${s}`);
        if (n.delta != null && p.every((f) => f.delta != null)) {
          const d = p.reduce((a, f) => a + f.delta, 0);
          if (d !== n.delta) falha(`δ não fecha em ${n.id}: ${n.delta} contra ${d}`);
        }
      }
    } else if (n.tipo === "diferenca") {
      if (fs.length !== 2 || fs[0].valor.v - fs[1].valor.v !== n.valor.v) falha(`diferença não fecha em ${n.id}`);
      else if (n.delta != null && fs[0].delta != null && fs[1].delta != null && fs[0].delta - fs[1].delta !== n.delta) falha(`δ da diferença não fecha em ${n.id}`);
    } else if (n.tipo === "referencia") {
      const alvo = n.termos?.[0]?.ref ? porId.get(n.termos[0].ref) : null;
      if (!alvo || alvo.valor.v !== n.valor.v) falha(`referência não fecha em ${n.id}`);
      else if (n.delta != null && alvo.delta != null && alvo.delta !== n.delta) falha(`δ da referência não fecha em ${n.id}`);
    } else if (n.tipo === "protegido") {
      const t = Object.fromEntries((n.termos ?? []).map((x) => [x.simbolo, Number(x.valor.v)]));
      if (!(t.linhas >= 2) || !(t.pessoas >= t.k)) falha(`nó protegido pequeno demais: ${n.id}`);
    } else if (n.tipo === "formula" && n.valor && n.valor.u === "centavos" && n.termos) {
      const ex = n.termos.find((x) => x.simbolo === "valor exato");
      if (ex && arredondarSinal(BigInt(ex.valor.num) * 100n, BigInt(ex.valor.den)) !== BigInt(n.valor.v)) falha(`valor não é o exato arredondado em ${n.id}`);
      else if (ex && n.delta != null && deltaPonto(BigInt(n.valor.v), BigInt(ex.valor.num) * 100n, BigInt(ex.valor.den)) !== n.delta) falha(`δ não é valor menos exato em ${n.id}`);
    }
  }
  return { ok: erros.length === 0, erros };
}

// ------------------------------------------------------------------------------------------- δ de um nó

/**
 * Soma exata e δ de um nó (ADR 0003, Emenda 2). `no.delta` é o δ em nanoreais (inteiro; 1 nanoreal = 10^-9 R$); a soma exata é
 * `valor × 10^7 − δ` nanoreais (BigInt, exata). Retorna `null` se o nó não tem δ (insumos, eventos, resultado calculado sem `delta`).
 */
export function exatoDoNo(no) {
  if (!no || no.delta === null || no.delta === undefined || !no.valor || no.valor.u !== "centavos") return null;
  return { unidade: "nanoreal", delta: no.delta, exato: exatoEmUnidades(no.valor.v, no.delta) };
}

/** δ do nó em reais com sinal ("+0,0083"), `casas` casas (4 na tela, 6 no Excel); `null` se o nó não tem δ. */
export function textoDelta(no, casas = 4) {
  const e = exatoDoNo(no);
  if (!e) return null;
  const t = textoReais(e.delta, casas);
  return t.startsWith("−") || /^0,0*$/.test(t) ? t : `+${t}`;
}

/** Soma exata do nó em reais, `casas` casas (6 por padrão); `null` se o nó não tem δ. */
export function textoSomaExata(no, casas = 6) {
  const e = exatoDoNo(no);
  return e ? textoReais(e.exato, casas) : null;
}

// ------------------------------------------------------------------------------------------- amostra automática

const FRASES = Object.freeze({
  A1: "maior custo no horizonte do estudo",
  A2: "maior impacto no horizonte do estudo",
  A3: "maior custo da carreira",
});
const LIMITE_CARREIRAS_AMOSTRA = 10;

function totalDaLinha(lin, l, ex) {
  let s = 0;
  for (let e = 0; e < lin.exercicios; e++) s += lin.valores[(l * lin.exercicios + e) * lin.componentes + ex];
  return s;
}

/** Primeiro mês projetado (índice 1 a n) em que a linha tem vencimento de trilha com êxito, ou null. */
function primeiroMovimento(carrJson, cels, n) {
  const atual = carrJson.cenarios.find((c) => c.papel === "atual");
  let melhor = null;
  for (const tr of atual.regras.trilhas) {
    if (microPercentual(tr.taxa_exito) <= 0) continue;
    const nomeCol = tr.eixo === 1 ? "meses_cumpridos_eixo1" : "meses_cumpridos_eixo2";
    const i = carrJson.base.colunas.indexOf(nomeCol);
    const c = i < 0 || cels[i] === null || cels[i] === "" ? 0 : cels[i];
    const t = Math.max(1, tr.intersticio_meses + atrasoInteiro(tr.atraso_efeito_meses) - c + 1);
    if (t <= n && (melhor === null || t < melhor)) melhor = t;
  }
  return melhor;
}

/** Dados comuns aos meses-chave: horizonte, exercício de referência `E0` (ano da primeira vigência) e mês da posição. */
function contextoMeses(resultado, props) {
  const meses = resultado.meses;
  const vigencias = props.filter(Boolean).map((p) => p.inicioVigencia);
  const E0 = vigencias.length ? Number(vigencias.slice().sort()[0].slice(0, 4)) : Number(meses[0].slice(0, 4));
  return { meses, dez: `${E0}-12`, P: indiceMes(resultado.mesPosicao) };
}

/** Meses-chave de uma linha (seção 9.1): K1 primeiro mês; K2 vigência da proposta ou, sem proposta, o primeiro movimento ou revisão geral; K3 dezembro de `E0`. */
function chavesDaLinha(cm, prop, ordem, linha, estudo) {
  const { meses, dez, P } = cm;
  const chaves = new Set([meses[0]]);
  if (prop) chaves.add(prop.inicioVigencia);
  else if (estudo) {
    const carrJson = estudo.carreiras[ordem];
    const candidatos = [];
    const t = primeiroMovimento(carrJson, carrJson.base.linhas[linha], meses.length);
    if (t !== null) candidatos.push(t);
    for (const r of estudo.estudo.revisoes_gerais) {
      const tr = indiceMes(r.mes) - P;
      if (tr >= 1 && tr <= meses.length) candidatos.push(tr);
    }
    if (candidatos.length) chaves.add(textoMes(P + Math.min(...candidatos)));
  }
  if (meses.includes(dez)) chaves.add(dez);
  return [...chaves].filter((m) => meses.includes(m)).sort().slice(0, 3);
}

/**
 * Meses-chave (até 3) de uma linha marcada pelo usuário, os mesmos da amostra automática (seção 9.1), inclusive o K2 das carreiras
 * sem proposta (primeiro movimento ou revisão geral; exige `opcoes.estudo`). `opcoes.propostaId`: proposta escolhida na tela.
 * Os meses extras que o usuário marcar (até 6, seção 9.2) seguem em `alvos[].mesesExtras` do rastreio.
 */
export function mesesChaveDeLinha(resultado, carreiraId, linha, opcoes = {}) {
  const ordem = resultado.carreiras.findIndex((c) => c.id === carreiraId);
  if (ordem < 0) throw erro("ALVO_INVALIDO", "Carreira inexistente no resultado.");
  const carr = resultado.carreiras[ordem];
  const escolhidas = resultado.carreiras.map((c) => (opcoes.propostaId && c.cenarios.find((x) => x.id === opcoes.propostaId && x.papel === "proposta")) || c.cenarios.find((x) => x.papel === "proposta") || null);
  return chavesDaLinha(contextoMeses(resultado, escolhidas), escolhidas[ordem], ordem, linha, opcoes.estudo ?? null);
}

/**
 * Amostra automática (docs/dados/memoria-calculo.md, seção 9.1), determinística e só entre linhas visíveis (não protegidas):
 *  A1 a linha de maior custo do estudo; A2 a de maior impacto (só com proposta); A3 a de maior custo de cada carreira, nas
 *  10 carreiras de maior custo. Até 12 linhas; empate pelo menor índice na base. Meses-chave: o 1º mês projetado, o da vigência
 *  (ou, sem proposta, o primeiro movimento ou revisão geral, se `opcoes.estudo` vier) e dezembro do exercício de referência.
 * `opcoes`: `{k = 3, propostaId, estudo}`. Exige `linhas` no resultado (use o detalhe por carreira acima do teto).
 * Retorna `{linhas: [{carreiraId, linha, codigo, motivos: [{criterio, frase}], mesesChave}], semAmostra: [{carreiraId, motivo}]}`.
 */
export function amostraAutomatica(resultado, opcoes = {}) {
  const k = opcoes.k === undefined ? K_MINIMO : opcoes.k;
  const estudo = opcoes.estudo ?? null;
  const itens = resultado.carreiras.map((carr, ordem) => {
    const atual = carr.cenarios.find((c) => c.papel === "atual");
    const prop = (opcoes.propostaId && carr.cenarios.find((c) => c.id === opcoes.propostaId && c.papel === "proposta")) || carr.cenarios.find((c) => c.papel === "proposta") || null;
    if (!atual.linhas) throw erro("LINHAS_INDISPONIVEIS", "O detalhe por linha não está disponível: peça o detalhe da carreira.");
    const prot = protegerLinhas(atual.linhas, k);
    const lin = atual.linhas;
    const custo = prot.visiveis.map((l) => ({ l, v: totalDaLinha(lin, l, K - 1) }));
    const impacto = prop && prop.linhas ? prot.visiveis.map((l) => ({ l, v: Math.abs(totalDaLinha(prop.linhas, l, K - 1) - totalDaLinha(lin, l, K - 1)) })) : null;
    let custoCarreira = 0;
    for (const x of atual.mensal.total) custoCarreira += x;
    return { carr, ordem, atual, prop, prot, custo, impacto, custoCarreira };
  });
  const escolhidas = new Map();
  const marcar = (it, l, criterio) => {
    const chave = `${it.ordem}|${l}`;
    let e = escolhidas.get(chave);
    if (!e) {
      e = { it, l, motivos: [] };
      escolhidas.set(chave, e);
    }
    e.motivos.push({ criterio, frase: FRASES[criterio] });
  };
  const melhorDe = (lista) => {
    let b = null;
    for (const x of lista) if (b === null || x.v > b.v) b = x;
    return b;
  };
  // A1 e A2: maior valor do estudo (empate: menor carreira e menor linha)
  let a1 = null;
  let a2 = null;
  for (const it of itens) {
    const c = melhorDe(it.custo);
    if (c && (a1 === null || c.v > a1.v)) a1 = { it, ...c };
    const i = it.impacto ? melhorDe(it.impacto) : null;
    if (i && (a2 === null || i.v > a2.v)) a2 = { it, ...i };
  }
  if (a1) marcar(a1.it, a1.l, "A1");
  if (a2) marcar(a2.it, a2.l, "A2");
  // A3: uma por carreira, nas 10 de maior custo
  const semAmostra = [];
  const ranking = itens.slice().sort((x, y) => y.custoCarreira - x.custoCarreira || x.ordem - y.ordem);
  ranking.forEach((it, pos) => {
    if (pos >= LIMITE_CARREIRAS_AMOSTRA) {
      semAmostra.push({ carreiraId: it.carr.id, motivo: "LIMITE" });
      return;
    }
    const c = melhorDe(it.custo);
    if (!c) semAmostra.push({ carreiraId: it.carr.id, motivo: it.prot.nivelLinha ? "SEM_LINHA_VISIVEL" : "TODAS_ABAIXO_DE_K" });
    else marcar(it, c.l, "A3");
  });
  // meses-chave
  const ctxMeses = contextoMeses(resultado, itens.map((it) => it.prop));
  const linhas = [...escolhidas.values()]
    .sort((x, y) => x.it.ordem - y.it.ordem || x.l - y.l)
    .map(({ it, l, motivos }) => ({
      carreiraId: it.carr.id, linha: l, codigo: it.atual.linhas.codigos[l], motivos,
      mesesChave: chavesDaLinha(ctxMeses, it.prop, it.ordem, l, estudo),
    }));
  return { linhas, semAmostra };
}

// ------------------------------------------------------------------------------------------- conta com valores

function milhar(inteiro) {
  return inteiro.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
}

// Casas exibidas dos números exatos (especificação 4.6), escolhidas para que refazer a conta com os números do texto dê o
// mesmo centavo: `q_t` e os percentuais vêm de denominadores 10^n e saem completos; razões sem fim decimal levam 12 casas.
const CASAS_FRACAO = Object.freeze({
  q_t: 10, "r^(t−1)": 12, e: 8, p_1: 8, pct_t: 8, pct_int_t: 8, "1−r": 12, "q_t/q_ref": 12, f_k: 12, E: 6,
});
const CASAS_PESO = 12; // w(posição)
// Símbolos de percentual e de valor esperado que o ADE e a VPNI (etapa 3) deixam racionais com denominador qualquer: mostram as casas que
// bastam para o número ser exato (denominador só com fatores 2 e 5), ou 20 casas quando não há fim decimal.
// (mínimo de casas: reais com 2 casas, chance com 1; as casas a mais só aparecem quando o número precisa delas)
const CASAS_EXATAS = Object.freeze({ pct_t: 8, pct_int_t: 8, u_esp: 2, u_antes: 2, u_depois: 2, p: 1 });

function casasExatas(num, den, minimo) {
  let d = den / (mdc(num, den) || 1n);
  let a = 0;
  let b = 0;
  while (d % 2n === 0n) { d /= 2n; a++; }
  while (d % 5n === 0n) { d /= 5n; b++; }
  return d === 1n ? Math.min(40, Math.max(minimo, a, b)) : 20;
}

/** Formata um `Valor` em pt-BR (vírgula decimal, ponto de milhar). `simbolo` escolhe as casas dos números exatos. */
export function formatarValor(v, simbolo = "") {
  switch (v.u) {
    case "centavos": {
      const neg = v.v < 0;
      const a = Math.abs(v.v);
      return `${neg ? "−" : ""}${milhar(String(Math.floor(a / 100)))},${String(a % 100).padStart(2, "0")}`;
    }
    case "fracao": {
      const casas = CASAS_EXATAS[simbolo] !== undefined ? casasExatas(BigInt(v.num), BigInt(v.den), CASAS_EXATAS[simbolo]) : CASAS_FRACAO[simbolo] ?? (simbolo.startsWith("w(") ? CASAS_PESO : 6);
      // participação do mês nas férias: 1/12 não tem fim decimal e o arredondamento de uma casa pode cair do outro lado de um meio centavo
      if (simbolo === "f_k" && 10n ** 12n % (BigInt(v.den) / mdc(BigInt(v.num), BigInt(v.den))) !== 0n) {
        const g = mdc(BigInt(v.num), BigInt(v.den));
        return `${BigInt(v.num) / g}/${BigInt(v.den) / g}`;
      }
      const t = formatarFracao(BigInt(v.num), BigInt(v.den), casas);
      const [i, f] = t.replace("-", "").split(".");
      return `${t.startsWith("-") ? "−" : ""}${milhar(i)},${f}`;
    }
    case "percentual":
      // só tira os zeros depois da vírgula ("50" continua 50, não 5)
      return `${(v.v.includes(".") ? v.v.replace(/\.?0+$/, "") : v.v).replace(".", ",") || "0"}%`;
    case "posicao":
      return `${v.eixo1}-${v.eixo2}`;
    default:
      return String(v.v);
  }
}

/** Lista dos termos de um nó que a conta expande (valor esperado: pares w × V; percentual: uma parcela por termo). */
function expandirConta(no, p, formatar) {
  const ts = no.termos;
  if (p.expansao === "pares") {
    if (no.avisos && no.avisos.includes("POSICOES_OMITIDAS")) return null; // posições a mais do que o nó lista: a conta não fecharia
    const partes = [];
    for (const t of ts) {
      if (!t.simbolo.startsWith("w(")) continue;
      const rot = t.simbolo.slice(2, -1);
      const vt = ts.find((x) => x.simbolo === `V(${rot})`);
      if (!vt) return null;
      partes.push(`${formatar(t.valor, t.simbolo)} × ${formatar(vt.valor, vt.simbolo)}`);
    }
    const desc = ts.find((x) => x.simbolo === "desconto_pendente");
    return partes.length ? `${p.papel} = ${partes.join(" + ")}${desc ? ` − ${formatar(desc.valor, desc.simbolo)}` : ""}` : null;
  }
  if (p.expansao === "ade") {
    // percentual esperado do ADE: p × ( c(0) × A(0) + c(1) × A(1) + ... ), ou a soma sem o fator p
    const partes = [];
    for (const t of ts) {
      if (!t.simbolo.startsWith("w(")) continue;
      const j = t.simbolo.slice(2, -1);
      const a = ts.find((x) => x.simbolo === `A(${j})`);
      if (!a) return null;
      partes.push(`${formatar(t.valor, t.simbolo)} × ${formatar(a.valor, a.simbolo)}`);
    }
    if (!partes.length) return null;
    const pt = ts.find((x) => x.simbolo === "p");
    return `ade_m = ${pt ? `${formatar(pt.valor, "p")} × ( ${partes.join(" + ")} )` : partes.join(" + ")}`;
  }
  if (p.expansao === "parcelas") {
    const partes = ts.filter((t) => t.simbolo !== "pct_t" && t.simbolo !== "pct_int_t").map((t) => formatar(t.valor, t.simbolo));
    return partes.length ? `${p.papel} = ${partes.join(" + ")}` : null;
  }
  return null;
}

/**
 * Conta escrita de um nó de fórmula, com os números no lugar dos símbolos: "VEN = arred( 3,9933 × 4.512,37 ) = 18.019,44".
 * Mesma função para tela, Excel e documento. O texto sempre começa pelo símbolo do passo (nunca por `= + - @`), salvo
 * "não incide: ENC_fer = 0,00" (encargo que o estudo marca como não incidente: nunca uma aritmética que não reproduz o valor).
 * Refazer a conta com os números do texto dá o mesmo centavo (teste "conta refeita").
 */
export function contaComValores(no, catalogo = CATALOGO, formatar = formatarValor) {
  const p = no.passo ? catalogo[no.passo] : null;
  if (!p) return null;
  const valor = no.valor ? formatar(no.valor, p.papel) : "";
  if (p.modeloNao && no.termos && no.termos.some((t) => t.simbolo === "incide" && t.valor.v === "não")) return `${p.modeloNao} = ${valor}`;
  if (p.expansao && no.termos) {
    const conta = expandirConta(no, p, formatar);
    if (conta) return `${conta} = ${valor}`;
  }
  if (!p.modelo || !no.termos) return `${p.formula} = ${valor}`;
  const mapa = new Map(no.termos.map((t) => [t.simbolo, t.valor]));
  const conta = p.modelo.replace(/\{([^{}]+)\}/g, (_, s) => (mapa.has(s) ? formatar(mapa.get(s), s) : `{${s}}`));
  return `${conta} = ${valor}`;
}
