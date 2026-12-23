// Árvore recolhível do resultado de um pacote e da comparação de dois pacotes (etapa 7, PR 3, #34). Só desenha o que o motor devolveu
// (regras 23.3): nenhum número é calculado aqui, e nenhum nó pequeno é revelado (a proteção de grupos pequenos é do motor).
// Cada nó com filhos é um <details> nativo (teclado e leitor de tela sem ARIA extra); nó sem filhos é um bloco simples.
import { criar } from './dom.js';
import { selo } from './componentes.js';
import { avisosDoNo, dinheiroQuebravel, temAvisoNo, medidasComparadas, medidasDoNo, nomeDoNo, tipoDoNo } from './pacotes-formato.js';

const fechados = new Set(); // chaves de nós que o usuário recolheu (vale na sessão, para a árvore não fechar a cada redesenho)
const abertos = new Set(); // chaves de nós abaixo do segundo nível que o usuário abriu
const abertoPorPadrao = (no) => no.nivel <= 2; // raiz e grupos do primeiro e do segundo nível (revisão de design, M4 e R2); as carreiras aparecem sem precisar abrir (botão "Abrir todos os grupos")
const estaAberto = (no, visao) => { const c = `${visao}|${no.chave}`; return abertos.has(c) || (abertoPorPadrao(no) && !fechados.has(c)); };

function ligarDetalhe(det, no, visao) {
  det.addEventListener('toggle', () => {
    const c = `${visao}|${no.chave}`;
    if (det.open) { fechados.delete(c); if (!abertoPorPadrao(no)) abertos.add(c); } else { abertos.delete(c); if (abertoPorPadrao(no)) fechados.add(c); }
  });
}

const dl = (medidas) => criar('dl', { class: 'pac-medidas' }, medidas.map((m) => criar('div', { class: 'pac-medida', 'data-medida': m.id }, criar('dt', {}, m.rotulo), criar('dd', {}, m.texto))));

function cabecaDoNo(no, resumo, bloco) {
  return [criar('span', { class: 'pac-nome' }, nomeDoNo(no)),
    no.tipo === 'carreira' ? criar('span', { class: 'pac-tipo small muted' }, `(${tipoDoNo(no).toLowerCase()}${no.cenario ? `, ${no.cenario.nome}` : ''})`) : null,
    temAvisoNo(no, bloco) ? selo('poucas pessoas', 'aviso') : null,
    resumo ? criar('span', { class: 'pac-resumo' }, resumo) : null];
}
/** Aviso de nó pequeno, dentro do bloco do nó (o total é mostrado; a tela só avisa). */
const avisoNo = (no, k, bloco) => avisosDoNo(no, k, bloco).map((a) => criar('p', { class: 'pac-pequeno small', role: 'note', 'data-pequeno': a.parte }, `Atenção, ${a.texto}.`));

/** Árvore de uma visão de pacote. `periodo`: null (horizonte) ou índice do exercício. */
export function arvorePacote(visao, periodo, k) {
  const resumoDe = (no) => { const m = medidasDoNo(no, periodo); return `Total ${m.find((x) => x.id === 'pacote').texto} · Impacto ${m.find((x) => x.id === 'impacto').texto}`; };
  const desenhar = (no) => {
    const temFilhos = no.filhos.length > 0;
    const corpo = [dl(medidasDoNo(no, periodo)), avisoNo(no, k, visao.bloco)];
    if (no.filhos.length) corpo.push(criar('ul', { class: 'pac-filhos lista-sem-marcador' }, no.filhos.map(desenhar)));
    if (!temFilhos) return criar('li', { class: `pac-no pac-${no.tipo}`, 'data-chave': no.chave }, criar('div', { class: 'pac-folha' }, criar('p', { class: 'pac-cab' }, cabecaDoNo(no, null, visao.bloco)), corpo[0], corpo[1]));
    const det = criar('details', { class: 'pac-det', open: estaAberto(no, visao.bloco) }, criar('summary', {}, cabecaDoNo(no, resumoDe(no), visao.bloco)), ...corpo);
    ligarDetalhe(det, no, visao.bloco);
    return criar('li', { class: `pac-no pac-${no.tipo}`, 'data-chave': no.chave }, det);
  };
  return criar('ul', { class: 'pac-arvore lista-sem-marcador' }, desenhar(visao.raiz));
}

