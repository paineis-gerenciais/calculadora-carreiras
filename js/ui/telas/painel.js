// Painel (v2): abre no resultado, não na edição. Resultado em destaque, resumo por exercício sempre visível, gráfico de custo,
// próximos passos e avisos do cálculo. Segue o cenário escolhido na barra do estudo. Todo valor abre a Memória de Cálculo.
import { ajuda, comAjuda } from '../ajuda.js';
import { decomposicao, temBlocoAParte } from '../inativos.js';
import { cartaoLrfPainel } from '../lrf-ui.js';
import { mostrarAvisoPendente } from '../avisos.js';
import { specCusto } from '../../exportacao/graficos.js';
import { botao, faixa, selo } from '../componentes.js';
import { avisosEmLinguagemSimples, nomeDaCarreiraDoCaminho } from '../avisos-base.js';
import { anexar, criar, esvaziar, linkRota } from '../dom.js';
import { estado } from '../estado.js';
import { desenharGrafico } from '../graficos.js';
import { icone } from '../icones.js';
import { abrirJanelaExportar } from '../janela-exportar.js';
import { valoresMemoria } from '../memoria-painel.js';
import { definirReuniao } from '../reuniao.js';
import { assinarSelecao, escolher, escolherCadastro, normalizarSelecao, sel } from '../selecao.js';
import { faltasDoEstudo } from '../completude.js';
import { periodoDoResultado, sentidoDoImpacto, somando, textoPeriodo, textoQuantidade } from '../periodo.js';
import { podeEditar } from '../perfil.js';
import { BASE_PRECISA_REIMPORTAR, destinoDoErro } from '../validacao-etapa3.js';
import { abrirBaseNaCarreira } from './base.js';
import { criarProposta, podeCriarProposta } from '../acoes-estudo.js';
import { carreirasSemBase, prepararResultado } from './calculo-ui.js';
import { blocoInativosAParte, linhaInativosAParte, decomposicaoInativos, notaIngressantesProjetados, campoCarreira, comSinal, dadosDoCenario, avisoCarreirasPequenas, avisoPeriodo, marcaCenario, faixaDesatualizado, proximosPassos, tabelaResumo } from './resultado-v2.js';
import { percentual, reais } from '../formatar.js';

