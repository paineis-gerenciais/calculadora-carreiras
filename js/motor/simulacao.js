// Motor de cálculo: valor esperado do custo por linha, mês e cenário (docs/dados/regras-calculo.md, seções 2 a 10).
// Aritmética exata em BigInt (ADR 0001, decisão N3). Sem DOM, sem Firebase, sem relógio, sem aleatoriedade.
//
// Estrutura do cálculo:
//  1. `compilar` transforma o JSON v1 já validado em estruturas de cálculo (tabelas por mês, trilhas, parcelas...).
//  2. Para cada chave (posição inicial + meses cumpridos) `percorrer` faz a evolução da distribuição de massa uma só vez
//     e guarda, por trecho de meses, o numerador do vencimento esperado (soma massa x valor da célula) e seu denominador.
//     A massa é inteira com denominador comum (a linha do tempo dos vencimentos não depende do sucesso).
//  3. Para cada linha da base, `linhaCenario` calcula os componentes mês a mês só com inteiros.
import { COMPONENTES, ErroMotor, LIMITES, PREFIXO_MESES_CUMPRIDOS, PREFIXO_PRIMEIRO_CICLO, VERSAO_ESPECIFICACAO } from "./constantes.js";
import { compilarAde, detalheAde, percentualAde, resultadosEmVigor } from "./ade.js";
import { absorverU, compilarVpni, corrigirU, criarTabelaU, internarU } from "./vpni.js";
import { UNIDADE_DELTA, deltaPonto } from "./delta.js";
import { protegerLinhas } from "./memoria.js";
import { criarRastreador } from "./memoria/rastreador.js";
import { compilarDecimoFerias, decimoTerceiro, encargos, tercoFerias } from "./decimo-ferias.js";
import {
  E8, E12, centavosDeTexto, fatorPermanencia, formatarFracao, indiceMes, mdc, microPercentual, potenciasPermanencia,
  rdiv, rdivS, textoMes, E6,
} from "./numero.js";
import { aplicarRevisao, tabelaBase, tabelasDaVersao } from "./tabela.js";
import { aplicarGanhos, chaveTopo, criarTopo, decodificar, noTopo, proximoGanho, relogio, valorDaChave, valorEfetivo } from "./topo.js";
import { horizonte, validarEstudo } from "./validacao.js";
import { COORTE_UNICA } from "./movimentacao.js";
import { numerador13, plano13 } from "./inativos.js";
import { linhasNormalizadasInativos } from "./base-inativos.js";
import { verificarLrf } from "./lrf.js";
import { atrasoCentesimos, atrasoEhDecimal, atrasoInteiro, atrasoTexto, moedasDaCarreira, rotulosDeMoedas, subLinhasDe } from "./atraso.js";
import { compilarPop, coorteDoMes, fatores, fatoresSem, fluxoPopulacao, regraAposentadoria } from "./populacao.js";

const MAXS = Number.MAX_SAFE_INTEGER;

function falhaGrande(onde) {
  return new ErroMotor({
    codigo: "RESULTADO_GRANDE_DEMAIS",
    mensagem: `O resultado passa do maior valor que o simulador consegue somar com exatidão${onde ? ` (${onde})` : ""}. Reduza o horizonte ou os valores.`,
    caminho: "",
  });
}

// ------------------------------------------------------------------------------------------- compilação

/**
 * Suspensões da contagem (#24; regras v2, seção 11): valem para todos os cenários da carreira. Cada subconjunto das suspensões é uma
 * coorte, com peso igual ao produto de φ (afetada) ou 1 − φ (não afetada), afetações independentes. Pesos são inteiros sobre `E8^k`.
 * Também junta os avisos fixos da carreira: a premissa de cada suspensão, trilha inexistente no cenário e mecanismo sem mês ativo.
 */
function compilarSuspensoes(ctx, carr) {
  const lista = Array.isArray(carr.json.suspensoes) ? carr.json.suspensoes : [];
  carr.suspensoes = lista.map((s, i) => {
    const inicioT = indiceMes(s.inicio) - ctx.P;
    return {
      i, nome: s.nome, inicioT, fimT: inicioT + s.meses - 1, meses: s.meses, phi: BigInt(microPercentual(s.pct_servidores)),
      pct: s.pct_servidores, trilhas: s.trilhas === undefined || s.trilhas === "todas" ? null : new Set(s.trilhas),
      zera: s.efeito === "zera", inclEst: s.inclui_estagio === true, efeito: s.efeito ?? "congela",
    };
  });
  const k = carr.suspensoes.length;
  carr.coortes = [];
  for (let mascara = 0; mascara < 2 ** k; mascara++) {
    let w = 1n;
    const susp = [];
    carr.suspensoes.forEach((s, b) => {
      const afetada = (mascara >> b) & 1;
      w *= afetada ? s.phi : E8 - s.phi;
      if (afetada) susp.push(s);
    });
    if (w > 0n) carr.coortes.push({ w, susp });
  }
  carr.wDen = E8 ** BigInt(k);
  carr.avisosFixos = [];
  // ADE (CA-21.2): linha sem `avaliacoes_acumuladas` (coluna ausente ou vazia) não é elegível e a parcela vale 0 para ela; o aviso diz quantas ficaram fora
  if (carr.atual.ade) {
    const colAv = carr.json.base.colunas.indexOf("avaliacoes_acumuladas");
    const fora = carr.json.base.linhas.filter((l) => colAv < 0 || l[colAv] === null || l[colAv] === undefined || l[colAv] === "").length;
    if (fora > 0) {
      carr.avisosFixos.push({ codigo: "ADE_LINHAS_SEM_AVALIACOES", cen: carr.atual, t: 1, mensagem: `Adicional de desempenho: ${fora} ${fora === 1 ? "linha da base está sem" : "linhas da base estão sem"} avaliacoes_acumuladas (de ${carr.json.base.linhas.length}); ${fora === 1 ? "ela não é elegível e a parcela vale 0 para ela" : "elas não são elegíveis e a parcela vale 0 para elas"}.` });
    }
  }
  for (const s of carr.suspensoes) {
    carr.avisosFixos.push({ codigo: "PREMISSA_SUSPENSAO", cen: carr.atual, t: Math.min(Math.max(s.inicioT, 1), ctx.n), mensagem: `Suspensão ${s.nome}: ${s.pct}% dos servidores afastados por ${s.meses} ${s.meses === 1 ? "mês" : "meses"} a partir de ${textoMes(ctx.P + s.inicioT)} é uma premissa sua, não vem da base de servidores (a base não traz o histórico de afastamentos): o resultado é um cenário de sensibilidade.` });
    for (const cen of carr.cenarios) {
      if (s.trilhas === null) continue;
      for (const id of s.trilhas) {
        if (!cen.trilhas.some((tr) => tr.id === id)) carr.avisosFixos.push({ codigo: "SUSPENSAO_SEM_TRILHA", cen, t: 1, mensagem: `Cenário ${cen.nome}: a suspensão ${s.nome} cita a trilha ${id}, que não existe neste cenário; ela é ignorada aqui.` });
      }
    }
  }
  // população (etapa 6): premissas e avisos da carreira (regras de população, seção 19.4)
  if (carr.pop !== null) {
    const pp = carr.pop;
    const aviso = (codigo, mensagem) => carr.avisosFixos.push({ codigo, cen: carr.atual, t: 1, mensagem });
    if (pp.apos) {
      if (ctx.rn !== E12) aviso("SAIDA_E_APOSENTADORIA", "A taxa de saída anual é maior que 0 e a aposentadoria por regra está ligada: use a taxa só para exoneração e óbito, senão as aposentadorias são contadas duas vezes.");
      const col = carr.json.base.colunas.indexOf("meses_ate_aposentadoria");
      const sem = carr.json.base.linhas.filter((l) => col < 0 || l[col] === null || l[col] === undefined || l[col] === "").length;
      if (sem > 0) aviso("APOSENTADORIA_SEM_MESES", `Aposentadoria por regra: ${sem} ${sem === 1 ? "linha da base está sem" : "linhas da base estão sem"} meses_ate_aposentadoria e não se aposentam no horizonte.`);
      aviso("PREMISSA_APOSENTADORIA", `Aposentadoria por regra (${pp.apos.regime === "rgps" ? "RGPS: o provento sai da conta do ente" : "RPPS: o provento entra na conta de inativos"}): a aposentadoria é independente da posição e da taxa de saída, e quem se aposenta deixa de gerar encargos patronais.`);
      if (pp.apos.regime === "rpps") {
        if ([...pp.apos.porCoorte.values()].some((r) => !r.paridade) && ctx.inat.semIndice) aviso("INATIVOS_SEM_REAJUSTE", "Benefícios sem paridade: sem reajuste (nenhum índice informado).");
        if (ctx.inat.semExtincao) aviso("INATIVOS_SEM_EXTINCAO", "Sem extinção de benefícios: o estoque de aposentados só se mantém, o que superestima o custo em horizontes longos.");
      }
    }
    if (pp.ing) aviso("PREMISSA_INGRESSOS", "Ingressos: servidores esperados (valor fracionário) do plano de concurso e da reposição, iguais nos dois cenários; o 13º do primeiro ano é proporcional e o 1/3 de férias começa depois de 12 meses.");
  }
  // inativos e pensionistas (etapa 6, PR 2): premissas e avisos (regras de população, 20.3)
  const geraInativos = carr.pop !== null && carr.pop.apos !== null && carr.pop.apos.regime === "rpps";
  if (carr.inatBase.length > 0 || geraInativos) {
    const aviso = (codigo, mensagem, cen = carr.atual, t = 1) => carr.avisosFixos.push({ codigo, cen, t, mensagem });
    aviso("PREMISSA_INATIVOS", `Inativos e pensionistas (${ctx.inat.modo === "a_parte" ? "conta à parte: não soma ao total dos ativos" : "somados ao total"}): o 13º segue o cronograma do 13º dos ativos, com base no provento do mês de cada parcela; encargos sobre proventos: ${Number(ctx.inat.enB) / 1e6}%.`);
    if (carr.inatBase.length > 0) {
      if (carr.inatBase.some((l) => !l.paridade) && ctx.inat.semIndice) aviso("INATIVOS_SEM_REAJUSTE", "Benefícios sem paridade: sem reajuste (nenhum índice informado).");
      if (ctx.inat.semExtincao) aviso("INATIVOS_SEM_EXTINCAO", "Sem extinção de benefícios: o estoque de beneficiários só se mantém, o que superestima o custo em horizontes longos.");
    }
    if (ctx.inat.modo === "a_parte" && carr.pop?.apos) aviso("INATIVOS_A_PARTE_COM_APOSENTADORIA", "Aposentadorias por regra ligadas e conta à parte: os ativos caem e a despesa migra para o bloco dos inativos.");
    const comParidade = carr.inatBase.some((l) => l.paridade) || (geraInativos && [...carr.pop.apos.porCoorte.values()].some((r) => r.paridade));
    if (comParidade) {
      for (const p of carr.propostas) if (!p.inatAcomp) aviso("INATIVOS_NAO_ACOMPANHAM", `Cenário ${p.nome}: os inativos com paridade não acompanham a tabela da proposta (ficam na tabela do cenário atual); a validação jurídica é do órgão.`, p, Math.min(Math.max(p.vigT, 1), ctx.n));
    }
  }
  // mecanismo com janela que nunca fica ativa no horizonte (regras v2, seção 12.2)
  for (const cen of carr.cenarios) {
    const t0 = cen.papel === "proposta" ? cen.vigT : 1;
    const nunca = (x) => x.janela && !Array.from({ length: ctx.n - Math.max(t0, 1) + 1 }, (_, i) => i + Math.max(t0, 1)).some((t) => ativoEm(x, t));
    const itens = listarJanelas(cen);
    for (const [x, nome] of itens) if (nunca(x)) carr.avisosFixos.push({ codigo: "MECANISMO_INATIVO_NO_HORIZONTE", cen, t: Math.max(t0, 1), mensagem: `Cenário ${cen.nome}: o mecanismo ${nome} não fica ativo em nenhum mês do horizonte; não tem efeito neste estudo.` });
  }
}

/** Janela de um mecanismo (#25) em meses do horizonte (`t`, de 1 a n): `desdeT`/`ateT` = null quando o limite está vazio. */
function janelaDe(ctx, obj) {
  const desdeT = typeof obj.desde === "string" ? indiceMes(obj.desde) - ctx.P : null;
  const ateT = typeof obj.ate === "string" ? indiceMes(obj.ate) - ctx.P : null;
  return { desdeT, ateT, janela: desdeT !== null || ateT !== null };
}

/** O mecanismo com janela está ativo no mês `t`? (regras v2, seção 12.2: `desde ≤ m ≤ ate`, limite vazio = aberto). */
const ativoEm = (x, t) => (x.desdeT === null || t >= x.desdeT) && (x.ateT === null || t <= x.ateT);

/**
 * Incorporação herdada (#29, decisão 19): a proposta herda a incorporação feita no cenário atual antes de `inicio_vigencia`. As parcelas
 * de mesmo nome deixam de pagar percentual na proposta desde a vigência; se a proposta não tem a parcela, herda o valor fixo mesmo assim.
 * Incorporação da proposta de parcela já herdada é descartada (o direito já foi incorporado no atual).
 */
function herdarIncorporacoes(atual, p) {
  p.herdadas = atual.eventos.filter((e) => e.tipo === "inc" && e.t < p.vigT);
  if (p.herdadas.length === 0) return;
  const nomes = new Set(p.herdadas.flatMap((e) => e.nomes));
  for (const x of p.parcelas) if (nomes.has(x.nome)) x.incT = p.vigT;
  p.eventos = p.eventos.filter((e) => {
    if (e.tipo !== "inc") return true;
    e.nomes = e.nomes.filter((nm) => !nomes.has(nm));
    e.parcelas = e.parcelas.filter((x) => !nomes.has(x.nome));
    return e.nomes.length > 0;
  });
}

/** Coortes a que a parcela se aplica (#22): `null` = todas. */
const coortesDe = (p) => (Array.isArray(p.aplica_coortes) && p.aplica_coortes.length > 0 ? new Set(p.aplica_coortes) : null);

function compilarCenario(ctx, carr, json, ordem) {
  const proposta = json.papel === "proposta";
  const eixos = json.regras.eixos;
  const rot1 = eixos[0].rotulos;
  const rot2 = eixos[1].rotulos;
  const cen = {
    id: json.id, nome: json.nome, papel: json.papel, ordem,
    inicioVigencia: proposta ? json.inicio_vigencia : null,
    vigT: proposta ? indiceMes(json.inicio_vigencia) - ctx.P : 0,
    rot1, rot2, n1: rot1.length, n2: rot2.length, eixosNomes: [eixos[0].nome, eixos[1].nome],
    idx1: new Map(rot1.map((r, i) => [r, i])), idx2: new Map(rot2.map((r, i) => [r, i])),
    trilhas: [], naoAcumula: [], parcelas: [], enq: null, pctCache: new Map(),
    // uma vista por carga horária da carreira (`null` = carreira sem tabelas por carga): tabela de cada mês e cache das revisões
    vistas: new Map(carr.cargas.map((carga) => [carga, { carga, tabs: null, tabV: null, tabE: null, cache: new Map() }])),
    estagio: null, topo: null, temPrimeiro: false, temSoApos: false, ade: null, vp: null,
    json,
  };
  const est = json.regras.estagio ?? null;
  const modoDe = new Map(est ? est.trilhas.map((x) => [x.trilha, x.modo]) : []);
  const porId = new Map();
  json.regras.trilhas.forEach((t, idx) => {
    const P = microPercentual(t.taxa_exito); // % x 10^6
    let pn = BigInt(P);
    let pd = E8;
    const g = mdc(pn, pd);
    pn /= g;
    pd /= g;
    const modo = modoDe.get(t.id) ?? "livre";
    const janela = janelaDe(ctx, t);
    const tr = {
      idx, id: t.id, eixo: t.eixo - 1, passos: t.passos, ciclo: t.intersticio_meses + atrasoInteiro(t.atraso_efeito_meses), ...janela,
      // atraso médio decimal (#18, regras de população 22.1): chave da moeda (trilha e atraso) e posição dela na carreira; `ciclo` guarda o grupo de atraso `a`
      moeda: atrasoEhDecimal(t.atraso_efeito_meses) ? `${t.id}|${atrasoCentesimos(t.atraso_efeito_meses)}` : null, moedaIdx: -1,
      pn, pd, primeiroMaior: t.regra_posicao_outro_eixo === "primeiro_maior",
      // primeiro interstício (#13): ciclo do primeiro período (com o atraso do efeito), ou null
      cicloPrim: typeof t.primeiro_intersticio_meses === "number" ? t.primeiro_intersticio_meses + atrasoInteiro(t.atraso_efeito_meses) : null,
      // estágio probatório (#11): 0 = livre; 1 = adia (só vence depois do estágio); 2 = inicia_apos (só conta depois do estágio)
      modo: modo === "adia" ? 1 : modo === "inicia_apos" ? 2 : 0,
    };
    if (tr.cicloPrim !== null) cen.temPrimeiro = true;
    if (t.apos_topo) {
      const w = janelaDe(ctx, t.apos_topo);
      cen.topo = criarTopo({ eixo: tr.eixo, aposTopo: t.apos_topo, n1: rot1.length, n2: rot2.length, n: ctx.n, desdeT: w.desdeT, ateT: w.ateT });
      cen.topo.janela = w.janela;
      cen.topo.desdeT = w.desdeT;
      cen.topo.ateT = w.ateT;
    }
    cen.trilhas.push(tr);
    porId.set(t.id, tr);
  });
  cen.naoAcumula = json.regras.nao_acumulacao.map((id) => porId.get(id));
  // cota e vagas (#20): no máximo uma trilha com cota ativa; os candidatos ficam no estado `ag` (bit na chave da massa, `cen.B` = n1·n2)
  cen.cota = null;
  json.regras.trilhas.forEach((t) => {
    if (t.cota && t.cota.ativa === true) {
      const c = t.cota;
      const tr = porId.get(t.id);
      tr.cota = true;
      cen.cota = {
        tr, janelaMes: c.janela_mes, modo: c.modo, escopo: c.escopo ?? "carreira", acumula: c.acumula_sobra === true,
        valores: new Map(c.valores.map((v) => [v.exercicio, v.valor])),
      };
    }
  });
  if (est) {
    const e = est.efeito;
    const pe = BigInt(microPercentual(e.taxa_exito));
    const g = mdc(pe, E8);
    cen.estagio = {
      total: est.duracao_meses + est.atraso_efeito_meses,
      efeito: e.passos >= 1
        ? { id: "estagio", eixo: e.eixo - 1, passos: e.passos, pn: pe / g, pd: E8 / g, primeiroMaior: e.regra_posicao_outro_eixo === "primeiro_maior", ciclo: 0, cicloPrim: null }
        : null,
    };
  }
  for (const p of json.regras.parcelas) {
    const soApos = p.so_apos_estagio === true;
    if (soApos) cen.temSoApos = true;
    const jan = janelaDe(ctx, p);
    if (p.tipo === "faixas_avaliacoes") continue; // o ADE é compilado depois das parcelas por tempo (o teto conjunto as consulta)
    if (p.tipo === "titulacao") {
      cen.parcelas.push({ tipo: "titulacao", nome: p.nome, coortes: coortesDe(p), incT: null, integra: p.integra_remuneracao, soApos, ...jan, cod: new Map(Object.keys(p.codigos).map((k) => [k, microPercentual(p.codigos[k])])) });
    } else {
      cen.parcelas.push({ tipo: "tempo", nome: p.nome, coortes: coortesDe(p), incT: null, integra: p.integra_remuneracao, soApos, ...jan, pct: microPercentual(p.pct_por_bloco), bloco: p.bloco_meses, max: p.max_blocos });
    }
  }
  // eventos extraordinários (#29): reinício da contagem e incorporação; na proposta só valem de `inicio_vigencia` em diante
  cen.eventos = [];
  for (const ev of json.regras.eventos ?? []) {
    const t = indiceMes(ev.mes) - ctx.P;
    if (proposta && t < cen.vigT) continue;
    if (ev.tipo === "reinicio_contagem") cen.eventos.push({ tipo: "reinicio", t, ids: ev.trilhas === undefined || ev.trilhas === "todas" ? null : new Set(ev.trilhas) });
    else {
      const ps = ev.parcelas.map((nome) => cen.parcelas.find((x) => x.nome === nome));
      for (const x of ps) x.incT = t;
      cen.eventos.push({ tipo: "inc", t, parcelas: ps, integra: ps[0].integra, nomes: ev.parcelas.slice() });
    }
  }
  cen.temCoortes = cen.parcelas.some((x) => x.coortes !== null);
  cen.cargos = new Map((json.regras.cargos ?? []).map((g) => [g.codigo, g]));
  const jsonAde = json.regras.parcelas.find((p) => p.tipo === "faixas_avaliacoes");
  if (jsonAde) cen.ade = compilarAde(jsonAde, janelaDe(ctx, jsonAde), new Map(cen.parcelas.filter((p) => p.tipo === "tempo").map((p) => [p.nome, p])));
  cen.vp = compilarVpni(json.regras.vpni, janelaDe(ctx, json.regras.vpni ?? {}));
  const versoes = json.regras.versoes.slice().sort((a, b) => indiceMes(a.inicio_vigencia) - indiceMes(b.inicio_vigencia));
  cen.versoes = versoes.map((v) => {
    const ref = indiceMes(v.referencia_valores);
    return {
      inicio: indiceMes(v.inicio_vigencia), ref, s: ctx.rev.filter((r) => r.idx <= ref).length, json: v,
      tabelas: new Map(tabelasDaVersao(v).map((x) => [x.carga, x.json])),
    };
  });
  cen.enqJson = proposta ? json.enquadramento : null;
  cen.inatAcomp = !proposta || json.inativos_acompanham !== false; // inativos com paridade acompanham a proposta (regras de população, 20.1)
  cen.B = cen.topo !== null ? cen.topo.B : 0; // 0: a chave da massa é só a posição; senão, o resto da divisão por B é posição e ganho depois do topo
  return cen;
}

/**
 * Tabela (lista plana de centavos BigInt) da versão `v`, na carga da vista, com as revisões gerais até a de índice `e - 1`.
 * Só a tabela pedida fica guardada: as intermediárias da cadeia de revisões são descartadas (M2, #496: com 20 versões e 30
 * revisões, guardá-las multiplicava a memória por 5). Quem precisa de cada elo (memória de cálculo) pede um a um, em ordem.
 */
function tabelaDaVersao(ctx, cen, vista, v, e) {
  const ver = cen.versoes[v];
  const chave = v * 256 + e;
  let tb = vista.cache.get(chave);
  if (tb) return tb;
  // parte da tabela guardada mais próxima abaixo de `e`; sem nenhuma, da tabela da versão
  let x = e - 1;
  while (x >= ver.s && !vista.cache.has(v * 256 + x)) x--;
  if (x >= ver.s) tb = vista.cache.get(v * 256 + x);
  else {
    tb = tabelaBase(ver.tabelas.get(vista.carga), [{ rotulos: cen.rot1 }, { rotulos: cen.rot2 }], `${cen.caminho}.regras.versoes`);
    x = ver.s;
  }
  for (; x < e; x++) tb = aplicarRevisao(tb, ctx.rev[x].micro);
  vista.cache.set(chave, tb);
  return tb;
}

function montarTabelas(ctx, cen, tIni, tFim) {
  for (const vista of cen.vistas.values()) {
    vista.tabs = new Array(tFim + 1).fill(null);
    vista.tabV = new Array(tFim + 1).fill(0); // versão e número de revisões aplicadas em cada mês (memória de cálculo)
    vista.tabE = new Array(tFim + 1).fill(0);
    let v = -1;
    for (let t = tIni; t <= tFim; t++) {
      const m = ctx.P + t;
      while (v + 1 < cen.versoes.length && cen.versoes[v + 1].inicio <= m) v++;
      if (v < 0) {
        throw new ErroMotor({
          codigo: "SEM_VERSAO_VIGENTE",
          mensagem: `O cenário ${cen.nome} não tem versão de tabela vigente em ${textoMes(m)}.`,
          caminho: cen.caminho,
        });
      }
      const e = Math.max(ctx.eRev[t], cen.versoes[v].s);
      vista.tabs[t] = tabelaDaVersao(ctx, cen, vista, v, e);
      vista.tabV[t] = v;
      vista.tabE[t] = e;
    }
  }
}

/**
 * Tabelas mensais de uma carreira, montadas só quando ela vai ser calculada (M2, #496): `compilar` não as monta, para a memória
 * não somar as tabelas de todas as carreiras. Quem usa `vista.tabs` chama esta função antes.
 */
function montarCarreira(ctx, carr) {
  montarTabelas(ctx, carr.atual, 1, ctx.n);
  for (const p of carr.propostas) if (!p.fora) montarTabelas(ctx, p, p.vigT, ctx.n);
}

/** Solta as tabelas e os caches de uma carreira já calculada (M2, #496). Só caches: nada do resultado depende deles. */
function liberarCarreira(ctx, carr) {
  for (const cen of carr.cenarios) {
    for (const vista of cen.vistas.values()) {
      vista.tabs = vista.tabV = vista.tabE = null;
      vista.cache.clear();
    }
    cen.pctCache.clear();
    cen.ade?.cache.clear();
    if (cen.topo !== null) cen.topo.cache = new WeakMap();
  }
  ctx.fixaCache.clear();
  ctx.ddCache.clear();
  ctx.pesosCache?.clear();
}

function compilarEnquadramento(ctx, atual, prop) {
  const enq = prop.enqJson;
  prop.enq = { tipo: enq.tipo, mapa: null, busca: null, saltos: null, parc: null };
  if (enq.criterio === "busca_por_eixo") prop.enq.busca = enq.eixo_prioridade - 1;
  if (enq.saltos) prop.enq.saltos = { eixo: enq.saltos.eixo - 1, faixas: enq.saltos.faixas.map((f) => ({ tempo: f.tempo_minimo_meses, passos: f.passos })) };
  if (Array.isArray(enq.parcelamento_ganho) && enq.parcelamento_ganho.length > 0) prop.enq.parc = enq.parcelamento_ganho.map((x) => ({ k: x.meses_apos_vigencia, f: BigInt(microPercentual(x.pct_acumulado)) }));
  // de qual trilha do cenário atual cada trilha da proposta herda o contador: a de mesmo id; sem ela, a trilha única do mesmo eixo
  // (como na v1, em que o contador passava por eixo); trilha nova começa em 0 (-1)
  prop.herda = prop.trilhas.map((tr) => {
    const igual = atual.trilhas.find((x) => x.id === tr.id);
    if (igual) return igual.idx;
    const a = atual.trilhas.filter((x) => x.eixo === tr.eixo);
    const p = prop.trilhas.filter((x) => x.eixo === tr.eixo);
    return a.length === 1 && p.length === 1 ? a[0].idx : -1;
  });
  if (enq.tipo === "depara") {
    prop.enq.mapa = new Map();
    for (const m of enq.mapa) {
      const de = atual.idx1.get(m.de[0]) * atual.n2 + atual.idx2.get(m.de[1]);
      prop.enq.mapa.set(de, prop.idx1.get(m.para[0]) * prop.n2 + prop.idx2.get(m.para[1]));
    }
  }
}

