// Ajuda curta "?" (v2.1, CA-7, especificação seção 4). Um botão por termo e por tela, em título ou rótulo: nunca dentro de label,
// de outro botão ou de célula. Os textos vêm de glossario.js. Abre por clique, toque, Enter ou Espaço (nunca só passando o mouse),
// fecha por Esc (o foco volta ao "?"), por clique fora, ao levar o foco a outro controle, ao trocar de tela ou abrindo outro.
// As telas se redesenham sozinhas (gravação, cálculo): se o "?" aberto for recriado, o balão reabre no novo, com o foco.
// O balão é um elemento fixo logo depois do botão no DOM; a posição é calculada para ele ficar inteiro na tela, sem passar sob a
// barra do estudo, a faixa "Dados fictícios", a faixa de impacto ou a barra do celular. O texto só existe no DOM com o balão
// aberto, para não entrar no texto dos títulos e rótulos.
import { criar, esvaziar } from './dom.js';
import { GLOSSARIO } from './glossario.js';

const FOLGA = 8;
const POR_CHAVE = new Map(GLOSSARIO.map((g) => [g.chave, g]));

/** O termo aberto: { chave, no, emDialogo } ou null. `no` é o `.ajuda` em tela (ou o que saiu dela, à espera do novo). */
let aberta = null;
let observador = null;
let ligado = false;

const botaoDe = (no) => no.querySelector('.ajuda-botao');
const balaoDe = (no) => no.querySelector('.balao');

/** Cria o "?" de um termo (a chave precisa existir no glossário). `sufixo`: para os ids não se repetirem num diálogo sobre a tela. */
export function ajuda(chave, sufixo = '') {
  const g = POR_CHAVE.get(chave);
  if (!g) throw new Error(`termo fora do glossário: ${chave}`);
  ligarEventos();
  const id = sufixo ? `ajuda-${chave}-${sufixo}` : `ajuda-${chave}`;
  const idTexto = `${id}-texto`;
  const botao = criar('button', {
    type: 'button', class: 'ajuda-botao', id, 'aria-label': `O que é ${g.termo}?`,
    'aria-expanded': 'false', 'aria-controls': idTexto, 'data-consulta': '', // data-consulta: continua ligado na tela só de leitura do celular
  }, criar('span', { 'aria-hidden': 'true' })); // o "?" é desenhado pelo CSS
  const no = criar('span', { class: 'ajuda', 'data-ajuda': chave }, botao, criar('span', { class: 'balao', id: idTexto, role: 'note', hidden: true }));
  botao.addEventListener('click', () => { if (aberta?.no === no) fechar(); else abrir(no); });
  return no;
}

/**
 * Título (ou campo) com o seu "?" ao lado, e não dentro: o nome acessível do título não muda. Se `no` já está na página ou num
 * cartão, o conjunto toma o lugar dele. Devolve o conjunto.
 */
export function comAjuda(no, chave, classe = 'titulo-ajuda', sufixo = '') {
  const conjunto = criar('div', { class: classe });
  if (no.parentNode) no.replaceWith(conjunto);
  conjunto.append(no, ajuda(chave, sufixo));
  return conjunto;
}

/** "?" ao lado do rótulo de um campo feito por `campo()` (fora da `label`). Devolve o próprio campo. */
export function campoComAjuda(c, chave) {
  comAjuda(c.no.querySelector('label'), chave, 'rotulo-ajuda');
  return c;
}

function preencher(no) {
  const g = POR_CHAVE.get(no.dataset.ajuda);
  const balao = balaoDe(no);
  esvaziar(balao);
  balao.append(criar('strong', {}, g.termo), g.texto);
  balao.hidden = false;
  botaoDe(no).setAttribute('aria-expanded', 'true');
}

function abrir(no) {
  fechar();
  aberta = { chave: no.dataset.ajuda, no, emDialogo: no.closest('dialog') };
  preencher(no);
  posicionar();
  observador = new MutationObserver(acompanhar);
  observador.observe(document.body, { childList: true, subtree: true });
}

