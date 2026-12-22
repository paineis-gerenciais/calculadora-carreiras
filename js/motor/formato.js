// Formato JSON do estudo (v2; lê também a v1 e migra): leitura defensiva e serialização determinística (visão geral, seção 4; parecer de
// segurança da G2, MS-1, item 6). O mesmo texto vale para o arquivo exportado e para o Firestore.
import {
  CHAVES_PROIBIDAS, FORMATO, LIMITES, VERSAO_FORMATO, VERSAO_ESPECIFICACAO,
} from "./constantes.js";
import { excedeBytes } from "./texto.js";
import { serializarEstudoV1 } from "./formato-v1.js";
import { validarEstudo } from "./validacao.js";

/**
 * Passo estrutural da migração v1 -> v2 para os blocos da etapa 2 (#11 a #14 e #27): devolve cópia do estudo com todos os
 * blocos novos presentes na forma "desligado" (ADR 0002, seção 1.1; regras v2, seção 20.1): `cargas_horarias: []`,
 * `unidade_valor: "mensal"`, `horas_aula_mes: null`, a tabela de cada versão movida para `tabelas[0]`,
 * `primeiro_intersticio_meses: null`, `apos_topo: null`, `so_apos_estagio: false` e `estagio: null`. Função pura, idempotente,
 * sem relógio; nenhum valor numérico muda (o motor dá o mesmo resultado, condição de equivalência da seção 20.2).
 * Não troca `versao_formato` (quem troca é o laço de `lerEstudo`). Os blocos das etapas 6 a 8 entram neste passo quando existirem.
 */
export function blocosV2Desligados(doc) {
  const d = structuredClone(doc);
  for (const carr of d.carreiras) {
    carr.cargas_horarias ??= [];
    carr.unidade_valor ??= "mensal";
    carr.horas_aula_mes ??= null;
    for (const cen of carr.cenarios) {
      const r = cen.regras;
      r.versoes = r.versoes.map((v) => {
        if (Object.hasOwn(v, "tabelas")) return v;
        const { carga_horaria, modo, gerador, valores, ...resto } = v;
        const t = { carga_horaria: carga_horaria ?? null, modo };
        if (gerador !== undefined) t.gerador = gerador;
        if (valores !== undefined) t.valores = valores;
        return { ...resto, tabelas: [t] };
      });
      for (const t of r.trilhas) {
        t.primeiro_intersticio_meses ??= null;
        t.apos_topo ??= null;
      }
      for (const p of r.parcelas) p.so_apos_estagio ??= false;
      r.estagio ??= null;
    }
  }
  return d;
}

const RE_ID_TRILHA_V2 = /^[a-z0-9_]{1,20}$/;

/**
 * Id de trilha da v2 (`[a-z0-9_]{1,20}`) a partir do da v1: minúsculas, qualquer outro caractere vira `_`, no máximo 20.
 * Id já válido não muda. Colisão dentro da carreira recebe sufixo `_2`, `_3`... (determinístico, na ordem em que os ids
 * aparecem nos cenários).
 */
function mapaDeIdsDeTrilha(carreira) {
  const mapa = new Map();
  const usados = new Set();
  const ordem = [];
  for (const cen of carreira.cenarios) for (const t of cen.regras.trilhas) if (typeof t.id === "string" && !ordem.includes(t.id)) ordem.push(t.id);
  for (const id of ordem) if (RE_ID_TRILHA_V2.test(id)) { mapa.set(id, id); usados.add(id); }
  for (const id of ordem) {
    if (mapa.has(id)) continue;
    let base = id.toLowerCase().replace(/[^a-z0-9_]/g, "_").slice(0, 20) || "t";
    let novo = base;
    for (let n = 2; usados.has(novo); n++) {
      const suf = `_${n}`;
      novo = base.slice(0, 20 - suf.length) + suf;
    }
    mapa.set(id, novo);
    usados.add(novo);
  }
  return mapa;
}

