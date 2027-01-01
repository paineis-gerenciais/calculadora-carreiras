// Memória de Cálculo: dados puros para o painel, o Excel e o documento (etapa 1A, PR 2; ADR 0003, seções 5, 8 e 9;
// docs/dados/memoria-calculo.md). Sem DOM. Os números vêm do Resultado do motor, de `motor/memoria.js` e do rastreio
// (`rastrearLinhas`): nada é recalculado aqui, só somado e escrito. Toda soma de partes é conferida contra o valor de cima.
import { COMPONENTES, VERSAO_ESPECIFICACAO } from '../motor/constantes.js';
import { NOTA_SOMA_COM_OMITIDOS, avisoGrupoJuntado, avisoValorOmitido, kDoEstudo, protegerGrupos, rotuloGruposPequenos } from '../motor/protecao.js';
import { relativo } from '../motor/agregacoes.js';
import { amostraAutomatica, conferirArvore, contaComValores, exatoDoNo, formatarValor, montarCamadas, textoDelta, textoSomaExata } from '../motor/memoria.js';
import { CATALOGO } from '../motor/memoria/catalogo.js';
import { formatarFracao } from '../motor/numero.js';
import { avisoInativosPequenos, pessoasAposentadas } from './inativos-pequenos.js';
import { percentual } from '../ui/formatar.js';

/** Valor de um termo da memória em centavos, como fração exata `[num, den]` (BigInt): `centavos` é inteiro; `fracao` está em reais. */
function centavosExatos(valor) {
  if (valor?.u === 'centavos') return [BigInt(valor.v), 1n];
  if (valor?.u === 'fracao') return [BigInt(valor.num) * 100n, BigInt(valor.den)];
  throw new TypeError(`valor de posição sem unidade conhecida: ${valor?.u}`);
}
/** Arredonda num/den (den > 0) ao inteiro mais próximo, meio para cima (para longe do zero), como o motor. */
function arredondarMeioParaCima(num, den) {
  const neg = num < 0n;
  const a = neg ? -num : num;
  const q = (2n * a + den) / (2n * den);
  return neg ? -q : q;
}

export const VERSAO_APP = '2.1.0';
export { VERSAO_ESPECIFICACAO };
export const NOME_MEMORIA = 'Memória de Cálculo';
export const LIMITE_MARCADAS = 20;
export const LIMITE_CONTAS_DOCUMENTO = 60;
export const LIMITE_LINHAS_PAINEL = 50;
export const avisoGrupoPequeno = (k) => `Grupo pequeno (menos de ${k} pessoas): a conta mostra a situação de poucas pessoas; confirme antes de compartilhar`;
export const FRASE_USO = 'Estimativa de apoio à decisão; não é peça oficial; a validação jurídica é do órgão.';

const K = COMPONENTES.length;
export const COMP_SOMAVEIS = COMPONENTES.filter((c) => c !== 'total');
/** "Vencimentos e vantagens" da tela de projeção: soma dos componentes vencimento e parcelas (não é componente do motor). */
export const COMP_VANTAGENS = 'vencimento_parcelas';
export const NOMES_COMP = Object.freeze({
  vencimento: 'Vencimentos', parcelas: 'Parcelas', decimo_terceiro: '13º salário', terco_ferias: '1/3 de férias', encargos: 'Encargos', total: 'Total',
  [COMP_VANTAGENS]: 'Vencimentos e vantagens',
});
export const nomeComp = (c) => NOMES_COMP[c] ?? String(c);
const PARTES_COMP = Object.freeze({ [COMP_VANTAGENS]: ['vencimento', 'parcelas'] });
/** Componentes do motor que formam um componente do endereço (um só, salvo "Vencimentos e vantagens"). */
const compsDe = (c) => PARTES_COMP[c] ?? [c];
const SUJEITO_COMP = Object.freeze({
  vencimento: ['Os vencimentos', 'são'], parcelas: ['As parcelas', 'são'], decimo_terceiro: ['O 13º salário', 'é'], terco_ferias: ['O 1/3 de férias', 'é'],
  encargos: ['Os encargos', 'são'], [COMP_VANTAGENS]: ['Os vencimentos e vantagens', 'são'],
});
/** Nome do estudo para título e cabeçalho: o nome dado pelo usuário, com "Dados fictícios" uma vez só (nunca repetido se o nome já o traz). */
export function rotuloEstudo(nome, ficticio) {
  const n = String(nome ?? '').trim();
  return ficticio && !/dados fict[ií]cios/i.test(n) ? `${n} · Dados fictícios` : n;
}
const MESES_ABREV = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
/** "2027-05" -> "mai/2027" (datas no formato brasileiro nas telas e no documento; as planilhas guardam "AAAA-MM"). */
export const mesBr = (m) => {
  const x = /^(\d{4})-(\d{2})$/.exec(String(m ?? ''));
  return x && Number(x[2]) >= 1 && Number(x[2]) <= 12 ? `${MESES_ABREV[Number(x[2]) - 1]}/${x[1]}` : String(m ?? '');
};
const PAPEL_COMP = Object.freeze({ vencimento: 'VEN', parcelas: 'PAR', decimo_terceiro: 'D13', terco_ferias: 'FER', encargos: 'ENC' });

// ------------------------------------------------------------------------------------------- formatação

const milhar = (i) => i.replace(/\B(?=(\d{3})+(?!\d))/g, '.');

/** Centavos inteiros -> "12.850,20" (sem R$), com "−" para negativo. */
export function centavosTexto(c) {
  const neg = c < 0;
  const a = Math.abs(c);
  return `${neg ? '−' : ''}${milhar(String(Math.floor(a / 100)))},${String(a % 100).padStart(2, '0')}`;
}
export const reaisTexto = (c) => `${c < 0 ? '−' : ''}R$ ${centavosTexto(Math.abs(c))}`;

/** Diferença de arredondamento δ (reais, 4 casas, com sinal) entre o valor em centavos e a fração exata em reais. */
export function deltaTexto(centavos, fr) {
  const num = BigInt(fr.num);
  const den = BigInt(fr.den);
  const d = BigInt(centavos) * den - 100n * num; // unidades de 1/(100 x den) reais
  const t = formatarFracao(d < 0n ? -d : d, 100n * den, 4);
  const [i, f] = t.split('.');
  const nulo = /^0+$/.test(i + f);
  return `${nulo ? '' : d < 0n ? '−' : '+'}${milhar(i)},${f}`;
}

/** δ em reais como número (6 casas), para a planilha. */
export function deltaNumero(centavos, fr) {
  const den = BigInt(fr.den);
  const d = BigInt(centavos) * den - 100n * BigInt(fr.num);
  return Number(formatarFracao(d, 100n * den, 6));
}

// ------------------------------------------------------------------------------------------- fonte

/**
 * Fonte de dados do painel e do relatório. `res`: Resultado; `estudo`: o estudo (nomes, base); `detalhes`: Map
 * "carreiraId|cenarioId" -> `linhas` (quando o resultado não guardou as linhas: detalhe por carreira).
 */
export function criarFonte(res, estudo = null, detalhes = new Map()) {
  const porId = new Map(res.carreiras.map((c, i) => [c.id, { carr: c, i }]));
  const cenDe = (carrId, cenId) => porId.get(carrId)?.carr.cenarios.find((c) => c.id === cenId) ?? null;
  const linhasDe = (carrId, cenId) => {
    const c = cenDe(carrId, cenId);
    return c ? (c.linhas ?? detalhes.get(`${carrId}|${cenId}`) ?? null) : null;
  };
  /** δ das linhas (nanoreal, mesma indexação de `linhas.valores`): do resultado com δ ou do detalhe por carreira com δ. */
  const deltaDetalhes = new Map();
  const deltaLinhasDe = (carrId, cenId) => cenDe(carrId, cenId)?.delta?.linhas ?? deltaDetalhes.get(`${carrId}|${cenId}`) ?? null;
  return { k: kDoEstudo(estudo), res, estudo, detalhes, deltaDetalhes, deltaLinhasDe, porId, cenDe, linhasDe, rastros: new Map(), conferencias: new Map() };
}

/** Cópia rasa do resultado com as linhas do detalhe no lugar das que faltam (para `montarCamadas` e `amostraAutomatica`). */
export function resultadoComLinhas(f) {
  return {
    ...f.res,
    carreiras: f.res.carreiras.map((c) => ({
      ...c,
      cenarios: c.cenarios.map((cen) => ({
        ...cen, linhas: cen.linhas ?? f.detalhes.get(`${c.id}|${cen.id}`) ?? null,
        delta: cen.delta ? { ...cen.delta, linhas: f.deltaLinhasDe(c.id, cen.id) } : cen.delta,
      })),
    })),
  };
}

