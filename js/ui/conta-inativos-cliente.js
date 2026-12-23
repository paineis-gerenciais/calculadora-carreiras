// Cliente do worker da conta escrita dos inativos (worker-conta-inativos.js). Um worker por pedido; `cancelar` é terminate().
const URL_WORKER = new URL('./worker-conta-inativos.js', import.meta.url);
let proximoId = 0;

/**
 * Pede a conta escrita das linhas `linhas` (índices na base de inativos) da carreira. Retorna `{promessa, cancelar}`; a promessa
 * resolve com `{carreiraId, linhas, contas}` ou rejeita com `{erros}` ou `{cancelado: true}`. `criarWorker` existe para os testes.
 */
export function pedirContasInativos(estudo, carreiraId, linhas, aoProgresso = null, criarWorker = () => new Worker(URL_WORKER, { type: 'module' })) {
  let worker;
  let rejeitar;
  const pedidoId = ++proximoId;
  const promessa = new Promise((ok, falha) => {
    rejeitar = falha;
    try { worker = criarWorker(); } catch {
      falha({ erros: [{ codigo: 'ERRO_INTERNO', mensagem: 'Não foi possível iniciar o cálculo da conta neste navegador.', caminho: '' }] });
      return;
    }
    worker.onmessage = (ev) => {
      const m = ev.data;
      if (m?.pedidoId !== pedidoId) return;
      if (m.tipo === 'progresso') aoProgresso?.({ feitas: m.feitas, total: m.total });
      else if (m.tipo === 'contas') { worker.terminate(); ok({ carreiraId: m.carreiraId, linhas: m.linhas, contas: m.contas }); }
      else if (m.tipo === 'erro') { worker.terminate(); falha({ erros: m.erros }); }
    };
    worker.onerror = () => { worker.terminate(); falha({ erros: [{ codigo: 'ERRO_INTERNO', mensagem: 'O cálculo da conta parou de forma inesperada.', caminho: '' }] }); };
    worker.postMessage({ pedidoId, estudo, carreiraId, linhas });
  });
  return { promessa, cancelar: () => { worker?.terminate(); rejeitar?.({ cancelado: true }); } };
}

/** Guarda na fonte da Memória as contas devolvidas pelo worker (`f.contasInativos`: `carreira|linha` -> detalhe de todos os cenários e meses). */
export function guardarContas(f, resposta) {
  f.contasInativos ??= new Map();
  resposta.linhas.forEach((l, i) => f.contasInativos.set(`${resposta.carreiraId}|${l}`, resposta.contas[i]));
}
