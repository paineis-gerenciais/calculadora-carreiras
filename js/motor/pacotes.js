// Pacotes por grupo (etapa 7, PR 3, #34; regras de população e fiscal, seções 10, 10.1 e 23). Funções puras: sem DOM, sem relógio, sem sorteio.
// Camada de relatório sobre o resultado de `calcular`: nada é recalculado pelo motor de carreiras. Todo número é soma de séries mensais já
// arredondadas ou razão de somas (seção 10, regra 5); o impacto de um nó é "pacote − atual". Carreira ou grupo com menos de `k` pessoas reais
// é mostrado com aviso, sem juntar nem ocultar (decisão do usuário, 2026-12-18; seção 23.4).
import { CHAVES_PROIBIDAS, ErroMotor, LIMITES } from "./constantes.js";
import { acumulado, relativo } from "./agregacoes.js";
import { formatarFracao, rdivS } from "./numero.js";
import { avisoCarreiraPequena, kDoEstudo } from "./protecao.js";

export const VERSAO_PACOTES = 1;
const RE_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,31}$/;
const MAXS = Number.MAX_SAFE_INTEGER;
const COMP_ATIVOS = Object.freeze(["vencimento", "parcelas", "decimo_terceiro", "terco_ferias", "encargos"]);
const COMP_INATIVOS = Object.freeze(["inativos_proventos", "inativos_decimo_terceiro", "inativos_encargos"]);
const ORIGEM_INATIVOS = Object.freeze({ inativos_proventos: "proventos", inativos_decimo_terceiro: "decimo_terceiro", inativos_encargos: "encargos" });
export const ROTULO_VISOES = Object.freeze({ total_ativos: "Ativos", total: "Ativos e inativos", ativos: "Ativos", inativos: "Inativos e pensionistas (conta à parte)" });

// ------------------------------------------------------------------------------------------- validação da forma (validarEstudo)

function idValido(V, v, caminho, { reservado = true } = {}) {
  if (typeof v !== "string" || !RE_ID.test(v)) {
    V.erro("FORMATO_INVALIDO", `${caminho}: use 1 a 32 caracteres, letras, números, "_" ou "-", começando por letra ou número.`, caminho);
    return false;
  }
  if (reservado && CHAVES_PROIBIDAS.has(v)) {
    V.erro("CAMPO_PROIBIDO", `${caminho}: o id ${v} não é aceito.`, caminho);
    return false;
  }
  return true;
}

function validarGrupos(V, lista, c) {
  if (!Array.isArray(lista)) {
    V.erro("FORMATO_INVALIDO", `${c}: deve ser uma lista.`, c);
    return;
  }
  if (lista.length === 0) return;
  if (lista.length > LIMITES.gruposIrmaos) {
    V.erro("GRUPO_LIMITE", `${c}: no máximo ${LIMITES.gruposIrmaos} grupos por lista (tem ${lista.length}).`, c);
    return;
  }
  const ids = new Set();
  const carreiras = new Set();
  let total = 0;
  let passou = false;
  const visitar = (nos, caminho, nivel) => {
    nos.forEach((n, i) => {
      const cn = `${caminho}[${i}]`;
      if (!V.objeto(n, cn, ["id", "nome", "filhos", "carreiras"], ["id", "nome"])) return;
      total += 1;
      if (total > LIMITES.gruposNos) {
        if (!passou) V.erro("GRUPO_LIMITE", `${c}: no máximo ${LIMITES.gruposNos} grupos no total.`, c);
        passou = true;
        return;
      }
      if (idValido(V, n.id, `${cn}.id`)) {
        if (ids.has(n.id)) V.erro("VALOR_DUPLICADO", `${cn}.id: o id ${n.id} já existe na árvore de grupos.`, `${cn}.id`);
        ids.add(n.id);
      }
      V.texto(n.nome, `${cn}.nome`, LIMITES.nome);
      const temF = Object.hasOwn(n, "filhos");
      const temC = Object.hasOwn(n, "carreiras");
      if (temF && temC) V.erro("GRUPO_MISTO", `${cn}: um grupo tem subgrupos ou carreiras, não os dois (só a folha guarda carreiras).`, cn);
      else if (!temF && !temC) V.erro("GRUPO_VAZIO", `${cn}: o grupo precisa de subgrupos ou de carreiras.`, cn);
      else if (temF) {
        if (!Array.isArray(n.filhos)) V.erro("FORMATO_INVALIDO", `${cn}.filhos: deve ser uma lista.`, `${cn}.filhos`);
        else if (n.filhos.length === 0) V.erro("GRUPO_VAZIO", `${cn}.filhos: o grupo precisa de subgrupos ou de carreiras.`, `${cn}.filhos`);
        else if (nivel >= LIMITES.gruposNiveis) V.erro("GRUPO_PROFUNDIDADE", `${cn}.filhos: a árvore tem no máximo ${LIMITES.gruposNiveis} níveis de grupos.`, `${cn}.filhos`);
        else if (n.filhos.length > LIMITES.gruposIrmaos) V.erro("GRUPO_LIMITE", `${cn}.filhos: no máximo ${LIMITES.gruposIrmaos} grupos por lista (tem ${n.filhos.length}).`, `${cn}.filhos`);
        else visitar(n.filhos, `${cn}.filhos`, nivel + 1);
      } else if (!Array.isArray(n.carreiras)) V.erro("FORMATO_INVALIDO", `${cn}.carreiras: deve ser uma lista.`, `${cn}.carreiras`);
      else if (n.carreiras.length === 0) V.erro("GRUPO_VAZIO", `${cn}.carreiras: o grupo precisa de subgrupos ou de carreiras.`, `${cn}.carreiras`);
      else if (n.carreiras.length > LIMITES.carreiras) V.erro("GRUPO_LIMITE", `${cn}.carreiras: no máximo ${LIMITES.carreiras} carreiras por grupo.`, `${cn}.carreiras`);
      else {
        n.carreiras.forEach((id, j) => {
          const cc = `${cn}.carreiras[${j}]`;
          if (!idValido(V, id, cc, { reservado: false })) return;
          if (carreiras.has(id)) V.erro("GRUPO_CARREIRA_REPETIDA", `${cc}: a carreira ${id} já está em outra folha (cada carreira fica em exatamente uma).`, cc);
          carreiras.add(id);
        });
      }
    });
  };
  visitar(lista, c, 1);
}