/**
 * Compila o estudo validado. `nMeses` (opcional) força o horizonte em meses (usado pela evolução individual).
 */
function compilar(doc, nMeses) {
  const e = doc.estudo;
  const h = horizonte(doc);
  const P = h.P;
  const n = nMeses ?? h.n;
  const ctx = { doc, P, n, E0: h.E0 };
  ctx.rev = e.revisoes_gerais
    .map((r) => ({ idx: indiceMes(r.mes), micro: microPercentual(r.percentual) }))
    .sort((a, b) => a.idx - b.idx);
  ctx.eP = ctx.rev.filter((r) => r.idx <= P).length; // revisões gerais até o mês da posição
  ctx.eRev = new Array(n + 1).fill(0);
  for (let t = 1; t <= n; t++) ctx.eRev[t] = ctx.rev.filter((r) => r.idx <= P + t).length;
  // fator de permanência
  const saidaMicro = microPercentual(e.taxa_saida_anual);
  ctx.rn = fatorPermanencia(saidaMicro);
  // com aposentadoria ou ingressos (etapa 6) os fatores precisam de escala fina mesmo sem taxa de saída
  // e com atraso médio decimal (os pesos das sub-linhas, 22.1, precisam da escala fina)
  const forcarEscala = doc.carreiras.some((c) => c.movimentacao && (c.movimentacao.aposentadorias?.ativa === true || c.movimentacao.ingressos?.ativo === true))
    || doc.carreiras.some((c) => moedasDaCarreira(c).length > 0);
  const pot = potenciasPermanencia(ctx.rn, n, undefined, forcarEscala);
  ctx.escala = pot.escala;
  ctx.R = pot.R;
  ctx.cfg = compilarDecimoFerias(e, ctx.rn);
  // inativos (etapa 6): extinção, índice dos benefícios sem paridade e encargos (regras de população, 6.1); só os aposentados gerados
  const ie = e.inativos ?? {};
  ctx.inat = {
    rin: fatorPermanencia(microPercentual(ie.taxa_extincao_anual ?? "0")), enB: BigInt(microPercentual(ie.encargos_pct ?? "0")),
    idx: new Map((ie.indice_sem_paridade ?? []).map((x) => [indiceMes(x.mes) - P, BigInt(microPercentual(x.percentual))])),
    modo: ie.modo ?? "somar", semIndice: (ie.indice_sem_paridade ?? []).length === 0, semExtincao: microPercentual(ie.taxa_extincao_anual ?? "0") === 0, pot: null,
  };
  // calendário
  ctx.k = new Array(n + 1).fill(0);
  ctx.tM1 = new Array(n + 1).fill(0);
  ctx.iRef = new Array(n + 1).fill(1);
  const mes1 = ctx.cfg.d13.mes1;
  for (let t = 1; t <= n; t++) {
    const m = P + t;
    ctx.k[t] = (m % 12) + 1;
    if (mes1 !== null) {
      ctx.tM1[t] = m - (m % 12) + mes1 - 1 - P;
      ctx.iRef[t] = ctx.tM1[t] >= 1 ? ctx.tM1[t] : 1;
    }
  }
  ctx.meses = [];
  for (let t = 1; t <= n; t++) ctx.meses.push(textoMes(P + t));
  ctx.exercicios = [];
  ctx.exDe = new Array(n + 1).fill(0);
  for (let t = 1; t <= n; t++) {
    const ano = Math.floor((P + t) / 12);
    let ex = ctx.exercicios[ctx.exercicios.length - 1];
    if (!ex || ex.ano !== ano) {
      ex = { ano, meses: 0, inicio: t - 1, fim: t - 1, anteriorVigencia: ano < h.E0 };
      ctx.exercicios.push(ex);
    }
    ex.meses++;
    ex.fim = t - 1;
    ctx.exDe[t] = ctx.exercicios.length - 1;
  }
  ctx.fixaCache = new Map();
  ctx.incCache = new Map();
  ctx.ddCache = new Map();
  // carreiras e cenários
  ctx.carreiras = doc.carreiras.map((c, a) => {
    const temCargas = Array.isArray(c.cargas_horarias) && c.cargas_horarias.length > 0;
    const carr = {
      json: c, id: c.id, nome: c.nome, ordem: a, cenarios: [], propostas: [], atual: null,
      temCargas, cargas: temCargas ? c.cargas_horarias.slice() : [null],
      // hora-aula (#27): horas-aula por mês de cada carga, em centésimos (BigInt); null = valor mensal
      horas: c.unidade_valor === "hora_aula" ? new Map(c.horas_aula_mes.map((h) => [h.carga_horaria, centavosDeTexto(h.horas)])) : null,
      v2: false,
    };
    c.cenarios.forEach((cj, b) => {
      const cen = compilarCenario(ctx, carr, cj, b);
      cen.caminho = `carreiras[${a}].cenarios[${b}]`;
      carr.cenarios.push(cen);
      if (cen.papel === "atual") carr.atual = cen;
      else carr.propostas.push(cen);
    });
    // atraso médio decimal (#18): moedas (trilha e atraso médio) e sub-linhas; `null` sem atraso decimal (nenhum caminho novo)
    carr.moedas = moedasDaCarreira(c);
    carr.subs = carr.moedas.length > 0 ? subLinhasDe(carr.moedas) : null;
    if (carr.subs !== null) for (const cen of carr.cenarios) for (const tr of cen.trilhas) tr.moedaIdx = tr.moeda === null ? -1 : carr.moedas.findIndex((m) => m.chave === tr.moeda);
    carr.pop = compilarPop(ctx, carr);
    carr.inatBase = linhasNormalizadasInativos(doc, c); // base de inativos e pensionistas (etapa 6, PR 2); [] sem base
    carr.temSaltos = carr.propostas.some((p) => p.enqJson.saltos);
    carr.v2 = temCargas || carr.cenarios.some((cen) => cen.estagio !== null || cen.topo !== null || cen.temPrimeiro);
    // VPNI com estado por massa (#23): se algum cenário absorve, todos os da carreira levam `u` na chave da massa
    carr.vpEstado = carr.cenarios.some((cen) => cen.vp !== null && cen.vp.estado);
    for (const cen of carr.cenarios) {
      if (cen.cota !== null && (cen.topo !== null || carr.vpEstado)) {
        throw new ErroMotor({ codigo: "COTA_INVALIDA", mensagem: `Cenário ${cen.nome}: a cota ainda não funciona junto com ganho depois do topo ou VPNI que absorve.`, caminho: cen.caminho });
      }
      cen.B = cen.topo !== null ? cen.topo.B : carr.vpEstado || cen.cota !== null ? cen.n1 * cen.n2 : 0;
      cen.vpSerie = cen.vp !== null && !carr.vpEstado; // sem estado: a VPNI é uma série só (como a parcela fixa), só corrigida pela revisão geral
    }
    compilarSuspensoes(ctx, carr);
    for (const p of carr.propostas) {
      if (p.vigT > n) {
        // só ocorre na evolução individual com horizonte curto: a proposta ainda não vigora
        p.fora = true;
        continue;
      }
      compilarEnquadramento(ctx, carr.atual, p);
      herdarIncorporacoes(carr.atual, p);
    }
    return carr;
  });
  return ctx;
}

// ------------------------------------------------------------------------------------------- evolução da massa

class Estado {
  constructor(massa, D, c, ver) {
    this.massa = massa; // Map<chave, peso inteiro> com denominador comum D; chave = posição linearizada (ou posição + estado do ganho depois do topo, `topo.js`)
    this.D = D;
    this.c = c; // contadores de cada trilha, na ordem de cadastro (#19)
    this.ver = ver; // muda a cada alteração da massa
    this.pc = c.map(() => null); // `primeiro_ciclo` por trilha (#13): true enquanto o primeiro período da trilha não terminou; null = a trilha não tem
    this.ce = null; // meses de estágio cumpridos (#11); null = estágio concluído ou inexistente
    this.concl = true; // estágio concluído (verdadeiro também sem estágio)
    this.prox = Infinity; // mês do próximo ganho depois do topo (#12)
    this.susp = []; // suspensões da contagem que afetam a coorte (#24)
    this.tags = null; // origens do movimento do mês, só com VPNI que o movimento absorve (#23)
    this.gp = 0n; // ganho do enquadramento ainda não pago (#28), numerador sobre `D`, em unidades da tabela
    this.fases = null; // cota (#20): meses em que massa recém-movida recomeçou o contador da trilha com cota (contador por massa)
  }
  clonar() {
    const x = new Estado(new Map(this.massa), this.D, this.c.slice(), this.ver);
    x.pc = this.pc.slice();
    x.ce = this.ce;
    x.concl = this.concl;
    x.prox = this.prox;
    x.susp = this.susp;
    x.gp = this.gp;
    x.fases = this.fases === null ? null : new Set(this.fases);
    return x;
  }
}

function somar(mapa, chave, w) {
  const x = mapa.get(chave);
  mapa.set(chave, x === undefined ? w : x + w);
}

/** Destino de um sucesso da trilha a partir da posição s; -1 se já está no topo do eixo; -2 - destino se `primeiro_maior` não achou. */
function destino(cen, tabela, s, tr) {
  const { n1, n2 } = cen;
  const i = Math.floor(s / n2);
  const j = s - i * n2;
  if (tr.eixo === 0) {
    if (i === n1 - 1) return -1;
    const i2 = Math.min(i + tr.passos, n1 - 1);
    if (!tr.primeiroMaior) return i2 * n2 + j;
    const v = tabela[s];
    for (let j2 = 0; j2 < n2; j2++) if (tabela[i2 * n2 + j2] > v) return i2 * n2 + j2;
    return -2 - (i2 * n2 + n2 - 1);
  }
  if (j === n2 - 1) return -1;
  const j2 = Math.min(j + tr.passos, n2 - 1);
  if (!tr.primeiroMaior) return i * n2 + j2;
  const v = tabela[s];
  for (let i2 = 0; i2 < n1; i2++) if (tabela[i2 * n2 + j2] > v) return i2 * n2 + j2;
  return -2 - ((n1 - 1) * n2 + j2);
}

/**
 * Estados demais na linha (só com ganho depois do topo, VPNI ou cota; regras v2, seção 2.1): `processarLinha` completa a mensagem com a linha.
 * O teto é do acúmulo, ou seja, dos estados além de um por posição (ganhos e meses no topo, valores de VPNI, candidatos à cota). As posições
 * em si já são limitadas pela tabela (até 60 × 60) e não contam (#496, B4).
 */
let limiteEstados = LIMITES.estadosLinha; // `opcoes.limiteEstados` troca o limite durante um cálculo (só testes)
function conferirEstados(st, cen) {
  if (st.tags !== null || st.massa.size <= limiteEstados) return; // caminho comum: nem precisa separar as posições
  const posicoes = new Set();
  for (const chave of st.massa.keys()) {
    const base = cen.B === 0 ? chave : chave % cen.B;
    posicoes.add(cen.topo === null ? base : base % cen.topo.S);
  }
  const acumulo = st.massa.size - posicoes.size;
  if (acumulo > limiteEstados) {
    const e = new ErroMotor({ codigo: "ESTADOS_DEMAIS", mensagem: "", caminho: "" });
    e.estados = acumulo;
    throw e;
  }
}

/** Aplica um vencimento da trilha a toda a massa. */
function aplicarTrilha(st, cen, tabela, tr, t, avisos, fase = null) {
  if (tr.pn === 0n) return; // êxito 0%: nada muda
  const nova = new Map();
  let semDestino = false;
  const topo = cen.topo;
  for (const [chave, w] of st.massa) {
    const B = cen.B;
    const base = B === 0 ? chave : chave % B; // posição (e estado do ganho depois do topo); o resto da chave é o estado da VPNI (#23)
    const ext = chave - base;
    const s = topo === null ? base : base % topo.S;
    let d = destino(cen, tabela, s, tr);
    if (tr.cota === true) {
      // trilha com cota: quem já é candidato (ag = 1) espera a janela; com êxito, o servidor vira candidato na mesma posição.
      // O contador da trilha é por massa: a chave leva, depois do bit `ag`, o mês `fase` em que a massa recomeçou o contador (0 = o da linha).
      const agB = Math.floor(ext / cen.B) % 2;
      const ph = Math.floor(ext / (2 * cen.B));
      const alvo = fase === null ? ph === 0 : ph === fase;
      if (agB === 1 || d === -1 || !alvo) {
        somar(nova, chave, w * tr.pd);
        continue;
      }
      somar(nova, base + cen.B, w * tr.pn);
      if (tr.pn < tr.pd) {
        if (fase === null) somar(nova, chave, w * (tr.pd - tr.pn));
        else {
          somar(nova, base + 2 * cen.B * t, w * (tr.pd - tr.pn)); // sem êxito, o ciclo recomeça agora
          (st.fases ??= new Set()).add(t);
        }
      }
      continue;
    }
    if (d === -1) {
      somar(nova, chave, w * tr.pd);
      continue;
    }
    if (d <= -2) {
      d = -2 - d;
      semDestino = true;
    }
    let dChave = d;
    if (topo !== null && noTopo(topo, d)) {
      // chegada ao topo: (k, g) = (0, 0) no mês; quem já estava no topo (e muda só o outro eixo) mantém os ganhos
      dChave = base >= topo.S ? chaveTopo(topo, d, decodificar(topo, base).k, decodificar(topo, base).u) : chaveTopo(topo, d, 0, relogio(topo, t));
    }
    dChave += ext;
    somar(nova, dChave, w * tr.pn);
    if (tr.pn < tr.pd) somar(nova, chave, w * (tr.pd - tr.pn));
  }
  if (semDestino) avisos.push({ codigo: "PRIMEIRO_MAIOR_SEM_DESTINO", cen, t });
  st.massa = nova;
  st.D *= tr.pd;
  st.gp *= tr.pd;
  st.ver++;
  if (topo !== null) {
    st.prox = proximoGanho(topo, nova);
    conferirEstados(st, cen);
  } else if (cen.B !== 0) conferirEstados(st, cen);
}

/**
 * Estágio probatório (#11; regras v2, seção 3.2, itens 2, 3 e 6): no mês em que os meses cumpridos alcançam duração + atraso
 * o estágio conclui e o efeito move a massa. Passo 3 da ordem do mês (seção 18), antes dos vencimentos.
 */
function estagioMes(st, cen, tabela, t, avisos, obs, run) {
  if (st.concl) return;
  const e = cen.estagio;
  if (obs) obs.aoEstagio(st, cen, t, st.ce >= e.total ? "conclui" : "andamento", tabela);
  if (st.ce < e.total) return;
  st.concl = true;
  run.tc = t;
  if (e.efeito !== null) aplicarTrilha(st, cen, tabela, e.efeito, t, avisos);
}

/**
 * Eventos do mês t (regras-calculo, seção 4.4, passos 2 a 5; regras v2, seção 18): estágio, vencimentos, não acumulação,
 * aplicação e zerar contadores. `obs.aoEvento(tr, efeito)` é chamado antes de cada aplicação (evolução individual e memória).
 */
function eventosDoMes(st, cen, tabela, t, avisos, obs, run) {
  if (cen.eventos.length > 0) reiniciarContagem(st, cen, t, obs, run);
  if (cen.estagio !== null) estagioMes(st, cen, tabela, t, avisos, obs, run);
  if (cen.trilhas.length === 0) return;
  if (cen.cota !== null && st.fases !== null) {
    // vencimento da trilha com cota para a massa que recomeçou o contador numa janela anterior (contador por massa)
    const trc = cen.cota.tr;
    const fase = t - trc.ciclo;
    if (fase >= 1 && st.fases.has(fase) && (trc.modo === 0 || st.concl) && (!trc.janela || ativoEm(trc, t))) aplicarTrilha(st, cen, tabela, trc, t, avisos, fase);
  }
  let venc = null;
  for (const tr of cen.trilhas) {
    // trilha `adia` ou `inicia_apos` só vence com o estágio concluído (o do mês conta: o efeito já foi aplicado); trilha fora da janela não vence (#25)
    if (st.c[tr.idx] >= (st.pc[tr.idx] === true ? tr.cicloPrim : tr.ciclo) && (tr.modo === 0 || st.concl) && (!tr.janela || ativoEm(tr, t))) (venc ??= []).push(tr);
  }
  if (venc === null) return;
  let perdem = null;
  if (venc.length > 1 && cen.naoAcumula.length) {
    const grupo = cen.naoAcumula.filter((tr) => venc.includes(tr));
    perdem = new Set(grupo.slice(1));
  }
  for (const tr of cen.trilhas) {
    if (!venc.includes(tr)) continue;
    if (perdem && perdem.has(tr)) {
      if (obs) obs.aoEvento(st, tr, "descartada", cen, tabela, t);
      continue;
    }
    if (obs) obs.aoEvento(st, tr, null, cen, tabela, t);
    aplicarTrilha(st, cen, tabela, tr, t, avisos);
  }
  if (obs && venc.length > 1) {
    // trilhas do mesmo eixo vencendo juntas (#19): explica que somam, ou quais a não acumulação descartou
    for (let e = 0; e < 2; e++) {
      const doEixo = venc.filter((tr) => tr.eixo === e);
      if (doEixo.length > 1) obs.aoSoma(e, doEixo.filter((tr) => !(perdem && perdem.has(tr))), doEixo.filter((tr) => perdem && perdem.has(tr)), t);
    }
  }
  for (const tr of venc) {
    st.c[tr.idx] = 0;
    if (st.pc[tr.idx] === true) st.pc[tr.idx] = false; // o primeiro período termina no primeiro vencimento, com ou sem êxito (#13)
  }
}

/** Reinício da contagem (#29, passo 2 da ordem do mês): o contador das trilhas indicadas volta a 0. */
function reiniciarContagem(st, cen, t, obs, run) {
  for (const ev of cen.eventos) {
    if (ev.tipo !== "reinicio" || ev.t !== t) continue;
    const afetadas = cen.trilhas.filter((tr) => ev.ids === null || ev.ids.has(tr.id));
    const antes = afetadas.map((tr) => st.c[tr.idx]);
    for (const tr of afetadas) st.c[tr.idx] = 0;
    if (obs && run.extras) {
      run.extras.push({ t, passo: "eventos.reinicio", resumo: afetadas.map((tr) => tr.id).join(", ") || "nenhuma trilha", termos: [
        ["trilhas", { u: "texto", v: afetadas.map((tr) => tr.id).join(", ") || "nenhuma" }],
        ...afetadas.map((tr, k) => [`contador_${tr.id}_antes`, { u: "quantidade", v: String(antes[k]) }]),
        ["contador_depois", { u: "quantidade", v: "0" }],
      ] });
    }
  }
}

/** Ganho depois do topo do mês (passo 7): devolve os ganhos aplicados ou null. */
function ganhoDoMes(st, cen, t, obs) {
  const ganhos = aplicarGanhos(cen.topo, st, t);
  if (ganhos !== null) {
    if (obs) obs.aoGanho(st, cen, t, ganhos);
    conferirEstados(st, cen);
  }
}

/**
 * Enquadramento no mês da vigência (regras-calculo, seção 7): leva a massa do atual à proposta. `tabA` e `tabP`: tabelas do mês,
 * na carga da linha. Etapa 2: o estágio e o primeiro período passam à proposta (regras v2, seções 3.2 item 7 e 5.2) e os ganhos
 * depois do topo passam se origem e destino estão no topo (seção 4.2, item 2).
 */
function enquadrar(st, atual, prop, t, avisos, tabA, tabP, rastro = null, vpt = null, H = null, passosSalto = 0) {
  const nova = new Map();
  let semDestino = false;
  let reduz = false;
  let menorSem = null;
  const aT = atual.topo;
  const pT = prop.topo;
  let perdeuGanho = false;
  let vpniEncerrada = false;
  let descartaCand = false;
  const enq = prop.enq;
  let gAcc = 0n; // ganho ainda não pago (#28), numerador sobre `st.D`
  for (const [chave, w] of st.massa) {
    const bA = atual.B === 0 ? chave : chave % atual.B; // posição e estado do ganho no cenário atual; o resto da chave é a VPNI (#23)
    const s = aT === null ? bA : bA % aT.S;
    let d;
    if (prop.enq.tipo === "mesma_posicao") d = s;
    else if (prop.enq.tipo === "depara") d = prop.enq.mapa.get(s);
    else {
      // menor valor igual ou maior (empate: menor índice no eixo 1, depois no eixo 2)
      if (menorSem === null) menorSem = new Map();
      d = menorSem.get(s);
      if (d === undefined) {
        const v = tabA[s];
        let melhor = -1;
        if (enq.busca !== null) {
          // busca por eixo (#28): percorre o eixo de prioridade em ordem e, em cada posição, o outro eixo; vale a primeira célula com valor igual ou maior
          const nP = enq.busca === 0 ? prop.n1 : prop.n2;
          const nO = enq.busca === 0 ? prop.n2 : prop.n1;
          for (let a = 0; a < nP && melhor < 0; a++) {
            for (let b = 0; b < nO; b++) {
              const k = enq.busca === 0 ? a * prop.n2 + b : b * prop.n2 + a;
              if (tabP[k] >= v) {
                melhor = k;
                break;
              }
            }
          }
        } else {
          for (let k = 0; k < tabP.length; k++) {
            if (tabP[k] >= v && (melhor < 0 || tabP[k] < tabP[melhor])) melhor = k;
          }
        }
        if (melhor < 0) {
          melhor = tabP.length - 1;
          semDestino = true;
        }
        d = melhor;
        menorSem.set(s, d);
      }
    }
    if (passosSalto > 0) {
      // saltos por tempo no cargo (#28): soma os passos no eixo dos saltos, limitado ao topo
      const i = Math.floor(d / prop.n2);
      const j = d - i * prop.n2;
      d = enq.saltos.eixo === 0 ? Math.min(i + passosSalto, prop.n1 - 1) * prop.n2 + j : i * prop.n2 + Math.min(j + passosSalto, prop.n2 - 1);
    }
    if (tabP[d] < tabA[s]) reduz = true;
    let dChave = d;
    if (pT !== null && noTopo(pT, d)) {
      if (aT !== null && bA >= aT.S) {
        // origem no topo da atual com estado: passa `(k, u)`; a proposta pode ter outro intervalo e outro máximo (cada relógio é do seu cenário)
        const x = decodificar(aT, bA);
        dChave = chaveTopo(pT, d, Math.min(x.k, pT.max), relogio(pT, t) - Math.min(relogio(aT, t) - x.u, pT.cada));
      } else dChave = chaveTopo(pT, d, 0, relogio(pT, t)); // chegada ao topo (ou atual sem o mecanismo): (0, 0) no mês da vigência
    } else if (aT !== null && bA >= aT.S) perdeuGanho = true; // proposta sem ganho depois do topo, ou destino fora do topo
    if (atual.cota !== null && Math.floor((chave - bA) / atual.B) % 2 === 1) {
      // candidato a vaga (regras de população, 7.5): permanece com cota no mesmo eixo; sem cota na proposta é descartado
      if (prop.cota !== null) dChave += prop.B;
      else descartaCand = true;
    }
    if (enq.parc !== null) {
      const vo = aT === null ? tabA[s] : valorDaChave(aT, tabA, bA);
      const vd = pT === null ? tabP[d] : valorDaChave(pT, tabP, dChave);
      if (vd > vo) gAcc += w * (vd - vo);
    }
    if (vpt !== null) {
      // VPNI (#23): o enquadramento absorve a diferença entre o valor de destino na proposta e o de origem no atual; sem bloco `vpni` na proposta ela termina
      const uid = (chave - bA) / atual.B;
      let novo = uid;
      if (uid !== 0) {
        if (prop.vp === null) {
          novo = 0;
          vpniEncerrada = true;
        } else if (prop.vp.abs.enquadramento) {
          const [dn, dd] = difRacional(celulaRacional(prop, tabP, dChave, H), celulaRacional(atual, tabA, bA, H));
          novo = absorverU(vpt, uid, prop.vp.a, dn, dd);
        }
      }
      dChave += prop.B * novo;
    }
    somar(nova, dChave, w);
    if (rastro) rastro.pares.push([s, d, w]);
  }
  if (rastro) {
    rastro.t = t;
    rastro.tipo = prop.enq.tipo;
    rastro.D = st.D;
  }
  if (semDestino) avisos.push({ codigo: "ENQUADRAMENTO_SEM_DESTINO", cen: prop, t });
  if (reduz) avisos.push({ codigo: "ENQUADRAMENTO_REDUZ_VALOR", cen: prop, t });
  if (perdeuGanho) avisos.push({ codigo: "GANHO_TOPO_PERDIDO_NO_ENQUADRAMENTO", cen: prop, t });
  if (vpniEncerrada) avisos.push({ codigo: "VPNI_ENCERRADA_NO_ENQUADRAMENTO", cen: prop, t });
  if (descartaCand) avisos.push({ codigo: "CANDIDATOS_DESCARTADOS_NA_VIGENCIA", cen: prop, t });
  st.massa = nova;
  st.ver++;
  st.gp = gAcc;
  if (pT !== null) {
    st.prox = proximoGanho(pT, nova);
    conferirEstados(st, prop);
  } else st.prox = Infinity;
  // contadores: cada trilha da proposta herda o da trilha de mesmo id do cenário atual (regras v2, seção 8.2); trilha nova começa em 0
  const c = prop.herda.map((i) => (i < 0 ? 0 : st.c[i]));
  const pc = prop.trilhas.map((tr, k) => (tr.cicloPrim !== null ? (prop.herda[k] >= 0 && st.pc[prop.herda[k]] === true) : null));
  st.c = c;
  st.pc = pc;
  // estágio: sem estágio na proposta ele termina aqui, sem efeito; as linhas já concluídas seguem concluídas
  if (prop.estagio === null) {
    if (st.ce !== null && !st.concl) avisos.push({ codigo: "ESTAGIO_ENCERRADO_NO_ENQUADRAMENTO", cen: prop, t });
    st.ce = null;
    st.concl = true;
  }
}

/** Denominadores de um trecho. Poucos valores de `D` se repetem em milhares de percursos: o objeto é um por valor (memória, #496). */
function criarDD(ctx, D) {
  let dd = ctx.ddCache.get(D);
  if (dd === undefined) {
    const SD = ctx.escala * D;
    const SD8 = SD * E8;
    dd = { D, SD, SD2: SD << 1n, SD8, SD82: SD8 << 1n };
    ctx.ddCache.set(D, dd);
  }
  return dd;
}

