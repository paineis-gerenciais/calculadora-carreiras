// Base de inativos e pensionistas (etapa 6, PR 2, #15): planilha própria por carreira, sem dado pessoal. Regras: docs/dados/
// regras-calculo-v2-populacao-fiscal.md, seções 6.1 e 20. Mesmas convenções da base de ativos (recusa total em qualquer erro).
import { LIMITES, TERMOS_PROIBIDOS, TIPOS_DADOS } from "./constantes.js";
import { contextoBase, lerCSV } from "./base.js";
import { mesValido } from "./numero.js";
import { Coletor, citar, normalizarColuna } from "./texto.js";

export { lerCSV };

/** Colunas permitidas da base de inativos no JSON (`carreira.base_inativos.colunas`). */
export const COLUNAS_INATIVOS_JSON = Object.freeze([
  "codigo_registro", "tipo_beneficio", "posicao_eixo1", "posicao_eixo2", "paridade", "percentual_beneficio", "quantidade",
  "valor_parcela_fixa", "valor_base_beneficio", "carga_horaria",
]);
/** Colunas da planilha (CSV): as do JSON mais as três implícitas no JSON. */
export const COLUNAS_INATIVOS_PLANILHA = Object.freeze([...COLUNAS_INATIVOS_JSON, "carreira", "mes_posicao", "tipo_dados"]);
export const COLUNAS_INATIVOS_OBRIGATORIAS_JSON = Object.freeze(["codigo_registro", "tipo_beneficio", "posicao_eixo1", "posicao_eixo2", "paridade", "percentual_beneficio"]);
export const COLUNAS_INATIVOS_OBRIGATORIAS = Object.freeze([...COLUNAS_INATIVOS_OBRIGATORIAS_JSON, "carreira", "mes_posicao", "tipo_dados"]);
export const TIPOS_BENEFICIO = Object.freeze(["aposentado", "pensionista"]);

const RE_CODIGO = /^[A-Za-z0-9][A-Za-z0-9_-]{0,19}$/;
const RE_CPF = /^(\d{11}|\d{3}\.?\d{3}\.?\d{3}-?\d{2})$/;
const RE_VALOR = /^\d{1,9}([.,]\d{1,2})?$/;
const RE_PCT = /^\d{1,3}([.,]\d{1,2})?$/;
const RE_QTD = /^\d{1,9}$/;
const RE_INTEIRO = /^\d{1,9}$/;

const emCentavos = (txt) => {
  const [i, f = ""] = txt.replace(",", ".").split(".");
  return Number(i) * 100 + Number((f + "00").slice(0, 2));
};

/** Contexto da validação: o da base de ativos mais o que a base de inativos consulta. `null` se a carreira não existe. */
export function contextoInativos(doc, carreiraId) {
  const base = contextoBase(doc, carreiraId);
  if (base === null) return null;
  const carr = doc.carreiras.find((c) => c.id === carreiraId);
  const col = Array.isArray(carr.base?.colunas) ? carr.base.colunas.indexOf("codigo_registro") : -1;
  const codigosAtivos = new Set();
  if (col >= 0 && Array.isArray(carr.base.linhas)) for (const l of carr.base.linhas) if (Array.isArray(l) && typeof l[col] === "string") codigosAtivos.add(l[col]);
  return { ...base, codigosAtivos };
}

/**
 * Valida os textos de uma linha da base de inativos. `v(coluna)` devolve o texto aparado; `emitir(coluna, codigo, mensagem)`.
 * Retorna `{ ok, linha, avisos: [[coluna, codigo, mensagem]] }`; `linha` = `{ codigo, tipo, p1, p2, paridade, pct, q, fixaCent, vbCent? }`.
 */