function validarListaPacotes(V, lista, c) {
  if (!Array.isArray(lista)) {
    V.erro("FORMATO_INVALIDO", `${c}: deve ser uma lista.`, c);
    return;
  }
  if (lista.length > LIMITES.pacotes) {
    V.erro("PACOTES_LIMITE", `${c}: no máximo ${LIMITES.pacotes} pacotes por estudo (tem ${lista.length}).`, c);
    return;
  }
  const ids = new Set();
  lista.forEach((p, i) => {
    const cp = `${c}[${i}]`;
    if (!V.objeto(p, cp, ["id", "nome", "cenarios"])) return;
    if (idValido(V, p.id, `${cp}.id`)) {
      if (ids.has(p.id)) V.erro("VALOR_DUPLICADO", `${cp}.id: o id ${p.id} já existe entre os pacotes.`, `${cp}.id`);
      ids.add(p.id);
    }
    V.texto(p.nome, `${cp}.nome`, LIMITES.nome);
    if (!V.lista(p.cenarios, `${cp}.cenarios`, 0, LIMITES.pacoteCenarios)) return;
    const vistas = new Set();
    p.cenarios.forEach((x, j) => {
      const cx = `${cp}.cenarios[${j}]`;
      if (!V.objeto(x, cx, ["carreira", "cenario"])) return;
      const a = idValido(V, x.carreira, `${cx}.carreira`, { reservado: false });
      const b = idValido(V, x.cenario, `${cx}.cenario`, { reservado: false });
      if (a && b) {
        if (vistas.has(x.carreira)) V.erro("VALOR_DUPLICADO", `${cx}.carreira: a carreira ${x.carreira} já tem cenário neste pacote.`, `${cx}.carreira`);
        vistas.add(x.carreira);
      }
    });
  });
}

/** Valida a forma de `grupos` e `pacotes` dentro do bloco `estudo` (23.1). `V` é o validador de `validacao.js`. */
export function validarPacotesForma(V, e, caminho) {
  if (Object.hasOwn(e, "grupos") && e.grupos !== null) validarGrupos(V, e.grupos, `${caminho}.grupos`);
  if (Object.hasOwn(e, "pacotes") && e.pacotes !== null) validarListaPacotes(V, e.pacotes, `${caminho}.pacotes`);
}

// ------------------------------------------------------------------------------------------- validação com as carreiras (validarPacotes)

/** Coletor mínimo com a mesma interface de `Validador.erro` para reaproveitar a validação da forma. */
function validadorLocal() {
  const V = {
    erros: [],
    erro(codigo, mensagem, caminho) { this.erros.push({ codigo, mensagem, caminho }); },
    aviso() {},
    objeto(v, caminho, permitidas, obrigatorias = permitidas) {
      if (v === null || typeof v !== "object" || Array.isArray(v)) { this.erro("FORMATO_INVALIDO", `${caminho || "(raiz)"}: deve ser um objeto.`, caminho); return false; }
      let ok = true;
      const aceitas = new Set(permitidas);
      for (const k of Object.keys(v)) {
        if (CHAVES_PROIBIDAS.has(k)) { this.erro("CAMPO_PROIBIDO", `${caminho}: a chave ${k.slice(0, 20)} não é aceita.`, caminho); ok = false; }
        else if (!aceitas.has(k)) { this.erro("CAMPO_DESCONHECIDO", `${caminho}: campo desconhecido ${k.slice(0, 20)}.`, caminho); ok = false; }
      }
      for (const k of obrigatorias) if (!Object.hasOwn(v, k)) { this.erro("CAMPO_AUSENTE", `${caminho}: falta o campo "${k}".`, caminho); ok = false; }
      return ok;
    },
    lista(v, caminho, min, max) {
      if (!Array.isArray(v)) { this.erro("FORMATO_INVALIDO", `${caminho}: deve ser uma lista.`, caminho); return false; }
      if (v.length < min || v.length > max) { this.erro("VALOR_FORA_DO_LIMITE", `${caminho}: a lista deve ter de ${min} a ${max} itens (tem ${v.length}).`, caminho); return false; }
      return true;
    },
    // mesmos códigos do `Validador` de `validacao.js`: tamanho fora de 1 a `max` = VALOR_FORA_DO_LIMITE; espaço nas pontas ou fórmula no início = TEXTO_INVALIDO
    texto(v, caminho, max) {
      if (typeof v !== "string") { this.erro("FORMATO_INVALIDO", `${caminho}: deve ser texto.`, caminho); return false; }
      if (v.length < 1 || v.length > max) { this.erro("VALOR_FORA_DO_LIMITE", `${caminho}: o texto deve ter de 1 a ${max} caracteres.`, caminho); return false; }
      if (v !== v.trim() || /^[=+\-@\t\r]/.test(v)) { this.erro("TEXTO_INVALIDO", `${caminho}: sem espaços nas pontas e sem fórmula no início.`, caminho); return false; }
      return true;
    },
  };
  return V;
}

