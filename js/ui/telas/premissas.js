// T7. Premissas e método (CA-13; LRF art. 16, § 2º; v2, parte 2): memória de premissas legível, com a origem de cada item (definido
// pelo usuário ou padrão), onde editar, lugar natural da Memória de Cálculo, método em palavras simples, avisos do motor e impressão
// digital do estudo (O3).
import { comAjuda } from '../ajuda.js';
import { GLOSSARIO } from '../glossario.js';
import { premissasCompletas } from '../../exportacao/premissas-etapa6.js';
import { NOME_MEMORIA } from '../../exportacao/memoria-dados.js';
import { avisosEmLinguagemSimples, nomeDaCarreiraDoCaminho } from '../avisos-base.js';
import { botao, faixa, selo } from '../componentes.js';
import { criar, esvaziar, linkRota } from '../dom.js';
import { assinar, estado } from '../estado.js';
import { icone } from '../icones.js';
import { abrirPainel } from '../memoria-painel.js';
import { FRASE_AVISO, premissaPtBr } from '../formatar.js';
import { abrirAbaAnalises } from './analises.js';
import { carreirasSemBase, prepararResultado } from './calculo-ui.js';
import { dadosDoCenario } from './resultado-v2.js';

/** Rótulo mais fino da LRF e do calendário (motor, 21.5): o que é hipótese do simulador, sugestão ou projeção aparece como tal. */
const NOME_ROTULO = { informado: 'definido', padrao: 'padrão', hipotese: 'hipótese', sugerido: 'sugerido', projetado: 'projetado' };

const ROTA_DO_GRUPO = (grupo, item) => {
  if (grupo.startsWith('Carreira ')) return '#/carreiras';
  if (grupo === 'Revisão geral' || grupo === 'Inativos e pensionistas') return '#/carreiras';
  if (grupo === 'Resultado') return null;
  if (grupo === 'LRF' || grupo === 'Calendário') return '#/configuracoes';
  if (grupo === 'Sensibilidade' || grupo === 'Pacotes') return '#/analises';
  return '#/cenarios';
};

/** O link das premissas da Sensibilidade abre a aba Sensibilidade da tela Análises. */
function ligarAba(link, grupo) {
  if (grupo === 'Sensibilidade') link.addEventListener('click', () => abrirAbaAnalises('sensibilidade'));
  if (grupo === 'Pacotes') link.addEventListener('click', () => abrirAbaAnalises('pacotes'));
  return link;
}