export function validarCelulasInativos(ctx, v, emitir, { checarMeta = true } = {}) {
  let ok = true;
  const erro = (col, cod, msg) => {
    ok = false;
    emitir(col, cod, msg);
  };
  const avisos = [];
  const codigo = v("codigo_registro");
  if (RE_CPF.test(codigo)) erro("codigo_registro", "CODIGO_REGISTRO_INVALIDO", "o código parece um CPF; use um código sequencial que não identifique a pessoa");
  else if (!RE_CODIGO.test(codigo)) erro("codigo_registro", "CODIGO_REGISTRO_INVALIDO", "use 1 a 20 caracteres: letras, números, '_' ou '-', começando por letra ou número");
  else if (ctx.codigosAtivos.has(codigo)) erro("codigo_registro", "VALOR_DUPLICADO", "código já usado na base de ativos da carreira (os códigos são únicos entre as duas bases)");
  // carga horária (como na base de ativos): obrigatória e da lista quando a carreira tem tabelas por carga; vazia quando não tem
  const tcarga = v("carga_horaria");
  let carga = null;
  if (ctx.cargas.length > 0) {
    if (tcarga === "") erro("carga_horaria", "CARGA_HORARIA_INVALIDA", `obrigatória: a carreira tem tabelas por carga (${ctx.cargas.join(", ")})`);
    else if (!RE_INTEIRO.test(tcarga) || !ctx.cargas.includes(Number(tcarga))) erro("carga_horaria", "CARGA_HORARIA_INVALIDA", `${citar(tcarga)} não é uma das cargas da carreira (${ctx.cargas.join(", ")})`);
    else carga = Number(tcarga);
  } else if (tcarga !== "") erro("carga_horaria", "CARGA_HORARIA_INVALIDA", "a carreira não tem tabelas por carga");
  if (checarMeta && v("carreira") !== ctx.nome) erro("carreira", "VALOR_FORA_DO_LIMITE", `deve ser igual ao nome da carreira do estudo (${citar(ctx.nome)})`);
  const tipo = v("tipo_beneficio");
  if (!TIPOS_BENEFICIO.includes(tipo)) erro("tipo_beneficio", "FORMATO_INVALIDO", "use 'aposentado' ou 'pensionista'");
  const p1 = v("posicao_eixo1");
  const p2 = v("posicao_eixo2");
  if (ctx.idx1.get(p1) === undefined) erro("posicao_eixo1", "INATIVOS_POSICAO_INEXISTENTE", `posição inexistente na tabela do cenário atual (${citar(p1)})`);
  if (ctx.idx2.get(p2) === undefined) erro("posicao_eixo2", "INATIVOS_POSICAO_INEXISTENTE", `posição inexistente na tabela do cenário atual (${citar(p2)})`);
  const tp = v("paridade");
  let paridade = null;
  if (tp === "sim") paridade = true;
  else if (tp === "nao") paridade = false;
  else erro("paridade", "FORMATO_INVALIDO", "use 'sim' ou 'nao'");
  const tpc = v("percentual_beneficio");
  let pct = null;
  if (!RE_PCT.test(tpc)) erro("percentual_beneficio", "FORMATO_INVALIDO", "número de 0,01 a 100 com até 2 casas decimais");
  else {
    const c = emCentavos(tpc);
    if (c < 1 || c > 10000) erro("percentual_beneficio", "VALOR_FORA_DO_LIMITE", "use de 0,01 a 100");
    else pct = c;
  }
  let q = 1;
  const tq = v("quantidade");
  if (tq !== "") {
    if (!RE_QTD.test(tq) || Number(tq) < 1 || Number(tq) > LIMITES.quantidadeMax) erro("quantidade", "VALOR_FORA_DO_LIMITE", `use um inteiro de 1 a ${LIMITES.quantidadeMax}`);
    else q = Number(tq);
  }
  let fixa = 0;
  const vf = v("valor_parcela_fixa");
  if (vf !== "") {
    if (!RE_VALOR.test(vf)) erro("valor_parcela_fixa", "FORMATO_INVALIDO", "número com até 2 casas decimais, sem separador de milhar");
    else {
      fixa = emCentavos(vf);
      if (BigInt(fixa) > LIMITES.parcelaFixaMaxCentavos) erro("valor_parcela_fixa", "VALOR_FORA_DO_LIMITE", "acima de R$ 1.000.000,00");
    }
  }
  let vb = null;
  const tvb = v("valor_base_beneficio");
  if (tvb !== "") {
    if (!RE_VALOR.test(tvb)) erro("valor_base_beneficio", "FORMATO_INVALIDO", "número com até 2 casas decimais, sem separador de milhar");
    else {
      const c = emCentavos(tvb);
      if (c < 1 || c > 99999999) erro("valor_base_beneficio", "VALOR_FORA_DO_LIMITE", "use de R$ 0,01 a R$ 999.999,99");
      else if (paridade === true) erro("valor_base_beneficio", "INATIVOS_PARIDADE_COM_VALOR_BASE", "só vale para benefício sem paridade (com paridade o valor vem da tabela)");
      else {
        vb = c;
        avisos.push(["valor_base_beneficio", "INATIVOS_VALOR_BASE_AGRUPAR", "o valor do benefício quase identifica a pessoa: agrupe linhas antes de importar"]);
        if (fixa > 0) avisos.push(["valor_parcela_fixa", "INATIVOS_FIXA_IGNORADA", "com valor_base_beneficio a parcela fixa é ignorada (o valor base já a inclui)"]);
      }
    }
  }
  if (checarMeta) {
    const mp = v("mes_posicao");
    if (!mesValido(mp)) erro("mes_posicao", "FORMATO_INVALIDO", "use o formato AAAA-MM");
    else if (mp !== ctx.mesPosicao) erro("mes_posicao", "VALOR_FORA_DO_LIMITE", `diferente do mês da posição do estudo (${ctx.mesPosicao})`);
    const td = v("tipo_dados");
    if (!TIPOS_DADOS.includes(td)) erro("tipo_dados", "FORMATO_INVALIDO", "use 'ficticio' ou 'real_anonimizado'");
    else if (td !== ctx.tipoDados) erro("tipo_dados", "TIPO_DADOS_DIVERGENTE", `diferente do tipo de dados do estudo (${ctx.tipoDados})`);
  }
  const kEstudo = ctx.k;
  if (q < kEstudo) avisos.push(["quantidade", "GRUPO_PEQUENO", `grupo com menos de ${kEstudo} beneficiários: risco de identificar alguém (agrupe a linha)`]);
  const linha = ok ? { codigo, tipo, p1, p2, paridade, pct, q, fixaCent: fixa } : null;
  if (linha !== null && vb !== null) linha.vbCent = vb;
  if (linha !== null && carga !== null) linha.carga = carga;
  return { ok, linha, avisos };
}