/** Fração (em 10^8) do ganho do enquadramento que ainda não foi paga no mês `t` do cenário (0 sem parcelamento ou depois do último item). */
function pendente(cen, t) {
  const parc = cen.enq === null ? null : cen.enq.parc;
  if (parc === null) return 0n;
  const k = t - cen.vigT;
  let f = 0n;
  for (const x of parc) if (x.k <= k) f = x.f;
  return E8 - f;
}

/**
 * Guarda o numerador do vencimento esperado quando a massa ou a tabela mudou desde o último trecho. Com hora-aula (#27) a
 * tabela está em R$/hora-aula: o numerador é multiplicado pelas horas-aula do mês (em centésimos) e o denominador por 100,
 * então `E = N / (D × 100)` já é o valor mensal esperado e nenhuma conta do mês muda (sem arredondar a hora-aula × horas).
 */
function registrar(ctx, run, t, st, tabela, cen, vpt = null) {
  const pen = st.gp === 0n ? 0n : pendente(cen, t); // fração do ganho do enquadramento ainda não paga (#28), em 10^8
  if (st.ver === run.ultVer && tabela === run.ultTab && pen === run.ultPen) return;
  run.ultPen = pen;
  let N = 0n;
  if (cen.topo === null) {
    if (cen.B === 0) for (const [s, w] of st.massa) N += w * tabela[s];
    else for (const [chave, w] of st.massa) N += w * tabela[chave % cen.B];
  } else for (const [chave, w] of st.massa) N += w * valorDaChave(cen.topo, tabela, chave);
  let D = st.D;
  if (run.H !== null) {
    N *= run.H;
    D *= 100n;
  }
  if (pen !== 0n) {
    // vencimento pago = valor da célula − parte pendente do ganho (não corrigida pela revisão geral)
    N = N * E8 - pen * st.gp * (run.H ?? 1n);
    D *= E8;
  }
  if (D !== run.ultD) {
    run.ultD = D;
    run.ultDD = criarDD(ctx, D);
  }
  if (vpt !== null) {
    // VPNI com estado (#23): numerador e denominador do valor esperado de `u`, sem as horas-aula (a VPNI é mensal)
    const [NV, DV] = uEsperado(st, cen, vpt);
    (run.NV ??= []).push(NV);
    (run.ddv ??= []).push(criarDD(ctx, DV));
  }
  run.ini.push(t);
  run.N.push(N);
  run.dd.push(run.ultDD);
  run.ultVer = st.ver;
  run.ultTab = tabela;
  if (run.trechos) run.trechos.push(descreverTrecho(ctx, cen, run, t, st, tabela, N, D));
}

/**
 * Com `rastro`, o percurso também guarda, por trecho, a distribuição de posições e a cadeia de valores de cada célula e,
 * por mês, os registros dos mecanismos da v2 (`extras`). `H`: horas-aula por mês em centésimos (BigInt) ou null.
 */
function novoRun(rastro, vista, H, tc) {
  const run = { ini: [], N: [], dd: [], ultVer: -1, ultPen: 0n, ultTab: null, ultD: null, ultDD: null, vista, H, tc };
  if (rastro) {
    run.trechos = [];
    run.eventos = [];
    run.extras = [];
    run.enquadramento = null;
  }
  return run;
}

/**
 * Trecho para a memória: distribuição (posição, peso) e, para cada posição, o valor da versão e depois de cada revisão geral.
 * Com ganho depois do topo cada estado `(posição, k)` é uma linha do trecho, com o ganho como último elo da cadeia; com
 * hora-aula o elo final é o valor mensal (hora-aula × horas-aula do mês).
 */
function descreverTrecho(ctx, cen, run, t, st, tabela, N, Dn) {
  const posicoes = [];
  const vista = run.vista;
  const v = vista.tabV[t];
  const e = vista.tabE[t];
  const ver = cen.versoes[v];
  const topo = cen.topo;
  // Com ganho depois do topo, cada estado `(posição, k)` é uma linha do trecho (estados com o mesmo k e meses diferentes juntam-se)
  let itens;
  if (topo === null) {
    const agrupado = new Map();
    for (const [chave, w] of st.massa) {
      const s = cen.B === 0 ? chave : chave % cen.B; // estados da VPNI (#23) com a mesma posição formam uma linha só
      agrupado.set(s, (agrupado.get(s) ?? 0n) + w);
    }
    itens = [...agrupado].sort((a, b) => a[0] - b[0]).map(([s, w]) => ({ s, k: -1, w }));
  } else {
    const agrupado = new Map();
    for (const [chave, w] of st.massa) {
      const x = decodificar(topo, chave);
      const id = x.k < 0 ? x.s : x.s + topo.S * (1 + x.k);
      const g = agrupado.get(id);
      if (g) g.w += w;
      else agrupado.set(id, { s: x.s, k: x.k, w });
    }
    itens = [...agrupado.values()].sort((a, b) => a.s - b.s || a.k - b.k);
  }
  for (const { s, k, w } of itens) {
    const cadeia = [{ valor: tabelaDaVersao(ctx, cen, vista, v, ver.s)[s], revisao: null }];
    for (let x = ver.s + 1; x <= e; x++) cadeia.push({ valor: tabelaDaVersao(ctx, cen, vista, v, x)[s], revisao: { mes: ctx.rev[x - 1].idx, micro: ctx.rev[x - 1].micro } });
    const p = { s, w, k, rotulos: rotulosDe(cen, s), cadeia };
    if (k >= 0) p.ganho = { k, valor: valorEfetivo(topo, tabela, s, k), forma: topo.forma, pct: topo.pct };
    posicoes.push(p);
  }
  const pen = st.gp === 0n ? 0n : pendente(cen, t);
  const desconto = pen === 0n ? null : { num: pen * st.gp * (run.H ?? 1n), den: E8 * st.D * (run.H === null ? 1n : 100n) * 100n };
  return { t, D: st.D, Dn, N, desconto, posicoes, H: run.H, carga: run.vista.carga, versao: { inicio: ver.json.inicio_vigencia, referencia: ver.json.referencia_valores } };
}

/** Descreve um evento de trilha (mesma leitura da evolução individual): posição mais provável antes e depois. */
function descreverEvento(estado, tr, efeito, c, tabela) {
  const modal = posicaoModal(estado, c);
  const de = rotulosDe(c, modal);
  let para = de;
  let ef = efeito;
  if (ef === null) {
    if (tr.pn === 0n) ef = "descartada";
    else {
      const d = destino(c, tabela, modal, tr);
      if (d === -1) ef = "topo";
      else {
        ef = "aplicada";
        para = rotulosDe(c, d <= -2 ? -2 - d : d);
      }
    }
  }
  return { de, para, efeito: ef };
}

function observadorDeRastro(run) {
  return {
    aoEvento(estado, tr, efeito, c, tabela, t) {
      const consumiuPrimeiro = estado.pc[tr.idx] === true;
      const ciclo = consumiuPrimeiro ? tr.cicloPrim : tr.ciclo;
      run.eventos.push({ t, trilha: tr.id, eixo: tr.eixo, contador: estado.c[tr.idx], ciclo, pn: tr.pn, pd: tr.pd, ...descreverEvento(estado, tr, efeito, c, tabela) });
      if (consumiuPrimeiro) {
        run.extras.push({ t, passo: "primeiro_intersticio.ciclo", resumo: efeito ?? "aplicada", termos: [
          ["trilha", { u: "texto", v: tr.id }], ["primeiro_ciclo", { u: "texto", v: "sim" }], ["contador", { u: "quantidade", v: String(estado.c[tr.idx]) }],
          ["ciclo_primeiro", { u: "quantidade", v: String(tr.cicloPrim) }], ["ciclo_normal", { u: "quantidade", v: String(tr.ciclo) }],
        ] });
      }
    },
    /** Estágio probatório (#11): `fase` = "andamento" (ainda em estágio) ou "conclui" (conclui neste mês; o efeito vem a seguir). */
    aoEstagio(estado, cen, t, fase, tabela) {
      const e = cen.estagio;
      const bloqueadas = cen.trilhas.filter((tr) => tr.modo !== 0);
      const termos = [
        ["ce", { u: "quantidade", v: String(estado.ce) }], ["duracao_mais_atraso", { u: "quantidade", v: String(e.total) }],
        ["concluido", { u: "texto", v: fase === "conclui" ? "sim" : "não" }],
      ];
      for (const tr of bloqueadas) {
        termos.push([`trilha ${tr.id}`, { u: "texto", v: tr.modo === 1 ? (fase === "conclui" ? "adia: pode vencer neste mês" : "adia: vencimento adiado") : (fase === "conclui" ? "inicia_apos: começa a contar neste mês" : "inicia_apos: contador parado") }]);
      }
      for (const p of cen.parcelas) if (p.soApos) termos.push(["parcela só após o estágio", { u: "texto", v: fase === "conclui" ? "paga a partir deste mês" : "não paga" }]);
      run.extras.push({ t, passo: "estagio.estado", resumo: fase, termos });
      if (fase === "conclui" && e.efeito !== null) {
        const { de, para, efeito } = descreverEvento(estado, e.efeito, null, cen, tabela);
        run.extras.push({ t, passo: "estagio.efeito", resumo: efeito, termos: [
          ["eixo", { u: "quantidade", v: String(e.efeito.eixo + 1) }], ["passos", { u: "quantidade", v: String(e.efeito.passos) }],
          ["p", { u: "fracao", num: e.efeito.pn.toString(), den: e.efeito.pd.toString() }],
          ["de", { u: "posicao", eixo1: de.eixo1, eixo2: de.eixo2 }], ["para", { u: "posicao", eixo1: para.eixo1, eixo2: para.eixo2 }],
        ] });
      }
    },
    /** Trilhas do mesmo eixo que vencem no mesmo mês (#19). */
    aoSoma(eixo, aplicadas, descartadas, t) {
      run.extras.push({ t, passo: "trilhas.mesmo_eixo", resumo: descartadas.length ? "com não acumulação" : "somam", termos: [
        ["eixo", { u: "quantidade", v: String(eixo + 1) }], ["aplicadas", { u: "texto", v: aplicadas.map((x) => x.id).join(", ") }],
        ["descartadas", { u: "texto", v: descartadas.length ? descartadas.map((x) => x.id).join(", ") : "nenhuma" }],
      ] });
    },
    /** Ganho depois do topo (#12): `ganhos` = [{ s, k, w }] com `k` já depois do ganho. */
    aoGanho(estado, cen, t, ganhos) {
      const topo = cen.topo;
      const termos = [["forma", { u: "texto", v: topo.forma }], ["pct", { u: "percentual", v: topo.pct }], ["cada_meses", { u: "quantidade", v: String(topo.cada) }], ["max_vezes", { u: "quantidade", v: String(topo.max) }]];
      const somaPorChave = new Map();
      for (const g of ganhos) {
        const id = `${rotulosDe(cen, g.s).eixo1}-${rotulosDe(cen, g.s).eixo2} · ganho ${g.k}`;
        somaPorChave.set(id, (somaPorChave.get(id) ?? 0n) + g.w);
      }
      for (const [id, w] of somaPorChave) termos.push([`w(${id})`, { u: "fracao", num: w.toString(), den: estado.D.toString() }]);
      run.extras.push({ t, passo: "apos_topo.ganho", resumo: `${ganhos.length}`, termos });
    },
  };
}

function estadoInicial(cen, ini, vpt = null) {
  const c = ini.c.slice();
  const s = ini.i0 * cen.n2 + ini.j0;
  // linha da base já no topo: ganhos recebidos e meses desde o último (a contagem parte de `u = 1 − g`); VPNI da base no `uid` da chave (#23)
  const chave = (cen.topo !== null && noTopo(cen.topo, s) ? chaveTopo(cen.topo, s, ini.k0, 1 - ini.g0) : s)
    + (vpt !== null ? cen.B * internarU(vpt, BigInt(ini.vpniC), 1n) : 0);
  const st = new Estado(new Map([[chave, 1n]]), 1n, c, 0);
  for (const tr of cen.trilhas) if (tr.cicloPrim !== null) st.pc[tr.idx] = ini.pc[tr.idx] === true;
  if (cen.estagio !== null && ini.ce !== null) {
    st.ce = ini.ce;
    st.concl = false;
  }
  if (cen.topo !== null) st.prox = proximoGanho(cen.topo, st.massa);
  return st;
}

/**
 * Fim do mês `t` (passo 11 da ordem, regras v2, seção 18): os contadores das trilhas aumentam 1, exceto os das trilhas
 * `inicia_apos` com o estágio em andamento (#11) e os das trilhas fora da janela (#25); `ce` aumenta enquanto o estágio não conclui.
 */
function avancarContadores(st, cen, t) {
  const c = st.c;
  const susp = st.susp.length === 0 ? null : st.susp.filter((s) => t >= s.inicioT && t <= s.fimT);
  for (const tr of cen.trilhas) {
    if (tr.modo === 2 && !st.concl) continue;
    if (tr.janela && !ativoEm(tr, t)) continue;
    if (susp !== null && susp.length) {
      // suspensão da contagem (#24): o contador não aumenta; com `zera` ele vale 0 no início do mês seguinte ao último mês
      const dela = susp.filter((s) => s.trilhas === null || s.trilhas.has(tr.id));
      if (dela.length) {
        if (dela.some((s) => s.zera && t === s.fimT)) c[tr.idx] = 0;
        continue;
      }
    }
    c[tr.idx]++;
  }
  if (st.ce !== null && !st.concl && !(susp !== null && susp.some((s) => s.inclEst))) st.ce++;
}

/**
 * Percorre os meses de uma chave (posição inicial + meses cumpridos + colunas da v2) uma só vez: o atual inteiro e cada
 * proposta a partir do seu enquadramento. `ini` = { i0, j0, c0, c1, carga, ce, pc: [bool, bool], k0, g0 }.
 * Retorna { atual: Run, props: Run[], avisos }.
 */
function percorrer(ctx, carr, ini, rastro = null) {
  if (carr.subs === null || !ini.mascara) return percorrerBase(ctx, carr, ini, rastro);
  return comAtrasoDaMascara(carr, ini.mascara, () => percorrerBase(ctx, carr, ini, rastro));
}

/**
 * Sub-linha com grupo de atraso `a + 1` em alguma moeda (#18): o ciclo das trilhas dessa moeda sobe 1 durante `fn` (percurso ou evolução
 * individual). `mascara`: bit `b` ligado = grupo `a + 1` da moeda `b` de `carr.moedas`.
 */
function comAtrasoDaMascara(carr, mascara, fn) {
  const mudadas = [];
  for (const cen of carr.cenarios) {
    for (const tr of cen.trilhas) {
      if (tr.moedaIdx < 0 || ((mascara >> tr.moedaIdx) & 1) === 0) continue;
      mudadas.push([tr, tr.ciclo, tr.cicloPrim]);
      tr.ciclo += 1;
      if (tr.cicloPrim !== null) tr.cicloPrim += 1;
    }
  }
  try {
    return fn();
  } finally {
    for (const [tr, c, cp] of mudadas) {
      tr.ciclo = c;
      tr.cicloPrim = cp;
    }
  }
}

function percorrerBase(ctx, carr, ini, rastro = null) {
  const avisos = [];
  const atual = carr.atual;
  const vA = atual.vistas.get(ini.carga);
  const H = carr.horas === null ? null : carr.horas.get(ini.carga);
  // VPNI com estado (#23): a linha só carrega `u` na chave da massa se tem VPNI na base e algum cenário a absorve
  const vpt = carr.vpEstado && ini.vpniC > 0 ? criarTabelaU() : null;
  // coortes (#24): um estado por coorte, em passo único; sem suspensões há uma coorte só e nada muda
  const sts = carr.coortes.map((co) => {
    const x = estadoInicial(atual, ini, vpt);
    x.susp = co.susp;
    return x;
  });
  const st = sts[0];
  const runA = novoRun(rastro, vA, H, st.concl ? 1 : ctx.n + 1);
  const obsA = rastro ? observadorDeRastro(runA) : null;
  if (obsA && atual.topo !== null && noTopo(atual.topo, ini.i0 * atual.n2 + ini.j0)) {
    runA.extras.push({ t: 1, passo: "apos_topo.inicial", resumo: ini.origem[0] === "coluna da base" || ini.origem[1] === "coluna da base" ? "base" : "padrão", termos: [
      ["ganhos_recebidos", { u: "quantidade", v: String(ini.k0) }], ["origem_ganhos", { u: "texto", v: ini.origem[0] }],
      ["meses_desde_ultimo", { u: "quantidade", v: String(ini.g0) }], ["origem_meses", { u: "texto", v: ini.origem[1] }],
    ] });
  }
  if (obsA && ini.ingressante) {
    runA.extras.push({ t: 1, passo: "cargos.posicao", resumo: ini.cargo, termos: [
      ["cargo", { u: "texto", v: ini.cargo }], ["posicao", { u: "posicao", eixo1: atual.rot1[ini.i0], eixo2: atual.rot2[ini.j0] }],
      ["estado", { u: "texto", v: "ingressante: contadores em 0" }],
    ] });
  }
  const snaps = new Map();
  const vigs = new Map();
  const t0 = ini.nasc ? ini.t0 : 1; // mês de ingresso da linha nascida (etapa 6); 1 para a linha da base
  for (const p of carr.propostas) {
    if (ini.nasc && t0 >= p.vigT) continue; // ingressante depois da vigência: nasce na posição da proposta, sem enquadramento
    const lista = vigs.get(p.vigT);
    if (lista) lista.push(p);
    else vigs.set(p.vigT, [p]);
  }
  const cacheA = { ver: -1, est: null };
  const retSet = ini.retMeses ? new Set(ini.retMeses) : null; // meses com aposentados gerados: guarda a distribuição de posições (etapa 6)
  if (retSet) runA.ret = new Map();
  for (let t = t0; t <= ctx.n; t++) {
    const doMes = vigs.get(t);
    if (doMes) for (const p of doMes) snaps.set(p, sts.map((x) => x.clonar()));
    const tab = vA.tabs[t];
    sts.forEach((x, c) => {
      if (vpt !== null) vpniInicioMes(ctx, x, atual, vA, t, 1, vpt, H, false, c === 0 ? runA : null);
      movimentoDoMes(x, atual, tab, t, avisos, c === 0 ? obsA : null, runA, vpt, H);
    });
    const fzA = fundir(carr, sts, cacheA);
    registrar(ctx, runA, t, fzA, tab, atual, vpt);
    if (retSet !== null && retSet.has(t)) runA.ret.set(t, { massa: new Map(fzA.massa), D: fzA.D, gp: fzA.gp });
    if (rastro) {
      extrasSuspensao(runA, carr, t);
      extrasJanela(ctx, runA, atual, t, 1);
    }
    for (const x of sts) avancarContadores(x, atual, t);
  }
  const props = carr.propostas.map((p, kp) => {
    if (ini.nasc && t0 >= p.vigT) {
      // ingressante depois da vigência (regras de população, 5.2, passo 3): nasce na posição da proposta
      const xs = carr.coortes.map((co) => {
        const x = estadoInicial(p, ini.iniProp[kp]);
        x.susp = co.susp;
        return x;
      });
      const vP2 = p.vistas.get(ini.carga);
      const run2 = novoRun(rastro, vP2, H, xs[0].concl ? 1 : ctx.n + 1);
      if (retSet !== null) run2.ret = new Map();
      const cache2 = { ver: -1, est: null };
      for (let t = t0; t <= ctx.n; t++) {
        const tab = vP2.tabs[t];
        for (const x of xs) movimentoDoMes(x, p, tab, t, avisos, null, run2, null, H);
        const fz2 = fundir(carr, xs, cache2);
        registrar(ctx, run2, t, fz2, tab, p, null);
        if (retSet !== null && retSet.has(t)) run2.ret.set(t, { massa: new Map(fz2.massa), D: fz2.D });
        for (const x of xs) avancarContadores(x, p, t);
      }
      return run2;
    }
    const sps = snaps.get(p);
    const vP = p.vistas.get(ini.carga);
    const run = novoRun(rastro, vP, H, sps[0].concl ? 1 : ctx.n + 1);
    if (retSet !== null) run.ret = new Map();
    // o mês da vigência: primeiro a revisão geral do mês, com as regras do cenário atual (item 1 da seção 10.2), depois o enquadramento
    if (vpt !== null) sps.forEach((x, c) => vpniInicioMes(ctx, x, atual, vA, p.vigT, 1, vpt, H, true, c === 0 ? run : null));
    sps.forEach((x, c) => enquadrar(x, atual, p, p.vigT, avisos, vA.tabs[p.vigT], vP.tabs[p.vigT], rastro && c === 0 ? (run.enquadramento = { pares: [] }) : null, vpt, H, ini.salto ? ini.salto[kp] : 0));
    // VPNI sem estado (modelo MG: nada a absorve; é uma série como a parcela fixa): a proposta sem bloco `vpni` também a encerra, e o aviso sai igual
    if (vpt === null && atual.vpSerie && ini.vpniC > 0 && p.vp === null && (!atual.vp.janela || ativoEm(atual.vp, p.vigT))) avisos.push({ codigo: "VPNI_ENCERRADA_NO_ENQUADRAMENTO", cen: p, t: p.vigT });
    run.tc = sps[0].concl ? 1 : ctx.n + 1;
    if (retSet !== null) {
      // aposentados gerados antes da vigência com paridade: a posição de origem passa pelo enquadramento (regras de população, 6.4)
      run.retEnq = new Map();
      for (const ta of retSet) {
        const sn = runA.ret.get(ta);
        if (sn === undefined || ta >= p.vigT) continue;
        const x = new Estado(new Map(sn.massa), sn.D, atual.trilhas.map(() => 0), 0);
        x.pc = atual.trilhas.map((tr) => (tr.cicloPrim !== null ? true : null));
        enquadrar(x, atual, p, p.vigT, [], vA.tabs[p.vigT], vP.tabs[p.vigT], null, null, H, ini.salto ? ini.salto[kp] : 0);
        run.retEnq.set(ta, { massa: x.massa, D: x.D, gp: x.gp });
      }
    }
    if (rastro) extrasEnquadramento(run, atual, p, ini, kp);
    const obsP = rastro ? observadorDeRastro(run) : null;
    const cacheP = { ver: -1, est: null };
    for (let t = p.vigT; t <= ctx.n; t++) {
      const tab = vP.tabs[t];
      sps.forEach((x, c) => {
        if (vpt !== null && t > p.vigT) vpniInicioMes(ctx, x, p, vP, t, p.vigT, vpt, H, false, c === 0 ? run : null);
        movimentoDoMes(x, p, tab, t, avisos, c === 0 ? obsP : null, run, vpt, H);
      });
      const fz = fundir(carr, sps, cacheP);
      registrar(ctx, run, t, fz, tab, p, vpt);
      if (retSet !== null && retSet.has(t) && t >= p.vigT) run.ret.set(t, { massa: new Map(fz.massa), D: fz.D, gp: fz.gp });
      if (rastro) {
        if (fz.gp !== 0n) extrasPendente(run, p, fz, t);
        extrasSuspensao(run, carr, t);
        extrasJanela(ctx, run, p, t, p.vigT);
      }
      for (const x of sps) avancarContadores(x, p, t);
    }
    return run;
  });
  return { atual: runA, props, avisos };
}

/** Busca por eixo e saltos do enquadramento (#28) na memória: uma linha de evento no mês da vigência. */
function extrasEnquadramento(run, atual, prop, ini, kp) {
  const enq = prop.enq;
  const t = prop.vigT;
  if (enq.busca !== null) {
    run.extras.push({ t, passo: "enquadramento.busca", resumo: "por eixo", termos: [
      ["criterio", { u: "texto", v: "busca por eixo" }], ["eixo_prioridade", { u: "texto", v: prop.eixosNomes[enq.busca] }],
    ] });
  }
  const sj = ini.tempoSalto ? ini.tempoSalto[kp] : null;
  if (sj) {
    run.extras.push({ t, passo: "enquadramento.salto", resumo: `${sj.passos} passos`, termos: [
      ["tempo_base", { u: "quantidade", v: String(sj.tempo - (t - 1)) }], ["coluna", { u: "texto", v: sj.origem }],
      ["tempo_na_vigencia", { u: "quantidade", v: String(sj.tempo) }], ["passos", { u: "quantidade", v: String(sj.passos) }],
      ["eixo_saltos", { u: "texto", v: prop.eixosNomes[enq.saltos.eixo] }],
      ["faixas", { u: "texto", v: enq.saltos.faixas.map((f) => `${f.tempo} meses: ${f.passos}`).join("; ") }],
    ] });
  }
}

/** Parte do ganho do enquadramento ainda não paga (#28), por mês, enquanto houver. */
function extrasPendente(run, prop, st, t) {
  const pen = pendente(prop, t);
  if (pen === 0n) return;
  const H = run.H;
  const den = st.D * (H === null ? 1n : 100n) * 100n;
  run.extras.push({ t, passo: "enquadramento.parcela_pendente", resumo: "ganho parcelado", termos: [
    ["ganho", rastroFracao(st.gp * (H ?? 1n), den)], ["f", rastroPercentual(Number(E8 - pen))], ["pendente", rastroPercentual(Number(pen))],
    ["desconto", rastroFracao(pen * st.gp * (H ?? 1n), E8 * den)],
  ] });
}

/** Passos 3 a 7 e 7a do mês (regras v2, seção 18): estágio, vencimentos, ganho depois do topo e, com VPNI que o movimento absorve, a absorção. */
function movimentoDoMes(st, cen, tab, t, avisos, obs, run, vpt, H) {
  const abs = vpt !== null && cen.vp !== null && cen.vp.abs.movimento;
  if (abs) marcarMovimento(st, cen);
  eventosDoMes(st, cen, tab, t, avisos, obs, run);
  if (cen.cota !== null && cotaAtiva !== null && cotaAtiva.ctx.k[t] === cen.cota.janelaMes && t >= (cen.vigT || 1)) janelaCota(st, cen, tab, t);
  if (cen.topo !== null) ganhoDoMes(st, cen, t, obs);
  if (abs) desmarcarMovimento(st, cen, vpt, tab, H, t, obs ? run : null);
}

/** Estado do cálculo das cotas durante um cálculo (como `limiteEstados`): `ctx`, as frações já decididas e, na medição, onde o percurso para. */
// `f`: frações por cenário e mês; a chave leva o caminho da carreira, porque a ordem do cenário se repete entre carreiras.
let cotaAtiva = null;
class ParadaCota extends Error {}

/** Pool da posição `s` (escopo da cota): "" para a carreira toda, ou o rótulo de origem do eixo da trilha. */
function poolDe(cen, s) {
  if (cen.cota.escopo === "carreira") return "";
  const i = Math.floor(s / cen.n2);
  return cen.cota.tr.eixo === 0 ? cen.rot1[i] : cen.rot2[s - i * cen.n2];
}

