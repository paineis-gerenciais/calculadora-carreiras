// Cliente do Web Worker do Excel (exportacao/excel-worker.js). Um worker por arquivo, encerrado ao terminar: devolve a
// memória e o próximo pedido começa limpo, inclusive depois de uma falha.
const URL_WORKER = new URL('../exportacao/excel-worker.js', import.meta.url);

/** Só o que `montarAbas` lê: o pedido não pode levar funções (a cópia da mensagem falharia). */
const modelo = ({ estudo, res, sensibilidade, pacotesSelecao, impressao, geradoEm, evolucao }) => ({ estudo, res, sensibilidade, pacotesSelecao, impressao, geradoEm, evolucao });

/** Gera o XLSX (Blob) no worker. `criarWorker` existe para os testes. */
export function gerarExcelNoWorker(dados, criarWorker = () => new Worker(URL_WORKER, { type: 'module' })) {
  return new Promise((ok, falha) => {
    const worker = criarWorker();
    const encerrar = (fim, valor) => { worker.terminate(); fim(valor); };
    const falhou = () => encerrar(falha, new Error('o Excel não foi gerado'));
    worker.onmessage = (ev) => (ev.data?.tipo === 'excel' ? encerrar(ok, ev.data.blob) : falhou());
    worker.onerror = falhou;
    worker.onmessageerror = falhou;
    try {
      worker.postMessage(modelo(dados));
    } catch {
      falhou();
    }
  });
}
