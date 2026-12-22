// Base de inativos e pensionistas (etapa 6, PR 2, #15; regras de população, seções 6.1 e 20): parte "Inativos" da tela Base. Planilha
// própria por carreira, sem dado pessoal: modelo para baixar, pré-requisitos visíveis, recusa total com as mensagens do motor,
// avisos (grupo pequeno, valor base, fixa ignorada), gravação e remoção com confirmação. Só o Editor vê e importa a base.
import { lerPrimeiraAba } from '../../externos/xlsx-leitura.js';
import { LIMITES } from '../../motor/constantes.js';
import { kDoEstudo } from '../../motor/protecao.js';
import {
  COLUNAS_INATIVOS_JSON, COLUNAS_INATIVOS_PLANILHA, agruparBaseInativos, linhaInativosParaJson, validarBaseInativos,
} from '../../motor/base-inativos.js';
import { acoes, botao, comoCartoes, confirmar, faixa, razao, selo, tabela, vazio } from '../componentes.js';
import { criar, esvaziar, linkRota } from '../dom.js';
import { baixar } from '../download.js';
import { estado, gravarBaseInativos } from '../estado.js';
import { aplicarLeitura } from '../leitura.js';
import { podeEditar } from '../perfil.js';
import { cargasDaCarreira } from '../modelo.js';
import { lerArquivoBase, relatorioCsv } from '../importacao.js';

const COMO_CORRIGIR = {
  INATIVOS_POSICAO_INEXISTENTE: 'Use um rótulo que exista no cenário atual da carreira (veja os eixos em Carreiras).',
  INATIVOS_PARIDADE_COM_VALOR_BASE: 'Deixe o valor base vazio nas linhas com paridade, ou mude a paridade para "nao".',
  CARGA_HORARIA_INVALIDA: 'Use uma das cargas horárias cadastradas em Carreiras, em todas as linhas (a coluna carga_horaria é obrigatória nesta carreira).',
  CAMPO_AUSENTE: 'Preencha o campo, ou inclua a coluna que falta (baixe o modelo).',
  FORMATO_INVALIDO: 'Corrija o valor conforme o motivo (tipo: aposentado ou pensionista; paridade: sim ou nao).',
  VALOR_FORA_DO_LIMITE: 'Corrija o valor para ficar dentro do limite do motivo.',
  CAMPO_PROIBIDO: 'Retire a coluna: a base não leva dados pessoais.',
  CAMPO_DESCONHECIDO: 'Retire a coluna ou use os nomes do modelo.',
  VALOR_DUPLICADO: 'Troque o valor repetido (cada código aparece uma vez, entre as duas bases da carreira).',
  CODIGO_REGISTRO_INVALIDO: 'Use um código sequencial que não identifique a pessoa.',
  CSV_INVALIDO: 'Salve de novo o arquivo como CSV UTF-8, com ponto e vírgula.',
  TIPO_DADOS_DIVERGENTE: 'Use o mesmo tipo de dados do estudo em todas as linhas.',
  BASE_VAZIA: 'Inclua ao menos uma linha de dados abaixo do cabeçalho.',
};
const comoCorrigir = (codigo) => COMO_CORRIGIR[codigo] ?? 'Corrija conforme o motivo e escolha o arquivo de novo.';

/** Modelo vazio da planilha de inativos: só o cabeçalho. */
export const modeloInativosCsv = (carreira = null) => `﻿${colunasDaPlanilha(carreira).join(';')}\r\n`;

/** A coluna opcional `carga_horaria` só entra no modelo e nos pré-requisitos de carreira com cargas (como na base de ativos). */
const colunasDaPlanilha = (carreira) => COLUNAS_INATIVOS_PLANILHA.filter((c) => c !== 'carga_horaria' || (carreira && cargasDaCarreira(carreira).length > 0));


