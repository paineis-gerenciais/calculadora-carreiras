// Web Worker da conta escrita das linhas da base de inativos (etapa 6, PR 2, #15; revisão A7-2): `detalharInativoLinha` valida e calcula
// o estudo inteiro, então roda fora da thread principal e só para as linhas pedidas. O motor não muda: este arquivo só chama a função.
import { detalharInativoLinha } from '../motor/simulacao.js';

self.onmessage = (ev) => {
  const { pedidoId, estudo, carreiraId, linhas } = ev.data ?? {};
  try {
    const contas = [];
    for (const [i, l] of linhas.entries()) {
      contas.push(detalharInativoLinha(estudo, carreiraId, l));
      self.postMessage({ tipo: 'progresso', pedidoId, feitas: i + 1, total: linhas.length });
    }
    self.postMessage({ tipo: 'contas', pedidoId, carreiraId, linhas, contas });
  } catch (e) {
    self.postMessage({ tipo: 'erro', pedidoId, erros: e?.erros ?? [{ codigo: 'ERRO_INTERNO', mensagem: `Erro inesperado na conta dos inativos: ${String(e?.message).slice(0, 200)}`, caminho: '' }] });
  }
};
