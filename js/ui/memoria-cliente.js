// Cliente do Web Worker para a Memória de Cálculo: pedidos `rastrear` e `detalharCarreira` (ADR 0003, seção 6.2 e Emenda 1).
// Um worker por pedido; "cancelar" é terminate(). O motor não muda: este arquivo só envia mensagens e recebe respostas.
const URL_WORKER = new URL('../motor/worker.js', import.meta.url);
let proximoId = 0;

/**
 * Envia um pedido ao worker. Retorna `{promessa, cancelar}`. A promessa resolve com a resposta (`memoria` ou `detalhe`) ou
 * rejeita com `{erros}` (lista do motor) ou `{cancelado: true}`. `criarWorker` existe para os testes.
 */
export function pedirAoWorker(mensagem, aoProgresso = null, criarWorker = () => new Worker(URL_WORKER, { type: 'module' })) {
  let worker;
  let rejeitar;
  const pedidoId = ++proximoId;
  const promessa = new Promise((ok, falha) => {
    rejeitar = falha;
    try {
      worker = criarWorker();
    } catch {
      falha({ erros: [{ codigo: 'ERRO_INTERNO', mensagem: 'Não foi possível iniciar o motor de cálculo neste navegador.', caminho: '' }] });
      return;
    }
    worker.onmessage = (ev) => {
      const m = ev.data;
      if (m?.pedidoId !== undefined && m.pedidoId !== pedidoId) return;
      if (m?.tipo === 'progresso') aoProgresso?.({ feitas: m.feitas, total: m.total });
      else if (m?.tipo === 'memoria') { worker.terminate(); ok(m.memoria); }
      else if (m?.tipo === 'detalhe') { worker.terminate(); ok(m.detalhe); }
      else if (m?.tipo === 'erro') { worker.terminate(); falha({ erros: m.erros }); }
    };
    worker.onerror = () => {
      worker.terminate();
      falha({ erros: [{ codigo: 'ERRO_INTERNO', mensagem: 'O motor de cálculo parou de forma inesperada.', caminho: '' }] });
    };
    worker.postMessage({ ...mensagem, pedidoId });
  });
  return { promessa, cancelar: () => { worker?.terminate(); rejeitar?.({ cancelado: true }); } };
}

export const rastrear = (estudo, alvos, k = null, criar) => pedirAoWorker({ tipo: 'rastrear', estudo, alvos, k }, null, criar);
/** `delta`: pede também o δ das linhas (`deltaLinhas`, ADR 0003, Emenda 2); custa mais tempo. */
export const detalharCarreira = (estudo, carreiraId, cenarioId, aoProgresso, criar, delta = false) => pedirAoWorker({ tipo: 'detalharCarreira', estudo, carreiraId, cenarioId, ...(delta ? { delta: true } : {}) }, aoProgresso, criar);

/** Primeira mensagem de erro de uma rejeição do worker. */
export const mensagemDeErro = (e) => e?.erros?.[0]?.mensagem ?? 'Não foi possível montar a Memória de Cálculo.';
