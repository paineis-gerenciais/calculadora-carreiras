// Adaptador do Web Worker (visão geral, seção 6.1; ADR 0003, seção 6.2). Mensagens aceitas:
//   { tipo: "calcular", estudo, opcoes }                               -> { tipo: "progresso", feitas, total } e { tipo: "resultado", resultado }
//        opcoes: { linhas?: false, delta?: true }; com `delta: true` cada cenário do resultado traz `delta` (ADR 0003, Emenda 2)
//   { tipo: "rastrear", pedidoId, estudo, alvos, derivados, k }         -> { tipo: "memoria", pedidoId, memoria }
//   { tipo: "sensibilidade", pedidoId, estudo }                         -> { tipo: "progressoSensibilidade", pedidoId, rodada, rodadas, rotulo, feitas, total } e { tipo: "sensibilidade", pedidoId, resultado } (22.6)
//   { tipo: "detalharCarreira", pedidoId, estudo, carreiraId, cenarioId, delta? } -> { tipo: "detalhe", pedidoId, detalhe }
// Erros: { tipo: "erro", erros, pedidoId? }. "Cancelar" é terminate() do lado da tela. Um pedido por vez: o worker é
// síncrono e as mensagens esperam na fila. Os arranjos grandes do resultado seguem na lista de transferência (sem cópia).
import { ErroMotor } from "./constantes.js";
import { detalharCarreira, calcular, rastrearLinhas } from "./simulacao.js";
import { executarSensibilidade } from "./sensibilidade.js";

function erroMensagem(mensagem, codigo = "ERRO_INTERNO") {
  return [{ codigo, mensagem, caminho: "" }];
}

/** Buffers dos arranjos de `linhas` (cada um com dono único), para a lista de transferência do `postMessage`. */
function transferiveisDe(resultado) {
  const lista = [];
  for (const carr of resultado.carreiras) {
    for (const cen of carr.cenarios) {
      if (cen.linhas && cen.linhas.valores) lista.push(cen.linhas.valores.buffer);
      if (cen.delta && cen.delta.linhas) lista.push(cen.delta.linhas.buffer);
    }
  }
  return lista;
}

function pedidoValido(id) {
  return (typeof id === "string" && id.length <= 80) || (Number.isSafeInteger(id) && id >= 0);
}

/** Trata uma mensagem; `postar(mensagem, transferiveis?)` envia a resposta. Separada do `onmessage` para rodar também em Node (testes). */
export function tratarMensagem(msg, postar) {
  const tipo = msg !== null && typeof msg === "object" ? msg.tipo : null;
  if (tipo !== "calcular" && tipo !== "rastrear" && tipo !== "detalharCarreira" && tipo !== "sensibilidade") {
    postar({ tipo: "erro", erros: erroMensagem("Mensagem desconhecida para o motor.") });
    return;
  }
  const pedidoId = tipo === "calcular" ? undefined : msg.pedidoId;
  const comId = (m) => (pedidoId === undefined ? m : { ...m, pedidoId });
  if (tipo !== "calcular" && !pedidoValido(pedidoId)) {
    postar({ tipo: "erro", erros: erroMensagem("O pedido não tem identificador válido.", "ALVO_INVALIDO") });
    return;
  }
  try {
    if (tipo === "calcular") {
      const resultado = calcular(msg.estudo, { linhas: msg.opcoes && msg.opcoes.linhas === false ? false : undefined, delta: msg.opcoes ? msg.opcoes.delta === true : false }, (p) => postar({ tipo: "progresso", feitas: p.feitas, total: p.total }));
      postar({ tipo: "resultado", resultado }, transferiveisDe(resultado));
    } else if (tipo === "sensibilidade") {
      const resultado = executarSensibilidade(msg.estudo, { aoProgresso: (p) => postar({ tipo: "progressoSensibilidade", pedidoId, rodada: p.rodada, rodadas: p.rodadas, rotulo: p.rotulo, feitas: p.feitas, total: p.total }) });
      postar({ tipo: "sensibilidade", pedidoId, resultado });
    } else if (tipo === "rastrear") {
      const memoria = rastrearLinhas(msg.estudo, msg.alvos, { derivados: msg.derivados, k: msg.k });
      postar({ tipo: "memoria", pedidoId, memoria });
    } else {
      const detalhe = detalharCarreira(msg.estudo, msg.carreiraId, msg.cenarioId, (p) => postar({ tipo: "progresso", pedidoId, feitas: p.feitas, total: p.total }), { delta: msg.delta === true });
      const buffers = detalhe.linhas ? [detalhe.linhas.valores.buffer] : [];
      if (detalhe.deltaLinhas) buffers.push(detalhe.deltaLinhas.buffer);
      postar({ tipo: "detalhe", pedidoId, detalhe }, buffers);
    }
  } catch (e) {
    if (e instanceof ErroMotor) postar(comId({ tipo: "erro", erros: e.erros }));
    else postar(comId({ tipo: "erro", erros: erroMensagem(`Erro inesperado no cálculo: ${String(e && e.message).slice(0, 200)}`) }));
  }
}

if (typeof WorkerGlobalScope !== "undefined" && typeof self !== "undefined" && self instanceof WorkerGlobalScope) {
  self.onmessage = (ev) => tratarMensagem(ev.data, (m, transferiveis) => self.postMessage(m, transferiveis ?? []));
}