/**
 * Valida a planilha de inativos (recusa total). `cabecalho`: nomes; `linhas`: listas de textos; `estudo`: JSON já validado.
 * Retorna `{ ok, erros, avisos, linhas }` com `linhas` normalizadas (vazias se houver erro).
 */
export function validarBaseInativos(cabecalho, linhas, { estudo, carreiraId, numerosLinha } = {}) {
  const erros = new Coletor(LIMITES.errosRelatados);
  const avisos = new Coletor(LIMITES.errosRelatados);
  const E = (linha, coluna, codigo, msg) => {
    const onde = linha ? `Linha ${linha}` : "Arquivo";
    erros.add({ codigo, linha, coluna, mensagem: `${onde}${coluna ? `, coluna ${citar(coluna)}` : ""}: ${msg}.` });
  };
  const linhasOk = [];
  const fim = () => {
    const lista = erros.itens.slice();
    const av = avisos.itens.slice();
    if (erros.omitidos > 0) lista.push({ codigo: "ERROS_OMITIDOS", linha: 0, coluna: "", mensagem: `Mais ${erros.omitidos} erros não foram listados.` });
    if (avisos.omitidos > 0) av.push({ codigo: "ERROS_OMITIDOS", linha: 0, coluna: "", mensagem: `Mais ${avisos.omitidos} avisos não foram listados.` });
    return { ok: erros.total === 0, erros: lista, avisos: av, linhas: erros.total === 0 ? linhasOk : [] };
  };
  const ctx = estudo && Array.isArray(estudo.carreiras) ? contextoInativos(estudo, carreiraId) : null;
  if (ctx === null) {
    E(0, "", "CAMPO_AUSENTE", "carreira do estudo não encontrada");
    return fim();
  }
  if (!Array.isArray(cabecalho) || !Array.isArray(linhas)) {
    E(0, "", "CSV_INVALIDO", "cabeçalho e linhas devem ser listas");
    return fim();
  }
  const conhecidas = new Set(COLUNAS_INATIVOS_PLANILHA);
  const posicaoColuna = new Map();
  cabecalho.forEach((col, i) => {
    if (typeof col !== "string") return;
    if (conhecidas.has(col)) {
      if (posicaoColuna.has(col)) E(1, col, "VALOR_DUPLICADO", "coluna repetida");
      posicaoColuna.set(col, i);
      return;
    }
    const nc = normalizarColuna(col);
    const proibida = TERMOS_PROIBIDOS.some((p) => p === nc || (p.length > 3 && nc.includes(p)));
    if (proibida) E(1, col, "CAMPO_PROIBIDO", "campo identificador proibido");
    else E(1, col, "CAMPO_DESCONHECIDO", "coluna desconhecida (a importação aceita só as colunas do modelo de inativos)");
  });
  for (const col of COLUNAS_INATIVOS_OBRIGATORIAS) if (!posicaoColuna.has(col)) E(1, col, "CAMPO_AUSENTE", "coluna obrigatória ausente");
  if (ctx.cargas.length > 0 && !posicaoColuna.has("carga_horaria")) E(1, "carga_horaria", "CARGA_HORARIA_INVALIDA", `a carreira tem tabelas por carga (${ctx.cargas.join(", ")}): informe a coluna carga_horaria`);
  if (linhas.length === 0) E(0, "", "BASE_VAZIA", "arquivo sem linhas de dados");
  if (linhas.length > LIMITES.linhasBase) E(0, "", "VALOR_FORA_DO_LIMITE", `mais de ${LIMITES.linhasBase} linhas`);
  if (erros.total > 0) return fim();
  const vistos = new Set();
  const metas = { mes_posicao: new Set(), tipo_dados: new Set() };
  linhas.forEach((cels, i) => {
    const n = numerosLinha && numerosLinha[i] ? numerosLinha[i] : i + 2;
    if (!Array.isArray(cels) || cels.length !== cabecalho.length) {
      E(n, "", "CSV_INVALIDO", `a linha tem ${Array.isArray(cels) ? cels.length : 0} colunas e o cabeçalho tem ${cabecalho.length}`);
      return;
    }
    const v = (col) => {
      const p = posicaoColuna.get(col);
      return p === undefined ? "" : String(cels[p] ?? "").trim();
    };
    const r = validarCelulasInativos(ctx, v, (col, cod, msg) => E(n, col, cod, msg));
    const cod = v("codigo_registro");
    if (vistos.has(cod)) E(n, "codigo_registro", "VALOR_DUPLICADO", "código repetido");
    vistos.add(cod);
    metas.mes_posicao.add(v("mes_posicao"));
    metas.tipo_dados.add(v("tipo_dados"));
    for (const [col, codigo, msg] of r.avisos) avisos.add({ codigo, linha: n, coluna: col, mensagem: `Linha ${n}, coluna ${citar(col)}: ${msg}.` });
    if (r.ok) linhasOk.push(r.linha);
  });
  for (const [col, vs] of Object.entries(metas)) {
    if (vs.size > 1) E(0, col, col === "tipo_dados" ? "TIPO_DADOS_DIVERGENTE" : "VALOR_FORA_DO_LIMITE", "valores diferentes no mesmo arquivo");
  }
  return fim();
}