/** Linhas da tabela de colunas da planilha (a coluna de carga só aparece em carreira com cargas horárias). */
function colunasDaTabela(carreira) {
  const comCarga = cargasDaCarreira(carreira).length > 0;
  return [
    ['codigo_registro', 'Código sequencial da linha, sem relação com a pessoa (diferente dos da base de ativos)', 'sim'],
    ['carreira, mes_posicao, tipo_dados', 'Iguais aos do estudo', 'sim'],
    ['tipo_beneficio', 'aposentado ou pensionista', 'sim'],
    ['posicao_eixo1, posicao_eixo2', 'Rótulos do cenário atual onde o benefício foi concedido', 'sim'],
    ['paridade', 'sim ou nao: com paridade o benefício acompanha a tabela e as revisões', 'sim'],
    ['percentual_beneficio', 'De 0,01 a 100, até 2 casas. Pensionista: cota da pensão. Aposentado: 100', 'sim'],
    ['quantidade', 'Beneficiários na linha (vazio vale 1)', 'não'],
    ['valor_parcela_fixa', 'Adicionais pessoais por beneficiário (R$)', 'não'],
    ['valor_base_beneficio', 'Benefício mensal atual por beneficiário (R$). Só sem paridade: substitui o cálculo pela tabela', 'não'],
    ...(comCarga ? [['carga_horaria', 'Uma das cargas da carreira: a tabela da carga define o benefício com paridade', 'sim']] : []),
  ];
}

/** Resumo da base gravada: `null` sem base. */
export function resumoInativos(c) {
  const b = c.base_inativos;
  if (!b?.linhas?.length) return null;
  const iq = b.colunas.indexOf('quantidade');
  const it = b.colunas.indexOf('tipo_beneficio');
  let beneficiarios = 0;
  let aposentados = 0;
  let pensionistas = 0;
  for (const l of b.linhas) {
    const q = iq < 0 || l[iq] === null ? 1 : l[iq];
    beneficiarios += q;
    if (l[it] === 'pensionista') pensionistas += q; else aposentados += q;
  }
  return { linhas: b.linhas.length, beneficiarios, aposentados, pensionistas };
}

/** Pré-requisitos da base de inativos para a carreira `a` (o que a planilha precisa e o que ainda falta). */
export function prerequisitosInativos(estudo, a) {
  const carr = estudo.carreiras[a];
  const atual = carr.cenarios.find((c) => c.papel === 'atual');
  const [e1, e2] = atual.regras.eixos;
  const cargas = cargasDaCarreira(carr);
  const ina = estudo.estudo.inativos;
  const itens = [
    {
      id: 'posicoes', titulo: 'Posições do cenário atual', estado: 'pronto',
      texto: `A planilha usa os rótulos do cenário atual: ${e1.rotulos.length} ${e1.nome.toLowerCase()}(s) × ${e2.rotulos.length} ${e2.nome.toLowerCase()}(s), em posicao_eixo1 e posicao_eixo2.`,
    },
    cargas.length
      ? { id: 'carga', titulo: 'Cargas horárias', estado: 'pronto', texto: `Cargas de ${cargas.join(', ')} h por semana. A planilha precisa trazer a coluna carga_horaria em cada linha: o benefício com paridade segue a tabela da carga.` }
      : null,
    {
      id: 'ligado', titulo: 'Inativos ligados no estudo', estado: ina?.ativo ? 'pronto' : 'opcional',
      texto: ina?.ativo ? `Modo: ${ina.modo === 'a_parte' ? 'conta à parte' : 'somar ao total'}.` : 'O bloco "Inativos e pensionistas" está desligado em Configurações; a base gravada só entra no cálculo quando ele é ligado.',
    },
    {
      id: 'indice', titulo: 'Índice de quem não tem paridade', estado: (ina?.indice_sem_paridade ?? []).length ? 'pronto' : 'opcional',
      texto: (ina?.indice_sem_paridade ?? []).length ? `${ina.indice_sem_paridade.length} índice(s) cadastrado(s).` : 'Sem índice cadastrado, os benefícios sem paridade ficam sem reajuste. Cadastre em Carreiras, seção "11. Quem entra e quem sai".',
    },
  ];
  return itens.filter(Boolean);
}

