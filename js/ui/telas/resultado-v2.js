// Peças compartilhadas do Painel e de Cenários (v2): dados do cenário ativo, tabela-resumo por exercício, aviso de resultado
// desatualizado e lista de "Próximos passos". Os números vêm do motor e das agregações (motor/agregacoes.js): aqui só se apresenta.
import { impacto, porExercicio, relativo } from '../../motor/agregacoes.js';
import { botao, campo, faixa, selo } from '../componentes.js';
import { temAposentadoriaPorRegra, AVISO_A_PARTE_APOSENTADORIA } from './config-inativos.js';
import { criar, esvaziar, linkRota } from '../dom.js';
import { carreirasAbaixoDeK, textoAvisoCarreira } from '../../motor/protecao.js';
import { carreirasInativosPequenos, textoAvisoInativos } from '../../exportacao/inativos-pequenos.js';
import { assinar, dispensarAvisoPeriodo, estado, resultadoAtual } from '../estado.js';
import { faltasDoEstudo } from '../completude.js';
import { mudancaDoPeriodo, periodoDoResultado, sentidoDoImpacto, somando, textoPeriodo } from '../periodo.js';
import { percentual, reais } from '../formatar.js';
import { icone } from '../icones.js';
import { blocoAParte, decomposicao, temBlocoAParte, temInativosNoTotal as temInativos } from '../inativos.js';
import { escolher, escolherCarreira, normalizarSelecao, sel } from '../selecao.js';
import { BASE_PRECISA_REIMPORTAR, destinoDoErro } from '../validacao-etapa3.js';
import { carreirasSemBase } from './calculo-ui.js';

export const soma = (xs) => xs.reduce((s, x) => s + x, 0);

/**
 * Dados do cenário ativo da carreira ativa. `proposta` é null quando o cenário atual está escolhido.
 * Todos os valores são centavos (números inteiros) ou texto decimal do motor (percentuais).
 */
export function dadosDoCenario(res) {
  normalizarSelecao();
  const carreira = estado.estudo.carreiras[sel.a];
  const ativo = carreira.cenarios[sel.b];
  const rc = res.carreiras.find((c) => c.id === carreira.id);
  const lista = rc.cenarios.map((c, estilo) => ({ ...c, estilo }));
  const atual = lista.find((c) => c.papel === 'atual');
  const proposta = ativo.papel === 'proposta' ? lista.find((c) => c.id === ativo.id) : null;
  const exAtual = porExercicio(atual.mensal.total, res).map((x) => x.valor);
  const exProp = proposta ? porExercicio(proposta.mensal.total, res).map((x) => x.valor) : null;
  const imp = proposta ? impacto(exProp, exAtual) : null;
  const pct = proposta ? relativo(imp, exAtual) : null;
  const totalAtual = soma(exAtual);
  const totalProp = proposta ? soma(exProp) : null;
  const impTotal = proposta ? soma(imp) : null;
  return {
    carreira, atual, proposta, exAtual, exProp, imp, pct, totalAtual, totalProp, impTotal,
    pctTotal: proposta ? relativo(impTotal, totalAtual) : null,
    inicioVigencia: ativo.inicio_vigencia,
  };
}

let refocarCarreira = false;
/**
 * Seleção de carreira dentro da tela (só com 2 ou mais carreiras; senão null). A barra do estudo tem só o seletor de cenário
 * (spec D5); trocar a carreira aqui leva ao cenário que ela tem no grupo da tela e redesenha barra e telas. O foco volta ao campo depois do redesenho.
 */
export function campoCarreira({ redesenha = true } = {}) {
  const carreiras = estado.estudo.carreiras;
  if (carreiras.length < 2) return null;
  normalizarSelecao();
  const c = campo({
    rotulo: 'Carreira', tipo: 'selecao', valor: String(sel.a), classe: 'campo-curto campo-carreira',
    opcoes: carreiras.map((x, i) => ({ valor: String(i), texto: x.nome })),
    aoMudar: (v) => { refocarCarreira = redesenha; escolherCarreira(Number(v)); },
  });
  c.entrada.setAttribute('data-sel-carreira', '');
  if (refocarCarreira) { refocarCarreira = false; queueMicrotask(() => c.entrada.focus()); }
  return c.no;
}