/**
 * Janela da cota (regras de população, 7.3, passos 3 e 4): na medição registra a massa em `ag = 1` e a massa total por pool e para o
 * percurso; no cálculo move a fração `f` de cada pool para o destino da trilha. Limite conhecido: o contador da linha segue como está.
 */
function janelaCota(st, cen, tabela, t) {
  const B = cen.B;
  const med = cotaAtiva.medir;
  if (med && med.cenOrdem === cen.ordem && med.t === t) {
    const ag1 = new Map();
    const todos = new Map();
    for (const [chave, w] of st.massa) {
      const pool = poolDe(cen, chave % B);
      todos.set(pool, (todos.get(pool) ?? 0n) + w);
      if (Math.floor(chave / B) % 2 === 1) ag1.set(pool, (ag1.get(pool) ?? 0n) + w);
    }
    med.saida = { D: st.D, ag1, todos };
    throw new ParadaCota();
  }
  const fs = cotaAtiva.f.get(`${cen.caminho}|${t}`);
  if (!fs) return;
  const lcm = [...fs.values()].reduce((a, [, fd]) => (a / mdc(a, fd)) * fd, 1n);
  const nova = new Map();
  for (const [chave, w] of st.massa) {
    if (Math.floor(chave / B) % 2 === 0) {
      somar(nova, chave, w * lcm);
      continue;
    }
    const s = chave % B;
    const [fn, fd] = fs.get(poolDe(cen, s)) ?? [1n, 1n];
    const movida = w * (lcm / fd) * fn;
    const resta = w * lcm - movida;
    if (movida > 0n) {
      const d = destino(cen, tabela, s, cen.cota.tr);
      somar(nova, (d < 0 ? s : d) + 2 * B * t, movida); // quem avança recomeça o contador da trilha (fase = mês da janela)
      (st.fases ??= new Set()).add(t);
    }
    if (resta > 0n) somar(nova, chave, resta);
  }
  st.massa = nova;
  st.D *= lcm;
  st.gp *= lcm;
  st.ver++;
}

/** Mecanismos de um cenário que têm janela por data (#25), com o nome para a memória. */
function listarJanelas(cen) {
  return [
    ...cen.trilhas.map((x) => [x, `trilha ${x.id}`]), ...cen.parcelas.map((x) => [x, `parcela ${x.nome ?? x.tipo}`]),
    ...(cen.ade ? [[cen.ade, `parcela ${cen.ade.nome}`]] : []), ...(cen.topo && cen.topo.janela ? [[cen.topo, "ganho depois do topo"]] : []), ...(cen.vp ? [[cen.vp, "VPNI"]] : []),
  ].filter(([x]) => x.janela);
}

/** Nos meses em que um mecanismo liga ou desliga por data (e no primeiro mês, se começa desligado), uma linha no rastreio. */
function extrasJanela(ctx, run, cen, t, t0) {
  for (const [x, nome] of listarJanelas(cen)) {
    const ativo = ativoEm(x, t);
    if (t === t0 ? ativo : ativo === ativoEm(x, t - 1)) continue;
    run.extras.push({ t, passo: "janela.estado", resumo: ativo ? "ativo" : "inativo", termos: [
      ["mecanismo", { u: "texto", v: nome }], ["desde", { u: "texto", v: x.desdeT === null ? "sem limite" : textoMes(ctx.P + x.desdeT) }], ["ate", { u: "texto", v: x.ateT === null ? "sem limite" : textoMes(ctx.P + x.ateT) }],
    ] });
  }
}

/** Explicação das suspensões do mês no rastreio: uma linha por suspensão em curso. */
function extrasSuspensao(run, carr, t) {
  for (const s of carr.suspensoes) {
    if (t < s.inicioT || t > s.fimT) continue;
    run.extras.push({ t, passo: "suspensoes.coortes", resumo: s.nome, termos: [
      ["suspensao", { u: "texto", v: s.nome }], ["pct_servidores", { u: "percentual", v: s.pct }], ["efeito", { u: "texto", v: s.efeito }],
      ["mes_da_suspensao", { u: "quantidade", v: String(t - s.inicioT + 1) }], ["meses", { u: "quantidade", v: String(s.meses) }],
      ["trilhas", { u: "texto", v: s.trilhas === null ? "todas" : [...s.trilhas].join(", ") }],
    ] });
  }
}

/**
 * Estado único com a soma ponderada das coortes (#24): como todas usam as mesmas tabelas, o valor esperado da linha é o da massa
 * somada, e o arredondamento vem depois (seção 11.2, item 3). Com uma coorte só devolve o próprio estado.
 */
function fundir(carr, sts, cache) {
  if (sts.length === 1) return sts[0];
  let ver = 0;
  for (const x of sts) ver += x.ver;
  if (cache.ver === ver) return cache.est;
  let L = 1n;
  for (const x of sts) L = (L / mdc(L, x.D)) * x.D;
  const massa = new Map();
  let gp = 0n;
  sts.forEach((x, i) => {
    const f = carr.coortes[i].w * (L / x.D);
    for (const [k, w] of x.massa) somar(massa, k, w * f);
    gp += x.gp * f;
  });
  const est = new Estado(massa, L * carr.wDen, sts[0].c, ver);
  est.gp = gp;
  cache.ver = ver;
  cache.est = est;
  return est;
}

// ------------------------------------------------------------------------------------------- VPNI (estado por massa)

/** Valor mensal da célula do estado `base` (posição e ganho depois do topo) como fração `[num, den]` em centavos (com horas-aula, se houver). */
function celulaRacional(cen, tabela, base, H) {
  const v = cen.topo === null ? tabela[base] : valorDaChave(cen.topo, tabela, base);
  return H === null ? [v, 1n] : [v * H, 100n];
}
const difRacional = (a, b) => [a[0] * b[1] - b[0] * a[1], a[1] * b[1]];

/** Troca o `uid` de cada estado por `fn(base, uid)` (só dos estados com VPNI); `st.ver` muda só se algum valor mudou. */
function mapearU(st, cen, fn) {
  const B = cen.B;
  const nova = new Map();
  let mudou = false;
  for (const [chave, w] of st.massa) {
    const base = chave % B;
    const uid = (chave - base) / B;
    let k = chave;
    if (uid !== 0) {
      const novo = fn(base, uid);
      if (novo !== uid) {
        k = base + B * novo;
        mudou = true;
      }
    }
    somar(nova, k, w);
  }
  if (mudou) {
    st.massa = nova;
    st.ver++;
    conferirEstados(st, cen);
  }
}

/** Valor esperado de `u` (centavos) da massa como fração `[num, den]`; `den` já inclui o denominador da massa. */
function uEsperado(st, cen, vpt) {
  const B = cen.B;
  let L = 1n;
  for (const chave of st.massa.keys()) {
    const uid = (chave - (chave % B)) / B;
    if (uid !== 0) L = (L / mdc(L, vpt.den[uid])) * vpt.den[uid];
  }
  let N = 0n;
  for (const [chave, w] of st.massa) {
    const uid = (chave - (chave % B)) / B;
    if (uid !== 0) N += w * vpt.num[uid] * (L / vpt.den[uid]);
  }
  return [N, st.D * L];
}

function registrarVpni(run, t, tipo, cen, st, vpt, antes) {
  if (!run || !run.extras) return;
  const [n, d] = uEsperado(st, cen, vpt);
  run.extras.push({ t, passo: "vpni.absorcao", resumo: tipo, termos: [
    ["tipo", { u: "texto", v: tipo }], ["absorcao_pct", { u: "percentual", v: formatarFracao(cen.vp.a, E6, 6) }],
    ["u_antes", { u: "fracao", num: antes[0].toString(), den: (antes[1] * 100n).toString() }], ["u_depois", { u: "fracao", num: n.toString(), den: (d * 100n).toString() }],
  ] });
}

/**
 * Passo 1a do mês (regras v2, seção 10.2, itens 1 e 2): a revisão geral do mês corrige a VPNI (`arred(u × (1 + r))`) ou, com
 * `revisao_geral` na lista, a absorve; a versão nova de tabela que começa no mês a absorve se `tabela_nova` está na lista.
 * `tIni`: primeiro mês do cenário (1 no atual; a vigência na proposta). `soRevisao`: só o item 1 (mês da vigência da proposta).
 */
function vpniInicioMes(ctx, st, cen, vista, t, tIni, vpt, H, soRevisao, run) {
  const vp = cen.vp;
  if (vp === null) return;
  const revMes = ctx.rev.find((r) => r.idx === ctx.P + t);
  const ver1 = vista.tabV[t];
  const mudaVersao = t > tIni && vista.tabV[t - 1] !== ver1;
  if (!revMes && !(mudaVersao && !soRevisao && vp.abs.tabela_nova)) return;
  const v0 = t > tIni ? vista.tabV[t - 1] : ver1;
  const e0 = t > tIni ? vista.tabE[t - 1] : Math.max(ctx.eP, cen.versoes[v0].s);
  const antes = tabelaDaVersao(ctx, cen, vista, v0, e0);
  const rev = tabelaDaVersao(ctx, cen, vista, v0, Math.max(ctx.eRev[t], cen.versoes[v0].s));
  const nova = vista.tabs[t];
  if (revMes) {
    const u0 = run ? uEsperado(st, cen, vpt) : null;
    if (vp.tipos.has("revisao_geral")) {
      mapearU(st, cen, (base, uid) => {
        const [dn, dd] = difRacional(celulaRacional(cen, rev, base, H), celulaRacional(cen, antes, base, H));
        return absorverU(vpt, uid, vp.a, dn, dd);
      });
    } else mapearU(st, cen, (base, uid) => corrigirU(vpt, uid, revMes.micro));
    if (run) registrarVpni(run, t, vp.tipos.has("revisao_geral") ? "revisão geral (absorve)" : "revisão geral (corrige)", cen, st, vpt, u0);
  }
  if (!soRevisao && mudaVersao && vp.abs.tabela_nova) {
    const u0 = run ? uEsperado(st, cen, vpt) : null;
    mapearU(st, cen, (base, uid) => {
      const [dn, dd] = difRacional(celulaRacional(cen, nova, base, H), celulaRacional(cen, rev, base, H));
      return absorverU(vpt, uid, vp.a, dn, dd);
    });
    if (run) registrarVpni(run, t, "tabela nova", cen, st, vpt, u0);
  }
}

/** Antes do movimento do mês: cada estado com VPNI guarda a sua origem (posição e ganho) no lugar do `uid`; `desmarcarMovimento` desfaz. */
function marcarMovimento(st, cen) {
  const B = cen.B;
  const tags = new Map();
  const info = [null];
  const nova = new Map();
  for (const [chave, w] of st.massa) {
    const base = chave % B;
    const uid = (chave - base) / B;
    let k = chave;
    if (uid !== 0) {
      const id = `${uid}|${base}`;
      let tg = tags.get(id);
      if (tg === undefined) {
        tg = info.length;
        info.push([uid, base]);
        tags.set(id, tg);
      }
      k = base + B * tg;
    }
    somar(nova, k, w);
  }
  st.massa = nova;
  st.tags = info;
}

/** Item 4 da seção 10.2: `Δ` líquido do mês = valor da célula depois dos movimentos − valor da célula do início do mês (depois dos itens 1 a 3). */
function desmarcarMovimento(st, cen, vpt, tabela, H, t, run) {
  const info = st.tags;
  st.tags = null;
  const B = cen.B;
  const u0 = run && run.extras ? uEsperadoTags(st, cen, vpt, info) : null;
  const nova = new Map();
  let mudou = false;
  for (const [chave, w] of st.massa) {
    const base = chave % B;
    const tg = (chave - base) / B;
    let k = chave;
    if (tg !== 0) {
      const [uid, ini] = info[tg];
      const [dn, dd] = difRacional(celulaRacional(cen, tabela, base, H), celulaRacional(cen, tabela, ini, H));
      const novo = absorverU(vpt, uid, cen.vp.a, dn, dd);
      if (novo !== uid) mudou = true;
      k = base + B * novo;
    }
    somar(nova, k, w);
  }
  st.massa = nova;
  conferirEstados(st, cen);
  if (mudou) {
    st.ver++;
    if (u0 !== null) registrarVpni(run, t, "movimento", cen, st, vpt, u0);
  }
}

function uEsperadoTags(st, cen, vpt, info) {
  const B = cen.B;
  let L = 1n;
  for (const chave of st.massa.keys()) {
    const tg = (chave - (chave % B)) / B;
    if (tg !== 0) L = (L / mdc(L, vpt.den[info[tg][0]])) * vpt.den[info[tg][0]];
  }
  let N = 0n;
  for (const [chave, w] of st.massa) {
    const tg = (chave - (chave % B)) / B;
    if (tg !== 0) N += w * vpt.num[info[tg][0]] * (L / vpt.den[info[tg][0]]);
  }
  return [N, st.D * L];
}

// ------------------------------------------------------------------------------------------- linhas

/** Percentuais de parcelas (micro-percentuais) por mês para uma titulação e um tempo de serviço: { PC, PCi }. */
function pctsLinha(ctx, cen, titulacao, tempo, tc, aval = null, coorte = null) {
  const chave = `${cen.temCoortes ? `${coorte}\u0001` : ""}${titulacao ?? ""}\u0001${tempo}${cen.temSoApos ? `\u0001${tc}` : ""}${cen.ade !== null ? `\u0001${aval}` : ""}`;
  let r = cen.pctCache.get(chave);
  if (r) return r;
  const n = ctx.n;
  const PC = new Array(n + 1).fill(0);
  const PCi = new Array(n + 1).fill(0);
  for (const p of cen.parcelas) {
    if (p.coortes !== null && !p.coortes.has(coorte ?? COORTE_UNICA)) continue; // parcela só de algumas coortes (#22)
    const t0 = p.soApos ? tc : 1; // parcela só paga depois do estágio (#11): começa no mês em que ele conclui
    const tFim = p.incT === null ? n : Math.min(n, p.incT - 1); // parcela incorporada (#29): deixa de pagar percentual a partir do mês do evento
    if (p.tipo === "titulacao") {
      const x = titulacao === null ? 0 : (p.cod.get(titulacao) ?? 0);
      if (x === 0) continue;
      for (let t = t0; t <= tFim; t++) {
        if (p.janela && !ativoEm(p, t)) continue; // parcela fora da janela (#25): percentual 0, também na base do 13º e do 1/3
        PC[t] += x;
        if (p.integra) PCi[t] += x;
      }
    } else {
      for (let t = t0; t <= tFim; t++) {
        if (p.janela && !ativoEm(p, t)) continue; // o tempo de serviço segue o calendário: reativada, a parcela volta com o que acumulou
        const x = p.pct * Math.min(Math.floor((tempo + t - 1) / p.bloco), p.max);
        PC[t] += x;
        if (p.integra) PCi[t] += x;
      }
    }
  }
  r = { PC, PCi, rat: cen.ade !== null && aval !== null ? percentuaisAde(ctx, cen, PC, PCi, tempo, tc, aval) : null };
  cen.pctCache.set(chave, r);
  return r;
}

/** Percentual de uma parcela por tempo no mês `t` (micro-percentual), com `so_apos_estagio` e janela (mesma regra de `pctsLinha`). */
const pctTempoEm = (p, tempo, t, tc) => ((p.soApos && t < tc) || (p.janela && !ativoEm(p, t)) || (p.incT !== null && t >= p.incT) ? 0 : p.pct * Math.min(Math.floor((tempo + t - 1) / p.bloco), p.max));

/** Percentual esperado do ADE no mês `t` (fração `[num, den]` do valor de 0 a 1) para a linha com `aval` avaliações acumuladas. */
function adeEm(ctx, ade, tempo, tc, aval, t, y) {
  if ((ade.soApos && t < tc) || (ade.janela && !ativoEm(ade, t))) return [0n, 1n];
  let cap = null;
  if (ade.teto !== null) {
    let soma = 0;
    for (const p of ade.teto.parcelas) soma += pctTempoEm(p, tempo, t, tc);
    cap = Math.max(0, ade.teto.pctMax - soma);
  }
  return percentualAde(ade, aval, y[t], cap);
}

/**
 * Percentual total por mês quando há ADE (seção 9.2): o das parcelas por titulação e tempo (micro-percentual, denominador E8) mais o
 * esperado do ADE, como frações exatas `pn[t] / pd[t]` (e `pin`/`pid` para a parte que integra a remuneração).
 */
function percentuaisAde(ctx, cen, PC, PCi, tempo, tc, aval) {
  const ade = cen.ade;
  const y = resultadosEmVigor(ctx, ade.mes);
  const n = ctx.n;
  const r = { pn: new Array(n + 1).fill(0n), pd: new Array(n + 1).fill(1n), pin: new Array(n + 1).fill(0n), pid: new Array(n + 1).fill(1n), ade: new Array(n + 1).fill(null) };
  for (let t = 1; t <= n; t++) {
    const [an, ad] = adeEm(ctx, ade, tempo, tc, aval, t, y);
    r.ade[t] = [an, ad];
    r.pn[t] = BigInt(PC[t]) * ad + an * E8;
    r.pd[t] = E8 * ad;
    r.pin[t] = BigInt(PCi[t]) * ad + (ade.integra ? an * E8 : 0n);
    r.pid[t] = r.pd[t];
  }
  return r;
}

/** Parcela fixa por mês (centavos BigInt) com as revisões gerais posteriores ao mês da posição; null se for zero. */
function fixaSerie(ctx, centavos) {
  if (centavos === 0) return null;
  let s = ctx.fixaCache.get(centavos);
  if (s) return s;
  s = new Array(ctx.n + 1).fill(0n);
  let x = BigInt(centavos);
  let usadas = 0;
  const aplicaveis = ctx.rev.filter((r) => r.idx > ctx.P);
  for (let t = 1; t <= ctx.n; t++) {
    while (usadas < aplicaveis.length && aplicaveis[usadas].idx <= ctx.P + t) {
      x = rdiv(x * (E8 + BigInt(aplicaveis[usadas].micro)), E8);
      usadas++;
    }
    s[t] = x;
  }
  ctx.fixaCache.set(centavos, s);
  return s;
}

/** Percentual (micro-percentual) de uma parcela por titulação ou tempo no mês `t`, sem olhar a incorporação (base do valor incorporado, #29). */
function pctBrutoEm(p, linha, t, tc) {
  if (p.coortes !== null && !p.coortes.has(linha.coorte ?? COORTE_UNICA)) return 0;
  if ((p.soApos && t < tc) || (p.janela && !ativoEm(p, t))) return 0;
  if (p.tipo === "titulacao") return linha.titulacao === null ? 0 : (p.cod.get(linha.titulacao) ?? 0);
  return p.pct * Math.min(Math.floor((linha.tempo + t - 1) / p.bloco), p.max);
}

/** Produto das revisões gerais com `mes < d <= m` (numerador e denominador), para cada mês `m` a partir de `mes` (valor incorporado, #29). Com cache. */
function fatoresRevisao(ctx, tEv) {
  let r = ctx.incCache.get(tEv);
  if (r) return r;
  r = { num: new Array(ctx.n + 1).fill(1n), den: new Array(ctx.n + 1).fill(1n) };
  let num = 1n;
  let den = 1n;
  for (let t = tEv + 1; t <= ctx.n; t++) {
    for (const rv of ctx.rev) {
      if (rv.idx === ctx.P + t) {
        num *= E8 + BigInt(rv.micro);
        den *= E8;
      }
    }
    r.num[t] = num;
    r.den[t] = den;
  }
  ctx.incCache.set(tEv, r);
  return r;
}

/** `comDelta`: guarda também o δ do mês por componente (unidades de `delta.js`), nos campos `dv`, `dp`, `dd`, `df` e `de`. */
function novosBuffers(n, comDelta = false) {
  const b = {
    venc: new Float64Array(n + 1), parc: new Float64Array(n + 1), d13: new Float64Array(n + 1),
    fer: new Float64Array(n + 1), enc: new Float64Array(n + 1), rb: new Float64Array(n + 1), total: new Float64Array(n + 1),
  };
  if (comDelta) for (const c of CAMPOS_DELTA) b[c] = new Float64Array(n + 1);
  return b;
}
const CAMPOS_DELTA = ["dv", "dp", "dd", "df", "de"];

/**
 * Componentes de uma linha num cenário, de tIni a n, em centavos (regras-calculo, seções 8, 8A e 10).
 * Para a proposta, os meses anteriores a tIni já vêm copiados do cenário atual nos buffers `b`.
 * `rastro` (opcional): rastreador da memória de cálculo (ADR 0003, seção 6). Cada ponto de registro fica atrás de
 * `if (rastro)`: ele só copia variáveis já calculadas e nunca muda um número (teste T6).
 */
