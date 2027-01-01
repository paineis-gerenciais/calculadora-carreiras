// T3. Importação da base de servidores (M2; CA-07, CA-08; redesign v2, parte 2): pré-requisitos da carreira antes de escolher o
// arquivo, CSV ou XLSX, validação com recusa total, relatório de validação (aviso ou erro, com "como corrigir") e gravação.
// A base não tem dado pessoal: colunas identificadoras são recusadas. Abaixo de 860 px a tela é só de leitura.
import { ajuda } from '../ajuda.js';
import { lerPrimeiraAba } from '../../externos/xlsx-leitura.js';
import { LIMITES } from '../../motor/constantes.js';
import { kDoEstudo } from '../../motor/protecao.js';
import { agruparBase, validarBase } from '../../motor/base.js';
import { mostrarAvisoPendente, mostrarMensagem } from '../avisos.js';
import { acoes, botao, campo, comoCartoes, faixa, razao, selo, tabela, vazio } from '../componentes.js';
import { colunasEsperadas, prerequisitosDaBase } from '../completude.js';
import { criar, esvaziar, linkRota } from '../dom.js';
import { avisosEmLinguagemSimples } from '../avisos-base.js';
import { baixar } from '../download.js';
import { estado, gravarBase } from '../estado.js';
import { aplicarLeitura } from '../leitura.js';
import { podeEditar } from '../perfil.js';
import { baseParaJson, extrasDaBase, gruposPequenos, lerArquivoBase, modeloCsv, relatorioCsv, textoColunasFaltantes } from '../importacao.js';
import { escolherCadastro, escolherCarreira, normalizarSelecao } from '../selecao.js';
import { selecionarCenario } from './carreiras.js';
import { telaBaseInativos } from './base-inativos.js';

const sel = { estudo: null, a: 0, parte: 'ativos' };

/** Abre a tela já na carreira pedida (link da lista do que falta no Painel). */
export function abrirBaseNaCarreira(a) {
  Object.assign(sel, { estudo: estado.estudo, parte: 'ativos' });
  pedida = a;
}
let pedida = null;

function resumoDaBase(c, estudo) {
  const idx = c.base.colunas.indexOf('quantidade');
  const servidores = c.base.linhas.reduce((s, l) => s + (idx < 0 || l[idx] === null ? 1 : l[idx]), 0);
  return { linhas: c.base.linhas.length, servidores, mes: estudo.estudo.mes_posicao, tipo: estudo.tipo_dados };
}

