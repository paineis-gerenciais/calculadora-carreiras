// Painel (v2): abre no resultado, não na edição. Resultado em destaque, resumo por exercício sempre visível, gráfico de custo,
// próximos passos e avisos do cálculo. Segue o cenário escolhido na barra do estudo. Todo valor abre a Memória de Cálculo.
import { decomposicao, temBlocoAParte } from '../inativos.js';
import { cartaoLrfPainel } from '../lrf-ui.js';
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
import { assinarSelecao, normalizarSelecao } from '../selecao.js';
import { criarProposta, podeCriarProposta } from '../acoes-estudo.js';
import { carreirasSemBase, prepararResultado } from './calculo-ui.js';
import { blocoInativosAParte, linhaInativosAParte, decomposicaoInativos, notaIngressantesProjetados, campoCarreira, comSinal, dadosDoCenario, avisoCarreirasPequenas, faixaDesatualizado, fraseDoImpacto, proximosPassos, tabelaResumo } from './resultado-v2.js';
import { reais } from '../formatar.js';

export async function telaPainel(container, ctx) {
  const topo = criar('div', { class: 'painel-topo' });
  const area = criar('div', { class: 'area-painel' });
  container.append(topo, area);
  let graficos = [];
  const limpar = () => { graficos.forEach((g) => g?.destruir?.()); graficos = []; };
  let pararAviso = () => {};
  let ativa = true;
  let seq = 0;

  const acoes = {
    novaProposta: () => { if (criarProposta()) ctx.irPara('carreiras'); },
    reuniao: () => definirReuniao(true),
    exportar: () => abrirJanelaExportar(),
  };

  const desenhar = async () => {
    const meu = ++seq;
    limpar();
    pararAviso();
    pararAviso = () => {};
    esvaziar(topo);
    normalizarSelecao();
    const faltaBase = carreirasSemBase().length > 0;
    if (faltaBase || !estado.validacao.ok) {
      esvaziar(area);
      desenharIncompleto();
      return;
    }
    const res = await prepararResultado(area, desenhar);
    if (!res || !ativa || meu !== seq) return;
    esvaziar(area);
    desenharResultado(res);
  };

  function desenharIncompleto() {
    const erros = estado.validacao.erros;
    area.append(criar('section', { class: 'cartao cartao-v2', 'aria-labelledby': 'h-incompleto' },
      criar('h2', { id: 'h-incompleto' }, 'Falta pouco para ver o primeiro resultado'),
      criar('p', { class: 'muted' }, 'O Painel mostra números quando as regras e a base estiverem prontas. Siga os passos na ordem.'),
      erros.length ? faixa('erro', criar('strong', {}, 'O estudo tem problemas e não pode ser calculado.'), ' ', erros[0].mensagem) : null,
      proximosPassos(acoes)));
  }

  function desenharResultado(res) {
    const d = dadosDoCenario(res);
    const mem = valoresMemoria(res);
    const estudo = estado.estudo;
    const ficticio = estudo.tipo_dados === 'ficticio';
    const n = res.exercicios.length;
    const primeiro = res.exercicios[0].ano;
    const ultimo = res.exercicios[n - 1].ano;
    const carr = d.carreira.id;
    const desat = faixaDesatualizado(() => desenhar(), 'btn-atualizar-painel');
    pararAviso = desat.parar;

    // ---- cabeçalho da tela: parâmetros e aviso
    // avisos da base da etapa 4 (saltos sem tempo no cargo; cargo e posição na mesma linha), juntados por carreira em linguagem simples
    const daBase = avisosEmLinguagemSimples(estado.validacao?.avisos ?? [], nomeDaCarreiraDoCaminho(estudo)).simples;
    // o aviso da premissa dos inativos é informação (vai para Premissas e método e para o selo do bloco), não alerta do cálculo (revisão de design, M2)
    const avisosMotor = (res.avisos ?? []).filter((a) => a.codigo !== 'PREMISSA_INATIVOS');
    const avisos = [...avisosMotor, ...daBase];
    anexar(topo, campoCarreira(), criar('div', { class: 'linha-estado' },
      criar('span', { class: 'etiqueta' }, `Posição de ${estudo.estudo.mes_posicao} · ${n} exercícios (${primeiro} a ${ultimo})`),
      avisos.length ? criar('span', { class: 'etiqueta etiqueta-aviso' }, icone('alerta', true), `${avisos.length} ${avisos.length === 1 ? 'aviso' : 'avisos'} do cálculo`) : null));

    // ---- resultado em destaque
    const hero = criar('section', { class: 'hero', 'aria-labelledby': 'h-resultado' });
    if (d.proposta) {
      const maisUmMes = d.inicioVigencia ? `, vigência ${d.inicioVigencia}` : '';
      hero.append(
        criar('div', {},
          criar('p', { class: 'hero-rotulo', id: 'h-resultado' }, `Resultado da ${d.proposta.nome}${maisUmMes}`),
          linhaInativosAParte(res, d),
          decomposicaoInativos(d), // antes do número: quem lê o impacto já sabe que a queda dos ativos não é economia
          criar('p', { class: 'hero-numero', id: 'resultado-impacto' }, mem(comSinal(d.impTotal), { medida: 'impacto', cen: d.proposta.id, carr, ex: null })),
          criar('p', { class: 'hero-frase' }, fraseDoImpacto(d, res)),
          notaIngressantesProjetados(d.carreira),
          criar('p', { class: 'hero-acao' }, linkRota('Comparar com o atual', '#/cenarios', { class: 'btn btn-sobre-cor' }))),
        criar('div', { class: 'hero-lado' },
          criar('div', { class: 'hero-mini' }, criar('span', {}, 'Cenário atual no horizonte'),
            criar('strong', {}, mem(reais(d.totalAtual), { cen: d.atual.id, carr, ex: null, comp: 'total' }))),
          criar('div', { class: 'hero-mini' }, criar('span', {}, `${d.proposta.nome} no horizonte`),
            criar('strong', {}, mem(reais(d.totalProp), { cen: d.proposta.id, carr, ex: null, comp: 'total' })))));
    } else {
      const novo = botao('', { grava: true, variante: 'fant', desabilitado: !podeCriarProposta(), aoClicar: () => acoes.novaProposta(), atributos: { id: 'btn-hero-nova-proposta', class: 'btn btn-sobre-cor' } });
      novo.append(icone('plus', true), 'Nova proposta');
      hero.append(criar('div', {},
        criar('p', { class: 'hero-rotulo', id: 'h-resultado' }, 'Cenário atual no horizonte'),
        criar('p', { class: 'hero-numero', id: 'resultado-custo' }, mem(reais(d.totalAtual), { cen: d.atual.id, carr, ex: null, comp: 'total' })),
        linhaInativosAParte(res, d),
        decomposicaoInativos(d),
        notaIngressantesProjetados(d.carreira),
        criar('p', { class: 'hero-frase' }, `Custo do estudo em ${res.meses.length} meses, de ${res.meses[0]} a ${res.meses[res.meses.length - 1]}. Crie uma proposta para ver o impacto.`),
        criar('p', { class: 'hero-acao' }, novo)));
    }

    // ---- resumo por exercício
    const resumo = criar('section', { class: 'cartao cartao-v2', 'aria-labelledby': 'h-resumo' },
      criar('div', { class: 'cartao-titulo' }, criar('h2', { id: 'h-resumo' }, 'Resumo por exercício'),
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

    area.append(desat.no, avisoCarreirasPequenas(carr), hero, resumo, blocoInativosAParte(res, d, mem), cartaoLrfPainel(res), cartaoGrafico, passos, cartaoAvisos,
      criar('p', { class: 'small muted rodape-aviso' }, 'Estimativa de apoio à decisão; não é peça oficial; a validação jurídica é do órgão.'));
  }

  const parar = assinarSelecao(() => { if (ativa) desenhar(); });
  await desenhar();
  return () => { ativa = false; limpar(); pararAviso(); parar(); };
}


export { decomposicaoInativos };