/** "+ R$ 1,00" ou "R$ -1,00": o sinal de mais só aparece nos valores positivos. */
export const comSinal = (centavos) => (centavos > 0 ? `+ ${reais(centavos)}` : reais(centavos));

/** Marca fixa do cenário (CA-9): atual = cinza, quadrado; 1ª proposta = roxo, círculo. `estilo`: posição do cenário na carreira. */
export function marcaCenario(estilo) {
  const forma = ['marca-quadrado', 'marca-circulo', 'marca-triangulo', 'marca-losango'][Math.min(estilo, 3)];
  return criar('span', { class: `marca marca-cen ${forma} serie-${Math.min(estilo, 3)}`, 'aria-hidden': 'true' });
}

/** Frase do impacto relativo do Modo reunião: "Somando 2027 a 2029 (3 anos), a Proposta 1 custa 5,62% a mais…". */
export function fraseDoImpacto(d, res) {
  const inicio = `${somando(res).replace(/^s/, 'S')}, a ${d.proposta.nome} custa`;
  const { sentido, temPercentual } = sentidoDoImpacto(d.impTotal, d.pctTotal);
  if (sentido === 'igual') return `${inicio} o mesmo que o cenário atual.`;
  const quanto = temPercentual ? `${percentual(String(Math.abs(Number(d.pctTotal))))} ` : '';
  return `${inicio} ${quanto}a ${sentido} que o cenário atual${temPercentual ? '' : ' (percentual não se aplica)'}.`;
}

/**
 * Aviso de que o período somado mudou (CA-2), com o antigo, o novo, o motivo e "Entendi" (dispensa na sessão); null sem mudança.
 * `focoDepois`: seletor do elemento que recebe o foco quando o aviso sai.
 */
export function avisoPeriodo({ focoDepois = '.titulo-tela' } = {}) {
  const m = mudancaDoPeriodo(estado.periodo);
  if (!m) return null;
  const entendi = botao('Entendi', {
    atributos: { 'data-entendi-periodo': '' },
    aoClicar: () => {
      dispensarAvisoPeriodo();
      document.querySelectorAll('[data-aviso-periodo]').forEach((n) => n.remove());
      document.querySelector(focoDepois)?.focus();
    },
  });
  // texto num bloco e o botão ao lado (como no protótipo)
  const f = faixa('aviso', criar('p', {}, criar('strong', {}, `O período somado mudou: era ${m.antes} e agora é ${m.depois}.`),
    m.motivo ? ` Motivo: ${m.motivo}.` : null, ' Os totais antigo e novo somam períodos diferentes e não se comparam direto.'), entendi);
  f.setAttribute('role', 'status');
  f.setAttribute('data-aviso-periodo', '');
  return f;
}

/**
 * Tabela-resumo por exercício, sempre visível: Exercício, Atual, Proposta, Impacto e %. Com o cenário atual escolhido, só Exercício
 * e Atual. Abaixo de 600 px vira lista de cartões (data-rotulo em cada célula). Cada valor é botão que abre a Memória de Cálculo.
 */
