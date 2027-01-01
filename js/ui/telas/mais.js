// "Mais" (v2): página do celular com o que não cabe na barra inferior: Premissas e método, Carreiras e Base, Configurações do
// estudo, Estudos, relatório da Memória de Cálculo e Exportar. No celular, Carreiras e Base são só de consulta.
import { botao, marcaDeFalta } from '../componentes.js';
import { marcasDeFalta } from '../completude.js';
import { criar, linkRota } from '../dom.js';
import { estado, estudoAberto } from '../estado.js';
import { GRUPOS_MENU } from '../rotas.js';
import { podeEditar } from '../perfil.js';
import { icone } from '../icones.js';
import { sairDaConta } from '../acesso.js';
import { abrirJanelaExportar } from '../janela-exportar.js';

/** Abaixo de 860 px, Carreiras e Base travam a edição (leitura.js): o texto diz onde editar. */
const AVISO_EDICAO = 'No celular, só consulta; para editar, use o computador';

export function telaMais(container) {
  const linha = (rota, texto, ic, nota = null, falta = false) => {
    const a = linkRota('', rota, { class: 'item-mais' });
    a.append(icone(ic), criar('span', { class: 'item-mais-texto' }, texto, nota ? criar('span', { class: 'small muted' }, nota) : null));
    if (falta) a.append(marcaDeFalta());
    return criar('li', {}, a);
  };
  const lista = criar('ul', { class: 'lista-mais' });
  if (estudoAberto()) {
    const falta = marcasDeFalta(estado.estudo, estado.validacao.erros);
    const cadastro = podeEditar() ? AVISO_EDICAO : 'Consulta';
    const linhas = [
      [linha('#/painel', 'Painel', 'painel'), linha('#/cenarios', 'Cenários', 'cenarios'), linha('#/analises', 'Análises', 'analises')],
      [linha('#/carreiras', 'Carreiras', 'carreiras', cadastro, falta.carreiras), linha('#/base', 'Base de servidores', 'base', cadastro, falta.base)],
      [linha('#/premissas', 'Premissas e método', 'premissas', 'Premissas, Memória de Cálculo e como o cálculo é feito'), linha('#/memoria', 'Memória de Cálculo (relatório)', 'calc')],
    ];
    GRUPOS_MENU.forEach((g, i) => {
      const id = `mais-grupo-${i + 1}`;
      container.append(criar('h2', { class: 'mais-grupo', id }, g), criar('ul', { class: 'lista-mais', 'aria-labelledby': id }, linhas[i]));
    });
    lista.append(linha('#/configuracoes', 'Configurações do estudo', 'cfg', podeEditar() ? 'Cópia JSON, logos e histórico' : 'Logos e proteção de grupos'));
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
