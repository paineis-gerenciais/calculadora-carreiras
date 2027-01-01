// Web Worker do Excel do estudo (v2.1.0, parecer A10-2, #533): montar as abas e gravar o XLSX passam de 1 s num estudo com
// pacotes grandes, e fora da thread principal não travam a tela. Recebe o modelo de `gerarExcel` e responde
// { tipo: 'excel', blob } ou { tipo: 'erro' }. O worker é módulo da mesma origem (worker-src 'self').
import { gerarExcel } from './excel.js';

self.onmessage = async (ev) => {
  try {
    self.postMessage({ tipo: 'excel', blob: await gerarExcel(ev.data) });
  } catch {
    self.postMessage({ tipo: 'erro' });
  }
};
