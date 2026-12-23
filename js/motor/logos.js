// Logos por estudo (v2.0, etapa 8, #32; plano-v2.md, seção 2.8). Funções puras, sem DOM e sem rede: a forma do bloco `estudo.logos` e a leitura
// segura da lista `logos.json` do site. O motor de cálculo não usa os logos; eles só entram nas telas e nas exportações.
//
// Formato do bloco (opcional; ausente = logos atuais): `estudo.logos = { esquerda: id|null, direita: id|null }`.
// Formato do arquivo `logos.json` na raiz do site: lista de { id, nome, arquivo }.

/** Nome de arquivo simples: sem barra, sem `..`, só png, jpg ou jpeg (SVG fica de fora: aberto direto pelo endereço, um SVG roda script com a origem do app; revisão de segurança A11-1). */
export const RE_ARQUIVO_LOGO = /^[A-Za-z0-9][A-Za-z0-9_-]*(\.[A-Za-z0-9_-]+)*\.(png|jpe?g)$/i;
export const RE_ID_LOGO = /^[A-Za-z0-9][A-Za-z0-9_-]{0,31}$/;
export const MAX_LOGOS = 50;
export const MAX_BYTES_LISTA = 64 * 1024;
export const MAX_NOME_LOGO = 80;
export const LADOS_LOGO = ["esquerda", "direita"];

/** Valida a forma do bloco `estudo.logos` (o id existir na lista é conferido na tela, quando a lista carrega). */
export function validarLogosForma(V, x, c) {
  if (x === null) return;
  if (!V.objeto(x, c, LADOS_LOGO, [])) return;
  for (const lado of LADOS_LOGO) {
    if (!Object.hasOwn(x, lado) || x[lado] === null) continue;
    if (typeof x[lado] !== "string" || !RE_ID_LOGO.test(x[lado])) {
      V.erro("LOGO_ID_INVALIDO", `${c}.${lado}: use o código de um logo da lista (letras, números, - e _, até 32 caracteres) ou deixe vazio.`, `${c}.${lado}`);
    }
  }
}

/** true quando o nome é um arquivo simples permitido. */
export function arquivoLogoValido(nome) {
  return typeof nome === "string" && nome.length <= 100 && !nome.includes("..") && RE_ARQUIVO_LOGO.test(nome);
}

/**
 * Lê o conteúdo já decodificado de `logos.json`. Devolve { itens, descartados }: itens válidos ({ id, nome, arquivo }), sem ids repetidos;
 * `descartados` conta os que não passaram (nome de arquivo com barra ou `..`, extensão não permitida, id repetido ou inválido).
 * Qualquer outra forma (não é lista, mais de 50 itens) devolve null: a tela trata como lista indisponível.
 */
export function lerListaLogos(dados) {
  if (!Array.isArray(dados)) return null;
  if (dados.length > MAX_LOGOS) return null; // lista grande demais: indisponível, valem os logos atuais (A11-3)
  const itens = [];
  const ids = new Set();
  let descartados = 0;
  for (const x of dados) {
    if (!x || typeof x !== "object" || Array.isArray(x)) { descartados++; continue; }
    const { id, nome, arquivo } = x;
    if (typeof id !== "string" || !RE_ID_LOGO.test(id) || ids.has(id) || !arquivoLogoValido(arquivo)
      || typeof nome !== "string" || nome.trim() === "" || nome.length > MAX_NOME_LOGO || /[\u0000-\u001f<>]/.test(nome)) { descartados++; continue; }
    ids.add(id);
    itens.push({ id, nome: nome.trim(), arquivo });
  }
  return { itens, descartados };
}

/**
 * Resolve o arquivo de cada lado. `lista`: resultado de `lerListaLogos` (ou null). `logos`: o bloco do estudo (ou undefined).
 * Devolve { esquerda, direita } com { arquivo, nome, id } ou null (= logo atual) e `faltando`: ids escolhidos que a lista não tem.
 */
export function resolverLogos(lista, logos) {
  const saida = { esquerda: null, direita: null, faltando: [] };
  for (const lado of LADOS_LOGO) {
    const id = logos?.[lado];
    if (id === undefined || id === null) continue;
    const achado = lista?.itens.find((i) => i.id === id);
    if (achado) saida[lado] = achado;
    else saida.faltando.push({ lado, id });
  }
  return saida;
}

/** Logos atuais, na raiz do site (valem quando o estudo não escolhe nenhum). */
export const ARQUIVOS_LOGO_PADRAO = { esquerda: "logo-esquerda.png", direita: "logo-direita.png" };

/** Nome de arquivo de um item já saneado por `lerListaLogos`. */
export function arquivoLogoUrl(item) {
  return arquivoLogoValido(item?.arquivo) ? item.arquivo : null;
}
