// Rastreador da memória de cálculo (ADR 0003, seções 5.3 e 6.1). O motor chama `passo(id, termos, valor, exato)` nos
// pontos do cálculo, sempre atrás de `if (rastro)`: o rastreador só copia variáveis já calculadas (regra R2) e nunca
// devolve nada ao cálculo. Ao fim de cada linha, transforma os registros em nós (`NoMemoria`) e valida cada id no catálogo.
// Módulo puro: sem DOM, sem relógio, sem aleatoriedade.
import { ErroMotor, LIMITES, MEMORIA_VERSAO, VERSAO_ESPECIFICACAO } from "../constantes.js";
import { deltaPonto } from "../delta.js";
import { formatarFracao, microPercentual } from "../numero.js";
import { fatorGanho } from "../topo.js";
import { CATALOGO, VERSAO_CATALOGO } from "./catalogo.js";

export const FORMATO_MEMORIA = "simulador-carreiras/memoria";
const MAX_POSICOES = 100; // posições listadas por trecho e por enquadramento; o resto vira aviso

// Passos que pagam dinheiro e têm δ (P1 a P9, exceto P4); os demais (q_t, RB, pct_t, E, células) são insumos e não têm δ.
const DELTA_PAPEL = new Set(["VEN", "PAR_pct", "PAR_fixa", "PAR_vpni", "PAR_inc", "D13", "FER", "ENC_base", "ENC_13", "ENC_fer"]);

const centavos = (x) => ({ u: "centavos", v: Number(x) });
/** Fator `F_k` do ganho depois do topo como fração (somado: 1 + k·x; composto: (1 + x)^k). */
const fatorGanhoDe = (g) => fatorGanho({ forma: g.forma, micro: BigInt(microPercentual(g.pct)) }, g.k); // o mesmo caminho exato do motor
// Fração de dinheiro vai em reais (o motor guarda centavos: o denominador leva o fator 100); as demais, na própria unidade.
const fracao = (num, den) => ({ u: "fracao", num: num.toString(), den: den.toString() });
const percentual = (v) => ({ u: "percentual", v });

/**
 * Insumos do mês (aba M6): números prontos para a planilha. `q` = servidores esperados; `E`, `fixa` e dinheiro em reais e centavos
 * como indicado; `pct` em %; os campos de dinheiro (`RB`, `par`, `enc`, `fixa`) em centavos inteiros.
 */
function insumosDoNo({ q, E, pct, fixa, RB, k, f, par, enc }, ultimos) {
  // de um mês para o outro quase sempre os mesmos: só a divisão que mudou é refeita
  const decimal = (campo, num, den) => {
    let u = ultimos[campo];
    if (u === undefined || u[0] !== num || u[1] !== den) u = ultimos[campo] = [num, den, Number(formatarFracao(num, den, 6))];
    return u[2];
  };
  return {
    q: decimal("q", q[0], q[1]), E: decimal("E", E[0], E[1]), pct: decimal("pct", pct[0] * 100n, pct[1]), fixa: Number(fixa), RB: Number(RB), k, f: decimal("f", f[0], f[1]),
    PAR_pct: Number(par[0]), PAR_fixa: Number(par[1]), PAR_vpni: Number(par[2]), PAR_inc: Number(par[3]),
    ENC_base: Number(enc[0]), ENC_13: Number(enc[1]), ENC_fer: Number(enc[2]),
  };
}

function erroInterno(mensagem) {
  return new ErroMotor({ codigo: "ERRO_INTERNO", mensagem, caminho: "" });
}

function rotulos(cen, s) {
  const i = Math.floor(s / cen.n2);
  return { u: "posicao", eixo1: cen.rot1[i], eixo2: cen.rot2[s - i * cen.n2] };
}
const rotuloTexto = (r) => `${r.eixo1}-${r.eixo2}`;

/**
 * Cria o rastreador. `ctx`: contexto compilado do motor (meses, exercícios, `exDe`, carreiras). `guardar: false` só valida
 * os ids e registra os passos usados (prova de que o rastreio não muda números, teste T6).
 */
