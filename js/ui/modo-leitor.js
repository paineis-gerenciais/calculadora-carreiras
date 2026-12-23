// Modo do Leitor (ADR 0002, 3.2; plano 2.5): nas telas de cadastro os campos ficam só para leitura e, em todas as telas, somem os
// botões marcados com data-grava. O Leitor continua navegando (seletores de carreira, versão e carga, índice, abas) e calculando o impacto.
// É conforto de interface: a recusa de verdade está em estado.js (editar e gravações) e nas regras do Firestore.
import { podeEditar, perfilAtual } from './perfil.js';
import { criar } from './dom.js';
import { faixa } from './componentes.js';

/** Telas onde o Leitor só vê o cadastro: os campos ficam desabilitados. */
export const TELAS_SOMENTE_LEITURA = new Set(['carreiras', 'base', 'configuracoes']);
/** Telas com a faixa "Modo de consulta" para o Leitor: cadastro, Estudos e Painel (revisão visual A1). */
export const TELAS_COM_FAIXA_CONSULTA = new Set(['carreiras', 'base', 'configuracoes', 'estudos', 'painel']);

export const TEXTO_CONSULTA = 'Seu perfil é Leitor. Você vê estudos e resultados e exporta planilha e slides; só um Editor altera o estudo.';

/** Faixa informativa do Leitor (null para o Editor). */
export function faixaConsulta() {
  if (podeEditar() || perfilAtual() !== 'leitor') return null;
  return criar('div', { id: 'faixa-consulta', class: 'faixa-consulta' }, faixa('info', criar('strong', {}, 'Modo de consulta: '), TEXTO_CONSULTA));
}

// Marcação explícita: todo botão ou rótulo que grava, importa, exclui ou exporta o que é só do Editor leva `data-grava`
// (`botao(..., { grava: true })` em componentes.js). Não se escolhe mais por rótulo: um botão novo sem a marcação aparece para o Leitor,
// e o teste testes/unit/modo-leitor.test.mjs falha se um botão que chama editar() ficar sem ela.
const MARCA = '[data-grava]';

/**
 * Aplica o modo do Leitor dentro de `raiz` (idempotente). Sem efeito para o Editor. Devolve quantos itens mudou.
 * `campos`: também desabilita os campos (telas de cadastro). Os botões marcados saem em qualquer tela.
 */
export function aplicarLeitor(raiz, { campos = true } = {}) {
  if (podeEditar()) return 0;
  let n = 0;
  if (campos) {
    for (const c of raiz.querySelectorAll('input, select, textarea')) {
      if (c.disabled || c.closest('.campo-leitura-ok')) continue;
      c.disabled = true;
      n++;
    }
  }
  const foco = raiz.contains(document.activeElement) ? document.activeElement : null;
  let focoPerdido = false;
  for (const b of raiz.querySelectorAll(MARCA)) {
    if (b === foco || b.contains(foco)) focoPerdido = true;
    b.remove();
    n++;
  }
  for (const d of raiz.querySelectorAll('details.menu-acoes')) {
    if (!d.querySelector('button')) { d.remove(); n++; }
  }
  if (focoPerdido) (document.querySelector('h1.titulo-tela') ?? document.body).focus?.();
  return n;
}

/**
 * Vigia a área da tela: as telas se redesenham sozinhas (troca de carreira, seção, aba); a cada redesenho o modo é aplicado de novo.
 * Devolve a função que para de vigiar.
 */
export function vigiarLeitor(raiz, opcoes = {}) {
  if (podeEditar()) return () => {};
  aplicarLeitor(raiz, opcoes);
  const obs = new MutationObserver(() => { aplicarLeitor(raiz, opcoes); });
  obs.observe(raiz, { childList: true, subtree: true });
  return () => obs.disconnect();
}
