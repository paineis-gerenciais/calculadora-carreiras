// Janela "Exportar" (v2): abre pelo botão da barra do estudo, em qualquer tela do estudo. Reúne Excel, PowerPoint, JSON e o
// relatório da Memória de Cálculo. Depois de um download bem-sucedido a janela fecha sozinha e o resultado aparece numa faixa
// abaixo da barra; em caso de erro ela fica aberta, com o motivo, para tentar de novo. Esc também fecha (<dialog> nativo).
import { comAjuda } from './ajuda.js';
import { abrirDialogo, anunciar, botao, faixa } from './componentes.js';
import { criar, esvaziar, linkRota } from './dom.js';
import { estado } from './estado.js';
import { executarExportacao } from './exportadores.js';
import { icone } from './icones.js';
import { podeExportarJson } from './perfil.js';

const ESPERA_FECHAR_MS = 3000;

const ITENS = [
  { tipo: 'pptx', titulo: 'PowerPoint (.pptx)', botao: 'Baixar PowerPoint', icone: 'reuniao',
    texto: 'Slides de resumo, tabela, gráficos e premissas, com os dois logos e a nota de fonte.' },
  { tipo: 'excel', titulo: 'Excel (.xlsx)', botao: 'Baixar Excel', icone: 'arq',
    texto: 'Tabelas dos resultados (resumo, por exercício, mensal, componentes, avisos) e aba de premissas. Os números são os da tela.' },
  { tipo: 'json', titulo: 'Cópia do estudo (JSON)', botao: 'Baixar JSON', icone: 'exportar',
    texto: 'Cópia completa do estudo (carreiras, tabelas, cenários, base e premissas). É a cópia de segurança: exporte antes de cada reunião com gestores.' },
];

/** Região fixa abaixo da barra, onde fica o resultado da última exportação (no Modo reunião, a faixa do próprio palco). */
function regiaoAviso() {
  return document.getElementById('reuniao-aviso') ?? document.getElementById('aviso-exportacao');
}

export function abrirJanelaExportar() {
  const msg = criar('div', { class: 'dialogo-msg', 'aria-live': 'polite' });
  const botoes = [];
  const lista = criar('ul', { class: 'lista-exportar' });
  let janela = null;
  let fecharDepois = null;
  const travar = (v) => botoes.forEach((b) => { b.disabled = v; });
  for (const it of ITENS.filter((x) => x.tipo !== 'json' || podeExportarJson())) {
    const b = botao(it.botao, { variante: 'fant', atributos: { id: `btn-exportar-${it.tipo}`, 'data-exportar': it.tipo } });
    botoes.push(b);
    b.addEventListener('click', async () => {
      clearTimeout(fecharDepois); // outro download começou: a janela fica aberta
      const rotulo = b.textContent;
      travar(true);
      b.textContent = 'Gerando…';
      esvaziar(msg);
      msg.append(criar('p', { class: 'small muted', role: 'status' }, `Gerando o arquivo (${it.titulo})…`));
      const r = await executarExportacao(it.tipo, { id: estado.id, origem: 'exportar' });
      b.textContent = rotulo;
      travar(false);
      esvaziar(msg);
      if (!r.ok) { msg.append(faixa('erro', r.mensagem)); return; }
      const aviso = regiaoAviso();
      if (aviso) {
        esvaziar(aviso);
        aviso.append(faixa('ok', r.mensagem));
        for (const a of r.avisos ?? []) aviso.append(faixa('aviso', a));
      }
      anunciar(r.mensagem);
      msg.append(faixa('ok', r.mensagem));
      // Fecha sozinha 3 s depois do último download (protótipo aprovado): dá para baixar vários arquivos sem reabrir.
      fecharDepois = setTimeout(() => janela?.fechar(), ESPERA_FECHAR_MS);
    });
    lista.append(criar('li', { class: 'item-exportar' },
      criar('span', { class: 'item-exportar-ic' }, icone(it.icone)),
      criar('div', {}, it.tipo === 'json' ? comAjuda(criar('h3', {}, it.titulo), 'json', 'titulo-ajuda', 'exportar') : criar('h3', {}, it.titulo), criar('p', { class: 'small muted' }, it.texto)), b));
  }
  const relatorio = linkRota('Abrir o relatório', '#/memoria', { class: 'btn btn-fant', id: 'link-exportar-memoria' });
  lista.append(criar('li', { class: 'item-exportar' },
    criar('span', { class: 'item-exportar-ic' }, icone('calc')),
    criar('div', {}, comAjuda(criar('h3', {}, 'Relatório da Memória de Cálculo'), 'memoria', 'titulo-ajuda', 'exportar'),
      criar('p', { class: 'small muted' }, 'Documento com as contas que chegam ao total, para imprimir ou salvar em PDF; a tela do relatório também gera o Excel.')),
    relatorio));
  relatorio.addEventListener('click', () => janela?.fechar());
  // Se a barra for redesenhada com a janela aberta, o botão que a abriu sai do documento e o <dialog> não tem a quem devolver o foco: volta ao botão de mesmo id.
  const idOrigem = document.activeElement?.id;
  janela = abrirDialogo({ titulo: 'Exportar', corpo: criar('div', {}, msg, lista), acoes: [{ texto: 'Fechar', variante: 'fant' }], largo: true,
    aoFechar: () => {
      clearTimeout(fecharDepois);
      if (idOrigem && (!document.activeElement || document.activeElement === document.body)) document.getElementById(idOrigem)?.focus();
    } });
  return janela;
}