export function tabelaResumo(res, d, mem, { legenda }) {
  const carr = d.carreira.id;
  const comProposta = Boolean(d.proposta);
  const cabecalho = criar('tr', {}, criar('th', { scope: 'col' }, 'Exercício'),
    criar('th', { scope: 'col', class: 'n' }, marcaCenario(d.atual.estilo), 'Cenário atual'),
    comProposta ? [criar('th', { scope: 'col', class: 'n' }, marcaCenario(d.proposta.estilo), d.proposta.nome),
      criar('th', { scope: 'col', class: 'n' }, 'Impacto'), criar('th', { scope: 'col', class: 'n' }, '%')] : null);
  const celula = (rotulo, conteudo, classe = null) => criar('td', { class: ['n', classe].filter(Boolean).join(' '), 'data-rotulo': rotulo }, conteudo);
  const anoDaVigencia = comProposta && d.inicioVigencia ? Number(d.inicioVigencia.slice(0, 4)) : null;
  const linhas = res.exercicios.map((ex, i) => {
    const antes = anoDaVigencia !== null && ex.ano < anoDaVigencia;
    const tds = [criar('th', { scope: 'row', 'data-rotulo': 'Exercício' }, String(ex.ano), antes ? criar('span', { class: 'small muted' }, ' (antes da vigência)') : null),
      celula('Cenário atual', mem(reais(d.exAtual[i]), { cen: d.atual.id, carr, ex: ex.ano, comp: 'total' }))];
    if (comProposta) {
      tds.push(celula(d.proposta.nome, mem(reais(d.exProp[i]), { cen: d.proposta.id, carr, ex: ex.ano, comp: 'total' })),
        celula('Impacto', mem(comSinal(d.imp[i]), { medida: 'impacto', cen: d.proposta.id, carr, ex: ex.ano }), 'impacto'),
        celula('%', mem(percentual(d.pct[i]), { medida: 'pct', cen: d.proposta.id, carr, ex: ex.ano })));
    }
    return criar('tr', {}, tds);
  });
  const tot = [criar('th', { scope: 'row', 'data-rotulo': 'Exercício' }, `Total de ${textoPeriodo(periodoDoResultado(res))}`),
    celula('Cenário atual', mem(reais(d.totalAtual), { cen: d.atual.id, carr, ex: null, comp: 'total' }))];
  if (comProposta) {
    tot.push(celula(d.proposta.nome, mem(reais(d.totalProp), { cen: d.proposta.id, carr, ex: null, comp: 'total' })),
      celula('Impacto', mem(comSinal(d.impTotal), { medida: 'impacto', cen: d.proposta.id, carr, ex: null }), 'impacto'),
      celula('%', mem(percentual(d.pctTotal), { medida: 'pct', cen: d.proposta.id, carr, ex: null })));
  }
  return criar('table', { class: 'tabela-resumo' },
    criar('caption', { class: 'so-leitor' }, `${legenda}, ${somando(res)}`),
    criar('thead', {}, cabecalho), criar('tbody', {}, linhas), criar('tfoot', {}, criar('tr', { class: 'total' }, tot)));
}

/**
 * Faixa "os dados mudaram desde o último cálculo" com o botão Atualizar. Fica sincronizada com o estudo enquanto a tela
 * existe. Devolve { no, parar }.
 */
export function faixaDesatualizado(aoAtualizar, id) {
  const no = criar('div', { class: 'area-desatualizado' });
  const desenhar = () => {
    esvaziar(no);
    if (resultadoAtual()?.desatualizado) {
      no.append(faixa('aviso', criar('strong', {}, 'Os dados mudaram desde o último cálculo.'), ' Os números abaixo são do cálculo anterior. ',
        botao('Atualizar', { variante: 'prim', aoClicar: () => aoAtualizar(), atributos: { id } })));
    }
  };
  desenhar();
  const parar = assinar((tipo) => { if (tipo === 'estudo') desenhar(); });
  return { no, parar };
}

/**
 * Aviso das telas de resultados quando uma carreira inteira tem menos de `k` pessoas: o total continua à mostra e a faixa diz o risco.
 * `soCarreiraId`: só essa carreira (Painel); sem ele, todas as pequenas. Devolve um nó (vazio se não houver aviso), nunca null.
 */
export function avisoCarreirasPequenas(soCarreiraId = null) {
  const no = criar('div', { class: 'area-carreira-pequena', 'data-carreira-pequena': '' });
  for (const c of carreirasAbaixoDeK(estado.estudo)) {
    if (soCarreiraId && c.id !== soCarreiraId) continue;
    no.append(faixa('aviso', criar('strong', {}, 'Atenção. '), textoAvisoCarreira(estado.estudo, c)));
  }
  for (const c of carreirasInativosPequenos(estado.resultado?.dados, estado.estudo)) {
    if (soCarreiraId && c.id !== soCarreiraId) continue;
    no.append(faixa('aviso', criar('strong', {}, 'Atenção. '), textoAvisoInativos(estado.estudo, c)));
  }
  return no;
}

/**
 * "Próximos passos": o que já está pronto e o que falta, na ordem do fluxo (regras, base, proposta, apresentar). O primeiro
 * passo pendente leva o selo "Próximo passo". `acoes`: { novaProposta(), reuniao(), exportar() }.
 */
