// Serializador do formato v1, CONGELADO (ADR 0002, seção 2.3). Serve só para calcular a impressão digital v1 de um
// estudo lido em v1, para o usuário comparar com o código do último JSON exportado antes da migração. Não escreve
// estudo novo, não recebe blocos da v2 e não deve ser alterado: copiado, sem mudança de lógica, do `formato.js` da v1.1
// (commit 582ac51c~1). Mudar a ordem ou a forma do texto muda a impressão digital v1 e quebra o teste de impressão digital.
import { FORMATO } from "./constantes.js";

export const VERSAO_FORMATO_V1 = 1;
export const VERSAO_ESPECIFICACAO_V1 = "2026-10-23";

// ------------------------------------------------------------------------------------------- serialização

const ORDEM = {
  raiz: ["formato", "versao_formato", "versao_especificacao", "exportado_em", "tipo_dados", "estudo", "carreiras"],
  estudo: ["nome", "mes_posicao", "exercicios", "revisoes_gerais", "encargos_patronais", "taxa_saida_anual", "tolerancia_conferencia",
    "decimo_terceiro", "ferias_terco", "encargos_incidem", "fixa_integra_remuneracao", "notas"],
  carreira: ["id", "nome", "base", "cenarios"],
  cenario: ["id", "nome", "papel", "inicio_vigencia", "enquadramento", "regras"],
  regras: ["eixos", "versoes", "trilhas", "nao_acumulacao", "parcelas"],
  versao: ["inicio_vigencia", "referencia_valores", "carga_horaria", "modo", "gerador", "valores"],
  trilha: ["id", "eixo", "passos", "intersticio_meses", "taxa_exito", "atraso_efeito_meses", "regra_posicao_outro_eixo"],
  parcela: ["nome", "tipo", "integra_remuneracao", "codigos", "pct_por_bloco", "bloco_meses", "max_blocos"],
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
  d.carreiras = doc.carreiras.map((c) => {
    const carr = ordenar(c, ORDEM.carreira);
    carr.base = { colunas: c.base.colunas.slice(), linhas: c.base.linhas.map((l) => l.slice()) };
    carr.cenarios = c.cenarios.map((cen) => {
      const x = ordenar(cen, ORDEM.cenario);
      x.regras = ordenar(cen.regras, ORDEM.regras);
      x.regras.versoes = cen.regras.versoes.map((v) => ordenar(v, ORDEM.versao));
      x.regras.trilhas = cen.regras.trilhas.map((t) => ordenar(t, ORDEM.trilha));
      x.regras.parcelas = cen.regras.parcelas.map((p) => ordenar(p, ORDEM.parcela));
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
export function serializarEstudoV1(estudo, { exportadoEm, compacto = false } = {}) {
  const copia = canonico(estudo);
  copia.formato = FORMATO;
  copia.versao_formato = VERSAO_FORMATO_V1;
  copia.versao_especificacao = VERSAO_ESPECIFICACAO_V1;
  if (exportadoEm !== undefined) copia.exportado_em = exportadoEm;
  const final = ordenar(copia, ORDEM.raiz);
  return compacto ? JSON.stringify(final) : `${escrever(final, 0)}\n`;
}