function linhaCenario(ctx, cen, linha, run, tIni, b, rastro = null, herdadas = null) {
  const { n, R: Rctx, cfg, escala } = ctx;
  const R = linha.Rl ?? Rctx; // fator de permanência da linha: com aposentadoria ou ingresso (etapa 6) inclui g_t e a quantidade nascida
  const rmT = linha.rm ?? null; // ρ_t da linha (aposentadoria): parte que sai no fim do mês, para o 13º proporcional
  const popInfo = linha.popInfo ?? null;
  const t0L = linha.t0 ?? 1; // mês de ingresso da linha nascida (1 = linha da base)
  const Qb = BigInt(linha.q);
  const { PC: PCs, PCi: PCis, rat } = pctsLinha(ctx, cen, linha.titulacao, linha.tempo, run.tc, linha.aval, linha.coorte ?? null);
  const fx = fixaSerie(ctx, linha.fixaC);
  const dl = b.dv !== undefined ? { d: 0 } : null; // δ por mês: só quando os buffers têm os campos de δ
  const d13Ativo = cfg.d13.ativo;
  const comMes1 = d13Ativo && cfg.d13.mes1 !== null;
  let sp = 0;
  const GG = fatoresRevisao(ctx, 0);
  let sN = 0n;
  let sD = 1n;
  const incs = cen.eventos.filter((e) => e.tipo === "inc" && e.t <= n).map((e) => ({ ev: e, N: 0n, D: 0n, fr: fatoresRevisao(ctx, e.t), herdada: false }));
  // incorporações do cenário atual anteriores à vigência (decisão 19): mesmo valor fixo `Ī`, corrigido só pela revisão geral desde o mês do evento
  if (herdadas !== null) for (const h of herdadas) if (h.ev.t < tIni) incs.unshift({ ev: h.ev, N: h.N, D: h.D, fr: h.fr, herdada: true });
  while (sp + 1 < run.ini.length && run.ini[sp + 1] <= tIni) sp++;
  let N = run.N[sp];
  let dd = run.dd[sp];
  if (rastro) rastro.abrirCenario(cen, run);
  for (let t = tIni; t <= n; t++) {
    if (sp + 1 < run.ini.length && run.ini[sp + 1] <= t) {
      sp++;
      N = run.N[sp];
      dd = run.dd[sp];
    }
    const Rt = R[t];
    const QR = Qb * Rt;
    const num = QR * N;
    const VEN = ((num << 1n) + dd.SD) / dd.SD2;
    let PAR1 = 0n;
    let PARB1 = 0n;
    let dV = 0;
    let dP = 0;
    if (dl) dV = deltaPonto(VEN, num, dd.SD);
    const PC = PCs[t];
    // `rd` = rastreador quando o mês pede o detalhe dos passos; nos outros meses só os totais seguem (fimMes)
    const rd = rastro !== null && rastro.abrirMes(t, sp) ? rastro : null;
    let vq = null; // valores compartilhados entre os termos do mês (só no rastreio): menos objetos e menos texto guardado
    let vE = null;
    if (rd) {
      vq = rastroFracao(QR, escala);
      vE = rastroFracao(N, dd.D * 100n);
      rd.passo("nucleo.permanencia", [["Q", { u: "quantidade", v: String(linha.q) }], ["r^(t−1)", rastroFracao(Rt, escala)]], vq);
      rd.passo("nucleo.vencimento", [["q_t", vq, "q_t"], ["E", vE, "E"]], VEN, [num, dd.SD]);
    }
    if (rd) eventosPopulacao(rd, ctx, cen, linha, t, popInfo);
    if (rat !== null) {
      // com ADE o percentual do mês é uma fração exata (titulação e tempo mais o esperado do ADE; seção 9.2)
      const pn = rat.pn[t];
      const pd = rat.pd[t];
      if (pn !== 0n) {
        const den = dd.SD * pd;
        PAR1 = (((num * pn) << 1n) + den) / (den << 1n);
        if (dl) dP = deltaPonto(PAR1, num * pn, den);
        const pin = rat.pin[t];
        if (pin === pn) PARB1 = PAR1;
        else if (pin !== 0n) PARB1 = (((num * pin) << 1n) + den) / (den << 1n);
        if (rd) {
          rd.passo("nucleo.pct_parcelas", [["pct_t", rastroPercentualRat(pn, pd)], ["pct_int_t", rastroPercentualRat(pin, pd)], ...termosParcelas(cen, linha, t, run.tc, rat)], rastroPercentualRat(pn, pd));
          rd.passo("nucleo.parcelas_pct", [["q_t", vq, "q_t"], ["pct_t", rastroFracao(pn, pd), "pct_t"], ["E", vE, "E"]], PAR1, [num * pn, den]);
          if (pin !== pn && pin !== 0n) rd.passo("nucleo.parcela_base_pct", [["q_t", vq, "q_t"], ["pct_int_t", rastroFracao(pin, pd)], ["E", vE, "E"]], PARB1, [num * pin, den]);
        }
      } else if (rd) rd.passo("nucleo.parcelas_pct", [["q_t", vq, "q_t"], ["pct_t", rastroFracao(0n, E8), "pct_t"], ["E", vE, "E"]], 0n, [0n, 1n]);
      if (rd) rastroAde(rd, cen, linha, t, run.tc, rat, ctx);
    } else if (PC !== 0) {
      PAR1 = (((num * BigInt(PC)) << 1n) + dd.SD8) / dd.SD82;
      if (dl) dP = deltaPonto(PAR1, num * BigInt(PC), dd.SD8);
      const PCi = PCis[t];
      if (PCi === PC) PARB1 = PAR1;
      else if (PCi !== 0) PARB1 = (((num * BigInt(PCi)) << 1n) + dd.SD8) / dd.SD82;
      if (rd) {
        rd.passo("nucleo.pct_parcelas", [["pct_t", rastroPercentual(PC)], ["pct_int_t", rastroPercentual(PCi)], ...termosParcelas(cen, linha, t, run.tc)], rastroPercentual(PC));
        rd.passo("nucleo.parcelas_pct", [["q_t", vq, "q_t"], ["pct_t", rastroFracao(BigInt(PC), E8), "pct_t"], ["E", vE, "E"]], PAR1, [num * BigInt(PC), dd.SD8]);
        if (PCi !== PC && PCi !== 0) {
          rd.passo("nucleo.parcela_base_pct", [["q_t", vq, "q_t"], ["pct_int_t", rastroFracao(BigInt(PCi), E8)], ["E", vE, "E"]], PARB1, [num * BigInt(PCi), dd.SD8]);
        }
      }
    } else if (rd) {
      rd.passo("nucleo.parcelas_pct", [["q_t", vq, "q_t"], ["pct_t", rastroFracao(0n, E8), "pct_t"], ["E", vE, "E"]], 0n, [0n, 1n]);
    }
    // incorporação (#29): a partir do mês do evento as parcelas listadas viram um valor fixo, corrigido só pela revisão geral
    let PARI = 0n;
    let cN = 0n;
    let cD = 1n;
    for (const ic of incs) {
      if (t < ic.ev.t) continue;
      if (ic.herdada && rd) rd.evento("eventos.incorporacao_herdada", ic.ev.nomes.join(", "), [
        ["parcelas", { u: "texto", v: ic.ev.nomes.join(", ") }], ["mes_incorporacao", { u: "texto", v: ctx.meses[ic.ev.t - 1] }],
        ["valor_incorporado", rastroFracao(ic.N, ic.D * 100n)],
      ], rastroFracao(ic.N, ic.D * 100n));
      if (t === ic.ev.t) {
        let pm = 0;
        for (const p of ic.ev.parcelas) pm += pctBrutoEm(p, linha, t, run.tc);
        ic.N = BigInt(pm) * N;
        ic.D = E8 * dd.D;
        if (rd) rd.evento("eventos.incorporacao", ic.ev.nomes.join(", "), [
          ["parcelas", { u: "texto", v: ic.ev.nomes.join(", ") }], ["pct_incorporado", rastroPercentual(pm)], ["E_mes", rastroFracao(N, dd.D * 100n)],
          ["valor_incorporado", rastroFracao(ic.N, ic.D * 100n)],
        ], rastroFracao(ic.N, ic.D * 100n));
      }
      // soma exata dos valores incorporados, corrigidos só pelas revisões gerais; arredonda-se uma vez (regras v2, seção 15.2)
      // o fator das revisões gerais é comum a todas as incorporações: soma-se o valor sem ele, uma vez por incorporação
      // (custo linear), e multiplica-se pelo fator do mês depois do laço; o resultado exato é o mesmo
      if (!ic.somado) { ic.somado = true; const dI = ic.D * GG.num[ic.ev.t]; sN = sN * dI + ic.N * GG.den[ic.ev.t] * sD; sD *= dI; }
      if (ic.ev.integra) ic.integra = true;
    }
    if (sN !== 0n) { cN = sN * GG.num[t]; cD = sD * GG.den[t]; }
    let PARBI = 0n;
    if (cN !== 0n || incs.some((ic) => t >= ic.ev.t)) {
      const numI = QR * cN;
      const denI = escala * cD;
      PARI = ((numI << 1n) + denI) / (denI << 1n);
      if (incs.some((ic) => t >= ic.ev.t && ic.ev.integra)) PARBI = PARI;
      if (dl) dP += deltaPonto(PARI, numI, denI);
      if (rd) rd.passo("eventos.parcela_incorporada", [["q_t", vq, "q_t"], ["valor_incorporado_corrigido", rastroFracao(cN, cD * 100n)]], PARI, [numI, denI]);
    }
    let PAR2 = 0n;
    if (fx !== null) {
      PAR2 = rdiv(QR * fx[t], escala);
      if (dl) dP += deltaPonto(PAR2, QR * fx[t], escala);
    }
    if (rd) {
      if (fx !== null) rd.passo("nucleo.parcela_fixa", [["q_t", vq, "q_t"], ["fixa_m", { u: "centavos", v: Number(fx[t]) }]], PAR2, [QR * fx[t], escala]);
      else rd.passo("nucleo.parcela_fixa", [["q_t", vq, "q_t"], ["fixa_m", { u: "centavos", v: 0 }]], 0n, [0n, 1n]);
    }
    // VPNI (#23): mensal, não multiplica horas-aula e não é base de parcela percentual
    let PAR3 = 0n;
    const vpPaga = cen.vp !== null && linha.vpniC > 0 && (!cen.vp.janela || ativoEm(cen.vp, t)) && (cen.vpSerie || run.NV !== undefined);
    if (vpPaga) {
      if (cen.vpSerie) {
        const vs = fixaSerie(ctx, linha.vpniC);
        PAR3 = rdiv(QR * vs[t], escala);
        if (dl) dP += deltaPonto(PAR3, QR * vs[t], escala);
        if (rd) rd.passo("vpni.pagamento", [["q_t", vq, "q_t"], ["u_esp", { u: "fracao", num: vs[t].toString(), den: "100" }]], PAR3, [QR * vs[t], escala]);
      } else {
        const NV = run.NV[sp];
        const ddv = run.ddv[sp];
        PAR3 = ((QR * NV << 1n) + ddv.SD) / ddv.SD2;
        if (dl) dP += deltaPonto(PAR3, QR * NV, ddv.SD);
        if (rd) rd.passo("vpni.pagamento", [["q_t", vq, "q_t"], ["u_esp", rastroFracao(NV, ddv.D * 100n)]], PAR3, [QR * NV, ddv.SD]);
      }
    }
    const PAR = PAR1 + PAR2 + PAR3 + PARI;
    const RB = VEN + PARB1 + PARBI + (cfg.fixaIntegra ? PAR2 : 0n) + (vpPaga && cen.vp.integra ? PAR3 : 0n);
    const k = ctx.k[t];
    if (rd) {
      const refPARB = rat !== null ? (rat.pn[t] === 0n ? null : (rat.pin[t] === rat.pn[t] ? "PAR_pct" : (rat.pin[t] !== 0n ? "PARB_pct" : null))) : PC === 0 ? null : (PCis[t] === PC ? "PAR_pct" : (PCis[t] !== 0 ? "PARB_pct" : null));
      const termosRB = [
        ["VEN", { u: "centavos", v: Number(VEN) }, "VEN"], ["PARB_pct", { u: "centavos", v: Number(PARB1) }, refPARB],
        ["PAR_fixa × [integra]", { u: "centavos", v: Number(cfg.fixaIntegra ? PAR2 : 0n) }, cfg.fixaIntegra ? "PAR_fixa" : null],
      ];
      if (vpPaga || PARI > 0n) termosRB.push(["PAR_vpni × [integra]", { u: "centavos", v: Number(vpPaga && cen.vp.integra ? PAR3 : 0n) }, vpPaga && cen.vp.integra ? "PAR_vpni" : null]);
      if (PARI > 0n) termosRB.push(["PAR_inc × [integra]", { u: "centavos", v: Number(PARBI) }, PARBI > 0n ? "PAR_inc" : null]);
      rd.passo(PARI > 0n ? "eventos.remuneracao_base" : vpPaga ? "vpni.remuneracao_base" : "nucleo.remuneracao_base", termosRB, RB);
    }
    let D13 = 0n;
    if (d13Ativo) {
      if (t0L > 1 && ctx.exDe[t] === ctx.exDe[t0L]) {
        // 13º do ingressante no exercício de ingresso (regras de população, 5.2, passo 5): pago em dezembro, (13 − j)/12; quem sai no fim do mês k recebe (k − j + 1)/12
        const j = ctx.k[t0L];
        if (k === 12) {
          D13 = rdiv(RB * BigInt(13 - j), 12n);
          if (dl) dl.d = deltaPonto(D13, RB * BigInt(13 - j), 12n);
          if (rd) rd.passo("populacao.ingresso_13", [["RB", { u: "centavos", v: Number(RB) }, "RB"], ["meses_exercicio", { u: "quantidade", v: String(13 - j) }]], D13, [RB * BigInt(13 - j), 12n]);
        } else {
          const rmE = rmT === null ? cfg.rm : rmT[t];
          D13 = rmE === 0n ? 0n : rdiv(RB * rmE * BigInt(k - j + 1), 12n * E12);
          if (dl) dl.d = rmE === 0n ? 0 : deltaPonto(D13, RB * rmE * BigInt(k - j + 1), 12n * E12);
        }
      } else if (comMes1 && k >= cfg.d13.mes1) {
        const iRef = ctx.iRef[t];
        const rbI = iRef === t ? RB : BigInt(b.rb[iRef]);
        D13 = decimoTerceiro(cfg, t, k, ctx.tM1[t], RB, rbI, Rt, R[iRef], rd, dl, rmT === null ? null : rmT[t]);
      } else D13 = decimoTerceiro(cfg, t, k, ctx.tM1[t], RB, 0n, Rt, 1n, rd, dl, rmT === null ? null : rmT[t]);
    } else {
      if (rd) rd.passo("nucleo.d13_desligado", [], 0n, [0n, 1n]);
      if (dl) dl.d = 0;
    }
    const dD = dl ? dl.d : 0;
    // 1/3 de férias do ingressante só depois de 12 meses de exercício (Lei 8.112, art. 77, § 1º; regras de população, 5.2, passo 6)
    const semFerias = t0L > 1 && t < t0L + 12;
    const FER = semFerias ? 0n : tercoFerias(cfg, k, RB, rd, dl);
    if (semFerias && dl) dl.d = 0;
    const dF = dl ? dl.d : 0;
    const partesEnc = rastro ? [] : null;
    const ENC = encargos(cfg, VEN + PAR, D13, FER, rd, dl, partesEnc);
    const TOT = VEN + PAR + D13 + FER + ENC;
    const nv = Number(VEN);
    const nt = Number(TOT);
    if (nt > MAXS || nv > MAXS || Number(RB) > MAXS) throw falhaGrande(`${linha.codigo}, ${ctx.meses[t - 1]}`);
    b.venc[t] = nv;
    b.parc[t] = Number(PAR);
    b.d13[t] = Number(D13);
    b.fer[t] = Number(FER);
    b.enc[t] = Number(ENC);
    b.rb[t] = Number(RB);
    b.total[t] = nt;
    if (dl) {
      b.dv[t] = dV;
      b.dp[t] = dP;
      b.dd[t] = dD;
      b.df[t] = dF;
      b.de[t] = dl.d;
    }
    // insumos do mês para a aba M6 (especificação da memória, 8.2): só cópia de variáveis já calculadas, em todos os meses do rastreio
    if (rastro) {
      rastro.fimMes([VEN, PAR, D13, FER, ENC, TOT], dl ? [dV, dP, dD, dF, dl.d] : null, {
        q: [QR, escala], E: [N, dd.D * 100n], pct: rat !== null ? [rat.pn[t], rat.pd[t]] : [BigInt(PC), E8], fixa: fx === null ? 0n : fx[t],
        RB, k, f: cfg.fer.ativo && !semFerias ? [cfg.fer.fn[k], cfg.fer.fd[k]] : [0n, 1n],
        par: [PAR1, PAR2, PAR3, PARI], enc: partesEnc,
      });
    }
  }
  return incs;
}

/** Eventos da população no mês, só no rastreio da memória (aposentadoria, provento, coorte, ingresso e cota). */
function eventosPopulacao(rd, ctx, cen, linha, t, info) {
  const tx = (v) => ({ u: "texto", v: String(v) });
  const qt = (v) => ({ u: "quantidade", v: String(v) });
  if (t === 1 && linha.coorte !== undefined) {
    rd.evento("populacao.coorte", linha.coorte, [["coorte", tx(linha.coorte)], ["regra", tx(linha.reg ? (linha.reg.regra.paridade ? "com paridade" : "sem paridade") : "sem aposentadoria no horizonte")]]);
  }
  const reg = linha.reg;
  if (reg && t === reg.te) {
    const ret = BigInt(linha.q) * (reg.fat.Rgp[t] - reg.fat.Rg[t]);
    rd.evento("populacao.aposentadoria", ctx.meses[t - 1], [
      ["mes_aposentadoria", tx(ctx.meses[t - 1])], ["aposentados_do_mes", rastroFracao(ret, ctx.escala)],
      ["adesao_anual", { u: "percentual", v: formatarFracao(100n * (E12 - reg.regra.fp), E12, 4) }], ["ativos_restantes", rastroFracao(BigInt(linha.q) * reg.fat.Rg[t], ctx.escala)],
    ]);
  }
  const ing = info?.fluxo?.lotes.find((l) => l.t0 === t);
  if (ing) {
    rd.evento("populacao.ingresso", ctx.meses[t - 1], [
      ["mes_ingresso", tx(ctx.meses[t - 1])], ["plano", rastroFracao(ing.plano, ctx.escala)], ["reposicao", rastroFracao(ing.rep, ctx.escala)],
      ["ingressantes", rastroFracao(ing.ingS, ctx.escala)], ["coorte", tx(ing.coorte)],
    ]);
  }
  const lista = info?.cotasLog?.get(cen.ordem);
  if (lista) {
    for (const j of lista.filter((x) => x.t === t)) {
      rd.evento("populacao.cota", j.mes, [
        ["vagas", qt(j.vagas)], ["candidatos", qt(j.candidatos)], ["fracao", qt(j.fracao)], ["movidos", qt(j.movidos)], ["ficaram", qt(j.ficaram)], ["pool", tx(j.pool ?? "carreira toda")],
      ]);
    }
  }
}

/** Uma parcela por termo ("titulação", "tempo", com o número de ordem a partir da segunda do tipo); mesma regra de `pctsLinha`. */
function termosParcelas(cen, linha, t, tc, rat = null) {
  const termos = [];
  if (rat !== null && rat.ade[t] !== null) termos.push(["ADE", rastroPercentualRat(rat.ade[t][0], rat.ade[t][1])]);
  const vistas = { titulacao: 0, tempo: 0 };
  for (const p of cen.parcelas) {
    const x = (p.coortes !== null && !p.coortes.has(linha.coorte ?? COORTE_UNICA)) || (p.soApos && t < tc) || (p.janela && !ativoEm(p, t)) || (p.incT !== null && t >= p.incT) ? 0 : p.tipo === "titulacao" ? (linha.titulacao === null ? 0 : (p.cod.get(linha.titulacao) ?? 0)) : p.pct * Math.min(Math.floor((linha.tempo + t - 1) / p.bloco), p.max);
    const nome = p.tipo === "titulacao" ? "titulação" : "tempo";
    termos.push([vistas[p.tipo]++ === 0 ? nome : `${nome} ${vistas[p.tipo]}`, rastroPercentual(x)]);
  }
  return termos;
}

const rastroFracao = (num, den) => ({ u: "fracao", num: num.toString(), den: den.toString() });
/** Percentual (de 0 a 100) de uma fração exata, com até 12 casas e sem zeros à direita (o texto da memória o mostra sem "0" a mais). */
const rastroPercentualRat = (num, den) => ({ u: "percentual", v: formatarFracao(num * 100n, den, 12) });

/** Percentual do ADE no mês, com o detalhe da conta (`ade.percentual`): `N0`, resultados em vigor `y`, `p` e os pares peso × valor aplicado. */
function rastroAde(rd, cen, linha, t, tc, rat, ctx) {
  const ade = cen.ade;
  const y = resultadosEmVigor(ctx, ade.mes)[t];
  let cap = null;
  if (ade.teto !== null) {
    let soma = 0;
    for (const p of ade.teto.parcelas) soma += pctTempoEm(p, linha.tempo, t, tc);
    cap = Math.max(0, ade.teto.pctMax - soma);
  }
  const [an, ad] = rat.ade[t];
  // em estágio (parcela só depois dele) ou fora da janela o percentual é 0: o motivo aparece nos passos do estágio e da janela
  if ((ade.soApos && t < tc) || (ade.janela && !ativoEm(ade, t))) return;
  const termos = [["N0", { u: "quantidade", v: String(linha.aval) }], ["y", { u: "quantidade", v: String(y) }]];
  const det = detalheAde(ade, linha.aval, y, cap);
  if (det.p !== null) termos.push(["p", rastroFracao(det.p[0], det.p[1])]);
  for (const it of det.itens.slice(0, 100)) {
    termos.push([`w(${it.j})`, rastroFracao(it.w[0], it.w[1])], [`A(${it.j})`, rastroPercentualRat(it.A[0], it.A[1])]);
  }
  if (cap !== null) termos.push(["teto_conjunto", { u: "percentual", v: formatarFracao(BigInt(cap), E6, 6) }]);
  termos.push(["pct_do_maximo", { u: "percentual", v: formatarFracao(ade.pdm, E6, 6) }]);
  rd.evento("ade.percentual", "paga", termos, rastroPercentualRat(an, ad));
}
const rastroPercentual = (micro) => ({ u: "percentual", v: formatarFracao(BigInt(micro), E6, 6) });

function copiarPrefixo(origem, destino, ate) {
  for (const c of ["venc", "parc", "d13", "fer", "enc", "rb", "total"]) destino[c].set(origem[c].subarray(0, ate + 1));
  if (origem.dv !== undefined) for (const c of CAMPOS_DELTA) destino[c].set(origem[c].subarray(0, ate + 1));
}

// ------------------------------------------------------------------------------------------- calcular

/** Estado de uma carreira durante o cálculo: buffers mensais, cache por chave e colunas da base. */
function novoEstadoCarreira(ctx, carr, comDelta = false) {
  const bufA = novosBuffers(ctx.n, comDelta);
  const bufP = carr.propostas.map(() => novosBuffers(ctx.n, comDelta));
  let kProp = 0;
  const bufDe = carr.cenarios.map((cen) => (cen.papel === "atual" ? bufA : bufP[kProp++]));
  return { memo: new Map(), bufA, bufP, bufDe, colunas: new Map(carr.json.base.colunas.map((c, i) => [c, i])), novaEntrada: null };
}

const textoSim = (v) => String(v).toLowerCase() === "sim";

const SCC = 10n ** 30n;

/** Decimal em texto ("80" ou "12.5") na escala `SCC`. */
function decimalSCC(txt) {
  const [i, f = ""] = String(txt).split(".");
  return BigInt(i) * SCC + (BigInt(f.padEnd(4, "0").slice(0, 4)) * SCC) / 10000n;
}

/**
 * Rateio das cotas (regras de população, 7.3): janela a janela, mede os candidatos de todas as linhas (base e ingressantes), decide a fração
 * `f = vagas / candidatos` de cada pool e a guarda em `cotaAtiva.f`; o cálculo final aplica as frações. Devolve o registro das janelas por cenário.
 */
function calcularCotas(ctx, carr, itens) {
  const n = ctx.n;
  const log = new Map();
  const grupos = new Map();
  for (const it of itens) {
    let g = grupos.get(it.chave);
    if (!g) grupos.set(it.chave, (g = { ini: it.ini, linhas: [] }));
    g.linhas.push(it.linha);
  }
  const ordem = [carr.atual, ...carr.propostas].filter((c) => c.cota !== null);
  for (const cen of ordem) {
    const lista = [];
    log.set(cen.ordem, lista);
    const carry = new Map();
    for (let t = Math.max(cen.vigT || 1, 1); t <= n; t++) {
      if (ctx.k[t] !== cen.cota.janelaMes) continue;
      const C = new Map();
      const A = new Map();
      for (const g of grupos.values()) {
        cotaAtiva.medir = { cenOrdem: cen.ordem, t, saida: null };
        try {
          percorrer(ctx, carr, g.ini, null);
        } catch (e) {
          if (!(e instanceof ParadaCota)) throw e;
        }
        const sd = cotaAtiva.medir.saida;
        if (!sd) continue;
        let w = 0n;
        for (const l of g.linhas) w += BigInt(l.q) * (l.Rl ?? ctx.R)[t];
        for (const [pool, m] of sd.ag1) C.set(pool, (C.get(pool) ?? 0n) + rdiv(w * m * SCC, sd.D * ctx.escala));
        for (const [pool, m] of sd.todos) A.set(pool, (A.get(pool) ?? 0n) + rdiv(w * m * SCC, sd.D * ctx.escala));
      }
      cotaAtiva.medir = null;
      const ano = Math.floor((ctx.P + t) / 12);
      const valor = cen.cota.valores.get(ano) ?? cen.cota.valores.get(null);
      const fs = new Map();
      // só posições com candidatos, na ordem dos níveis da trilha (a carreira toda, "", é um pool só)
      const rots = cen.cota.tr.eixo === 0 ? cen.rot1 : cen.rot2;
      const pools = [...A.keys()].sort((x, y) => rots.indexOf(x) - rots.indexOf(y));
      for (const pool of pools) {
        const cand = C.get(pool) ?? 0n;
        const base = cen.cota.modo === "absoluto" ? decimalSCC(valor) : rdiv(BigInt(microPercentual(valor)) * A.get(pool), E8);
        const vagas = base + (cen.cota.acumula ? carry.get(pool) ?? 0n : 0n);
        let f = [1n, 1n];
        if (cand > 0n && vagas < cand) {
          const g = mdc(vagas, cand);
          f = [vagas / g, cand / g];
        }
        const movidos = cand < vagas ? cand : vagas;
        carry.set(pool, vagas - movidos);
        fs.set(pool, f);
        if (cand > 0n) {
          lista.push({
            mes: ctx.meses[t - 1], t, exercicio: ano, escopo: cen.cota.escopo, pool: pool === "" ? null : pool, vagas: formatarFracao(vagas, SCC, 4),
            candidatos: formatarFracao(cand, SCC, 4), fracao: formatarFracao(f[0], f[1], 6), movidos: formatarFracao(movidos, SCC, 4), ficaram: formatarFracao(cand - movidos, SCC, 4),
          });
        }
      }
      cotaAtiva.f.set(`${cen.caminho}|${t}`, fs);
    }
  }
  return log;
}

/** Zera os buffers mensais (linha nascida: os meses antes do ingresso valem 0). */
function zerarBuffers(b) {
  for (const k of Object.keys(b)) b[k].fill(0);
}

/** Destino da posição `s` do cenário atual na proposta `p` (enquadramento do mês da vigência), para ingressantes sem posição própria. */
function posicaoNaProposta(ctx, carr, p, s, carga) {
  const vA = carr.atual.vistas.get(carga);
  const vP = p.vistas.get(carga);
  const x = new Estado(new Map([[s, 1n]]), 1n, carr.atual.trilhas.map(() => 0), 0);
  x.pc = carr.atual.trilhas.map((tr) => (tr.cicloPrim !== null ? true : null));
  enquadrar(x, carr.atual, p, p.vigT, [], vA.tabs[p.vigT], vP.tabs[p.vigT]);
  const chave = x.massa.keys().next().value;
  const base = p.B === 0 ? chave : chave % p.B;
  return p.topo === null ? base : base % p.topo.S;
}

/** Linha nascida de um lote de ingressantes e de um grupo (regras de população, seção 5.2): `Rl` já traz a quantidade esperada. */
function linhaNascida(ctx, carr, lote, g) {
  const um = linhaNascidaBase(ctx, carr, lote, g);
  if (carr.subs === null) return [um];
  // atraso médio decimal (#18, 22.1): o lote também se divide em 2^k sub-linhas de peso exato
  return carr.subs.map((sub) => ({
    linha: { ...um.linha, Rl: pesoDaSubLinha(ctx, um.linha.Rl, sub), sub: sub.numero, subPeso: `${sub.num}/${sub.den}` },
    ini: { ...um.ini, mascara: sub.mascara },
    chave: `${um.chave}|m${sub.mascara}`,
  }));
}

/** Linha nascida inteira (sem atraso decimal). */
function linhaNascidaBase(ctx, carr, lote, g) {
  const atual = carr.atual;
  const i0 = atual.idx1.get(g.posicao_eixo1);
  const j0 = atual.idx2.get(g.posicao_eixo2);
  const carga = carr.cargas[0];
  const qg = rdiv(lote.ingS * g.share, E8);
  const Rl = lote.fat.Rg.map((x) => rdiv(qg * x, ctx.escala));
  const fixaC = g.valor_parcela_fixa ? Number(centavosDeTexto(g.valor_parcela_fixa)) : 0;
  const linha = {
    codigo: `ING-${lote.t0}-${g.codigo}`, q: 1, aval: null, vpniC: 0, tempo: -(lote.t0 - 1), titulacao: g.titulacao ?? null, fixaC,
    coorte: carr.pop.temCoortes ? lote.coorte : undefined, t0: lote.t0, Rl, rm: lote.fat.rm,
  };
  const iniProp = carr.propostas.map((p) => {
    let ip1;
    let jp1;
    if (g.posicao_proposta_eixo1 && g.posicao_proposta_eixo2) {
      ip1 = p.idx1.get(g.posicao_proposta_eixo1);
      jp1 = p.idx2.get(g.posicao_proposta_eixo2);
    } else {
      const d = posicaoNaProposta(ctx, carr, p, i0 * atual.n2 + j0, carga);
      ip1 = Math.floor(d / p.n2);
      jp1 = d - ip1 * p.n2;
    }
    return {
      i0: ip1, j0: jp1, c: p.trilhas.map(() => 0), pc: p.trilhas.map((tr) => (tr.cicloPrim !== null ? true : null)), carga,
      ce: p.estagio !== null ? 0 : null, k0: 0, g0: 0, vpniC: 0,
    };
  });
  const ini = {
    i0, j0, c: atual.trilhas.map(() => 0), carga, ce: atual.estagio !== null ? 0 : null, pc: atual.trilhas.map((tr) => (tr.cicloPrim !== null ? true : null)),
    k0: 0, g0: 0, vpniC: 0, ingressante: false, cargo: null, salto: null, nasc: true, t0: lote.t0, iniProp,
  };
  if (carr.temSaltos) ini.salto = carr.propostas.map(() => 0);
  const chave = `N${lote.t0}|${i0}|${j0}|${iniProp.map((x) => `${x.i0}.${x.j0}`).join(",")}|${lote.te ?? ""}.${lote.regra?.fp ?? ""}`;
  if (lote.regra && carr.pop.apos.regime === "rpps") {
    linha.reg = { fat: lote.fat, te: lote.te, regra: lote.regra };
    linha.qS = qg;
    ini.retMeses = mesesDeAposentados(lote.fat);
  }
  return { linha, ini, chave };
}

function colunaDe(st, cels, nome, padrao) {
  const i = st.colunas.get(nome);
  if (i === undefined) return padrao;
  const v = cels[i];
  return v === null || v === "" ? padrao : v;
}

/**
 * Corpo por linha (ADR 0003, seção 6.1): evolução da massa (com cache por chave) e componentes mês a mês de todos os
 * cenários, nos buffers do estado. É a mesma função no cálculo (`rastro = null`) e no rastreio das linhas escolhidas.
 */