export function proximosPassos(acoes) {
  const faltas = faltasDoEstudo(estado.estudo, estado.validacao.erros);
  const regrasOk = estado.validacao.ok && !faltas.some((f) => f.tipo === 'tabela' || f.tipo === 'trilhas');
  const semBase = carreirasSemBase();
  const baseOk = semBase.length === 0;
  // da carreira em uso, como o destaque: outra carreira com proposta não deixa esta "Pronta"
  const temProposta = estado.estudo.carreiras[normalizarSelecao().a].cenarios.some((x) => x.papel === 'proposta');
  const n = estado.estudo.carreiras.length;
  const calculavel = estado.validacao.ok && baseOk;
  const passos = [
    { id: 'regras', titulo: 'Regras da carreira', ok: regrasOk, ic: 'carreiras',
      texto: regrasOk ? `${n} ${n === 1 ? 'carreira cadastrada' : 'carreiras cadastradas'}, tabelas e trilhas conferidas.` : !estado.validacao.erros.length ? 'Falta completar a tabela ou as trilhas (veja a lista no topo).' : estado.validacao.erros[0]?.codigo === BASE_PRECISA_REIMPORTAR ? 'As trilhas mudaram e a base gravada não tem as colunas novas: importe a planilha da base de novo.' : `${estado.validacao.erros.length} ${estado.validacao.erros.length === 1 ? 'problema' : 'problemas'} nas regras: corrija para calcular.`,
      acao: estado.validacao.erros[0]?.codigo === BASE_PRECISA_REIMPORTAR ? linkRota('Importar a base de novo', '#/base', { class: 'btn btn-prim' }) : linkRota(estado.validacao.ok ? 'Conferir regras' : destinoDoErro(estado.validacao.erros[0]).rotuloCorrigir, estado.validacao.ok ? '#/carreiras' : destinoDoErro(estado.validacao.erros[0]).rota, { class: 'btn btn-fant' }) },
    { id: 'base', titulo: 'Base de servidores', ok: baseOk, ic: 'base',
      texto: baseOk ? 'Base gravada em todas as carreiras.' : `Falta importar a planilha ${semBase.length === 1 ? 'da carreira' : 'das carreiras'} ${semBase.join(', ')}. A tela mostra o que a carreira precisa antes de você escolher o arquivo.`,
      acao: linkRota(baseOk ? 'Ver base de servidores' : 'Importar a base', '#/base', { class: baseOk ? 'btn btn-fant' : 'btn btn-prim' }) },
    { id: 'proposta', titulo: 'Proposta', ok: temProposta, bloqueado: !calculavel, ic: 'cenarios',
      texto: temProposta ? 'Proposta criada: o impacto é calculado em relação ao cenário atual.' : calculavel ? 'Uma proposta copia o cenário atual, muda só as regras que você escolher e mostra o impacto.' : 'Depois das regras e da base, crie uma proposta para comparar com o cenário atual.',
      acao: temProposta ? linkRota('Ver cenários', '#/cenarios', { class: 'btn btn-fant' }) : botao('Nova proposta', { grava: true, variante: calculavel ? 'prim' : 'fant', desabilitado: !calculavel, aoClicar: () => acoes.novaProposta(), atributos: { id: 'btn-passo-nova-proposta' } }) },
    { id: 'apresentar', titulo: 'Apresentar e exportar', ok: false, bloqueado: !calculavel, ic: 'reuniao',
      texto: calculavel ? 'Abra o modo reunião ou baixe PowerPoint, Excel e a cópia do estudo.' : 'O modo reunião e a exportação dos resultados ficam disponíveis com o resultado.',
      acao: criar('span', { class: 'passo-acoes' },
        botao('Abrir em reunião', { variante: temProposta ? 'prim' : 'fant', desabilitado: !calculavel, aoClicar: () => acoes.reuniao(), atributos: { id: 'btn-passo-reuniao' } }),
        botao('Exportar', { variante: 'fant', aoClicar: () => acoes.exportar(), atributos: { id: 'btn-passo-exportar' } })) },
  ];
  const proximo = passos.find((p) => !p.ok && !p.bloqueado && p.id !== 'apresentar')?.id ?? (calculavel ? 'apresentar' : null);
  return criar('ol', { class: 'passos-lista' }, passos.map((p) => {
    const ehProximo = p.id === proximo;
    const motivo = baseOk ? 'Corrija as regras' : 'Falta a base';
    const chip = p.ok ? selo('Pronto', 'ok') : p.bloqueado ? selo(motivo, 'aviso') : ehProximo ? selo('Próximo passo', 'info') : null;
    return criar('li', { class: `passo${ehProximo ? ' passo-proximo' : ''}${p.ok ? ' passo-ok' : ''}`, 'aria-current': ehProximo ? 'step' : null },
      criar('span', { class: 'passo-ic' }, icone(p.ok ? 'ok' : p.bloqueado ? 'trava' : p.ic)),
      criar('div', { class: 'passo-texto' }, criar('h3', {}, p.titulo, ' ', chip), criar('p', {}, p.texto)),
      p.acao);
  }));
}

