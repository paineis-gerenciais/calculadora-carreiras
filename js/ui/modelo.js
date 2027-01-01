// Modelo de edição do estudo (JSON v1): criação de estudo, carreira e propostas, ajuste das tabelas quando os eixos
// mudam, leitura de texto colado e conferência com a tabela publicada. Funções puras (sem DOM): testáveis em Node.
// Os decimais ficam em texto, como no formato; só o motor calcula.
import { novoId } from '../dados/serializacao.js';
import { COLUNAS_BASE_JSON, FORMATO, LIMITES, VERSAO_ESPECIFICACAO, VERSAO_FORMATO } from '../motor/constantes.js';
import { E8, centavosDeTexto, dinheiroValido, indiceMes, mesValido, microPercentual, pot10, rdiv, textoMes } from '../motor/numero.js';
import { gerarTabela } from '../motor/tabela.js';
import { campoParaDecimal } from './formatar.js';

export const MAX_PROPOSTAS = 3;

export const copia = (x) => JSON.parse(JSON.stringify(x));

export function mesAtual(agora = new Date()) {
  return `${agora.getFullYear()}-${String(agora.getMonth() + 1).padStart(2, '0')}`;
}

export function somarMeses(mes, n) {
  return textoMes(indiceMes(mes) + n);
}

/** Primeiro janeiro depois do mês dado ("2026-12" -> "2027-01"; "2026-03" -> "2027-01"). */
export function proximoJaneiro(mes) {
  return `${Number(mes.slice(0, 4)) + 1}-01`;
}

/** Nome que não repete nenhum de `existentes` e cabe em `max` caracteres. */
export function nomeUnico(base, existentes, max = LIMITES.nome) {
  const usados = new Set(existentes);
  const corta = (t, sufixo = '') => `${t.slice(0, max - sufixo.length)}${sufixo}`;
  if (!usados.has(corta(base))) return corta(base);
  for (let i = 2; i < 1000; i++) {
    const n = corta(base, ` (${i})`);
    if (!usados.has(n)) return n;
  }
  return corta(base, ` (${novoId().slice(0, 4)})`);
}

/** Regras de uma carreira modelo: valores de exemplo que o usuário troca (a tela avisa). */
export function regrasModelo(mesPosicao) {
  return {
    eixos: [{ nome: 'Nível', rotulos: ['I', 'II', 'III'] }, { nome: 'Grau', rotulos: ['A', 'B', 'C'] }],
    versoes: [{
      inicio_vigencia: '2000-01', referencia_valores: mesPosicao, carga_horaria: null, modo: 'gerador',
      gerador: { valor_base: '1000.00', pct_eixo1: { constante: '5' }, pct_eixo2: { constante: '2' } },
    }],
    trilhas: [], nao_acumulacao: [], parcelas: [],
  };
}

export function carreiraNova(nome, mesPosicao) {
  return {
    id: novoId(), nome,
    base: { colunas: COLUNAS_BASE_JSON.slice(), linhas: [] },
    cenarios: [{ id: 'atual', nome: 'Cenário atual', papel: 'atual', regras: regrasModelo(mesPosicao) }],
  };
}

/**
 * Carreira nova com as regras do cenário atual de `origem` (CA-8): estrutura, tabelas (por carga e hora-aula), trilhas, parcelas,
 * versões, estágio, VPNI, eventos, cargos e suspensões. Não leva a base de servidores, a de inativos, as propostas nem quem entra
 * e quem sai (ingressos, aposentadorias e cotas). Nada é compartilhado com a origem.
 */
export function carreiraCopiada(origem, nome) {
  const atual = origem.cenarios.find((c) => c.papel === 'atual');
  const regras = copia(atual.regras);
  for (const t of regras.trilhas) delete t.cota;
  const nova = carreiraNova(nome);
  nova.cenarios = [{ id: 'atual', nome: atual.nome, papel: 'atual', regras }];
  for (const k of ['cargas_horarias', 'unidade_valor', 'horas_aula_mes']) if (Object.hasOwn(origem, k)) nova[k] = copia(origem[k]);
  if (Object.hasOwn(origem, 'suspensoes')) {
    // uma suspensão pode citar trilha que só existe numa proposta: a citação sai; sem nenhuma trilha e sem estágio, a suspensão também
    const ids = new Set(regras.trilhas.map((t) => t.id));
    nova.suspensoes = copia(origem.suspensoes)
      .map((s) => (Array.isArray(s.trilhas) ? { ...s, trilhas: s.trilhas.filter((id) => ids.has(id)) } : s))
      .filter((s) => !Array.isArray(s.trilhas) || s.trilhas.length > 0);
  }
  // Parcela só de algumas coortes: as coortes (só os grupos, sem ingressos nem aposentadorias) vão junto, senão a parcela não
  // alcançaria ninguém na cópia.
  const coortes = origem.movimentacao?.coortes ?? [];
  if (coortes.length && regras.parcelas.some((p) => p.aplica_coortes?.length)) {
    nova.movimentacao = { coortes: copia(coortes), aposentadorias: null, ingressos: null };
  }
  return nova;
}