function processarLinha(ctx, carr, st, cels, idx, rastro, soPreparar = false, aoSub = null) {
  const q = colunaDe(st, cels, "quantidade", 1);
  const fixa = colunaDe(st, cels, "valor_parcela_fixa", null);
  const aval = colunaDe(st, cels, "avaliacoes_acumuladas", null);
  const vpniTxt = colunaDe(st, cels, "valor_vpni", null);
  const vpniC = vpniTxt === null ? 0 : Number(centavosDeTexto(String(vpniTxt)));
  const linha = {
    codigo: cels[st.colunas.get("codigo_registro")],
    q, aval: aval === null ? null : Number(aval), vpniC,
    tempo: colunaDe(st, cels, "tempo_servico_meses", 0),
    titulacao: colunaDe(st, cels, "titulacao", null),
    fixaC: fixa === null ? 0 : Number(centavosDeTexto(fixa)),
  };
  const atual = carr.atual;
  // posição de ingresso por cargo (#30): com `cargo` e as duas posições vazias, vale a posição do cargo no cenário atual e a linha é de ingressante
  const cargoCod = colunaDe(st, cels, "cargo", null);
  let rot1 = colunaDe(st, cels, "posicao_eixo1", null);
  let rot2 = colunaDe(st, cels, "posicao_eixo2", null);
  let ingressante = false;
  if (cargoCod !== null && rot1 === null && rot2 === null && atual.cargos.has(cargoCod)) {
    const g = atual.cargos.get(cargoCod);
    rot1 = g.posicao_eixo1;
    rot2 = g.posicao_eixo2;
    ingressante = true;
  }
  const i0 = atual.idx1.get(rot1);
  const j0 = atual.idx2.get(rot2);
  // contador de cada trilha (#19): coluna `meses_cumpridos_<id>` ou, com uma trilha só no eixo, a coluna `meses_cumpridos_eixoN` da v1
  const c = atual.trilhas.map((tr) => {
    const x = colunaDe(st, cels, PREFIXO_MESES_CUMPRIDOS + tr.id, undefined);
    if (x !== undefined) return x;
    return atual.trilhas.filter((o) => o.eixo === tr.eixo).length === 1 ? colunaDe(st, cels, `meses_cumpridos_eixo${tr.eixo + 1}`, 0) : 0;
  });
  let chave = `${i0}|${j0}|${c.join(",")}|${vpniC}`;
  const ini = { i0, j0, c, carga: null, ce: null, pc: c.map(() => null), k0: 0, g0: 0, vpniC, ingressante, cargo: ingressante ? cargoCod : null, salto: null };
  if (carr.temSaltos) {
    // saltos por tempo no cargo (#28): tempo na vigência = tempo no cargo (ou de serviço) + (tV − 1); os passos entram na chave de cálculo
    const tc0 = colunaDe(st, cels, "tempo_cargo_meses", null);
    const base = tc0 !== null ? Number(tc0) : Number(colunaDe(st, cels, "tempo_servico_meses", 0));
    ini.tempoSalto = carr.propostas.map((p) => {
      if (p.enq.saltos === null) return null;
      const tempo = base + (p.vigT - 1);
      let passos = 0;
      for (const f of p.enq.saltos.faixas) if (tempo >= f.tempo) passos = f.passos;
      return { tempo, passos, origem: tc0 !== null ? "tempo_cargo_meses" : "tempo_servico_meses" };
    });
    ini.salto = ini.tempoSalto.map((x) => (x === null ? 0 : x.passos));
    chave += `|s${ini.salto.join(",")}`;
  }
  if (carr.v2) {
    // colunas da v2 (etapa 2): carga horária, meses de estágio, primeiro período, ganhos no topo; ausente = padrão das regras
    if (carr.temCargas) ini.carga = Number(colunaDe(st, cels, "carga_horaria", carr.cargas[0]));
    if (atual.estagio !== null) {
      const ce = colunaDe(st, cels, "meses_estagio_cumpridos", null);
      ini.ce = ce === null ? (ingressante ? 0 : null) : Number(ce);
    }
    for (const tr of atual.trilhas) if (tr.cicloPrim !== null) ini.pc[tr.idx] = textoSim(colunaDe(st, cels, PREFIXO_PRIMEIRO_CICLO + tr.id, ingressante ? "sim" : "não"));
    if (atual.topo !== null) {
      // a memória registra se os ganhos e os meses vieram da base ou do padrão (CA-12.2)
      const ck = colunaDe(st, cels, "ganhos_topo_recebidos", null);
      const cg = colunaDe(st, cels, "meses_topo_cumpridos", null);
      ini.k0 = ck === null ? 0 : Number(ck);
      ini.g0 = cg === null ? 0 : Number(cg);
      ini.origem = [ck === null ? "padrão 0" : "coluna da base", cg === null ? "padrão 0" : "coluna da base"];
    }
    chave += `|${ini.carga}|${ini.ce}|${ini.pc.join(",")}|${ini.k0}|${ini.g0}|${ini.origem ? ini.origem[0].length + ini.origem[1].length : ""}`;
  }
  if (st.popInfo) linha.popInfo = st.popInfo;
  if (carr.pop !== null) {
    // etapa 6: coorte (#22), aposentadoria por regra (#16); sem mecanismo de população a linha segue exatamente como antes
    if (carr.pop.temCoortes) linha.coorte = colunaDe(st, cels, "coorte", COORTE_UNICA);
    if (carr.pop.apos || carr.pop.ing) {
      const ma = colunaDe(st, cels, "meses_ate_aposentadoria", null);
      linha.reg = regraAposentadoria(ctx, carr.pop, linha.coorte ?? COORTE_UNICA, ma === null ? null : Number(ma));
      if (linha.reg) {
        linha.Rl = linha.reg.fat.Rg;
        linha.rm = linha.reg.fat.rm;
        chave += `|ap${linha.reg.te}.${linha.reg.regra.fp}`;
        if (carr.pop.apos.regime === "rpps") ini.retMeses = mesesDeAposentados(linha.reg.fat);
      }
    }
  }
  if (carr.subs !== null) {
    // atraso médio decimal (#18, 22.1): a linha vira 2^k sub-linhas com peso exato; cada uma é uma linha comum com `Rl` multiplicado pelo peso
    const itens = carr.subs.map((sub) => {
      const lv = { ...linha, Rl: pesoDaSubLinha(ctx, linha.Rl ?? ctx.R, sub), sub: sub.numero, subPeso: `${sub.num}/${sub.den}` };
      return { linha: lv, ini: { ...ini, mascara: sub.mascara }, chave: `${chave}|m${sub.mascara}` };
    });
    if (soPreparar) return itens;
    for (const it of itens) {
      executarLinha(ctx, carr, st, it.linha, it.ini, it.chave, rastro, idx);
      aoSub?.(it.linha);
    }
    return linha;
  }
  if (soPreparar) return { linha, ini, chave };
  return executarLinha(ctx, carr, st, linha, ini, chave, rastro, idx);
}

/** `R × num / den` (fator de permanência da sub-linha), com cache por vetor e peso. */
function pesoDaSubLinha(ctx, R, sub) {
  if (!ctx.pesosCache) ctx.pesosCache = new Map();
  let porR = ctx.pesosCache.get(R);
  if (!porR) ctx.pesosCache.set(R, (porR = new Map()));
  const chave = `${sub.num}/${sub.den}`;
  let v = porR.get(chave);
  if (!v) {
    const num = BigInt(sub.num);
    const den = BigInt(sub.den);
    v = R.map((x) => rdiv(x * num, den));
    porR.set(chave, v);
  }
  return v;
}

/** Meses em que a linha gera aposentados (Rgp − Rg > 0). */
function mesesDeAposentados(fat) {
  const r = [];
  for (let t = 1; t < fat.Rg.length - 1; t++) if (fat.Rgp[t] > fat.Rg[t]) r.push(t);
  return r;
}

/** Percurso (com cache por chave) e componentes de uma linha da base ou nascida (etapa 6). */
function executarLinha(ctx, carr, st, linha, ini, chave, rastro, idx) {
  const atual = carr.atual;
  let entrada = st.memo.get(chave);
  st.novaEntrada = null;
  if (!entrada) {
    try {
      entrada = percorrer(ctx, carr, ini, rastro);
    } catch (e) {
      if (e instanceof ErroMotor && e.erros[0].codigo === "ESTADOS_DEMAIS" && e.estados !== undefined) {
        throw new ErroMotor({
          codigo: "ESTADOS_DEMAIS",
          mensagem: `Estados demais na linha ${linha.codigo} (${e.estados}); reduza o ganho depois do topo ou os tipos de aumento que absorvem a VPNI (o limite é de ${limiteEstados} estados acumulados por linha).`,
          caminho: "",
        });
      }
      throw e;
    }
    st.memo.set(chave, entrada);
    st.novaEntrada = entrada;
  }
  if (rastro) rastro.abrirLinha(carr, idx, linha);
  const t0 = linha.t0 ?? 1;
  const incsAtual = linhaCenario(ctx, atual, linha, entrada.atual, t0, st.bufA, rastro);
  carr.propostas.forEach((p, k) => {
    copiarPrefixo(st.bufA, st.bufP[k], p.vigT - 1);
    linhaCenario(ctx, p, linha, entrada.props[k], Math.max(p.vigT, t0), st.bufP[k], rastro, p.herdadas?.length > 0 ? incsAtual : null);
  });
  if (st.acInat && ini.retMeses && linha.reg) proventosDaLinha(ctx, carr, st, linha, entrada, idx, rastro);
  if (rastro) rastro.fimLinha();
  return linha;
}

const SC = 10n ** 40n;

/** Potências r_i^k na escala `SC` (extinção dos benefícios, 12 casas; regras de população, 6.3). */
function potenciasExtincao(ctx) {
  const i = ctx.inat;
  if (i.pot) return i.pot;
  const pot = [SC];
  let num = 1n;
  let den = 1n;
  for (let k = 1; k <= ctx.n; k++) {
    num *= i.rin;
    den *= E12;
    pot.push(rdiv(num * SC, den));
  }
  i.pot = pot;
  return pot;
}

/** Soma massa x valor da célula de origem (sem o ganho depois do topo) e denominador, com horas-aula se houver. */
function valorDaDistribuicao(cen, dist, tabela, H) {
  let N = 0n;
  const B = cen.B;
  for (const [chave, w] of dist.massa) {
    const base = B === 0 ? chave : chave % B;
    N += w * tabela[cen.topo === null ? base : base % cen.topo.S];
  }
  return H === null ? [N, dist.D] : [N * H, dist.D * 100n];
}

/**
 * Proventos dos aposentados gerados pela regra (regras de população, 4.2 passo 5 e 6.2 a 6.7): por cenário, provento, 13º dos inativos e
 * encargos em centavos, somados em `st.acInat`. Cada coorte mensal de aposentados guarda a distribuição de posições do mês da
 * aposentadoria; com paridade o valor segue a tabela do cenário, sem paridade fica congelado e segue o índice (extinção `r_i` nos dois).
 */
function proventosDaLinha(ctx, carr, st, linha, entrada, idx, rastro) {
  const { reg } = linha;
  const regra = reg.regra;
  const atual = carr.atual;
  const n = ctx.n;
  const pot = potenciasExtincao(ctx);
  const QS = linha.qS ?? BigInt(linha.q) * ctx.escala;
  const fx = fixaSerie(ctx, linha.fixaC);
  const fixaIntegra = ctx.cfg.fixaIntegra;
  const ESC2 = ctx.escala * ctx.escala;
  const t0 = linha.t0 ?? 1;
  const [numSub, denSub] = linha.subPeso ? linha.subPeso.split("/").map(BigInt) : [1n, 1n];
  const pcAtual = pctsLinha(ctx, atual, linha.titulacao, linha.tempo, entrada.atual.tc, linha.aval, linha.coorte ?? null);
  const pcInt = (pcs, ta) => (pcs.rat ? [pcs.rat.pin[ta], pcs.rat.pid[ta]] : [BigInt(pcs.PCi[ta]), E8]);
  const cohortes = [];
  for (let ta = Math.max(reg.te, 1); ta <= n; ta++) {
    const dRet = reg.fat.Rgp[ta] - reg.fat.Rg[ta];
    if (dRet > 0n) cohortes.push({ ta, dRet });
  }
  const porLinha = [];
  const vSs = []; // por cenário e coorte de aposentados: provento por pessoa mês a mês (escala SC), base do 13º no cronograma dos ativos
  const iAt = carr.cenarios.indexOf(atual);
  const A13 = ctx.cfg.d13.A;
  const ordemCen = [iAt, ...carr.cenarios.map((_, i) => i).filter((i) => i !== iAt)];
  for (const idxCen of ordemCen) {
    const cen = carr.cenarios[idxCen];
    const proposta = cen.papel === "proposta";
    // `inativos_acompanham = não`: quem tem paridade segue a tabela do cenário atual (regras de população, 6.4 e 20.1)
    if (proposta && regra.paridade && !cen.inatAcomp) {
      porLinha[idxCen] = porLinha[iAt];
      vSs[idxCen] = vSs[iAt];
      continue;
    }
    const run = proposta ? entrada.props[carr.propostas.indexOf(cen)] : entrada.atual;
    const mIni = proposta ? Math.max(cen.vigT, t0) : t0;
    const vigT = proposta ? cen.vigT : 0;
    const pcsC = proposta ? pctsLinha(ctx, cen, linha.titulacao, linha.tempo, run.tc, linha.aval, linha.coorte ?? null) : pcAtual;
    const accP = new Array(n + 1).fill(0n);
    const accD = new Array(n + 1).fill(0n);
    vSs[idxCen] = cohortes.map(() => new Array(n + 1).fill(0n));
    cohortes.forEach(({ ta, dRet }, ci) => {
      const antes = proposta && ta < vigT; // aposentado antes da vigência
      const peso = QS * dRet * numSub; // peso exato da sub-linha do atraso decimal (#18): o denominador entra na divisão final
      const vSa = vSs[idxCen][ci];
      if (regra.paridade) {
        const dist = antes ? run.retEnq.get(ta) : run.ret.get(ta);
        if (!dist) return;
        const pcs = antes ? pcAtual : pcsC;
        const [pn, pd] = pcInt(pcs, ta);
        for (let m = Math.max(ta, mIni); m <= n; m++) {
          let [Ns, Dd] = valorDaDistribuicao(cen, dist, run.vista.tabs[m], run.H);
          // ganho do enquadramento parcelado: os inativos com paridade o recebem no ritmo dos ativos (regras de população, 6.4, item 5)
          const pen = proposta && dist.gp ? pendente(cen, m) : 0n;
          if (pen !== 0n) {
            Ns = Ns * E8 - pen * dist.gp * (run.H ?? 1n);
            Dd *= E8;
          }
          const fxm = fx === null || !fixaIntegra ? 0n : fx[m];
          vSa[m] = rdiv(regra.pp * (Ns * (pd + pn) * SC + fxm * SC * Dd * pd), E8 * Dd * pd);
        }
        if (proposta) for (let m = ta; m < Math.min(mIni, n + 1); m++) vSa[m] = vSs[iAt][ci][m];
      } else {
        const runO = antes ? entrada.atual : run;
        const dist = runO.ret.get(ta);
        if (!dist) return;
        const cenO = antes ? atual : cen;
        const pcs = antes ? pcAtual : pcsC;
        const [pn, pd] = pcInt(pcs, ta);
        const [Ns, Dd] = valorDaDistribuicao(cenO, dist, runO.vista.tabs[ta], runO.H);
        const fxa = fx === null || !fixaIntegra ? 0n : fx[ta];
        let S = S0(regra, Ns, Dd, pd, pn, fxa);
        vSa[ta] = S;
        for (let m = ta + 1; m <= n; m++) {
          S = rdiv(S * (E8 + (ctx.inat.idx.get(m) ?? 0n)), E8);
          vSa[m] = S;
        }
      }
      for (let m = Math.max(ta, mIni); m <= n; m++) {
        const termo = peso * vSa[m] * pot[m - ta];
        accP[m] += termo;
        const pl13 = plano13(ctx, m, ta);
        if (pl13 !== null) accD[m] += numerador13(ctx, pl13, termo, pl13.adv ? peso * vSa[pl13.iRef] * pot[m - ta] : 0n);
      }
    });
    const pl = { prov: new Float64Array(n + 1), d13: new Float64Array(n + 1), enc: new Float64Array(n + 1) };
    porLinha[idxCen] = pl;
    const ac = pl;
    const den = ESC2 * SC * SC * denSub;
    const enB = ctx.inat.enB;
    for (let m = mIni; m <= n; m++) {
      if (accP[m] === 0n) continue;
      const prov = rdiv(accP[m], den);
      const d13 = accD[m] === 0n ? 0n : rdivS(accD[m], den * 12n * E8);
      let enc = 0n;
      if (enB !== 0n) enc = rdiv(enB * prov, E8) + (ctx.cfg.enc13 && d13 !== 0n ? rdivS(enB * d13, E8) : 0n);
      ac.prov[m] += Number(prov);
      ac.d13[m] += Number(d13);
      ac.enc[m] += Number(enc);
      if (rastro) eventoProvento(rastro, ctx, cen, regra, m, prov, d13, enc);
    }
  }
  // antes da vigência a proposta é o cenário atual (copia o prefixo); depois soma nos acumuladores do cenário
  const iAtual = carr.cenarios.indexOf(atual);
  carr.cenarios.forEach((cen, idxCen) => {
    const pl = porLinha[idxCen];
    if (cen.papel === "proposta") for (let m = t0; m < Math.max(cen.vigT, t0); m++) for (const k of ["prov", "d13", "enc"]) pl[k][m] = porLinha[iAtual][k][m];
    const ac = st.acInat[idxCen];
    const al = alvoLinhaApos(st, linha, idx, carr);
    const acl = al === null ? null : al.pl[idxCen];
    for (let m = 1; m <= n; m++) {
      ac.prov[m] += pl.prov[m];
      ac.d13[m] += pl.d13[m];
      ac.enc[m] += pl.enc[m];
      if (acl !== null) {
        acl.prov[m] += pl.prov[m];
        acl.d13[m] += pl.d13[m];
        acl.enc[m] += pl.enc[m];
      }
    }
  });
  const al = alvoLinhaApos(st, linha, idx, carr);
  if (al !== null && idx >= 0 && cohortes.length > 0 && (linha.sub ?? 1) === 1) {
    al.origens.push(idx);
    al.pessoas += linha.q;
  }
}

const ESC_BENEF = 10n ** 12n;

/**
 * Conta escrita de uma linha da base de inativos (regras de população, 20.4): para cada cenário e mês pedido, os termos e o valor em centavos
 * do provento, do 13º e dos encargos, calculados pelas mesmas funções do cálculo (`calcularInativosBase`); `provento + 13º + encargos = total`.
 * `linha` = índice na `base_inativos` da carreira; `meses` = lista `AAAA-MM` ou ausente para todos.
 */
export function detalharInativoLinha(estudo, carreiraId, linha, meses = null) {
  const val = validarEstudo(estudo, { paraCalculo: true });
  if (!val.ok) throw new ErroMotor(val.erros);
  const ctx = compilar(estudo);
  const carr = ctx.carreiras.find((c) => c.id === carreiraId);
  if (!carr || !Number.isSafeInteger(linha) || linha < 0 || linha >= carr.inatBase.length) throw erroAlvo("Carreira ou linha de inativos inexistente no estudo.");
  let conjunto = null;
  if (meses !== null && meses !== undefined) {
    const porMes = new Map(ctx.meses.map((m, i) => [m, i + 1]));
    conjunto = new Set(meses.map((m) => porMes.get(m)));
    if (conjunto.has(undefined)) throw erroAlvo("Mês fora do horizonte do estudo.");
  }
  const detalhe = { linha, meses: conjunto, saida: carr.cenarios.map(() => []) };
  montarCarreira(ctx, carr);
  calcularInativosBase(ctx, carr, carr.cenarios.map(() => false), ctx.exercicios.length, detalhe);
  return { carreiraId, linha, codigo: carr.inatBase[linha].codigo, cenarios: carr.cenarios.map((c, i) => ({ id: c.id, papel: c.papel, meses: detalhe.saida[i] })) };
}

/** Monta `inativosBase`, `inativos` (base + gerados) e `totalComInativos` do cenário (regras de população, 20.3). */
function montarInativos(ctx, r, inatBase, idx, comLinhas, linhasMotivo, nExerc, estGerados, n) {
  const zeros = () => new Array(n).fill(0);
  const ger = r.inativosGerados?.mensal ?? null;
  const b = inatBase === null ? null : inatBase.porCen[idx];
  const arr = (v) => Array.from(v.subarray(1));
  const base = b === null ? null : { proventos: arr(b.prov), decimo_terceiro: arr(b.d13), encargos: arr(b.enc) };
  if (base !== null) {
    base.total = base.proventos.map((x, i) => x + base.decimo_terceiro[i] + base.encargos[i]);
    r.inativosBase = { mensal: base, linhas: null };
    if (comLinhas) {
      r.inativosBase.linhas = {
        n: inatBase.codigos.length, codigos: inatBase.codigos, quantidades: inatBase.quantidades, tipos: inatBase.tipos, componentes: 4,
        nomesComponentes: ["proventos", "decimo_terceiro", "encargos", "total"], exercicios: nExerc, valores: b.valores,
      };
    } else r.inativosBase.linhasMotivo = linhasMotivo ?? "NAO_PEDIDO";
  }
  const soma = (c) => (base?.[c] ?? zeros()).map((x, i) => x + (ger?.[c]?.[i] ?? 0));
  const mensal = { proventos: soma("proventos"), decimo_terceiro: soma("decimo_terceiro"), encargos: soma("encargos") };
  mensal.total = mensal.proventos.map((x, i) => x + mensal.decimo_terceiro[i] + mensal.encargos[i]);
  const precisos = [];
  for (let m = 1; m <= n; m++) {
    const g = estGerados === null ? 0n : rdiv(estGerados[m - 1] * ESC_BENEF, ctx.escala);
    precisos.push(((inatBase === null ? 0n : inatBase.benef[m]) + g).toString());
  }
  r.inativos = { mensal, beneficiarios: precisos.map((x) => formatarFracao(BigInt(x), ESC_BENEF, 4)), beneficiariosPrecisos: precisos };
  r.totalComInativos = r.mensal.total.map((x, i) => x + mensal.total[i]);
}

/**
 * Base de inativos e pensionistas da carreira (regras de população, 6.2 a 6.7 e 20.5): por cenário, provento, 13º e encargos em centavos,
 * mensais e por linha e exercício. Valor exato em BigInt (escala `SC`); arredonda uma vez por linha, mês e cenário.
 * `guardar[idxCen]`: guarda também o valor de cada linha por exercício e componente.
 */
function calcularInativosBase(ctx, carr, guardar, nExerc, detalhe = null) {
  const linhas = carr.inatBase;
  const n = ctx.n;
  const atual = carr.atual;
  const iAt = carr.cenarios.indexOf(atual);
  const pot = potenciasExtincao(ctx);
  const DENV = 10000n * SC;
  const DEN = SC * DENV;
  const DEN13 = DEN * 12n * E8;
  const enB = ctx.inat.enB;
  const Fs = new Array(n + 1).fill(0n);
  Fs[1] = SC;
  for (let m = 2; m <= n; m++) Fs[m] = rdiv(Fs[m - 1] * (E8 + (ctx.inat.idx.get(m) ?? 0n)), E8);
  const cens = carr.cenarios;
  const saida = cens.map((cen, idx) => ({
    prov: new Float64Array(n + 1), d13: new Float64Array(n + 1), enc: new Float64Array(n + 1),
    valores: guardar[idx] ? new Float64Array(linhas.length * nExerc * 4) : null,
  }));
  // destino do enquadramento de cada célula de origem, por proposta (valor N/D da célula de destino em cada mês, depois da vigência)
  const destinos = cens.map(() => new Map());
  // valor da célula de destino na proposta, por mês depois da vigência, como fração [N, D] já sem a parte do ganho do enquadramento ainda não paga
  const valorProposta = (idxCen, s, carga, H) => {
    const cen = cens[idxCen];
    const chave = `${s}|${carga}`;
    let v = destinos[idxCen].get(chave);
    if (v) return v;
    const x = new Estado(new Map([[s, 1n]]), 1n, atual.trilhas.map(() => 0), 0);
    x.pc = atual.trilhas.map((tr) => (tr.cicloPrim !== null ? true : null));
    const tabsP = cen.vistas.get(carga).tabs;
    enquadrar(x, atual, cen, cen.vigT, [], atual.vistas.get(carga).tabs[cen.vigT], tabsP[cen.vigT], null, null, H, 0);
    const dist = { massa: x.massa, D: x.D };
    v = new Array(n + 1).fill(null);
    for (let m = cen.vigT; m <= n; m++) {
      let [N, D] = valorDaDistribuicao(cen, dist, tabsP[m], H);
      const pen = x.gp === 0n ? 0n : pendente(cen, m);
      if (pen !== 0n) {
        N = N * E8 - pen * x.gp * (H ?? 1n);
        D *= E8;
      }
      v[m] = [N, D, pen * x.gp * (H ?? 1n), E8 * x.D * (H === null ? 1n : 100n)]; // [2] / [3] = ganho ainda não pago, por unidade de percentual, em centavos
    }
    destinos[idxCen].set(chave, v);
    return v;
  };
  const quantidades = [];
  let somaQ = 0n;
  const potBenef = (m) => pot[m - 1];
  linhas.forEach((l, j) => {
    const Q = BigInt(l.q);
    quantidades.push(l.q);
    somaQ += Q;
    if (detalhe !== null && detalhe.linha !== j) return; // conta escrita de uma linha só: as outras não entram
    const s = atual.idx1.get(l.p1) * atual.n2 + atual.idx2.get(l.p2);
    const carga = l.carga ?? null;
    const H = carr.horas === null ? null : carr.horas.get(carga);
    const h = H ?? 1n; // horas-aula em centésimos (hora-aula) ou 1
    const hd = H === null ? 1n : 100n;
    const tabsA = atual.vistas.get(carga).tabs;
    const pctB = BigInt(l.pct);
    const fxs = l.paridade || l.vbCent ? null : fixaSerie(ctx, l.fixaCent);
    const fxp = l.paridade ? fixaSerie(ctx, l.fixaCent) : null;
    // valor por pessoa de cada mês, por cenário (escala 1/DENV de centavo): u = vN + fixa × DENV
    const vNs = [];
    const uDe = (vN) => {
      if (fxp === null) return vN;
      return vN.map((x, m) => x + fxp[m] * DENV);
    };
    let uAtual;
    if (l.paridade) {
      const vN = new Array(n + 1).fill(0n);
      for (let m = 1; m <= n; m++) vN[m] = pctB * tabsA[m][s] * h * (SC / hd);
      vNs[iAt] = vN;
      uAtual = uDe(vN);
    } else {
      let B1n;
      if (l.vbCent) B1n = BigInt(l.vbCent) * 10000n;
      else B1n = pctB * tabsA[1][s] * h + 10000n * hd * (fxs === null ? 0n : fxs[1]);
      const vN = new Array(n + 1).fill(0n);
      const dv = l.vbCent ? 1n : hd;
      for (let m = 1; m <= n; m++) vN[m] = dv === 1n ? B1n * Fs[m] : rdiv(B1n * Fs[m], dv);
      uAtual = vN;
    }
    cens.forEach((cen, idxCen) => {
      const proposta = cen.papel === "proposta";
      let u = uAtual;
      let provFixaSerie = fxp;
      if (proposta && l.paridade && cen.inatAcomp && !cen.fora) {
        const dv = valorProposta(idxCen, s, carga, H);
        const vN = vNs[iAt].slice();
        for (let m = cen.vigT; m <= n; m++) vN[m] = dv[m][1] === 1n ? pctB * dv[m][0] * SC : rdiv(pctB * dv[m][0] * SC, dv[m][1]);
        u = uDe(vN);
        vNs[idxCen] = vN;
      } else if (l.paridade) vNs[idxCen] = vNs[iAt];
      const sd = saida[idxCen];
      const vLinha = sd.valores;
      const vN = l.paridade ? vNs[idxCen] : u;
      for (let m = 1; m <= n; m++) {
        const QP = Q * potBenef(m);
        let prov = rdiv(QP * vN[m], DEN);
        if (provFixaSerie !== null && provFixaSerie[m] !== 0n) prov += rdiv(QP * provFixaSerie[m], SC);
        const pl13 = plano13(ctx, m, 0);
        let d13 = 0n;
        if (pl13 !== null) {
          const num = numerador13(ctx, pl13, QP * u[m], pl13.adv ? Q * pot[m - 1] * u[pl13.iRef] : 0n);
          d13 = num === 0n ? 0n : rdivS(num, DEN13);
        }
        let enc = 0n;
        if (enB !== 0n) enc = rdiv(enB * prov, E8) + (ctx.cfg.enc13 && d13 !== 0n ? rdivS(enB * d13, E8) : 0n);
        const fp = Number(prov);
        const fd = Number(d13);
        const fe = Number(enc);
        if (detalhe !== null && detalhe.linha === j && (detalhe.meses === null || detalhe.meses.has(m))) {
          const idxM = ctx.inat.idx.get(m) ?? 0n;
          detalhe.saida[idxCen].push({
            mes: ctx.meses[m - 1], t: m, tipo: l.tipo, paridade: l.paridade, percentual: `${Math.floor(l.pct / 100)}.${String(l.pct % 100).padStart(2, "0")}`,
            posicaoOrigem: [l.p1, l.p2], cargaHoraria: carga,
            ganhoPendente: l.paridade && proposta && cen.inatAcomp && !cen.fora && m >= cen.vigT ? formatarFracao(pctB * valorProposta(idxCen, s, carga, H)[m][2], 10000n * valorProposta(idxCen, s, carga, H)[m][3], 4) : "0.0000",
            tabela: l.paridade ? (proposta && cen.inatAcomp && m >= cen.vigT ? "proposta" : "atual") : "congelado no mês 1",
            valorBaseInformado: l.vbCent ? l.vbCent : null,
            valorPorBeneficiario: formatarFracao(u[m], DENV, 4), fixa: provFixaSerie === null ? 0 : Number(provFixaSerie[m]),
            indiceDoMes: l.paridade || m === 1 ? "0" : formatarFracao(idxM * 100n, E8, 4), extincaoAnual: formatarFracao((E12 - ctx.inat.rin) * 100n, E12, 4),
            beneficiarios: formatarFracao(QP, SC, 4), provento: fp, decimoTerceiro: fd, encargos: fe, total: fp + fd + fe,
            plano13: pl13 === null ? null : { peso: `${pl13.w12}/12`, primeiraParcela: pl13.par, descontaAntecipacao: pl13.adv, mesDaAntecipacao: pl13.adv ? ctx.meses[pl13.iRef - 1] : null },
          });
        }
        sd.prov[m] += fp;
        sd.d13[m] += fd;
        sd.enc[m] += fe;
        if (vLinha !== null) {
          const o = (j * nExerc + ctx.exDe[m]) * 4;
          vLinha[o] += fp;
          vLinha[o + 1] += fd;
          vLinha[o + 2] += fe;
          vLinha[o + 3] += fp + fd + fe;
        }
      }
    });
  });
  const benef = new Array(n + 1).fill(0n);
  for (let m = 1; m <= n; m++) benef[m] = rdiv(somaQ * pot[m - 1] * ESC_BENEF, SC);
  return { porCen: saida, benef, codigos: linhas.map((l) => l.codigo), quantidades, tipos: linhas.map((l) => l.tipo) };
}