function fechar(devolverFoco = false) {
  if (!aberta) return;
  const { no } = aberta;
  aberta = null;
  observador?.disconnect();
  observador = null;
  const balao = balaoDe(no);
  balao.hidden = true;
  esvaziar(balao);
  botaoDe(no).setAttribute('aria-expanded', 'false');
  if (devolverFoco && botaoDe(no).isConnected) botaoDe(no).focus({ preventScroll: true });
}

/** A tela mudou: reposiciona; se o "?" aberto foi recriado, reabre no novo e devolve o foco que se perdeu com o antigo. */
function acompanhar() {
  if (!aberta) return;
  if (aberta.no.isConnected) { posicionar(); return; }
  if (aberta.emDialogo && !aberta.emDialogo.isConnected) { fechar(); return; }
  const novo = document.querySelector(`[data-ajuda="${aberta.chave}"]`);
  if (!novo) return; // a tela ainda está sendo desenhada
  aberta.no = novo;
  preencher(novo);
  posicionar();
  const foco = document.activeElement;
  if (!foco || foco === document.body || foco === aberta.emDialogo) botaoDe(novo).focus({ preventScroll: true });
}

/** Faixa livre da janela, em pixels: abaixo do que fica preso no alto e acima do que fica preso embaixo. */
function faixaLivre(no) {
  let alto = 0;
  let baixo = window.innerHeight;
  if (!no.closest('dialog')) { // o diálogo modal fica por cima de tudo
    for (const el of document.querySelectorAll('.faixa-fixa, .barra-estudo')) {
      const r = el.getBoundingClientRect();
      if (r.height && !el.contains(no) && ['sticky', 'fixed'].includes(getComputedStyle(el).position) && r.top <= alto + 1) alto = r.bottom;
    }
    for (const el of document.querySelectorAll('#nav-cel, .impacto-faixa')) {
      const r = el.getBoundingClientRect();
      if (r.height && !el.contains(no) && r.top < baixo && r.bottom > 0) baixo = r.top;
    }
  }
  return { alto: alto + FOLGA, baixo: baixo - FOLGA };
}

function posicionar() {
  if (!aberta?.no.isConnected) return;
  const balao = balaoDe(aberta.no);
  const b = botaoDe(aberta.no).getBoundingClientRect();
  const { alto, baixo } = faixaLivre(aberta.no);
  const largura = document.documentElement.clientWidth;
  const s = balao.style; // CSSOM: permitido pela CSP (style-src 'self')
  s.maxHeight = `${Math.max(0, baixo - alto)}px`;
  s.width = largura < 600 ? `${largura - 24}px` : '';
  const { width: w, height: h } = balao.getBoundingClientRect();
  let x;
  let y;
  if (largura < 600) { // no celular, preso acima da barra inferior; se cobrir o próprio "?", vai para o alto
    x = 12;
    y = baixo - h;
    if (y < b.bottom && b.top < baixo) y = alto;
  } else {
    x = Math.max(FOLGA, Math.min(b.left, largura - FOLGA - w));
    if (b.bottom + 4 + h <= baixo) y = b.bottom + 4;
    else if (b.top - 4 - h >= alto) y = b.top - 4 - h;
    else y = baixo - h;
  }
  s.left = `${x}px`;
  s.top = `${Math.max(alto, y)}px`;
}

function ligarEventos() {
  if (ligado || typeof document === 'undefined' || !document.addEventListener) return;
  ligado = true;
  document.addEventListener('click', (e) => {
    if (aberta && !aberta.no.contains(e.target)) fechar();
  }, true);
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !aberta?.no.isConnected) return;
    e.preventDefault(); // o Esc fecha só o balão: o diálogo ou o Modo reunião continuam
    e.stopPropagation();
    fechar(true);
  }, true);
  document.addEventListener('focusin', (e) => {
    // foco levado a outro controle: fecha, para o balão não cobrir o foco. Durante um redesenho (nó fora da tela) não conta.
    if (!aberta?.no.isConnected || aberta.no.contains(e.target) || e.target.contains(aberta.no)) return;
    if (e.target.closest(`[data-ajuda="${aberta.chave}"]`)) return;
    fechar();
  });
  window.addEventListener('hashchange', () => fechar());
  window.addEventListener('resize', posicionar);
  document.addEventListener('scroll', posicionar, { capture: true, passive: true });
}