/** Reescreve os ids de trilha de uma carreira e todas as referências a eles (ADR 0002, 1.3, regra 8). */
function reescreverIdsDeTrilha(carr) {
  // Só quando o estudo usa várias trilhas (mais de 2 no cenário ou mais de 1 por eixo), caso em que o validador exige a forma
  // nova (validacao.js, `usaV2`). Estudo da v1 tem uma trilha por eixo e ids como PROG e PROMO continuam valendo: renomeá-los
  // mudaria nomes e colunas de base sem ganho (desvio registrado no ADR 0002, "Implementação").
  const usaV2 = carr.cenarios.some((cen) => {
    const t = cen.regras.trilhas;
    return t.length > 2 || t.filter((x) => x.eixo === 1).length > 1 || t.filter((x) => x.eixo === 2).length > 1;
  });
  if (!usaV2) return;
  const mapa = mapaDeIdsDeTrilha(carr);
  if ([...mapa].every(([a, b]) => a === b)) return;
  const troca = (id) => (typeof id === "string" && mapa.has(id) ? mapa.get(id) : id);
  const trocaLista = (l) => (Array.isArray(l) ? l.map(troca) : l);
  for (const cen of carr.cenarios) {
    const r = cen.regras;
    for (const t of r.trilhas) t.id = troca(t.id);
    r.nao_acumulacao = trocaLista(r.nao_acumulacao);
    if (r.estagio && Array.isArray(r.estagio.trilhas)) for (const t of r.estagio.trilhas) t.trilha = troca(t.trilha);
    if (Array.isArray(r.eventos)) for (const e of r.eventos) if (Array.isArray(e.trilhas)) e.trilhas = trocaLista(e.trilhas);
  }
  if (Array.isArray(carr.suspensoes)) for (const s of carr.suspensoes) if (Array.isArray(s.trilhas)) s.trilhas = trocaLista(s.trilhas);
  // colunas da base por trilha: meses_cumpridos_<id> e primeiro_ciclo_<id>
  if (carr.base && Array.isArray(carr.base.colunas)) {
    carr.base.colunas = carr.base.colunas.map((c) => {
      const m = typeof c === "string" ? /^(meses_cumpridos_|primeiro_ciclo_)(.+)$/.exec(c) : null;
      return m && mapa.has(m[2]) ? m[1] + mapa.get(m[2]) : c;
    });
  }
}

/**
 * Migração v1 -> v2 (ADR 0002, 2.2). Pura e idempotente, sem relógio: (1) acrescenta os blocos da v2 na forma "desligado"
 * (`blocosV2Desligados` e `suspensoes`, `vpni`, `eventos` e `cargos`); (2) reescreve ids de trilha fora de
 * `[a-z0-9_]{1,20}` e as referências a eles; (3) a tabela de cada versão vai para `tabelas[0]` (em `blocosV2Desligados`).
 * Nenhum valor numérico muda. NÃO troca `versao_formato`: o laço de `lerEstudo` atribui `n + 1` (fecha L-7).
 */
export function migrarV1paraV2(doc) {
  const d = blocosV2Desligados(doc);
  for (const carr of d.carreiras) {
    carr.suspensoes ??= [];
    for (const cen of carr.cenarios) {
      const r = cen.regras;
      r.vpni ??= null;
      r.eventos ??= [];
      r.cargos ??= [];
    }
    reescreverIdsDeTrilha(carr);
  }
  return d;
}

/**
 * Migrações do formato: `MIGRACOES.get(n)` leva a versão n para n + 1 (função pura sobre o objeto lido). O laço de
 * `lerEstudo` grava a versão nova em `versao_formato`.
 */
export const MIGRACOES = new Map([[1, migrarV1paraV2]]);