/**
 * Notas do estudo que recebeu uma carreira copiada do modelo, com a linha "a conferir": é ela que liga o aviso do Excel e do
 * PowerPoint (`avisoAConferir`), e a cópia não leva as notas do modelo. Devolve null se a linha não couber e o aviso não estiver lá.
 */
export function notasComAConferir(notas, nomeDaCarreira) {
  const atual = String(notas ?? '');
  const nova = `${atual ? `${atual.trimEnd()}\n` : ''}Carreira "${nomeDaCarreira}" copiada do modelo de Taubaté: regras a conferir.`;
  if (nova.length <= LIMITES.notas) return nova;
  return /a conferir/i.test(atual) ? atual : null;
}

/** Estudo novo válido: uma carreira modelo, sem base, padrões do modelo de parâmetros. */
export function estudoNovo({ nome, tipoDados, mesPosicao, nomeCarreira = 'Carreira 1', agora = new Date() }) {
  return {
    formato: FORMATO,
    versao_formato: VERSAO_FORMATO,
    versao_especificacao: VERSAO_ESPECIFICACAO,
    exportado_em: agora.toISOString(),
    tipo_dados: tipoDados,
    estudo: {
      nome, mes_posicao: mesPosicao, exercicios: 3, revisoes_gerais: [], encargos_patronais: '20', taxa_saida_anual: '0',
      tolerancia_conferencia: '0.01',
      decimo_terceiro: { ativo: true, mes_primeira_parcela: null, pct_primeira_parcela: '50' },
      ferias_terco: { ativo: true, distribuicao: 'uniforme', meses: [] },
      encargos_incidem: { decimo_terceiro: true, terco_ferias: false },
      fixa_integra_remuneracao: true, notas: '',
      protecao: { k_minimo: 3 },
    },
    carreiras: [carreiraNova(nomeCarreira, mesPosicao)],
  };
}

/**
 * Nova proposta a partir de um cenário da carreira (M8). Do atual: vigência no próximo janeiro e enquadramento na mesma
 * posição. De uma proposta: cópia com " (cópia)" no nome e a mesma vigência. Devolve o cenário ou null se já há o máximo.
 */
export function cenarioDuplicado(estudo, carreira, origemId) {
  const origem = carreira.cenarios.find((c) => c.id === origemId);
  if (!origem) return null;
  const propostas = carreira.cenarios.filter((c) => c.papel === 'proposta');
  if (propostas.length >= MAX_PROPOSTAS) return null;
  const nomes = carreira.cenarios.map((c) => c.nome);
  const novo = copia(origem);
  novo.id = `p${novoId()}`;
  novo.papel = 'proposta';
  if (origem.papel === 'atual') {
    novo.nome = nomeUnico(`Proposta ${propostas.length + 1}`, nomes);
    novo.inicio_vigencia = proximoJaneiro(estudo.estudo.mes_posicao);
    novo.enquadramento = { tipo: 'mesma_posicao' };
  } else {
    novo.nome = nomeUnico(`${origem.nome} (cópia)`, nomes);
  }
  return novo;
}

/** Tira de `rotulos` espaços e vazios; aceita vírgula, ponto e vírgula ou quebra de linha como separador. */
export function lerRotulos(texto) {
  return String(texto).split(/[\n,;]+/).map((t) => t.trim()).filter((t) => t !== '');
}

const redimensionar = (lista, n, preenchimento) => {
  const nova = lista.slice(0, n);
  while (nova.length < n) nova.push(typeof preenchimento === 'function' ? preenchimento(nova.length) : preenchimento);
  return nova;
};

/** Cargas horárias da carreira ([] = sem tabelas por carga, como na v1). */
export const cargasDaCarreira = (carreira) => (Array.isArray(carreira?.cargas_horarias) ? carreira.cargas_horarias : []);