const PREFIXOS_SINTETICOS = ['ING-', 'APOS-ING-', 'APOS-'];
/** Linha sintética (ingressantes projetados ou aposentados gerados): não é pessoa da base e não tem conta rastreável. */
export function linhaSintetica(lin, l) {
  if ((lin.projetadas ?? []).includes(l)) return true;
  const c = String(lin.codigos?.[l] ?? '');
  return PREFIXOS_SINTETICOS.some((p) => c.startsWith(p));
}

/**
 * Amostra automática só com linhas da base (D1 do QA da etapa 6): as linhas sintéticas (`ING-`, `APOS-ING-`, `APOS-`) valem 0 na
 * escolha e, se ainda assim aparecerem, são retiradas do resultado. Mesmos parâmetros de `amostraAutomatica`.
 */
export function amostraDaBase(resultado, opcoes = {}) {
  const zerar = (lin) => {
    if (!lin) return lin;
    const sint = new Set();
    for (let l = 0; l < lin.n; l++) if (linhaSintetica(lin, l)) sint.add(l);
    if (sint.size === 0) return lin;
    const porLinha = lin.exercicios * lin.componentes;
    return { ...lin, valores: new Proxy(lin.valores, { get: (alvo, chave) => (typeof chave === 'string' && /^\d+$/.test(chave) && sint.has(Math.floor(Number(chave) / porLinha)) ? 0 : alvo[chave]) }) };
  };
  const copia = { ...resultado, carreiras: resultado.carreiras.map((c) => ({ ...c, cenarios: c.cenarios.map((cen) => ({ ...cen, linhas: zerar(cen.linhas) })) })) };
  const a = amostraAutomatica(copia, opcoes);
  const sinteticaDe = (carreiraId, linha) => {
    const c = resultado.carreiras.find((x) => x.id === carreiraId);
    const lin = c?.cenarios.find((x) => x.papel === 'atual')?.linhas;
    return lin ? linhaSintetica(lin, linha) : false;
  };
  return { ...a, linhas: a.linhas.filter((x) => !sinteticaDe(x.carreiraId, x.linha)) };
}

/** Quais (carreira, cenário) ainda não têm `linhas`: o detalhe por carreira precisa ser pedido ao motor. */
export function linhasFaltando(f) {
  const l = [];
  for (const c of f.res.carreiras) for (const cen of c.cenarios) if (!f.linhasDe(c.id, cen.id)) l.push({ carreiraId: c.id, cenarioId: cen.id });
  return l;
}

const carreirasDoAlvo = (f, a) => (a.carr ? [a.carr] : (a.carrs ?? f.res.carreiras.map((c) => c.id)));
const idxExercicio = (f, ano) => f.res.exercicios.findIndex((e) => e.ano === ano);
const baseIdDe = (f, carrId, linha, cenId) => {
  const { i, carr } = f.porId.get(carrId);
  return `${i}/${linha}/${carr.cenarios.findIndex((c) => c.id === cenId)}`;
};

/** Código da linha (da base) e número de pessoas (Q), sem nenhum outro dado da linha. */
export function infoLinha(f, carrId, linha) {
  const lin = f.linhasDe(carrId, f.res.carreiras.find((c) => c.id === carrId).cenarios[0].id);
  const car = f.estudo?.carreiras.find((c) => c.id === carrId);
  let q = null;
  if (car) {
    const iq = car.base.colunas.indexOf('quantidade');
    const v = iq < 0 ? 1 : car.base.linhas[linha]?.[iq];
    q = v === null || v === undefined || v === '' ? 1 : Number(v);
  }
  const codigo = lin?.codigos?.[linha] ?? car?.base.linhas[linha]?.[car.base.colunas.indexOf('codigo_registro')] ?? String(linha + 1);
  return { codigo: String(codigo), q };
}

/** Pessoas (Q) de cada linha da base da carreira (coluna `quantidade`; vazia vale 1). */
export function quantidadesDaBase(estudo, carrId) {
  const car = estudo?.carreiras.find((c) => c.id === carrId);
  if (!car) return [];
  const iq = car.base.colunas.indexOf('quantidade');
  return car.base.linhas.map((l) => (iq < 0 || l[iq] === null || l[iq] === undefined || l[iq] === '' ? 1 : Number(l[iq])));
}

/** A linha pode aparecer sozinha (escolha, conta escrita, amostra)? Só se tiver `k` pessoas ou mais (proteção de grupos pequenos). */
export function linhaPodeAparecer(f, carrId, linha) {
  const p = protegerGrupos(quantidadesDaBase(f.estudo, carrId), f.k);
  return p.nivelLinha && p.visiveis.includes(linha);
}

// ------------------------------------------------------------------------------------------- valores e divisões

/** Anos (índices dos exercícios) coberto pelo endereço: um exercício (`ex`), uma faixa (`exDe` a `exAte`) ou o horizonte (null). */
function faixaDe(f, a) {
  if (a.ex != null) { const e = idxExercicio(f, a.ex); return [e, e]; }
  if (a.exDe != null) return [idxExercicio(f, a.exDe), idxExercicio(f, a.exAte ?? a.exDe)];
  return null;
}
const exercicioDoMes = (f, mes) => {
  const i = f.res.meses.indexOf(mes);
  return f.res.exercicios.find((e) => i >= e.inicio && i <= e.fim)?.ano ?? null;
};

/**
 * Valor (centavos) de um endereço `{cen, ex, exDe, exAte, comp, carr, carrs, linha, mes, mesDe}`; `ex` é o ano (ou nulo = horizonte),
 * `exDe` e `exAte` uma faixa de anos (soma dos exercícios), `comp` um componente, "vencimento_parcelas" ou "total", `carr` uma carreira,
 * `carrs` um grupo de carreiras (agregado), `linha` o índice na base, `mes` "AAAA-MM" e `mesDe` o primeiro mês de uma janela até `mes`.
 * Linha + mês vêm do rastreio (retorna `null` enquanto ele não foi carregado).
 */
export function valorDe(f, a) {
  if (a.base === 'com_inativos') return valorDe(f, { ...a, base: undefined }) + valorDe(f, { ...a, base: 'inativos' });
  if (a.base === 'inativos') return valorInativos(f, a);
  const comp = a.comp ?? 'total';
  const partes = compsDe(comp);
  if (partes.length > 1) {
    let s = 0;
    for (const c of partes) {
      const v = valorDe(f, { ...a, comp: c });
      if (v === null) return null;
      s += v;
    }
    return s;
  }
  if (a.linha != null && a.mes) return valorMesLinha(f, a);
  const kc = COMPONENTES.indexOf(comp);
  const faixa = faixaDe(f, a);
  if (a.linha != null) {
    const lin = f.linhasDe(a.carr, a.cen);
    if (!lin) return null;
    let s = 0;
    for (let x = faixa ? faixa[0] : 0; x <= (faixa ? faixa[1] : lin.exercicios - 1); x++) s += lin.valores[(a.linha * lin.exercicios + x) * lin.componentes + kc];
    return s;
  }
  let de = 0;
  let ate = f.res.meses.length - 1;
  if (a.mes) { ate = f.res.meses.indexOf(a.mes); de = a.mesDe ? f.res.meses.indexOf(a.mesDe) : ate; }
  else if (faixa) { de = f.res.exercicios[faixa[0]].inicio; ate = f.res.exercicios[faixa[1]].fim; }
  let s = 0;
  for (const id of carreirasDoAlvo(f, a)) {
    const cen = f.cenDe(id, a.cen);
    if (!cen) continue;
    const serie = cen.mensal[comp];
    for (let i = de; i <= ate; i++) s += serie[i];
  }
  return s;
}

/** Nomes das partes dos inativos gerados e os componentes da série `inativosGerados.mensal` (regras de população, seção 19.5.1). */
export const COMP_INATIVOS = Object.freeze(['proventos', 'decimo_terceiro', 'encargos']);
export const NOME_INATIVOS = 'Inativos gerados (aposentadorias)';
export const NOME_INATIVOS_COM_BASE = 'Inativos e pensionistas';
export const NOME_INATIVOS_A_PARTE = 'Inativos e pensionistas (conta à parte)';
const NOME_COMP_INATIVOS = Object.freeze({ proventos: 'Proventos dos aposentados', decimo_terceiro: '13º dos aposentados', encargos: 'Encargos dos aposentados' });
/** O resultado está na conta à parte (`estudo.inativos.modo = a_parte`): os inativos não somam ao total dos ativos. */
/** Nome do bloco dos inativos: com base de inativos, "Inativos e pensionistas"; só com aposentadorias, "Inativos gerados". */
export const nomeInativos = (f) => (fonteAParte(f) ? NOME_INATIVOS_A_PARTE : f.res.carreiras.some((c) => c.cenarios.some((x) => x.inativosBase)) ? NOME_INATIVOS_COM_BASE : NOME_INATIVOS);
export const fonteAParte = (f) => f.res.inativos?.modo === 'a_parte';
/** O bloco dos inativos (base e aposentados gerados) existe em algum cenário? */
export const fonteTemBlocoInativos = (f) => f.res.carreiras.some((c) => c.cenarios.some((x) => x.inativos));
/** O resultado soma os inativos ao total (modo `somar`; a Memória mostra "Ativos" e "Inativos e pensionistas" como partes do total)? */
export const fonteTemInativos = (f) => !fonteAParte(f) && fonteTemBlocoInativos(f);