/** Maior profundidade de aninhamento de `[` e `{` fora de strings, por varredura linear (antes de `JSON.parse`). */
export function profundidadeJson(texto) {
  let prof = 0;
  let max = 0;
  let emTexto = false;
  for (let i = 0; i < texto.length; i++) {
    const c = texto.charCodeAt(i);
    if (emTexto) {
      if (c === 92) i++; // barra invertida: ignora o próximo caractere
      else if (c === 34) emTexto = false;
    } else if (c === 34) emTexto = true;
    else if (c === 91 || c === 123) {
      prof++;
      if (prof > max) max = prof;
    } else if (c === 93 || c === 125) prof--;
  }
  return max;
}

/** Procura chaves proibidas (`__proto__`, `constructor`, `prototype`) em qualquer nível, sem recursão. */
function chavesProibidas(raiz) {
  const achadas = [];
  const pilha = [[raiz, ""]];
  while (pilha.length) {
    const [v, caminho] = pilha.pop();
    if (v === null || typeof v !== "object") continue;
    if (Array.isArray(v)) {
      for (let i = 0; i < v.length; i++) pilha.push([v[i], `${caminho}[${i}]`]);
    } else {
      for (const k of Object.keys(v)) {
        if (CHAVES_PROIBIDAS.has(k)) achadas.push(caminho || "(raiz)");
        else pilha.push([v[k], caminho ? `${caminho}.${k}` : k]);
      }
    }
  }
  return achadas;
}

/**
 * Lê e valida o texto de um estudo JSON v1.
 * Retorna { ok: true, estudo, avisos } ou { ok: false, erros }. Nunca altera estudo algum: quem chama decide gravar.
 */
export function lerEstudo(texto) {
  const falha = (erros) => ({ ok: false, erros });
  if (typeof texto !== "string") return falha([{ codigo: "JSON_INVALIDO", mensagem: "O conteúdo não é texto.", caminho: "" }]);
  if (excedeBytes(texto, LIMITES.bytesArquivo)) {
    return falha([{ codigo: "ARQUIVO_GRANDE_DEMAIS", mensagem: "O arquivo passa de 10 MB e não será lido.", caminho: "" }]);
  }
  if (texto.charCodeAt(0) === 0xfeff) texto = texto.slice(1);
  if (profundidadeJson(texto) > LIMITES.profundidadeJson) {
    return falha([{ codigo: "JSON_PROFUNDO_DEMAIS", mensagem: `O JSON tem mais de ${LIMITES.profundidadeJson} níveis de aninhamento e não será lido.`, caminho: "" }]);
  }
  let doc;
  try {
    doc = JSON.parse(texto);
  } catch (e) {
    return falha([{ codigo: "JSON_INVALIDO", mensagem: `O arquivo não é um JSON válido (${String(e.message).slice(0, 120)}).`, caminho: "" }]);
  }
  if (doc === null || typeof doc !== "object" || Array.isArray(doc)) {
    return falha([{ codigo: "JSON_INVALIDO", mensagem: "O JSON deve ser um objeto com os blocos do estudo.", caminho: "" }]);
  }
  const proibidas = chavesProibidas(doc);
  if (proibidas.length) {
    return falha(proibidas.map((c) => ({ codigo: "CAMPO_PROIBIDO", mensagem: `${c}: o arquivo traz uma chave que não é aceita (__proto__, constructor ou prototype).`, caminho: c })));
  }
  if (doc.formato !== FORMATO) {
    return falha([{ codigo: "FORMATO_DESCONHECIDO", mensagem: `O arquivo não é um estudo do simulador-carreiras (formato esperado: "${FORMATO}").`, caminho: "formato" }]);
  }
  const avisos = [];
  let original = null;
  const v = doc.versao_formato;
  if (typeof v !== "number" || !Number.isSafeInteger(v) || v < 1 || v > VERSAO_FORMATO) {
    return falha([{ codigo: "VERSAO_NAO_SUPORTADA", mensagem: `Versão do formato ${typeof v === "number" ? v : "ausente"} não suportada; esta versão do simulador lê até a ${VERSAO_FORMATO}.`, caminho: "versao_formato" }]);
  }
  for (let n = v; n < VERSAO_FORMATO; n++) {
    const migrar = MIGRACOES.get(n);
    if (!migrar) return falha([{ codigo: "VERSAO_NAO_SUPORTADA", mensagem: `Não há migração da versão ${n} do formato.`, caminho: "versao_formato" }]);
    if (n === 1) original = doc;
    doc = migrar(doc);
    doc.versao_formato = n + 1;
    avisos.push({ codigo: "MIGRADO_DA_V1", mensagem: `O arquivo estava na versão ${n} do formato e foi migrado para a ${n + 1}.`, caminho: "versao_formato" });
  }
  const r = validarEstudo(doc);
  if (!r.ok) return falha(r.erros);
  const resultado = { ok: true, estudo: doc, avisos: avisos.concat(r.avisos) };
  if (original) {
    // Texto v1 canônico do estudo antes da migração: a impressão digital v1 (ADR 0002, 2.3) é o SHA-256 dele.
    resultado.migradoDe = 1;
    try { resultado.textoV1 = serializarEstudoV1(original, { exportadoEm: "2000-01-01T00:00:00Z", compacto: true }); } catch { resultado.textoV1 = null; }
  }
  return resultado;
}