/** Frase curta de decomposição do total com inativos (a queda dos ativos não é economia). */
export const FRASE_NAO_E_ECONOMIA = 'Com aposentadorias por regra, a queda dos ativos não é economia: os aposentados continuam na conta.';

/** Linha "Ativos e inativos gerados" do resultado quando há aposentadoria por regra (o total soma os dois); `null` sem inativos. */
export function decomposicaoInativos(d, classe = 'hero-frase', id = 'decomposicao-inativos') {
  const at = decomposicao(d.atual);
  if (!at) return null;
  const pr = d.proposta ? decomposicao(d.proposta) : null;
  const nomeIna = d.atual.inativosBase ? 'inativos e pensionistas' : 'inativos gerados (aposentadorias)';
  const trecho = (nome, x) => `${nome}: ativos ${reais(x.ativos)} e ${nomeIna} ${reais(x.inativos)}`;
  // a frase "não é economia" só vale com aposentadoria por regra ligada (os ativos caem e os aposentados entram no total)
  const frase = temAposentadoriaPorRegra(estado.estudo) ? FRASE_NAO_E_ECONOMIA : null;
  return criar('p', { class: classe, ...(id ? { id } : {}) }, frase ? [frase, criar('br'), ' '] : null,
    trecho('Cenário atual', at), pr ? [criar('br'), trecho(d.proposta.nome, pr)] : '', '.');
}

/** Dados do bloco "Inativos e pensionistas (conta à parte)" por exercício (centavos); `null` fora do modo `a_parte`. Nada daqui soma com os ativos. */
export function dadosAParte(res, d) {
  const at = blocoAParte(d.atual);
  if (!at) return null;
  const exAtual = porExercicio(at.total, res).map((x) => x.valor);
  const pr = d.proposta ? blocoAParte(d.proposta) : null;
  const exProp = pr ? porExercicio(pr.total, res).map((x) => x.valor) : null;
  const imp = exProp ? impacto(exProp, exAtual) : null;
  const totalAtual = soma(exAtual);
  const totalProp = exProp ? soma(exProp) : null;
  const impTotal = imp ? soma(imp) : null;
  return { exAtual, exProp, imp, pct: imp ? relativo(imp, exAtual) : null, totalAtual, totalProp, impTotal, pctTotal: imp ? relativo(impTotal, totalAtual) : null };
}

/**
 * Linha curta sob o número de destaque (Painel e Cenários) no modo "conta à parte": avisa que os inativos e pensionistas estão fora
 * deste total, com o valor do horizonte (do impacto, se há proposta) e um botão que leva ao bloco. Fragmento vazio fora do modo.
 */
export function linhaInativosAParte(res, d, idBloco = 'bloco-inativos-a-parte') {
  const x = dadosAParte(res, d);
  if (!x || !temBlocoAParte(res)) return document.createDocumentFragment();
  const valor = d.proposta ? `${comSinal(x.impTotal)} de impacto, ${somando(res)}` : `${reais(x.totalAtual)}, ${somando(res)}`;
  const ir = criar('button', { type: 'button', class: 'btn-link', 'data-ir-bloco-inativos': '' }, 'Ver o bloco');
  ir.addEventListener('click', () => { const no = document.getElementById(idBloco); no?.scrollIntoView({ block: 'start' }); const h = no?.querySelector('h2'); h?.setAttribute('tabindex', '-1'); h?.focus(); });
  return criar('p', { class: 'small', id: 'aviso-inativos-a-parte' }, `Inativos e pensionistas ficam à parte, fora deste total (${valor}). `, ir);
}

/**
 * Bloco "Inativos e pensionistas (conta à parte)" (regras de população, 6.8): custo e impacto próprios, sem soma com os ativos, com o aviso
 * quando há aposentadoria por regra. Fragmento vazio se o resultado não está na conta à parte. Mesmo bloco no Painel, em Cenários e na Projeção.
 */