export function criarRastreador({ ctx, guardar = true, catalogo = CATALOGO, teto = LIMITES.nosMemoria }) {
  const nos = [];
  // Teto rígido de nós (parecer de segurança, C2): conta os nós de verdade, à medida que nascem, e para ao chegar ao limite;
  // a estimativa de `rastrearLinhas` só recusa cedo o pedido que claramente não cabe.
  const emitir = (n) => {
    if (nos.length >= teto) {
      throw new ErroMotor({
        codigo: "MEMORIA_GRANDE_DEMAIS",
        mensagem: `A memória pedida passou do limite de ${teto.toLocaleString("pt-BR")} passos de cálculo. Escolha menos linhas ou peça o detalhe só de alguns meses.`,
        caminho: "alvos",
      });
    }
    nos.push(n);
  };
  const usados = new Set();
  let linhaAtual = null; // { carr, idx, linha, cenarios: [] }
  let cenAtual = null; // { cen, run, meses: [] }
  let mesAtual = null; // { t, sp, passos: [] }
  let primeiraRaiz = null;
  let mesesSet = null; // meses (índice t) com detalhe dos passos; null = todos

  function conferirId(id) {
    if (!catalogo[id]) throw erroInterno(`Passo desconhecido no rastreio: ${String(id).slice(0, 60)}`);
    usados.add(id);
  }

  const ultimosInsumos = Object.create(null);
  const rastro = {
    catalogo,
    /** Ids de passo vistos até agora (cobertura, teste T7). */
    get passosUsados() {
      return usados;
    },
    abrirLinha(carr, idx, linha) {
      if (!guardar) return;
      linhaAtual = { carr, idx, linha, cenarios: [] };
    },
    abrirCenario(cen, run) {
      if (!guardar) return;
      cenAtual = { cen, run, meses: [] };
      linhaAtual.cenarios.push(cenAtual);
    },
    /** Define, para a próxima linha, os meses (índices t, 1 a n) com o detalhe dos passos; `null` = todos os meses. */
    definirMeses(conjunto) {
      mesesSet = conjunto;
    },
    /** Abre o mês t; devolve se o mês pede o detalhe dos passos (senão só os totais seguem para `fimMes`). */
    abrirMes(t, sp) {
      if (!guardar) {
        mesAtual = null;
        return true;
      }
      const detalhe = mesesSet === null || mesesSet.has(t);
      mesAtual = { t, sp, passos: [], detalhe };
      return detalhe;
    },
    /** `termos`: [[símbolo, Valor, papel de referência?]]; `valor`: BigInt (centavos) ou Valor; `exato`: [num, den] ou ausente. */
    passo(id, termos, valor, exato) {
      conferirId(id);
      if (mesAtual) mesAtual.passos.push({ id, termos, valor, exato });
    },
    /** Evento da linha no mês (mecanismos da etapa 3 calculados por linha: ADE, VPNI): explica, não soma. `valor` ausente = texto do `resumo`. */
    evento(id, resumo, termos, valor = null) {
      conferirId(id);
      if (mesAtual) (mesAtual.eventos ??= []).push({ id, resumo, termos, valor });
    },
    /** Evento já com o mês fechado (o provento dos aposentados sai depois do percurso da linha): vai ao mês `t` do cenário `ordem`, se ele tem detalhe. */
    eventoDoMes(ordem, t, id, resumo, termos, valor = null) {
      conferirId(id);
      if (!guardar || !linhaAtual) return;
      const cr = linhaAtual.cenarios.find((c) => c.cen.ordem === ordem);
      const m = cr?.meses.find((x) => x.t === t);
      if (m && m.detalhe) (m.eventos ??= []).push({ id, resumo, termos, valor });
    },
    /**
     * `totais`: [VEN, PAR, D13, FER, ENC, TOT] (BigInt); `deltas`: [δVEN, δPAR, δD13, δFER, δENC] (nanoreais) ou ausente;
     * `insumos` (opcional): variáveis do mês (q_t, E, percentual, parcela fixa, RB, k, f_k, parcelas e encargos), guardadas no nó do mês.
     */
    fimMes(totais, deltas = null, insumos = null) {
      if (!mesAtual) return;
      mesAtual.totais = totais;
      mesAtual.deltas = deltas;
      mesAtual.insumos = insumos;
      cenAtual.meses.push(mesAtual);
      mesAtual = null;
    },
    fimLinha() {
      if (!guardar) return;
      construirLinha(linhaAtual);
      linhaAtual = null;
      cenAtual = null;
    },
    /** Envelope versionado (ADR 0003, seção 5.3). */
    memoria() {
      return {
        formato: FORMATO_MEMORIA,
        versao: MEMORIA_VERSAO,
        versaoCatalogo: VERSAO_CATALOGO,
        versaoEspecificacao: VERSAO_ESPECIFICACAO,
        raiz: primeiraRaiz,
        nos,
        truncado: null,
      };
    },
  };

  function construirLinha(lin) {
    const { carr, idx } = lin;
    const porMesAtual = new Map(); // t -> { id, tot, delta }
    for (const cr of lin.cenarios) {
      const cen = cr.cen;
      cr.carrAtual = lin.cenarios[0].cen;
      const sub = lin.linha?.sub ?? null; // sub-linha do atraso médio decimal (22.1)
      const baseId = `${carr.ordem}/${idx}${sub !== null ? `~s${sub}` : ""}/${cen.ordem}`; // id estável: carreira, linha e cenário (índices no estudo)
      const endBase = (extra) => ({
        medida: "custo", cenario: { papel: cen.papel, id: cen.id }, carreiraId: carr.id, base: "ativos",
        exercicio: null, componente: null, linha: idx, mes: null, ...(sub !== null ? { subLinha: sub } : {}), ...extra,
      });
      const nLinha = no(baseId, null, "soma", "linha", endBase({ componente: "total" }), "nucleo.total", null, null);
      if (sub !== null) nLinha.peso = lin.linha.subPeso;
      if (carr.suspensoes && carr.suspensoes.length) nLinha.avisos = ["PREMISSA_SUSPENSAO"]; // a suspensão é premissa do usuário, não dado da base
      primeiraRaiz ??= nLinha.endereco;
      emitir(nLinha);
      const exerc = new Map(); // índice do exercício -> nó
      const comeco = cen.papel === "proposta" ? cen.vigT : 1;
      const mesesPor = new Map(cr.meses.map((m) => [m.t, m]));
      const eventosPor = agrupar(cr.run.eventos);
      const extrasPor = agrupar(cr.run.extras);
      let totalLinha = 0;
      let deltaLinha = 0;
      let nTrecho = new Map(); // sp -> id do nó do trecho
      for (let t = 1; t <= ctx.n; t++) {
        const iex = ctx.exDe[t];
        let nEx = exerc.get(iex);
        const ano = ctx.exercicios[iex].ano;
        if (!nEx) {
          nEx = no(`${baseId}/ex${ano}`, baseId, "soma", "exercicio", endBase({ exercicio: ano, componente: "total" }), "nucleo.total", centavos(0), null);
          nEx.delta = 0;
          exerc.set(iex, nEx);
          emitir(nEx);
        }
        const mesTxt = ctx.meses[t - 1];
        const mesId = `${baseId}/${mesTxt}`;
        const enderecos = new Map(); // um endereço por componente no mês, compartilhado pelos nós dele
        const endMes = (extra) => {
          const c = extra.componente ?? null;
          let e = enderecos.get(c);
          if (!e) {
            e = endBase({ exercicio: ano, mes: mesTxt, componente: c });
            enderecos.set(c, e);
          }
          return e;
        };
        let tot;
        let delta;
        if (t < comeco) {
          const ref = porMesAtual.get(t);
          tot = ref.tot;
          delta = ref.delta;
          const nRef = no(mesId, nEx.id, "referencia", "mes", endMes({ componente: "total" }), "nucleo.referencia_atual", centavos(tot),
            [{ simbolo: "atual", valor: centavos(tot), ref: ref.id }]);
          nRef.delta = delta;
          emitir(nRef);
        } else {
          const m = mesesPor.get(t);
          if (!m) throw erroInterno("Mês sem registro no rastreio.");
          [tot, delta] = construirMes(m, cr, mesId, nEx.id, endMes, eventosPor.get(t), nTrecho, extrasPor.get(t));
          if (cen.papel === "atual") porMesAtual.set(t, { id: mesId, tot, delta });
        }
        nEx.valor = centavos(nEx.valor.v + tot);
        nEx.delta = nEx.delta === null || delta === null ? null : nEx.delta + delta;
        totalLinha += tot;
        deltaLinha = deltaLinha === null || delta === null ? null : deltaLinha + delta;
      }
      nLinha.valor = centavos(totalLinha);
      nLinha.delta = deltaLinha;
    }
  }

  function agrupar(eventos) {
    const mapa = new Map();
    if (!eventos) return mapa;
    for (const e of eventos) {
      const l = mapa.get(e.t);
      if (l) l.push(e);
      else mapa.set(e.t, [e]);
    }
    return mapa;
  }

  function no(id, pai, tipo, nivel, endereco, passo, valor, termos, avisos = null) {
    // `delta`: diferença de arredondamento do nó (nanoreais, inteiro) ou null onde não se aplica (ADR 0003, Emenda 2)
    return { id, pai, tipo, nivel, endereco, mecanismo: passo && catalogo[passo] ? catalogo[passo].mecanismo : "nucleo", passo, valor, termos, avisos, delta: null };
  }

  function valorDe(v) {
    return typeof v === "bigint" ? centavos(v) : v;
  }

  /** Cria os nós de um mês (soma de cinco componentes) e devolve `[total do mês em centavos, δ do mês ou null]`. */
  function construirMes(m, cr, mesId, paiId, endMes, eventos, nTrecho, extras) {
    const cen = cr.cen;
    const ids = Object.create(null);
    const reg = Object.create(null);
    for (const p of m.passos) {
      const def = catalogo[p.id];
      reg[def.papel] = p;
      ids[def.papel] = `${mesId}/${def.papel}`;
    }
    ids.PAR = `${mesId}/PAR`;
    ids.ENC = `${mesId}/ENC`;
    if (!m.detalhe) return construirMesResumo(m, mesId, paiId, endMes, ids);
    const dm = m.deltas; // [δVEN, δPAR, δD13, δFER, δENC] do cálculo ou null (rastreador sem δ)
    const sp = m.sp;
    const trechoId = `${mesId}/E`;
    ids.E = nTrecho.has(sp) ? nTrecho.get(sp) : trechoId;
    const [VEN, PAR, D13, FER, ENC, TOT] = m.totais;
    // conferências internas: o que o motor somou é o que o rastreador soma
    const soma = (...xs) => xs.reduce((a, x) => a + (reg[x] ? BigInt(reg[x].valor) : 0n), 0n);
    if (soma("PAR_pct", "PAR_fixa", "PAR_vpni", "PAR_inc") !== PAR || soma("ENC_base", "ENC_13", "ENC_fer") !== ENC || VEN + PAR + D13 + FER + ENC !== TOT || BigInt(reg.VEN.valor) !== VEN || BigInt(reg.D13.valor) !== D13 || BigInt(reg.FER.valor) !== FER) {
      throw erroInterno("O rastreio do mês não fecha com o cálculo.");
    }
    const termosDe = (p, extra = null) => {
      const t = p.termos.map(([simbolo, valor, papel]) => ({ simbolo, valor, ref: papel ? (ids[papel] ?? null) : null }));
      if (p.exato) t.push({ simbolo: "valor exato", valor: fracao(p.exato[0], p.exato[1] * 100n), ref: null });
      if (extra) t.push(...extra);
      return t.length ? t : null;
    };
    // δ do passo = valor arredondado − valor exato local (pontos P1 a P9, exceto P4, que é só base e não é pago)
    const deltaDoPasso = (papel, p) => {
      if (dm === null || !DELTA_PAPEL.has(papel)) return null;
      return p.exato ? deltaPonto(BigInt(p.valor), p.exato[0], p.exato[1]) : 0;
    };
    const dPasso = Object.create(null);
    for (const papel of DELTA_PAPEL) if (reg[papel]) dPasso[papel] = deltaDoPasso(papel, reg[papel]);
    const dPAR = dm === null ? null : (dPasso.PAR_pct ?? 0) + (dPasso.PAR_fixa ?? 0) + (dPasso.PAR_vpni ?? 0) + (dPasso.PAR_inc ?? 0);
    const dENC = dm === null ? null : (dPasso.ENC_base ?? 0) + (dPasso.ENC_13 ?? 0) + (dPasso.ENC_fer ?? 0);
    const dTOT = dm === null ? null : (dPasso.VEN ?? 0) + dPAR + (dPasso.D13 ?? 0) + (dPasso.FER ?? 0) + dENC;
    if (dm !== null && (dPasso.VEN !== dm[0] || dPAR !== dm[1] || (dPasso.D13 ?? 0) !== dm[2] || (dPasso.FER ?? 0) !== dm[3] || dENC !== dm[4])) {
      throw erroInterno("O δ do rastreio do mês não fecha com o cálculo.");
    }
    const fim = (papel, pai, tipo, nivel, componente, p, termos = undefined) => {
      const n = no(ids[papel], pai, tipo, nivel, endMes({ componente }), p.id, valorDe(p.valor), termos === undefined ? termosDe(p) : termos);
      if (dm !== null && DELTA_PAPEL.has(papel)) n.delta = dPasso[papel];
      emitir(n);
      return n;
    };
    const dinheiro = (x) => centavos(x);
    // mês
    const nMes = no(mesId, paiId, "soma", "mes", endMes({ componente: "total" }), "nucleo.total", dinheiro(TOT), [
      { simbolo: "VEN", valor: dinheiro(VEN), ref: ids.VEN }, { simbolo: "PAR", valor: dinheiro(PAR), ref: ids.PAR },
      { simbolo: "D13", valor: dinheiro(D13), ref: ids.D13 }, { simbolo: "FER", valor: dinheiro(FER), ref: ids.FER },
      { simbolo: "ENC", valor: dinheiro(ENC), ref: ids.ENC },
    ]);
    nMes.delta = dTOT;
    if (m.insumos) nMes.insumos = insumosDoNo(m.insumos, ultimosInsumos);
    emitir(nMes);
    // vencimento, servidores esperados e valor médio esperado (trecho)
    fim("VEN", mesId, "formula", "componente", "vencimento", reg.VEN);
    fim("q_t", ids.VEN, "formula", "passo", null, reg.q_t, termosDe(reg.q_t));
    if (!nTrecho.has(sp)) {
      nTrecho.set(sp, trechoId);
      construirTrecho(cr, sp, trechoId, ids.VEN, endMes);
    }
    // parcelas
    const nPAR = no(ids.PAR, mesId, "soma", "componente", endMes({ componente: "parcelas" }), reg.PAR_inc ? "eventos.parcelas" : reg.PAR_vpni ? "vpni.parcelas" : "nucleo.parcelas", dinheiro(PAR), [
      { simbolo: "PAR_pct", valor: dinheiro(reg.PAR_pct.valor), ref: ids.PAR_pct }, { simbolo: "PAR_fixa", valor: dinheiro(reg.PAR_fixa.valor), ref: ids.PAR_fixa },
      ...(reg.PAR_vpni ? [{ simbolo: "PAR_vpni", valor: dinheiro(reg.PAR_vpni.valor), ref: ids.PAR_vpni }] : reg.PAR_inc ? [{ simbolo: "PAR_vpni", valor: dinheiro(0n), ref: null }] : []),
      ...(reg.PAR_inc ? [{ simbolo: "PAR_inc", valor: dinheiro(reg.PAR_inc.valor), ref: ids.PAR_inc }] : []),
    ]);
    nPAR.delta = dPAR;
    emitir(nPAR);
    fim("PAR_pct", ids.PAR, "formula", "passo", "parcelas", reg.PAR_pct);
    if (reg.pct_t) fim("pct_t", ids.PAR_pct, "formula", "passo", null, reg.pct_t, termosDe(reg.pct_t));
    fim("PAR_fixa", ids.PAR, "formula", "passo", "parcelas", reg.PAR_fixa);
    if (reg.PAR_vpni) fim("PAR_vpni", ids.PAR, "formula", "passo", "parcelas", reg.PAR_vpni);
    if (reg.PAR_inc) fim("PAR_inc", ids.PAR, "formula", "passo", "parcelas", reg.PAR_inc);
    // 13º e remuneração-base
    fim("D13", mesId, "formula", "componente", "decimo_terceiro", reg.D13);
    fim("RB", ids.D13, "formula", "passo", null, reg.RB, termosDe(reg.RB));
    if (reg.PARB_pct) fim("PARB_pct", ids.RB, "formula", "passo", null, reg.PARB_pct);
    // 1/3 de férias
    fim("FER", mesId, "formula", "componente", "terco_ferias", reg.FER);
    // encargos
    const nENC = no(ids.ENC, mesId, "soma", "componente", endMes({ componente: "encargos" }), "nucleo.encargos", dinheiro(ENC), [
      { simbolo: "ENC_base", valor: dinheiro(reg.ENC_base.valor), ref: ids.ENC_base }, { simbolo: "ENC_13", valor: dinheiro(reg.ENC_13.valor), ref: ids.ENC_13 },
      { simbolo: "ENC_fer", valor: dinheiro(reg.ENC_fer.valor), ref: ids.ENC_fer },
    ]);
    nENC.delta = dENC;
    emitir(nENC);
    fim("ENC_base", ids.ENC, "formula", "passo", "encargos", reg.ENC_base);
    fim("ENC_13", ids.ENC, "formula", "passo", "encargos", reg.ENC_13);
    fim("ENC_fer", ids.ENC, "formula", "passo", "encargos", reg.ENC_fer);
    // eventos do mês (vencimento de trilhas e enquadramento): explicam, não somam (sem componente)
    let i = 0;
    for (const e of eventos ?? []) {
      emitir(no(`${mesId}/ev${i++}`, mesId, "evento", "passo", endMes({}), "nucleo.evento_trilha", { u: "texto", v: e.efeito }, [
        { simbolo: "trilha", valor: { u: "texto", v: e.trilha }, ref: null },
        { simbolo: "contador", valor: { u: "quantidade", v: String(e.contador) }, ref: null },
        { simbolo: "ciclo", valor: { u: "quantidade", v: String(e.ciclo) }, ref: null },
        { simbolo: "p", valor: fracao(e.pn, e.pd), ref: null },
        { simbolo: "de", valor: { u: "posicao", eixo1: e.de.eixo1, eixo2: e.de.eixo2 }, ref: null },
        { simbolo: "para", valor: { u: "posicao", eixo1: e.para.eixo1, eixo2: e.para.eixo2 }, ref: null },
      ]));
    }
    const enq = cr.run.enquadramento;
    if (enq && enq.t === m.t) {
      emitir(no(`${mesId}/enq`, mesId, "evento", "passo", endMes({}), "nucleo.enquadramento", { u: "texto", v: enq.tipo }, termosEnquadramento(cr, enq)));
    }
    // mecanismos da v2 (etapa 2): estágio, ganho depois do topo, primeiro interstício; explicam, não somam
    let j = 0;
    for (const x of extras ?? []) {
      conferirId(x.passo);
      emitir(no(`${mesId}/m${j++}`, mesId, "evento", "passo", endMes({}), x.passo, { u: "texto", v: x.resumo },
        x.termos.map(([simbolo, valor]) => ({ simbolo, valor, ref: null }))));
    }
    // eventos da linha no mês (ADE, VPNI): calculados por linha, não por trecho da massa
    for (const x of m.eventos ?? []) {
      emitir(no(`${mesId}/m${j++}`, mesId, "evento", "passo", endMes({}), x.id, x.valor ?? { u: "texto", v: x.resumo },
        x.termos.map(([simbolo, valor]) => ({ simbolo, valor, ref: null }))));
    }
    return [Number(TOT), dTOT];
  }

  /** Mês sem o detalhe dos passos: o total e os cinco componentes (só valores), que fecham com o total. */
  function construirMesResumo(m, mesId, paiId, endMes, ids) {
    const [VEN, PAR, D13, FER, ENC, TOT] = m.totais;
    ids.VEN = `${mesId}/VEN`;
    ids.D13 = `${mesId}/D13`;
    ids.FER = `${mesId}/FER`;
    const dm = m.deltas;
    const dTOT = dm === null ? null : dm[0] + dm[1] + dm[2] + dm[3] + dm[4];
    const comDelta = (n, d) => {
      n.delta = d;
      emitir(n);
    };
    const nMes = no(mesId, paiId, "soma", "mes", endMes({ componente: "total" }), "nucleo.total", centavos(TOT), null);
    if (m.insumos) nMes.insumos = insumosDoNo(m.insumos, ultimosInsumos);
    comDelta(nMes, dTOT);
    comDelta(no(ids.VEN, mesId, "formula", "componente", endMes({ componente: "vencimento" }), "nucleo.vencimento", centavos(VEN), null), dm && dm[0]);
    comDelta(no(ids.PAR, mesId, "soma", "componente", endMes({ componente: "parcelas" }), "nucleo.parcelas", centavos(PAR), null), dm && dm[1]);
    comDelta(no(ids.D13, mesId, "formula", "componente", endMes({ componente: "decimo_terceiro" }), "nucleo.d13_mes", centavos(D13), null), dm && dm[2]);
    comDelta(no(ids.FER, mesId, "formula", "componente", endMes({ componente: "terco_ferias" }), "nucleo.ferias", centavos(FER), null), dm && dm[3]);
    comDelta(no(ids.ENC, mesId, "soma", "componente", endMes({ componente: "encargos" }), "nucleo.encargos", centavos(ENC), null), dm && dm[4]);
    return [Number(TOT), dTOT];
  }

  function termosEnquadramento(cr, enq) {
    const termos = [];
    const origem = cr.carrAtual;
    for (const [s, d, w] of enq.pares.slice(0, MAX_POSICOES)) {
      const de = rotulos(origem, s);
      termos.push({ simbolo: rotuloTexto(de), valor: rotulos(cr.cen, d), ref: null });
      termos.push({ simbolo: `w(${rotuloTexto(de)})`, valor: fracao(w, enq.D), ref: null });
    }
    return termos;
  }

  function construirTrecho(cr, sp, trechoId, paiId, endMes) {
    const tr = cr.run.trechos[sp];
    const n = tr.posicoes.length;
    const termos = [];
    const filhos = [];
    const H = tr.H; // horas-aula por mês em centésimos (BigInt) ou null
    for (const p of tr.posicoes.slice(0, MAX_POSICOES)) {
      const k = p.ganho ? p.ganho.k : 0;
      const rot = rotuloTexto(p.rotulos) + (k >= 1 ? ` · ${k} ganho${k > 1 ? "s" : ""}` : "");
      const cid = `${trechoId}/${rot}`;
      const ultimo = p.cadeia[p.cadeia.length - 1].valor;
      const valorFinal = p.ganho ? p.ganho.valor : ultimo;
      const cadeia = p.cadeia.map((c, i) => ({
        simbolo: i === 0 ? "versão" : `revisão ${i} (${c.revisao.micro / 1e6}%)`, valor: centavos(c.valor), ref: null,
      }));
      if (p.ganho) {
        const [num, den] = fatorGanhoDe(p.ganho);
        cadeia.push({ simbolo: "V", valor: centavos(ultimo), ref: null }, { simbolo: "F_k", valor: fracao(num, den), ref: null });
      }
      termos.push({ simbolo: `w(${rot})`, valor: fracao(p.w, tr.D), ref: null });
      if (H === null) {
        termos.push({ simbolo: `V(${rot})`, valor: centavos(valorFinal), ref: cid });
        filhos.push(no(cid, trechoId, "formula", "passo", endMes({}), p.ganho ? "apos_topo.celula" : "nucleo.celula", centavos(valorFinal), cadeia));
      } else {
        // hora-aula: o valor da célula é por hora-aula; o valor mensal é a hora-aula vezes as horas-aula do mês (sem arredondar)
        const hid = `${cid}/h`;
        const mensal = fracao(BigInt(valorFinal) * H, 10000n);
        termos.push({ simbolo: `V(${rot})`, valor: mensal, ref: hid });
        filhos.push(no(hid, trechoId, "formula", "passo", endMes({}), "hora_aula.valor_mensal", mensal, [
          { simbolo: "V", valor: centavos(valorFinal), ref: cid }, { simbolo: "h", valor: fracao(H, 100n), ref: null },
        ]));
        filhos.push(no(cid, hid, "formula", "passo", endMes({}), p.ganho ? "apos_topo.celula" : "nucleo.celula", centavos(valorFinal), cadeia));
      }
    }
    if (tr.desconto) termos.push({ simbolo: "desconto_pendente", valor: fracao(tr.desconto.num, tr.desconto.den), ref: null });
    termos.push({ simbolo: "valor exato", valor: fracao(tr.N, tr.Dn * 100n), ref: null });
    emitir(no(trechoId, paiId, "formula", "passo", endMes({}), "nucleo.valor_esperado", fracao(tr.N, tr.Dn * 100n), termos, n > MAX_POSICOES ? ["POSICOES_OMITIDAS"] : null));
    if (tr.carga !== null) {
      emitir(no(`${trechoId}/carga`, trechoId, "evento", "passo", endMes({}), "carga_horaria.tabela", { u: "texto", v: `${tr.carga} h` }, [
        { simbolo: "carga", valor: { u: "quantidade", v: String(tr.carga) }, ref: null }, { simbolo: "versao", valor: { u: "texto", v: tr.versao.inicio }, ref: null },
      ]));
    }
    for (const f of filhos) emitir(f);
  }

  return rastro;
}