/**
 * Linhas do bloco dos inativos de um cenário: as da base (`INAT-<codigo_registro>`) e as dos aposentados gerados (`APOS-`), na mesma
 * ordem do motor (`motor/memoria.js`, `linhasDosInativos`). `null` se alguma das partes não trouxe as linhas.
 */
export function linhasDosInativos(cen) {
  const b = cen?.inativosBase ?? null;
  const g = cen?.inativosGerados ?? null;
  if ((b !== null && !b.linhas) || (g !== null && !g.linhas)) return null;
  if (b === null && g === null) return null;
  if (b === null) return g.linhas;
  if (g === null) return { ...b.linhas, codigos: b.linhas.codigos.map((c) => `INAT-${c}`) };
  const lb = b.linhas;
  const lg = g.linhas;
  const valores = new Float64Array(lb.valores.length + lg.valores.length);
  valores.set(lb.valores, 0);
  valores.set(lg.valores, lb.valores.length);
  const r = {
    n: lb.n + lg.n, codigos: [...lb.codigos.map((c) => `INAT-${c}`), ...lg.codigos], quantidades: [...lb.quantidades, ...lg.quantidades], componentes: 4,
    nomesComponentes: lb.nomesComponentes, exercicios: lb.exercicios, valores,
  };
  if (lg.origens) r.origens = [...lb.codigos.map(() => []), ...lg.origens];
  if (lg.projetadas) r.projetadas = lg.projetadas.map((i) => i + lb.n);
  return r;
}

/** Valor (centavos) da parte "inativos gerados": séries mensais de `inativosGerados.mensal` ou, na linha `APOS-`, o arranjo `linhas`. */
function valorInativos(f, a) {
  const comp = a.comp ?? 'total';
  if (a.linha != null) {
    const lin = linhasDosInativos(f.cenDe(a.carr, a.cen));
    if (!lin) return null;
    const kc = lin.nomesComponentes.indexOf(comp === 'total' ? 'total' : comp);
    const faixa = faixaDe(f, a);
    let s = 0;
    for (let x = faixa ? faixa[0] : 0; x <= (faixa ? faixa[1] : lin.exercicios - 1); x++) s += lin.valores[(a.linha * lin.exercicios + x) * lin.componentes + kc];
    return s;
  }
  let de = 0;
  let ate = f.res.meses.length - 1;
  const faixa = faixaDe(f, a);
  if (a.mes) { ate = f.res.meses.indexOf(a.mes); de = a.mesDe ? f.res.meses.indexOf(a.mesDe) : ate; }
  else if (faixa) { de = f.res.exercicios[faixa[0]].inicio; ate = f.res.exercicios[faixa[1]].fim; }
  let s = 0;
  for (const id of carreirasDoAlvo(f, a)) {
    const serie = f.cenDe(id, a.cen)?.inativos?.mensal?.[comp];
    if (serie) for (let i = de; i <= ate; i++) s += serie[i];
  }
  return s;
}

/** Campo de `detalharInativoLinha` de cada componente do endereço. */
const CAMPO_CONTA_INATIVO = { total: 'total', proventos: 'provento', decimo_terceiro: 'decimoTerceiro', encargos: 'encargos' };

/**
 * Conta escrita de uma linha da base de inativos (`INAT-<codigo_registro>`) num exercício, mês a mês, por `detalharInativoLinha` (as mesmas
 * funções do cálculo). Devolve `{codigo, q, protegida}` se a linha tem menos de `k` beneficiários (nada de conta nem de valor), `null` se a
 * linha não é da base, ou `{codigo, q, meses, soma, valor, fecha, cargaHoraria, ganhoPendente}`. A soma dos meses fecha com `valores`.
 */
export function contaDaLinhaInativos(f, { carr, cen, linha, ex }) {
  const lin = linhasDosInativos(f.cenDe(carr, cen));
  const codigo = lin?.codigos?.[linha];
  if (!codigo || !String(codigo).startsWith('INAT-')) return null;
  const q = lin.quantidades[linha];
  if (q < f.k) return { codigo, q, protegida: true };
  const e = idxExercicio(f, ex);
  const exo = f.res.exercicios[e];
  const mesesDoEx = f.res.meses.slice(exo.inicio, exo.fim + 1);
  // a conta vem do worker (ui/conta-inativos-cliente.js), só das linhas mostradas; sem ela, o painel pede (A7-2)
  const feita = f.contasInativos?.get(`${carr}|${linha}`);
  if (!feita) return { codigo, q, pendente: { tipo: 'contaInativo', carreiraId: carr, linhas: [linha] } };
  const det = { meses: feita.cenarios.find((x) => x.id === cen).meses.filter((m) => mesesDoEx.includes(m.mes)) };
  const soma = { total: 0, provento: 0, decimoTerceiro: 0, encargos: 0 };
  for (const m of det.meses) for (const c of Object.keys(soma)) soma[c] += m[c];
  const kv = lin.nomesComponentes.indexOf('total');
  const valor = lin.valores[(linha * lin.exercicios + e) * lin.componentes + kv];
  return {
    codigo, q, meses: det.meses, soma, valor, fecha: soma.total === valor, cargaHoraria: det.meses[0]?.cargaHoraria ?? null,
    ganhoPendente: Math.max(0, ...det.meses.map((m) => Number(m.ganhoPendente ?? 0))), // centavos por beneficiário (texto com 4 casas no motor)
  };
}

function valorMesLinha(f, a) {
  const r = f.rastros.get(`${a.carr}|${a.linha}`);
  if (!r) return null;
  const base = baseIdDe(f, a.carr, a.linha, a.cen);
  const comp = a.comp ?? 'total';
  if (comp === 'total') return r.nos.get(`${base}/${a.mes}`)?.valor.v ?? null;
  const { id } = noDoMes(r.nos, base, a.mes);
  return r.nos.get(`${id}/${PAPEL_COMP[comp]}`)?.valor.v ?? null;
}

/**
 * δ (nanoreal, inteiro) do endereço, com a mesma regra de soma de `valorDe`; `null` se o resultado foi calculado sem δ ou se falta o
 * detalhe (a tela mostra "sem δ", nunca zero). δ é aditivo: a soma do δ das partes é o δ do todo (ADR 0003, Emenda 2).
 */
export function deltaDe(f, a) {
  if (a.base === 'inativos' || a.base === 'com_inativos') return null; // os nós de inativos não têm δ (seção 19.5.1)
  const comp = a.comp ?? 'total';
  const partes = compsDe(comp);
  if (partes.length > 1) {
    let s = 0;
    for (const c of partes) {
      const d = deltaDe(f, { ...a, comp: c });
      if (d === null) return null;
      s += d;
    }
    return s;
  }
  if (a.linha != null && a.mes) {
    const r = f.rastros.get(`${a.carr}|${a.linha}`);
    if (!r) return null;
    const base = baseIdDe(f, a.carr, a.linha, a.cen);
    const no = comp === 'total' ? r.nos.get(`${base}/${a.mes}`) : r.nos.get(`${noDoMes(r.nos, base, a.mes).id}/${PAPEL_COMP[comp]}`);
    return no?.delta ?? null;
  }
  const kc = COMPONENTES.indexOf(comp);
  const faixa = faixaDe(f, a);
  if (a.linha != null) {
    const lin = f.linhasDe(a.carr, a.cen);
    const dl = f.deltaLinhasDe(a.carr, a.cen);
    if (!lin || !dl) return null;
    let s = 0;
    for (let x = faixa ? faixa[0] : 0; x <= (faixa ? faixa[1] : lin.exercicios - 1); x++) s += dl[(a.linha * lin.exercicios + x) * lin.componentes + kc];
    return s;
  }
  let de = 0;
  let ate = f.res.meses.length - 1;
  if (a.mes) { ate = f.res.meses.indexOf(a.mes); de = a.mesDe ? f.res.meses.indexOf(a.mesDe) : ate; }
  else if (faixa) { de = f.res.exercicios[faixa[0]].inicio; ate = f.res.exercicios[faixa[1]].fim; }
  let s = 0;
  for (const id of carreirasDoAlvo(f, a)) {
    const cen = f.cenDe(id, a.cen);
    if (!cen) continue;
    const serie = cen.delta?.mensal?.[comp];
    if (!serie) return null;
    for (let i = de; i <= ate; i++) s += serie[i];
  }
  return s;
}

