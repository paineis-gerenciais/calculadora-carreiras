// Estado da análise de sensibilidade do estudo aberto (etapa 7, PR 2, #18), em memória. O resultado nunca é gravado: vale só para a edição
// do estudo em que foi calculado e some quando o estudo muda ou fecha (decisão do usuário, plano-v2, 2.7). A tarefa corre num Worker próprio
// e continua se o usuário trocar de aba; as telas assinam as mudanças. Só existe uma tarefa por vez.
import { assinar as assinarEstudo, estado } from './estado.js';
import { rodarSensibilidadeNoWorker } from './sensibilidade-cliente.js';

const ouvintes = new Set();
let tarefa = null; // { cancelar, progresso, edicao, id }
let guardado = null; // { resultado, edicao, id }
let ultimoErro = null; // { erros } | { cancelado: true } | null
let ligado = false;

const notificar = () => { for (const f of [...ouvintes]) f(); };
export function assinarSensibilidade(fn) { ouvintes.add(fn); return () => ouvintes.delete(fn); }

/** Resultado da edição atual do estudo, ou null (nunca rodou, o estudo mudou ou fechou). */
export function resultadoSensibilidade() {
  if (!guardado || !estado.estudo || guardado.edicao !== estado.edicao || guardado.id !== estado.id) return null;
  return guardado.resultado;
}
/** Há resultado de uma edição anterior (a tela avisa que está desatualizado). */
export const resultadoDesatualizado = () => Boolean(guardado && guardado.id === estado.id && guardado.edicao !== estado.edicao);
export const tarefaSensibilidade = () => tarefa;
export const erroSensibilidade = () => ultimoErro;
/** Para os testes: apaga tudo. */
export function zerarSensibilidade() { tarefa?.cancelar(); tarefa = null; guardado = null; ultimoErro = null; }

function ligar() {
  if (ligado) return;
  ligado = true;
  // Outro estudo aberto ou estudo fechado: a tarefa e o resultado não servem mais.
  assinarEstudo(() => {
    if (tarefa && tarefa.id !== estado.id) { tarefa.cancelar(); tarefa = null; ultimoErro = null; notificar(); }
    if (guardado && guardado.id !== estado.id) { guardado = null; notificar(); }
  });
}

/** Começa a rodada. Devolve a promessa (resolve com o resultado; rejeita com `{erros}` ou `{cancelado}`); a tela também assina `assinarSensibilidade`. */
export function rodarSensibilidade({ criarWorker } = {}) {
  ligar();
  if (tarefa) return tarefa.promessa;
  ultimoErro = null;
  const edicao = estado.edicao;
  const id = estado.id;
  const { promessa, cancelar } = rodarSensibilidadeNoWorker(estado.estudo, (p) => { if (tarefa) { tarefa.progresso = p; notificar(); } }, criarWorker);
  const final = promessa.then((resultado) => { guardado = { resultado, edicao, id }; return resultado; })
    .catch((e) => { ultimoErro = e; throw e; })
    .finally(() => { if (tarefa?.promessa === final) tarefa = null; notificar(); });
  final.catch(() => {}); // a tela mostra o erro; ninguém fica com rejeição sem tratar
  tarefa = { promessa: final, cancelar, progresso: null, edicao, id };
  notificar();
  return final;
}

export function cancelarSensibilidade() { tarefa?.cancelar(); }