/** Folhas da árvore de grupos já validada, em ordem: `[ { id, carreiras } ]` (lê só o que é lista e texto). */
function carreirasDosGrupos(grupos) {
  const saida = [];
  const visitar = (nos, nivel) => {
    for (const n of nos) {
      if (!n || typeof n !== "object") continue;
      if (Array.isArray(n.carreiras)) saida.push(...n.carreiras.filter((x) => typeof x === "string"));
      else if (Array.isArray(n.filhos) && nivel < LIMITES.gruposNiveis) visitar(n.filhos, nivel + 1);
    }
  };
  if (Array.isArray(grupos)) visitar(grupos, 1);
  return saida;
}

function errosDoPacote(estudo, p, cp) {
  const erros = [];
  const carreiras = new Map((estudo.carreiras ?? []).map((c) => [c.id, c]));
  for (const [j, x] of (Array.isArray(p?.cenarios) ? p.cenarios : []).entries()) {
    const cx = `${cp}.cenarios[${j}]`;
    const carr = carreiras.get(x?.carreira);
    if (!carr) erros.push({ codigo: "PACOTE_CARREIRA_INEXISTENTE", mensagem: `${cx}: a carreira ${String(x?.carreira).slice(0, 32)} não existe no estudo.`, caminho: `${cx}.carreira` });
    else if (!carr.cenarios.some((c) => c.id === x.cenario)) {
      erros.push({ codigo: "PACOTE_CENARIO_INEXISTENTE", mensagem: `${cx}: a carreira ${carr.nome} não tem o cenário ${String(x.cenario).slice(0, 32)}.`, caminho: `${cx}.cenario` });
    }
  }
  return erros;
}

/**
 * Confere grupos e pacotes do estudo contra as carreiras e os cenários (23.2). `{ ok, erros, avisos }`.
 * Estudo sem `grupos` e sem `pacotes`: `{ ok: true, erros: [], avisos: [] }`.
 */
export function validarPacotes(estudo) {
  const e = estudo?.estudo ?? {};
  const V = validadorLocal();
  const grupos = Array.isArray(e.grupos) && e.grupos.length > 0 ? e.grupos : null;
  const pacotes = Array.isArray(e.pacotes) ? e.pacotes : [];
  const c = "estudo";
  validarPacotesForma(V, e, c);
  const avisos = [];
  if (V.erros.length === 0) {
    const ids = new Set((estudo.carreiras ?? []).map((x) => x.id));
    if (grupos) {
      const nasFolhas = new Set();
      for (const id of carreirasDosGrupos(grupos)) {
        nasFolhas.add(id);
        if (!ids.has(id)) V.erro("GRUPO_CARREIRA_INEXISTENTE", `${c}.grupos: a carreira ${id} não existe no estudo.`, `${c}.grupos`);
      }
      for (const cr of estudo.carreiras ?? []) {
        if (!nasFolhas.has(cr.id)) V.erro("GRUPO_CARREIRA_SEM_FOLHA", `${c}.grupos: a carreira ${cr.nome} não está em nenhum grupo (cada carreira fica em exatamente uma folha).`, `${c}.grupos`);
      }
    }
    pacotes.forEach((p, i) => {
      V.erros.push(...errosDoPacote(estudo, p, `${c}.pacotes[${i}]`));
      const todasAtual = (p.cenarios ?? []).every((x) => (estudo.carreiras ?? []).find((cr) => cr.id === x.carreira)?.cenarios.find((cn) => cn.id === x.cenario)?.papel === "atual");
      if (todasAtual) avisos.push({ codigo: "PACOTE_IGUAL_AO_ATUAL", mensagem: `${c}.pacotes[${i}]: o pacote ${p.nome} usa só o cenário atual: o impacto é zero.`, caminho: `${c}.pacotes[${i}]` });
    });
  }
  return { ok: V.erros.length === 0, erros: V.erros, avisos };
}

// ------------------------------------------------------------------------------------------- pessoas reais e pacotes de apoio

function somaQuantidade(base) {
  if (!base || !Array.isArray(base.linhas)) return 0;
  const iq = (base.colunas ?? []).indexOf("quantidade");
  let n = 0;
  for (const l of base.linhas) {
    const v = iq < 0 ? 1 : l[iq];
    n += v === null || v === undefined || v === "" ? 1 : Number(v);
  }
  return n;
}

const U = 10000; // as pessoas esperadas (aposentados gerados) têm 4 casas: contadas em décimos de milésimo, inteiros

/** Aposentados gerados esperados (soma de `populacao.aposentados` do cenário atual, a conta de `pessoasAposentadas`) em unidades de 1/U; `null` sem eles. */
function aposentadosEsperadosU(carreiraResultado) {
  const atual = carreiraResultado?.cenarios?.find((c) => c.papel === "atual") ?? carreiraResultado?.cenarios?.[0];
  const lista = atual?.populacao?.aposentados;
  if (!Array.isArray(lista) || !atual?.inativosGerados) return null;
  return lista.reduce((s, x) => s + Math.round(Number(x) * U), 0);
}

/**
 * Pessoas reais de cada carreira (23.4): `[ { carreiraId, ativos, inativos, aposentadosGerados, aposentadosEsperados } ]`. `inativos` conta só a base
 * de inativos; `aposentadosGerados` diz que a aposentadoria por regra está ligada; `aposentadosEsperados` = soma de `populacao.aposentados` do cenário
 * atual no `resultado` (4 casas; `null` sem `resultado` ou sem aposentados gerados).
 */
export function pessoasReais(estudo, resultado = null) {
  return (estudo.carreiras ?? []).map((c) => {
    const u = resultado ? aposentadosEsperadosU(resultado.carreiras?.find((x) => x.id === c.id)) : null;
    return {
      carreiraId: c.id, ativos: somaQuantidade(c.base), inativos: somaQuantidade(c.base_inativos),
      aposentadosGerados: c.movimentacao?.aposentadorias?.ativa === true, aposentadosEsperados: u === null ? null : u / U,
    };
  });
}

