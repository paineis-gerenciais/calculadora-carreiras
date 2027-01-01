// Casca da interface: logos com texto alternativo, menu, navegação entre telas e faixa de tipo de dados.
// Dados só entram no DOM por textContent (ver dom.js). As telas são funções registradas por id (ver main.js).
import { criar, esvaziar, linkRota } from './dom.js';
import { icone } from './icones.js';
import { GRUPOS_MENU, NAV_CELULAR, ROTA_PADRAO, TELAS, resolverRota, telasDoMenu, trilhaDe } from './rotas.js';
import { marcaDeFalta, seloTipo, vazio } from './componentes.js';
import { marcasDeFalta } from './completude.js';
import { abrirJanelaExportar } from './janela-exportar.js';
import { definirReuniao, emReuniao } from './reuniao.js';
import { assinar, estado, estudoAberto, nomeDoEstudo, tipoDeDados } from './estado.js';
import { sairDaConta } from './acesso.js';
import { definirTela } from './selecao.js';
import { ARQUIVOS_LOGO_PADRAO, criarImagemLogo, listaDeLogos, resolverLogos } from './logos-site.js';
import { TELAS_COM_FAIXA_CONSULTA, TELAS_SOMENTE_LEITURA, faixaConsulta, vigiarLeitor } from './modo-leitor.js';
import { nomeDoPerfil, perfilAtual, podeVerHistorico, rotuloAtual } from './perfil.js';

/** Sem arquivo de logo: mostra o texto alternativo dentro de caixa tracejada, nunca imagem quebrada (CA-19). */
function protegerLogo(img) {
  const trocar = () => {
    const classes = [...img.classList].filter((c) => c !== 'logo-img').concat('logo-texto');
    const caixa = criar('span', { class: classes.join(' '), role: 'img', 'aria-label': img.dataset.textoAlternativo }, img.dataset.textoAlternativo);
    img.replaceWith(caixa);
  };
  img.addEventListener('error', trocar, { once: true });
  if (img.complete && img.naturalWidth === 0) trocar();
}
function protegerLogos(raiz) {
  for (const img of raiz.querySelectorAll('img.logo-img')) protegerLogo(img);
}

const ROTULO_LADO = { esquerda: 'Logo esquerda', direita: 'Logo direita' };
const CLASSE_LADO = { esquerda: 'logo-esq', direita: 'logo-dir' };

/**
 * Cabeçalho com os logos do estudo aberto (etapa 8, #32): o escolhido na lista do site ou, sem escolha (ou com escolha que a lista não
 * tem, ou lista indisponível), o logo atual. Só troca o elemento do lado cujo arquivo mudou.
 */
function ligarLogosDoEstudo(raiz) {
  const atuais = { esquerda: ARQUIVOS_LOGO_PADRAO.esquerda, direita: ARQUIVOS_LOGO_PADRAO.direita };
  let senha = 0;
  const aplicar = async () => {
    const minha = ++senha;
    const r = resolverLogos(await listaDeLogos(), estado.estudo?.estudo?.logos);
    if (minha !== senha) return;
    for (const lado of ['esquerda', 'direita']) {
      const item = r[lado];
      const arquivo = item?.arquivo ?? ARQUIVOS_LOGO_PADRAO[lado];
      if (arquivo === atuais[lado]) continue;
      const no = raiz.querySelector(`.logos .${CLASSE_LADO[lado]}`);
      if (!no) continue;
      const rotulo = item ? `${ROTULO_LADO[lado]}: ${item.nome}` : ROTULO_LADO[lado];
      const img = criarImagemLogo({ arquivo, alt: rotulo, classe: `logo-img ${CLASSE_LADO[lado]}`, dados: { textoAlternativo: `${rotulo}${item ? '' : ' (arquivo a fornecer)'}` } });
      if (!img) continue;
      no.replaceWith(img);
      atuais[lado] = arquivo;
      protegerLogo(img);
    }
  };
  assinar((tipo) => { if (tipo === 'estudo') aplicar(); });
  globalThis.window?.addEventListener('logos-atualizados', aplicar);
}

/** "Ir para o conteúdo": foca o conteúdo sem mudar o hash (o hash é a rota; "#conteudo" não é uma tela). */
function configurarPular(raiz) {
  const pular = raiz.querySelector('.pular');
  pular?.addEventListener('click', (e) => {
    e.preventDefault();
    raiz.getElementById('conteudo').focus();
  });
}

