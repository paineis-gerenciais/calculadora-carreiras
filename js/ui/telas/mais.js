// "Mais" (v2): página do celular com o que não cabe na barra inferior: Premissas e método, Carreiras e Base, Configurações do
// estudo, Estudos, relatório da Memória de Cálculo e Exportar. Carreiras e Base ainda são editáveis no celular: o modo só de
// consulta (CA-35.3) chega na parte 2 da etapa R, e o texto abaixo diz isso em vez de prometer o bloqueio.
import { botao } from '../componentes.js';
import { criar, linkRota } from '../dom.js';
import { estudoAberto } from '../estado.js';
import { podeEditar } from '../perfil.js';
import { icone } from '../icones.js';
import { sairDaConta } from '../acesso.js';
import { abrirJanelaExportar } from '../janela-exportar.js';

/** Carreiras e Base ainda se editam no celular até o modo só de consulta (parte 2): o texto diz isso em vez de prometer o bloqueio. */
const AVISO_EDICAO = 'Ainda dá para editar no celular; o modo só de consulta chega na próxima etapa. Para editar, prefira o computador';

export function telaMais(container) {
  const lista = criar('ul', { class: 'lista-mais' });
  const linha = (rota, texto, ic, nota = null) => {
    const a = linkRota('', rota, { class: 'item-mais' });
    a.append(icone(ic), criar('span', { class: 'item-mais-texto' }, texto, nota ? criar('span', { class: 'small muted' }, nota) : null));
    return criar('li', {}, a);
  };
  if (estudoAberto()) {
    lista.append(
      linha('#/premissas', 'Premissas e método', 'premissas', 'Premissas, Memória de Cálculo e como o cálculo é feito'),
      linha('#/carreiras', 'Carreiras', 'carreiras', podeEditar() ? AVISO_EDICAO : 'Consulta'),
      linha('#/base', 'Base', 'base', podeEditar() ? AVISO_EDICAO : 'Consulta'),
      linha('#/memoria', 'Memória de Cálculo (relatório)', 'calc'),
      linha('#/configuracoes', 'Configurações do estudo', 'cfg', podeEditar() ? 'Cópia JSON e logos; equipe chega em breve' : 'Logos; equipe chega em breve'));
    const exp = botao('', { variante: 'fant', atributos: { id: 'btn-mais-exportar', class: 'btn btn-fant item-mais-botao' } });
    exp.append(icone('exportar'), 'Exportar');
    exp.addEventListener('click', () => abrirJanelaExportar());
    lista.append(criar('li', {}, exp));
  }
  lista.append(linha('#/estudos', 'Estudos', 'voltar', 'Trocar de estudo, criar ou importar'));
  const sair = botao('', { variante: 'fant', atributos: { id: 'btn-mais-sair', class: 'btn btn-fant item-mais-botao' } });
  sair.append(icone('sair'), 'Sair');
  sair.addEventListener('click', () => sairDaConta());
  lista.append(criar('li', {}, sair));
  container.append(lista);
}
