// Lista de logos do site (v2.0, etapa 8, #32): lê `logos.json` da raiz do site (mesma origem), com cópia em memória renovada de tempos em
// tempos, e monta o endereço de cada logo. Só chegam à tela arquivos listados, com nome simples e extensão permitida (motor/logos.js); nada de URL externa.
// Lista ausente, malformada ou com erro de rede não quebra nada: valem os logos atuais.
import { ARQUIVOS_LOGO_PADRAO, MAX_BYTES_LISTA, arquivoLogoUrl, arquivoLogoValido, lerListaLogos, resolverLogos } from '../motor/logos.js';

export const ARQUIVO_LISTA_LOGOS = 'logos.json';
export { ARQUIVOS_LOGO_PADRAO, resolverLogos };

/** Busca e saneia a lista. Devolve { itens, descartados } ou null (indisponível). `buscar` e `base` existem para os testes. */
export async function buscarListaLogos({ buscar = (u) => fetch(u, { cache: 'no-store' }), base = null } = {}) {
  try {
    base ??= document.baseURI;
    const url = new URL(ARQUIVO_LISTA_LOGOS, base);
    if (url.origin !== new URL(base).origin) return null;
    const r = await buscar(url.href);
    if (!r.ok) return null;
    const tipo = r.headers?.get?.('content-type') ?? '';
    if (tipo && !/json/i.test(tipo)) return null; // páginas de erro em HTML não viram lista
    const declarado = Number(r.headers?.get?.('content-length'));
    if (declarado > MAX_BYTES_LISTA) return null;
    const texto = await r.text();
    if (texto.length > MAX_BYTES_LISTA) return null; // teto de tamanho (A11-3): acima disso valem os logos atuais
    return lerListaLogos(JSON.parse(texto));
  } catch {
    return null;
  }
}

/** Depois desse tempo, o próximo redesenho busca a lista de novo: lista publicada durante o uso vale sem recarregar a página. */
export const IDADE_MAXIMA_LISTA_MS = 5 * 60 * 1000;

let promessa = null;
let buscadaEm = 0;

/**
 * Lista em cache. Busca de novo só quando a cópia passou de `IDADE_MAXIMA_LISTA_MS` ou com `atualizar` (ao abrir Configurações e ao
 * exportar), nunca a cada redesenho. Se a nova busca falha, vale a última lista lida. `buscar`, `base` e `agora` existem para os testes.
 */
export function listaDeLogos({ atualizar = false, recarregar = false, agora = Date.now(), ...opcoes } = {}) {
  if (recarregar) promessa = null;
  if (!promessa || atualizar || agora - buscadaEm >= IDADE_MAXIMA_LISTA_MS) {
    const anterior = promessa;
    buscadaEm = agora;
    promessa = buscarListaLogos(opcoes).then(async (lista) => lista ?? (await anterior) ?? null);
  }
  return promessa;
}

/** Endereço do arquivo de um item da lista (relativo ao site) ou o do logo atual do lado. */
export function enderecoDoLogo(lado, item) {
  return (item ? arquivoLogoUrl(item) : null) ?? ARQUIVOS_LOGO_PADRAO[lado];
}

/** Arquivos dos dois lados para o estudo: { esquerda, direita } (nomes de arquivo na raiz do site), com os atuais quando não há escolha válida. */
export async function arquivosDoEstudo(estudo, opcoes = {}) {
  const r = resolverLogos(await listaDeLogos(opcoes), estudo?.estudo?.logos);
  return { esquerda: enderecoDoLogo('esquerda', r.esquerda), direita: enderecoDoLogo('direita', r.direita) };
}

/**
 * Imagem de logo. `criar` do dom.js recusa `src` e `alt` de propósito; aqui o endereço só passa se for nome de arquivo simples
 * (o do site, listado e saneado, ou um dos atuais), então não há URL externa nem caminho. Devolve null se o nome não passar.
 */
export function criarImagemLogo({ arquivo, alt, classe = '', dados = {} }) {
  if (!arquivoLogoValido(arquivo)) return null;
  const img = document.createElement('img');
  if (classe) img.setAttribute('class', classe);
  for (const [k, v] of Object.entries(dados)) img.dataset[k] = v;
  img.setAttribute('alt', alt);
  img.src = arquivo; // nome simples já validado acima
  return img;
}