/** Tabelas de uma versão: a lista `tabelas` (uma por carga horária, #14) ou a própria versão (forma da v1). */
export const tabelasDaVersaoUi = (versao) => (Array.isArray(versao.tabelas) ? versao.tabelas : [versao]);

/** Tabela de uma versão para a carga de índice `ci` (a versão da v1 tem uma só). */
export const tabelaDe = (versao, ci = 0) => {
  const lista = tabelasDaVersaoUi(versao);
  return lista[Math.max(0, Math.min(ci, lista.length - 1))];
};

/** Depois de mudar rótulos: ajusta tabelas digitadas e listas de percentuais ao novo tamanho dos eixos. */
export function ajustarRegras(regras) {
  const n1 = regras.eixos[0].rotulos.length;
  const n2 = regras.eixos[1].rotulos.length;
  for (const versao of regras.versoes) {
    for (const v of tabelasDaVersaoUi(versao)) {
      if (v.modo === 'digitada' && Array.isArray(v.valores)) {
        v.valores = redimensionar(v.valores.map((l) => (Array.isArray(l) ? redimensionar(l, n2, '') : redimensionar([], n2, ''))), n1,
          () => redimensionar([], n2, ''));
      } else if (v.modo === 'gerador' && v.gerador) {
        for (const [chave, n] of [['pct_eixo1', n1], ['pct_eixo2', n2]]) {
          const spec = v.gerador[chave];
          if (spec && Array.isArray(spec.lista)) spec.lista = redimensionar(spec.lista, Math.max(0, n - 1), '0');
        }
      }
    }
  }
  return regras;
}

/**
 * Define as cargas horárias da carreira (#14) e põe as tabelas de todas as versões de todos os cenários na forma certa:
 * sem cargas, a forma da v1 (uma tabela na própria versão, `carga_horaria` nulo); com cargas, `tabelas` com uma tabela por carga
 * (a tabela de uma carga nova começa como cópia da primeira existente). Tira as horas-aula das cargas que saíram.
 */
export function definirCargas(carreira, cargas) {
  const lista = cargas.slice();
  if (lista.length === 0) {
    delete carreira.cargas_horarias;
    delete carreira.unidade_valor;
    delete carreira.horas_aula_mes;
  } else {
    carreira.cargas_horarias = lista;
    if (Array.isArray(carreira.horas_aula_mes)) {
      carreira.horas_aula_mes = lista.map((h) => carreira.horas_aula_mes.find((x) => x.carga_horaria === h) ?? { carga_horaria: h, horas: '' });
    }
  }
  for (const cen of carreira.cenarios) {
    for (const v of cen.regras.versoes) {
      const antigas = tabelasDaVersaoUi(v).map((t) => copia({ ...t }));
      if (lista.length === 0) {
        if (Array.isArray(v.tabelas)) {
          const t = antigas[0];
          delete v.tabelas;
          v.carga_horaria = null;
          v.modo = t.modo;
          if (t.gerador) v.gerador = t.gerador;
          if (t.valores) v.valores = t.valores;
        }
        continue;
      }
      const molde = antigas[0];
      const porCarga = new Map(Array.isArray(v.tabelas) ? antigas.map((t) => [t.carga_horaria, t]) : []);
      const tabelas = lista.map((h) => {
        const t = porCarga.get(h) ?? copia({ modo: molde.modo, ...(molde.gerador ? { gerador: molde.gerador } : {}), ...(molde.valores ? { valores: molde.valores } : {}) });
        t.carga_horaria = h;
        return { carga_horaria: t.carga_horaria, modo: t.modo, ...(t.gerador ? { gerador: t.gerador } : {}), ...(t.valores ? { valores: t.valores } : {}) };
      });
      for (const k of ['carga_horaria', 'modo', 'gerador', 'valores']) delete v[k];
      v.tabelas = tabelas;
    }
  }
  return carreira;
}

/** Fator de conversão válido (CA-14.1): número maior que 0, até 3 inteiros e 6 casas, com vírgula ou ponto. */
export function fatorValido(texto) {
  const t = String(texto).trim().replace(',', '.');
  return /^\d{1,3}(\.\d{1,6})?$/.test(t) && Number(t) > 0;
}

const textoCentavosUi = (c) => `${Math.floor(c / 100)}.${String(c % 100).padStart(2, '0')}`;

/**
 * Tabela de outra carga a partir da tabela base e de um fator (CA-14.1): cada célula = valor da base × fator, arredondado
 * ao centavo (meio para cima), em aritmética exata. `matriz` em centavos; devolve as linhas de texto do formato ("4100.50").
 */
