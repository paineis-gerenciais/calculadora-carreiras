// Barra do estudo aberto, no topo da área principal (v2): seletor único de cenário (Atual, propostas e "+ Nova proposta"), estado
// do salvamento, Modo reunião e Exportar. A impressão digital do estudo (O3, parecer de segurança) fica no rodapé da página.
// O seletor decide o cenário de todas as telas do estudo (selecao.js).
import { anexar, criar, esvaziar } from './dom.js';
import { botao, faixa } from './componentes.js';
import { assinar, estado, estudoAberto, nomeDoEstudo, salvarAgora } from './estado.js';
import { podeEditar } from './perfil.js';
import { dataHora, hora } from './formatar.js';
import { icone } from './icones.js';
import { abrirJanelaExportar } from './janela-exportar.js';
import { MAX_PROPOSTAS } from './modelo.js';
import { alternarReuniao, assinarReuniao, emReuniao } from './reuniao.js';
import { assinarSelecao, escolher, normalizarSelecao, sel } from './selecao.js';
import { criarProposta, podeCriarProposta } from './acoes-estudo.js';

/**
 * Aviso de estudo que veio da v1 (ADR 0002, 2.3): explica que a diferença entre as duas impressões digitais é esperada (o formato mudou, não
 * os números), que o estudo só é gravado no formato novo quando um Editor salvar e o que fazer. Devolve a lista de nós do aviso ou null.
 * `ultimaCopia`: data da última cópia JSON do estudo (Date), se houver. O Leitor não exporta JSON: o texto dele não pede isso.
 */
export function partesMigracao(migracao, atual, { editor = true, ultimaCopia = null } = {}) {
  if (!migracao?.impressaoV1) return null;
  const copia = ultimaCopia instanceof Date && !Number.isNaN(ultimaCopia.getTime()) ? ` Última cópia JSON: ${dataHora(ultimaCopia)}.` : '';
  return [
    { forte: 'Estudo trazido da v1. ' },
    { texto: 'O formato mudou, por isso o código de conferência é outro; os resultados são os mesmos. Código na v1: ' },
    { codigo: migracao.impressaoV1, id: 'impressao-v1' }, { texto: '. Código atual: ' }, { codigo: atual ?? '…', id: 'impressao-atual' }, { texto: '. ' },
    { texto: editor
      ? `Nada foi gravado ainda: o estudo só passa para o formato novo quando você salvar. Para guardar uma cópia nova, exporte o JSON; o aviso some depois disso.${copia}`
      : `Nada foi gravado: o estudo só passa para o formato novo quando um Editor salvar. Você não precisa fazer nada.${copia}` },
  ];
}

/** Nós do aviso (códigos em <code>), ou null. */
export function conteudoMigracao(migracao, atual, opcoes = {}) {
  return partesMigracao(migracao, atual, opcoes)?.map((p) => (p.forte ? criar('strong', {}, p.forte) : p.codigo !== undefined ? criar('code', { id: p.id }, p.codigo) : p.texto));
}

/** Texto puro do aviso (testes). */
export function textoMigracao(migracao, atual, opcoes = {}) {
  return partesMigracao(migracao, atual, opcoes)?.map((p) => p.forte ?? p.codigo ?? p.texto).join('') ?? null;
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
      ativo ? icone('ok', true) : null, c.papel === 'atual' ? 'Atual' : c.nome);
    if (c.papel === 'atual') b.setAttribute('aria-label', ativo ? 'Atual (cenário escolhido)' : 'Atual');
    b.addEventListener('click', () => escolher(sel.a, i));
    grupo.append(b);
  });
  const pode = podeCriarProposta();
  const nova = criar('button', { type: 'button', class: 'seg-item seg-novo', id: 'btn-nova-proposta', disabled: !pode, 'aria-label': 'Nova proposta', 'aria-describedby': pode ? null : 'razao-nova-proposta' },
    icone('plus', true), criar('span', { class: 'texto-longo' }, 'Nova proposta'), criar('span', { class: 'texto-curto' }, 'Nova'));
  nova.addEventListener('click', () => { if (criarProposta()) irPara('carreiras'); });
  if (podeEditar()) grupo.append(nova);
  return { grupo, pode: pode || !podeEditar() };
}

function avisoMigracao() {
  const c = conteudoMigracao(estado.migracao, estado.impressao, { editor: podeEditar(), ultimaCopia: estado.cabecalho?.ultima_exportacao_json ?? null });
  if (!c) return null;
  const f = faixa('info', ...c); // mesma faixa do resto do aplicativo: o ícone e o texto ficam lado a lado, o texto corre em linha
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
    if (!estudoAberto()) { no.hidden = true; if (rodapeNo) { rodapeNo.hidden = true; esvaziar(rodapeNo); } return; }
    // No Modo reunião a barra some: o palco (palco-reuniao.js) tem a sua, com cenário, Memória de Cálculo, Exportar e Sair.
    if (emReuniao()) { no.hidden = true; return; }
    no.hidden = false;
    normalizarSelecao();
    const t = textoSalvamento();
    const pode = ['pendente', 'erro'].includes(estado.salvamento.tipo);
    const { grupo, pode: podeNova } = seletorDeCenario(irPara);
    const bReuniao = botao('', { variante: 'fant', atributos: { id: 'btn-modo-reuniao' } });
    bReuniao.append(icone('reuniao', true), 'Modo reunião');
    bReuniao.addEventListener('click', () => alternarReuniao());
    const bExportar = botao('', { variante: 'fant', atributos: { id: 'btn-exportar-abrir', 'aria-haspopup': 'dialog' } });
    bExportar.append(icone('exportar', true), 'Exportar');
    bExportar.addEventListener('click', () => abrirJanelaExportar());

    // Uma linha só de controles (spec 5.2): cenário, estado do salvamento, Modo reunião e Exportar (no Modo reunião a barra é a do palco). O nome do estudo aparece aqui só
    // no celular (no computador está no menu); o selo de tipo de dados fica no título da tela e a impressão digital no rodapé.
    anexar(no,
      criar('div', { class: 'barra-linha' },
        criar('p', { class: 'barra-nome', title: nomeDoEstudo() }, criar('strong', {}, nomeDoEstudo())),
        criar('p', { class: `barra-status barra-${t.classe}`, id: 'estado-salvamento', role: 'status' },
          t.icone ? criar('span', { 'aria-hidden': 'true' }, `${t.icone} `) : null, t.texto),
        pode ? botao('Salvar agora', { aoClicar: () => salvarAgora(), atributos: { id: 'btn-salvar-agora' } }) : null,
        grupo,
        podeNova ? null : criar('span', { class: 'small muted', id: 'razao-nova-proposta' }, `Limite de ${MAX_PROPOSTAS} propostas nesta carreira.`),
        criar('span', { class: 'barra-espaco' }),
        criar('div', { class: 'barra-acoes' }, bReuniao, bExportar)),
      avisoMigracao());
    const rodape = document.getElementById('rodape-estudo');
    if (rodape) {
      esvaziar(rodape);
      rodape.hidden = false;
      anexar(rodape, 'Impressão digital do estudo: ', criar('code', { id: 'impressao-digital', title: 'Código curto do conteúdo do estudo. Se não bater com o do último JSON exportado, o estudo foi alterado.' }, estado.impressao ?? '—'));
    }
    if (chave) no.querySelector(chave)?.focus();
  };
  assinar((tipo) => { if (['salvamento', 'estudo', 'impressao'].includes(tipo)) desenhar(); });
  assinarSelecao(desenhar);
  assinarReuniao(desenhar);
  desenhar();
}