/**
 * Linhas `APOS-` de um cenário (seção 19.3): proventos, 13º e encargos por coorte de origem, por exercício (`valores`, mesma
 * indexação das linhas de ativos, com 4 componentes) e por mês. As linhas somam exatamente o `mensal` de `inativosGerados`.
 */
function linhasDeInativos(ctx, st, idxCen, nExerc) {
  const ls = [...st.linhasApos.values()];
  const n = ctx.n;
  const valores = new Float64Array(ls.length * nExerc * 4);
  const mensal = [];
  ls.forEach((a, l) => {
    const pl = a.pl[idxCen];
    const prov = Array.from(pl.prov.subarray(1));
    const d13 = Array.from(pl.d13.subarray(1));
    const enc = Array.from(pl.enc.subarray(1));
    const tot = prov.map((x, i) => x + d13[i] + enc[i]);
    mensal.push({ proventos: prov, decimo_terceiro: d13, encargos: enc, total: tot });
    for (let t = 1; t <= n; t++) {
      const o = (l * nExerc + ctx.exDe[t]) * 4;
      valores[o] += prov[t - 1];
      valores[o + 1] += d13[t - 1];
      valores[o + 2] += enc[t - 1];
      valores[o + 3] += tot[t - 1];
    }
  });
  const r = {
    n: ls.length, codigos: ls.map((a) => a.codigo), quantidades: ls.map((a) => (a.proj ? 0 : a.pessoas)), componentes: 4,
    nomesComponentes: ["proventos", "decimo_terceiro", "encargos", "total"], exercicios: nExerc, valores, mensal, origens: ls.map((a) => a.origens.slice()),
  };
  const proj = ls.flatMap((a, l) => (a.proj ? [l] : []));
  if (proj.length > 0) r.projetadas = proj;
  return r;
}

/** Linha `APOS-<coorte>` (ou `APOS-ING-<coorte>`, dos ingressantes projetados) que recebe os proventos da linha de origem; cria na primeira vez. */
function alvoLinhaApos(st, linha, idx, carr) {
  if (!st.linhasApos) return null;
  const coorte = linha.coorte ?? COORTE_UNICA;
  const proj = idx < 0;
  const codigo = proj ? `APOS-ING-${coorte}` : `APOS-${coorte}`;
  let a = st.linhasApos.get(codigo);
  if (!a) {
    a = { codigo, proj, origens: [], pessoas: 0, pl: carr.cenarios.map(() => ({ prov: new Float64Array(st.nInat + 1), d13: new Float64Array(st.nInat + 1), enc: new Float64Array(st.nInat + 1) })) };
    st.linhasApos.set(codigo, a);
  }
  return a;
}

/** Evento `populacao.provento` do mês (só no rastreio): a conta do provento da linha, com o 13º e os encargos do mesmo mês. */
function eventoProvento(rastro, ctx, cen, regra, m, prov, d13, enc) {
  const tx = (v) => ({ u: "texto", v: String(v) });
  const ct = (v) => ({ u: "centavos", v: Number(v) });
  const idx = regra.paridade ? 0n : (ctx.inat.idx.get(m) ?? 0n);
  rastro.eventoDoMes(cen.ordem, m, "populacao.provento", ctx.meses[m - 1], [
    ["paridade", tx(regra.paridade ? "sim" : "não")], ["percentual_provento", { u: "percentual", v: formatarFracao(regra.pp * 100n, E8, 4) }],
    ["extincao_anual", { u: "percentual", v: formatarFracao((E12 - ctx.inat.rin) * 100n, E12, 4) }],
    ["fonte_do_valor", tx(regra.paridade ? "tabela do mês, com paridade" : "valor congelado na aposentadoria, corrigido pelo índice")],
    ["indice_do_mes", { u: "percentual", v: formatarFracao(idx * 100n, E8, 4) }],
    ["decimo_terceiro", ct(d13)], ["encargos", ct(enc)],
  ], ct(prov));
}

/** Provento por pessoa no mês da aposentadoria, na escala `SC` (sem paridade: valor que fica congelado). */
function S0(regra, Ns, Dd, pd, pn, fxa) {
  return rdiv(regra.pp * (Ns * (pd + pn) * SC + fxa * SC * Dd * pd), E8 * Dd * pd);
}

/**
 * Soma o δ de uma linha (buffers `b`) ao δ mensal do cenário (`aD`, por componente) e, se houver, ao δ da linha por exercício e
 * componente (`v`, mesma indexação de `linhas.valores`). O δ do total é a soma dos cinco componentes (o total não arredonda).
 */
function acumularDelta(b, aD, v, base, exDe, n, K) {
  for (let t = 1; t <= n; t++) {
    const i = t - 1;
    const dv = b.dv[t];
    const dp = b.dp[t];
    const dd = b.dd[t];
    const df = b.df[t];
    const de = b.de[t];
    const dt = dv + dp + dd + df + de;
    aD.vencimento[i] += dv;
    aD.parcelas[i] += dp;
    aD.decimo_terceiro[i] += dd;
    aD.terco_ferias[i] += df;
    aD.encargos[i] += de;
    aD.total[i] += dt;
    if (v !== null) {
      const o = base + exDe[t] * K;
      v[o] += dv;
      v[o + 1] += dp;
      v[o + 2] += dd;
      v[o + 3] += df;
      v[o + 4] += de;
      v[o + 5] += dt;
    }
  }
}

/** Valores guardados em `linhas` para uma carreira e um cenário: linhas x exercícios x componentes. */
function valoresDeLinhas(ctx, carr, nCenarios) {
  return carr.json.base.linhas.length * ctx.exercicios.length * COMPONENTES.length * nCenarios;
}

/** Total de valores de `linhas` do estudo, calculado antes de alocar qualquer arranjo (ADR 0003, seção 5.2). */
export function estimarValoresLinhas(estudo) {
  const h = horizonte(estudo);
  const exercicios = h.E0 + estudo.estudo.exercicios - Math.floor((h.P + 1) / 12);
  let total = 0;
  for (const c of estudo.carreiras) total += c.base.linhas.length * exercicios * COMPONENTES.length * c.cenarios.length;
  return total;
}

const NOMES_AVISO = {
  PRIMEIRO_MAIOR_SEM_DESTINO: (cen, mes) => `Cenário ${cen.nome}, ${mes}: nenhuma posição do outro eixo tem valor maior; o servidor vai para o último rótulo.`,
  ENQUADRAMENTO_SEM_DESTINO: (cen, mes) => `Cenário ${cen.nome}, ${mes}: no enquadramento, nenhuma célula da proposta tem valor igual ou maior para alguma posição; ela vai para a última célula.`,
  ENQUADRAMENTO_REDUZ_VALOR: (cen, mes) => `Cenário ${cen.nome}, ${mes}: o enquadramento leva ao menos uma posição a um valor menor que o atual.`,
  ESTAGIO_ENCERRADO_NO_ENQUADRAMENTO: (cen, mes) => `Cenário ${cen.nome}, ${mes}: a proposta não tem estágio probatório; para quem ainda estava em estágio ele termina no enquadramento, sem efeito.`,
  CANDIDATOS_DESCARTADOS_NA_VIGENCIA: (cen, mes) => `Cenário ${cen.nome}, ${mes}: a proposta não tem cota na trilha; quem aguardava vaga no cenário atual sai da fila e fica na posição de origem.`,
  VPNI_ENCERRADA_NO_ENQUADRAMENTO: (cen, mes) => `Cenário ${cen.nome}, ${mes}: a proposta não tem VPNI cadastrada; a VPNI da base termina no enquadramento.`,
  GANHO_TOPO_PERDIDO_NO_ENQUADRAMENTO: (cen, mes) => `Cenário ${cen.nome}, ${mes}: no enquadramento, os ganhos depois do topo de quem sai do topo (ou de uma proposta sem o ganho) deixam de contar.`,
};

/**
 * Calcula o estudo (JSON v1) e devolve o `Resultado` (visão geral, seção 5.3, com `linhas` no lugar de `porLinha`: ADR 0003,
 * seção 5.2). Dinheiro em centavos inteiros. Lança `ErroMotor` (com `.erros`) se o estudo for inválido ou o resultado passar
 * de Number.MAX_SAFE_INTEGER.
 * `opcoes.tetoValores`: troca o teto (ajuste e testes; o worker não repassa). `opcoes.linhas`: `false` desliga o valor de cada linha por exercício e componente; sem a opção, ele sai sempre que o total
 * couber no teto `LIMITES.valoresLinhas` (contado antes de alocar); acima do teto, `linhas` vem `null` com
 * `linhasMotivo: "ACIMA_DO_TETO"`. `opcoes.rastro`: rastreador (só testes: prova que o rastreio não muda números).
 * `opcoes.delta: true` (ADR 0003, Emenda 2): cada cenário traz `delta = {unidade, mensal, linhas}`, a diferença de arredondamento
 * (δ = arredondado − exato) em nanoreais inteiros, por componente e mês e, onde há `linhas`, por linha, exercício e componente. Sem a
 * opção o cálculo é o mesmo de antes (nenhum campo novo, nenhum custo).
 * `aoProgresso({feitas, total})` a cada 1% das linhas.
 */
export function calcular(estudo, opcoes = {}, aoProgresso) {
  const val = validarEstudo(estudo, { paraCalculo: true });
  if (!val.ok) throw new ErroMotor(val.erros);
  return calcularCompilado(estudo, compilar(estudo), opcoes ?? {}, aoProgresso);
}

function calcularCompilado(estudo, ctx, opcoes, aoProgresso) {
  cotaAtiva = { ctx, f: new Map(), medir: null };
  limiteEstados = Number.isSafeInteger(opcoes.limiteEstados) && opcoes.limiteEstados > 0 ? opcoes.limiteEstados : LIMITES.estadosLinha;
  try {
    return calcularCompilado2(estudo, ctx, opcoes, aoProgresso);
  } finally {
    cotaAtiva = null;
    limiteEstados = LIMITES.estadosLinha;
  }
}

/** Fluxo de pessoas da carreira e janelas das cotas; guarda em `st.popInfo` (também usado pela memória de cálculo). */
function prepararCarreira(ctx, carr, st) {
  let fluxo = null;
  if (carr.pop !== null && (carr.pop.apos || carr.pop.ing)) {
    const pre = carr.json.base.linhas.map((cels) => {
      const ma = colunaDe(st, cels, "meses_ate_aposentadoria", null);
      const coorte = carr.pop.temCoortes ? colunaDe(st, cels, "coorte", COORTE_UNICA) : COORTE_UNICA;
      const reg = regraAposentadoria(ctx, carr.pop, coorte, ma === null ? null : Number(ma));
      return { q: colunaDe(st, cels, "quantidade", 1), fat: reg ? reg.fat : null };
    });
    fluxo = fluxoPopulacao(ctx, carr.pop, pre);
  }
  let cotasLog = null;
  if (carr.cenarios.some((c) => c.cota !== null)) {
    const itens = carr.json.base.linhas.flatMap((cels, i) => processarLinha(ctx, carr, st, cels, i, null, true));
    if (fluxo !== null && carr.pop.ing) for (const lote of fluxo.lotes) for (const g of carr.pop.ing.grupos) itens.push(...linhaNascida(ctx, carr, lote, g));
    cotasLog = calcularCotas(ctx, carr, itens);
  }
  st.popInfo = { fluxo, cotasLog };
  if (carr.pop !== null && carr.pop.apos && carr.pop.apos.regime === "rpps") {
    st.acInat = carr.cenarios.map(() => ({ prov: new Float64Array(ctx.n + 1), d13: new Float64Array(ctx.n + 1), enc: new Float64Array(ctx.n + 1) }));
    st.linhasApos = new Map(); // `APOS-<coorte>`: proventos por coorte de origem (a soma das linhas é o mensal de `inativosGerados`)
    st.nInat = ctx.n;
  }
}

function calcularCompilado2(estudo, ctx, opcoes, aoProgresso) {
  const n = ctx.n;
  const rastro = opcoes.rastro ?? null;
  const comDelta = opcoes.delta === true;
  const soCarreira = typeof opcoes.soCarreira === "string" ? opcoes.soCarreira : null;
  const soCenario = typeof opcoes.soCenario === "string" ? opcoes.soCenario : null;
  const carreiras = soCarreira === null ? ctx.carreiras : ctx.carreiras.filter((c) => c.id === soCarreira);
  const nExerc = ctx.exercicios.length;
  const K = COMPONENTES.length;
  // teto de `linhas`, antes de alocar
  let valoresNecessarios = 0;
  for (const carr of carreiras) {
    valoresNecessarios += valoresDeLinhas(ctx, carr, soCenario === null ? carr.cenarios.length : carr.cenarios.filter((c) => c.id === soCenario).length);
  }
  let linhasMotivo = null;
  if (opcoes.linhas === false) linhasMotivo = "DESLIGADO";
  else if (valoresNecessarios > (Number.isSafeInteger(opcoes.tetoValores) ? opcoes.tetoValores : LIMITES.valoresLinhas)) linhasMotivo = "ACIMA_DO_TETO";
  const totalLinhas = carreiras.reduce((s, c) => s + c.json.base.linhas.length, 0);
  const passo = Math.max(1, Math.floor(totalLinhas / 100));
  let feitas = 0;
  const avisosMap = new Map();
  const registrarAvisos = (carr, lista) => {
    for (const a of lista) {
      const chave = `${a.codigo}|${carr.ordem}|${a.cen.ordem}|${a.t}`;
      if (avisosMap.has(chave)) continue;
      const mes = textoMes(ctx.P + a.t);
      avisosMap.set(chave, {
        ordem: [carr.ordem, a.cen.ordem, a.t, a.codigo],
        aviso: { codigo: a.codigo, mensagem: a.mensagem ?? NOMES_AVISO[a.codigo](a.cen, mes), carreiraId: carr.id, cenarioId: a.cen.id, mes },
      });
    }
  };
  const exDe = ctx.exDe;
  const resCarreiras = [];
  for (const carr of carreiras) {
    const cenarios = carr.cenarios;
    const acc = cenarios.map(() => {
      const m = {};
      for (const c of COMPONENTES) m[c] = new Float64Array(n);
      return m;
    });
    const st = novoEstadoCarreira(ctx, carr, comDelta);
    // etapa 6: fluxo de pessoas (aposentadorias e ingressos) e rateio das cotas
    montarCarreira(ctx, carr);
    prepararCarreira(ctx, carr, st);
    const fluxo = st.popInfo.fluxo;
    const cotasLog = st.popInfo.cotasLog;
    // linhas sintéticas dos ingressantes (uma por coorte e ano de ingresso, código `ING-<coorte>-<ano>`): não são pessoas da base,
    // entram em `linhas` para a soma das linhas fechar o total da carreira (a proteção de grupos pequenos não as conta)
    const nBase = carr.json.base.linhas.length;
    const sint = new Map();
    if (fluxo !== null) {
      for (const lote of fluxo.lotes) {
        const chave = `ING-${lote.coorte}-${Math.floor((ctx.P + lote.t0) / 12)}`;
        if (!sint.has(chave)) sint.set(chave, nBase + sint.size);
      }
    }
    const nL = nBase + sint.size;
    // um arranjo por cenário: índice ((linha x E) + exercício) x K + componente
    const lv = cenarios.map((cen) => (linhasMotivo === null && (soCenario === null || cen.id === soCenario) ? new Float64Array(nL * nExerc * K) : null));
    // δ (opcional): por cenário, o mensal por componente e, onde há `linhas`, o δ de cada linha por exercício e componente
    const accD = comDelta ? cenarios.map(() => Object.fromEntries(COMPONENTES.map((c) => [c, new Float64Array(n)]))) : null;
    const lvD = comDelta ? lv.map((v) => (v === null ? null : new Int32Array(nL * nExerc * K))) : null;
    const codigos = [];
    const quantidades = [];
    registrarAvisos(carr, carr.avisosFixos); // premissas e avisos da carreira (suspensões, mecanismo inativo)
    let qCarreira = 0;
    let li = 0;
    for (const cels of carr.json.base.linhas) {
      const base = li * nExerc * K;
      // soma o que a execução da linha (ou da sub-linha, #18) deixou nos buffers do estado
      const acumularLinha = (linhaX) => {
        if (st.novaEntrada) registrarAvisos(carr, st.novaEntrada.avisos);
        for (let idx = 0; idx < cenarios.length; idx++) {
          const b = st.bufDe[idx];
          const a = acc[idx];
          const v = lv[idx];
          if (v === null) {
            for (let t = 1; t <= n; t++) {
              const i = t - 1;
              a.vencimento[i] += b.venc[t];
              a.parcelas[i] += b.parc[t];
              a.decimo_terceiro[i] += b.d13[t];
              a.terco_ferias[i] += b.fer[t];
              a.encargos[i] += b.enc[t];
              a.total[i] += b.total[t];
            }
          } else {
            // os mesmos valores que formam o total do mês também entram no valor da linha por exercício e componente
            for (let t = 1; t <= n; t++) {
              const i = t - 1;
              const venc = b.venc[t];
              const parc = b.parc[t];
              const d13 = b.d13[t];
              const fer = b.fer[t];
              const enc = b.enc[t];
              const tot = b.total[t];
              a.vencimento[i] += venc;
              a.parcelas[i] += parc;
              a.decimo_terceiro[i] += d13;
              a.terco_ferias[i] += fer;
              a.encargos[i] += enc;
              a.total[i] += tot;
              const o = base + exDe[t] * K;
              v[o] += venc;
              v[o + 1] += parc;
              v[o + 2] += d13;
              v[o + 3] += fer;
              v[o + 4] += enc;
              v[o + 5] += tot;
            }
          }
          if (v !== null) {
            for (let o = base; o < base + nExerc * K; o++) if (v[o] > MAXS || v[o] < -MAXS) throw falhaGrande(linhaX.codigo);
          }
          if (comDelta) acumularDelta(b, accD[idx], lvD[idx], base, exDe, n, K);
        }
      };
      const linha = processarLinha(ctx, carr, st, cels, li, rastro, false, carr.subs !== null ? acumularLinha : null);
      qCarreira += linha.q;
      codigos.push(linha.codigo);
      quantidades.push(linha.q);
      if (carr.subs === null) acumularLinha(linha);
      li++;
      feitas++;
      if (aoProgresso && (feitas % passo === 0 || feitas === totalLinhas)) aoProgresso({ feitas, total: totalLinhas });
    }
    // ingressantes (etapa 6): uma linha nascida por lote e grupo; entram só nos totais do cenário (não são linhas da base)
    if (fluxo !== null) {
      for (const lote of fluxo.lotes) {
        for (const g of carr.pop.ing.grupos) {
          for (const { linha, ini, chave } of linhaNascida(ctx, carr, lote, g)) {
            for (const b of [st.bufA, ...st.bufP]) zerarBuffers(b);
            executarLinha(ctx, carr, st, linha, ini, chave, null, -1);
            if (st.novaEntrada) registrarAvisos(carr, st.novaEntrada.avisos);
            const baseSint = sint.get(`ING-${lote.coorte}-${Math.floor((ctx.P + lote.t0) / 12)}`) * nExerc * K;
            cenarios.forEach((cen, idx) => {
              const b = st.bufDe[idx];
              const a = acc[idx];
              const v = lv[idx];
              for (let t = 1; t <= n; t++) {
                const i = t - 1;
                a.vencimento[i] += b.venc[t];
                a.parcelas[i] += b.parc[t];
                a.decimo_terceiro[i] += b.d13[t];
                a.terco_ferias[i] += b.fer[t];
                a.encargos[i] += b.enc[t];
                a.total[i] += b.total[t];
                if (v !== null) {
                  const o = baseSint + exDe[t] * K;
                  v[o] += b.venc[t];
                  v[o + 1] += b.parc[t];
                  v[o + 2] += b.d13[t];
                  v[o + 3] += b.fer[t];
                  v[o + 4] += b.enc[t];
                  v[o + 5] += b.total[t];
                }
              }
              if (comDelta) acumularDelta(b, accD[idx], lvD[idx], baseSint, exDe, n, K);
            });
          }
        }
      }
    }
    for (const chave of sint.keys()) {
      codigos.push(chave);
      quantidades.push(0);
    }
    // servidores esperados: a taxa de saída é a mesma em todas as linhas e cenários, então basta a soma das quantidades
    const servidoresTxt = [];
    const servidoresPrec = [];
    for (let t = 1; t <= n; t++) {
      const x = fluxo !== null ? fluxo.ativos[t] : BigInt(qCarreira) * ctx.R[t];
      servidoresPrec.push(x.toString());
      servidoresTxt.push(formatarFracao(x, ctx.escala, 4));
    }
    const inatBase = carr.inatBase.length > 0 ? calcularInativosBase(ctx, carr, lv.map((x) => x !== null), nExerc) : null;
    const cenRes = cenarios.map((cen, idx) => {
      const mensal = {};
      for (const c of COMPONENTES) {
        const arr = Array.from(acc[idx][c]);
        for (const x of arr) if (x > MAXS || x < -MAXS) throw falhaGrande(c);
        mensal[c] = arr;
      }
      const r = {
        id: cen.id, nome: cen.nome, papel: cen.papel, inicioVigencia: cen.inicioVigencia, mensal,
        servidoresEsperados: servidoresTxt, servidoresPrecisos: servidoresPrec,
      };
      if (cotasLog !== null && cotasLog.has(cen.ordem)) r.cotas = cotasLog.get(cen.ordem);
      let estGerados = null;
      if (fluxo !== null) {
        const f4 = (arr) => arr.slice(1).map((x) => formatarFracao(x, ctx.escala, 4));
        r.populacao = { ativos: f4(fluxo.ativos), aposentados: f4(fluxo.ret), ingressantes: f4(fluxo.ingTot), inativosGerados: [] };
        if (st.acInat) {
          const ac = st.acInat[idx];
          const arr = (v) => Array.from(v.subarray(1));
          const prov = arr(ac.prov);
          const d13 = arr(ac.d13);
          const enc = arr(ac.enc);
          const tot = prov.map((x, i) => x + d13[i] + enc[i]);
          r.inativosGerados = { mensal: { proventos: prov, decimo_terceiro: d13, encargos: enc, total: tot }, linhas: null };
          if (lv[idx] !== null) r.inativosGerados.linhas = linhasDeInativos(ctx, st, idx, nExerc);
          else r.inativosGerados.linhasMotivo = linhasMotivo ?? "NAO_PEDIDO";
          r.totalComInativos = r.mensal.total.map((x, i) => x + tot[i]);
          // estoque de aposentados gerados no mês (aposentados do mês e dos anteriores, com a extinção dos benefícios)
          let est = 0n;
          const out = [];
          const estPrec = [];
          const pot = potenciasExtincao(ctx);
          void pot;
          for (let t = 1; t <= n; t++) {
            est = rdiv(est * ctx.inat.rin, E12) + (t === 0 ? 0n : fluxo.ret[t]);
            out.push(formatarFracao(est, ctx.escala, 4));
            estPrec.push(est);
          }
          r.populacao.inativosGerados = out;
          estGerados = estPrec;
        }
      }
      if (inatBase !== null || r.inativosGerados) montarInativos(ctx, r, inatBase, idx, lv[idx] !== null, linhasMotivo, nExerc, estGerados, n);
      if (comDelta) r.delta = { unidade: UNIDADE_DELTA, mensal: Object.fromEntries(COMPONENTES.map((c) => [c, Array.from(accD[idx][c])])), linhas: lvD[idx] };
      if (lv[idx] !== null) {
        r.linhas = { n: nL, codigos, quantidades, exercicios: nExerc, componentes: K, valores: lv[idx] };
        if (sint.size > 0) r.linhas.projetadas = [...sint.values()]; // índices das linhas sintéticas de ingressantes (fora da contagem de pessoas reais)
      }
      else {
        r.linhas = null;
        r.linhasMotivo = linhasMotivo ?? "NAO_PEDIDO";
      }
      return r;
    });
    resCarreiras.push({ id: carr.id, nome: carr.nome, cenarios: cenRes });
    liberarCarreira(ctx, carr);
  }
  const avisos = [...avisosMap.values()]
    .sort((x, y) => x.ordem[0] - y.ordem[0] || x.ordem[1] - y.ordem[1] || x.ordem[2] - y.ordem[2] || (x.ordem[3] < y.ordem[3] ? -1 : 1))
    .map((v) => v.aviso);
  const resFinal = {
    versaoEspecificacao: VERSAO_ESPECIFICACAO,
    tipoDados: estudo.tipo_dados,
    mesPosicao: estudo.estudo.mes_posicao,
    meses: ctx.meses,
    exercicios: ctx.exercicios.map((e) => ({ ...e })),
    componentes: COMPONENTES.slice(),
    escalaServidores: ctx.escala.toString(),
    ...(resCarreiras.some((c) => c.cenarios.some((x) => x.inativos)) ? { inativos: { modo: ctx.inat.modo, escalaBeneficiarios: ESC_BENEF.toString() } } : {}),
    carreiras: resCarreiras,
    avisos,
  };
  // etapa 7: LRF por quadrimestre e calendário (só com o bloco no estudo; só com todas as carreiras calculadas)
  if (soCarreira === null && (estudo.estudo.lrf || estudo.estudo.calendario)) Object.assign(resFinal, verificarLrf(estudo, resFinal));
  return resFinal;
}

