// Painel lateral "Memória de Cálculo" (etapa 1A, PR 2; ADR 0003; visual da direção A: prototypes/v2-direcoes/a/resultados.html,
// com os tokens e componentes atuais). Abre a partir de qualquer valor de resultado marcado com `valorMemoria`, desce pelas
// camadas (consolidado, exercício, componente, carreira, linha e mês) com caminho de navegação e mostra a soma das partes e
// "Fecha com o total". Tudo entra no DOM por textContent (dom.js): nome de carreira ou de linha nunca vira marcação.
// Teclado: foco no título ao abrir, Tab preso no painel, Esc fecha e devolve o foco ao valor que o abriu.
import { ajuda } from './ajuda.js';
import { guardarContas, pedirContasInativos } from './conta-inativos-cliente.js';
import { nomeInativos, NOME_MEMORIA, centavosTexto, criarFonte, fonteTemInativos, nomeComp, periodoTexto, reaisTexto, visao } from '../exportacao/memoria-dados.js';
import { abas, botao, faixa, selo, tabela } from './componentes.js';
import { criar, esvaziar, linkRota } from './dom.js';
import { estado, resultadoAtual } from './estado.js';
import { resultadoDoMotor } from './inativos.js';
import { detalharCarreira, mensagemDeErro, rastrear } from './memoria-cliente.js';
import { pedirDelta, temDelta } from './memoria-delta.js';

const NS = 'http://www.w3.org/2000/svg';

/** Ícone de calculadora (SVG fixo, sem dado externo). */
function icone() {
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', 'icone-memoria');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  const p = document.createElementNS(NS, 'path');
  p.setAttribute('d', 'M6 3h12v18H6z M9 7h6 M9 12h.01 M12 12h.01 M15 12h.01 M9 16h.01 M12 16h.01 M15 16h.01');
  svg.append(p);
  return svg;
}

/**
 * Fábrica de valores clicáveis de uma tela: `const mem = valoresMemoria(res); mem('R$ 1,00', {cen, carr, ex, comp})`.
 * O botão tem o valor e o ícone; o nome acessível é "<valor>: ver a Memória de Cálculo" (começa pelo texto visível).
 */
export function valoresMemoria(res) {
  return (texto, alvo) => {
    const b = criar('button', { type: 'button', class: 'valor-memoria', 'aria-haspopup': 'dialog', 'aria-label': `${texto}: ver a ${NOME_MEMORIA}` },
      criar('span', {}, texto), icone());
    b.addEventListener('click', () => abrirPainel(res, alvo, b));
    return b;
  };
}

let aberto = null;

