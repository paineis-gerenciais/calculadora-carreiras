// Adaptador da read-excel-file 9.3.12 (vendor/read-excel-file). Só lê a primeira aba. Quem chama deve ter passado antes
// pela pré-validação do ZIP (ui/importacao.js, parecer MS-2): a biblioteca não limita a descompressão.
import { carregarScript } from './carregar.js';

export const LIMITE_LEITURA_XLSX_MS = 30000;
export const MENSAGEM_TEMPO_LIMITE_XLSX = 'A leitura da planilha demorou mais de 30 segundos e foi interrompida. Tente de novo; se continuar, salve a planilha como CSV UTF-8 e envie o CSV.';

/** Leitura que passou do tempo-limite (R4). A mensagem já é a do usuário. */
export class ErroTempoLimite extends Error {
  constructor() { super(MENSAGEM_TEMPO_LIMITE_XLSX); this.name = 'ErroTempoLimite'; }
}

async function lerComBiblioteca(arquivo) {
  const ler = await carregarScript('vendor/read-excel-file/9.3.12/read-excel-file.min.js', 'readXlsxFile');
  return ler(arquivo);
}

/**
 * Lê a primeira aba: lista de linhas, cada uma com células (texto, número, Date, booleano ou null). Passados `limiteMs`
 * (30 s) sem resposta, abandona a leitura (o resultado tardio é descartado) e lança ErroTempoLimite (R4). `ler` e
 * `limiteMs` existem para os testes.
 */
export async function lerPrimeiraAba(arquivo, { ler = lerComBiblioteca, limiteMs = LIMITE_LEITURA_XLSX_MS } = {}) {
  let relogio;
  const prazo = new Promise((_, falha) => { relogio = setTimeout(() => falha(new ErroTempoLimite()), limiteMs); });
  const leitura = Promise.resolve().then(() => ler(arquivo));
  leitura.catch(() => {}); // leitura abandonada: sem "unhandled rejection" se falhar depois do prazo
  let abas;
  try { abas = await Promise.race([leitura, prazo]); } finally { clearTimeout(relogio); }
  const primeira = Array.isArray(abas) ? abas[0] : null;
  return primeira && Array.isArray(primeira.data) ? primeira.data : [];
}