/** Item do menu lateral: ícone, texto e (se faltar algo) uma nota. */
function itemMenu(tela) {
  const a = linkRota('', `#/${tela.id}`, { 'data-rota': tela.id, class: 'item' });
  a.append(icone(tela.icone), criar('span', { class: 'item-texto' }, tela.titulo));
  return a;
}

/** Monta o menu lateral (Estudos, Ver resultados, Cadastrar, Entender o cálculo) e a barra inferior do celular (Painel, Cenários, Análises, Mais). */
function construirMenus(raiz) {
  const lista = raiz.getElementById('menu-lista');
  esvaziar(lista);
  const estudos = linkRota('', '#/estudos', { 'data-rota': 'estudos', class: 'item item-estudos' });
  estudos.append(icone('voltar'), criar('span', { class: 'item-texto' }, 'Estudos'));
  lista.append(estudos, criar('p', { class: 'menu-estudo', id: 'menu-estudo', hidden: true }));
  GRUPOS_MENU.forEach((g, i) => {
    const id = `grupo-menu-${i + 1}`;
    lista.append(criar('div', { class: 'grupo-menu', 'data-grupo': g, hidden: true },
      criar('p', { class: 'grupo', id }, g),
      criar('div', { role: 'group', 'aria-labelledby': id }, telasDoMenu(g).map(itemMenu))));
  });
  // Rodapé do menu (spec 4): Configurações do estudo e, só para o Editor, o Histórico. Sair fica no cabeçalho (sempre à vista).
  lista.append(criar('div', { class: 'menu-rodape grupo-menu', 'data-grupo': 'rodape', hidden: true },
    itemMenu(TELAS.find((t) => t.id === 'configuracoes')),
    podeVerHistorico() ? itemMenu(TELAS.find((t) => t.id === 'historico')) : null));
  const nav = raiz.getElementById('nav-cel');
  esvaziar(nav);
  const cel = (id, texto, ic) => {
    const a = linkRota('', `#/${id}`, { 'data-rota': id, class: 'item-cel' });
    a.append(icone(ic), criar('span', {}, texto));
    return a;
  };
  nav.append(
    cel('painel', 'Painel', 'painel'), cel('cenarios', 'Cenários', 'cenarios'), cel('analises', 'Análises', 'analises'), cel('mais', 'Mais', 'mais'));
}

/** Cabeçalho: quem está conectado (rótulo e perfil, nunca o e-mail) e o botão Sair. */
function desenharSessao(raiz) {
  const no = raiz.getElementById('sessao');
  const perfil = perfilAtual();
  if (!perfil) { no.hidden = true; return; }
  const sair = criar('button', { type: 'button', class: 'btn btn-fant', id: 'btn-sair', 'aria-label': 'Sair da conta' }, icone('sair', true), 'Sair');
  sair.addEventListener('click', () => sairDaConta());
  esvaziar(no);
  no.append(criar('p', { class: 'sessao-nome small', id: 'sessao-nome' }, rotuloAtual() ? `${rotuloAtual()} · ` : '', nomeDoPerfil(perfil)), sair);
  no.hidden = false;
}

/** Barra inferior do celular: só com estudo aberto e fora de Estudos, que lista vários (o cartão "Continuar" volta ao aberto). */
function mostrarBarraInferior(raiz, hash = window.location.hash) {
  raiz.getElementById('nav-cel').hidden = !estudoAberto() || resolverRota(hash)?.id === ROTA_PADRAO;
}

/** Mostra os grupos de estudo e a barra inferior só com estudo aberto; marca o que falta em Carreiras, Base de servidores e "Mais". */
function atualizarMenu(raiz) {
  const aberto = estudoAberto();
  for (const g of raiz.querySelectorAll('#menu-lista .grupo-menu')) g.hidden = !aberto;
  const nome = raiz.getElementById('menu-estudo');
  nome.hidden = !aberto;
  nome.textContent = aberto ? nomeDoEstudo() : '';
  mostrarBarraInferior(raiz);
  raiz.body.classList.toggle('com-estudo', aberto);
  // Fonte única com o Painel, Carreiras e Base (completude.js)
  const falta = aberto ? marcasDeFalta(estado.estudo, estado.validacao.erros) : { carreiras: false, base: false };
  const marcar = (seletor, marcado) => {
    const link = raiz.querySelector(seletor);
    if (!link) return;
    link.querySelector('.menu-nota')?.remove();
    if (marcado) link.append(marcaDeFalta());
  };
  marcar('#menu-lista a[data-rota="carreiras"]', falta.carreiras);
  marcar('#menu-lista a[data-rota="base"]', falta.base);
  marcar('#nav-cel a[data-rota="mais"]', falta.carreiras || falta.base);
}

