// Quais partes do estudo mudaram entre duas versões (trilha de auditoria, ADR 0002, 3.5). Devolve só caminhos de alto nível, sem valores
// e sem nomes digitados pelo usuário: "lrf", "sensibilidade", "carreiras[1].cenarios", "pacotes", "logos". Função pura.

export const MAX_CAMPOS_TRILHA = 12;
const MAX_TAMANHO_CAMPO = 40;
const CAMPO_RE = /^[a-z_0-9[\].]{1,40}$/;
const IGNORADOS_RAIZ = new Set(['formato', 'versao_formato', 'versao_especificacao', 'exportado_em', 'estudo', 'carreiras']);
const IGNORADOS_ESTUDO = new Set(['versao_especificacao']);

const igual = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const chaves = (...objs) => [...new Set(objs.flatMap((o) => (o && typeof o === 'object' ? Object.keys(o) : [])))].sort();

/** Caminhos que mudaram de `antes` para `depois` (estudos no formato do app), ordenados e sem repetição, no máximo MAX_CAMPOS_TRILHA. */
export function camposAlterados(antes, depois) {
  const saida = new Set();
  if (!antes || !depois) return [];
  for (const k of chaves(antes, depois)) {
    if (!IGNORADOS_RAIZ.has(k) && !igual(antes[k], depois[k])) saida.add(k);
  }
  for (const k of chaves(antes.estudo, depois.estudo)) {
    if (!IGNORADOS_ESTUDO.has(k) && !igual(antes.estudo?.[k], depois.estudo?.[k])) saida.add(k);
  }
  const ac = Array.isArray(antes.carreiras) ? antes.carreiras : [];
  const dc = Array.isArray(depois.carreiras) ? depois.carreiras : [];
  const porId = new Map(ac.map((c) => [c?.id, c]));
  if (ac.some((c) => !dc.some((d) => d?.id === c?.id))) saida.add('carreiras'); // carreira removida
  dc.forEach((c, i) => {
    const velha = porId.get(c?.id);
    if (!velha) { saida.add(`carreiras[${i}]`); return; }
    for (const k of chaves(velha, c)) if (!igual(velha[k], c[k])) saida.add(`carreiras[${i}].${k}`);
  });
  if (ac.length === dc.length && ac.every((c, i) => c?.id === dc[i]?.id) === false && !saida.has('carreiras')) saida.add('carreiras'); // só mudou a ordem
  let lista = [...saida].filter((c) => CAMPO_RE.test(c) && c.length <= MAX_TAMANHO_CAMPO).sort();
  if (lista.length > MAX_CAMPOS_TRILHA) lista = [...new Set(lista.map((c) => c.replace(/(\])\..*$/, '$1')))].sort();
  // AC-2: ainda demais, as carreiras viram `carreiras`, e o corte abaixo nunca a retira: nenhuma carreira some sem aviso.
  if (lista.length > MAX_CAMPOS_TRILHA) lista = [...new Set(lista.map((c) => (c.startsWith('carreiras[') ? 'carreiras' : c)))].sort();
  if (lista.length > MAX_CAMPOS_TRILHA && lista.includes('carreiras')) {
    return [...lista.filter((c) => c !== 'carreiras').slice(0, MAX_CAMPOS_TRILHA - 1), 'carreiras'].sort();
  }
  return lista.slice(0, MAX_CAMPOS_TRILHA);
}

/** Cópia profunda pelo JSON (o estudo do app é JSON puro). */
export const fotografia = (estudo) => (estudo ? JSON.parse(JSON.stringify(estudo)) : null);