/**
 * Detalhe de uma carreira e de um cenário (opção A do ADR 0003, seção 5.2): usado quando o estudo passa do teto de `linhas`
 * ou com `{linhas: false}`. Calcula só a carreira pedida e guarda o valor de cada linha só para o cenário pedido.
 * Retorna `{carreiraId, cenarioId, meses, exercicios, componentes, linhas}`; com `opcoes.delta: true`, também `deltaLinhas` (δ de cada
 * linha, mesma indexação de `linhas.valores`, Int32Array de nanoreais).
 */
export function detalharCarreira(estudo, carreiraId, cenarioId, aoProgresso, opcoes = {}) {
  const val = validarEstudo(estudo, { paraCalculo: true });
  if (!val.ok) throw new ErroMotor(val.erros);
  const ctx = compilar(estudo);
  const carr = typeof carreiraId === "string" ? ctx.carreiras.find((c) => c.id === carreiraId) : undefined;
  const cen = carr && typeof cenarioId === "string" ? carr.cenarios.find((c) => c.id === cenarioId) : undefined;
  if (!carr || !cen) {
    throw new ErroMotor({ codigo: "ALVO_INVALIDO", mensagem: "Carreira ou cenário não encontrado no estudo.", caminho: "" });
  }
  const valores = valoresDeLinhas(ctx, carr, 1);
  if (valores > LIMITES.valoresLinhas) {
    throw new ErroMotor({
      codigo: "DETALHE_GRANDE_DEMAIS",
      mensagem: `O detalhe desta carreira teria ${valores.toLocaleString("pt-BR")} valores, acima do limite de ${LIMITES.valoresLinhas.toLocaleString("pt-BR")}. Reduza o número de linhas ou de exercícios.`,
      caminho: "",
    });
  }
  const comDelta = opcoes !== null && typeof opcoes === "object" && opcoes.delta === true;
  const res = calcularCompilado(estudo, ctx, { soCarreira: carreiraId, soCenario: cenarioId, delta: comDelta }, aoProgresso);
  const c = res.carreiras[0].cenarios.find((x) => x.id === cenarioId);
  const detalhe = { carreiraId, cenarioId, meses: res.meses, exercicios: res.exercicios, componentes: res.componentes, linhas: c.linhas };
  if (comDelta) detalhe.deltaLinhas = c.delta.linhas;
  return detalhe;
}

// ------------------------------------------------------------------------------------------- rastreio (memória de cálculo)

function erroAlvo(mensagem, codigo = "ALVO_INVALIDO") {
  return new ErroMotor({ codigo, mensagem, caminho: "alvos" });
}

/**
 * Rastreio mês a mês, sob demanda, de linhas escolhidas (ADR 0003, seção 6.1, item 4). Executa as mesmas funções do
 * cálculo (`compilar`, `percorrer`, `processarLinha`, `linhaCenario`) com um rastreador ligado e devolve a `Memoria`
 * (envelope com nós). `alvos = [{carreiraId, linha}]`, `linha` = índice na base da carreira; no máximo
 * `LIMITES.alvosRastreio`. `opcoes.derivados`: ausente ou vazio (a fase global só existe a partir da etapa 6).
 * `opcoes.k`: se informado (inteiro >= 2), recusa alvo que esteja em grupo protegido (`LINHA_PROTEGIDA`).
 * `alvos[].meses` (até 60) são os meses com os passos; `alvos[].mesesExtras` (até 6, especificação 9.2) acrescenta os que o usuário marcou.
 * Tetos: alvos e uma estimativa de nós, antes de alocar; e a contagem rígida de nós durante o rastreio (`MEMORIA_GRANDE_DEMAIS`).
 */
export function rastrearLinhas(estudo, alvos, opcoes = {}) {
  const val = validarEstudo(estudo, { paraCalculo: true });
  if (!val.ok) throw new ErroMotor(val.erros);
  const opc = opcoes ?? {};
  if (opc.derivados !== undefined && opc.derivados !== null && !(typeof opc.derivados === "object" && !Array.isArray(opc.derivados) && Object.keys(opc.derivados).length === 0)) {
    throw erroAlvo("Os valores derivados de outras linhas ainda não são aceitos nesta versão.", "DERIVADOS_INVALIDOS");
  }
  const k = opc.k === undefined || opc.k === null ? null : opc.k;
  if (k !== null && !(Number.isSafeInteger(k) && k >= 2)) throw erroAlvo("O limiar de grupos pequenos (k) deve ser um inteiro a partir de 2.", "ALVO_INVALIDO");
  if (!Array.isArray(alvos) || alvos.length === 0) throw erroAlvo("Informe ao menos uma linha para rastrear.");
  if (alvos.length > LIMITES.alvosRastreio) {
    throw erroAlvo(`O pedido tem ${alvos.length} linhas; o máximo é ${LIMITES.alvosRastreio}. Escolha menos linhas.`, "ALVOS_DEMAIS");
  }
  const ctx = compilar(estudo);
  const porId = new Map(ctx.carreiras.map((c) => [c.id, c]));
  const indiceDoMes = new Map(ctx.meses.map((m, i) => [m, i + 1]));
  const vistos = new Set();
  const lista = [];
  let nosPrevistos = 0;
  for (const a of alvos) {
    if (a === null || typeof a !== "object" || Array.isArray(a) || typeof a.carreiraId !== "string" || !Number.isSafeInteger(a.linha)) {
      throw erroAlvo("Cada linha pedida deve ter carreiraId (texto) e linha (número inteiro).");
    }
    const carr = porId.get(a.carreiraId);
    if (!carr || a.linha < 0 || a.linha >= carr.json.base.linhas.length) throw erroAlvo("Carreira ou linha inexistente no estudo.");
    const chave = `${carr.ordem}|${a.linha}`;
    if (vistos.has(chave)) throw erroAlvo("A mesma linha foi pedida mais de uma vez.");
    vistos.add(chave);
    // `meses`: meses com o detalhe dos passos; sem a lista, todos os meses (os outros só trazem total e componentes)
    let conjunto = null;
    if (a.meses !== undefined && a.meses !== null) {
      if (!Array.isArray(a.meses) || a.meses.length > LIMITES.mesesDetalhe) throw erroAlvo(`A lista de meses deve ter até ${LIMITES.mesesDetalhe} meses.`);
      conjunto = new Set();
      for (const m of a.meses) {
        const t = typeof m === "string" ? indiceDoMes.get(m) : undefined;
        if (t === undefined) throw erroAlvo("Mês fora do horizonte do estudo.");
        conjunto.add(t);
      }
    }
    // `mesesExtras`: meses a mais que o usuário marcou para a linha (até 6, especificação 9.2); somam-se aos de `meses`
    if (a.mesesExtras !== undefined && a.mesesExtras !== null) {
      if (!Array.isArray(a.mesesExtras) || a.mesesExtras.length > LIMITES.mesesExtrasLinha) throw erroAlvo(`Os meses extras de uma linha são no máximo ${LIMITES.mesesExtrasLinha}.`);
      if (conjunto === null) throw erroAlvo("Os meses extras exigem a lista de meses da linha.");
      for (const m of a.mesesExtras) {
        const t = typeof m === "string" ? indiceDoMes.get(m) : undefined;
        if (t === undefined) throw erroAlvo("Mês fora do horizonte do estudo.");
        conjunto.add(t);
      }
      if (conjunto.size > LIMITES.mesesDetalhe) throw erroAlvo(`A lista de meses deve ter até ${LIMITES.mesesDetalhe} meses.`);
    }
    lista.push({ carr, linha: a.linha, conjunto });
    const cs = carr.cenarios.length;
    const detalhe = conjunto === null ? ctx.n : conjunto.size;
    nosPrevistos += cs * (detalhe * LIMITES.nosPorPonto + (ctx.n - detalhe) * LIMITES.nosPontoResumo + ctx.exercicios.length + 1);
  }
  const tetoNos = Number.isSafeInteger(opc.tetoNos) ? opc.tetoNos : LIMITES.nosMemoria;
  if (nosPrevistos > tetoNos) {
    throw new ErroMotor({
      codigo: "MEMORIA_GRANDE_DEMAIS",
      mensagem: `O pedido geraria cerca de ${nosPrevistos.toLocaleString("pt-BR")} passos de cálculo, acima do limite de ${tetoNos.toLocaleString("pt-BR")}. Escolha menos linhas ou peça o detalhe só de alguns meses.`,
      caminho: "alvos",
    });
  }
  if (k !== null) {
    for (const { carr, linha } of lista) {
      const q = carr.json.base.linhas.map((cels) => {
        const i = carr.json.base.colunas.indexOf("quantidade");
        const v = i < 0 ? 1 : cels[i];
        return v === null || v === "" ? 1 : v;
      });
      const prot = protegerLinhas({ quantidades: q }, k);
      if (!prot.visiveis.includes(linha)) {
        throw erroAlvo("Esta linha pertence a um grupo pequeno e não pode ser detalhada.", "LINHA_PROTEGIDA");
      }
    }
  }
  const tetoReal = Number.isSafeInteger(opc.tetoNosReal) ? opc.tetoNosReal : tetoNos; // `tetoNosReal`: só testes (a contagem rígida abaixo da estimativa)
  const rastro = criarRastreador({ ctx, guardar: true, teto: tetoReal });
  const estados = new Map();
  const ultimoAlvo = new Map(lista.map((x, i) => [x.carr, i])); // depois dele a carreira não volta: as tabelas são soltas (M2)
  for (const [i, { carr, linha, conjunto }] of lista.entries()) {
    let st = estados.get(carr.ordem);
    if (!st) {
      st = novoEstadoCarreira(ctx, carr, true); // o rastreio sempre leva o δ de cada mês
      estados.set(carr.ordem, st);
      cotaAtiva = { ctx, f: cotaAtiva?.f ?? new Map(), medir: null };
      montarCarreira(ctx, carr);
      prepararCarreira(ctx, carr, st);
    }
    rastro.definirMeses(conjunto);
    processarLinha(ctx, carr, st, carr.json.base.linhas[linha], linha, rastro);
    if (ultimoAlvo.get(carr) === i) {
      estados.delete(carr.ordem);
      liberarCarreira(ctx, carr);
    }
  }
  cotaAtiva = null;
  return rastro.memoria();
}

// ------------------------------------------------------------------------------------------- evolução individual (F2)

function posicaoModal(st, cen) {
  let massa = st.massa;
  if (cen.B !== 0) {
    // estados do ganho depois do topo e da VPNI: o peso de cada posição é a soma dos seus estados
    massa = new Map();
    for (const [chave, w] of st.massa) somar(massa, cen.topo === null ? chave % cen.B : (chave % cen.B) % cen.topo.S, w);
  }
  let melhor = -1;
  let pesoMelhor = -1n;
  for (const [s, w] of massa) {
    if (w > pesoMelhor || (w === pesoMelhor && s < melhor)) {
      melhor = s;
      pesoMelhor = w;
    }
  }
  return melhor;
}

function rotulosDe(cen, s) {
  const i = Math.floor(s / cen.n2);
  return { eixo1: cen.rot1[i], eixo2: cen.rot2[s - i * cen.n2] };
}

/**
 * Evolução de um servidor (Q = 1) num cenário, por `nMeses` meses a partir de `mes_posicao + 1` (visão geral, seção 5.4).
 * `entrada`: { posicao: {eixo1, eixo2}, meses_cumpridos: {eixo1, eixo2} (opcional, padrão 0) }.
 * Valor esperado = vencimento da tabela (centavos); com êxito de 100% a distribuição tem um estado por mês.
 * Numa proposta, o servidor percorre o cenário atual até a vigência, é enquadrado e segue pelas regras da proposta.
 */
export function evolucaoIndividual(estudo, carreiraId, cenarioId, entrada, nMeses) {
  const val = validarEstudo(estudo);
  if (!val.ok) throw new ErroMotor(val.erros);
  if (!Number.isSafeInteger(nMeses) || nMeses < 1 || nMeses > LIMITES.mesesHorizonte) {
    throw new ErroMotor({ codigo: "HORIZONTE_INVALIDO", mensagem: `O horizonte da evolução deve ter de 1 a ${LIMITES.mesesHorizonte} meses.`, caminho: "" });
  }
  const ctx = compilar(estudo, nMeses);
  const carr = ctx.carreiras.find((c) => c.id === carreiraId);
  const cenAlvo = carr ? carr.cenarios.find((c) => c.id === cenarioId) : null;
  if (!carr || !cenAlvo) {
    throw new ErroMotor({ codigo: "CAMPO_AUSENTE", mensagem: "Carreira ou cenário não encontrado no estudo.", caminho: "" });
  }
  montarCarreira(ctx, carr);
  const atual = carr.atual;
  const pos = entrada && entrada.posicao ? entrada.posicao : {};
  const i0 = typeof pos.eixo1 === "string" ? atual.idx1.get(pos.eixo1) : undefined;
  const j0 = typeof pos.eixo2 === "string" ? atual.idx2.get(pos.eixo2) : undefined;
  if (i0 === undefined || j0 === undefined) {
    throw new ErroMotor({ codigo: "POSICAO_INEXISTENTE", mensagem: "A posição escolhida não existe no cenário atual da carreira.", caminho: "" });
  }
  // meses cumpridos: por eixo (`eixo1`, `eixo2`; valem para a trilha única do eixo) ou por id de trilha (#19)
  const mc = entrada && entrada.meses_cumpridos ? entrada.meses_cumpridos : {};
  const cont = atual.trilhas.map((tr) => {
    const doId = Object.hasOwn(mc, tr.id) ? mc[tr.id] : undefined;
    const sozinha = atual.trilhas.filter((o) => o.eixo === tr.eixo).length === 1;
    const x = doId ?? (sozinha ? mc[`eixo${tr.eixo + 1}`] : undefined) ?? 0;
    if (!Number.isSafeInteger(x) || x < 0 || x > tr.ciclo) {
      throw new ErroMotor({
        codigo: "CONTADOR_ACIMA_DO_CICLO",
        mensagem: `Os meses cumpridos da trilha ${tr.id} (eixo ${tr.eixo + 1}) devem ir de 0 até o ciclo da trilha (${tr.ciclo}).`,
        caminho: "",
      });
    }
    return x;
  });
  for (let e = 0; e < 2; e++) {
    const x = mc[`eixo${e + 1}`] ?? 0;
    if (!atual.trilhas.some((tr) => tr.eixo === e) && x !== 0) {
      throw new ErroMotor({ codigo: "CONTADOR_ACIMA_DO_CICLO", mensagem: `O eixo ${e + 1} não tem trilha: os meses cumpridos devem ser 0.`, caminho: "" });
    }
  }
  const proposta = cenAlvo.papel === "proposta" && !cenAlvo.fora ? cenAlvo : null;
  // campos opcionais da v2 (etapa 2): carga horária, estágio, primeiro período e ganhos no topo
  const e2 = entrada ?? {};
  const inteiroOpc = (x, nome) => {
    if (x === undefined || x === null) return null;
    if (!Number.isSafeInteger(x) || x < 0) throw new ErroMotor({ codigo: "FORMATO_INVALIDO", mensagem: `${nome}: informe um número inteiro de 0 ou mais.`, caminho: "" });
    return x;
  };
  let carga = null;
  if (carr.temCargas) {
    carga = e2.carga_horaria ?? carr.cargas[0];
    if (!carr.cargas.includes(carga)) {
      throw new ErroMotor({ codigo: "CARGA_HORARIA_INVALIDA", mensagem: `A carga horária ${carga} não é uma das cargas da carreira (${carr.cargas.join(", ")}).`, caminho: "" });
    }
  }
  const pcIni = atual.trilhas.map((tr) => (tr.cicloPrim === null ? null : (e2.primeiro_ciclo?.[tr.id] ?? e2.primeiro_ciclo?.[`eixo${tr.eixo + 1}`]) === true));
  const ini = {
    i0, j0, c: cont, carga, ce: atual.estagio !== null ? inteiroOpc(e2.meses_estagio_cumpridos, "meses_estagio_cumpridos") : null,
    pc: pcIni, k0: atual.topo !== null ? (inteiroOpc(e2.ganhos_topo_recebidos, "ganhos_topo_recebidos") ?? 0) : 0, g0: atual.topo !== null ? (inteiroOpc(e2.meses_topo_cumpridos, "meses_topo_cumpridos") ?? 0) : 0,
  };
  if (ini.ce !== null && ini.ce > atual.estagio.total) {
    throw new ErroMotor({ codigo: "CONTADOR_ACIMA_DO_CICLO", mensagem: `Os meses de estágio cumpridos devem ir de 0 até a duração mais o atraso (${atual.estagio.total}).`, caminho: "" });
  }
  const H = carr.horas === null ? null : carr.horas.get(carga);
  // atraso médio decimal (#18, 22.1.1): moedas das trilhas do cenário atual e do cenário pedido; sem elas, uma trajetória só (formato de sempre)
  const usadas = new Set();
  for (const c of proposta ? [atual, proposta] : [atual]) for (const tr of c.trilhas) if (tr.moedaIdx >= 0) usadas.add(tr.moedaIdx);
  const relevantes = [...usadas].sort((x, y) => x - y);
  if (relevantes.length === 0) return trajetoriaIndividual(ctx, carr, atual, proposta, ini, H, carga, nMeses).saida;
  const subs = subLinhasDe(relevantes.map((i) => carr.moedas[i]));
  const trajs = subs.map((sub) => {
    let mascara = 0;
    relevantes.forEach((mi, b) => { if ((sub.mascara >> b) & 1) mascara |= 1 << mi; });
    const r = comAtrasoDaMascara(carr, mascara, () => trajetoriaIndividual(ctx, carr, atual, proposta, ini, H, carga, nMeses));
    return { sub, mascara, ...r };
  });
  return combinarTrajetorias(ctx, carr, trajs, relevantes, nMeses, (proposta ? [atual, proposta] : [atual]).map((c) => c.id));
}

/** Uma trajetória (um grupo de atraso) da evolução individual; guarda as frações exatas para a média ponderada. */
function trajetoriaIndividual(ctx, carr, atual, proposta, ini, H, carga, nMeses) {
  const st = estadoInicial(atual, ini);
  const run = { tc: st.concl ? 1 : ctx.n + 1 };
  const avisosIgnorados = [];
  const saida = { meses: ctx.meses.slice(), valorEsperado: [], posicaoProvavel: [], distribuicao: [], eventos: [] };
  const fracoes = []; // [NN, DD] exatos de cada mês
  const massas = []; // por mês: [posição de saída (rótulos), massa, D]
  let cen = atual;
  const obs = {
    aoEvento(estado, tr, efeito, c, tabela, t) {
      const { de, para, efeito: ef } = descreverEvento(estado, tr, efeito, c, tabela);
      saida.eventos.push({ mes: ctx.meses[t - 1], trilha: tr.id, de, para, efeito: ef });
    },
    aoEstagio() {},
    aoGanho() {},
    aoSoma() {},
  };
  for (let t = 1; t <= nMeses; t++) {
    if (proposta && t === proposta.vigT) {
      enquadrar(st, atual, proposta, t, avisosIgnorados, atual.vistas.get(carga).tabs[t], proposta.vistas.get(carga).tabs[t]);
      run.tc = st.concl ? 1 : ctx.n + 1;
      cen = proposta;
    }
    const tab = cen.vistas.get(carga).tabs[t];
    eventosDoMes(st, cen, tab, t, avisosIgnorados, obs, run);
    if (cen.topo !== null) ganhoDoMes(st, cen, t, null);
    let N = 0n;
    for (const [chave, w] of st.massa) N += w * (cen.topo === null ? tab[chave] : valorDaChave(cen.topo, tab, chave));
    let NN = H === null ? N : N * H;
    let DD = H === null ? st.D : st.D * 100n;
    const pen = st.gp === 0n ? 0n : pendente(cen, t);
    if (pen !== 0n) {
      NN = NN * E8 - pen * st.gp * (H ?? 1n);
      DD *= E8;
    }
    fracoes.push([NN, DD]);
    const valor = Number(rdiv(NN, DD));
    if (valor > MAXS) throw falhaGrande(ctx.meses[t - 1]);
    saida.valorEsperado.push(valor);
    saida.posicaoProvavel.push(rotulosDe(cen, posicaoModal(st, cen)));
    const porPosicao = new Map();
    for (const [chave, w] of st.massa) somar(porPosicao, cen.B === 0 ? chave : cen.topo === null ? chave % cen.B : (chave % cen.B) % cen.topo.S, w);
    massas.push({ cen, porPosicao, D: st.D });
    const dist = [...porPosicao.keys()].sort((a, b) => a - b).map((s) => ({ ...rotulosDe(cen, s), massa: formatarFracao(porPosicao.get(s), st.D, 4) }));
    saida.distribuicao.push(dist);
    avancarContadores(st, cen, t);
  }
  return { saida, fracoes, massas };
}

/** Média ponderada exata das trajetórias (22.1.1): soma `num × NN / DD` num denominador comum e arredonda uma vez por mês. */
function combinarTrajetorias(ctx, carr, trajs, relevantes, nMeses, idsCenarios) {
  const den = BigInt(trajs[0].sub.den);
  const p0 = trajs[0].saida;
  const valorEsperado = [];
  const posicaoProvavel = [];
  const distribuicao = [];
  for (let m = 0; m < nMeses; m++) {
    let comum = 1n;
    for (const t of trajs) comum *= t.fracoes[m][1];
    let N = 0n;
    for (const t of trajs) N += BigInt(t.sub.num) * t.fracoes[m][0] * (comum / t.fracoes[m][1]);
    const valor = Number(rdiv(N, comum * den));
    if (valor > MAXS) throw falhaGrande(ctx.meses[m]);
    valorEsperado.push(valor);
    // massa ponderada de cada posição do mês (as trajetórias usam o mesmo cenário no mês, então os rótulos são os mesmos)
    let Dc = 1n;
    for (const t of trajs) Dc *= t.massas[m].D;
    const cen = trajs[0].massas[m].cen;
    const pond = new Map();
    for (const t of trajs) for (const [s, w] of t.massas[m].porPosicao) somar(pond, s, BigInt(t.sub.num) * w * (Dc / t.massas[m].D));
    const chaves = [...pond.keys()].sort((a, b) => a - b);
    distribuicao.push(chaves.map((s) => ({ ...rotulosDe(cen, s), massa: formatarFracao(pond.get(s), Dc * den, 4) })));
    let melhor = -1;
    let pm = -1n;
    for (const s of chaves) if (pond.get(s) > pm) { melhor = s; pm = pond.get(s); }
    posicaoProvavel.push(rotulosDe(cen, melhor));
  }
  const media = { valorEsperado, posicaoProvavel, distribuicao };
  const moedas = relevantes.map((i) => carr.moedas[i]);
  const rotulos = rotulosDeMoedas(moedas, idsCenarios); // mesma trilha com atraso diferente no atual e na proposta: um nome por cenário (D6)
  return {
    meses: p0.meses, valorEsperado, posicaoProvavel, distribuicao, eventos: p0.eventos,
    atrasoDecimal: {
      moedas: moedas.map((x, b) => {
        return { trilha: x.trilha, rotulo: rotulos[b], mu: x.mu, a: x.a, f: x.f, texto: `μ = ${atrasoTexto(x.mu)}: ${100 - x.f}% com ${x.a} e ${x.f}% com ${x.a + 1} meses` };
      }),
      trajetorias: trajs.map((t) => ({
        numero: t.sub.numero, peso: `${t.sub.num}/${t.sub.den}`, pesoPercentual: Number((BigInt(t.sub.num) * 1000000n / BigInt(t.sub.den)) ) / 10000,
        atrasos: Object.fromEntries(moedas.map((x, b) => [rotulos[b], x.a + ((t.sub.mascara >> b) & 1)])),
        valorEsperado: t.saida.valorEsperado, posicaoProvavel: t.saida.posicaoProvavel, distribuicao: t.saida.distribuicao, eventos: t.saida.eventos,
      })),
      mediaPonderada: { valorEsperado: media.valorEsperado.slice(), posicaoProvavel: media.posicaoProvavel.slice(), distribuicao: media.distribuicao.slice() },
    },
  };
}