/** Pacote (não guardado) com o primeiro cenário do `papel` em cada carreira; a carreira sem cenário desse papel usa o atual (23.2). */
export function pacoteDosPapeis(estudo, papel, { id = "p0", nome = "Pacote" } = {}) {
  const cenarios = [];
  for (const c of estudo.carreiras ?? []) {
    const cen = c.cenarios.find((x) => x.papel === papel) ?? c.cenarios.find((x) => x.papel === "atual");
    if (cen) cenarios.push({ carreira: c.id, cenario: cen.id });
  }
  return { id, nome, cenarios };
}

// ------------------------------------------------------------------------------------------- montagem

const seguro = (x) => {
  if (x > MAXS || x < -MAXS) throw new ErroMotor({ codigo: "RESULTADO_GRANDE_DEMAIS", mensagem: "A soma passa do maior valor que o simulador consegue representar com exatidão.", caminho: "" });
  return x;
};

function idsDeComponentes(bloco, temInativos) {
  if (bloco === "ativos") return [...COMP_ATIVOS, "total"];
  if (bloco === "inativos") return [...COMP_INATIVOS, "total"];
  return temInativos ? [...COMP_ATIVOS, ...COMP_INATIVOS, "total"] : [...COMP_ATIVOS, "total"];
}

function serieDe(cen, id, bloco, n) {
  if (id === "total") {
    if (bloco === "ativos") return cen.mensal.total;
    if (bloco === "inativos") return cen.inativos ? cen.inativos.mensal.total : new Array(n).fill(0);
    return cen.inativos ? cen.mensal.total.map((x, i) => seguro(x + cen.inativos.mensal.total[i])) : cen.mensal.total;
  }
  if (COMP_ATIVOS.includes(id)) return cen.mensal[id];
  return cen.inativos ? cen.inativos.mensal[ORIGEM_INATIVOS[id]] : new Array(n).fill(0);
}

function somarSeries(a, b) {
  const s = new Array(a.length);
  for (let i = 0; i < a.length; i++) s[i] = seguro(a[i] + b[i]);
  return s;
}

function vazioMed(ne) {
  return { numS: new Array(ne).fill(0n), denS: new Array(ne).fill(0n), numB: new Array(ne).fill(0n), denB: new Array(ne).fill(0n) };
}

function somarMed(a, b) {
  const s = vazioMed(a.numS.length);
  for (const k of Object.keys(s)) for (let i = 0; i < s[k].length; i++) s[k][i] = a[k][i] + b[k][i];
  return s;
}

/** Numeradores e denominadores do custo médio de um cenário de carreira, por exercício (BigInt exato). */
function medDoCenario(resultado, cen) {
  const m = vazioMed(resultado.exercicios.length);
  resultado.exercicios.forEach((ex, k) => {
    for (let i = ex.inicio; i <= ex.fim; i++) {
      m.numS[k] += BigInt(cen.mensal.total[i]);
      m.denS[k] += BigInt(cen.servidoresPrecisos[i]);
      if (cen.inativos) {
        m.numB[k] += BigInt(cen.inativos.mensal.total[i]);
        m.denB[k] += BigInt(cen.inativos.beneficiariosPrecisos[i]);
      }
    }
  });
  return m;
}

/** Soma de lados (`atual`/`pacote`) de vários nós brutos: séries somadas por componente e custo médio somado. */
function somarBrutos(lista, ctx) {
  const lado = (k) => ({
    S: ctx.comps.map((_, j) => lista.reduce((acc, x) => (acc === null ? x[k].S[j].slice() : somarSeries(acc, x[k].S[j])), null) ?? new Array(ctx.n).fill(0)),
    M: lista.length === 0 ? vazioMed(ctx.exercicios.length) : lista.map((x) => x[k].M).reduce((a, b) => somarMed(a, b)),
  });
  return { atual: lado("atual"), pacote: lado("pacote"), pessoasU: lista.reduce((s, x) => s + x.pessoasU, 0), benefU: lista.reduce((s, x) => s + x.benefU, 0) };
}

const seg = (pai, parte) => (pai === "raiz" ? parte : `${pai}/${parte}`);

function nuloBruto(b, idxTotal) {
  return b.pessoasU === 0 && b.atual.S[idxTotal].every((x) => x === 0) && b.pacote.S[idxTotal].every((x) => x === 0);
}

function arvoreBruta(estudo, carreirasBrutas, ctx) {
  const idxTotal = ctx.comps.length - 1;
  const filtrar = (lista) => lista.filter((x) => !nuloBruto(x, idxTotal));
  const porId = new Map(carreirasBrutas.map((c) => [c.carreiraId, c]));
  const e = estudo.estudo;
  const folha = (id, nivel, pai) => {
    const c = porId.get(id);
    return { ...c, tipo: "carreira", id, nivel, chave: seg(pai, `c:${id}`), filhos: [] };
  };
  const grupo = (g, nivel, pai) => {
    const chave = seg(pai, `g:${g.id}`);
    const filhos = filtrar(Array.isArray(g.filhos) ? g.filhos.map((f) => grupo(f, nivel + 1, chave)) : g.carreiras.map((id) => folha(id, nivel + 1, chave)));
    return { ...somarBrutos(filhos, ctx), tipo: "grupo", id: g.id, nome: g.nome, nivel, chave, filhos };
  };
  const temGrupos = Array.isArray(e.grupos) && e.grupos.length > 0;
  const filhos = filtrar(temGrupos ? e.grupos.map((g) => grupo(g, 1, "raiz")) : carreirasBrutas.map((c) => folha(c.carreiraId, 1, "raiz")));
  return { ...somarBrutos(filhos, ctx), tipo: "raiz", id: "raiz", nome: e.nome, nivel: 0, chave: "raiz", filhos };
}

