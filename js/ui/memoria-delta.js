// δ por camada (ADR 0003, Emenda 2): o cálculo normal não guarda a diferença de arredondamento (custaria +75% de tempo). Quando a
// Memória de Cálculo é aberta, a tela pede ao worker um segundo cálculo com `delta: true`, com progresso e Cancelar, e junta o δ
// ao resultado que já está na tela (`cenario.delta`); o resultado fica guardado até o estudo mudar (novo cálculo, novo objeto).
import { calcularNoWorker } from './calculo.js';

/** O resultado já traz o δ de todos os cenários? */
export const temDelta = (res) => res.carreiras.every((c) => c.cenarios.every((x) => x.delta));

const mesmaSerie = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);

/** Junta o δ do segundo cálculo ao resultado da tela. Devolve `false` (e não muda nada) se os números não forem os mesmos. */
export function anexarDelta(res, comDelta) {
  if (res.carreiras.length !== comDelta.carreiras.length) return false;
  for (const [i, c] of res.carreiras.entries()) {
    const d = comDelta.carreiras[i];
    if (d.id !== c.id || d.cenarios.length !== c.cenarios.length) return false;
    for (const [j, cen] of c.cenarios.entries()) {
      if (d.cenarios[j].id !== cen.id || !d.cenarios[j].delta || !mesmaSerie(d.cenarios[j].mensal.total, cen.mensal.total)) return false;
    }
  }
  for (const [i, c] of res.carreiras.entries()) for (const [j, cen] of c.cenarios.entries()) cen.delta = comDelta.carreiras[i].cenarios[j].delta;
  return true;
}

/**
 * Pede o δ. Retorna `{promessa, cancelar}`; a promessa resolve com `res` (já com δ) ou rejeita com `{erros}` ou `{cancelado: true}`.
 * `aoProgresso({feitas, total})`; `criar` (fábrica de worker) só para testes.
 */
// Um só pedido de δ em andamento por resultado (parecer de segurança do ADR 0003, reconferência, N1): reabrir o painel reaproveita
// o pedido em curso em vez de criar outro worker; cancelado ou terminado, sai da lista.
const emAndamento = new WeakMap();

export function pedirDelta(estudo, res, aoProgresso = null, criar = undefined) {
  if (temDelta(res)) return { promessa: Promise.resolve(res), cancelar: () => {} };
  const atual = emAndamento.get(res);
  if (atual) {
    if (aoProgresso) atual.ouvintes.add(aoProgresso);
    return { promessa: atual.promessa, cancelar: atual.cancelar };
  }
  const ouvintes = new Set(aoProgresso ? [aoProgresso] : []);
  const p = calcularNoWorker(estudo, { delta: true }, (x) => { for (const f of ouvintes) f(x); }, criar);
  const promessa = p.promessa.then((comDelta) => {
    if (!anexarDelta(res, comDelta)) {
      throw { erros: [{ codigo: 'ERRO_INTERNO', mensagem: 'Os dados mudaram desde o último cálculo: recalcule para ver o δ.', caminho: '' }] };
    }
    return res;
  }).finally(() => { if (emAndamento.get(res)?.promessa === promessa) emAndamento.delete(res); });
  const cancelar = () => { if (emAndamento.get(res)?.promessa === promessa) emAndamento.delete(res); p.cancelar(); };
  emAndamento.set(res, { promessa, cancelar, ouvintes });
  return { promessa, cancelar };
}