const FOCAVEIS = 'a[href], button:not([disabled]), summary, input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Abre o painel no endereço `alvo` (ver `valorDe` em exportacao/memoria-dados.js). */
export function abrirPainel(resultado, alvo, origem = null) {
  const res = resultadoDoMotor(resultado); // a Memória conta o que o motor rastreia (os ativos); ver ui/inativos.js
  aberto?.fechar();
  const f = criarFonte(res, estado.estudo);
  // com aposentadoria por regra, o total que o resultado mostra soma ativos e inativos gerados: a raiz da Memória é o total com inativos
  if (fonteTemInativos(f) && alvo.base === undefined && (alvo.comp ?? 'total') === 'total' && alvo.linha == null) alvo = { ...alvo, base: 'com_inativos' };
  const pilha = [{ alvo, rotulo: rotuloInicial(alvo, f), por: null }];
  let pedido = null;
  let fechado = false;

  const idTitulo = `pm-titulo-${Date.now()}`;
  const dlg = criar('dialog', { class: 'painel-memoria', 'aria-labelledby': idTitulo });
  const corpo = criar('div', { class: 'pm-corpo' });
  const btnFechar = botao('Fechar', { aoClicar: () => dlg.close(), atributos: { 'data-fechar': 'sim' } });
  dlg.append(
    criar('div', { class: 'pm-cab' }, criar('h2', { id: idTitulo }, NOME_MEMORIA), btnFechar),
    corpo,
    criar('div', { class: 'pm-rodape' },
      linkRota('Abrir relatório da Memória de Cálculo', '#/memoria', { class: 'btn btn-fant' })),
  );

  const topo = () => pilha[pilha.length - 1];
  const fechar = () => { if (dlg.open) dlg.close(); };
  const aoHash = () => fechar();
  dlg.addEventListener('close', () => {
    fechado = true;
    pedido?.cancelar();
    if (faseDelta === 'carregando') pedidoDelta?.cancelar(); // N1: fechar o painel encerra o cálculo do δ em curso
    window.removeEventListener('hashchange', aoHash);
    dlg.remove();
    if (aberto?.dlg === dlg) aberto = null;
    if (origem?.isConnected) origem.focus();
  });
  dlg.addEventListener('click', (e) => { if (e.target === dlg) fechar(); }); // toque no fundo
  dlg.addEventListener('keydown', (e) => {
    if (e.key !== 'Tab') return;
    const l = [...dlg.querySelectorAll(FOCAVEIS)].filter((x) => !x.closest('[hidden]') && x.offsetParent !== null);
    if (!l.length) return;
    const primeiro = l[0];
    const ultimo = l[l.length - 1];
    if (e.shiftKey && (document.activeElement === primeiro || document.activeElement === dlg)) { e.preventDefault(); ultimo.focus(); }
    else if (!e.shiftKey && document.activeElement === ultimo) { e.preventDefault(); primeiro.focus(); }
  });
  window.addEventListener('hashchange', aoHash);
  document.body.append(dlg);
  dlg.showModal();
  aberto = { dlg, fechar };

  // δ por camada: segundo cálculo no worker, só na primeira vez que a Memória de Cálculo abre neste resultado (fica guardado no resultado)
  let faseDelta = temDelta(res) ? 'pronto' : 'carregando'; // pronto | carregando | cancelado | erro | indisponivel
  let pedidoDelta = null;
  let mensagemDelta = '';
  const redesenharMantendoDelta = () => {
    const aberta = corpo.querySelector('details[data-arredondamento]')?.open ?? false;
    // O redesenho recria os elementos: se o foco estava dentro do corpo do painel, ele volta ao equivalente (aba ativa ou
    // título), em vez de cair no documento quando o cálculo do δ termina (acessibilidade: o foco não pode sumir).
    const ativo = document.activeElement;
    const focoNoCorpo = Boolean(ativo && corpo.contains(ativo));
    const naAba = focoNoCorpo && ativo.getAttribute('role') === 'tab';
    desenhar({ focar: focoNoCorpo && !naAba, abaFoco: naAba ? topo().por : null, deltaAberto: aberta });
  };
  function iniciarDelta() {
    if (temDelta(res)) { faseDelta = 'pronto'; return; }
    if (resultadoAtual()?.desatualizado) { faseDelta = 'indisponivel'; return; }
    faseDelta = 'carregando';
    pedidoDelta = pedirDelta(estado.estudo, res, ({ feitas, total }) => {
      const b = corpo.querySelector('progress[data-delta]');
      if (b && total) b.value = Math.round((100 * feitas) / total);
    });
    pedidoDelta.promessa.then(() => { faseDelta = 'pronto'; }, (e) => {
      faseDelta = e?.cancelado ? 'cancelado' : 'erro';
      mensagemDelta = e?.cancelado ? '' : mensagemDeErro(e);
    }).then(() => { if (!fechado) redesenharMantendoDelta(); });
  }

  function descer(prox, rotulo) {
    pilha.push({ alvo: { ...topo().alvo, ...prox }, rotulo, por: null });
    desenhar({ focar: true });
  }
  function subir(i) {
    pilha.length = i + 1;
    desenhar({ focar: true });
  }

  async function carregar(pendente) {
    pedido?.cancelar();
    try {
      if (pendente.tipo === 'contaInativo') {
        pedido = pedirContasInativos(estado.estudo, pendente.carreiraId, pendente.linhas);
        guardarContas(f, await pedido.promessa);
      } else if (pendente.tipo === 'linhas') {
        pedido = detalharCarreira(estado.estudo, pendente.carreiraId, pendente.cenarioId, null, undefined, true);
        const det = await pedido.promessa;
        f.detalhes.set(`${pendente.carreiraId}|${pendente.cenarioId}`, det.linhas);
        if (det.deltaLinhas) f.deltaDetalhes.set(`${pendente.carreiraId}|${pendente.cenarioId}`, det.deltaLinhas);
        f.conferencias.clear();
      } else {
        const chave = `${pendente.carreiraId}|${pendente.linha}`;
        const antigos = [...(f.rastros.get(chave)?.meses ?? [])];
        const meses = [...new Set([...antigos, ...pendente.meses])].slice(-60);
        pedido = rastrear(estado.estudo, [{ carreiraId: pendente.carreiraId, linha: pendente.linha, meses }]);
        const memoria = await pedido.promessa;
        f.rastros.set(chave, { meses: new Set(meses), nos: new Map(memoria.nos.map((n) => [n.id, n])) });
      }
    } catch (e) {
      if (e?.cancelado || fechado) return;
      mostrarErro(mensagemDeErro(e));
      return;
    }
    if (!fechado) desenhar({ focar: false });
  }

  function mostrarErro(mensagem) {
    esvaziar(corpo);
    corpo.append(faixa('erro', criar('strong', {}, `Não foi possível abrir esta parte da ${NOME_MEMORIA}. `), mensagem),
      pilha.length > 1 ? botao('Voltar uma camada', { aoClicar: () => subir(pilha.length - 2) }) : null);
  }

  function desenhar({ focar = false, abaFoco = null, deltaAberto = false } = {}) {
    const t = topo();
    const v = visao(f, t.alvo, t.por);
    t.por = v.por;
    esvaziar(corpo);
    if (estado.estudo?.tipo_dados === 'ficticio') corpo.append(criar('p', { class: 'pm-selo' }, selo('Dados fictícios', 'ficticio')));
    corpo.append(caminho());
    const titulo = criar('h3', { 'data-titulo': 'sim', tabindex: '-1', class: 'so-leitor' }, v.titulo);
    corpo.append(titulo);
    if (v.pendente) {
      corpo.append(criar('p', { class: 'pm-carregando', role: 'status' }, 'Carregando a conta…'),
        botao('Cancelar', { aoClicar: () => { pedido?.cancelar(); if (pilha.length > 1) subir(pilha.length - 2); else fechar(); } }));
      carregar(v.pendente);
    } else if (v.naoConfere) {
      corpo.append(faixa('erro', criar('strong', {}, 'A memória não confere com o total.'),
        ' Por segurança, os números desta parte não são mostrados. Avise a equipe de suporte com o nome do estudo.'));
    } else {
      if (v.avisoLinha) corpo.append(faixa('aviso', v.avisoLinha));
      corpo.append(criar('p', { class: 'pm-valor' }, v.valorTexto ?? reaisTexto(v.valor)),
        criar('p', { class: 'muted small pm-descricao' }, v.titulo),
        criar('p', { class: 'muted small pm-descricao' }, v.subtitulo),
        criar('p', { class: 'pm-simples' }, criar('strong', {}, 'Em palavras simples: '), v.simples));
      if (v.razao) {
        corpo.append(criar('h3', { class: 'pm-sub' }, 'Como se chega ao percentual'), partesRazao(v.razao), criar('p', { class: 'small' }, v.razao.texto));
      }
      if (v.tabs.length > 1) {
        const comAbas = abas({
          rotulo: 'Dividir por', itens: v.tabs, ativa: v.por,
          aoTrocar: (id, painel) => {
            if (id !== t.por) { t.por = id; desenhar({ focar: false, abaFoco: id }); return; }
            if (v.divisao) painel.append(partes(v.divisao));
          },
        });
        corpo.append(comAbas.lista, comAbas.painel);
      } else if (v.divisao) {
        corpo.append(criar('h3', { class: 'pm-sub' }, v.tabs[0] ? `Dividido por ${v.tabs[0].titulo.toLowerCase()}` : 'Partes'), partes(v.divisao));
      }
      if (v.divisao) {
        const dif = v.divisao.soma - v.divisao.valor;
        corpo.append(criar('p', { class: 'pm-fecha' }, criar('span', { 'aria-hidden': 'true' }, '✔ '), `Fecha com o total: diferença de ${reaisTexto(dif)}`));
      }
      if (v.conta) corpo.append(...conta(v.conta));
      if (v.contaInativo) corpo.append(...contaInativo(v.contaInativo));
      corpo.append(arredondamento(v, deltaAberto));
    }
    if (focar) titulo.focus();
    else if (abaFoco) corpo.querySelector('[role="tab"][aria-selected="true"]')?.focus();
  }

  function partesRazao(r) {
    const lista = criar('div', { class: 'partes' });
    for (const it of [r.numerador, r.denominador]) {
      const b = criar('button', { type: 'button', class: 'parte' }, criar('span', { class: 'parte__nome' }, it.rotulo), criar('span', { class: 'parte__valor' }, centavosTexto(it.valor)),
        criar('span', { class: 'parte__seta', 'aria-hidden': 'true' }, '›'), criar('span', { class: 'so-leitor' }, ': abrir a camada abaixo'));
      b.addEventListener('click', () => descer(it.prox, it.rotulo));
      lista.append(b);
    }
    return lista;
  }

  function partes(d) {
    const lista = criar('div', { class: 'partes' });
    d.itens.forEach((it) => {
      const nome = criar('span', { class: 'parte__nome' }, it.rotulo, it.aviso ? criar('span', { class: 'parte__aviso' }, ` ${it.aviso}`) : null);
      const val = criar('span', { class: 'parte__valor' }, it.omitido ? 'omitido' : centavosTexto(it.valor));
      if (it.prox) {
        const b = criar('button', { type: 'button', class: 'parte' }, nome, val, criar('span', { class: 'parte__seta', 'aria-hidden': 'true' }, '›'),
          criar('span', { class: 'so-leitor' }, ': abrir a camada abaixo'));
        b.addEventListener('click', () => descer(it.prox, it.rotulo));
        lista.append(b);
      } else lista.append(criar('div', { class: 'parte' }, nome, val));
    });
    lista.append(criar('div', { class: 'parte parte--soma' }, criar('span', { class: 'parte__nome' }, 'Soma das partes', d.notaSoma ? criar('span', { class: 'parte__aviso', 'data-nota-soma': '' }, ` ${d.notaSoma}`) : null), criar('span', { class: 'parte__valor' }, centavosTexto(d.soma))));
    return lista;
  }

  function caminho() {
    const ol = criar('ol', {});
    pilha.forEach((p, i) => {
      const ultimo = i === pilha.length - 1;
      if (ultimo) ol.append(criar('li', { 'aria-current': 'step' }, p.rotulo));
      else {
        const b = criar('button', { type: 'button', class: 'btn-link' }, p.rotulo);
        b.addEventListener('click', () => subir(i));
        ol.append(criar('li', {}, b));
      }
    });
    return criar('nav', { 'aria-label': 'Caminho no cálculo', class: 'caminho' }, ol);
  }

  /** Conta escrita de uma linha da base de inativos, mês a mês (tabela do mês, valor por beneficiário, índice, extinção, 13º e encargos). */
  function contaInativo(c) {
    const m0 = c.meses[0] ?? {};
    const dec = (x) => String(x ?? '').replace('.', ',');
    const comParidade = m0.paridade === true || m0.paridade === 'sim'; // o motor devolve booleano; aceita também o texto "sim"/"nao"
    const cent = (x) => centavosTexto(Math.round(Number(x))); // valor por beneficiário ao centavo (D3)
    const out = [criar('h3', { class: 'pm-sub' }, 'A conta mês a mês'),
      criar('p', { class: 'small', 'data-conta-inativo': c.codigo },
        `${m0.tipo === 'pensionista' ? 'Pensionista' : 'Aposentado'}, ${comParidade ? 'com paridade' : 'sem paridade'}, ${dec(m0.percentual)}% do benefício, posição de origem ${m0.posicaoOrigem ?? '-'}, ${c.q} ${c.q === 1 ? 'beneficiário' : 'beneficiários'} na linha${c.cargaHoraria ? `, carga horária de ${c.cargaHoraria} h` : ''}.`),
      criar('p', { class: 'small muted' }, comParidade ? 'Com paridade, o valor por beneficiário segue a tabela da posição de origem (e a da proposta, se os inativos a acompanham); o índice dos sem paridade não se aplica.' : (m0.valorBaseInformado ? 'Sem paridade, o valor parte do benefício mensal informado na planilha e é corrigido só pelo índice dos sem paridade.' : 'Sem paridade, o valor parte do percentual sobre a tabela do mês da posição, congelado, e é corrigido só pelo índice dos sem paridade.'))];
    if (c.ganhoPendente > 0) out.push(criar('p', { class: 'small', 'data-ganho-pendente': '' }, `Ganho do enquadramento ainda não pago (parcelado no mesmo ritmo dos ativos): até ${centavosTexto(Math.round(c.ganhoPendente))} por beneficiário.`));
    out.push(tabela({
      legenda: `Conta de ${c.codigo}, mês a mês (R$)`,
      colunas: [{ texto: 'Mês' }, { texto: 'Tabela' }, { texto: 'Por beneficiário', num: true }, { texto: 'Índice (%)', num: true }, { texto: 'Beneficiários', num: true },
        { texto: 'Provento', num: true }, { texto: '13º', num: true }, { texto: 'Encargos', num: true }, { texto: 'Total', num: true }],
      linhas: [...c.meses.map((m) => [m.mes, String(m.tabela ?? '-'), cent(m.valorPorBeneficiario), comParidade ? '—' : dec(Number(m.indiceDoMes ?? 0).toFixed(4)), dec(m.beneficiarios), centavosTexto(m.provento), centavosTexto(m.decimoTerceiro), centavosTexto(m.encargos), centavosTexto(m.total)]),
        { celulas: ['Soma', '', '', '', '', centavosTexto(c.soma.provento), centavosTexto(c.soma.decimoTerceiro), centavosTexto(c.soma.encargos), centavosTexto(c.soma.total)], total: true }],
      lista: true,
      classe: 'tabela-conta-mensal',
    }));
    out.push(criar('p', { class: 'pm-fecha' }, criar('span', { 'aria-hidden': 'true' }, '✔ '), `Fecha com o valor do exercício: diferença de ${reaisTexto(c.soma.total - c.valor)}`));
    return out;
  }

  function conta(c) {
    const out = [];
    if (c.referencia) return [faixa('info', 'Neste mês a proposta é igual ao cenário atual (antes da vigência). A conta está no cenário atual.')];
    if (c.semDetalhe) return [];
    out.push(criar('h3', { class: 'pm-sub' }, 'A conta do mês'));
    for (const e of c.eventos) out.push(criar('p', { class: 'small' }, e));
    const det = criar('div', { class: 'pm-conta' });
    for (const p of c.passos) {
      det.append(criar('div', { class: 'pm-passo' },
        criar('p', {}, criar('strong', {}, p.nome), criar('span', { class: 'muted small' }, ` · ${p.regra}`)),
        criar('p', { class: 'small muted' }, p.formula),
        criar('code', {}, p.conta)));
    }
    out.push(det);
    if (c.posicoes.length) {
      out.push(tabela({
        legenda: 'Posições do mês: massa e valor da célula',
        colunas: [{ texto: 'Posição' }, { texto: 'Massa' }, { texto: 'Valor da célula (R$)', num: true }],
        linhas: c.posicoes.map((p) => [p.rotulo, `${p.massa} (${p.massaDecimal})`, centavosTexto(p.valor)]),
        lista: true,
      }));
    }
    return out;
  }

  /** Bloco do δ de uma camada: soma exata, valor arredondado e δ do valor e de cada parte; recolhido, abre com um toque. */
  function arredondamento(v, aberto = false) {
    const itens = v.conta?.passos.filter((p) => p.exato) ?? [];
    const det = criar('details', { class: 'recolhida', 'data-arredondamento': 'sim', open: aberto });
    det.append(criar('summary', {}, 'Arredondamento (δ)'));
    const corpo = criar('div', { class: 'recolhida-corpo' }); // o conteúdo fica dentro da caixa, com recuo; o texto "toque para abrir/fechar" vem do CSS
    det.append(corpo);
    corpo.append(criar('p', { class: 'small' }, 'δ é a diferença de arredondamento (valor arredondado menos valor exato): é informação, não uma parcela. Nenhuma linha de "ajuste" faz a conta fechar. A soma das partes é sempre de valores já arredondados ao centavo. ', ajuda('delta')));
    if (faseDelta === 'carregando') {
      corpo.append(criar('p', { class: 'small', role: 'status', 'data-delta-estado': 'carregando' }, 'Calculando o δ de todas as camadas (um segundo cálculo, só na primeira vez)…'),
        criar('progress', { max: '100', value: '0', 'data-delta': 'sim', 'aria-label': 'Progresso do cálculo do δ' }),
        botao('Cancelar o cálculo do δ', { aoClicar: () => pedidoDelta?.cancelar() }));
    } else if (faseDelta !== 'pronto') {
      corpo.append(criar('p', { class: 'small', 'data-delta-estado': 'sem' }, faseDelta === 'indisponivel'
        ? 'sem δ: os dados mudaram desde o último cálculo. Recalcule para ver o δ.' : `sem δ${faseDelta === 'erro' ? `: ${mensagemDelta}` : ': o cálculo do δ foi cancelado.'}`),
      faseDelta === 'indisponivel' ? null : botao('Calcular o δ', { aoClicar: () => { iniciarDelta(); redesenharMantendoDelta(); } }));
    } else if (v.deltaTexto) {
      corpo.append(criar('p', { class: 'small', 'data-delta-valor': 'sim' }, criar('strong', {}, 'Este valor: '),
        `soma exata R$ ${v.deltaTexto.exato}; arredondado ${reaisTexto(v.valor)}; δ ${v.deltaTexto.delta}.`));
      if (v.divisao?.itens.some((it) => it.prox)) {
        corpo.append(tabela({
          legenda: 'Soma exata, valor arredondado e δ de cada parte, em R$',
          colunas: [{ texto: 'Parte' }, { texto: 'Soma exata', num: true }, { texto: 'Arredondado', num: true }, { texto: 'δ', num: true }],
          linhas: v.divisao.itens.filter((it) => it.prox).map((it) => [it.rotulo, it.deltaTexto?.exato ?? 'sem δ', centavosTexto(it.valor), it.deltaTexto?.delta ?? 'sem δ']),
          classe: 'tabela-delta',
          lista: true,
        }));
      }
    } else if (v.razao) {
      corpo.append(criar('p', { class: 'small' }, 'O percentual não tem δ próprio: abra o impacto ou o custo do cenário atual, acima.'));
    } else {
      corpo.append(criar('p', { class: 'small', 'data-delta-estado': 'sem' }, 'sem δ para este valor.'));
    }
    if (itens.length) {
      corpo.append(tabela({
        legenda: 'Valor exato, valor arredondado e diferença (δ) de cada passo da conta, em R$',
        colunas: [{ texto: 'Passo' }, { texto: 'Valor exato', num: true }, { texto: 'Arredondado', num: true }, { texto: 'δ', num: true }],
        linhas: itens.map((p) => [p.nome, p.exato, p.valor, p.delta]),
        lista: true,
      }));
    } else if (v.conta === undefined && v.endereco.linha == null) {
      corpo.append(criar('p', { class: 'small' }, 'Abra o mês de uma linha para ver o valor exato, o arredondado e o δ de cada passo da conta.'));
    }
    return det;
  }

  iniciarDelta();
  desenhar({ focar: true });
  return { fechar };
}

function rotuloInicial(a, f) {
  if (a.medida === 'impacto') return 'Impacto';
  if (a.medida === 'pct') return 'Impacto percentual';
  const par = [];
  if (a.carr) par.push(f.res.carreiras.find((c) => c.id === a.carr)?.nome);
  else par.push('Todas as carreiras');
  par.push(periodoTexto(a));
  if (a.base === 'com_inativos') par.push('Total com inativos');
  if (a.base === 'inativos') par.push(nomeInativos(f));
  if ((a.comp ?? 'total') !== 'total') par.push(a.base === 'inativos' ? nomeComp(a.comp).replace(/^proventos$/, 'Proventos') : nomeComp(a.comp));
  return par.filter(Boolean).join(' · ');
}