export function valoresPorFator(matriz, fator) {
  const [inteiro, frac = ''] = String(fator).trim().replace(',', '.').split('.');
  const escala = BigInt(`${inteiro}${frac.padEnd(6, '0')}`);
  return matriz.map((l) => l.map((c) => textoCentavosUi(Number(rdiv(BigInt(c) * escala, 1000000n)))));
}

/** Fatores (10^8 + P) de cada passo de um eixo do gerador, como no motor; `null` se a especificação não for montável aqui. */
function fatoresDoPasso(spec, rotulosOutro) {
  if (spec && Object.hasOwn(spec, 'constante')) { const f = E8 + BigInt(microPercentual(spec.constante)); return () => f; }
  if (spec && Array.isArray(spec.lista)) { const fs = spec.lista.map((x) => E8 + BigInt(microPercentual(x))); return (k) => fs[k]; }
  if (spec && Array.isArray(spec.faixas)) {
    const porPosicao = rotulosOutro.map((r) => {
      const f = spec.faixas.find((x) => rotulosOutro.indexOf(x.de) <= rotulosOutro.indexOf(r) && rotulosOutro.indexOf(r) <= rotulosOutro.indexOf(x.ate));
      return f ? E8 + BigInt(microPercentual(f.percentual)) : null;
    });
    return (_k, outro) => porPosicao[outro];
  }
  return null;
}

/**
 * Como `valoresPorFator`, mas a partir do valor EXATO da célula de origem (M1 do parecer de QA, CA-14.1): se a origem é
 * gerada por percentuais, o produto base x composição x fator é arredondado ao centavo uma só vez, sem passar pelo valor da
 * origem já arredondado; se é digitada, o valor exato é o digitado. `tabela`: JSON da tabela de origem; `eixos`: do cenário.
 * Devolve `null` se a origem não puder ser montada.
 */
export function valoresPorFatorExato(tabela, eixos, fator) {
  const [inteiro, frac = ''] = String(fator).trim().replace(',', '.').split('.');
  const escala = BigInt(`${inteiro}${frac.padEnd(6, '0')}`);
  const [rot1, rot2] = [eixos[0].rotulos, eixos[1].rotulos];
  try {
    if (tabela.modo !== 'gerador') {
      return tabela.valores.map((l) => l.map((v) => textoCentavosUi(Number(rdiv(centavosDeTexto(v) * escala, 1000000n)))));
    }
    const g = tabela.gerador;
    const f1 = fatoresDoPasso(g.pct_eixo1, rot2);
    const f2 = fatoresDoPasso(g.pct_eixo2, rot1);
    if (!f1 || !f2) return null;
    const base = centavosDeTexto(g.valor_base);
    const saida = [];
    let p1 = 1n;
    for (let i = 0; i < rot1.length; i++) {
      if (i > 0) p1 *= f1(i - 1, 0);
      let p2 = 1n;
      const linha = [];
      for (let j = 0; j < rot2.length; j++) {
        if (j > 0) p2 *= f2(j - 1, i);
        linha.push(textoCentavosUi(Number(rdiv(base * p1 * p2 * escala, pot10(8 * (i + j)) * 1000000n))));
      }
      saida.push(linha);
    }
    return saida;
  } catch {
    return null;
  }
}

/** Horas-aula por mês de uma carga ("" se ainda não informadas). */
export const horasAulaDaCarga = (carreira, carga) => carreira.horas_aula_mes?.find((x) => x.carga_horaria === carga)?.horas ?? '';

/** Estágio probatório novo (#11): 36 meses, efeito de +1 passo no eixo 2 e todas as trilhas "livres" (sem bloqueio). */
export function estagioNovo(regras) {
  return {
    duracao_meses: 36, atraso_efeito_meses: 0,
    efeito: { eixo: 2, passos: 1, taxa_exito: '100', regra_posicao_outro_eixo: 'manter' },
    trilhas: regras.trilhas.map((t) => ({ trilha: t.id, modo: 'livre' })),
  };
}

/** Mantém a lista de trilhas do estágio igual às trilhas do cenário (nova = "livre"; removida some). */
export function sincronizarEstagio(regras) {
  if (!regras.estagio) return regras;
  const ids = new Set(regras.trilhas.map((t) => t.id));
  const atuais = regras.estagio.trilhas.filter((t) => ids.has(t.trilha));
  for (const t of regras.trilhas) if (!atuais.some((x) => x.trilha === t.id)) atuais.push({ trilha: t.id, modo: 'livre' });
  regras.estagio.trilhas = regras.trilhas.map((t) => atuais.find((x) => x.trilha === t.id));
  return regras;
}