export async function telaPremissas(container) {
  const area = criar('div', { class: 'area-premissas' });
  container.append(area);
  let parar = () => {};

  const desenhar = async () => {
    parar();
    esvaziar(area);
    const calculavel = carreirasSemBase().length === 0 && estado.validacao.ok;
    let res = null;
    if (calculavel) {
      const sub = criar('div');
      area.append(sub);
      res = await prepararResultado(sub, desenhar);
      if (!res) return;
      sub.remove();
    } else {
      area.append(faixa('info', criar('strong', {}, 'Sem cálculo ainda.'), ' Os itens abaixo vêm do estudo; horizonte e avisos do cálculo aparecem depois que a base for importada e a projeção calculada.'));
    }
    const memoria = premissasCompletas(estado.estudo, res);
    const grupos = new Map();
    for (const m of memoria) {
      if (!grupos.has(m.grupo)) grupos.set(m.grupo, []);
      grupos.get(m.grupo).push(m);
    }
    const codigoNo = criar('code', { id: 'impressao-premissas' }, estado.impressao ?? '—');
    const cartao = (id, titulo, ...filhos) => criar('section', { class: 'cartao cartao-v2', 'aria-labelledby': id }, criar('h2', { id }, titulo), ...filhos);
    const tituloGlossario = criar('h2', { id: 'h-glossario', tabindex: '-1' }, 'Glossário');
    // botão, e não link "#...": o endereço do app é a tela
    const irGlossario = botao('Ir para o glossário', { variante: 'link', atributos: { id: 'btn-ir-glossario' }, aoClicar: () => { tituloGlossario.scrollIntoView({ block: 'start' }); tituloGlossario.focus({ preventScroll: true }); } });
    area.append(criar('p', { class: 'lead' }, 'O que o cálculo assume e como cada número é montado.'), criar('p', {}, irGlossario));
    area.append(cartao('h-resumo-premissas', 'Resumo',
      criar('p', {}, FRASE_AVISO),
      criar('p', { class: 'small' }, 'Impressão digital do estudo: ', codigoNo,
        ' (se não bater com a do último JSON guardado, o estudo foi alterado).'),
      criar('p', { class: 'small' }, 'Tipo de dados: ', estado.estudo.tipo_dados === 'ficticio' ? selo('Dados fictícios', 'ficticio') : selo('Real anonimizado', 'real'))));
    // Premissas por grupo: cada item com valor, origem (definido pelo usuário ou padrão) e o link para editar
    const blocoGrupos = criar('div', { class: 'grupos-premissas' });
    for (const [grupo, itens] of grupos) {
      const idG = `g-${blocoGrupos.childElementCount}-premissas`;
      blocoGrupos.append(criar('section', { class: 'grupo-premissas', 'aria-labelledby': idG },
        criar('h3', { id: idG }, grupo),
        criar('dl', { class: 'premissas-lista' }, itens.map((m) => {
          const rota = ROTA_DO_GRUPO(grupo, m.item);
          return criar('div', { class: 'premissa' },
            criar('dt', {}, m.item),
            criar('dd', { class: 'premissa-valor' }, premissaPtBr(m.valor)),
            criar('dd', { class: 'premissa-origem' }, criar('span', { class: 'so-leitor' }, 'Origem: '), m.origem === 'padrao' ? selo(NOME_ROTULO[m.rotulo] ?? 'padrão', 'info') : selo(NOME_ROTULO[m.rotulo] ?? 'definido', m.rotulo === 'hipotese' ? 'aviso' : 'neutro'),
              rota ? ligarAba(linkRota('Editar', rota, { 'aria-label': `Editar: ${m.item}`, class: 'premissa-editar' }), grupo) : null));
        }))));
    }
    // No celular (abaixo de 860 px) as telas de cadastro são só de leitura: o link "Editar" some e o aviso diz onde editar (como em Carreiras e Base).
    area.append(cartao('h-premissas-estudo', 'Premissas deste estudo',
      criar('div', { class: 'aviso-premissas-cel' }, faixa('info', criar('strong', {}, 'Edite pelo computador.'), ' No celular esta tela é só de leitura. Nada se perde.')),
      blocoGrupos));
    // Memória de Cálculo: onde as contas moram. Abre o painel (consolidado do cenário atual) ou o relatório (Excel e documento para imprimir).
    const acoesMemoria = criar('p', { class: 'acoes' });
    if (res) {
      const d = dadosDoCenario(res);
      const bPainel = botao('', { variante: 'prim', atributos: { id: 'btn-premissas-memoria', 'aria-haspopup': 'dialog' } });
      bPainel.append(icone('calc', true), `Abrir a ${NOME_MEMORIA}`);
      bPainel.addEventListener('click', () => abrirPainel(res, { cen: d.atual.id, carr: d.carreira.id, ex: null, comp: 'total' }, bPainel));
      acoesMemoria.append(bPainel);
    }
    acoesMemoria.append(linkRota('Abrir o relatório da Memória de Cálculo', '#/memoria', { class: 'btn btn-fant', id: 'link-relatorio-memoria' }));
    const cartaoMemoria = cartao('h-memoria-premissas', 'Memória de Cálculo',
      criar('p', {}, 'Cada valor do app abre a sua Memória de Cálculo: do total até o mês, com a conta de cada passo. A soma das partes fecha com o total; a diferença de arredondamento (δ) é informada, nunca escondida. O relatório reúne tudo em Excel e em documento para imprimir.'),
      res ? null : criar('p', { class: 'small muted' }, 'O painel abre depois que a base for importada e a projeção calculada.'),
      acoesMemoria);
    comAjuda(cartaoMemoria.querySelector('h2'), 'memoria');
    area.append(cartaoMemoria);
    area.append(cartao('h-metodo', 'Método em palavras simples',
      criar('ol', { class: 'lista-metodo' }, [
        'Cada servidor é colocado no nível e no grau da tabela da sua carreira.',
        'Mês a mês, o servidor progride e é promovido conforme as trilhas.',
        'Somam-se vencimentos, parcelas, 13º, 1/3 de férias e encargos.',
        'O resultado é somado por exercício e por carreira.',
      ].map((t) => criar('li', {}, t))),
      criar('p', { class: 'small muted' }, 'A descrição completa fica no relatório da Memória de Cálculo.')));
    if (res) {
      const daBase = avisosEmLinguagemSimples(estado.validacao?.avisos ?? [], nomeDaCarreiraDoCaminho(estado.estudo)).simples;
      area.append(cartao('h-avisos-premissas', 'Avisos do cálculo', res.avisos.length || daBase.length
        ? criar('div', {},
          res.avisos.length ? criar('ul', { class: 'lista-avisos' }, res.avisos.slice(0, 200).map((a) => criar('li', {}, criar('span', { 'aria-hidden': 'true' }, '▲ '), `${a.mes}: ${a.mensagem}`))) : null,
          daBase.length ? criar('div', { role: 'status' }, criar('ul', { class: 'lista-avisos' }, daBase.map((a) => criar('li', { 'data-codigo': a.codigo }, criar('span', { 'aria-hidden': 'true' }, '▲ '), a.texto)))) : null)
        : criar('p', {}, 'Nenhum aviso.')));
    }
    // Glossário (CA-7): a mesma lista da ajuda "?", em ordem alfabética
    const termos = [...GLOSSARIO].sort((x, y) => x.termo.localeCompare(y.termo, 'pt-BR'));
    area.append(criar('section', { class: 'cartao cartao-v2', id: 'glossario', 'aria-labelledby': 'h-glossario' }, tituloGlossario,
      criar('dl', { class: 'glossario' }, termos.map((g) => criar('div', { 'data-termo': g.chave }, criar('dt', {}, g.termo), criar('dd', {}, g.texto))))));
    area.append(botao('Atualizar', { aoClicar: desenhar, atributos: { id: 'btn-atualizar-premissas' } }));
    // a impressão digital é calculada depois da edição: atualiza o código quando chegar
    parar = assinar((tipo) => { if (tipo === 'impressao') codigoNo.textContent = estado.impressao ?? '—'; });
  };
  await desenhar();
  return () => parar();
}
