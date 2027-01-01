// Barra do estudo aberto, no topo da área principal (v2): seletor único de cenário (Atual, propostas e "+ Nova proposta"), estado
// do salvamento, Modo reunião e Exportar. Na tela Estudos a barra e o rodapé não aparecem. A impressão digital do estudo (O3, parecer de segurança) fica no rodapé da página.
// O seletor vale para o grupo da tela (consulta ou cadastro) e sempre mostra o cenário que ela usa (selecao.js).
import { anexar, criar, esvaziar } from './dom.js';
import { ajuda } from './ajuda.js';
import { botao, faixa } from './componentes.js';
import { assinar, estado, estudoAberto, nomeDoEstudo, salvarAgora } from './estado.js';
import { podeEditar } from './perfil.js';
import { hora } from './formatar.js';
import { icone } from './icones.js';
import { abrirJanelaExportar } from './janela-exportar.js';
import { MAX_PROPOSTAS } from './modelo.js';
import { alternarReuniao, assinarReuniao, emReuniao } from './reuniao.js';
import { resolverRota } from './rotas.js';
import { assinarSelecao, escolher, normalizarSelecao, sel } from './selecao.js';
import { criarProposta, podeCriarProposta } from './acoes-estudo.js';
import { marcaCenario } from './telas/resultado-v2.js';

/**
 * Aviso de estudo que veio da v1 (especificação v2.1, 3.7): uma frase curta, que continua verdadeira depois de gravar, e os códigos
 * recolhidos em "Ver os códigos". Só aparece no Painel e some com a próxima exportação JSON. Sem o código atual (impressão digital ainda
 * em cálculo), os códigos não são oferecidos. Devolve `{ aviso, codigos }` (listas de partes; `codigos` pode ser null) ou null.
 * O Leitor não exporta JSON: o texto dele não pede isso.
 */
export function partesMigracao(migracao, atual, { editor = true } = {}) {
  if (!migracao?.impressaoV1) return null;
  return {
    aviso: [{ forte: 'Estudo trazido da v1.' }, { texto: ' O código de conferência mudou por causa do formato novo.' }],
    codigos: atual ? [
      { texto: 'Código na v1: ' }, { codigo: migracao.impressaoV1, id: 'impressao-v1' },
      { texto: '. Código atual: ' }, { codigo: atual, id: 'impressao-atual' }, { texto: '.' },
      ...(editor ? [{ texto: ' Para guardar uma cópia no formato novo, exporte o JSON.' }] : []),
    ] : null,
  };
}

const nosDe = (partes) => partes.map((p) => (p.forte ? criar('strong', {}, p.forte) : p.codigo !== undefined ? criar('code', { id: p.id }, p.codigo) : p.texto));

/** Texto puro do aviso, com os códigos (testes). */
export function textoMigracao(migracao, atual, opcoes = {}) {
  const p = partesMigracao(migracao, atual, opcoes);
  return p ? [p.aviso, p.codigos ?? []].map((l) => l.map((x) => x.forte ?? x.codigo ?? x.texto).join('')).filter(Boolean).join(' ') : null;
}

function textoSalvamento() {
  const s = estado.salvamento;
  switch (s.tipo) {
    case 'salvo': return { icone: '✔', classe: 'ok', texto: s.hora ? `Salvo às ${hora(s.hora)}` : 'Salvo' };
    case 'salvando': return { icone: '●', classe: 'neutro', texto: 'Salvando…' };
    case 'pendente': return { icone: '●', classe: 'neutro', texto: 'Alterações ainda não gravadas (gravação automática em instantes)' };
    case 'invalido': return { icone: '▲', classe: 'aviso', texto: `Não salvo: corrija ${s.mensagem || 'os problemas'} para gravar` };
    case 'conflito': return { icone: '▲', classe: 'aviso', texto: 'Estudo alterado em outra aba: nada foi gravado. Reabra o estudo para ver a versão mais recente.' };
    case 'erro': return { icone: '▲', classe: 'aviso', texto: s.mensagem ? `Sem conexão ou erro: não salvo. ${s.mensagem}` : 'Sem conexão: não salvo' };
    default: return { icone: '', classe: 'neutro', texto: '' };
  }
}

/** Seletor único de cenário: um botão por cenário da carreira ativa e "+ Nova proposta". */
function seletorDeCenario(irPara) {
  normalizarSelecao();
  const car = estado.estudo.carreiras[sel.a];
  const grupo = criar('div', { class: 'seg', role: 'group', 'aria-label': 'Cenário' });
  car.cenarios.forEach((c, i) => {
    const ativo = i === sel.b;
    const b = criar('button', { type: 'button', class: 'seg-item', 'aria-current': ativo ? 'true' : null, 'data-cenario-indice': String(i) },
      ativo ? icone('ok', true) : null, criar('span', { class: 'seg-marca' }, marcaCenario(i)), c.papel === 'atual' ? 'Atual' : c.nome);
    if (c.papel === 'atual') b.setAttribute('aria-label', ativo ? 'Atual (cenário escolhido)' : 'Atual');
    b.addEventListener('click', () => escolher(sel.a, i));
    grupo.append(b);
  });
  // A proposta pode ser criada antes de o estudo calcular (ex.: regras prontas e base ainda por importar).
  const pode = podeCriarProposta();
  const nova = criar('button', { type: 'button', class: 'seg-item seg-novo', id: 'btn-nova-proposta', disabled: !pode, 'aria-label': 'Nova proposta', 'aria-describedby': pode ? null : 'razao-nova-proposta' },
    icone('plus', true), criar('span', { class: 'texto-longo' }, 'Nova proposta'), criar('span', { class: 'texto-curto' }, 'Nova'));
  nova.addEventListener('click', () => { if (criarProposta()) irPara('carreiras'); });
  if (podeEditar()) grupo.append(nova);
  const razaoNova = !podeEditar() || pode ? null : `Limite de ${MAX_PROPOSTAS} propostas nesta carreira.`;
  return { grupo, razaoNova };
}