/** Junta as linhas iguais em tudo que entra no cálculo, somando `quantidade`; códigos `I0001`... (os originais não são guardados). */
export function agruparBaseInativos(linhas) {
  const grupos = new Map();
  for (const l of linhas) {
    const chave = [l.tipo, l.p1, l.p2, l.paridade ? 1 : 0, l.pct, l.fixaCent, l.vbCent ?? "", l.carga ?? ""].join("\u0001");
    const g = grupos.get(chave);
    if (g) g.q += l.q;
    else grupos.set(chave, { ...l, q: l.q });
  }
  const largura = Math.max(4, String(grupos.size).length);
  let k = 0;
  const saida = [];
  for (const g of grupos.values()) {
    k++;
    saida.push({ ...g, codigo: `I${String(k).padStart(largura, "0")}` });
  }
  const agrupadas = linhas.length - saida.length;
  const avisos = agrupadas > 0
    ? [{ codigo: "LINHAS_AGRUPADAS", mensagem: `${agrupadas} linhas iguais foram juntadas em outras, somando a quantidade (${linhas.length} para ${saida.length} linhas).` }]
    : [];
  return { linhas: saida, agrupadas, avisos };
}

/** Linha normalizada -> linha do JSON (`COLUNAS_INATIVOS_JSON`): textos e inteiros. */
export function linhaInativosParaJson(l) {
  const dec = (c) => `${Math.floor(c / 100)}.${String(c % 100).padStart(2, "0")}`;
  return [l.codigo, l.tipo, l.p1, l.p2, l.paridade ? "sim" : "nao", dec(l.pct), l.q, l.fixaCent > 0 ? dec(l.fixaCent) : null, l.vbCent ? dec(l.vbCent) : null, l.carga ?? null];
}

