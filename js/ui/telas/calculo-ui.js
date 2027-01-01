// Obtém o resultado do motor para as telas de resultado (projeção, comparação, premissas) e mostra os estados:
// falta de base, problemas no estudo, calculando (com progresso e cancelar), erro e cancelado.
import { horizonte } from '../../motor/validacao.js';
import { botao, faixa, semCaminho, vazio } from '../componentes.js';
import { alvoDoCaminho } from '../completude.js';
import { escolherCadastro } from '../selecao.js';
import { BASE_PRECISA_REIMPORTAR, destinoDoErro } from '../validacao-etapa3.js';
import { criar, esvaziar, linkRota } from '../dom.js';
import { aceitarCusto, avisoDeCusto, custoAlto, custoJaAceito } from '../custo-calculo.js';
import { assinar, calcular, cancelarCalculo, estado, resultadoAtual } from '../estado.js';

/** Nomes das carreiras sem linhas na base. */
export const carreirasSemBase = () => estado.estudo.carreiras.filter((c) => c.base.linhas.length === 0).map((c) => c.nome);

/** Proposta que começa depois do fim do período: o erro só aparece no cálculo, e o botão leva ao campo da vigência dela. */
function ligacaoDaVigencia(erros) {
  const e = erros.find((x) => /\.inicio_vigencia$/.test(x.caminho ?? ''));
  const alvo = e && alvoDoCaminho(e.caminho);
  if (!alvo) return null;
  const a = linkRota('Ir para a vigência da proposta', '#/carreiras', { class: 'btn btn-prim' });
  a.addEventListener('click', () => escolherCadastro(alvo.a, alvo.b, 'proposta'));
  return a;
}

/**
 * Devolve o Resultado (calculando se preciso) ou null depois de mostrar em `area` o estado que impede o cálculo.
 * `tentarDeNovo`: função chamada pelo botão "Calcular de novo" (ex.: redesenhar a tela).
 */
export async function prepararResultado(area, tentarDeNovo) {
  esvaziar(area);
  const falta = carreirasSemBase();
  if (falta.length) {
    area.append(vazio('Falta a base de servidores',
      `Importe a base ${falta.length === 1 ? 'da carreira' : 'das carreiras'} ${falta.join(', ')} para calcular a projeção e comparar propostas.`,
      linkRota('Ir para Base de servidores', '#/base')));
    return null;
  }
  if (!estado.validacao.ok) {
    area.append(faixa('erro', criar('strong', {}, 'O estudo tem problemas e não pode ser calculado.'), ' ', estado.validacao.erros[0].mensagem, ' ',
      estado.validacao.erros[0].codigo === BASE_PRECISA_REIMPORTAR ? linkRota('Ir para a Base de servidores', '#/base') : linkRota(destinoDoErro(estado.validacao.erros[0]).rotulo, destinoDoErro(estado.validacao.erros[0]).rota)));
    return null;
  }
  const atual = resultadoAtual();
  if (atual && !atual.desatualizado) return atual.dados;

  // Custo alto (revisão de segurança, M1): avisa antes de começar; "Cancelar" não calcula nada e "Calcular assim mesmo" segue.
  const alto = custoJaAceito() ? null : custoAlto(estado.estudo);
  if (alto) {
    const recusar = () => {
      esvaziar(area);
      area.append(vazio('Cálculo não iniciado', 'Você cancelou antes de começar. Nada foi alterado no estudo.',
        botao('Calcular assim mesmo', { variante: 'prim', aoClicar: () => { aceitarCusto(); tentarDeNovo(); }, atributos: { id: 'btn-calcular-assim-mesmo' } })));
    };
    area.append(avisoDeCusto(alto, { aoAceitar: () => { aceitarCusto(); tentarDeNovo(); }, aoCancelar: recusar }));
    return null;
  }

  const h = horizonte(estado.estudo);
  const linhas = estado.estudo.carreiras.reduce((s, c) => s + c.base.linhas.length, 0);
  const texto = criar('p', { id: 'texto-calculo' }, `Calculando a projeção: ${h ? h.n : '?'} meses × ${linhas} linhas`);
  const barra = criar('progress', { max: '100', 'aria-label': 'Progresso do cálculo' });
  const cancelar = botao('Cancelar', { aoClicar: () => cancelarCalculo(), atributos: { id: 'btn-cancelar-calculo' } });
  const painel = criar('section', { class: 'cartao calculando', 'aria-busy': 'true' }, texto, barra, cancelar);
  area.append(painel);
  const parar = assinar((tipo) => {
    if (tipo !== 'calculo' || !estado.calculando?.progresso) return;
    const { feitas, total } = estado.calculando.progresso;
    barra.value = total ? Math.round((feitas / total) * 100) : 0;
    texto.textContent = `Calculando a projeção: ${h ? h.n : '?'} meses × ${linhas} linhas (${feitas} de ${total})`;
  });
  try {
    const dados = await calcular();
    return dados;
  } catch (e) {
    esvaziar(area);
    if (e?.cancelado) {
      area.append(vazio('Cálculo cancelado', 'O cálculo foi interrompido. Nada foi alterado no estudo.', botao('Calcular de novo', { variante: 'prim', aoClicar: tentarDeNovo })));
    } else {
      const erros = e?.erros ?? [{ mensagem: 'Erro inesperado no cálculo.' }];
      area.append(faixa('erro', criar('strong', {}, 'Não foi possível calcular a projeção.'),
        criar('ul', { class: 'lista-simples' }, erros.slice(0, 6).map((x) => criar('li', {}, semCaminho(x.mensagem)))),
        ligacaoDaVigencia(erros), ' ',
        botao('Tentar de novo', { aoClicar: tentarDeNovo })));
    }
    return null;
  } finally {
    parar();
  }
}