/** Textos da soma exata (6 casas) e do δ (4 casas, com sinal) de um valor em centavos e do seu δ em nanoreais; `null` sem δ. */
export function descreverDelta(valor, delta, casasDelta = 4) {
  if (valor === null || valor === undefined || delta === null || delta === undefined) return null;
  const no = { valor: { u: 'centavos', v: valor }, delta };
  return { delta: textoDelta(no, casasDelta), exato: textoSomaExata(no, 6) };
}
/** Soma exata e δ como números em reais (para a planilha), ou `null` sem δ. */
export function deltaEmReais(valor, delta) {
  const e = valor === null || delta === null || delta === undefined ? null : exatoDoNo({ valor: { u: 'centavos', v: valor }, delta });
  return e ? { exato: Number(e.exato) / 1e9, delta: delta / 1e9 } : null;
}

/** Nó do mês; se for "proposta igual ao atual", devolve o nó do atual (componentes). */
function noDoMes(nos, base, mes) {
  const id = `${base}/${mes}`;
  const n = nos.get(id);
  if (n?.tipo === 'referencia') {
    const ref = n.termos[0].ref;
    return { n: nos.get(ref), id: ref, referencia: true };
  }
  return { n, id, referencia: false };
}

/** Quais divisões o endereço aceita, na ordem padrão do usuário (exercício, componente, carreira, linha, mês). */
export function abasDoEndereco(a) {
  const t = [];
  if (a.medida === 'impacto' || a.medida === 'pct') return t;
  if (a.base === 'com_inativos') return [{ id: 'parte', titulo: 'Ativos e inativos' }];
  if (a.base === 'inativos') {
    const u = [];
    if (a.linha != null) return u; // a conta escrita da linha da base vem mês a mês, sem divisão
    if (a.ex == null && a.linha == null) u.push({ id: 'exercicio', titulo: 'Exercício' });
    if ((a.comp ?? 'total') === 'total') u.push({ id: 'componente', titulo: 'Componente' });
    if (!a.carr && !(a.carrs && a.carrs.length === 1)) u.push({ id: 'carreira', titulo: 'Carreira' });
    if (a.carr && a.linha == null && a.ex != null) u.push({ id: 'linha', titulo: 'Linha' });
    return u;
  }
  const dividivel = (a.comp ?? 'total') === 'total' || (a.comp ?? 'total') === COMP_VANTAGENS;
  if (a.mesDe) {
    if (dividivel) t.push({ id: 'componente', titulo: 'Componente' });
    t.push({ id: 'mes', titulo: 'Mês' });
    return t;
  }
  if (a.ex == null && a.linha == null && !a.mes) t.push({ id: 'exercicio', titulo: 'Exercício' });
  if (dividivel) t.push({ id: 'componente', titulo: 'Componente' });
  if (!a.carr && !(a.carrs && a.carrs.length === 1)) t.push({ id: 'carreira', titulo: 'Carreira' });
  if (a.carr && a.linha == null && a.ex != null && !a.mes) t.push({ id: 'linha', titulo: 'Linha' });
  if (a.ex != null && !a.mes) t.push({ id: 'mes', titulo: 'Mês' });
  return t;
}

const nomeCarreira = (f, id) => f.res.carreiras.find((c) => c.id === id)?.nome ?? id;
const nomeCenario = (f, carrId, cenId) => {
  const c = f.cenDe(carrId ?? f.res.carreiras[0].id, cenId) ?? f.res.carreiras.flatMap((x) => x.cenarios).find((x) => x.id === cenId);
  return c?.nome ?? cenId;
};

/**
 * Divide o valor do endereço pela coordenada `por`. Retorna `{itens: [{rotulo, valor, prox}], soma, valor, fecha}` ou
 * `{pendente: {tipo: "linhas"|"rastro", ...}}` quando falta o detalhe por linha ou o rastreio do mês.
 * `prox` é o que muda no endereço ao descer; sem `prox` a parte não desce (ex.: "demais linhas").
 */
export function dividir(f, a, por) {
  const itens = [];
  const topo = valorDe(f, a);
  const semFaixa = { exDe: undefined, exAte: undefined };
  if (por === 'parte') {
    itens.push({ rotulo: 'Ativos', prox: { base: undefined } }, { rotulo: nomeInativos(f), prox: { base: 'inativos' } });
  } else if (por === 'componente' && a.base === 'inativos') {
    for (const c of COMP_INATIVOS) itens.push({ rotulo: NOME_COMP_INATIVOS[c], prox: { comp: c } });
  } else if (por === 'linha' && a.base === 'inativos') {
    const lin = linhasDosInativos(f.cenDe(a.carr, a.cen));
    if (!lin) return { itens: [], soma: 0, valor: topo, fecha: topo === 0 };
    const e = idxExercicio(f, a.ex);
    const kc = lin.nomesComponentes.indexOf(a.comp ?? 'total');
    const proj = new Set(lin.projetadas ?? []);
    const prot = protegerGrupos(lin.quantidades, f.k, { projetadas: lin.projetadas ?? null });
    const grupo = prot.protegido ?? (prot.nivelLinha ? null : { indices: lin.quantidades.map((_, i) => i).filter((i) => !proj.has(i)), n: lin.n, m: lin.quantidades.reduce((s, x, i) => s + (proj.has(i) ? 0 : x), 0), omitido: true });
    const v = (l) => lin.valores[(l * lin.exercicios + e) * lin.componentes + kc];
    const dentro = new Set(grupo?.indices ?? []);
    const codigosBase = f.linhasDe(a.carr, a.cen)?.codigos ?? [];
    // origens: só as linhas da base que podem aparecer sozinhas; as protegidas (grupo pequeno) entram só na contagem
    const origens = (l) => {
      const os = lin.origens?.[l] ?? [];
      const livres = os.filter((i) => linhaPodeAparecer(f, a.carr, i));
      const prot = os.length - livres.length;
      const partes = [];
      if (livres.length) partes.push(livres.map((i) => codigosBase[i] ?? String(i + 1)).join(', '));
      if (prot) partes.push(`${prot} ${prot === 1 ? 'linha de origem protegida' : 'linhas de origem protegidas'} (grupo pequeno)`);
      return partes.join('; ');
    };
    for (let l = 0; l < lin.n; l++) {
      if (dentro.has(l)) continue;
      const rot = proj.has(l) ? `Aposentados de ingressantes (projeção): ${lin.codigos[l]}` : `${lin.codigos[l]} · ${lin.quantidades[l]} ${lin.quantidades[l] === 1 ? 'pessoa' : 'pessoas'}`;
      itens.push({ rotulo: rot, valor: v(l), prox: String(lin.codigos[l]).startsWith('INAT-') ? { linha: l } : null, aviso: proj.has(l) ? 'Aposentados de ingressantes projetados: não vêm de linhas da base e não têm conta rastreável.' : String(lin.codigos[l]).startsWith('INAT-') ? 'Linha da base de inativos e pensionistas: abra para ver a conta escrita mês a mês.' : `A conta do provento está nas linhas de origem${origens(l) ? ` (${origens(l)})` : ''}.` });
    }
    if (grupo) {
      const real = [...dentro].reduce((s, l) => s + v(l), 0);
      itens.push({ rotulo: rotuloGruposPequenos(grupo), valor: grupo.omitido ? null : real, valorOculto: real, omitido: grupo.omitido, prox: null, aviso: grupo.omitido ? avisoValorOmitido(f.k) : avisoGrupoJuntado(f.k) });
    }
  } else if (por === 'exercicio') {
    const fx = faixaDe(f, a) ?? [0, f.res.exercicios.length - 1];
    for (const e of f.res.exercicios.slice(fx[0], fx[1] + 1)) itens.push({ rotulo: `${e.ano} · ${e.meses} meses`, prox: { ex: e.ano, ...semFaixa } });
  } else if (por === 'componente') {
    const filhos = (a.comp ?? 'total') === COMP_VANTAGENS ? PARTES_COMP[COMP_VANTAGENS] : COMP_SOMAVEIS;
    for (const c of filhos) itens.push({ rotulo: nomeComp(c), prox: { comp: c } });
  } else if (por === 'carreira') {
    for (const id of carreirasDoAlvo(f, a)) if (f.cenDe(id, a.cen)) itens.push({ rotulo: nomeCarreira(f, id), prox: { carr: id } });
  } else if (por === 'linha') {
    const lin = f.linhasDe(a.carr, a.cen);
    if (!lin) return { pendente: { tipo: 'linhas', carreiraId: a.carr, cenarioId: a.cen } };
    const e = idxExercicio(f, a.ex);
    const kcs = compsDe(a.comp ?? 'total').map((c) => COMPONENTES.indexOf(c));
    const todas = [];
    for (let l = 0; l < lin.n; l++) todas.push({ l, v: kcs.reduce((s, kc) => s + lin.valores[(l * lin.exercicios + e) * lin.componentes + kc], 0) });
    // proteção de grupos pequenos (ADR 0002, seção 4): linhas com menos de k pessoas viram uma linha só, sem descer à conta
    const proj = new Set(lin.projetadas ?? []); // ingressantes projetados (ING-...): sempre visíveis, fora da contagem de pessoas
    const prot = protegerGrupos(lin.quantidades, f.k, { projetadas: lin.projetadas ?? null });
    const grupo = prot.protegido ?? (prot.nivelLinha ? null : { indices: todas.map((x) => x.l), n: todas.length, m: lin.quantidades.reduce((s, x, i) => s + (proj.has(i) ? 0 : x), 0), omitido: true });
    const dentro = new Set(grupo?.indices ?? []);
    const projetados = todas.filter((x) => proj.has(x.l));
    const todos = todas.filter((x) => !dentro.has(x.l) && !proj.has(x.l));
    todos.sort((x, y) => y.v - x.v || x.l - y.l);
    for (const { l, v } of todos.slice(0, LIMITE_LINHAS_PAINEL)) {
      const { codigo, q } = infoLinha(f, a.carr, l);
      itens.push({ rotulo: `${codigo}${q === null ? '' : ` · ${q} ${q === 1 ? 'pessoa' : 'pessoas'}`}`, valor: v, prox: { linha: l }, aviso: null });
    }
    for (const { l, v } of projetados) itens.push({ rotulo: `Ingressantes (projeção): ${lin.codigos[l]}`, valor: v, prox: null, aviso: 'Ingressantes projetados: não são pessoas da base e não têm conta rastreável.' });
    const resto = todos.slice(LIMITE_LINHAS_PAINEL);
    if (resto.length) itens.push({ rotulo: `Demais ${resto.length} linhas (a lista está no Excel)`, valor: resto.reduce((s, x) => s + x.v, 0), prox: null });
    if (grupo) {
      const real = todas.filter((x) => dentro.has(x.l) && !proj.has(x.l)).reduce((s, x) => s + x.v, 0);
      itens.push({ rotulo: rotuloGruposPequenos(grupo), valor: grupo.omitido ? null : real, valorOculto: real, omitido: grupo.omitido, prox: null, aviso: grupo.omitido ? avisoValorOmitido(f.k) : avisoGrupoJuntado(f.k) });
    }
  } else if (por === 'mes') {
    if (a.mesDe) {
      for (let i = f.res.meses.indexOf(a.mesDe); i <= f.res.meses.indexOf(a.mes); i++) {
        itens.push({ rotulo: mesBr(f.res.meses[i]), prox: { mes: f.res.meses[i], mesDe: undefined, ex: exercicioDoMes(f, f.res.meses[i]) } });
      }
    } else {
      const ex = f.res.exercicios[idxExercicio(f, a.ex)];
      if (a.linha != null) {
        const r = f.rastros.get(`${a.carr}|${a.linha}`);
        if (!r) return { pendente: { tipo: 'rastro', carreiraId: a.carr, linha: a.linha, meses: [] } };
      }
      for (let i = ex.inicio; i <= ex.fim; i++) itens.push({ rotulo: mesBr(f.res.meses[i]), prox: { mes: f.res.meses[i] } });
    }
  } else {
    return { itens: [], soma: 0, valor: topo, fecha: topo === 0 };
  }
  for (const it of itens) {
    if (it.omitido) continue;
    if (it.valor === undefined) it.valor = valorDe(f, { ...a, ...it.prox });
    if (it.valor === null) return { pendente: { tipo: 'rastro', carreiraId: a.carr, linha: a.linha, meses: [] } };
    if (it.prox) it.delta = deltaDe(f, { ...a, ...it.prox });
    it.deltaTexto = it.delta == null ? null : descreverDelta(it.valor, it.delta);
  }
  const soma = itens.reduce((s, x) => s + (x.omitido ? x.valorOculto : x.valor), 0);
  for (const it of itens) delete it.valorOculto;
  const comDelta = itens.length > 0 && itens.every((x) => x.delta != null);
  return { itens, soma, notaSoma: itens.some((x) => x.omitido) ? NOTA_SOMA_COM_OMITIDOS : null, valor: topo, fecha: topo !== null && soma === topo, deltaSoma: comDelta ? itens.reduce((s, x) => s + x.delta, 0) : null };
}