/** Ganho depois do topo novo (#12): a forma (somado ou composto) começa vazia de propósito; a lei da carreira decide. */
export const aposTopoNovo = () => ({ pct: '4', cada_meses: 48, max_vezes: 8, forma: '' });

/** Texto colado do Excel (tabulação ou ponto e vírgula entre colunas, quebra de linha entre linhas). */
export function lerColado(texto) {
  const linhas = String(texto).replace(/\r/g, '').split('\n');
  while (linhas.length && linhas[linhas.length - 1] === '') linhas.pop();
  return linhas.map((l) => l.split(l.includes('\t') ? '\t' : ';').map((c) => c.trim()));
}

/** Tabela resultante de uma versão: { ok: true, matriz: centavos[n1][n2] } | { ok: false, mensagem }. */
export function tabelaDaVersao(versao, eixos) {
  try {
    return { ok: true, matriz: gerarTabela(versao, eixos) };
  } catch (e) {
    return { ok: false, mensagem: e?.erros?.[0]?.mensagem ?? 'Não foi possível montar a tabela com os dados atuais.' };
  }
}

/**
 * Compara a tabela calculada com a publicada (texto de células, mesmas dimensões), com a tolerância em centavos.
 * Retorna { celulas: [{i, j, gerado, publicado, diferenca, dentro}], fora, invalidas }.
 */
export function compararComPublicada(matriz, publicada, toleranciaCentavos) {
  const celulas = [];
  let fora = 0;
  let invalidas = 0;
  for (let i = 0; i < matriz.length; i++) {
    for (let j = 0; j < matriz[i].length; j++) {
      const bruto = campoParaDecimal(publicada[i]?.[j] ?? '');
      if (!dinheiroValido(bruto)) {
        invalidas++;
        celulas.push({ i, j, gerado: matriz[i][j], publicado: null, diferenca: null, dentro: false });
        continue;
      }
      const pub = Number(centavosDeTexto(bruto));
      const dif = matriz[i][j] - pub;
      const dentro = Math.abs(dif) <= toleranciaCentavos;
      if (!dentro) fora++;
      celulas.push({ i, j, gerado: matriz[i][j], publicado: pub, diferenca: dif, dentro });
    }
  }
  return { celulas, fora, invalidas };
}

/** Converte a matriz em centavos para a lista de linhas de texto do formato ("2135.64"). */
export function matrizParaValores(matriz) {
  return matriz.map((l) => l.map((c) => `${Math.floor(c / 100)}.${String(c % 100).padStart(2, '0')}`));
}

/** Limites da etapa 3 na interface (o motor da etapa 3 usa os mesmos: regras-calculo-v2, seções 8, 9 e 11). */
export const MAX_TRILHAS = 6;
export const MAX_SUSPENSOES = 3;
export const MAX_FAIXAS_ADE = 20;
/** Formato do id da trilha (nome da coluna `meses_cumpridos_<id>` da planilha): 1 a 20 caracteres a-z, 0-9 e _. */
export const ID_TRILHA_RE = /^[a-z0-9_]{1,20}$/;
/** Tipos de aumento que podem absorver a VPNI (seção 10.1), na ordem da tela. */
export const TIPOS_ABSORCAO = Object.freeze(['movimento', 'tabela_nova', 'enquadramento', 'revisao_geral']);
/** Modelos prontos da VPNI (seção 10.1): TJMT absorve todos menos a revisão geral; MG não absorve nenhum. */
export const MODELOS_VPNI = Object.freeze({ tjmt: ['movimento', 'tabela_nova', 'enquadramento'], mg: [] });

/** Próximo id de trilha ("t1", "t2"...), único no cenário. */
export function idTrilha(regras) {
  const usados = new Set(regras.trilhas.map((t) => t.id));
  for (let i = 1; i < 100; i++) if (!usados.has(`t${i}`)) return `t${i}`;
  return `t${novoId().slice(0, 4)}`;
}

export function trilhaNova(regras, eixo) {
  return {
    id: idTrilha(regras), eixo, passos: 1, intersticio_meses: 12, taxa_exito: '100', atraso_efeito_meses: 0,
    regra_posicao_outro_eixo: 'manter',
  };
}

/**
 * Troca o id de uma trilha em todos os cenários da carreira que a têm (o id liga os contadores da proposta aos do atual) e nas
 * listas que a citam: não acumulação, estágio e suspensões da contagem. Não valida o formato (o validador mostra o motivo).
 */