/** Texto do aviso de nó pequeno (23.4): o de `avisoCarreiraPequena`, com "grupo" ou "estudo" no lugar de "carreira" nos nós de grupo e na raiz. */
export function avisoNoPequeno(tipo, k) {
  const t = avisoCarreiraPequena(k);
  return tipo === "carreira" ? t : t.replace("carreira com menos", tipo === "raiz" ? "estudo com menos" : "grupo com menos");
}

/** Texto do aviso dos inativos de poucas pessoas (23.4): a redação de `avisoInativosPequenos`, com o tipo do nó na frente. */
export function avisoNoPequenoInativos(tipo, k) {
  const quem = tipo === "carreira" ? "carreira" : tipo === "raiz" ? "estudo" : "grupo";
  return `${quem}, inativos e pensionistas: menos de ${k} pessoas: o valor identifica o provento de poucas pessoas; cuidado ao compartilhar`;
}

/** Marca `pequeno` e `pequenoInativos` e junta os avisos (23.4). Nenhum nó é juntado nem ocultado. */
function marcar(no, k, avisos, bloco) {
  const kU = k === null ? null : k * U;
  const pequeno = kU !== null && no.pessoasU < kU;
  const pequenoInativos = kU !== null && bloco !== "ativos" && no.benefU > 0 && no.benefU < kU;
  if (pequeno) {
    const inat = bloco === "inativos";
    avisos.push({ codigo: no.tipo === "raiz" && !inat ? "ESTUDO_PEQUENO" : "PACOTE_NO_PEQUENO", parte: bloco, mensagem: inat ? avisoNoPequenoInativos(no.tipo, k) : avisoNoPequeno(no.tipo, k), chave: no.chave });
  }
  if (pequenoInativos && bloco === "total") avisos.push({ codigo: "PACOTE_NO_PEQUENO", parte: "inativos", mensagem: avisoNoPequenoInativos(no.tipo, k), chave: no.chave });
  return { ...no, pequeno, pequenoInativos, filhos: no.filhos.map((f) => marcar(f, k, avisos, bloco)) };
}

const valorEx = (resultado, serie) => resultado.exercicios.map((ex) => {
  let v = 0;
  for (let i = ex.inicio; i <= ex.fim; i++) v = seguro(v + serie[i]);
  return { ano: ex.ano, meses: ex.meses, valor: v };
});
const somaTotal = (xs) => xs.reduce((s, x) => seguro(s + x.valor), 0);
const subEx = (a, b) => a.map((x, i) => ({ ano: x.ano, meses: x.meses, valor: seguro(x.valor - b[i].valor) }));
const valores = (xs) => xs.map((x) => x.valor);

function medidaDe(escala, num, den) {
  const f = (n, d) => (d === 0n ? null : Number(rdivS(n * escala, d)));
  const somaN = num.reduce((s, x) => s + x, 0n);
  const somaD = den.reduce((s, x) => s + x, 0n);
  return { exercicios: num.map((n, i) => ({ valor: f(n, den[i]) })), total: f(somaN, somaD), base: formatarFracao(somaD, escala, 4) };
}

function serializar(no, pai, ctx, bloco) {
  const { resultado } = ctx;
  const idxTotal = ctx.comps.length - 1;
  const sTot = (lado) => no[lado].S[idxTotal];
  const exA = valorEx(resultado, sTot("atual"));
  const exP = valorEx(resultado, sTot("pacote"));
  const exI = subEx(exP, exA);
  const totA = somaTotal(exA);
  const totP = somaTotal(exP);
  const totI = seguro(totP - totA);
  const impMensal = sTot("pacote").map((x, i) => seguro(x - sTot("atual")[i]));
  const paiP = valorEx(resultado, pai.pacote.S[idxTotal]);
  const paiI = subEx(paiP, valorEx(resultado, pai.atual.S[idxTotal]));
  const totPaiP = somaTotal(paiP);
  const totPaiI = seguro(totPaiP - somaTotal(valorEx(resultado, pai.atual.S[idxTotal])));
  const componentes = ctx.comps.map((id, j) => {
    const a = valorEx(resultado, no.atual.S[j]);
    const p = valorEx(resultado, no.pacote.S[j]);
    const im = subEx(p, a);
    return { id, atual: { exercicios: valores(a), total: somaTotal(a) }, pacote: { exercicios: valores(p), total: somaTotal(p) }, impacto: { exercicios: valores(im), total: somaTotal(im) } };
  });
  const lado = (k, qual) => {
    const m = no[k].M;
    const esc = qual === "servidor" ? ctx.escalaS : ctx.escalaB;
    const x = medidaDe(esc, qual === "servidor" ? m.numS : m.numB, qual === "servidor" ? m.denS : m.denB);
    return { exercicios: x.exercicios.map((e, i) => ({ ano: resultado.exercicios[i].ano, valor: e.valor })), total: x.total, base: x.base };
  };
  const custo = (qual) => ({ atual: lado("atual", qual), pacote: lado("pacote", qual) });
  const saida = {
    chave: no.chave, tipo: no.tipo, id: no.id, nome: no.nome, nivel: no.nivel,
    ...(no.tipo === "carreira" ? { carreiraId: no.carreiraId, cenario: no.cenario } : {}),
    pessoas: no.pessoasU / U,
    pequeno: no.pequeno === true,
    beneficiarios: bloco === "ativos" ? null : no.benefU / U,
    pequenoInativos: no.pequenoInativos === true,
    atual: { mensal: sTot("atual").slice(), exercicios: exA, total: totA },
    pacote: { mensal: sTot("pacote").slice(), exercicios: exP, total: totP },
    impacto: {
      mensal: impMensal, exercicios: exI, acumulado: acumulado(exI), total: totI,
      relativo: { exercicios: relativo(valores(exI), valores(exA)), total: relativo(totI, totA) },
    },
    componentes,
    participacao: { exercicios: relativo(valores(exP), valores(paiP)), total: relativo(totP, totPaiP) },
    contribuicao: { exercicios: relativo(valores(exI), valores(paiI)), total: relativo(totI, totPaiI) },
    custoMedio: { servidor: bloco === "inativos" ? null : custo("servidor"), beneficiario: bloco === "ativos" || !ctx.temInativos ? null : custo("beneficiario") },
    filhos: no.filhos.map((f) => serializar(f, no, ctx, bloco)),
  };
  return saida;
}