// ------------------------------------------------------------------------------------------- conta do mês

const ORDEM_PASSOS = ['q_t', 'E', 'VEN', 'pct_t', 'PAR_pct', 'PAR_fixa', 'PAR_inc', 'PAR', 'PARB_pct', 'RB', 'D13', 'FER', 'ENC_base', 'ENC_13', 'ENC_fer', 'ENC', 'TOT'];
const indicesPais = new WeakMap();
function filhosDe(nos, pai) {
  let idx = indicesPais.get(nos);
  if (!idx) {
    idx = new Map();
    for (const n of nos.values()) {
      if (n.pai === null) continue;
      const l = idx.get(n.pai);
      if (l) l.push(n);
      else idx.set(n.pai, [n]);
    }
    indicesPais.set(nos, idx);
  }
  return idx.get(pai) ?? [];
}

/** Índice id -> nó de uma `Memoria` (o painel e o relatório consultam por id). */
export const indiceNos = (memoria) => new Map(memoria.nos.map((n) => [n.id, n]));

function passoDe(no, papel) {
  const p = CATALOGO[no.passo];
  const ex = no.termos?.find((t) => t.simbolo === 'valor exato');
  const centavos = no.valor.u === 'centavos' ? no.valor.v : null;
  return {
    papel, passo: no.passo, nome: p.nome, formula: p.formula, conta: contaComValores(no), valor: formatarValor(no.valor), valorCentavos: centavos,
    arredonda: p.arredonda, exato: p.arredonda && ex ? formatarValor(ex.valor) : null,
    delta: p.arredonda && ex && centavos !== null ? deltaTexto(centavos, ex.valor) : null,
    deltaNumero: p.arredonda && ex && centavos !== null ? deltaNumero(centavos, ex.valor) : null,
    exatoNumero: p.arredonda && ex ? Number(formatarFracao(BigInt(ex.valor.num), BigInt(ex.valor.den), 6)) : null,
    regra: p.regra, componente: no.endereco?.componente ?? null,
  };
}

const textoEvento = (n) => {
  const t = Object.fromEntries(n.termos.map((x) => [x.simbolo, x.valor]));
  const pos = (v) => `${v.eixo1}-${v.eixo2}`;
  const efeito = { aplicada: 'mudou de posição', descartada: 'não ocorreu (descartada)', topo: 'já estava no topo: sem efeito' }[n.valor.v] ?? n.valor.v;
  return `Trilha ${t.trilha.v}: contador ${t.contador.v} chegou ao ciclo ${t.ciclo.v}; êxito ${formatarValor(t.p)}; de ${pos(t.de)} para ${pos(t.para)} (${efeito}).`;
};

const TIPO_AUMENTO = { movimento: 'mudança de posição', tabela_nova: 'tabela nova', enquadramento: 'enquadramento', revisao_geral: 'revisão geral' };
const EFEITO_SUSPENSAO = { congela: 'a contagem para e depois retoma', zera: 'a contagem recomeça do zero depois do fim' };

/**
 * Frase simples, com os números, de um evento do mês da etapa 3 (ADE, VPNI, suspensões, trilhas do mesmo eixo, janelas) e dos
 * mecanismos da etapa 2 (estágio, ganho depois do topo, primeiro interstício). Os valores vêm do rastro do motor, sem recalcular.
 */
