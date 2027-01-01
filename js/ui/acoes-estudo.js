// Ações do estudo compartilhadas pela barra, pelo Painel e por Cenários: nova proposta e duplicar proposta.
import { editar, estado } from './estado.js';
import { MAX_PROPOSTAS, cenarioDuplicado } from './modelo.js';
import { carreiraAtiva, escolherAmbos, normalizarSelecao } from './selecao.js';

export const propostasDaCarreira = (car = carreiraAtiva()) => car.cenarios.filter((c) => c.papel === 'proposta');
export const podeCriarProposta = () => propostasDaCarreira().length < MAX_PROPOSTAS;

/**
 * "+ Nova proposta": copia o cenário atual (ou, com `origemId`, outra proposta) para uma proposta nova da carreira ativa,
 * escolhe-a no seletor e devolve true. A tela Carreiras abre nela (quem chama navega).
 */
export function criarProposta({ origemId = null } = {}) {
  normalizarSelecao();
  const car = carreiraAtiva();
  const origem = car.cenarios.find((c) => c.id === origemId) ?? car.cenarios.find((c) => c.papel === 'atual');
  const novo = cenarioDuplicado(estado.estudo, car, origem.id);
  if (!novo) return false;
  const a = estado.estudo.carreiras.indexOf(car);
  editar((x) => { x.carreiras[a].cenarios.push(novo); });
  escolherAmbos(a, estado.estudo.carreiras[a].cenarios.length - 1, 'estrutura');
  return true;
}