/** Erros do estudo que não são da base (impedem validar a planilha contra a carreira). */
const errosDaCarreira = () => estado.validacao.erros.filter((e) => !/\.base(\.|\[|$)/.test(e.caminho));
const errosDaBaseGravada = (a) => estado.validacao.erros.filter((e) => e.caminho.startsWith(`carreiras[${a}].base`));

const COMO_CORRIGIR = {
  POSICAO_INEXISTENTE: 'Use um rótulo que exista na carreira (veja os eixos em Carreiras).',
  TITULACAO_INEXISTENTE: 'Use um código cadastrado nas parcelas ou cadastre o código em Carreiras.',
  CAMPO_AUSENTE: 'Preencha o campo, ou inclua a coluna que falta (baixe o modelo).',
  CARGA_HORARIA_INVALIDA: 'Use uma das cargas horárias cadastradas em Carreiras.',
  CONTADOR_ACIMA_DO_CICLO: 'Reduza os meses ao máximo do ciclo da trilha, ou ao do estágio.',
  FORMATO_INVALIDO: 'Corrija o valor conforme o motivo.',
  VALOR_FORA_DO_LIMITE: 'Corrija o valor para ficar dentro do limite do motivo.',
  CAMPO_PROIBIDO: 'Retire a coluna: a base não leva dados pessoais.',
  CAMPO_DESCONHECIDO: 'Retire a coluna ou use os nomes do modelo.',
  VALOR_DUPLICADO: 'Troque o valor repetido (cada código aparece uma vez).',
  CODIGO_REGISTRO_INVALIDO: 'Use um código sequencial que não identifique a pessoa.',
  CSV_INVALIDO: 'Salve de novo o arquivo como CSV UTF-8, com ponto e vírgula.',
  TIPO_DADOS_DIVERGENTE: 'Use o mesmo tipo de dados do estudo em todas as linhas.',
};
const comoCorrigir = (codigo) => COMO_CORRIGIR[codigo] ?? 'Corrija conforme o motivo e escolha o arquivo de novo.';

const ICONE_CHECK = { pronto: '✔', falta: '▲', opcional: '○', erro: '✖' };
const SELO_CHECK = { pronto: ['Pronto', 'ok'], falta: ['Falta', 'aviso'], opcional: ['Opcional', 'neutro'], erro: ['Erro', 'erro'] };

/** Abas "Ativos" e "Inativos" (a parte escolhida fica em `sel.parte`). */
function abasDaBase(aoMudar) {
  const aba = (id, texto) => {
    const b = criar('button', { type: 'button', class: 'aba-seg', 'data-parte': id, ...(sel.parte === id ? { 'aria-current': 'page' } : {}) }, texto);
    b.addEventListener('click', () => { if (sel.parte !== id) { sel.parte = id; aoMudar(); } });
    return b;
  };
  // o "?" fica ao lado das abas, fora dos botões: vale para as duas partes
  return criar('div', { class: 'titulo-ajuda' }, criar('nav', { class: 'abas-seg', 'aria-label': 'Partes da base' }, aba('ativos', 'Ativos'), aba('inativos', 'Inativos e pensionistas')), ajuda('paridade'));
}

export function telaBase(container) {
  let limpar = null;
  // A Base abre na carreira em uso nas outras telas (ex.: a que acabou de ser criada, ainda sem base; QA da v2.1.0, B2).
  if (sel.estudo !== estado.estudo) Object.assign(sel, { estudo: estado.estudo, parte: 'ativos' });
  if (pedida !== null) escolherCarreira(pedida);
  pedida = null;
  sel.a = normalizarSelecao().a;
  const montar = () => {
    limpar?.();
    esvaziar(container);
    const abas = abasDaBase(montar);
    if (sel.parte === 'inativos') {
      if (sel.estudo !== estado.estudo) Object.assign(sel, { estudo: estado.estudo, a: 0 });
      mostrarAvisoPendente(container);
      const seletor = estado.estudo.carreiras.length > 1 ? campo({
        rotulo: 'Carreira', tipo: 'selecao', valor: String(sel.a), classe: 'campo-curto',
        opcoes: estado.estudo.carreiras.map((c, i) => ({ valor: String(i), texto: c.nome })),
        aoMudar: (v) => { sel.a = Number(v); escolherCarreira(sel.a); montar(); },
      }).no : null;
      limpar = telaBaseInativos(container, abas, sel, seletor);
    } else limpar = telaBaseAtivos(container, abas);
  };
  montar();
  return () => limpar?.();
}

function telaBaseAtivos(container, abasNo) {
  if (sel.estudo !== estado.estudo) Object.assign(sel, { estudo: estado.estudo, a: 0, parte: 'ativos' });
  mostrarAvisoPendente(container);
  const estudo = estado.estudo;
  const avisoCel = criar('div', { class: 'aviso-cel' },
    faixa('info', criar('strong', {}, 'Importe pelo computador.'), ' No celular você só consulta a base gravada.'));
  const topo = criar('div');
  const prereqNo = criar('section', { class: 'cartao', 'aria-labelledby': 'h-prereq' });
  const atualNo = criar('div');
  const importNo = criar('fieldset', { class: 'edicao' });
  const relatorioNo = criar('section', { class: 'cartao relatorio-validacao', 'aria-labelledby': 'h-relatorio', 'aria-live': 'polite', hidden: true });
  container.append(abasNo, avisoCel, topo, prereqNo, atualNo, importNo, relatorioNo);
  const carreira = () => estado.estudo.carreiras[Math.min(sel.a, estado.estudo.carreiras.length - 1)];

  if (estudo.carreiras.length > 1) {
    topo.append(campo({
      rotulo: 'Carreira', tipo: 'selecao', valor: String(sel.a), classe: 'campo-curto',
      opcoes: estudo.carreiras.map((c, i) => ({ valor: String(i), texto: c.nome })),
      aoMudar: (v) => { sel.a = Number(v); escolherCarreira(sel.a); desenhar(); },
    }).no);
  }

  const mq = window.matchMedia('(max-width: 859px)');
  const aplicarModoLeitura = () => aplicarLeitura(importNo, mq.matches);
  mq.addEventListener('change', aplicarModoLeitura);

  // ------------------------------------------------------------- 1. pré-requisitos
  const desenharPrerequisitos = () => {
    esvaziar(prereqNo);
    const itens = prerequisitosDaBase(estado.estudo, Math.min(sel.a, estado.estudo.carreiras.length - 1), estado.validacao.erros);
    const cols = colunasEsperadas(estado.estudo, Math.min(sel.a, estado.estudo.carreiras.length - 1));
    prereqNo.append(
      criar('h2', { id: 'h-prereq' }, '1. O que a carreira precisa para aceitar a planilha'),
      criar('p', { class: 'small muted' }, 'Confira antes de escolher o arquivo. O que faltar, você resolve em Carreiras.'),
      criar('ul', { class: 'checks' }, itens.map((it) => {
        const [texto, tipo] = SELO_CHECK[it.estado];
        const ir = ['pronto', 'opcional'].includes(it.estado) ? null : linkRota('Ir para Carreiras', '#/carreiras', { class: 'btn btn-fant' });
        // o que falta só numa proposta abre o cadastro nela
        if (ir && it.destino) ir.addEventListener('click', () => escolherCadastro(Math.min(sel.a, estado.estudo.carreiras.length - 1), it.destino.b, it.destino.secao));
        if (ir) ir.addEventListener('click', () => selecionarCenario(sel.a, estado.estudo.carreiras[sel.a].cenarios.findIndex((c) => c.papel === 'atual'), it.secao));
        return criar('li', { class: `check check--${it.estado}`, 'data-prerequisito': it.id },
          criar('span', { class: 'check__ic', 'aria-hidden': 'true' }, ICONE_CHECK[it.estado]),
          criar('div', {}, criar('h3', {}, it.titulo, selo(texto, tipo)), criar('p', {}, it.texto), it.aviso ? criar('p', {}, it.aviso) : null),
          ir);
      })),
      criar('p', { class: 'colunas-esperadas small' }, criar('strong', {}, 'Colunas esperadas: '), cols.obrigatorias.map((c) => criar('code', {}, c)).flatMap((n, i) => (i ? [', ', n] : [n])),
        '. Opcionais: ', cols.opcionais.map((c) => criar('code', {}, c)).flatMap((n, i) => (i ? [', ', n] : [n])), '.'));
    return itens;
  };

  const desenharAtual = () => {
    esvaziar(atualNo);
    const c = carreira();
    const r = resumoDaBase(c, estado.estudo);
    const erros = errosDaBaseGravada(sel.a);
    if (!r.linhas) {
      atualNo.append(vazio('Sem base de servidores', 'Importe a planilha para projetar a base.'));
      return;
    }
    const cartao = criar('section', { class: 'cartao', 'aria-labelledby': 'h-atual' }, criar('h2', { id: 'h-atual' }, 'Base atual'),
      criar('p', { id: 'resumo-base' },
        `${r.linhas} linha(s), ${r.servidores} servidor(es), posição de ${r.mes}. `, selo(r.tipo === 'ficticio' ? 'Dados fictícios' : 'Real anonimizado', r.tipo === 'ficticio' ? 'ficticio' : 'real')));
    if (erros.length) {
      cartao.append(faixa('erro', criar('strong', {}, 'A base gravada não confere com as regras atuais da carreira.'), ` ${erros[0].mensagem} Importe a planilha de novo, com as colunas do modelo.`));
    }
    const faltam = textoColunasFaltantes(c);
    if (faltam) cartao.append(faixa('aviso', criar('strong', {}, 'A base gravada precisa ser importada de novo.'), ' ', faltam));
    atualNo.append(cartao);
  };

  // ------------------------------------------------------------- 2. arquivo
  const desenharImportacao = () => {
    esvaziar(importNo);
    if (!podeEditar()) {
      importNo.append(faixa('info', criar('strong', {}, 'Só o Editor importa a base.'), ' Seu perfil consulta a base gravada e os resultados.'));
      relatorioNo.hidden = true;
      return;
    }
    const c = carreira();
    const itens = desenharPrerequisitos();
    const bloqueios = itens.filter((i) => i.bloqueia);
    const bloqueioMotor = errosDaCarreira();
    const saida = criar('div', { class: 'saida-importacao' });
    const entrada = criar('input', { type: 'file', id: 'arquivo-base', class: 'arquivo-nativo', accept: '.csv,.txt,.xlsx', 'aria-labelledby': 'rotulo-arquivo-base', 'aria-describedby': 'nome-arquivo-base' });
    const nomeArq = criar('span', { class: 'arquivo-nome', id: 'nome-arquivo-base', 'data-escolhido': 'false' }, 'Nenhum arquivo escolhido');
    entrada.addEventListener('change', () => {
      const f = entrada.files?.[0];
      nomeArq.textContent = f ? f.name.slice(0, 80) : 'Nenhum arquivo escolhido';
      nomeArq.dataset.escolhido = String(Boolean(f));
    });
    const extras = extrasDaBase(c);
    const arquivo = criar('div', { class: 'arquivo' },
      criar('div', { class: 'arquivo-titulo', id: 'rotulo-arquivo-base' }, `Planilha da carreira "${c.nome}"`),
      entrada, criar('label', { for: 'arquivo-base', class: 'btn btn-fant arquivo-botao', 'data-grava': true }, 'Escolher arquivo'), nomeArq,
      botao('Baixar modelo (CSV)', { grava: true,
        atributos: { id: 'btn-modelo-base' },
        aoClicar: () => baixar('modelo-base-servidores.csv', new Blob([modeloCsv(extras)], { type: 'text/csv;charset=utf-8' })),
      }));
    importNo.append(
      criar('legend', { class: 'so-leitor' }, 'Arquivo da planilha'),
      criar('section', { class: 'cartao', 'aria-labelledby': 'h-arquivo' },
        criar('h2', { id: 'h-arquivo' }, '2. Arquivo da planilha'),
        faixa('info', criar('strong', {}, 'Orientação.'), ' Use códigos sequenciais; não use matrícula; agrupe quem está na mesma situação.'),
        arquivo,
        criar('p', { class: 'small muted' }, 'CSV em UTF-8 com ponto e vírgula, ou XLSX de uma aba, até 2 MB e 5.000 linhas. Qualquer erro recusa a planilha inteira; nada é gravado até você confirmar.'),
        saida));
    if (bloqueioMotor.length || bloqueios.length) {
      entrada.disabled = true;
      saida.append(faixa('erro', criar('strong', {}, 'Resolva os itens marcados "Falta" ou "Erro" acima antes de importar a base.'),
        bloqueioMotor.length ? [' ', bloqueioMotor[0].mensagem] : null, ' ', linkRota('Ir para Carreiras', '#/carreiras')));
      relatorioNo.hidden = true;
      return;
    }
    entrada.addEventListener('change', async () => {
      esvaziar(relatorioNo);
      relatorioNo.hidden = true;
      const f = entrada.files?.[0];
      if (!f) return;
      importNo.setAttribute('aria-busy', 'true');
      esvaziar(saida);
      saida.append(criar('p', { role: 'status' }, 'Validando… lendo e conferindo as linhas no seu aparelho.'));
      let p;
      try { p = await processar(f, c); } finally { importNo.removeAttribute('aria-busy'); }
      esvaziar(saida);
      relatorioNo.hidden = false;
      mostrarResultado(relatorioNo, p, c, extras);
    });
  };

  /** Lê e valida o arquivo; devolve o que a tela precisa para mostrar o resultado. */
  async function processar(arquivo, c) {
    const lido = await lerArquivoBase(arquivo, { lerAba: lerPrimeiraAba });
    const base = { arquivo, lido, erros: [...lido.erros], avisos: [], linhas: null, agrupadas: null, confere: null };
    const iMes = lido.cabecalho.indexOf('mes_posicao');
    const iTipo = lido.cabecalho.indexOf('tipo_dados');
    const unicos = (i) => (i < 0 ? [] : [...new Set(lido.linhas.map((l) => (l[i] ?? '').trim()))].slice(0, 3));
    base.confere = { nome: arquivo.name, linhas: lido.linhas.length, mes: unicos(iMes), tipo: unicos(iTipo) };
    if (base.erros.length) return base;
    const vb = validarBase(lido.cabecalho, lido.linhas, { estudo: estado.estudo, carreiraId: c.id, numerosLinha: lido.numerosLinha });
    base.erros.push(...vb.erros);
    base.avisos = vb.avisos;
    if (vb.ok) {
      const ag = agruparBase(vb.linhas);
      base.agrupadas = ag;
      base.linhas = ag.linhas;
      base.servidores = vb.linhas.reduce((s, l) => s + l.q, 0);
    }
    return base;
  }

  // ------------------------------------------------------------- 3. relatório de validação
  function mostrarResultado(saida, p, c, extras) {
    const conf = p.confere;
    const pequenos = p.linhas ? gruposPequenos(p.linhas, kDoEstudo(estado.estudo)).length : 0;
    const nAvisos = (({ simples, outros }) => simples.length + outros.length)(avisosEmLinguagemSimples(p.avisos, () => carreira().nome));
    const resumo = p.erros.length
      ? selo(`${p.erros.length} ${p.erros.length === 1 ? 'erro' : 'erros'}`, 'erro')
      : selo(`${nAvisos} ${nAvisos === 1 ? 'aviso' : 'avisos'}, 0 erros`, nAvisos ? 'aviso' : 'ok');
    saida.append(criar('h2', { id: 'h-relatorio' }, '3. Relatório de validação ', resumo));
    saida.append(criar('h3', {}, 'Conferência do arquivo'));
    saida.append(criar('dl', { class: 'conferencia' },
      criar('div', {}, criar('dt', {}, 'Arquivo'), criar('dd', {}, conf.nome.slice(0, 80))),
      criar('div', {}, criar('dt', {}, 'Linhas de dados'), criar('dd', {}, String(conf.linhas))),
      criar('div', {}, criar('dt', {}, 'Mês da posição'), criar('dd', {}, conf.mes.join(', ') || '-')),
      criar('div', {}, criar('dt', {}, 'Tipo de dados'), criar('dd', {}, conf.tipo.map((t) => (t === 'ficticio' ? 'Dados fictícios' : t === 'real_anonimizado' ? 'Real anonimizado' : t)).join(', ') || '-')),
      p.servidores !== undefined ? criar('div', {}, criar('dt', {}, 'Total de servidores'), criar('dd', {}, String(p.servidores))) : null));

    if (p.erros.length) {
      const n = p.erros.length;
      saida.append(faixa('erro', criar('strong', {}, `Planilha recusada: ${n} ${n === 1 ? 'erro' : 'erros'}.`), ' Nada foi gravado: a base e o estudo continuam como estavam. Corrija o arquivo e escolha-o de novo.'));
      saida.append(comoCartoes(tabela({
        legenda: 'Relatório de erros',
        colunas: [{ texto: 'Linha', num: true }, { texto: 'Coluna' }, { texto: 'Motivo' }, { texto: 'Como corrigir' }],
        linhas: p.erros.slice(0, LIMITES.errosRelatados).map((e) => [e.linha ? String(e.linha) : '-', e.coluna || '-', e.mensagem, comoCorrigir(e.codigo)]),
        cabecalhoLinha: false,
      })));
      const baixa = botao('Baixar relatório (CSV)', { grava: true,
        atributos: { id: 'btn-baixar-relatorio' },
        aoClicar: () => baixar('relatorio-erros-base.csv', new Blob([relatorioCsv(p.erros, p.avisos)], { type: 'text/csv;charset=utf-8' })),
      });
      const gravar = botao('Gravar base', { grava: true, variante: 'prim', desabilitado: true, atributos: { id: 'btn-gravar-base' } });
      saida.append(acoes(baixa, gravar, razao(gravar, `Corrija os ${n} ${n === 1 ? 'erro' : 'erros'} e envie de novo.`)));
    }
    if (p.avisos.length) listarAvisos(saida, p.avisos);
    if (!p.erros.length && p.linhas) {
      saida.append(faixa('ok', criar('strong', {}, 'Planilha válida.'),
        ` ${p.linhas.length} linha(s) depois de juntar as iguais (${p.agrupadas.agrupadas} juntada(s)), ${p.servidores} servidor(es).`,
        pequenos ? ` ${pequenos} grupo(s) com menos de ${kDoEstudo(estado.estudo)} pessoas: risco de identificar alguém.` : ''));
      const existente = carreira().base.linhas.length;
      const gravar = botao('Gravar base', { grava: true, variante: 'fant', atributos: { id: 'btn-gravar-base' } });
      const gravarVer = botao('Gravar e ver o resultado', { grava: true, variante: 'prim', atributos: { id: 'btn-gravar-base-ver' } });
      const status = criar('div', { class: 'status-gravacao', role: 'status' });
      // "Gravar e ver o resultado" faz os dois passos num clique só (J1: criar estudo e importar a base).
      const gravarAgora = async (irParaPainel) => {
        // M6: o texto "Gravando…" aparece no botão que o usuário clicou; os dois ficam ocupados até o fim
        const clicado = irParaPainel ? gravarVer : gravar;
        const rotuloClicado = clicado.textContent;
        gravar.disabled = true;
        gravarVer.disabled = true;
        gravar.setAttribute('aria-busy', 'true');
        gravarVer.setAttribute('aria-busy', 'true');
        clicado.textContent = 'Gravando…';
        const b = baseParaJson(p.linhas, extras);
        const r = await gravarBase(c.id, b.linhas, b.colunas);
        clicado.textContent = rotuloClicado;
        gravar.removeAttribute('aria-busy');
        gravarVer.removeAttribute('aria-busy');
        esvaziar(status);
        if (!r.ok) { gravar.disabled = false; gravarVer.disabled = false; status.append(faixa('erro', r.mensagem)); return; }
        if (irParaPainel) { window.location.hash = '#/painel'; return; }
        esvaziar(saida);
        saida.append(criar('h2', { id: 'h-relatorio' }, '3. Relatório de validação ', selo('Base gravada', 'ok')));
        mostrarMensagem(saida, `Base gravada: ${p.linhas.length} linhas, ${p.servidores} servidores, posição de ${estado.estudo.estudo.mes_posicao}.`);
        if (p.avisos.length) listarAvisos(saida, p.avisos);
        saida.append(acoes(linkRota('Ver o resultado no Painel', '#/painel', { class: 'btn btn-prim' })));
        desenharAtual();
      };
      gravar.addEventListener('click', () => gravarAgora(false));
      gravarVer.addEventListener('click', () => gravarAgora(true));
      saida.append(acoes(gravarVer, gravar, existente ? criar('span', { class: 'small muted' }, `Substitui a base atual (${existente} linha(s)).`) : null), status);
    }
  }

  function listarAvisos(saida, avisos) {
    // as linhas com o mesmo aviso da etapa 4 viram uma frase só, em linguagem simples (e no DOM com role="status")
    const { simples, outros } = avisosEmLinguagemSimples(avisos, () => carreira().nome);
    saida.append(criar('h3', {}, `Avisos (${simples.length + outros.length}); não impedem a gravação`));
    if (simples.length) {
      saida.append(criar('div', { role: 'status' }, criar('ul', { class: 'lista-avisos', id: 'avisos-base-etapa4' }, simples.map((a) =>
        criar('li', { 'data-codigo': a.codigo }, criar('span', { 'aria-hidden': 'true' }, '▲ '), a.texto)))));
    }
    if (outros.length) {
      saida.append(criar('ul', { class: 'lista-avisos' }, outros.slice(0, 100).map((a) =>
        criar('li', {}, criar('span', { 'aria-hidden': 'true' }, '▲ '), a.mensagem))));
    }
  }

  const desenhar = () => { esvaziar(relatorioNo); relatorioNo.hidden = true; desenharAtual(); desenharImportacao(); aplicarModoLeitura(); };
  desenhar();
  return () => mq.removeEventListener('change', aplicarModoLeitura);
}