export function renomearTrilha(carreira, antigo, novo) {
  const troca = (lista) => lista.map((x) => (x === antigo ? novo : x));
  for (const cen of carreira.cenarios) {
    const r = cen.regras;
    const t = r.trilhas.find((x) => x.id === antigo);
    if (!t) continue;
    t.id = novo;
    r.nao_acumulacao = troca(r.nao_acumulacao);
    for (const e of r.estagio?.trilhas ?? []) if (e.trilha === antigo) e.trilha = novo;
    for (const ev of r.eventos ?? []) if (Array.isArray(ev.trilhas)) ev.trilhas = troca(ev.trilhas);
  }
  for (const s of carreira.suspensoes ?? []) if (Array.isArray(s.trilhas)) s.trilhas = troca(s.trilhas);
  return carreira;
}

/** Ids de todas as trilhas da carreira, em qualquer cenário (para escolher as trilhas de uma suspensão). */
export function idsDeTrilhasDaCarreira(carreira) {
  const ids = [];
  for (const cen of carreira.cenarios) for (const t of cen.regras.trilhas) if (!ids.includes(t.id)) ids.push(t.id);
  return ids;
}

/**
 * Parcela ADE por faixas de avaliações (#21). Os campos sem padrão na lei começam vazios de propósito: mês da avaliação,
 * faixas e `pct_do_maximo` (a lei chama a tabela de "valor máximo"; o usuário decide quanto dela vira valor pago).
 */
export const parcelaAdeNova = () => ({
  nome: 'Adicional de desempenho', tipo: 'faixas_avaliacoes', integra_remuneracao: true,
  faixas: [{ avaliacoes_minimas: '', pct: '' }], mes_avaliacao: '', taxa_satisfatoria: '100', exige_ultima_satisfatoria: true, pct_do_maximo: '',
});

/** Faixas do ADE de Minas Gerais: Anexo I do Decreto 44.503/2007, igual ao Anexo da Lei 16.676/2007 (docs/pesquisa/relatorios/mg.md, seção 6, item 1). */
export const FAIXAS_ADE_MG = Object.freeze([[3, '6'], [5, '10'], [10, '20'], [15, '30'], [20, '40'], [25, '50'], [30, '60'], [35, '70']]);

/**
 * Modelo pronto do ADE de MG (Lei 14.693/2003 e Decreto 44.503/2007): faixas da tabela, avaliação em outubro (1º de outubro),
 * última avaliação satisfatória exigida e teto de 90% com as parcelas por tempo que existirem. O percentual do valor máximo
 * continua vazio: é obrigatório e depende das notas da carreira (use `pctDoMaximoPelasNotas`).
 */
export function parcelaAdeMg(regras) {
  const p = parcelaAdeNova();
  p.nome = 'ADE';
  p.faixas = FAIXAS_ADE_MG.map(([n, pct]) => ({ avaliacoes_minimas: n, pct }));
  p.mes_avaliacao = 10;
  p.exige_ultima_satisfatoria = true;
  const tempos = regras.parcelas.filter((x) => x.tipo === 'tempo').map((x) => x.nome);
  if (tempos.length) p.teto_conjunto = { com_parcelas: tempos, pct_max: '90' };
  return p;
}

/**
 * Percentual do valor máximo pelas notas médias (Decreto 44.503/2007, Anexo II): 0,3 × institucional + 0,7 × individual, notas de 0
 * a 100 (vírgula ou ponto, até 2 casas). Devolve o texto do percentual ("87") ou `null` se alguma nota for inválida.
 */
export function pctDoMaximoPelasNotas(institucional, individual) {
  const cent = (t) => {
    const x = String(t).trim().replace(',', '.');
    if (!/^\d{1,3}(\.\d{1,2})?$/.test(x) || Number(x) > 100) return null;
    const [i, f = ''] = x.split('.');
    return Number(i) * 100 + Number(`${f}00`.slice(0, 2));
  };
  const a = cent(institucional);
  const b = cent(individual);
  if (a === null || b === null) return null;
  const milesimos = 3 * a + 7 * b; // (3a + 7b) / 10 centésimos de ponto = milésimos de ponto (×10 / 1000)
  const inteiro = Math.floor(milesimos / 1000);
  const frac = String(milesimos % 1000).padStart(3, '0').replace(/0+$/, '');
  return frac ? `${inteiro}.${frac}` : String(inteiro);
}