/**
 * Valida `carreira.base_inativos` do JSON (chamada de `validarEstudo` com as regras íntegras). `V` é o validador de `validacao.js`.
 * Devolve as colunas e as linhas normalizadas para o cálculo (`null` se houver erro).
 */
export function validarBaseInativosJson(V, doc, carr, caminho, paraCalculo) {
  const base = carr.base_inativos;
  if (base === null || base === undefined) return null;
  if (!V.objeto(base, caminho, ["colunas", "linhas"])) return null;
  const ctx = contextoInativos(doc, carr.id);
  if (!ctx) return null;
  if (!V.lista(base.colunas, `${caminho}.colunas`, COLUNAS_INATIVOS_OBRIGATORIAS_JSON.length, COLUNAS_INATIVOS_JSON.length)) return null;
  const pos = new Map();
  let okCol = true;
  base.colunas.forEach((col, i) => {
    if (typeof col !== "string" || !COLUNAS_INATIVOS_JSON.includes(col)) {
      const nc = typeof col === "string" ? normalizarColuna(col) : "";
      const proibida = nc !== "" && TERMOS_PROIBIDOS.some((p) => p === nc || (p.length > 3 && nc.includes(p)));
      V.erro(proibida ? "CAMPO_PROIBIDO" : typeof col === "string" ? "CAMPO_DESCONHECIDO" : "FORMATO_INVALIDO", `${caminho}.colunas[${i}]: coluna não aceita ${citar(col)}.`, `${caminho}.colunas[${i}]`);
      okCol = false;
    } else if (pos.has(col)) {
      V.erro("VALOR_DUPLICADO", `${caminho}.colunas[${i}]: a coluna ${citar(col)} se repete.`, `${caminho}.colunas[${i}]`);
      okCol = false;
    } else pos.set(col, i);
  });
  for (const col of COLUNAS_INATIVOS_OBRIGATORIAS_JSON) {
    if (okCol && !pos.has(col)) {
      V.erro("CAMPO_AUSENTE", `${caminho}.colunas: falta a coluna obrigatória "${col}".`, `${caminho}.colunas`);
      okCol = false;
    }
  }
  if (okCol && ctx.cargas.length > 0 && !pos.has("carga_horaria")) {
    V.erro("CARGA_HORARIA_INVALIDA", `${caminho}.colunas: a carreira tem tabelas por carga (${ctx.cargas.join(", ")}): informe a coluna carga_horaria.`, `${caminho}.colunas`);
    okCol = false;
  }
  if (!okCol) return null;
  if (!V.lista(base.linhas, `${caminho}.linhas`, 0, LIMITES.linhasBase)) return null;
  if (base.linhas.length === 0) {
    if (paraCalculo) return null;
    return null;
  }
  const vistos = new Set();
  let houveErro = false;
  base.linhas.forEach((cels, i) => {
    const c = `${caminho}.linhas[${i}]`;
    if (!Array.isArray(cels) || cels.length !== base.colunas.length) {
      houveErro = true;
      return V.erro("FORMATO_INVALIDO", `${c}: a linha deve ter ${base.colunas.length} valores, um por coluna.`, c);
    }
    const textos = new Map();
    let tipoOk = true;
    base.colunas.forEach((col, k) => {
      const x = cels[k];
      const t = x === null ? "" : typeof x === "number" ? (Number.isSafeInteger(x) ? String(x) : null) : typeof x === "string" ? x : null;
      if (t === null) {
        V.erro("FORMATO_INVALIDO", `${c}[${k}] (${col}): valor de tipo inválido (use texto, inteiro ou nulo).`, `${c}[${k}]`);
        tipoOk = false;
      } else textos.set(col, t.trim());
    });
    if (!tipoOk) {
      houveErro = true;
      return;
    }
    const v = (col) => textos.get(col) ?? "";
    const caminhoCol = (col) => `${c}[${pos.get(col) ?? 0}]`;
    const r = validarCelulasInativos(ctx, v, (col, cod, msg) => {
      houveErro = true;
      V.erro(cod, `${c} (${col}): ${msg}.`, col ? caminhoCol(col) : c);
    }, { checarMeta: false });
    const cod = v("codigo_registro");
    if (/[A-Za-z]{4}/.test(cod)) V.aviso("CODIGO_REGISTRO_SUSPEITO", `${c} (codigo_registro): o código ${citar(cod)} tem cara de nome; use um código sequencial como I0001 (a planilha troca os códigos ao importar).`, caminhoCol("codigo_registro"));
    if (vistos.has(cod)) {
      houveErro = true;
      V.erro("VALOR_DUPLICADO", `${c} (codigo_registro): código repetido (${citar(cod)}).`, caminhoCol("codigo_registro"));
    }
    vistos.add(cod);
    for (const [col, codigoAviso, msg] of r.avisos) V.aviso(codigoAviso, `${c} (${col}): ${msg}.`, caminhoCol(col));
  });
  void houveErro;
  return null;
}

/** Linhas normalizadas da base de inativos de uma carreira (já validada): usadas pelo cálculo. */
export function linhasNormalizadasInativos(doc, carr) {
  const base = carr.base_inativos;
  if (!base || !Array.isArray(base.linhas) || base.linhas.length === 0) return [];
  const ctx = contextoInativos(doc, carr.id);
  const pos = new Map(base.colunas.map((c, i) => [c, i]));
  return base.linhas.map((cels) => {
    const v = (col) => {
      const p = pos.get(col);
      if (p === undefined) return "";
      const x = cels[p];
      return x === null || x === undefined ? "" : String(x).trim();
    };
    return validarCelulasInativos(ctx, v, () => {}, { checarMeta: false }).linha;
  });
}
