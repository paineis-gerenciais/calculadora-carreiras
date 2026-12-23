// Junta os arquivos de passos por mecanismo e recusa id repetido (ADR 0003, seção 5.4 e regra R1). Para entrar no catálogo,
// o mecanismo novo cria `passos-<mecanismo>.js` e o registra na lista abaixo (uma linha).
import { PASSOS_ADE } from "./passos-ade.js";
import { PASSOS_CARGOS, PASSOS_ENQUADRAMENTO } from "./passos-enquadramento.js";
import { PASSOS_EVENTOS } from "./passos-eventos.js";
import { PASSOS_SUSPENSOES } from "./passos-suspensoes.js";
import { PASSOS_JANELAS, PASSOS_TRILHAS } from "./passos-trilhas.js";
import { PASSOS_VPNI } from "./passos-vpni.js";
import { PASSOS_CARGAS, PASSOS_HORA_AULA } from "./passos-cargas.js";
import { PASSOS_ESTAGIO } from "./passos-estagio.js";
import { PASSOS_LRF } from "./passos-lrf.js";
import { PASSOS_SENSIBILIDADE } from "./passos-sensibilidade.js";
import { PASSOS_PACOTES } from "./passos-pacotes.js";
import { PASSOS_NUCLEO } from "./passos-nucleo.js";
import { PASSOS_POPULACAO } from "./passos-populacao.js";
import { PASSOS_PRIMEIRO_INTERSTICIO } from "./passos-primeiro-intersticio.js";
import { PASSOS_TOPO } from "./passos-topo.js";

const ARQUIVOS = [PASSOS_NUCLEO, PASSOS_ESTAGIO, PASSOS_TOPO, PASSOS_PRIMEIRO_INTERSTICIO, PASSOS_CARGAS, PASSOS_HORA_AULA, PASSOS_ADE, PASSOS_VPNI, PASSOS_SUSPENSOES, PASSOS_TRILHAS, PASSOS_JANELAS, PASSOS_EVENTOS, PASSOS_ENQUADRAMENTO, PASSOS_CARGOS, PASSOS_POPULACAO, PASSOS_LRF, PASSOS_SENSIBILIDADE, PASSOS_PACOTES];

/** Sobe quando entra passo novo (a estrutura do nó e do endereço não muda: `MEMORIA_VERSAO`). */
export const VERSAO_CATALOGO = 8;

/** Monta o catálogo (objeto sem protótipo) a partir de listas de passos; lança erro se um id se repetir. */
export function montarCatalogo(listas) {
  const cat = Object.create(null);
  for (const lista of listas) {
    for (const p of lista) {
      if (cat[p.id]) throw new Error(`passo repetido no catálogo: ${p.id}`);
      cat[p.id] = p;
    }
  }
  return Object.freeze(cat);
}

export const CATALOGO = montarCatalogo(ARQUIVOS);