function carreirasDoResultado(resultado, estudo) {
  const a = (resultado?.carreiras ?? []).map((c) => c.id).sort().join("\u0000");
  const b = (estudo.carreiras ?? []).map((c) => c.id).sort().join("\u0000");
  if (!resultado || !Array.isArray(resultado.carreiras) || a !== b) {
    throw new ErroMotor({ codigo: "PACOTE_RESULTADO_INCOMPATIVEL", mensagem: "O resultado não tem as mesmas carreiras do estudo: calcule o estudo inteiro antes de montar o pacote.", caminho: "" });
  }
}

/** Pacote (objeto ou id de um pacote do estudo) conferido na forma e nas carreiras e cenários; `ErroMotor` se inválido. */
function resolverPacote(estudo, pacote) {
  let p = pacote;
  if (typeof pacote === "string") {
    p = (estudo.estudo.pacotes ?? []).find((x) => x.id === pacote);
    if (!p) throw new ErroMotor({ codigo: "PACOTE_INEXISTENTE", mensagem: `O pacote ${pacote.slice(0, 32)} não existe no estudo.`, caminho: "estudo.pacotes" });
  }
  const v = validadorLocal();
  validarListaPacotes(v, [p], "pacote");
  const erros = v.erros.length ? v.erros : errosDoPacote(estudo, p, "pacote");
  if (erros.length) throw new ErroMotor(erros);
  return p;
}

/** `Map` carreira → id do cenário que o pacote escolhe (carreira omitida vale o atual); `{ pacote, escolhas }`. Valida o pacote (23.2). */
export function escolhasDoPacote(estudo, pacote) {
  const p = resolverPacote(estudo, pacote);
  const por = new Map(p.cenarios.map((x) => [x.carreira, x.cenario]));
  const escolhas = new Map();
  for (const c of estudo.carreiras ?? []) escolhas.set(c.id, por.get(c.id) ?? c.cenarios.find((x) => x.papel === "atual")?.id);
  return { pacote: p, escolhas };
}

/**
 * Monta um pacote a partir do resultado de `calcular` (23.3). `pacote` = objeto `{id, nome, cenarios}` ou o id de um pacote do estudo.
 * `opcoes.k` troca o `k` do estudo (só decide o aviso de nó pequeno).
 */
export function montarPacote(resultado, estudo, pacote, opcoes = {}) {
  const val = validarPacotes(estudo);
  if (!val.ok) throw new ErroMotor(val.erros);
  const p = resolverPacote(estudo, pacote);
  carreirasDoResultado(resultado, estudo);
  const k = opcoes.k !== undefined ? opcoes.k : kDoEstudo(estudo);
  const n = resultado.meses.length;
  const temInativos = resultado.inativos !== undefined && resultado.inativos !== null;
  const modo = temInativos ? resultado.inativos.modo : null;
  const blocos = modo === "a_parte" ? ["ativos", "inativos"] : ["total"];
  const escolhas = new Map(p.cenarios.map((x) => [x.carreira, x.cenario]));
  const pessoas = new Map(pessoasReais(estudo, resultado).map((x) => [x.carreiraId, x]));
  const cenariosDoPacote = [];
  const escolhidos = new Map();
  for (const cr of estudo.carreiras) {
    const res = resultado.carreiras.find((c) => c.id === cr.id);
    const atual = res.cenarios.find((c) => c.papel === "atual");
    const esc = escolhas.has(cr.id) ? res.cenarios.find((c) => c.id === escolhas.get(cr.id)) : atual;
    escolhidos.set(cr.id, { atual, esc });
    cenariosDoPacote.push({ carreiraId: cr.id, carreiraNome: cr.nome, cenarioId: esc.id, cenarioNome: esc.nome, papel: esc.papel });
  }
  const avisos = [];
  const visoes = blocos.map((bloco) => {
    const comps = idsDeComponentes(bloco, temInativos);
    const ctx = {
      resultado, n, exercicios: resultado.exercicios, comps, temInativos,
      escalaS: BigInt(resultado.escalaServidores), escalaB: BigInt(resultado.inativos?.escalaBeneficiarios ?? "1000000000000"),
    };
    const brutas = estudo.carreiras.map((cr) => {
      const { atual, esc } = escolhidos.get(cr.id);
      const pe = pessoas.get(cr.id);
      // 23.4: os beneficiários são a base de inativos mais os aposentados gerados esperados (nunca os ativos)
      const benefU = pe.inativos * U + Math.round((pe.aposentadosEsperados ?? 0) * U);
      const qtd = bloco === "ativos" ? pe.ativos * U : bloco === "inativos" ? benefU : (pe.ativos + pe.inativos) * U;
      const lado = (cen) => ({ S: comps.map((id) => serieDe(cen, id, bloco, n)), M: medDoCenario(resultado, cen) });
      return { carreiraId: cr.id, nome: cr.nome, cenario: { id: esc.id, nome: esc.nome, papel: esc.papel }, pessoasU: qtd, benefU, atual: lado(atual), pacote: lado(esc) };
    });
    const bruta = arvoreBruta(estudo, brutas, ctx);
    const visivel = marcar(bruta, k, avisos, bloco);
    const raiz = serializar(visivel, bruta, ctx, bloco);
    const rotulo = bloco === "total" ? (modo === "somar" ? ROTULO_VISOES.total : ROTULO_VISOES.total_ativos) : ROTULO_VISOES[bloco];
    return { bloco, rotulo, raiz };
  });
  // um aviso por (código, nó): as visões repetem o aviso quando a mesma situação vale nas duas
  const vistos = new Set();
  const unicos = avisos.filter((a) => (vistos.has(`${a.codigo}|${a.chave}|${a.parte}`) ? false : (vistos.add(`${a.codigo}|${a.chave}|${a.parte}`), true)));
  return {
    versao: VERSAO_PACOTES, tipoDados: resultado.tipoDados ?? estudo.tipo_dados, modo, k,
    pacote: { id: p.id, nome: p.nome, cenarios: cenariosDoPacote },
    exercicios: resultado.exercicios.map((ex) => ({ ano: ex.ano, meses: ex.meses })),
    visoes, avisos: unicos,
  };
}