export function blocoInativosAParte(res, d, mem, { id = 'bloco-inativos-a-parte' } = {}) {
  const x = dadosAParte(res, d);
  if (!x || !temBlocoAParte(res)) return document.createDocumentFragment(); // vazio: pode ir em append sem virar texto "null"
  const carr = d.carreira.id;
  const al = (ex) => ({ cen: d.atual.id, carr, ex, comp: 'total', base: 'inativos' });
  const ap = (ex) => ({ cen: d.proposta?.id, carr, ex, comp: 'total', base: 'inativos' });
  const im = (medida, ex) => ({ medida, cen: d.proposta?.id, carr, ex, base: 'inativos' });
  const cols = ['Exercício', 'Cenário atual', ...(d.proposta ? [d.proposta.nome, 'Impacto', '%'] : [])];
  const celula = (rot, conteudo, classe = null) => criar('td', { class: ['n', classe].filter(Boolean).join(' '), 'data-rotulo': rot }, conteudo);
  const linha = (rotulo, ex, i) => {
    const tds = [criar('th', { scope: 'row', 'data-rotulo': 'Exercício' }, rotulo),
      celula('Cenário atual', mem(reais(i === null ? x.totalAtual : x.exAtual[i]), al(ex)))];
    if (d.proposta) {
      tds.push(celula(d.proposta.nome, mem(reais(i === null ? x.totalProp : x.exProp[i]), ap(ex))),
        celula('Impacto', mem(comSinal(i === null ? x.impTotal : x.imp[i]), im('impacto', ex)), 'impacto'),
        celula('%', mem(percentual(i === null ? x.pctTotal : x.pct[i]), im('pct', ex))));
    }
    return criar('tr', i === null ? { class: 'total' } : {}, tds);
  };
  const corpo = res.exercicios.map((ex, i) => linha(String(ex.ano), ex.ano, i));
  return criar('section', { class: 'cartao cartao-v2', id, 'data-bloco-inativos': 'a-parte', 'aria-labelledby': `${id}-h` },
    criar('div', { class: 'cartao-titulo' }, criar('h2', { id: `${id}-h` }, 'Inativos e pensionistas (conta à parte)'), selo('Não soma com os ativos', 'info')),
    criar('p', { class: 'small' }, 'Despesa com aposentados e pensionistas, com custo e impacto próprios. Ela não entra no total dos ativos mostrado acima.'),
    temAposentadoriaPorRegra(estado.estudo) ? faixa('aviso', criar('strong', {}, 'Atenção. '), AVISO_A_PARTE_APOSENTADORIA) : null,
    criar('table', { class: 'tabela-resumo' },
      criar('caption', { class: 'so-leitor' }, 'Custo e impacto dos inativos e pensionistas por exercício, em R$ (conta à parte)'),
      criar('thead', {}, criar('tr', {}, cols.map((c, i) => criar('th', { scope: 'col', class: i > 0 ? 'n' : null }, c)))),
      criar('tbody', {}, corpo), criar('tfoot', {}, linha(`Total de ${textoPeriodo(periodoDoResultado(res))}`, null, null))));
}

/** Só a frase curta, para telas que mostram vários cenários ou carreiras (Análises); `null` sem inativos gerados. */
export function fraseInativosCurta(res, classe = 'small') {
  if (temBlocoAParte(res)) return criar('p', { class: classe, 'data-decomposicao-inativos': '' }, 'Os totais desta tela são só dos ativos. Os inativos e pensionistas ficam à parte, em bloco próprio no Painel, em Cenários e na Projeção.');
  return temInativos(res) && temAposentadoriaPorRegra(estado.estudo) ? criar('p', { class: classe, 'data-decomposicao-inativos': '' }, FRASE_NAO_E_ECONOMIA) : null;
}

/**
 * Nota do Painel quando a carreira tem ingressos ligados: os ativos incluem ingressantes projetados, que não estão na base real (design M4).
 * `null` sem ingressos.
 */
export function notaIngressantesProjetados(carreira) {
  if (!carreira?.movimentacao?.ingressos?.ativo) return null;
  return criar('p', { class: 'small', id: 'nota-ingressantes-projetados' },
    'Os ativos incluem ingressantes projetados (plano e reposição das saídas). Eles não estão na base real e não são pessoas cadastradas: o total é base real mais projeção.');
}