export async function telaPainel(container, ctx) {
  mostrarAvisoPendente(container); // ex.: exemplo que ficou só na memória desta aba, ou estudo relido depois de um conflito
  const topo = criar('div', { class: 'painel-topo' });
  const area = criar('div', { class: 'area-painel' });
  container.append(topo, area);
  let graficos = [];
  const limpar = () => { graficos.forEach((g) => g?.destruir?.()); graficos = []; };
  let pararAviso = () => {};
  let ativa = true;
  let seq = 0;
  let focarDestaque = false;

  const acoes = {
    novaProposta: () => { if (criarProposta()) ctx.irPara('carreiras'); },
    reuniao: () => definirReuniao(true),
    exportar: () => abrirJanelaExportar(),
  };

  const desenhar = async () => {
    const meu = ++seq;
    pararAviso();
    pararAviso = () => {};
    normalizarSelecao();
    const faltaBase = carreirasSemBase().length > 0;
    if (faltaBase || !estado.validacao.ok) {
      limpar();
      esvaziar(topo);
      esvaziar(area);
      desenharIncompleto();
      return;
    }
    // Enquanto calcula, o resultado anterior continua na tela, com o progresso (ou o erro e "Tentar de novo") acima dele.
    const anterior = area.querySelector('.hero');
    const espera = anterior ? criar('div', { class: 'painel-espera' }) : area;
    if (anterior) { area.querySelector('.painel-espera')?.remove(); area.prepend(espera); }
    const res = await prepararResultado(espera, desenhar);
    if (!res || !ativa || meu !== seq) return;
    limpar();
    esvaziar(topo);
    esvaziar(area);
    desenharResultado(res);
  };

  /** Botão que leva ao que falta: Carreiras abre no cadastro, na seção do item; Base abre na carreira dele. */
  function ligacaoDaFalta(item, primeiro) {
    const classe = `btn ${primeiro ? 'btn-prim' : 'btn-fant'}`;
    if (item.erro?.codigo === BASE_PRECISA_REIMPORTAR || item.tipo === 'base' || item.secao === 'base') {
      const a = linkRota(item.erro ? 'Importar a base de novo' : 'Ir para a base de servidores', '#/base', { class: classe });
      if (item.a !== null) a.addEventListener('click', () => abrirBaseNaCarreira(item.a));
      return a;
    }
    if (item.a === null || item.secao === 'outro') {
      const destino = destinoDoErro(item.erro);
      return linkRota(destino.rotuloCorrigir, destino.rota, { class: classe });
    }
    const rotulo = item.tipo === 'tabela' ? 'Ir para a tabela' : item.tipo === 'trilhas' ? 'Ir para as trilhas' : 'Corrigir';
    const a = linkRota(rotulo, '#/carreiras', { class: classe });
    a.addEventListener('click', () => escolherCadastro(item.a, item.b, item.secao));
    return a;
  }

  /** Lista do que falta (CA-4), pela fonte única de completude.js. */
  function cartaoFaltas(faltas, { titulo }) {
    return criar('section', { class: 'cartao cartao-v2', id: 'lista-faltas', 'aria-labelledby': 'h-faltas' },
      criar('div', { class: 'cartao-titulo' }, criar('h2', { id: 'h-faltas' }, titulo)),
      criar('ul', { class: 'faltas-lista' }, faltas.map((f, i) => {
        const titulo = criar('h3', {}, f.titulo, ' ', selo(f.problemas ? `${f.problemas} ${f.problemas === 1 ? 'problema' : 'problemas'}` : 'Falta', f.problemas ? 'erro' : 'aviso'), i === 0 ? [' ', selo('Próximo passo', 'info')] : null);
        return criar('li', { class: i === 0 ? 'falta falta-proxima' : 'falta', 'data-falta': f.secao ?? f.tipo },
          criar('div', {}, i === faltas.findIndex((x) => x.tipo === 'trilhas') ? comAjuda(titulo, 'trilha') : titulo, criar('p', { class: 'small' }, f.texto)),
          ligacaoDaFalta(f, i === 0));
      })));
  }

  const etiquetaDeFaltas = (n) => criar('span', { class: 'etiqueta etiqueta-aviso' }, icone('alerta', true), n === 1 ? 'Falta 1 item' : `Faltam ${n} itens`);

  function desenharIncompleto() {
    const faltas = faltasDoEstudo(estado.estudo, estado.validacao.erros);
    const temProposta = estado.estudo.carreiras.some((c) => c.cenarios.some((x) => x.papel === 'proposta'));
    anexar(topo, criar('div', { class: 'linha-estado' }, etiquetaDeFaltas(faltas.length)));
    const linha = (titulo, texto, acao) => criar('li', { class: 'falta' }, criar('div', {}, criar('h3', {}, titulo), criar('p', { class: 'small' }, texto)), acao);
    const erros = estado.validacao.erros;
    anexar(area,
      erros.length ? faixa('erro', criar('strong', {}, 'O estudo tem problemas e não pode ser calculado.'), ' A lista abaixo diz onde corrigir.') : null,
      cartaoFaltas(faltas, { titulo: 'Falta para ver o primeiro resultado' }),
      criar('section', { class: 'cartao cartao-v2', 'aria-labelledby': 'h-depois' },
        criar('div', { class: 'cartao-titulo' }, criar('h2', { id: 'h-depois' }, 'Depois disso')),
        criar('ul', { class: 'faltas-lista' },
          linha('Proposta', temProposta ? 'Proposta criada. O impacto aparece quando os itens acima estiverem prontos.'
            : podeEditar() ? 'Você já pode criar e editar uma proposta. O impacto aparece quando os itens acima estiverem prontos.'
              : 'Este estudo ainda não tem proposta. Quem cria é o Editor.',
            botao('Nova proposta', { grava: true, desabilitado: !podeCriarProposta(), aoClicar: () => acoes.novaProposta(), atributos: { id: 'btn-passo-nova-proposta' } })),
          linha('Apresentar e exportar', 'O modo reunião precisa do resultado. A cópia do estudo (JSON) já pode ser exportada.',
            criar('span', { class: 'passo-acoes' },
              botao('Abrir em reunião', { desabilitado: true, atributos: { id: 'btn-passo-reuniao' } }),
              botao('Exportar', { aoClicar: () => acoes.exportar(), atributos: { id: 'btn-passo-exportar' } }))))));
  }

  /** Frase do destaque (CA-6): valor, anos e percentual, cada número com a sua Memória de Cálculo. */
  function fraseDoDestaque(d, res, mem) {
    const p = periodoDoResultado(res);
    const carr = d.carreira.id;
    const inicio = `Somando ${textoPeriodo(p)} (${textoQuantidade(p.n)}), `;
    if (!d.proposta) {
      return criar('p', { class: 'hero-resposta' }, `${inicio}o cenário atual custa `,
        criar('span', { class: 'hero-numero', id: 'resultado-custo' }, mem(reais(d.totalAtual), { cen: d.atual.id, carr, ex: null, comp: 'total' })));
    }
    const { sentido, temPercentual } = sentidoDoImpacto(d.impTotal, d.pctTotal);
    const pct = temPercentual ? [' (', mem(percentual(String(Math.abs(Number(d.pctTotal)))), { medida: 'pct', cen: d.proposta.id, carr, ex: null }), ')'] : ' (percentual não se aplica)'; // "a mais"/"a menos" já diz o sentido
    const valor = sentido === 'igual'
      ? ['o mesmo']
      : [mem(reais(Math.abs(d.impTotal)), { medida: 'impacto', cen: d.proposta.id, carr, ex: null }), ' ', criar('span', { class: 'sem-quebra' }, `a ${sentido}`)];
    return criar('p', { class: 'hero-resposta' }, `${inicio}a ${d.proposta.nome} custa `,
      criar('span', { class: 'hero-numero', id: 'resultado-impacto' }, valor), ' que o cenário atual', pct, '. ', ajuda('impacto'));
  }

  /** Atalho do destaque para as regras da proposta escolhida: só para o Editor e só no computador (o celular não edita). */
  function editarProposta(nome) {
    if (!podeEditar()) return null;
    const a = linkRota(`Editar a ${nome}`, '#/carreiras', { class: 'btn btn-sobre-cor hero-editar', id: 'link-hero-editar' });
    a.addEventListener('click', () => escolherCadastro(sel.a, sel.b, 'estrutura'));
    return a;
  }

  function desenharResultado(res) {
    const d = dadosDoCenario(res);
    const mem = valoresMemoria(res);
    const estudo = estado.estudo;
    const ficticio = estudo.tipo_dados === 'ficticio';
    const periodo = periodoDoResultado(res);
    const carr = d.carreira.id;
    const faltas = faltasDoEstudo(estado.estudo, estado.validacao.erros);
    const desat = faixaDesatualizado(() => desenhar(), 'btn-atualizar-painel');
    pararAviso = desat.parar;

    // ---- cabeçalho da tela: parâmetros e aviso
    // avisos da base da etapa 4 (saltos sem tempo no cargo; cargo e posição na mesma linha), juntados por carreira em linguagem simples
    const daBase = avisosEmLinguagemSimples(estado.validacao?.avisos ?? [], nomeDaCarreiraDoCaminho(estudo)).simples;
    // o aviso da premissa dos inativos é informação (vai para Premissas e método e para o selo do bloco), não alerta do cálculo (revisão de design, M2)
    const avisosMotor = (res.avisos ?? []).filter((a) => a.codigo !== 'PREMISSA_INATIVOS');
    const avisos = [...avisosMotor, ...daBase];
    anexar(topo, campoCarreira(), criar('div', { class: 'linha-estado' },
      criar('span', { class: 'etiqueta', id: 'periodo-somado' }, `Posição de ${estudo.estudo.mes_posicao} `, ajuda('posicaobase'), ` · soma de ${textoPeriodo(periodo)} (${textoQuantidade(periodo.n)}) `, ajuda('horizonte')),
      faltas.length ? etiquetaDeFaltas(faltas.length) : null,
      avisos.length ? criar('span', { class: 'etiqueta etiqueta-aviso' }, icone('alerta', true), `${avisos.length} ${avisos.length === 1 ? 'aviso' : 'avisos'} do cálculo`) : null), avisoPeriodo());

    // ---- resultado em destaque
    const hero = criar('section', { class: 'hero hero-v21', 'aria-labelledby': 'h-resultado', tabindex: '-1' });
    const bloco = (cenario, nome, total, termo) => criar('div', { class: 'hero-mini' }, comAjuda(criar('span', {}, marcaCenario(cenario.estilo), `${nome}, ${textoPeriodo(periodo)}`), termo),
      criar('strong', {}, mem(reais(total), { cen: cenario.id, carr, ex: null, comp: 'total' })));
    if (d.proposta) {
      anexar(hero,
        criar('div', { class: 'titulo-ajuda' }, criar('p', { class: 'hero-rotulo', id: 'h-resultado' }, `Resultado da ${d.proposta.nome}${d.inicioVigencia ? `, vigência ${d.inicioVigencia}` : ''}`),
          d.inicioVigencia ? ajuda('vigencia') : null),
        linhaInativosAParte(res, d),
        decomposicaoInativos(d), // antes do número: quem lê o impacto já sabe que a queda dos ativos não é economia
        fraseDoDestaque(d, res, mem),
        notaIngressantesProjetados(d.carreira),
        criar('div', { class: 'hero-lado' }, bloco(d.atual, 'Cenário atual', d.totalAtual, 'atual'), bloco(d.proposta, d.proposta.nome, d.totalProp, 'proposta')),
        criar('p', { class: 'hero-acao' }, linkRota('Comparar com o atual', '#/cenarios', { class: 'btn btn-sobre-cor' }), editarProposta(d.proposta.nome)));
    } else {
      // Com proposta na carreira, o destaque oferece ver o impacto dela; só sem proposta oferece criar (CA-1).
      const primeira = d.carreira.cenarios.find((c) => c.papel === 'proposta');
      let acao;
      if (primeira) {
        acao = botao(`Ver o impacto da ${primeira.nome}`, { aoClicar: () => {
          focarDestaque = true;
          escolher(sel.a, estado.estudo.carreiras[sel.a].cenarios.findIndex((c) => c.id === primeira.id));
        }, atributos: { id: 'btn-hero-ver-impacto', class: 'btn btn-sobre-cor' } });
      } else if (podeEditar()) {
        acao = botao('', { grava: true, variante: 'fant', desabilitado: !podeCriarProposta(), aoClicar: () => acoes.novaProposta(), atributos: { id: 'btn-hero-nova-proposta', class: 'btn btn-sobre-cor' } });
        acao.append(icone('plus', true), 'Nova proposta');
      }
      anexar(hero,
        comAjuda(criar('p', { class: 'hero-rotulo', id: 'h-resultado' }, 'Cenário atual'), 'atual'),
        linhaInativosAParte(res, d),
        decomposicaoInativos(d),
        fraseDoDestaque(d, res, mem),
        notaIngressantesProjetados(d.carreira),
        acao ? criar('p', { class: 'hero-acao' }, acao) : null);
    }

    // ---- resumo por exercício
    const resumo = criar('section', { class: 'cartao cartao-v2', 'aria-labelledby': 'h-resumo' },
      criar('div', { class: 'cartao-titulo' }, comAjuda(criar('h2', { id: 'h-resumo' }, 'Resumo por exercício'), 'exercicio'),
        criar('span', { class: 'muted small' }, `R$ · tabela por componente em Cenários`)),
      tabelaResumo(res, d, mem, { legenda: `Resumo do custo por exercício, em R$` }));

    // ---- gráfico
    const graf = criar('div', { class: 'grafico' });
    const sels = d.proposta ? [{ ...d.atual }, { ...d.proposta }] : [{ ...d.atual }];
    desenharGrafico(graf, specCusto(res, sels, ficticio)).then((g) => { if (ativa) graficos.push(g); else g?.destruir?.(); });
    const cartaoGrafico = criar('section', { class: 'cartao cartao-v2', 'aria-labelledby': 'h-grafico' },
      criar('div', { class: 'cartao-titulo' }, criar('h2', { id: 'h-grafico' }, temBlocoAParte(res) ? 'Custo dos ativos por exercício' : 'Custo por exercício'),
        criar('span', { class: 'etiqueta etiqueta-aviso' }, icone('alerta', true), 'O eixo não começa em zero')),
      graf);

    // ---- próximos passos e avisos
    const passos = criar('section', { class: 'cartao cartao-v2', 'aria-labelledby': 'h-passos' },
      criar('div', { class: 'cartao-titulo' }, criar('h2', { id: 'h-passos' }, 'Próximos passos')), proximosPassos(acoes));
    const cartaoAvisos = criar('section', { class: 'cartao cartao-v2', 'aria-labelledby': 'h-avisos' },
      criar('div', { class: 'cartao-titulo' }, criar('h2', { id: 'h-avisos' }, 'Avisos do cálculo'),
        avisos.length ? selo(`${avisos.length} ${avisos.length === 1 ? 'aviso' : 'avisos'}`, 'aviso') : selo('Nenhum aviso', 'ok')),
      avisos.length
        ? criar('div', {},
          avisosMotor.length ? criar('ul', { class: 'lista-avisos' }, avisosMotor.slice(0, 5).map((a) => criar('li', {}, `${a.mes}: ${a.mensagem}`))) : null,
          daBase.length ? criar('div', { role: 'status' }, criar('ul', { class: 'lista-avisos', id: 'avisos-base-painel' }, daBase.map((a) => criar('li', { 'data-codigo': a.codigo }, a.texto)))) : null, // role no div: na ul ele apaga a semântica de lista (axe listitem)
          avisosMotor.length > 5 ? criar('p', { class: 'small muted' }, `E mais ${avisosMotor.length - 5}. `, linkRota('Ver todos em Premissas e método', '#/premissas')) : null)
        : criar('p', {}, 'O cálculo não gerou avisos.'));

    // Ordem da especificação v2.1, 3.2: destaque, gráfico, resumo por exercício, próximos passos e avisos do cálculo.
    anexar(area, desat.no, faltas.length ? cartaoFaltas(faltas, { titulo: 'Falta completar o cadastro' }) : null, avisoCarreirasPequenas(carr), hero, cartaoGrafico, resumo,
      blocoInativosAParte(res, d, mem), cartaoLrfPainel(res), passos, cartaoAvisos,
      criar('p', { class: 'small muted rodape-aviso' }, 'Estimativa de apoio à decisão; não é peça oficial; a validação jurídica é do órgão.'));
    if (focarDestaque) { focarDestaque = false; hero.focus({ preventScroll: true }); }
  }

  const parar = assinarSelecao(() => { if (ativa) desenhar(); });
  await desenhar();
  return () => { ativa = false; limpar(); pararAviso(); parar(); };
}


export { decomposicaoInativos };