// ------------------------------------------------------------------------------------------- comparação

function incompativel() {
  return new ErroMotor({ codigo: "PACOTE_COMPARACAO_INCOMPATIVEL", mensagem: "Os dois pacotes não vêm do mesmo estudo e resultado: monte os dois com o mesmo cálculo antes de comparar.", caminho: "" });
}

const menos = (b, a) => (a === null || b === null ? null : b - a);

function resumoLado(no, lado) {
  return {
    ...(no.tipo === "carreira" ? { cenario: lado.cenario } : {}),
    pacote: { exercicios: lado.pacote.exercicios, total: lado.pacote.total },
    impacto: { exercicios: lado.impacto.exercicios, total: lado.impacto.total, relativo: { total: lado.impacto.relativo.total } },
    participacao: { total: lado.participacao.total },
    contribuicao: { total: lado.contribuicao.total },
    custoMedio: { servidor: lado.custoMedio.servidor ? lado.custoMedio.servidor.pacote.total : null, beneficiario: lado.custoMedio.beneficiario ? lado.custoMedio.beneficiario.pacote.total : null },
  };
}

function compararNos(a, b) {
  if (a.chave !== b.chave || a.tipo !== b.tipo || a.pessoas !== b.pessoas || a.filhos.length !== b.filhos.length || a.pequeno !== b.pequeno || a.pequenoInativos !== b.pequenoInativos) throw incompativel();
  const dif = subEx(a.pacote.exercicios.map((x, i) => ({ ...x, valor: b.pacote.exercicios[i].valor })), a.pacote.exercicios);
  const total = seguro(b.pacote.total - a.pacote.total);
  return {
    chave: a.chave, tipo: a.tipo, id: a.id, nome: a.nome, nivel: a.nivel,
    ...(a.carreiraId !== undefined ? { carreiraId: a.carreiraId } : {}),
    pessoas: a.pessoas, pequeno: a.pequeno, beneficiarios: a.beneficiarios, pequenoInativos: a.pequenoInativos,
    a: resumoLado(a, a), b: resumoLado(b, b),
    diferenca: {
      exercicios: dif, total, relativo: relativo(total, a.pacote.total),
      custoMedio: {
        servidor: menos(b.custoMedio.servidor ? b.custoMedio.servidor.pacote.total : null, a.custoMedio.servidor ? a.custoMedio.servidor.pacote.total : null),
        beneficiario: menos(b.custoMedio.beneficiario ? b.custoMedio.beneficiario.pacote.total : null, a.custoMedio.beneficiario ? a.custoMedio.beneficiario.pacote.total : null),
      },
    },
    filhos: a.filhos.map((f, i) => compararNos(f, b.filhos[i])),
  };
}

/** Compara dois pacotes montados do mesmo estudo e resultado (23.3.1): diferença `b − a` em todos os nós, na mesma estrutura protegida. */
export function compararPacotes(a, b) {
  if (!a || !b || a.versao !== VERSAO_PACOTES || b.versao !== VERSAO_PACOTES || a.modo !== b.modo || a.k !== b.k || a.visoes.length !== b.visoes.length) throw incompativel();
  if (JSON.stringify(a.exercicios) !== JSON.stringify(b.exercicios)) throw incompativel();
  const visoes = a.visoes.map((v, i) => {
    if (v.bloco !== b.visoes[i].bloco) throw incompativel();
    return { bloco: v.bloco, rotulo: v.rotulo, raiz: compararNos(v.raiz, b.visoes[i].raiz) };
  });
  return { versao: VERSAO_PACOTES, k: a.k, modo: a.modo, exercicios: a.exercicios, a: { id: a.pacote.id, nome: a.pacote.nome }, b: { id: b.pacote.id, nome: b.pacote.nome }, visoes, avisos: a.avisos };
}

// ------------------------------------------------------------------------------------------- Memória de Cálculo

const reais = (c) => `R$ ${c < 0 ? "-" : ""}${Math.floor(Math.abs(c) / 100).toLocaleString("pt-BR")},${String(Math.abs(c) % 100).padStart(2, "0")}`;
const pcTxt = (t) => (t === "n/d" ? "n/d" : `${t.replace(".", ",")}%`);

function achar(no, chave, pai = null) {
  if (no.chave === chave) return { no, pai };
  for (const f of no.filhos) {
    const r = achar(f, chave, no);
    if (r) return r;
  }
  return null;
}

/**
 * Conta escrita de um nó do pacote (23.6): `{ ok, titulo, passos: [ { id, passo, nome, conta, valor: { u, v } } ] }`.
 * `indiceVisao` = posição em `pacoteMontado.visoes`; `chave` = `no.chave` (`"raiz"` para o total).
 */