function textoEventoMecanismo(n) {
  const t = Object.fromEntries((n.termos ?? []).map((x) => [x.simbolo, x.valor]));
  const f = (simbolo) => (t[simbolo] ? formatarValor(t[simbolo], simbolo) : '');
  switch (n.passo) {
    case 'ade.percentual': {
      const pares = [];
      for (let j = 0; t[`w(${j})`] && j < 6; j++) pares.push(`peso ${formatarValor(t[`w(${j})`], 'p')} × ${f(`A(${j})`)}`);
      const teto = t.teto_conjunto ? ` O teto conjunto com as parcelas por tempo deixa ao adicional no máximo ${f('teto_conjunto')} do vencimento.` : '';
      return `Adicional de desempenho: ${f('N0')} avaliações acumuladas e ${f('y')} resultado(s) anual(is) já em vigor; `
        + `${t.p ? `a última avaliação precisa ser satisfatória (chance ${f('p')}); ` : ''}`
        + `o valor aplicado é ${f('pct_do_maximo')} do máximo da faixa (hipóteses: ${pares.join(' + ')}${t['w(6)'] ? ' + …' : ''}). `
        + `Percentual esperado no mês = ${formatarValor(n.valor)}.${teto}`;
    }
    case 'janela.estado': {
      const ativo = n.valor.v === 'ativo';
      const [d, a] = [f('desde'), f('ate')];
      const semD = t.desde?.v === 'sem limite';
      const semA = t.ate?.v === 'sem limite';
      const periodo = semD && semA ? 'sem data de início nem de fim' : semD ? `até ${a}` : semA ? `a partir de ${d}` : `de ${d} a ${a}`;
      return `Mecanismo ${f('mecanismo')} ${ativo ? 'dentro' : 'fora'} da janela (${periodo}): ${ativo ? 'vale a partir deste mês' : 'não vale neste mês (não conta, não vence e não é pago)'}.`;
    }
    case 'vpni.absorcao': {
      const corrige = /corrige/.test(n.valor.v);
      return `VPNI, ${corrige ? 'corrigida pela revisão geral' : `aumento por ${TIPO_AUMENTO[n.valor.v] ?? n.valor.v} (absorve ${f('absorcao_pct')} do aumento)`}: `
        + `valor esperado por servidor de R$ ${f('u_antes')} para R$ ${f('u_depois')}.`;
    }
    case 'populacao.coorte':
      return `Coorte ${f('coorte')}: ${f('regra')}. A coorte define se a linha recebe cada parcela e qual regra de aposentadoria vale.`;
    case 'populacao.aposentadoria':
      return `Aposentadoria em ${f('mes_aposentadoria')}: ${f('aposentados_do_mes')} servidores esperados deixam os ativos (${f('adesao_anual')} dos elegíveis por ano) e passam a receber provento; restam ${f('ativos_restantes')} ativos. A folha dos ativos usa só quem fica.`;
    case 'populacao.provento':
      return `Provento do mês: ${f('percentual_provento')} da remuneração (${t.fonte_do_valor?.v ?? ''}${t.paridade?.v === 'sim' ? '' : `; índice do mês ${f('indice_do_mes')}`}); `
        + `os benefícios se extinguem ${f('extincao_anual')} ao ano; 13º em dezembro (neste mês: ${f('decimo_terceiro')}); encargos de inativos neste mês: ${f('encargos')}.`;
    case 'populacao.ingresso':
      return `Ingresso em ${f('mes_ingresso')}: ${f('plano')} servidores do plano de concurso mais ${f('reposicao')} de reposição das saídas e aposentadorias, ${f('ingressantes')} servidores esperados na coorte ${f('coorte')}. O 13º do primeiro ano é proporcional aos meses de exercício e o 1/3 de férias só começa depois de 12 meses.`;
    case 'populacao.cota':
      return `Cota de vagas (${f('pool')}): ${f('vagas')} vagas para ${f('candidatos')} candidatos; cada candidato avança pela fração ${f('fracao')}, ou seja, ${f('movidos')} servidores esperados avançam e ${f('ficaram')} ficam para a próxima janela.`;
    case 'suspensoes.coortes':
      return `Suspensão da contagem "${f('suspensao')}" (premissa sua, não vem da base): ${f('pct_servidores')} dos servidores afastados, mês ${f('mes_da_suspensao')} de ${f('meses')}; `
        + `${EFEITO_SUSPENSAO[t.efeito?.v] ?? t.efeito?.v}; trilhas: ${f('trilhas')}.`;
    case 'enquadramento.busca':
      return `Enquadramento por busca: percorre primeiro o eixo ${f('eixo_prioridade')} (em ordem) e, em cada posição, o outro eixo; vale a primeira célula com valor igual ou maior que o da origem.`;
    case 'enquadramento.salto':
      return `Saltos por tempo no cargo: ${f('tempo_base')} meses na coluna ${f('coluna')}${t.coluna?.v === 'tempo_servico_meses' ? ' (sem tempo no cargo, usa o tempo de serviço)' : ''}; `
        + `${f('tempo_na_vigencia')} meses na vigência; faixas: ${f('faixas')}; soma ${f('passos')} passo(s) no eixo ${f('eixo_saltos')}, até o topo.`;
    case 'enquadramento.parcela_pendente':
      return `Ganho do enquadramento pago em parcelas: ganho esperado de R$ ${f('ganho')} por servidor; já pago ${f('f')}, ainda não pago ${f('pendente')}; `
        + `o vencimento esperado deste mês desconta R$ ${f('desconto')} (essa parte não é corrigida pela revisão geral).`;
    case 'eventos.reinicio':
      return `Reinício da contagem: o contador das trilhas ${f('trilhas')} volta a 0 neste mês; o próximo vencimento é daqui a um ciclo inteiro.`;
    case 'eventos.incorporacao':
      return `Incorporação das parcelas ${f('parcelas')} (${f('pct_incorporado')} do vencimento esperado de R$ ${f('E_mes')}): daqui em diante a parcela vira um valor fixo de R$ ${f('valor_incorporado')} por servidor, corrigido só pela revisão geral.`;
    case 'eventos.incorporacao_herdada':
      return `Parcela(s) ${f('parcelas')} incorporada(s) no cenário atual em ${f('mes_incorporacao')}: valor fixo de R$ ${f('valor_incorporado')} por servidor herdado pela proposta, corrigido só pela revisão geral; a proposta não paga essas parcelas em percentual.`;
    case 'cargos.posicao':
      return `Posição pelo cargo: a linha tem o cargo ${f('cargo')} e posição em branco, então entra na posição ${f('posicao')} do cenário atual, como ingressante (contadores em 0).`;
    case 'trilhas.mesmo_eixo':
      return `Trilhas do mesmo eixo ${f('eixo')} vencendo no mesmo mês: ${n.valor.v === 'somam' ? 'valeram em sequência e somam' : 'com não acumulação'}; valeram: ${f('aplicadas')}; descartadas: ${f('descartadas')}.`;
    default: {
      const nome = CATALOGO[n.passo]?.nome ?? n.passo;
      return `${nome}: ${[String(n.valor?.v ?? ''), ...(n.termos ?? []).map((x) => `${x.simbolo} = ${formatarValor(x.valor, x.simbolo)}`)].filter(Boolean).join('; ')}.`;
    }
  }
}

/**
 * Conta de um mês de uma linha, de um cenário, a partir dos nós do rastreio: passos S1 a S14 em ordem (nome, fórmula, conta com
 * os números, valor, valor exato e δ nos pontos de arredondamento), posições com massa, células e eventos do mês.
 * Retorna `{mes, total, referencia?, semDetalhe?, passos, posicoes, celulas, eventos}` ou `null` se o mês não está nos nós.
 */
export function contaDoMes(nos, baseId, mes) {
  const original = nos.get(`${baseId}/${mes}`);
  if (!original) return null;
  const total = original.valor.v;
  if (original.tipo === 'referencia') return { mes, total, referencia: true, passos: [], posicoes: [], celulas: [], eventos: [] };
  const mesId = original.id;
  const ven = nos.get(`${mesId}/VEN`);
  if (!ven?.termos) return { mes, total, semDetalhe: true, passos: [], posicoes: [], celulas: [], eventos: [] };
  const idDe = (papel) => {
    if (papel === 'TOT') return mesId;
    if (papel === 'E') return ven.termos.find((t) => t.simbolo === 'E')?.ref ?? null;
    return `${mesId}/${papel}`;
  };
  const passos = [];
  for (const papel of ORDEM_PASSOS) {
    const id = idDe(papel);
    const no = id ? nos.get(id) : null;
    if (no && no.passo) passos.push(passoDe(no, papel));
  }
  const posicoes = [];
  const celulas = [];
  const trecho = nos.get(idDe('E') ?? '');
  if (trecho?.termos) {
    const ts = trecho.termos;
    for (let i = 0; i + 1 < ts.length; i++) {
      const w = /^w\((.+)\)$/.exec(ts[i].simbolo);
      if (w && ts[i + 1].simbolo === `V(${w[1]})`) {
        // Em horas-aula o valor mensal da posição é uma fração em reais (hora-aula × horas do mês), não centavos inteiros:
        // guarda o valor exato (valorNum/valorDen, em centavos) e um valor arredondado ao centavo para exibir.
        const [valorNum, valorDen] = centavosExatos(ts[i + 1].valor);
        posicoes.push({
          rotulo: w[1], massa: `${ts[i].valor.num}/${ts[i].valor.den}`, massaDecimal: formatarValor(ts[i].valor, 'w'),
          valor: Number(arredondarMeioParaCima(valorNum, valorDen)), valorNum: valorNum.toString(), valorDen: valorDen.toString(),
        });
      }
    }
    for (const c of filhosDe(nos, trecho.id)) {
      if (c.passo !== 'nucleo.celula') continue;
      celulas.push({ rotulo: c.id.slice(c.id.lastIndexOf('/') + 1), passos: (c.termos ?? []).map((t) => { const [n, d] = centavosExatos(t.valor); return { nome: t.simbolo, valor: Number(arredondarMeioParaCima(n, d)) }; }) });
    }
  }
  const eventos = [];
  for (const n of filhosDe(nos, mesId)) {
    if (n.tipo === 'evento' && n.passo === 'nucleo.evento_trilha') eventos.push(textoEvento(n));
    else if (n.tipo === 'evento' && n.passo === 'nucleo.enquadramento') eventos.push(`Enquadramento no mês da vigência (${n.valor.v}).`);
    else if (n.tipo === 'evento') eventos.push(textoEventoMecanismo(n));
  }
  return { mes, total, passos, posicoes, celulas, eventos, omitidas: Boolean(trecho?.avisos?.includes('POSICOES_OMITIDAS')) };
}