// ------------------------------------------------------------------------------------------- serialização

const ORDEM = {
  raiz: ["formato", "versao_formato", "versao_especificacao", "exportado_em", "tipo_dados", "estudo", "carreiras"],
  estudo: ["nome", "mes_posicao", "exercicios", "revisoes_gerais", "encargos_patronais", "taxa_saida_anual", "tolerancia_conferencia",
    "decimo_terceiro", "ferias_terco", "encargos_incidem", "fixa_integra_remuneracao", "notas", "protecao", "inativos", "lrf", "calendario", "sensibilidade", "grupos", "pacotes", "logos"],
  logos: ["esquerda", "direita"],
  lrf: ["ativo", "esfera", "poder", "estado_com_tcm", "limite_pct_poder", "rcl", "dtp", "inativos_nao_computados_pct", "pacote"],
  lrfRcl: ["base", "exercicios", "quadrimestres", "crescimento_anual"],
  lrfDtp: ["base", "outras", "deducoes"],
  grupo: ["id", "nome", "filhos", "carreiras"],
  pacote: ["id", "nome", "cenarios"],
  sensibilidadeParam: ["id", "variavel", "alvo", "minimo", "maximo"],
  calendario: ["fim_mandato", "duracao_mandato_anos", "eleicoes", "indice_recomposicao_pct", "confirmado_em"],
  inativos: ["ativo", "modo", "indice_sem_paridade", "taxa_extincao_anual", "encargos_pct"],
  // blocos da v2 (etapa 2) sempre no fim de cada nível (ADR 0002, seção 1.3, regra 3)
  carreira: ["id", "nome", "base", "cenarios", "cargas_horarias", "unidade_valor", "horas_aula_mes", "suspensoes", "movimentacao", "base_inativos"],
  cenario: ["id", "nome", "papel", "inicio_vigencia", "enquadramento", "regras", "inativos_acompanham"],
  regras: ["eixos", "versoes", "trilhas", "nao_acumulacao", "parcelas", "estagio", "vpni", "eventos", "cargos"],
  versao: ["inicio_vigencia", "referencia_valores", "carga_horaria", "modo", "gerador", "valores", "tabelas"],
  tabela: ["carga_horaria", "modo", "gerador", "valores"],
  trilha: ["id", "eixo", "passos", "intersticio_meses", "taxa_exito", "atraso_efeito_meses", "regra_posicao_outro_eixo", "primeiro_intersticio_meses", "apos_topo", "desde", "ate", "cota"],
  parcela: ["nome", "tipo", "integra_remuneracao", "codigos", "pct_por_bloco", "bloco_meses", "max_blocos", "faixas", "mes_avaliacao", "taxa_satisfatoria",
    "exige_ultima_satisfatoria", "pct_do_maximo", "teto_conjunto", "so_apos_estagio", "desde", "ate", "aplica_coortes"],
  faixa: ["avaliacoes_minimas", "pct"],
  tetoConjunto: ["com_parcelas", "pct_max"],
  vpni: ["tipos_que_absorvem", "absorcao_pct", "integra_remuneracao", "desde", "ate"],
  suspensao: ["nome", "inicio", "meses", "pct_servidores", "trilhas", "efeito", "inclui_estagio"],
  estagio: ["duracao_meses", "atraso_efeito_meses", "efeito", "trilhas"],
  efeito: ["eixo", "passos", "taxa_exito", "regra_posicao_outro_eixo"],
  enquadramento: ["tipo", "mapa", "criterio", "eixo_prioridade", "saltos", "parcelamento_ganho"],
  saltos: ["eixo", "faixas"],
  evento: ["mes", "tipo", "trilhas", "parcelas"],
  cargo: ["codigo", "nome", "posicao_eixo1", "posicao_eixo2"],
  aposTopo: ["pct", "cada_meses", "max_vezes", "forma", "desde", "ate"],
};