const ICONE = { pronto: '✔', opcional: '○', erro: '✖' };
const SELO = { pronto: ['Pronto', 'ok'], opcional: ['Opcional', 'neutro'], erro: ['Erro', 'erro'] };

/** Monta a parte "Inativos" da tela Base. Devolve a função de limpeza. */
export function telaBaseInativos(container, abas, sel, seletorCarreira) {
  const topo = criar('div');
  if (seletorCarreira) topo.append(seletorCarreira);
  const avisoCel = criar('div', { class: 'aviso-cel' }, faixa('info', criar('strong', {}, 'Importe pelo computador.'), ' No celular você só consulta.'));
  const prereqNo = criar('section', { class: 'cartao', 'aria-labelledby': 'h-prereq-ina' });
  const atualNo = criar('div');
  const importNo = criar('fieldset', { class: 'edicao' });
  const relatorioNo = criar('section', { class: 'cartao relatorio-validacao', 'aria-labelledby': 'h-relatorio-ina', 'aria-live': 'polite', hidden: true });
  container.append(abas, avisoCel, topo);
  if (!podeEditar()) {
    container.append(faixa('info', criar('strong', {}, 'Só o Editor vê e importa a base de inativos.'),
      ' A base tem linhas com poucos beneficiários; seu perfil consulta apenas os resultados.'));
    return () => {};
  }
  container.append(prereqNo, atualNo, importNo, relatorioNo);
  const mq = window.matchMedia('(max-width: 859px)');
  const aplicarModoLeitura = () => aplicarLeitura(importNo, mq.matches);
  mq.addEventListener('change', aplicarModoLeitura);
  const indice = () => Math.min(sel.a, estado.estudo.carreiras.length - 1);
  const carreira = () => estado.estudo.carreiras[indice()];
  const errosDoEstudo = () => estado.validacao.erros.filter((e) => !/\.base(_inativos)?(\.|\[|$)/.test(e.caminho));

  const desenharPrerequisitos = () => {
    esvaziar(prereqNo);
    const itens = prerequisitosInativos(estado.estudo, indice());
    prereqNo.append(
      criar('h2', { id: 'h-prereq-ina' }, '1. O que a planilha de inativos precisa'),
      criar('p', { class: 'small muted' }, 'Uma planilha própria por carreira, sem nome, CPF, matrícula nem datas: cada linha é um grupo de beneficiários na mesma situação.'),
      criar('ul', { class: 'checks' }, itens.map((it) => {
        const [texto, tipo] = SELO[it.estado];
        return criar('li', { class: `check check--${it.estado}`, 'data-prerequisito': `inativos-${it.id}` },
          criar('span', { class: 'check__ic', 'aria-hidden': 'true' }, ICONE[it.estado]),
          criar('div', {}, criar('h3', {}, it.titulo, selo(texto, tipo)), criar('p', {}, it.texto)));
      })),
      criar('h3', {}, 'Colunas da planilha'),
      comoCartoes(tabela({
        legenda: 'Colunas da planilha de inativos e pensionistas',
        colunas: [{ texto: 'Coluna' }, { texto: 'O que é' }, { texto: 'Obrigatória' }],
        linhas: colunasDaTabela(carreira()),
        cabecalhoLinha: false,
      })));
    return itens;
  };

  const desenharAtual = () => {
    esvaziar(atualNo);
    const c = carreira();
    const r = resumoInativos(c);
    if (!r) { atualNo.append(vazio('Sem base de inativos', 'Importe a planilha para incluir aposentados e pensionistas no estudo.')); return; }
    const cartao = criar('section', { class: 'cartao', 'aria-labelledby': 'h-atual-ina' }, criar('h2', { id: 'h-atual-ina' }, 'Base de inativos atual'),
      criar('p', { id: 'resumo-base-inativos' },
        `${r.linhas} linha(s), ${r.beneficiarios} beneficiário(s) (${r.aposentados} aposentado(s) e ${r.pensionistas} pensionista(s)), posição de ${estado.estudo.estudo.mes_posicao}. `,
        selo(estado.estudo.tipo_dados === 'ficticio' ? 'Dados fictícios' : 'Real anonimizado', estado.estudo.tipo_dados === 'ficticio' ? 'ficticio' : 'real')));
    const status = criar('div', { role: 'status' });
    cartao.append(acoes(botao('Remover a base de inativos', {
      grava: true, variante: 'perigo', atributos: { id: 'btn-remover-base-inativos' },
      aoClicar: async () => {
        const ok = await confirmar({
          titulo: 'Remover a base de inativos?', perigo: true, confirmar: 'Remover a base',
          texto: `As ${r.linhas} linhas da base de inativos de "${c.nome}" serão apagadas do estudo. Os inativos gerados por aposentadoria por regra não mudam.`,
        });
        if (!ok) return;
        const g = await gravarBaseInativos(c.id, null);
        esvaziar(status);
        if (!g.ok) { status.append(faixa('erro', g.mensagem)); return; }
        desenhar();
      },
    })), status);
    atualNo.append(cartao);
  };

  const desenharImportacao = () => {
    esvaziar(importNo);
    const c = carreira();
    const itens = desenharPrerequisitos();
    const bloqueioMotor = errosDoEstudo();
    const saida = criar('div', { class: 'saida-importacao' });
    const entrada = criar('input', { type: 'file', id: 'arquivo-base-inativos', class: 'arquivo-nativo', accept: '.csv,.txt,.xlsx', 'aria-labelledby': 'rotulo-arquivo-ina', 'aria-describedby': 'nome-arquivo-ina' });
    const nomeArq = criar('span', { class: 'arquivo-nome', id: 'nome-arquivo-ina', 'data-escolhido': 'false' }, 'Nenhum arquivo escolhido');
    entrada.addEventListener('change', () => {
      const f = entrada.files?.[0];
      nomeArq.textContent = f ? f.name.slice(0, 80) : 'Nenhum arquivo escolhido';
      nomeArq.dataset.escolhido = String(Boolean(f));
    });
    importNo.append(
      criar('legend', { class: 'so-leitor' }, 'Arquivo da planilha de inativos'),
      criar('section', { class: 'cartao', 'aria-labelledby': 'h-arquivo-ina' },
        criar('h2', { id: 'h-arquivo-ina' }, '2. Arquivo da planilha'),
        faixa('info', criar('strong', {}, 'Orientação.'), ' Use códigos sequenciais (diferentes dos da base de ativos); não use matrícula nem nome; agrupe quem está na mesma situação. Linhas com menos beneficiários que o mínimo do estudo geram aviso.'),
        criar('div', { class: 'arquivo' },
          criar('div', { class: 'arquivo-titulo', id: 'rotulo-arquivo-ina' }, `Planilha de inativos da carreira "${c.nome}"`),
          entrada, criar('label', { for: 'arquivo-base-inativos', class: 'btn btn-fant arquivo-botao', 'data-grava': true }, 'Escolher arquivo'), nomeArq,
          botao('Baixar modelo (CSV)', { grava: true, atributos: { id: 'btn-modelo-base-inativos' },
            aoClicar: () => baixar('modelo-base-inativos.csv', new Blob([modeloInativosCsv(c)], { type: 'text/csv;charset=utf-8' })) })),
        criar('p', { class: 'small muted' }, 'CSV em UTF-8 com ponto e vírgula, ou XLSX de uma aba, até 2 MB e 5.000 linhas. Qualquer erro recusa a planilha inteira; nada é gravado até você confirmar.'),
        saida));
    const bloqueios = itens.filter((i) => i.bloqueia);
    if (bloqueioMotor.length || bloqueios.length) {
      entrada.disabled = true;
      saida.append(faixa('erro', criar('strong', {}, 'Resolva os itens marcados "Erro" antes de importar a base de inativos.'),
        bloqueioMotor.length ? [' ', bloqueioMotor[0].mensagem] : null, ' ', linkRota('Ir para Carreiras', '#/carreiras')));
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
      mostrarResultado(relatorioNo, p, c);
    });
  };

  async function processar(arquivo, c) {
    const lido = await lerArquivoBase(arquivo, { lerAba: lerPrimeiraAba });
    const base = { lido, erros: [...lido.erros], avisos: [], linhas: null, agrupadas: null, beneficiarios: 0, confere: { nome: arquivo.name, linhas: lido.linhas.length } };
    if (base.erros.length) return base;
    const vb = validarBaseInativos(lido.cabecalho, lido.linhas, { estudo: estado.estudo, carreiraId: c.id, numerosLinha: lido.numerosLinha });
    base.erros.push(...vb.erros);
    base.avisos = [...vb.avisos];
    if (vb.ok) {
      const k = kDoEstudo(estado.estudo);
      const ag = agruparBaseInativos(vb.linhas);
      base.agrupadas = ag;
      base.linhas = ag.linhas;
      base.beneficiarios = vb.linhas.reduce((s, l) => s + l.q, 0);
      base.pequenos = ag.linhas.filter((l) => l.q < k).length;
    }
    return base;
  }

  /** Junta avisos iguais de linhas diferentes numa frase só ("Linhas 2, 3 e 5: ..."). */
  function agruparAvisos(avisos) {
    const grupos = new Map();
    for (const a of avisos) {
      const m = /^Linha (\d+), coluna [^:]*: (.*)$/.exec(a.mensagem);
      if (!m) { grupos.set(`${a.codigo}|${a.mensagem}`, { codigo: a.codigo, linhas: [], texto: a.mensagem }); continue; }
      const k = `${a.codigo}|${m[2]}`;
      const g = grupos.get(k) ?? { codigo: a.codigo, linhas: [], texto: m[2] };
      g.linhas.push(m[1]);
      grupos.set(k, g);
    }
    return [...grupos.values()].map((g) => ({ codigo: g.codigo, mensagem: g.linhas.length ? `${g.linhas.length === 1 ? 'Linha' : 'Linhas'} ${g.linhas.length > 1 ? `${g.linhas.slice(0, -1).join(', ')} e ${g.linhas[g.linhas.length - 1]}` : g.linhas[0]}: ${g.texto}` : g.texto }));
  }

  function listarAvisos(saida, avisos) {
    const lista = agruparAvisos(avisos);
    saida.append(criar('h3', {}, `Avisos (${lista.length}); não impedem a gravação`),
      criar('div', { role: 'status' }, criar('ul', { class: 'lista-avisos', id: 'avisos-base-inativos' }, lista.slice(0, 100).map((a) =>
        criar('li', { 'data-codigo': a.codigo }, criar('span', { 'aria-hidden': 'true' }, '▲ '), a.mensagem)))));
  }

  function mostrarResultado(saida, p, c) {
    const resumo = p.erros.length ? selo(`${p.erros.length} ${p.erros.length === 1 ? 'erro' : 'erros'}`, 'erro')
      : selo(`${p.avisos.length} ${p.avisos.length === 1 ? 'aviso' : 'avisos'}, 0 erros`, p.avisos.length ? 'aviso' : 'ok');
    saida.append(criar('h2', { id: 'h-relatorio-ina' }, '3. Relatório de validação ', resumo),
      criar('dl', { class: 'conferencia' },
        criar('div', {}, criar('dt', {}, 'Arquivo'), criar('dd', {}, p.confere.nome.slice(0, 80))),
        criar('div', {}, criar('dt', {}, 'Linhas de dados'), criar('dd', {}, String(p.confere.linhas))),
        p.linhas ? criar('div', {}, criar('dt', {}, 'Total de beneficiários'), criar('dd', {}, String(p.beneficiarios))) : null));
    if (p.erros.length) {
      const n = p.erros.length;
      saida.append(faixa('erro', criar('strong', {}, `Planilha recusada: ${n} ${n === 1 ? 'erro' : 'erros'}.`), ' Nada foi gravado: a base e o estudo continuam como estavam. Corrija o arquivo e escolha-o de novo.'),
        comoCartoes(tabela({
          legenda: 'Relatório de erros da base de inativos',
          colunas: [{ texto: 'Linha', num: true }, { texto: 'Coluna' }, { texto: 'Motivo' }, { texto: 'Como corrigir' }],
          linhas: p.erros.slice(0, LIMITES.errosRelatados).map((e) => [e.linha ? String(e.linha) : '-', e.coluna || '-', e.mensagem, comoCorrigir(e.codigo)]),
          cabecalhoLinha: false,
        })));
      const gravar = botao('Gravar base de inativos', { grava: true, variante: 'prim', desabilitado: true, atributos: { id: 'btn-gravar-base-inativos' } });
      saida.append(acoes(botao('Baixar relatório (CSV)', { grava: true, atributos: { id: 'btn-baixar-relatorio-inativos' },
        aoClicar: () => baixar('relatorio-erros-base-inativos.csv', new Blob([relatorioCsv(p.erros, p.avisos)], { type: 'text/csv;charset=utf-8' })) }),
      gravar, razao(gravar, `Corrija os ${n} ${n === 1 ? 'erro' : 'erros'} e envie de novo.`)));
    }
    const avisos = [...p.avisos, ...(p.agrupadas?.avisos ?? [])];
    if (avisos.length) listarAvisos(saida, avisos);
    if (!p.erros.length && p.linhas) {
      const k = kDoEstudo(estado.estudo);
      saida.append(faixa('ok', criar('strong', {}, 'Planilha válida.'),
        ` ${p.linhas.length} linha(s) depois de juntar as iguais, ${p.beneficiarios} beneficiário(s).`,
        p.pequenos ? ` ${p.pequenos} linha(s) com menos de ${k} beneficiários: risco de identificar alguém (o aviso não impede a gravação).` : ''));
      const existente = resumoInativos(c);
      const gravar = botao('Gravar base de inativos', { grava: true, variante: 'prim', atributos: { id: 'btn-gravar-base-inativos' } });
      const status = criar('div', { class: 'status-gravacao', role: 'status' });
      gravar.addEventListener('click', async () => {
        if (existente) {
          const ok = await confirmar({ titulo: 'Substituir a base de inativos?', confirmar: 'Substituir', perigo: true,
            texto: `A base atual (${existente.linhas} linhas, ${existente.beneficiarios} beneficiários) será substituída pela planilha nova.` });
          if (!ok) return;
        }
        gravar.disabled = true;
        gravar.setAttribute('aria-busy', 'true');
        const r = await gravarBaseInativos(c.id, { colunas: COLUNAS_INATIVOS_JSON.slice(), linhas: p.linhas.map(linhaInativosParaJson) });
        gravar.removeAttribute('aria-busy');
        esvaziar(status);
        if (!r.ok) { gravar.disabled = false; status.append(faixa('erro', r.mensagem)); return; }
        esvaziar(saida);
        saida.append(criar('h2', { id: 'h-relatorio-ina' }, '3. Relatório de validação ', selo('Base gravada', 'ok')),
          faixa('ok', `Base de inativos gravada: ${p.linhas.length} linhas, ${p.beneficiarios} beneficiários, posição de ${estado.estudo.estudo.mes_posicao}.`));
        if (avisos.length) listarAvisos(saida, avisos);
        if (!estado.estudo.estudo.inativos?.ativo) saida.append(faixa('info', 'O bloco de inativos está desligado em Configurações: ligue-o para que a base entre no cálculo.'));
        saida.append(acoes(linkRota('Ver o resultado no Painel', '#/painel', { class: 'btn btn-prim' })));
        desenharAtual();
      });
      saida.append(acoes(gravar, existente ? criar('span', { class: 'small muted' }, `Substitui a base atual (${existente.linhas} linha(s)).`) : null), status);
    }
  }

  function desenhar() { esvaziar(relatorioNo); relatorioNo.hidden = true; desenharAtual(); desenharImportacao(); aplicarModoLeitura(); }
  desenhar();
  return () => mq.removeEventListener('change', aplicarModoLeitura);
}