// ------------------------------------------------------------------------------------------- visão do painel

function escopo(f, a) {
  if (a.carr) return nomeCarreira(f, a.carr);
  if (a.carrs) return a.carrs.length === 1 ? nomeCarreira(f, a.carrs[0]) : 'Carreiras escolhidas';
  return 'Estudo (todas as carreiras)';
}
/** Período do endereço em palavras: "2027", "2027 a 2029", "mai/2027", "jun/2027 a mai/2028" ou "horizonte". */
export function periodoTexto(a) {
  if (a.mes) return a.mesDe ? `${mesBr(a.mesDe)} a ${mesBr(a.mes)}` : mesBr(a.mes);
  if (a.ex != null) return String(a.ex);
  if (a.exDe != null) return a.exDe === (a.exAte ?? a.exDe) ? String(a.exDe) : `${a.exDe} a ${a.exAte}`;
  return 'horizonte';
}

/** Título e rótulo curto (breadcrumb) do endereço. */
export function tituloDe(f, a) {
  if (a.medida === 'impacto' || a.medida === 'pct') {
    const p = periodoTexto(a);
    const quando = p === 'horizonte' ? 'no horizonte' : p.includes(' a ') ? `de ${p}` : `em ${p}`;
    return `${a.medida === 'pct' ? 'Impacto percentual' : 'Impacto'} de ${nomeCenario(f, a.carr, a.cen)} sobre o cenário atual, ${quando}`;
  }
  const comp = (a.comp ?? 'total') === 'total' ? 'Custo' : nomeComp(a.comp);
  const linha = a.linha != null ? `linha ${infoLinha(f, a.carr, a.linha).codigo} da carreira ${nomeCarreira(f, a.carr)}` : escopo(f, a);
  return `${comp} · ${linha} · ${nomeCenario(f, a.carr, a.cen)} · ${periodoTexto(a)}`;
}

const TEXTO_IMPACTO = 'O impacto é o custo da proposta menos o custo do cenário atual no mesmo período, com a mesma revisão geral nos dois.';
function simplesDe(a) {
  const c = a.comp ?? 'total';
  if (a.medida === 'pct') return 'O impacto percentual é o impacto (proposta menos cenário atual) dividido pelo custo do cenário atual no mesmo período. Abaixo estão os dois valores usados na divisão.';
  if (a.medida === 'impacto') {
    if (a.exDe != null && a.ex == null) return `${TEXTO_IMPACTO} Neste valor, somam-se os exercícios de ${periodoTexto(a)}.`;
    return a.ex == null ? `${TEXTO_IMPACTO} Neste valor, somam-se todos os exercícios do horizonte (o acumulado).` : TEXTO_IMPACTO;
  }
  const [suj, ser] = SUJEITO_COMP[c] ?? [nomeComp(c), 'é'];
  if (a.mesDe) return `A janela de 12 meses é a soma do custo dos 12 meses que terminam em ${mesBr(a.mes)}, de ${mesBr(a.mesDe)} a ${mesBr(a.mes)}.`;
  if (a.mes && a.linha != null) return 'O custo do mês é a soma de cinco componentes: vencimento, parcelas, 13º, 1/3 de férias e encargos. Cada um tem a conta escrita abaixo, com os números do mês.';
  if (a.linha != null) return c === 'total' ? 'O custo da linha é a soma dos meses dela, e também a soma dos cinco componentes. Todas as pessoas da linha estão na mesma posição.' : `${suj} da linha ${ser} a soma desse componente nos meses do período.`;
  if (c === COMP_VANTAGENS) return `${suj} ${a.carr ? 'da carreira' : 'do período'} ${ser} a soma de dois componentes: os vencimentos e as parcelas.`;
  if (a.mes) return c === 'total' ? 'O custo do mês é a soma dos cinco componentes, e também a soma das carreiras.' : `${suj} do mês ${ser} a soma desse componente nas carreiras.`;
  if (a.carr) return c === 'total' ? 'O custo da carreira é a soma das linhas da base dela, e também a soma dos cinco componentes.' : `${suj} da carreira ${ser} a soma desse componente nas linhas da base dela.`;
  if (c !== 'total') return `${suj} do período ${ser} a soma desse componente em todas as carreiras.`;
  if (a.ex != null) return `O custo de ${a.ex} é a soma dos meses de ${a.ex}, e também a soma dos cinco componentes.`;
  if (a.exDe != null) return `O custo de ${periodoTexto(a)} é a soma do custo de cada exercício do período.`;
  return 'O custo do horizonte é a soma do custo de cada exercício.';
}

/** Confere a árvore de camadas do motor para a carreira e o exercício do endereço (CA-492.4). */
function conferirCamadas(f, a) {
  if (!a.carr || a.medida === 'impacto' || a.mesDe || a.exDe != null) return true;
  const chave = `${a.cen}|${a.carr}|${a.ex ?? '*'}`;
  if (f.conferencias.has(chave)) return f.conferencias.get(chave);
  let ok;
  try {
    const m = montarCamadas(resultadoComLinhas(f), { medida: 'custo', cenario: { id: a.cen }, carreiraId: a.carr, exercicio: a.ex ?? undefined });
    ok = conferirArvore(m).ok;
  } catch (e) {
    ok = e?.erros?.[0]?.codigo === 'MEMORIA_GRANDE_DEMAIS' || e?.erros?.[0]?.codigo === 'ALVO_INVALIDO';
  }
  f.conferencias.set(chave, ok);
  return ok;
}

/** "N meses (jan/2027 a dez/2029)" do endereço: quantos meses o valor soma. */
function mesesDoEndereco(f, a) {
  if (a.mes) {
    const de = a.mesDe ? f.res.meses.indexOf(a.mesDe) : f.res.meses.indexOf(a.mes);
    const n = f.res.meses.indexOf(a.mes) - de + 1;
    return n === 1 ? `1 mês (${mesBr(a.mes)})` : `${n} meses (${mesBr(a.mesDe)} a ${mesBr(a.mes)})`;
  }
  const fx = faixaDe(f, a) ?? [0, f.res.exercicios.length - 1];
  const de = f.res.exercicios[fx[0]].inicio;
  const ate = f.res.exercicios[fx[1]].fim;
  const n = ate - de + 1;
  return a.ex != null ? `${n} meses calculados` : `${n} meses (${mesBr(f.res.meses[de])} a ${mesBr(f.res.meses[ate])})`;
}
const posicaoBase = (f) => `posição da base: ${mesBr(f.res.mesPosicao)}`;

/**
 * Visão completa de um endereço para o painel: título, valor, texto simples, abas, divisão e (no mês de uma linha) a conta.
 * `por`: divisão escolhida (padrão: a primeira). Retorna `pendente` quando falta carregar algo; `naoConfere` quando uma soma
 * não fecha (a tela, então, não mostra números soltos).
 */