function ordenar(obj, ordem) {
  const saida = {};
  for (const k of ordem) if (Object.hasOwn(obj, k)) saida[k] = obj[k];
  return saida;
}

/** Cópia com as chaves na ordem canônica (o texto exportado não depende da ordem em que a tela montou o objeto). */
function canonico(doc) {
  const d = ordenar(doc, ORDEM.raiz);
  d.estudo = ordenar(doc.estudo, ORDEM.estudo);
  if (doc.estudo.inativos !== undefined && doc.estudo.inativos !== null) d.estudo.inativos = { ...ordenar(doc.estudo.inativos, ORDEM.inativos), ...(Array.isArray(doc.estudo.inativos.indice_sem_paridade) ? { indice_sem_paridade: doc.estudo.inativos.indice_sem_paridade.map((x) => ({ mes: x.mes, percentual: x.percentual })) } : {}) };
  if (doc.estudo.lrf !== undefined && doc.estudo.lrf !== null) {
    const l = ordenar(doc.estudo.lrf, ORDEM.lrf);
    if (l.rcl) l.rcl = { ...ordenar(l.rcl, ORDEM.lrfRcl), ...(Array.isArray(l.rcl.exercicios) ? { exercicios: l.rcl.exercicios.map((x) => ({ exercicio: x.exercicio, valor: x.valor })) } : {}), ...(Array.isArray(l.rcl.quadrimestres) ? { quadrimestres: l.rcl.quadrimestres.map((x) => ({ mes: x.mes, valor: x.valor })) } : {}) };
    if (l.dtp) {
      l.dtp = ordenar(l.dtp, ORDEM.lrfDtp);
      for (const k of ["outras", "deducoes"]) if (Array.isArray(l.dtp[k])) l.dtp[k] = l.dtp[k].map((x) => ({ exercicio: x.exercicio, valor: x.valor }));
    }
    d.estudo.lrf = l;
  }
  if (doc.estudo.calendario !== undefined && doc.estudo.calendario !== null) {
    const c = ordenar(doc.estudo.calendario, ORDEM.calendario);
    if (Array.isArray(c.eleicoes)) c.eleicoes = c.eleicoes.map((e) => ({ data_eleicao: e.data_eleicao, data_posse: e.data_posse, ...(e.origem !== undefined ? { origem: e.origem } : {}) }));
    if (Array.isArray(c.indice_recomposicao_pct)) c.indice_recomposicao_pct = c.indice_recomposicao_pct.map((x) => ({ exercicio: x.exercicio, percentual: x.percentual }));
    d.estudo.calendario = c;
  }
  if (doc.estudo.sensibilidade !== undefined && doc.estudo.sensibilidade !== null) {
    d.estudo.sensibilidade = { parametros: (doc.estudo.sensibilidade.parametros ?? []).map((p) => {
      const o = ordenar(p, ORDEM.sensibilidadeParam);
      if (o.alvo && typeof o.alvo === "object") o.alvo = { ...(o.alvo.carreira !== undefined ? { carreira: o.alvo.carreira } : {}), ...(o.alvo.trilha !== undefined ? { trilha: o.alvo.trilha } : {}) };
      return o;
    }) };
  }
  if (Array.isArray(doc.estudo.grupos)) {
    const g = (n) => ({ ...ordenar(n, ORDEM.grupo), ...(Array.isArray(n.filhos) ? { filhos: n.filhos.map(g) } : {}), ...(Array.isArray(n.carreiras) ? { carreiras: n.carreiras.slice() } : {}) });
    d.estudo.grupos = doc.estudo.grupos.map(g);
  }
  if (doc.estudo.logos !== undefined && doc.estudo.logos !== null) d.estudo.logos = ordenar(doc.estudo.logos, ORDEM.logos);
  if (Array.isArray(doc.estudo.pacotes)) {
    d.estudo.pacotes = doc.estudo.pacotes.map((p) => ({ ...ordenar(p, ORDEM.pacote), cenarios: (p.cenarios ?? []).map((x) => ({ carreira: x.carreira, cenario: x.cenario })) }));
  }
  d.carreiras = doc.carreiras.map((c) => {
    const carr = ordenar(c, ORDEM.carreira);
    carr.base = { colunas: c.base.colunas.slice(), linhas: c.base.linhas.map((l) => l.slice()) };
    if (Array.isArray(carr.cargas_horarias)) carr.cargas_horarias = c.cargas_horarias.slice();
    if (Array.isArray(carr.suspensoes)) carr.suspensoes = c.suspensoes.map((s) => ordenar({ ...s, trilhas: Array.isArray(s.trilhas) ? s.trilhas.slice() : s.trilhas }, ORDEM.suspensao));
    if (carr.base_inativos !== undefined && carr.base_inativos !== null) carr.base_inativos = { colunas: c.base_inativos.colunas.slice(), linhas: c.base_inativos.linhas.map((l) => l.slice()) };
    if (carr.movimentacao !== undefined && carr.movimentacao !== null) carr.movimentacao = JSON.parse(JSON.stringify(c.movimentacao));
    if (Array.isArray(carr.horas_aula_mes)) carr.horas_aula_mes = c.horas_aula_mes.map((h) => ({ carga_horaria: h.carga_horaria, horas: h.horas }));
    carr.cenarios = c.cenarios.map((cen) => {
      const x = ordenar(cen, ORDEM.cenario);
      x.regras = ordenar(cen.regras, ORDEM.regras);
      x.regras.versoes = cen.regras.versoes.map((v) => {
        const ov = ordenar(v, ORDEM.versao);
        if (Array.isArray(v.tabelas)) ov.tabelas = v.tabelas.map((t) => ordenar(t, ORDEM.tabela));
        return ov;
      });
      x.regras.trilhas = cen.regras.trilhas.map((t) => {
        const ot = ordenar(t, ORDEM.trilha);
        if (t.apos_topo !== undefined && t.apos_topo !== null) ot.apos_topo = ordenar(t.apos_topo, ORDEM.aposTopo);
        return ot;
      });
      x.regras.parcelas = cen.regras.parcelas.map((p) => {
        const op = ordenar(p, ORDEM.parcela);
        if (Array.isArray(p.faixas)) op.faixas = p.faixas.map((f) => ordenar(f, ORDEM.faixa));
        if (p.teto_conjunto !== undefined && p.teto_conjunto !== null) op.teto_conjunto = { ...ordenar(p.teto_conjunto, ORDEM.tetoConjunto), com_parcelas: p.teto_conjunto.com_parcelas.slice() };
        return op;
      });
      if (cen.regras.vpni !== undefined && cen.regras.vpni !== null) x.regras.vpni = { ...ordenar(cen.regras.vpni, ORDEM.vpni), tipos_que_absorvem: cen.regras.vpni.tipos_que_absorvem.slice() };
      if (cen.regras.estagio !== undefined && cen.regras.estagio !== null) {
        const e = cen.regras.estagio;
        x.regras.estagio = { ...ordenar(e, ORDEM.estagio), efeito: ordenar(e.efeito, ORDEM.efeito), trilhas: e.trilhas.map((t) => ({ trilha: t.trilha, modo: t.modo })) };
      }
      if (cen.enquadramento !== undefined && cen.enquadramento !== null) {
        const q = ordenar(cen.enquadramento, ORDEM.enquadramento);
        if (q.saltos !== undefined && q.saltos !== null) q.saltos = { ...ordenar(q.saltos, ORDEM.saltos), faixas: q.saltos.faixas.map((f) => ({ tempo_minimo_meses: f.tempo_minimo_meses, passos: f.passos })) };
        if (Array.isArray(q.parcelamento_ganho)) q.parcelamento_ganho = q.parcelamento_ganho.map((f) => ({ meses_apos_vigencia: f.meses_apos_vigencia, pct_acumulado: f.pct_acumulado }));
        x.enquadramento = q;
      }
      if (Array.isArray(cen.regras.eventos)) x.regras.eventos = cen.regras.eventos.map((e) => ordenar({ ...e, ...(Array.isArray(e.trilhas) ? { trilhas: e.trilhas.slice() } : {}), ...(Array.isArray(e.parcelas) ? { parcelas: e.parcelas.slice() } : {}) }, ORDEM.evento));
      if (Array.isArray(cen.regras.cargos)) x.regras.cargos = cen.regras.cargos.map((g) => ordenar(g, ORDEM.cargo));
      return x;
    });
    return carr;
  });
  return d;
}

