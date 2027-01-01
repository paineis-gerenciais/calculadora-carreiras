// Carregador de bibliotecas vendorizadas (visão geral, seção 1, regra 5): uma tag <script> com src local (mesma origem,
// coberta por script-src 'self'; num Web Worker, import()), sob demanda, devolvendo a função global da biblioteca. Cada biblioteca tem um
// adaptador em externos/ e nenhum outro módulo conhece o caminho do vendor/.
const carregadas = new Map();

/** Carrega o script `caminho` (relativo a app/) uma vez e devolve globalThis[global]. */
export function carregarScript(caminho, global) {
  if (globalThis[global]) return Promise.resolve(globalThis[global]);
  if (carregadas.has(caminho)) return carregadas.get(caminho);
  const url = new URL(`../../${caminho}`, import.meta.url).href;
  // Dentro de um Web Worker não há document: o mesmo arquivo UMD, importado como módulo, também define o global.
  if (typeof document === 'undefined') {
    const noWorker = import(url).then(() => {
      if (!globalThis[global]) throw new Error(`${global} ausente`);
      return globalThis[global];
    });
    carregadas.set(caminho, noWorker);
    noWorker.catch(() => carregadas.delete(caminho));
    return noWorker;
  }
  const promessa = new Promise((ok, falha) => {
    const s = document.createElement('script');
    s.src = url;
    s.addEventListener('load', () => (globalThis[global] ? ok(globalThis[global]) : falha(new Error(`${global} ausente`))));
    s.addEventListener('error', () => { carregadas.delete(caminho); falha(new Error(`não foi possível carregar ${caminho}`)); });
    document.head.append(s);
  });
  carregadas.set(caminho, promessa);
  return promessa;
}
