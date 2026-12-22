// Cliente do Web Worker da análise de sensibilidade (etapa 7, PR 2, #18; regras de população e fiscal, seção 22.6). Um Worker por pedido,
// separado do Worker do cálculo principal: a tela principal continua livre e "Cancelar" é terminate().
const URL_WORKER = new URL('../motor/worker.js', import.meta.url);
let proximoId = 0;

/**
 * Roda a sensibilidade do estudo no Worker. `aoProgresso({ rodada, rodadas, rotulo, feitas, total })` a cada passo. Retorna
 * `{ promessa, cancelar }`; a promessa resolve com o resultado (22.5) ou rejeita com `{ erros }` ou `{ cancelado: true }`.
 * `criarWorker` existe para os testes.
 */
export function rodarSensibilidadeNoWorker(estudo, aoProgresso = null, criarWorker = () => new Worker(URL_WORKER, { type: 'module' })) {
  let worker;
  let rejeitar;
  const pedidoId = ++proximoId;
  const promessa = new Promise((ok, falha) => {
    rejeitar = falha;
    try { worker = criarWorker(); } catch {
      falha({ erros: [{ codigo: 'ERRO_INTERNO', mensagem: 'Não foi possível iniciar o cálculo da sensibilidade neste navegador.', caminho: '' }] });
      return;
    }
    worker.onmessage = (ev) => {
      const m = ev.data;
      if (m?.pedidoId !== pedidoId) return;
      if (m.tipo === 'progressoSensibilidade') aoProgresso?.({ rodada: m.rodada, rodadas: m.rodadas, rotulo: m.rotulo, feitas: m.feitas, total: m.total });
      else if (m.tipo === 'sensibilidade') { worker.terminate(); ok(m.resultado); }
      else if (m.tipo === 'erro') { worker.terminate(); falha({ erros: m.erros }); }
    };
    worker.onerror = () => { worker.terminate(); falha({ erros: [{ codigo: 'ERRO_INTERNO', mensagem: 'O cálculo da sensibilidade parou de forma inesperada.', caminho: '' }] }); };
    worker.postMessage({ tipo: 'sensibilidade', pedidoId, estudo });
  });
  return { promessa, cancelar: () => { worker?.terminate(); rejeitar?.({ cancelado: true }); } };
}