function ehPrimitivo(v) {
  return v === null || typeof v !== "object";
}

function escrever(v, nivel) {
  const recuo = "  ".repeat(nivel);
  if (ehPrimitivo(v)) return JSON.stringify(v);
  if (Array.isArray(v)) {
    if (v.length === 0) return "[]";
    if (v.every(ehPrimitivo)) return `[${v.map((x) => JSON.stringify(x)).join(", ")}]`;
    const itens = v.map((x) => {
      if (Array.isArray(x) && x.every(ehPrimitivo)) return `${recuo}  ${escrever(x, 0)}`; // linha da base ou da tabela, numa linha só
      return `${recuo}  ${escrever(x, nivel + 1)}`;
    });
    return `[\n${itens.join(",\n")}\n${recuo}]`;
  }
  const chaves = Object.keys(v);
  if (chaves.length === 0) return "{}";
  if (chaves.length <= 3 && chaves.every((k) => ehPrimitivo(v[k]))) {
    return `{${chaves.map((k) => `${JSON.stringify(k)}: ${JSON.stringify(v[k])}`).join(", ")}}`;
  }
  const itens = chaves.map((k) => `${recuo}  ${JSON.stringify(k)}: ${escrever(v[k], nivel + 1)}`);
  return `{\n${itens.join(",\n")}\n${recuo}}`;
}

/**
 * Serializa o estudo em texto JSON v1, com chaves em ordem canônica (mesma entrada, mesmo texto).
 * `exportadoEm` vem da tela (ISO 8601): o motor não lê o relógio. `compacto: true` gera uma linha só (Firestore).
 */
export function serializarEstudo(estudo, { exportadoEm, compacto = false } = {}) {
  const copia = canonico(estudo);
  copia.formato = FORMATO;
  copia.versao_formato = VERSAO_FORMATO;
  copia.versao_especificacao = VERSAO_ESPECIFICACAO;
  if (exportadoEm !== undefined) copia.exportado_em = exportadoEm;
  const final = ordenar(copia, ORDEM.raiz);
  return compacto ? JSON.stringify(final) : `${escrever(final, 0)}\n`;
}