export function contaPacote(pacoteMontado, indiceVisao, chave) {
  const v = pacoteMontado?.visoes?.[indiceVisao];
  const r = v ? achar(v.raiz, chave) : null;
  if (!r) return { ok: false, titulo: "Nó inexistente", passos: [] };
  const { no } = r;
  const pai = r.pai ?? no;
  const p = (id, nome, conta, valor) => ({ id: `pacotes.${id}/${no.chave}`, passo: `pacotes.${id}`, nome, conta, valor });
  const passos = [];
  let ok = true;
  const partes = no.filhos.map((f) => ({ f, t: f.pacote.total }));
  if (partes.length === 0) {
    passos.push(p("soma", "Total do nó no pacote", `Ag = soma mensal do cenário escolhido = ${reais(no.pacote.total)}`, { u: "centavos", v: no.pacote.total }));
  } else {
    const soma = partes.reduce((s, x) => s + x.t, 0);
    ok = ok && soma === no.pacote.total;
    passos.push(p("soma", "Total do nó no pacote", `Ag = ${partes.map((x) => reais(x.t)).join(" + ")} = ${reais(soma)}${soma === no.pacote.total ? "" : " (difere do total)"}`, { u: "centavos", v: no.pacote.total }));
  }
  const dif = no.pacote.total - no.atual.total;
  ok = ok && dif === no.impacto.total;
  passos.push(p("impacto", "Impacto do nó", `ΔAg = pacote − atual = ${reais(no.pacote.total)} − ${reais(no.atual.total)} = ${reais(dif)}`, { u: "centavos", v: no.impacto.total }));
  passos.push(p("participacao", "Participação e contribuição ao impacto",
    `participação = ${reais(no.pacote.total)} ÷ ${reais(pai.pacote.total)} = ${pcTxt(no.participacao.total)}; contribuição = ${reais(no.impacto.total)} ÷ ${reais(pai.impacto.total)} = ${pcTxt(no.contribuicao.total)}`,
    { u: "texto", v: `${no.participacao.total}|${no.contribuicao.total}` }));
  const cm = no.custoMedio;
  const medida = (m, rotulo, unidade) => (m && m.pacote ? `${rotulo} = Σ custo ÷ Σ ${unidade} = ${m.pacote.total === null ? "n/d" : reais(m.pacote.total)} (${m.pacote.base} ${unidade})` : null);
  const partesCusto = [medida(cm.servidor, "custo por servidor-mês", "servidores-mês"), medida(cm.beneficiario, "custo por beneficiário-mês", "beneficiários-mês")].filter(Boolean);
  if (partesCusto.length) {
    passos.push(p("custo_medio", "Custo médio ponderado", partesCusto.join("; "),
      { u: "texto", v: `${cm.servidor ? cm.servidor.pacote.total ?? "n/d" : "-"}|${cm.beneficiario ? cm.beneficiario.pacote.total ?? "n/d" : "-"}` }));
  }
  const pl = (x) => `${String(x).replace(".", ",")} ${x === 1 ? "pessoa" : "pessoas"}`;
  if (no.pequeno) {
    const txt = v.bloco === "inativos" ? avisoNoPequenoInativos(no.tipo, pacoteMontado.k) : avisoNoPequeno(no.tipo, pacoteMontado.k);
    passos.push(p("protecao", "Aviso de nó pequeno", `${pl(no.pessoas)}: ${txt}`, { u: "texto", v: String(no.pessoas) }));
  }
  if (no.pequenoInativos && v.bloco === "total") {
    const q = p("protecao", "Aviso dos inativos de poucas pessoas", `${pl(no.beneficiarios)}: ${avisoNoPequenoInativos(no.tipo, pacoteMontado.k)}`, { u: "texto", v: String(no.beneficiarios) });
    q.id = `pacotes.protecao.inativos/${no.chave}`;
    passos.push(q);
  }
  return { ok, titulo: `${no.nome} (${v.rotulo})`, passos };
}

/** Premissas dos pacotes para a Memória (23.6); `[]` sem `grupos` e sem `pacotes`. */
export function premissasPacotes(estudo) {
  const e = estudo?.estudo ?? {};
  const grupos = Array.isArray(e.grupos) ? e.grupos : [];
  const pacotes = Array.isArray(e.pacotes) ? e.pacotes : [];
  if (grupos.length === 0 && pacotes.length === 0) return [];
  const out = [];
  const it = (item, valor, origem = "usuario") => out.push({ grupo: "Pacotes", item, valor, origem, rotulo: origem === "usuario" ? "informado" : "padrao" });
  it("Método", "cada nó soma as séries mensais já calculadas das carreiras dele; impacto = pacote − atual; custo médio = Σ custo ÷ Σ servidores-mês (nunca média das médias)", "padrao");
  const nome = new Map((estudo.carreiras ?? []).map((c) => [c.id, c.nome]));
  const desc = (nos) => nos.map((n) => `${n.nome} (${Array.isArray(n.filhos) ? desc(n.filhos) : (n.carreiras ?? []).map((id) => nome.get(id) ?? id).join(", ")})`).join("; ");
  if (grupos.length) it("Grupos", desc(grupos));
  for (const pc of pacotes) {
    const partes = (estudo.carreiras ?? []).map((c) => {
      const x = (pc.cenarios ?? []).find((y) => y.carreira === c.id);
      const cen = x ? c.cenarios.find((y) => y.id === x.cenario) : c.cenarios.find((y) => y.papel === "atual");
      return `${c.nome}: ${cen ? cen.nome : "?"}${x ? "" : " (atual, por omissão)"}`;
    });
    it(`Pacote ${pc.nome}`, partes.join("; "));
  }
  it("Grupos pequenos", `carreira ou grupo com menos de ${kDoEstudo(estudo)} pessoas reais é mostrado com aviso, sem juntar nem ocultar; os totais gerais não mudam`, "padrao");
  return out;
}