/** VPNI nova (#23): quais aumentos absorvem fica vazio (`null`) até o usuário escolher; lista vazia é uma escolha válida. */
export const vpniNova = () => ({ tipos_que_absorvem: null, absorcao_pct: '100', integra_remuneracao: true });

/** Modelo da VPNI que a lista de tipos e a absorção representam: 'tjmt' | 'mg' | 'personalizado' | '' (ainda não escolhido). */
export function modeloDaVpni(v) {
  if (!Array.isArray(v.tipos_que_absorvem)) return '';
  const mesmo = (a, b) => a.length === b.length && a.every((x) => b.includes(x));
  if (v.absorcao_pct === '100' && mesmo(v.tipos_que_absorvem, MODELOS_VPNI.tjmt)) return 'tjmt';
  if (v.tipos_que_absorvem.length === 0) return 'mg';
  return 'personalizado';
}

/** Suspensão da contagem nova (#24). Nome, duração e percentual de servidores são premissas do usuário: começam vazios. */
export const suspensaoNova = (mesPosicao) => ({
  nome: '', inicio: somarMeses(mesPosicao, 1), meses: '', pct_servidores: '', trilhas: 'todas', efeito: 'congela', inclui_estagio: false,
});

/** Tira de `obj` os campos de data de uma janela (#25) que ficaram vazios. */
export function limparJanela(obj) {
  for (const k of ['desde', 'ate']) if (obj[k] === '' || obj[k] === undefined) delete obj[k];
  return obj;
}

/** Versão nova a partir de outra: mesmo conteúdo, início 12 meses depois da última versão. */
export function versaoDuplicada(regras, origem) {
  const v = copia(origem);
  const ultimo = regras.versoes.map((x) => x.inicio_vigencia).filter(mesValido).sort().pop();
  v.inicio_vigencia = ultimo ? somarMeses(ultimo, 12) : origem.inicio_vigencia;
  return v;
}

/** Id de cenário/carreira usado nos elementos da tela. */
export const rotuloPosicao = (eixo1, eixo2) => `${eixo1}-${eixo2}`;

// ----------------------------------------------------------------------------- etapa 4 (#28, #29, #30)

/** Limites da etapa 4 (regras-calculo-v2-carreira, seções 14.1, 15.1 e 16.1). */
export const MAX_EVENTOS = 10;
export const MAX_CARGOS = 50;
export const MAX_FAIXAS_SALTO = 10;
export const MAX_ITENS_PARCELAMENTO = 10;
/** Código de cargo (seção 16.1): começa com letra ou número; de 1 a 20 caracteres. */
export const CODIGO_CARGO_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,19}$/;

/** Saltos por tempo (14.1): o eixo e os tempos começam vazios (são dados da lei da carreira). */
export const saltosNovo = () => ({ eixo: '', faixas: [{ tempo_minimo_meses: '', passos: '' }] });
/** Parcelamento do ganho (14.1): primeiro item em 0 meses e último em 100%; o restante o usuário informa. */
export const parcelamentoNovo = () => [{ meses_apos_vigencia: 0, pct_acumulado: '' }, { meses_apos_vigencia: '', pct_acumulado: '100' }];

/** Evento novo (15.1), no mês seguinte ao da posição; sem parcelas escolhidas na incorporação (o usuário escolhe). */
export const eventoNovo = (mesPosicao, tipo) => (tipo === 'incorporacao'
  ? { mes: somarMeses(mesPosicao, 1), tipo, parcelas: [] }
  : { mes: somarMeses(mesPosicao, 1), tipo: 'reinicio_contagem', trilhas: 'todas' });

/** Cargo novo (16.1): código e nome vazios; a posição de ingresso o usuário escolhe. */
export const cargoNovo = () => ({ codigo: '', nome: '', posicao_eixo1: '', posicao_eixo2: '' });

/** Parcelas que podem ser incorporadas (15.1): por titulação ou por tempo, não por faixas de avaliações. */
export const parcelasIncorporaveis = (regras) => regras.parcelas.filter((x) => x.tipo === 'titulacao' || x.tipo === 'tempo');

// ----------------------------------------------------------------------------- etapa 6: quem entra e quem sai (#22, #16, #20)
// Formato: docs/dados/regras-calculo-v2-populacao-fiscal.md, seções 3, 4.1, 5.1 e 7.1, e regras-calculo-v2-carreira.md, seção 20.1.
// `carreiras[].movimentacao` = { coortes, aposentadorias, ingressos }, na carreira (igual nos dois cenários); a cota fica em
// `regras.trilhas[].cota`, no cenário. Bloco desligado = ausente: um estudo que não usa nada disso fica sem nenhum campo novo.