function desenharTrilha(raiz, tela) {
  const ol = raiz.getElementById('trilha');
  esvaziar(ol);
  const itens = trilhaDe(tela, nomeDoEstudo());
  itens.forEach((item, i) => {
    const ultimo = i === itens.length - 1;
    ol.append(criar('li', ultimo ? { 'aria-current': 'page' } : {}, item.rota && !ultimo ? linkRota(item.texto, item.rota) : item.texto));
  });
}

/**
 * Faixa permanente "Dados fictícios": visível quando o estudo aberto é fictício (CA-20). Para 'real_anonimizado' ou
 * sem estudo aberto a faixa some (a barra do estudo mostra o selo "Real anonimizado").
 */
export function definirTipoDados(raiz, tipo) {
  const faixa = raiz.getElementById('faixa-tipo');
  faixa.hidden = tipo !== 'ficticio';
  raiz.body.classList.toggle('com-faixa', !faixa.hidden);
  faixa.dataset.tipo = tipo ?? '';
  return !faixa.hidden;
}

/** Liga a casca: rota inicial, mudança de rota, menu, logos. `telas`: { id: (area, contexto) => limpeza? }. */
export function iniciarCasca(raiz = document, janela = window, { telas = {} } = {}) {
  protegerLogos(raiz);
  ligarLogosDoEstudo(raiz);
  configurarPular(raiz);
  desenharSessao(raiz);
  construirMenus(raiz);
  atualizarMenu(raiz);
  const links = [...raiz.querySelectorAll('#menu-lista a[data-rota]')];
  const linksCel = [...raiz.querySelectorAll('#nav-cel a[data-rota]')];
  let primeira = true;
  let limpeza = null;
  let senha = 0;
  let rotaAtual = null;

  const contexto = { raiz, janela, irPara: (id) => { janela.location.hash = `#/${id}`; } };

  const desenhar = async () => {
    const tela = resolverRota(janela.location.hash);
    const area = raiz.getElementById('tela');
    const minha = ++senha;
    if (typeof limpeza === 'function') { try { limpeza(); } catch { /* a tela anterior já saiu */ } }
    limpeza = null;
    esvaziar(area);
    definirTela(tela?.id); // Carreiras e Base usam o cenário do cadastro; as demais, o da consulta
    area.setAttribute('aria-busy', 'true');
    const titulo = tela ? tela.titulo : 'Tela não encontrada';
    const h1 = criar('h1', { class: 'titulo-tela', tabindex: '-1' }, titulo);
    const conteudo = criar('div', { class: 'tela-conteudo' });
    // O selo do tipo de dados fica ao lado do título (a faixa fixa cobre o resto da tela).
    const comSelo = tela?.dentroDoEstudo && estudoAberto();
    area.append(criar('div', { class: 'titulo-linha' }, h1, comSelo ? seloTipo(estado.estudo.tipo_dados) : null), conteudo);
    if (!tela) {
      conteudo.append(vazio('Esta tela não existe', 'Use o menu para escolher uma tela.', linkRota('Ir para Estudos', `#/${ROTA_PADRAO}`)));
    } else if (tela.dentroDoEstudo && !estudoAberto()) {
      conteudo.append(vazio(tela.vazio.titulo, tela.vazio.texto, linkRota('Ir para Estudos', `#/${ROTA_PADRAO}`)));
    } else if (tela.soEditor && !podeVerHistorico()) {
      conteudo.append(vazio('Tela só para o Editor', 'Esta tela é vista apenas por quem edita os estudos.', linkRota('Ir para Estudos', `#/${ROTA_PADRAO}`)));
    } else if (telas[tela.id]) {
      try {
        // Leitor: nas telas de cadastro os campos ficam só para leitura e somem os botões que alteram o estudo (modo-leitor.js).
        const consulta = TELAS_COM_FAIXA_CONSULTA.has(tela.id) ? faixaConsulta() : null;
        if (consulta) conteudo.before(consulta);
        const soltar = vigiarLeitor(conteudo, { campos: TELAS_SOMENTE_LEITURA.has(tela.id) });
        const r = await telas[tela.id](conteudo, contexto);
        const juntar = typeof r === 'function' ? () => { soltar(); r(); } : soltar;
        if (minha !== senha) { juntar(); return; }
        limpeza = juntar;
      } catch (e) {
        if (minha !== senha) return;
        esvaziar(conteudo);
        conteudo.append(vazio('Não foi possível abrir esta tela', 'Ocorreu um erro inesperado. Volte a Estudos e abra o estudo de novo.', linkRota('Ir para Estudos', `#/${ROTA_PADRAO}`)));
        console.error(e);
      }
    } else {
      conteudo.append(vazio(tela.vazio.titulo, tela.vazio.texto));
    }
    if (minha === senha) area.setAttribute('aria-busy', 'false');
  };

  const mostrar = () => {
    // Rota antiga "#/exportar" (a v1 tinha uma tela): leva ao Painel e abre a janela Exportar; sem estudo aberto, vai a Estudos.
    let abrirExportar = false;
    if (janela.location.hash === '#/exportar') {
      abrirExportar = estudoAberto();
      janela.history.replaceState(null, '', abrirExportar ? '#/painel' : '#/estudos');
    }
    const tela = resolverRota(janela.location.hash);
    definirTipoDados(raiz, tela?.id === ROTA_PADRAO ? null : tipoDeDados());
    mostrarBarraInferior(raiz, janela.location.hash);
    const alvo = tela?.pai ?? tela?.id;
    for (const a of links) {
      if (tela && a.dataset.rota === alvo) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    }
    // No celular, "Mais" vale para tudo o que não tem botão próprio na barra inferior.
    const noCelular = !NAV_CELULAR.slice(0, 3).includes(alvo) && (tela?.dentroDoEstudo || alvo === 'mais');
    for (const a of linksCel) {
      if (tela && (a.dataset.rota === alvo || (a.dataset.rota === 'mais' && noCelular))) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    }
    desenharTrilha(raiz, tela);
    // Telas de lista (Estudos) não têm menu lateral: o conteúdo fica centralizado (spec 2.4).
    raiz.body.classList.toggle('tela-lista', tela?.id === ROTA_PADRAO);
    raiz.title = `${tela ? tela.titulo : 'Tela não encontrada'} · Simulador de carreiras`;
    // O modo reunião só vale dentro de um estudo aberto. Navegar de uma tela do estudo para outra (ex.: o link "Abrir o relatório" do
    // painel da Memória de Cálculo) sai da reunião; entrar nela a partir da lista de Estudos (cartão "Abrir em reunião") não.
    const veioDeDentro = rotaAtual !== null && TELAS.find((t) => t.id === rotaAtual)?.dentroDoEstudo;
    if (!(tela?.dentroDoEstudo && estudoAberto()) || (emReuniao() && veioDeDentro && tela.id !== rotaAtual)) definirReuniao(false);
    rotaAtual = tela?.id ?? null;
    const pronto = desenhar();
    // Na primeira carga o foco fica no começo da página; depois, vai para o título da nova tela.
    // Em reunião o foco é do palco (palco-reuniao.js), mesmo quando a reunião abre pelo cartão da lista de Estudos junto com a troca de rota.
    if (!primeira && !emReuniao()) raiz.querySelector('.titulo-tela')?.focus();
    primeira = false;
    if (abrirExportar) pronto.then(() => abrirJanelaExportar());
    return pronto;
  };

  // Em Estudos a tela lista vários estudos: a faixa do estudo aberto não vale ali (especificação v2.1, 3.1).
  const tipoDaTela = () => (resolverRota(janela.location.hash)?.id === ROTA_PADRAO ? null : tipoDeDados());
  const aoMudarEstudo = (tipo) => {
    if (tipo !== 'estudo') return;
    definirTipoDados(raiz, tipoDaTela());
    atualizarMenu(raiz);
    desenharTrilha(raiz, resolverRota(janela.location.hash));
  };
  assinar(aoMudarEstudo);
  definirTipoDados(raiz, tipoDaTela());

  janela.addEventListener('hashchange', mostrar);
  mostrar();
  return {
    irPara: contexto.irPara,
    telas: TELAS,
    /** Redesenha a tela atual (ex.: depois de abrir ou fechar um estudo). */
    redesenhar: () => desenhar(),
    rotaAtual: () => rotaAtual,
  };
}