export function visao(f, a, por = null) {
  if (a.base === 'inativos' && a.linha != null && a.ex != null && a.carr && !a.medida) return visaoLinhaInativos(f, a);
  if (a.medida === 'impacto') return visaoImpacto(f, a);
  if (a.medida === 'pct') return visaoPct(f, a);
  const tabs = abasDoEndereco(a);
  const escolhida = tabs.find((t) => t.id === por)?.id ?? tabs[0]?.id ?? null;
  const v = { titulo: tituloDe(f, a), simples: simplesDe(a), tabs, por: escolhida, endereco: a, avisoLinha: null };
  v.valor = valorDe(f, a);
  v.delta = v.valor === null ? null : deltaDe(f, a);
  v.deltaTexto = descreverDelta(v.valor, v.delta);
  v.subtitulo = `${mesesDoEndereco(f, a)} · ${posicaoBase(f)}`;
  if (a.linha != null) {
    const q = infoLinha(f, a.carr, a.linha).q;
    if (q !== null && q < f.k) v.avisoLinha = `${avisoGrupoPequeno(f.k)}.`;
  }
  if (a.base === 'inativos' && a.carr) {
    const p = pessoasAposentadas(f.res.carreiras.find((c) => c.id === a.carr), f.estudo?.carreiras?.find((c) => c.id === a.carr));
    if (p !== null && p > 0 && p < f.k) v.avisoLinha = `${avisoInativosPequenos(f.k)}.`;
  }
  if (a.linha != null && a.mes) {
    const r = f.rastros.get(`${a.carr}|${a.linha}`);
    if (!r || !r.meses.has(a.mes)) return { ...v, pendente: { tipo: 'rastro', carreiraId: a.carr, linha: a.linha, meses: [a.mes] } };
    v.conta = contaDoMes(r.nos, baseIdDe(f, a.carr, a.linha, a.cen), a.mes);
    if (v.conta?.passos.length) {
      const soma = ['VEN', 'PAR', 'D13', 'FER', 'ENC'].reduce((s, p) => s + (v.conta.passos.find((x) => x.papel === p)?.valorCentavos ?? 0), 0);
      if (soma !== v.conta.total) v.naoConfere = true;
    }
  }
  if (a.linha != null) {
    const lin = f.linhasDe(a.carr, a.cen);
    if (!lin && !(a.mes)) return { ...v, pendente: { tipo: 'linhas', carreiraId: a.carr, cenarioId: a.cen } };
    // valor da linha que o painel mostra deve ser igual ao da camada de cima (as linhas somam a carreira, ao centavo)
  }
  if (v.valor === null) return { ...v, pendente: a.linha != null && !a.mes ? { tipo: 'linhas', carreiraId: a.carr, cenarioId: a.cen } : { tipo: 'rastro', carreiraId: a.carr, linha: a.linha, meses: a.mes ? [a.mes] : [] } };
  if (escolhida) {
    const d = dividir(f, a, escolhida);
    if (d.pendente) return { ...v, pendente: d.pendente };
    v.divisao = d;
    if (!d.fecha) v.naoConfere = true;
  }
  if (!conferirCamadas(f, a)) v.naoConfere = true;
  if (v.naoConfere) { v.divisao = null; v.conta = null; }
  return v;
}

/** Visão de uma linha da base de inativos num exercício: valor, aviso de grupo pequeno e a conta mês a mês (`contaInativo`). */
function visaoLinhaInativos(f, a) {
  const conta = contaDaLinhaInativos(f, a);
  const lin = linhasDosInativos(f.cenDe(a.carr, a.cen));
  const codigo = lin?.codigos?.[a.linha] ?? String(a.linha + 1);
  const v = {
    titulo: `Custo · linha ${codigo} dos inativos · ${nomeCarreira(f, a.carr)} · ${nomeCenario(f, a.carr, a.cen)} · ${a.ex}`,
    simples: 'O custo da linha é a soma dos meses do exercício. Em cada mês, provento + 13º + encargos é o total da linha: todos os beneficiários da linha estão na mesma situação.',
    tabs: [], por: null, endereco: a, avisoLinha: null, delta: null, deltaTexto: null, subtitulo: `${a.ex} · ${posicaoBase(f)}`,
  };
  if (conta === null) { v.valor = valorInativos(f, a); return v; }
  if (conta?.pendente) return { ...v, pendente: conta.pendente };
  if (conta.protegida) {
    return { ...v, valor: null, valorTexto: 'omitido', avisoLinha: `${avisoGrupoPequeno(f.k)}: a conta desta linha não é mostrada.` };
  }
  const campo = CAMPO_CONTA_INATIVO[a.comp ?? 'total'] ?? 'total';
  v.valor = conta.soma[campo];
  v.contaInativo = conta;
  if (!conta.fecha) v.naoConfere = true;
  return v;
}

function cenarioAtualDe(f, car) {
  return f.res.carreiras.find((c) => c.id === car).cenarios.find((c) => c.papel === 'atual');
}

/** O título do impacto já diz o período ("no horizonte", "em 2027"): o subtítulo só repete o que não está nele. */
function subtituloImpacto(f, a, car) {
  const periodo = a.ex == null && a.exDe == null ? null : periodoTexto(a);
  return [periodo, `carreira ${nomeCarreira(f, car)}`, posicaoBase(f)].filter(Boolean).join(' · ');
}

function visaoImpacto(f, a) {
  const car = a.carr ?? f.res.carreiras[0].id;
  const atual = cenarioAtualDe(f, car);
  const prop = { ...a, medida: 'custo', carr: car };
  const base = { ...prop, cen: atual.id };
  const vp = valorDe(f, prop);
  const va = valorDe(f, base);
  const v = {
    titulo: tituloDe(f, { ...a, carr: car }), subtitulo: subtituloImpacto(f, a, car),
    simples: simplesDe(a), tabs: [], por: null, endereco: a, valor: vp - va,
  };
  const dp = deltaDe(f, prop);
  const da = deltaDe(f, base);
  v.delta = dp === null || da === null ? null : dp - da; // impacto: δ da proposta menos δ do atual (aditivo)
  v.deltaTexto = descreverDelta(v.valor, v.delta);
  const nomeProp = nomeCenario(f, car, a.cen);
  v.divisao = {
    itens: [
      { rotulo: /^proposta(\s|$)/i.test(nomeProp) ? nomeProp : `Proposta · ${nomeProp}`, valor: vp, delta: dp, deltaTexto: descreverDelta(vp, dp), prox: { medida: 'custo', carr: car } },
      { rotulo: 'Cenário atual (menos)', valor: -va, delta: da === null ? null : -da, deltaTexto: da === null ? null : descreverDelta(-va, -da), prox: { medida: 'custo', carr: car, cen: atual.id } },
    ],
    soma: vp - va, valor: vp - va, fecha: true, deltaSoma: v.delta,
  };
  return v;
}

/** Impacto percentual: o painel mostra o percentual e os dois valores da divisão (impacto e custo do cenário atual), cada um abre a sua conta. */
function visaoPct(f, a) {
  const car = a.carr ?? f.res.carreiras[0].id;
  const atual = cenarioAtualDe(f, car);
  const vp = valorDe(f, { ...a, medida: 'custo', carr: car });
  const va = valorDe(f, { ...a, medida: 'custo', carr: car, cen: atual.id });
  const imp = vp - va;
  const txt = relativo(imp, va);
  const nomeProp = nomeCenario(f, car, a.cen);
  return {
    titulo: tituloDe(f, { ...a, carr: car }), subtitulo: subtituloImpacto(f, a, car),
    simples: simplesDe(a), tabs: [], por: null, endereco: a, valor: null, valorTexto: percentual(txt),
    razao: {
      texto: txt === 'n/d' ? 'O custo do cenário atual é zero neste período: o percentual não se aplica (n/d).' : `${percentual(txt)} = impacto ÷ custo do cenário atual (arredondado a 2 casas na tela).`,
      numerador: { rotulo: `Impacto de ${nomeProp}`, valor: imp, prox: { medida: 'impacto', carr: car } },
      denominador: { rotulo: 'Custo do cenário atual (dividido por)', valor: va, prox: { medida: 'custo', carr: car, cen: atual.id } },
    },
  };
}

/** O valor clicado deve fechar com o do Resultado (usado pelos testes e pelo relatório). */
export function somaConfere(f, a, por) {
  const d = dividir(f, a, por);
  return Boolean(d.fecha);
}

/**
 * Insumos do mês (aba M6, especificação 8.2) de uma linha, somando as sub-linhas do atraso médio decimal: `{ q, E, pct, fixa, RB, k, f,
 * PAR_pct, PAR_fixa, PAR_vpni, PAR_inc, ENC_base, ENC_13, ENC_fer, D, delta }` (dinheiro em centavos; `E` em reais; `delta` em nanoreais).
 * Com sub-linhas, `E` é `null` (cada grupo tem a sua posição). `null` se o mês não está nos nós.
 */
export function insumosDoMes(nos, bases, mes) {
  const lista = [];
  let delta = 0;
  for (const base of bases) {
    if (nos.get(`${base}/${mes}`) === undefined) return null;
    const { id } = noDoMes(nos, base, mes);
    const n = nos.get(id);
    if (!n?.insumos) return null;
    lista.push(n.insumos);
    delta = delta === null || n.delta === null ? null : delta + n.delta;
  }
  const r = { ...lista[0], delta };
  if (lista.length > 1) {
    r.E = null;
    r.q = Number(lista.reduce((s, x) => s + x.q, 0).toFixed(6));
    for (const c of ['RB', 'PAR_pct', 'PAR_fixa', 'PAR_vpni', 'PAR_inc', 'ENC_base', 'ENC_13', 'ENC_fer']) r[c] = lista.reduce((s, x) => s + x[c], 0);
  }
  return r;
}

/** Total e cinco componentes (centavos) de um mês de uma linha, dos nós do rastreio; `null` se o mês não está nos nós. */
export function componentesDoMes(nos, baseId, mes) {
  const total = nos.get(`${baseId}/${mes}`)?.valor.v;
  if (total === undefined) return null;
  const { id } = noDoMes(nos, baseId, mes);
  const r = { total };
  for (const c of COMP_SOMAVEIS) r[c] = nos.get(`${id}/${PAPEL_COMP[c]}`)?.valor.v ?? 0;
  return r;
}

export { baseIdDe };