export const MAX_COORTES = 12;
export const MAX_GRUPOS_INGRESSO = 5;
export const MAX_PLANO_INGRESSOS = 360;
export const MAX_INDICE_SEM_PARIDADE = 60;
export const MAX_VALORES_COTA = 30;
export const CODIGO_COORTE_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,11}$/;
/** Código da coorte implícita de uma carreira sem coortes cadastradas (regras de população, seção 3). */
export const COORTE_UNICA = 'UNICA';

export const coorteNova = () => ({ codigo: '', nome: '', ingresso_de: null, ingresso_ate: null });
/** Datas de ingresso são opcionais: campo vazio fica `null`, como no contrato do motor (seção 19.1). */
export const grupoIngressoNovo = (codigo, percentual) => ({ codigo, percentual, posicao_eixo1: '', posicao_eixo2: '', titulacao: null, valor_parcela_fixa: '0', posicao_proposta_eixo1: null, posicao_proposta_eixo2: null });
export const ingressosNovo = () => ({ ativo: true, plano: [], reposicao: { pct: '0', motivos: 'ambos', atraso_meses: 0 }, grupos: [grupoIngressoNovo('G1', '100')] });
/** Paridade começa sem valor: não existe padrão (decisão do estudo; seção 4.1). */
export const regraAposentadoriaNova = () => ({ adesao_anual_pct: '100', paridade: null, percentual_provento: '100' });
export const aposentadoriaNova = () => ({ ativa: true, regime: 'rpps', atraso_concessao_meses: 0, ingressantes_meses: null, por_coorte: { [COORTE_UNICA]: regraAposentadoriaNova() } });
/** Cota de vagas de uma trilha: janela e modo sem padrão (lei ou prática do órgão); o item sem exercício vale para os demais. */
export const cotaNova = () => ({ ativa: true, janela_mes: '', modo: '', valores: [{ exercicio: null, valor: '' }], escopo: 'carreira', acumula_sobra: false });

/** Bloco `movimentacao` da carreira, criado só quando algo é cadastrado. */
export const movimentacaoDe = (carreira) => (carreira.movimentacao ??= { coortes: [], aposentadorias: null, ingressos: null });
/** Tira o bloco `movimentacao` quando nada mais está cadastrado (o estudo antigo continua sem campo novo). */
export function limparMovimentacao(carreira) {
  const m = carreira.movimentacao;
  if (m && !(m.coortes ?? []).length && !m.aposentadorias && !m.ingressos) delete carreira.movimentacao;
}
/** Códigos das coortes (ou a coorte implícita). */
export const codigosDeCoorte = (carreira) => {
  const l = (carreira.movimentacao?.coortes ?? []).map((c) => c.codigo).filter((c) => c !== '');
  return l.length ? l : [COORTE_UNICA];
};
/** Regra da coorte `cod` só se for propriedade própria (`constructor`, `__proto__` e `prototype` não leem o protótipo). */
export const regraDeCoorte = (por, cod) => (por && Object.hasOwn(por, cod) ? por[cod] : undefined);
/** Grava a propriedade `cod` sem passar pelo setter de `__proto__`. */
export function definirRegra(por, cod, valor) {
  Object.defineProperty(por, cod, { value: valor, enumerable: true, writable: true, configurable: true });
  return valor;
}
/** Mantém `aposentadorias.por_coorte` com uma regra para cada coorte (novas começam sem paridade) e sem as de coortes que saíram. */
export function sincronizarPorCoorte(carreira) {
  const ap = carreira.movimentacao?.aposentadorias;
  if (!ap) return;
  const codigos = codigosDeCoorte(carreira);
  const novo = {};
  for (const c of codigos) definirRegra(novo, c, regraDeCoorte(ap.por_coorte, c) ?? regraAposentadoriaNova());
  ap.por_coorte = novo;
}
/** O estudo tem alguma regra de aposentadoria sem paridade (pede o índice dos benefícios, bloco `estudo.inativos`)? */
export const temSemParidade = (carreira) => Object.values(carreira.movimentacao?.aposentadorias?.por_coorte ?? {}).some((x) => x.paridade === false);
/** Bloco `estudo.inativos` com os padrões da seção 6.1; só o índice é editado na tela Carreiras (o restante é da etapa do #15). */
export const inativosPadrao = () => ({ ativo: false, modo: 'somar', indice_sem_paridade: [], taxa_extincao_anual: '0', encargos_pct: '0' });