/** Os códigos ficam abertos enquanto a pessoa quiser: a barra é redesenhada a cada gravação. */
let codigosAbertos = false;

function avisoMigracao() {
  const p = partesMigracao(estado.migracao, estado.impressao, { editor: podeEditar() });
  if (!p) return null;
  let codigos = null;
  if (p.codigos) {
    codigos = criar('details', { class: 'aviso-codigos', open: codigosAbertos },
      criar('summary', { id: 'ver-codigos', class: 'btn btn-fant' }, 'Ver os códigos'),
      criar('p', {}, ...nosDe(p.codigos)));
    codigos.addEventListener('toggle', () => { codigosAbertos = codigos.open; });
  }
  const f = faixa('info', ...nosDe(p.aviso), ' ', ajuda('impressao'), ...(codigos ? [codigos] : [])); // mesma faixa do resto do aplicativo
  f.id = 'aviso-migracao';
  f.classList.add('aviso-migracao');
  f.setAttribute('role', 'status');
  return f;
}

export function iniciarBarra(raiz = document, { irPara = (id) => { window.location.hash = `#/${id}`; } } = {}) {
  const no = raiz.getElementById('barra');
  const desenhar = () => {
    // Quem estava com o foco dentro da barra continua com ele depois de redesenhar (seletor, Modo reunião).
    const foco = no.contains(document.activeElement) ? document.activeElement : null;
    const chave = foco ? (foco.id ? `#${foco.id}` : foco.dataset?.cenarioIndice !== undefined ? `[data-cenario-indice="${foco.dataset.cenarioIndice}"]` : null) : null;
    esvaziar(no);
    const rodapeNo = document.getElementById('rodape-estudo');
    const rota = resolverRota(window.location.hash)?.id;
    // A tela Estudos não é de um estudo: sem a barra e sem o rodapé do estudo aberto (especificação v2.1, 3.1).
    if (!estudoAberto() || rota === 'estudos') { no.hidden = true; if (rodapeNo) { rodapeNo.hidden = true; esvaziar(rodapeNo); } return; }
    // No Modo reunião a barra some: o palco (palco-reuniao.js) tem a sua, com cenário, Memória de Cálculo, Exportar e Sair.
    if (emReuniao()) { no.hidden = true; return; }
    no.hidden = false;
    normalizarSelecao();
    const t = textoSalvamento();
    const pode = ['pendente', 'erro'].includes(estado.salvamento.tipo);
    const { grupo, razaoNova } = seletorDeCenario(irPara);
    const bReuniao = botao('', { variante: 'fant', atributos: { id: 'btn-modo-reuniao' } });
    bReuniao.append(icone('reuniao', true), 'Modo reunião');
    bReuniao.addEventListener('click', () => alternarReuniao());
    const bExportar = botao('', { variante: 'fant', atributos: { id: 'btn-exportar-abrir', 'aria-haspopup': 'dialog' } });
    bExportar.append(icone('exportar', true), 'Exportar');
    bExportar.addEventListener('click', () => abrirJanelaExportar());

    const aviso = rota === 'painel' ? avisoMigracao() : null;

    // Uma linha só de controles (spec 5.2): cenário, estado do salvamento, Modo reunião e Exportar (no Modo reunião a barra é a do palco). O nome do estudo aparece aqui só
    // no celular (no computador está no menu); o selo de tipo de dados fica no título da tela e a impressão digital no rodapé.
    anexar(no,
      criar('div', { class: 'barra-linha' },
        criar('p', { class: 'barra-nome', title: nomeDoEstudo() }, criar('strong', {}, nomeDoEstudo())),
        criar('p', { class: `barra-status barra-${t.classe}`, id: 'estado-salvamento', role: 'status' },
          t.icone ? criar('span', { 'aria-hidden': 'true' }, `${t.icone} `) : null, t.texto),
        pode ? botao('Salvar agora', { aoClicar: () => salvarAgora(), atributos: { id: 'btn-salvar-agora' } }) : null,
        grupo,
        razaoNova ? criar('span', { class: 'small muted', id: 'razao-nova-proposta' }, razaoNova) : null,
        criar('span', { class: 'barra-espaco' }),
        criar('div', { class: 'barra-acoes' }, bReuniao, bExportar)),
      aviso);
    const rodape = document.getElementById('rodape-estudo');
    if (rodape) {
      esvaziar(rodape);
      rodape.hidden = false;
      anexar(rodape, 'Impressão digital do estudo: ', criar('code', { id: 'impressao-digital', title: 'Código curto do conteúdo do estudo. Se não bater com o do último JSON exportado, o estudo foi alterado.' }, estado.impressao ?? '—'), aviso ? null : ajuda('impressao')); // um "?" por termo por tela: com o aviso da v1, o dele vale
    }
    if (chave) no.querySelector(chave)?.focus();
  };
  // A barra pode ocupar duas linhas: o índice de Carreiras e a rolagem do foco usam a altura real dela (WCAG 2.4.11).
  if (globalThis.ResizeObserver) new ResizeObserver(() => { document.documentElement.style.setProperty('--altura-barra', `${no.offsetHeight}px`); }).observe(no);
  assinar((tipo) => { if (['salvamento', 'estudo', 'impressao'].includes(tipo)) desenhar(); });
  assinarSelecao(desenhar);
  assinarReuniao(desenhar);
  window.addEventListener('hashchange', desenhar);
  desenhar();
}