/**
 * Árvore da comparação (horizonte todo): por nó, cada medida com A, B e a diferença (B menos A). Os nomes dos pacotes ficam numa legenda
 * única, no topo (revisão de design, A2); em cada medida só "A", "B" e "Dif.", em linhas curtas a 360 px e em três colunas no computador.
 */
export function arvoreComparacao(visao, comparacao, k) {
  // cabeçalho único A | B | Dif. por nó; cada medida traz só os três valores, em três colunas (nomes completos na legenda e no title)
  const cabTrio = criar('div', { class: 'pac-trio pac-trio-cab', 'aria-hidden': 'true' },
    criar('abbr', { title: `Pacote A: ${comparacao.a.nome}` }, 'A'), criar('abbr', { title: `Pacote B: ${comparacao.b.nome}` }, 'B'), criar('abbr', { title: 'Diferença: B menos A' }, 'Dif.'));
  const valor = (rot, curto, t) => criar('span', { class: 'pac-valor', 'data-rot': curto }, criar('span', { class: 'so-leitor' }, `${rot}: `), t);
  const medidas = (no) => criar('dl', { class: 'pac-medidas pac-comparadas' }, cabTrio.cloneNode(true), medidasComparadas(no).map((m) => criar('div', { class: 'pac-medida pac-medida-comp', 'data-medida': m.id },
    criar('dt', {}, m.rotulo),
    criar('dd', { class: 'pac-trio' }, valor('Pacote A', 'A', dinheiroQuebravel(m.a)), valor('Pacote B', 'B', dinheiroQuebravel(m.b)), valor('Diferença', 'Dif.', dinheiroQuebravel(`${m.dif}${m.difRel && m.difRel !== 'n/d' ? ` (${m.difRel})` : ''}`))))));
  const resumoDe = (no) => `Diferença (B menos A) ${medidasComparadas(no)[0].dif}`;
  const desenhar = (no) => {
    const temFilhos = no.filhos.length > 0;
    if (!temFilhos) return criar('li', { class: `pac-no pac-${no.tipo}`, 'data-chave': no.chave }, criar('div', { class: 'pac-folha' }, criar('p', { class: 'pac-cab' }, cabecaDoNo(no, null, visao.bloco)), medidas(no), avisoNo(no, k, visao.bloco)));
    const det = criar('details', { class: 'pac-det', open: estaAberto(no, `c-${visao.bloco}`) }, criar('summary', {}, cabecaDoNo(no, resumoDe(no), visao.bloco)), medidas(no), avisoNo(no, k, visao.bloco),
      criar('ul', { class: 'pac-filhos lista-sem-marcador' }, no.filhos.map(desenhar)));
    ligarDetalhe(det, no, `c-${visao.bloco}`);
    return criar('li', { class: `pac-no pac-${no.tipo}`, 'data-chave': no.chave }, det);
  };
  return criar('ul', { class: 'pac-arvore lista-sem-marcador' }, desenhar(visao.raiz));
}

/** Abrir tudo e Recolher tudo, para o gestor ver o detalhe sem abrir nó por nó (revisão de design, M4). */
export function botoesAbrirTudo(raiz) {
  const todos = (aberto) => { for (const d of raiz.querySelectorAll('details.pac-det')) d.open = aberto; };
  const mk = (texto, aberto, id) => { const b = criar('button', { type: 'button', class: 'btn btn-fant', id }, texto); b.addEventListener('click', () => todos(aberto)); return b; };
  return criar('div', { class: 'acoes pac-abrir' }, mk('Abrir todos os grupos', true, 'btn-pac-abrir'), mk('Recolher todos', false, 'btn-pac-recolher'));
}
