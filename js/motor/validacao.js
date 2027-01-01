// Validação do estudo no formato JSON v1 (docs/dados/modelo-parametros.md, seções 2 a 13; visão geral, seção 4;
// parecer de segurança da G2, MS-1, itens 4 a 6). Entrada hostil: arquivo importado e texto lido do Firestore.
// Regras: lista de campos permitidos em cada nível; tetos de contagem; decimais só depois da expressão regular;
// consultas por rótulo e código só com `Map`/`Set` (nunca `objeto[texto]`).
import { K_LIMITE_MAX, K_LIMITE_MIN } from "./protecao.js";
import { validarCelulas, contextoBase, colunasExtrasAceitas } from "./base.js";
import { validarBaseInativosJson } from "./base-inativos.js";
import {
  CHAVES_PROIBIDAS, COLUNAS_BASE_JSON, COLUNAS_OBRIGATORIAS_JSON, FORMATO, LIMITES, TIPOS_DADOS,
  VERSAO_ESPECIFICACAO, VERSAO_FORMATO,
} from "./constantes.js";
import {
  centavosDeTexto, dinheiroValido, indiceMes, mesValido, microPercentual, percentualValido, textoMes,
} from "./numero.js";
import { validarCota, validarInativos, validarMovimentacao } from "./movimentacao.js";
import { validarCalendario, validarLrf } from "./lrf.js";
import { validarSensibilidadeForma } from "./sensibilidade.js";
import { validarPacotesForma } from "./pacotes.js";
import { validarLogosForma } from "./logos.js";
import { ATRASO_DECIMAL_MAX, MOEDAS_MAX, atrasoDecimalValido, atrasoEhDecimal, moedasDaCarreira } from "./atraso.js";
import { Coletor, citar, iniciaComoFormula, temCaractereInvalido } from "./texto.js";

const RE_ID_CARREIRA = /^[a-z0-9]{12}$/;
const RE_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,31}$/;
const RE_CODIGO_TIT = /^[A-Za-z0-9][A-Za-z0-9_-]{0,19}$/;
const RE_DATA_HORA = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?(Z|[+-]\d{2}:\d{2})$/;
const MICRO = 1000000;

function ehObjeto(v) {
  if (v === null || typeof v !== "object" || Array.isArray(v)) return false;
  const p = Object.getPrototypeOf(v);
  return p === Object.prototype || p === null;
}

/** Contexto de uma validação: coletores de erros e avisos e utilitários por tipo de campo. */
class Validador {
  constructor() {
    this.erros = new Coletor(LIMITES.errosRelatados);
    this.avisos = new Coletor(LIMITES.errosRelatados);
  }
  erro(codigo, mensagem, caminho) {
    this.erros.add({ codigo, mensagem, caminho });
  }
  aviso(codigo, mensagem, caminho) {
    this.avisos.add({ codigo, mensagem, caminho });
  }

  /** Confere que `v` é objeto e que só tem chaves permitidas; as obrigatórias precisam existir. */
  objeto(v, caminho, permitidas, obrigatorias = permitidas) {
    if (!ehObjeto(v)) {
      this.erro("FORMATO_INVALIDO", `${caminho || "(raiz)"}: deve ser um objeto.`, caminho);
      return false;
    }
    let ok = true;
    const ok_ = new Set(permitidas);
    for (const k of Object.keys(v)) {
      if (CHAVES_PROIBIDAS.has(k)) {
        this.erro("CAMPO_PROIBIDO", `${caminho || "(raiz)"}: a chave ${citar(k)} não é aceita.`, caminho);
        ok = false;
      } else if (!ok_.has(k)) {
        this.erro("CAMPO_DESCONHECIDO", `${caminho || "(raiz)"}: campo desconhecido ${citar(k)}.`, caminho);
        ok = false;
      }
    }
    for (const k of obrigatorias) {
      if (!Object.hasOwn(v, k)) {
        this.erro("CAMPO_AUSENTE", `${caminho || "(raiz)"}: falta o campo "${k}".`, caminho);
        ok = false;
      }
    }
    return ok;
  }
  lista(v, caminho, min, max) {
    if (!Array.isArray(v)) {
      this.erro("FORMATO_INVALIDO", `${caminho}: deve ser uma lista.`, caminho);
      return false;
    }
    if (v.length < min || v.length > max) {
      this.erro("VALOR_FORA_DO_LIMITE", `${caminho}: a lista deve ter de ${min} a ${max} itens (tem ${v.length}).`, caminho);
      return false;
    }
    return true;
  }
  booleano(v, caminho) {
    if (typeof v === "boolean") return true;
    this.erro("FORMATO_INVALIDO", `${caminho}: deve ser verdadeiro ou falso.`, caminho);
    return false;
  }
  inteiro(v, caminho, min, max) {
    if (typeof v !== "number" || !Number.isSafeInteger(v)) {
      this.erro("FORMATO_INVALIDO", `${caminho}: deve ser um número inteiro.`, caminho);
      return false;
    }
    if (v < min || v > max) {
      this.erro("VALOR_FORA_DO_LIMITE", `${caminho}: deve estar entre ${min} e ${max} (valor ${v}).`, caminho);
      return false;
    }
    return true;
  }
  /** Texto livre ou rótulo. `rotulo`: sem espaços nas pontas e sem caractere de fórmula no início. */
  texto(v, caminho, max, { rotulo = true, permitirQuebra = false, min = 1 } = {}) {
    if (typeof v !== "string") {
      this.erro("FORMATO_INVALIDO", `${caminho}: deve ser texto.`, caminho);
      return false;
    }
    if (v.length < min || v.length > max) {
      this.erro("VALOR_FORA_DO_LIMITE", `${caminho}: o texto deve ter de ${min} a ${max} caracteres.`, caminho);
      return false;
    }
    if (temCaractereInvalido(v, permitirQuebra)) {
      this.erro("TEXTO_INVALIDO", `${caminho}: o texto tem caractere de controle, bidirecional ou de largura zero.`, caminho);
      return false;
    }
    if (rotulo) {
      if (v !== v.trim()) {
        this.erro("TEXTO_INVALIDO", `${caminho}: o texto não pode ter espaços no início ou no fim.`, caminho);
        return false;
      }
      if (iniciaComoFormula(v)) {
        this.erro("TEXTO_INVALIDO", `${caminho}: o texto não pode começar com =, +, -, @ ou tabulação (seria lido como fórmula numa planilha).`, caminho);
        return false;
      }
    }
    return true;
  }
  mes(v, caminho, anoMin = LIMITES.anoMin) {
    if (!mesValido(v)) {
      this.erro("FORMATO_INVALIDO", `${caminho}: use o formato AAAA-MM (mês de 01 a 12).`, caminho);
      return false;
    }
    const ano = Number(v.slice(0, 4));
    if (ano < anoMin || ano > LIMITES.anoMax) {
      this.erro("VALOR_FORA_DO_LIMITE", `${caminho}: o ano deve estar entre ${anoMin} e ${LIMITES.anoMax}.`, caminho);
      return false;
    }
    return true;
  }
  dinheiro(v, caminho, { positivo = false } = {}) {
    if (!dinheiroValido(v)) {
      this.erro("FORMATO_INVALIDO", `${caminho}: use um valor em reais como texto, com ponto e até 2 casas (ex.: "2135.64").`, caminho);
      return false;
    }
    if (positivo && centavosDeTexto(v) === 0n) {
      this.erro("VALOR_FORA_DO_LIMITE", `${caminho}: o valor deve ser maior que zero.`, caminho);
      return false;
    }
    return true;
  }
  /** Percentual em texto, entre `min` e `max` (em %). `exclusivoMin`: o mínimo não vale (ex.: maior que 0). */
  percentual(v, caminho, min, max, { exclusivoMin = false } = {}) {
    if (!percentualValido(v)) {
      this.erro("FORMATO_INVALIDO", `${caminho}: use um percentual como texto, com ponto e até 6 casas (ex.: "2.5").`, caminho);
      return false;
    }
    const m = microPercentual(v);
    if (m < min * MICRO || m > max * MICRO || (exclusivoMin && m === min * MICRO)) {
      const faixa = exclusivoMin ? `maior que ${min} e no máximo ${max}` : `entre ${min} e ${max}`;
      this.erro("VALOR_FORA_DO_LIMITE", `${caminho}: o percentual deve ser ${faixa} (valor ${v}).`, caminho);
      return false;
    }
    return true;
  }
  enumeracao(v, caminho, valores) {
    if (typeof v === "string" && valores.includes(v)) return true;
    this.erro("FORMATO_INVALIDO", `${caminho}: use um destes valores: ${valores.join(", ")}.`, caminho);
    return false;
  }
}

// ------------------------------------------------------------------------------------------- estudo

function validarEstudoBloco(V, e, caminho) {
  const chaves = ["nome", "mes_posicao", "exercicios", "revisoes_gerais", "encargos_patronais", "taxa_saida_anual",
    "tolerancia_conferencia", "decimo_terceiro", "ferias_terco", "encargos_incidem", "fixa_integra_remuneracao", "notas"];
  // `inativos` (v2, etapa 6): opcional; `protecao` (v2, etapa 5 PR 2) é opcional: ausente vale k = 3 (ADR 0002, seção 4)
  if (!V.objeto(e, caminho, [...chaves, "protecao", "inativos", "lrf", "calendario", "sensibilidade", "grupos", "pacotes", "logos"], chaves)) return;
  V.texto(e.nome, `${caminho}.nome`, LIMITES.nome);
  V.mes(e.mes_posicao, `${caminho}.mes_posicao`);
  if (typeof e.exercicios === "number" && Number.isSafeInteger(e.exercicios) && (e.exercicios < LIMITES.exerciciosMin || e.exercicios > LIMITES.exerciciosMax)) {
    V.erro("HORIZONTE_INVALIDO", `${caminho}.exercicios: o horizonte deve ter de ${LIMITES.exerciciosMin} a ${LIMITES.exerciciosMax} exercícios (valor ${e.exercicios}).`, `${caminho}.exercicios`);
  } else V.inteiro(e.exercicios, `${caminho}.exercicios`, LIMITES.exerciciosMin, LIMITES.exerciciosMax);
  if (V.lista(e.revisoes_gerais, `${caminho}.revisoes_gerais`, 0, LIMITES.revisoesGerais)) {
    const vistos = new Set();
    e.revisoes_gerais.forEach((r, i) => {
      const c = `${caminho}.revisoes_gerais[${i}]`;
      if (!V.objeto(r, c, ["mes", "percentual"])) return;
      if (V.mes(r.mes, `${c}.mes`)) {
        if (vistos.has(r.mes)) V.erro("VALOR_DUPLICADO", `${c}.mes: já existe revisão geral em ${r.mes}.`, `${c}.mes`);
        vistos.add(r.mes);
      }
      V.percentual(r.percentual, `${c}.percentual`, -50, 100);
    });
  }
  V.percentual(e.encargos_patronais, `${caminho}.encargos_patronais`, 0, 100);
  V.percentual(e.taxa_saida_anual, `${caminho}.taxa_saida_anual`, 0, 50);
  if (V.dinheiro(e.tolerancia_conferencia, `${caminho}.tolerancia_conferencia`) && centavosDeTexto(e.tolerancia_conferencia) > 100n) {
    V.erro("VALOR_FORA_DO_LIMITE", `${caminho}.tolerancia_conferencia: no máximo R$ 1,00.`, `${caminho}.tolerancia_conferencia`);
  }
  V.booleano(e.fixa_integra_remuneracao, `${caminho}.fixa_integra_remuneracao`);
  if (e.protecao !== undefined && V.objeto(e.protecao, `${caminho}.protecao`, ["k_minimo"])) {
    V.inteiro(e.protecao.k_minimo, `${caminho}.protecao.k_minimo`, K_LIMITE_MIN, K_LIMITE_MAX);
  }
  if (Object.hasOwn(e, "inativos")) validarInativos(V, e.inativos, `${caminho}.inativos`);
  if (Object.hasOwn(e, "lrf")) validarLrf(V, e.lrf, `${caminho}.lrf`, e);
  if (Object.hasOwn(e, "calendario")) validarCalendario(V, e.calendario, `${caminho}.calendario`);
  if (Object.hasOwn(e, "sensibilidade")) validarSensibilidadeForma(V, e.sensibilidade, `${caminho}.sensibilidade`);
  validarPacotesForma(V, e, caminho);
  if (Object.hasOwn(e, "logos")) validarLogosForma(V, e.logos, `${caminho}.logos`);
  if (typeof e.notas === "string") V.texto(e.notas, `${caminho}.notas`, LIMITES.notas, { rotulo: false, permitirQuebra: true, min: 0 });
  else V.erro("FORMATO_INVALIDO", `${caminho}.notas: deve ser texto.`, `${caminho}.notas`);

  // 13º salário
  const cd = `${caminho}.decimo_terceiro`;
  if (V.objeto(e.decimo_terceiro, cd, ["ativo", "mes_primeira_parcela", "pct_primeira_parcela"])) {
    const d = e.decimo_terceiro;
    const okAtivo = V.booleano(d.ativo, `${cd}.ativo`);
    const okPct = V.percentual(d.pct_primeira_parcela, `${cd}.pct_primeira_parcela`, 0, 100, { exclusivoMin: true });
    if (d.mes_primeira_parcela !== null) {
      const okMes = V.inteiro(d.mes_primeira_parcela, `${cd}.mes_primeira_parcela`, 1, 11);
      if (okAtivo && d.ativo && okMes && okPct && microPercentual(d.pct_primeira_parcela) * 12 > d.mes_primeira_parcela * 100 * MICRO) {
        V.erro("PRIMEIRA_PARCELA_13_EXCEDE",
          `${cd}.pct_primeira_parcela: a 1ª parcela (${d.pct_primeira_parcela}%) passa de ${d.mes_primeira_parcela}/12 da remuneração; com 1ª parcela no mês ${d.mes_primeira_parcela} o máximo é ${(d.mes_primeira_parcela * 100 / 12).toFixed(2)}%.`,
          `${cd}.pct_primeira_parcela`);
      }
    }
  }
  // 1/3 de férias
  const cf = `${caminho}.ferias_terco`;
  if (V.objeto(e.ferias_terco, cf, ["ativo", "distribuicao", "meses"])) {
    const f = e.ferias_terco;
    V.booleano(f.ativo, `${cf}.ativo`);
    const okDist = V.enumeracao(f.distribuicao, `${cf}.distribuicao`, ["uniforme", "concentrada"]);
    if (V.lista(f.meses, `${cf}.meses`, 0, 12)) {
      if (okDist && f.distribuicao === "uniforme" && f.meses.length > 0) {
        V.erro("VALOR_FORA_DO_LIMITE", `${cf}.meses: na distribuição uniforme a lista de meses deve ficar vazia.`, `${cf}.meses`);
      }
      let soma = 0;
      let todos = true;
      const vistos = new Set();
      f.meses.forEach((m, i) => {
        const c = `${cf}.meses[${i}]`;
        if (!V.objeto(m, c, ["mes", "percentual"])) {
          todos = false;
          return;
        }
        if (!V.inteiro(m.mes, `${c}.mes`, 1, 12)) todos = false;
        else {
          if (vistos.has(m.mes)) {
            V.erro("VALOR_DUPLICADO", `${c}.mes: o mês ${m.mes} aparece mais de uma vez.`, `${c}.mes`);
            todos = false;
          }
          vistos.add(m.mes);
        }
        if (V.percentual(m.percentual, `${c}.percentual`, 0, 100)) soma += microPercentual(m.percentual);
        else todos = false;
      });
      if (okDist && f.distribuicao === "concentrada" && todos && f.ativo === true) {
        if (f.meses.length === 0 || soma !== 100 * MICRO) {
          V.erro("FERIAS_NAO_SOMAM_100", `${cf}.meses: os percentuais das férias devem somar 100% (somam ${(soma / MICRO).toFixed(6).replace(/\.?0+$/, "")}%).`, `${cf}.meses`);
        }
      }
    }
  }
  const ci = `${caminho}.encargos_incidem`;
  if (V.objeto(e.encargos_incidem, ci, ["decimo_terceiro", "terco_ferias"])) {
    V.booleano(e.encargos_incidem.decimo_terceiro, `${ci}.decimo_terceiro`);
    V.booleano(e.encargos_incidem.terco_ferias, `${ci}.terco_ferias`);
  }
}

// ------------------------------------------------------------------------------------------- regras do cenário

function validarEixos(V, eixos, caminho) {
  const info = [null, null];
  if (!V.lista(eixos, caminho, 2, 2)) return null;
  for (let k = 0; k < 2; k++) {
    const c = `${caminho}[${k}]`;
    if (!V.objeto(eixos[k], c, ["nome", "rotulos"])) return null;
    V.texto(eixos[k].nome, `${c}.nome`, LIMITES.nomeEixo);
    if (!V.lista(eixos[k].rotulos, `${c}.rotulos`, 1, LIMITES.rotulosPorEixo)) return null;
    const vistos = new Set();
    let ok = true;
    eixos[k].rotulos.forEach((r, i) => {
      if (!V.texto(r, `${c}.rotulos[${i}]`, LIMITES.rotulo)) ok = false;
      else if (vistos.has(r)) {
        V.erro("VALOR_DUPLICADO", `${c}.rotulos[${i}]: o rótulo ${citar(r)} se repete no eixo.`, `${c}.rotulos[${i}]`);
        ok = false;
      }
      vistos.add(r);
    });
    if (!ok) return null;
    info[k] = eixos[k].rotulos;
  }
  return info;
}

function validarPctEixo(V, spec, caminho, n, rotulosOutro, aceitaFaixas) {
  if (!ehObjeto(spec)) {
    V.erro("GERADOR_INVALIDO", `${caminho}: informe constante, lista ou faixas.`, caminho);
    return;
  }
  const chaves = Object.keys(spec);
  if (chaves.length !== 1 || !["constante", "lista", "faixas"].includes(chaves[0])) {
    if (chaves.some((k) => CHAVES_PROIBIDAS.has(k))) V.erro("CAMPO_PROIBIDO", `${caminho}: chave não aceita.`, caminho);
    else V.erro("GERADOR_INVALIDO", `${caminho}: informe exatamente uma destas formas: constante, lista ou faixas.`, caminho);
    return;
  }
  const faixaPct = (v, c) => V.percentual(v, c, -50, 100);
  if (chaves[0] === "constante") faixaPct(spec.constante, `${caminho}.constante`);
  else if (chaves[0] === "lista") {
    if (!Array.isArray(spec.lista) || spec.lista.length !== n - 1) {
      V.erro("GERADOR_INVALIDO", `${caminho}.lista: deve ter ${n - 1} percentuais (um por passo entre posições).`, `${caminho}.lista`);
      return;
    }
    spec.lista.forEach((p, i) => faixaPct(p, `${caminho}.lista[${i}]`));
  } else {
    if (!aceitaFaixas) {
      V.erro("GERADOR_INVALIDO", `${caminho}: faixas só valem para o eixo 2 (percentual por faixa de posições do eixo 1).`, caminho);
      return;
    }
    if (!V.lista(spec.faixas, `${caminho}.faixas`, 1, LIMITES.rotulosPorEixo)) return;
    const idx = new Map(rotulosOutro.map((r, i) => [r, i]));
    const cobertura = new Array(rotulosOutro.length).fill(0);
    spec.faixas.forEach((f, i) => {
      const c = `${caminho}.faixas[${i}]`;
      if (!V.objeto(f, c, ["de", "ate", "percentual"])) return;
      faixaPct(f.percentual, `${c}.percentual`);
      const a = typeof f.de === "string" ? idx.get(f.de) : undefined;
      const b = typeof f.ate === "string" ? idx.get(f.ate) : undefined;
      if (a === undefined) V.erro("POSICAO_INEXISTENTE", `${c}.de: rótulo inexistente no eixo 1 (${citar(f.de)}).`, `${c}.de`);
      if (b === undefined) V.erro("POSICAO_INEXISTENTE", `${c}.ate: rótulo inexistente no eixo 1 (${citar(f.ate)}).`, `${c}.ate`);
      if (a !== undefined && b !== undefined) {
        if (a > b) V.erro("GERADOR_INVALIDO", `${c}: a faixa começa depois de onde termina.`, c);
        else for (let k = a; k <= b; k++) cobertura[k]++;
      }
    });
    cobertura.forEach((q, k) => {
      if (q !== 1) V.erro("GERADOR_INVALIDO", `${caminho}.faixas: a posição ${citar(rotulosOutro[k])} do eixo 1 deve estar em exatamente uma faixa (está em ${q}).`, `${caminho}.faixas`);
    });
  }
}

/** Valida o corpo de uma tabela (digitada ou gerador) contra os rótulos dos eixos; `c` é o caminho do objeto que a traz. */
function validarCorpoTabela(V, v, c, info) {
  if (!V.enumeracao(v.modo, `${c}.modo`, ["digitada", "gerador"])) return;
  const outro = v.modo === "digitada" ? "gerador" : "valores";
  if (Object.hasOwn(v, outro) && v[outro] !== null) V.erro("CAMPO_DESCONHECIDO", `${c}.${outro}: não se usa no modo "${v.modo}".`, `${c}.${outro}`);
  if (!info) return;
  if (v.modo === "digitada") {
    if (!Object.hasOwn(v, "valores")) return V.erro("CAMPO_AUSENTE", `${c}: falta o campo "valores".`, c);
    const [r1, r2] = info;
    if (!Array.isArray(v.valores) || v.valores.length !== r1.length) {
      return V.erro("FORMATO_INVALIDO", `${c}.valores: deve ter ${r1.length} linhas (uma por posição do eixo 1).`, `${c}.valores`);
    }
    v.valores.forEach((linha, a) => {
      if (!Array.isArray(linha) || linha.length !== r2.length) {
        return V.erro("FORMATO_INVALIDO", `${c}.valores[${a}]: deve ter ${r2.length} valores (um por posição do eixo 2).`, `${c}.valores[${a}]`);
      }
      linha.forEach((x, b) => V.dinheiro(x, `${c}.valores[${a}][${b}]`, { positivo: true }));
    });
  } else {
    if (!Object.hasOwn(v, "gerador")) return V.erro("CAMPO_AUSENTE", `${c}: falta o campo "gerador".`, c);
    const cg = `${c}.gerador`;
    if (!V.objeto(v.gerador, cg, ["valor_base", "pct_eixo1", "pct_eixo2"])) return;
    V.dinheiro(v.gerador.valor_base, `${cg}.valor_base`, { positivo: true });
    validarPctEixo(V, v.gerador.pct_eixo1, `${cg}.pct_eixo1`, info[0].length, info[1], false);
    validarPctEixo(V, v.gerador.pct_eixo2, `${cg}.pct_eixo2`, info[1].length, info[0], true);
  }
}

/**
 * Versões de tabela de um cenário. Duas formas: a da v1 (uma tabela: `carga_horaria` nulo, `modo` e `gerador` ou `valores`)
 * e a da v2 (`tabelas`: uma por carga horária da carreira, #14). `cargas` = cargas da carreira ([] = sem tabelas por carga);
 * `rotulo` diz de quem é a versão nas mensagens ("cenário X" ou "proposta X").
 */
function validarVersoes(V, versoes, caminho, info, cargas = [], rotulo = "cenário") {
  if (!V.lista(versoes, caminho, 1, LIMITES.versoes)) return null;
  const inicios = new Set();
  const lista = [];
  versoes.forEach((v, i) => {
    const c = `${caminho}[${i}]`;
    const novo = ehObjeto(v) && Object.hasOwn(v, "tabelas");
    const todas = ["inicio_vigencia", "referencia_valores", "carga_horaria", "modo", "gerador", "valores", "tabelas"];
    if (!V.objeto(v, c, todas, novo ? ["inicio_vigencia", "referencia_valores", "tabelas"] : ["inicio_vigencia", "referencia_valores", "carga_horaria", "modo"])) return;
    const okIni = V.mes(v.inicio_vigencia, `${c}.inicio_vigencia`);
    V.mes(v.referencia_valores, `${c}.referencia_valores`);
    if (okIni) {
      if (inicios.has(v.inicio_vigencia)) V.erro("VALOR_DUPLICADO", `${c}.inicio_vigencia: já existe versão que começa em ${v.inicio_vigencia}.`, `${c}.inicio_vigencia`);
      inicios.add(v.inicio_vigencia);
      lista.push(v.inicio_vigencia);
    }
    const faltaCarga = (h) => V.erro("TABELA_CARGA_AUSENTE", `${rotulo}, versão de ${okIni ? v.inicio_vigencia : "data inválida"}: falta a tabela da carga de ${h} h.`, `${c}.tabelas`);
    if (novo) {
      for (const k of ["carga_horaria", "modo", "gerador", "valores"]) {
        if (Object.hasOwn(v, k)) V.erro("CAMPO_DESCONHECIDO", `${c}.${k}: com "tabelas", esse campo fica dentro de cada tabela.`, `${c}.${k}`);
      }
      if (!V.lista(v.tabelas, `${c}.tabelas`, 1, Math.max(1, LIMITES.cargasPorCarreira))) return;
      const vistas = new Set();
      v.tabelas.forEach((t, k) => {
        const ct = `${c}.tabelas[${k}]`;
        if (!V.objeto(t, ct, ["carga_horaria", "modo", "gerador", "valores"], ["carga_horaria", "modo"])) return;
        if (cargas === null) {
          // a lista de cargas da carreira está errada (já relatado): as cargas das tabelas não têm com o que ser comparadas
        } else if (cargas.length === 0) {
          if (t.carga_horaria !== null) V.erro("CARGA_HORARIA_INVALIDA", `${ct}.carga_horaria: a carreira não tem tabelas por carga (deixe nulo).`, `${ct}.carga_horaria`);
        } else if (!Number.isSafeInteger(t.carga_horaria) || !cargas.includes(t.carga_horaria)) {
          V.erro("CARGA_HORARIA_INVALIDA", `${ct}.carga_horaria: ${t.carga_horaria === null ? "informe a carga" : `${citar(t.carga_horaria)} h não é uma das cargas da carreira`} (${cargas.join(", ")}).`, `${ct}.carga_horaria`);
        } else if (vistas.has(t.carga_horaria)) V.erro("VALOR_DUPLICADO", `${ct}.carga_horaria: já existe tabela da carga de ${t.carga_horaria} h nesta versão.`, `${ct}.carga_horaria`);
        else vistas.add(t.carga_horaria);
        validarCorpoTabela(V, t, ct, info);
      });
      if (cargas === null) return;
      if (cargas.length === 0 ? v.tabelas.length !== 1 : false) V.erro("FORMATO_INVALIDO", `${c}.tabelas: sem cargas na carreira, a versão traz uma tabela só.`, `${c}.tabelas`);
      else for (const h of cargas) if (!vistas.has(h)) faltaCarga(h);
      return;
    }
    if (v.carga_horaria !== null) {
      V.erro("VALOR_FORA_DO_LIMITE", `${c}.carga_horaria: na forma antiga a versão tem uma tabela só (carga nula); para tabelas por carga horária use "tabelas".`, `${c}.carga_horaria`);
    }
    if (cargas !== null) for (const h of cargas) faltaCarga(h);
    validarCorpoTabela(V, v, c, info);
  });
  return lista;
}

function validarAposTopo(V, a, c) {
  if (!V.objeto(a, c, ["pct", "cada_meses", "max_vezes", "forma", "desde", "ate"], ["pct", "cada_meses", "max_vezes", "forma"])) return;
  validarJanela(V, a, c, "ganho depois do topo");
  const intervalo = (campo, ok, faixa) => {
    if (!ok) V.erro("APOS_TOPO_INVALIDO", `${c}.${campo}: ganho depois do topo: ${campo} deve estar entre ${faixa}.`, `${c}.${campo}`);
  };
  intervalo("pct", percentualValido(a.pct) && microPercentual(a.pct) > 0 && microPercentual(a.pct) <= 100 * MICRO, "0 (exclusive) e 100, com até 6 casas, em texto");
  const inteiro = (x, max) => typeof x === "number" && Number.isSafeInteger(x) && x >= 1 && x <= max;
  intervalo("cada_meses", inteiro(a.cada_meses, LIMITES.aposTopoCadaMax), `1 e ${LIMITES.aposTopoCadaMax.toLocaleString("pt-BR")}`);
  intervalo("max_vezes", inteiro(a.max_vezes, LIMITES.aposTopoVezesMax), `1 e ${LIMITES.aposTopoVezesMax}`);
  if (a.forma !== "somado" && a.forma !== "composto") {
    V.erro("APOS_TOPO_INVALIDO", `${c}.forma: ganho depois do topo: escolha somado ou composto (a lei da carreira diz qual).`, `${c}.forma`);
  }
}

/** Estágio probatório (#11) de um cenário: `ids` = ids das trilhas do cenário. */
function validarEstagio(V, e, c, ids) {
  if (!V.objeto(e, c, ["duracao_meses", "atraso_efeito_meses", "efeito", "trilhas"])) return;
  const E = (campo, msg) => V.erro("ESTAGIO_INVALIDO", `${c}.${campo}: estágio probatório: ${msg}.`, `${c}.${campo}`);
  const inteiro = (x, min, max) => typeof x === "number" && Number.isSafeInteger(x) && x >= min && x <= max;
  if (!inteiro(e.duracao_meses, 1, LIMITES.duracaoEstagioMax)) E("duracao_meses", `duração deve ser de 1 a ${LIMITES.duracaoEstagioMax} meses`);
  if (!inteiro(e.atraso_efeito_meses, 0, LIMITES.atrasoMax)) E("atraso_efeito_meses", `o atraso do efeito deve ser de 0 a ${LIMITES.atrasoMax} meses`);
  const ce = `${c}.efeito`;
  if (V.objeto(e.efeito, ce, ["eixo", "passos", "taxa_exito", "regra_posicao_outro_eixo"])) {
    const f = e.efeito;
    if (!inteiro(f.passos, 0, LIMITES.passosMax)) E("efeito.passos", `os passos do efeito devem ser de 0 a ${LIMITES.passosMax} (0 = só bloqueios)`);
    else if (f.passos >= 1 && f.eixo !== 1 && f.eixo !== 2) E("efeito.eixo", "informe o eixo do efeito");
    else if (f.eixo !== null && f.eixo !== 1 && f.eixo !== 2) E("efeito.eixo", "o eixo do efeito deve ser 1 ou 2");
    if (percentualValido(f.taxa_exito)) {
      if (microPercentual(f.taxa_exito) < 0 || microPercentual(f.taxa_exito) > 100 * MICRO) E("efeito.taxa_exito", "a taxa de êxito do efeito deve ficar entre 0% e 100%");
    } else E("efeito.taxa_exito", "use um percentual como texto, com ponto e até 6 casas (ex.: \"100\")");
    V.enumeracao(f.regra_posicao_outro_eixo, `${ce}.regra_posicao_outro_eixo`, ["manter", "primeiro_maior"]);
  }
  if (V.lista(e.trilhas, `${c}.trilhas`, 0, LIMITES.trilhas)) {
    const vistas = new Set();
    e.trilhas.forEach((t, i) => {
      const ct = `${c}.trilhas[${i}]`;
      if (!V.objeto(t, ct, ["trilha", "modo"])) return;
      if (typeof t.trilha !== "string" || !ids.has(t.trilha)) E(`trilhas[${i}].trilha`, `trilha ${citar(t.trilha)} não existe no cenário`);
      else if (vistas.has(t.trilha)) V.erro("VALOR_DUPLICADO", `${ct}.trilha: a trilha ${citar(t.trilha)} se repete.`, `${ct}.trilha`);
      else vistas.add(t.trilha);
      V.enumeracao(t.modo, `${ct}.modo`, ["livre", "adia", "inicia_apos"]);
    });
  }
}

const RE_ID_TRILHA_NOVO = /^[a-z0-9_]{1,20}$/;

/**
 * Janela de um mecanismo (#25; regras v2, seção 12): `desde` e `ate` (AAAA-MM, opcionais; ausente ou nulo = sem limite), `desde` não
 * posterior a `ate`. `nome` diz de quem é a janela nas mensagens.
 */
function validarJanela(V, obj, c, nome) {
  let ok = true;
  for (const campo of ["desde", "ate"]) {
    if (Object.hasOwn(obj, campo) && obj[campo] !== null && !V.mes(obj[campo], `${c}.${campo}`)) ok = false;
  }
  if (ok && typeof obj.desde === "string" && typeof obj.ate === "string" && indiceMes(obj.desde) > indiceMes(obj.ate)) {
    V.erro("JANELA_INVALIDA", `${c}: mecanismo ${citar(nome)}: a data inicial é posterior à final.`, c);
  }
}

function validarTrilhas(V, trilhas, caminho, anos = null) {
  const ids = new Map();
  if (Array.isArray(trilhas) && trilhas.length > LIMITES.trilhas) {
    V.erro("TRILHA_INVALIDA", `${caminho}: no máximo ${LIMITES.trilhas} trilhas por cenário (tem ${trilhas.length}).`, caminho);
    return ids;
  }
  if (!V.lista(trilhas, caminho, 0, LIMITES.trilhas)) return ids;
  // formato novo do id (#19): vale quando o cenário usa o que a v1 não aceitava (mais de 2 trilhas ou duas no mesmo eixo)
  const porEixo = [0, 0, 0];
  for (const t of trilhas) if (ehObjeto(t) && (t.eixo === 1 || t.eixo === 2)) porEixo[t.eixo]++;
  const usaV2 = trilhas.length > 2 || porEixo[1] > 1 || porEixo[2] > 1;
  let comTopo = 0;
  let comCota = 0;
  trilhas.forEach((t, i) => {
    const c = `${caminho}[${i}]`;
    if (!ehObjeto(t)) return V.erro("FORMATO_INVALIDO", `${c}: deve ser um objeto.`, c);
    if (!Object.hasOwn(t, "eixo")) V.erro("CAMPO_AUSENTE", `${c}: trilha sem eixo.`, c);
    if (!V.objeto(t, c, ["id", "eixo", "passos", "intersticio_meses", "taxa_exito", "atraso_efeito_meses", "regra_posicao_outro_eixo", "primeiro_intersticio_meses", "apos_topo", "desde", "ate", "cota"],
      ["id", "passos", "intersticio_meses", "taxa_exito", "atraso_efeito_meses", "regra_posicao_outro_eixo"].concat(Object.hasOwn(t, "eixo") ? ["eixo"] : []))) {
      return;
    }
    if (typeof t.id === "string" && RE_ID.test(t.id)) {
      if (ids.has(t.id)) V.erro("VALOR_DUPLICADO", `${c}.id: o id ${citar(t.id)} se repete.`, `${c}.id`);
      else if (usaV2 && !RE_ID_TRILHA_NOVO.test(t.id)) V.erro("TRILHA_INVALIDA", `${c}.id: trilha: id deve ter de 1 a ${LIMITES.idTrilhaMax} caracteres a-z, 0-9 e _, único na carreira.`, `${c}.id`);
      ids.set(t.id, i);
    } else V.erro("FORMATO_INVALIDO", `${c}.id: use 1 a 32 caracteres (letras, números, _ ou -), começando por letra ou número.`, `${c}.id`);
    V.inteiro(t.eixo, `${c}.eixo`, 1, 2);
    V.inteiro(t.passos, `${c}.passos`, 1, LIMITES.passosMax);
    if (typeof t.intersticio_meses === "number" && Number.isSafeInteger(t.intersticio_meses) && t.intersticio_meses < 1) {
      V.erro("TRILHA_INVALIDA", `${c}.intersticio_meses: o interstício deve ser de pelo menos 1 mês.`, `${c}.intersticio_meses`);
    } else V.inteiro(t.intersticio_meses, `${c}.intersticio_meses`, 1, LIMITES.intersticioMax);
    if (percentualValido(t.taxa_exito) && (microPercentual(t.taxa_exito) < 0 || microPercentual(t.taxa_exito) > 100 * MICRO)) {
      V.erro("TRILHA_INVALIDA", `${c}.taxa_exito: a taxa de êxito deve ficar entre 0% e 100% (valor ${t.taxa_exito}).`, `${c}.taxa_exito`);
    } else V.percentual(t.taxa_exito, `${c}.taxa_exito`, 0, 100);
    const at = t.atraso_efeito_meses;
    if (atrasoEhDecimal(at) || (typeof at === "number" && (!Number.isFinite(at) || at < 0)) || typeof at === "string") {
      // atraso médio decimal (etapa 7, #18; regras de população, 9.1): de 0 a 36 com até 2 casas. Texto e negativo também caem aqui,
      // para a mensagem dizer a regra (inteiro de 0 a 120 ou decimal de 0 a 36 com até 2 casas)
      if (typeof at === "string" || !atrasoDecimalValido(at)) V.erro("ATRASO_DECIMAL_INVALIDO", `${c}.atraso_efeito_meses: informe o atraso em meses: inteiro de 0 a ${LIMITES.atrasoMax} ou, com casas decimais, de 0 a ${ATRASO_DECIMAL_MAX} com até 2 casas${typeof at === "string" ? "" : ` (valor ${at})`}.`, `${c}.atraso_efeito_meses`);
    } else V.inteiro(at, `${c}.atraso_efeito_meses`, 0, LIMITES.atrasoMax);
    V.enumeracao(t.regra_posicao_outro_eixo, `${c}.regra_posicao_outro_eixo`, ["manter", "primeiro_maior"]);
    // primeiro interstício diferente (#13): vazio (nulo) = igual ao interstício; 0 vale só aqui
    if (Object.hasOwn(t, "primeiro_intersticio_meses") && t.primeiro_intersticio_meses !== null) {
      const p = t.primeiro_intersticio_meses;
      if (!Number.isSafeInteger(p) || p < 0 || p > LIMITES.primeiroIntersticioMax) {
        V.erro("TRILHA_INVALIDA", `${c}.primeiro_intersticio_meses: trilha ${citar(t.id)}: primeiro interstício deve ser de 0 a ${LIMITES.primeiroIntersticioMax.toLocaleString("pt-BR")} meses.`, `${c}.primeiro_intersticio_meses`);
      }
    }
    validarJanela(V, t, c, typeof t.id === "string" ? t.id : "trilha");
    // ganho depois do topo (#12): no máximo uma trilha por cenário; a forma (somado ou composto) é escolha da carreira, sem padrão
    if (Object.hasOwn(t, "apos_topo") && t.apos_topo !== null) {
      const ca = `${c}.apos_topo`;
      if (comTopo > 0) V.erro("APOS_TOPO_INVALIDO", `${ca}: ganho depois do topo: só uma trilha por cenário pode tê-lo.`, ca);
      comTopo++;
      validarAposTopo(V, t.apos_topo, ca);
    }
    // cota e vagas (#20): no máximo uma trilha com cota ativa por cenário
    if (Object.hasOwn(t, "cota") && t.cota !== null && validarCota(V, t.cota, `${c}.cota`, anos) && ++comCota > 1) {
      V.erro("COTA_DUAS_TRILHAS", `${c}.cota: só uma trilha por cenário pode ter cota.`, `${c}.cota`);
    }
  });
  return ids;
}

/** Parcela por faixas de avaliações (ADE, #21; regras v2, seção 9.1). `nomesTempo` = nomes das parcelas por tempo do cenário. */
function validarParcelaAde(V, p, c) {
  const E = (campo, msg) => V.erro("FORMATO_INVALIDO", `${c}.${campo}: parcela ${citar(typeof p.nome === "string" ? p.nome : "ADE")}: ${msg}.`, `${c}.${campo}`);
  if (V.lista(p.faixas, `${c}.faixas`, 1, LIMITES.faixasAde)) {
    let ok = true;
    p.faixas.forEach((f, i) => {
      const cf = `${c}.faixas[${i}]`;
      if (!V.objeto(f, cf, ["avaliacoes_minimas", "pct"])) return void (ok = false);
      if (!V.inteiro(f.avaliacoes_minimas, `${cf}.avaliacoes_minimas`, 1, LIMITES.avaliacoesMax)) ok = false;
      if (!V.percentual(f.pct, `${cf}.pct`, 0, 100, { exclusivoMin: true })) ok = false;
    });
    if (ok) {
      for (let i = 1; i < p.faixas.length; i++) {
        if (p.faixas[i].avaliacoes_minimas <= p.faixas[i - 1].avaliacoes_minimas || microPercentual(p.faixas[i].pct) <= microPercentual(p.faixas[i - 1].pct)) {
          E("faixas", "faixas devem ter avaliações e percentuais crescentes");
          break;
        }
      }
    }
  }
  if (typeof p.mes_avaliacao === "number" && Number.isSafeInteger(p.mes_avaliacao) && (p.mes_avaliacao < 1 || p.mes_avaliacao > 12)) {
    V.erro("VALOR_FORA_DO_LIMITE", `${c}.mes_avaliacao: parcela ${citar(typeof p.nome === "string" ? p.nome : "ADE")}: mês de avaliação deve ser de 1 a 12.`, `${c}.mes_avaliacao`);
  } else V.inteiro(p.mes_avaliacao, `${c}.mes_avaliacao`, 1, 12);
  if (Object.hasOwn(p, "taxa_satisfatoria")) V.percentual(p.taxa_satisfatoria, `${c}.taxa_satisfatoria`, 0, 100);
  if (Object.hasOwn(p, "exige_ultima_satisfatoria")) V.booleano(p.exige_ultima_satisfatoria, `${c}.exige_ultima_satisfatoria`);
  // `pct_do_maximo`: obrigatório e sem padrão (decisão do usuário, 2026-12-15); a tela pede o valor e a memória o mostra
  if (!Object.hasOwn(p, "pct_do_maximo") || p.pct_do_maximo === null) {
    V.erro("CAMPO_AUSENTE", `${c}.pct_do_maximo: parcela ${citar(typeof p.nome === "string" ? p.nome : "ADE")}: informe que percentual da tabela de faixas vira valor efetivo (sem padrão).`, `${c}.pct_do_maximo`);
  } else V.percentual(p.pct_do_maximo, `${c}.pct_do_maximo`, 0, 100);
  if (Object.hasOwn(p, "teto_conjunto") && p.teto_conjunto !== null) {
    const ct = `${c}.teto_conjunto`;
    if (V.objeto(p.teto_conjunto, ct, ["com_parcelas", "pct_max"])) {
      V.lista(p.teto_conjunto.com_parcelas, `${ct}.com_parcelas`, 1, LIMITES.parcelas);
      V.percentual(p.teto_conjunto.pct_max, `${ct}.pct_max`, 0, LIMITES.tetoConjuntoPctMax, { exclusivoMin: true });
    }
  }
}

function validarParcelas(V, parcelas, caminho) {
  if (!V.lista(parcelas, caminho, 0, LIMITES.parcelas)) return;
  const codigos = new Set();
  let nAde = 0;
  parcelas.forEach((p, i) => {
    const c = `${caminho}[${i}]`;
    if (!ehObjeto(p)) return V.erro("FORMATO_INVALIDO", `${c}: deve ser um objeto.`, c);
    const tipo = p.tipo;
    const base = ["nome", "tipo", "integra_remuneracao", "so_apos_estagio", "desde", "ate", "aplica_coortes"];
    const extra = tipo === "titulacao" ? ["codigos"] : tipo === "tempo" ? ["pct_por_bloco", "bloco_meses", "max_blocos"]
      : ["faixas", "mes_avaliacao", "taxa_satisfatoria", "exige_ultima_satisfatoria", "pct_do_maximo", "teto_conjunto"];
    const obrigatorias = tipo === "faixas_avaliacoes" ? ["faixas", "mes_avaliacao"] : extra;
    if (!V.enumeracao(tipo, `${c}.tipo`, ["titulacao", "tempo", "faixas_avaliacoes"])) return;
    if (!V.objeto(p, c, base.concat(extra), ["nome", "tipo", "integra_remuneracao"].concat(obrigatorias))) return;
    V.texto(p.nome, `${c}.nome`, LIMITES.nomeParcela);
    V.booleano(p.integra_remuneracao, `${c}.integra_remuneracao`);
    if (Object.hasOwn(p, "so_apos_estagio")) V.booleano(p.so_apos_estagio, `${c}.so_apos_estagio`);
    if (Object.hasOwn(p, "aplica_coortes") && V.lista(p.aplica_coortes, `${c}.aplica_coortes`, 0, 12)) {
      p.aplica_coortes.forEach((k, j) => { if (typeof k !== "string" || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,11}$/.test(k)) V.erro("COORTE_INVALIDA", `${c}.aplica_coortes[${j}]: código de coorte inválido.`, `${c}.aplica_coortes[${j}]`); });
    }
    validarJanela(V, p, c, typeof p.nome === "string" ? p.nome : "parcela");
    if (tipo === "faixas_avaliacoes") {
      if (++nAde > 1) V.erro("FORMATO_INVALIDO", `${c}: só pode haver uma parcela por faixas de avaliações por cenário.`, c);
      validarParcelaAde(V, p, c);
    } else if (tipo === "titulacao") {
      const cc = `${c}.codigos`;
      if (!V.objeto(p.codigos, cc, Object.keys(ehObjeto(p.codigos) ? p.codigos : {}), [])) return;
      const chaves = Object.keys(p.codigos);
      if (chaves.length > LIMITES.codigosPorParcela) {
        return V.erro("VALOR_FORA_DO_LIMITE", `${cc}: no máximo ${LIMITES.codigosPorParcela} códigos por parcela.`, cc);
      }
      for (const cod of chaves) {
        if (CHAVES_PROIBIDAS.has(cod)) continue; // já relatado por `objeto`
        if (!RE_CODIGO_TIT.test(cod)) V.erro("FORMATO_INVALIDO", `${cc}: o código ${citar(cod)} é inválido (1 a 20 caracteres: letras, números, _ ou -, começando por letra ou número).`, cc);
        else if (codigos.has(cod)) V.erro("VALOR_DUPLICADO", `${cc}: o código ${citar(cod)} já existe em outra parcela.`, cc);
        codigos.add(cod);
        V.percentual(p.codigos[cod], `${cc}.${cod}`, 0, 100);
      }
    } else {
      V.percentual(p.pct_por_bloco, `${c}.pct_por_bloco`, 0, 100);
      V.inteiro(p.bloco_meses, `${c}.bloco_meses`, 1, LIMITES.blocoMesesMax);
      V.inteiro(p.max_blocos, `${c}.max_blocos`, 1, LIMITES.maxBlocosMax);
    }
  });
  // teto conjunto do ADE: só parcelas por tempo
  const nomesTempo = new Set(parcelas.filter((p) => ehObjeto(p) && p.tipo === "tempo" && typeof p.nome === "string").map((p) => p.nome));
  parcelas.forEach((p, i) => {
    if (!ehObjeto(p) || p.tipo !== "faixas_avaliacoes" || !ehObjeto(p.teto_conjunto) || !Array.isArray(p.teto_conjunto.com_parcelas)) return;
    p.teto_conjunto.com_parcelas.forEach((nome, k) => {
      if (typeof nome !== "string" || !nomesTempo.has(nome)) {
        V.erro("FORMATO_INVALIDO", `${caminho}[${i}].teto_conjunto.com_parcelas[${k}]: teto conjunto: ${citar(nome)} não é parcela por tempo.`, `${caminho}[${i}].teto_conjunto.com_parcelas[${k}]`);
      }
    });
  });
}

/** VPNI do cenário (#23; regras v2, seção 10.1): bloco opcional; os tipos que absorvem são obrigatórios e sem padrão. */
function validarVpni(V, v, c) {
  if (!ehObjeto(v)) return V.erro("FORMATO_INVALIDO", `${c}: deve ser um objeto ou nulo.`, c);
  const E = (campo, msg) => V.erro("VPNI_INVALIDA", `${campo ? `${c}.${campo}` : c}: ${msg}.`, campo ? `${c}.${campo}` : c);
  for (const k of Object.keys(v)) {
    if (CHAVES_PROIBIDAS.has(k)) V.erro("CAMPO_PROIBIDO", `${c}: a chave ${citar(k)} não é aceita.`, c);
    else if (!["tipos_que_absorvem", "absorcao_pct", "integra_remuneracao", "desde", "ate"].includes(k)) V.erro("CAMPO_DESCONHECIDO", `${c}: campo desconhecido ${citar(k)}.`, c);
  }
  if (!Object.hasOwn(v, "tipos_que_absorvem")) E("tipos_que_absorvem", "VPNI: informe quais tipos de aumento absorvem (lista vazia = nenhum)");
  else if (!Array.isArray(v.tipos_que_absorvem)) E("tipos_que_absorvem", "VPNI: informe quais tipos de aumento absorvem (lista vazia = nenhum)");
  else {
    const vistos = new Set();
    v.tipos_que_absorvem.forEach((t) => {
      if (typeof t !== "string" || !["movimento", "tabela_nova", "enquadramento", "revisao_geral"].includes(t) || vistos.has(t)) {
        E("tipos_que_absorvem", `VPNI: tipo de aumento ${citar(t)} desconhecido ou repetido`);
      }
      vistos.add(t);
    });
  }
  if (Object.hasOwn(v, "absorcao_pct") && !(percentualValido(v.absorcao_pct) && microPercentual(v.absorcao_pct) >= 0 && microPercentual(v.absorcao_pct) <= 100 * MICRO)) {
    E("absorcao_pct", "VPNI: absorção deve ser de 0 a 100%");
  }
  if (Object.hasOwn(v, "integra_remuneracao")) V.booleano(v.integra_remuneracao, `${c}.integra_remuneracao`);
  validarJanela(V, v, c, "VPNI");
}

function validarEnquadramento(V, enq, caminho, atual, prop) {
  if (!ehObjeto(enq) || !Object.hasOwn(enq, "tipo")) {
    return V.erro("ENQUADRAMENTO_INVALIDO", `${caminho}: informe o tipo de enquadramento.`, caminho);
  }
  if (!V.enumeracao(enq.tipo, `${caminho}.tipo`, ["mesma_posicao", "depara", "menor_valor_igual_ou_maior"])) return;
  const comuns = ["criterio", "eixo_prioridade", "saltos", "parcelamento_ganho"];
  if (enq.tipo !== "depara") {
    if (!V.objeto(enq, caminho, ["tipo", ...comuns], ["tipo"])) return;
    validarEnquadramentoAvancado(V, enq, caminho);
    if (enq.tipo === "mesma_posicao" && atual && prop) {
      const igual = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
      if (!igual(atual[0], prop[0]) || !igual(atual[1], prop[1])) {
        V.erro("ENQUADRAMENTO_INVALIDO", `${caminho}: "mesma posição" exige os mesmos rótulos, na mesma ordem, nos dois eixos do cenário atual e da proposta.`, caminho);
      }
    }
    return;
  }
  if (!V.objeto(enq, caminho, ["tipo", "mapa", ...comuns], ["tipo", "mapa"])) return;
  validarEnquadramentoAvancado(V, enq, caminho);
  if (!V.lista(enq.mapa, `${caminho}.mapa`, 1, LIMITES.mapaDepara)) return;
  if (!atual || !prop) return;
  const idxA = [new Map(atual[0].map((r, i) => [r, i])), new Map(atual[1].map((r, i) => [r, i]))];
  const idxP = [new Map(prop[0].map((r, i) => [r, i])), new Map(prop[1].map((r, i) => [r, i]))];
  const cobertas = new Set();
  enq.mapa.forEach((m, i) => {
    const c = `${caminho}.mapa[${i}]`;
    if (!V.objeto(m, c, ["de", "para"])) return;
    const par = (v, cc, idx, nome) => {
      if (!Array.isArray(v) || v.length !== 2 || v.some((x) => typeof x !== "string")) {
        V.erro("FORMATO_INVALIDO", `${cc}: informe [rótulo do eixo 1, rótulo do eixo 2].`, cc);
        return null;
      }
      const a = idx[0].get(v[0]);
      const b = idx[1].get(v[1]);
      if (a === undefined || b === undefined) {
        V.erro("POSICAO_INEXISTENTE", `${cc}: posição inexistente ${nome} (${citar(v[0])}, ${citar(v[1])}).`, cc);
        return null;
      }
      return [a, b];
    };
    const de = par(m.de, `${c}.de`, idxA, "no cenário atual");
    par(m.para, `${c}.para`, idxP, "na proposta");
    if (de) {
      const chave = de[0] * 1000 + de[1];
      if (cobertas.has(chave)) V.erro("VALOR_DUPLICADO", `${c}.de: a posição ${citar(m.de[0])}-${citar(m.de[1])} do cenário atual aparece mais de uma vez.`, `${c}.de`);
      cobertas.add(chave);
    }
  });
  const total = atual[0].length * atual[1].length;
  if (cobertas.size !== total) {
    V.erro("ENQUADRAMENTO_INVALIDO", `${caminho}.mapa: o "de-para" deve cobrir todas as ${total} posições do cenário atual (cobre ${cobertas.size}).`, `${caminho}.mapa`);
  }
}


/**
 * Enquadramento avançado (#28; regras v2, seção 14): critério de busca, saltos por tempo no cargo e parcelamento do ganho.
 * Tudo opcional; ausente ou nulo = enquadramento da v1.
 */
function validarEnquadramentoAvancado(V, enq, c) {
  const E = (campo, msg) => V.erro("ENQUADRAMENTO_INVALIDO", `${campo ? `${c}.${campo}` : c}: ${msg}.`, campo ? `${c}.${campo}` : c);
  const inteiro = (x, min, max) => typeof x === "number" && Number.isSafeInteger(x) && x >= min && x <= max;
  const tem = (k) => Object.hasOwn(enq, k) && enq[k] !== null;
  if (tem("criterio") || tem("eixo_prioridade")) {
    if (enq.tipo !== "menor_valor_igual_ou_maior") {
      V.erro("CAMPO_DESCONHECIDO", `${c}: "critério" e "eixo de prioridade" só valem no enquadramento por menor valor igual ou maior.`, c);
    } else if (!["menor_valor", "busca_por_eixo"].includes(enq.criterio ?? "menor_valor")) {
      E("criterio", "enquadramento: o critério deve ser menor_valor ou busca_por_eixo");
    } else if ((enq.criterio ?? "menor_valor") === "busca_por_eixo") {
      if (!tem("eixo_prioridade")) E("eixo_prioridade", "enquadramento: informe o eixo de prioridade da busca");
      else if (enq.eixo_prioridade !== 1 && enq.eixo_prioridade !== 2) E("eixo_prioridade", "enquadramento: o eixo de prioridade deve ser 1 ou 2");
    } else if (tem("eixo_prioridade")) V.erro("CAMPO_DESCONHECIDO", `${c}.eixo_prioridade: só vale com o critério busca_por_eixo.`, c);
  }
  if (tem("saltos")) {
    const cs = `${c}.saltos`;
    if (V.objeto(enq.saltos, cs, ["eixo", "faixas"])) {
      if (enq.saltos.eixo !== 1 && enq.saltos.eixo !== 2) E("saltos.eixo", "enquadramento: o eixo dos saltos deve ser 1 ou 2");
      if (V.lista(enq.saltos.faixas, `${cs}.faixas`, 1, LIMITES.faixasSalto)) {
        let ant = null;
        let ok = true;
        enq.saltos.faixas.forEach((f, i) => {
          if (!V.objeto(f, `${cs}.faixas[${i}]`, ["tempo_minimo_meses", "passos"])) {
            ok = false;
            return;
          }
          if (!inteiro(f.tempo_minimo_meses, 0, LIMITES.saltoTempoMax) || !inteiro(f.passos, 1, LIMITES.saltoPassosMax)) {
            E(`saltos.faixas[${i}]`, `enquadramento: o tempo deve ser de 0 a ${LIMITES.saltoTempoMax} meses e os passos de 1 a ${LIMITES.saltoPassosMax}`);
            ok = false;
          } else if (ant !== null && (f.tempo_minimo_meses <= ant.tempo_minimo_meses || f.passos <= ant.passos)) {
            E(`saltos.faixas[${i}]`, "enquadramento: faixas de salto devem ter tempo e passos crescentes");
            ok = false;
          }
          ant = f;
        });
        void ok;
      }
    }
  }
  if (tem("parcelamento_ganho")) {
    const cp = `${c}.parcelamento_ganho`;
    if (V.lista(enq.parcelamento_ganho, cp, 0, LIMITES.parcelamentoItens) && enq.parcelamento_ganho.length > 0) {
      const itens = enq.parcelamento_ganho;
      let ok = true;
      let ant = null;
      itens.forEach((it, i) => {
        const ci = `${cp}[${i}]`;
        if (!V.objeto(it, ci, ["meses_apos_vigencia", "pct_acumulado"])) {
          ok = false;
          return;
        }
        if (!inteiro(it.meses_apos_vigencia, 0, LIMITES.parcelamentoMesesMax)) {
          V.erro("VALOR_FORA_DO_LIMITE", `${ci}.meses_apos_vigencia: deve ser um inteiro de 0 a ${LIMITES.parcelamentoMesesMax}.`, `${ci}.meses_apos_vigencia`);
          ok = false;
        } else if (!V.percentual(it.pct_acumulado, `${ci}.pct_acumulado`, 0, 100)) ok = false;
        else if (ant !== null && (it.meses_apos_vigencia <= ant.meses_apos_vigencia || microPercentual(it.pct_acumulado) <= microPercentual(ant.pct_acumulado))) {
          E(`parcelamento_ganho[${i}]`, "parcelamento do ganho: meses e percentuais devem ser crescentes");
          ok = false;
        }
        if (ok) ant = it;
      });
      if (ok && (itens[0].meses_apos_vigencia !== 0 || microPercentual(itens[itens.length - 1].pct_acumulado) !== 100 * MICRO)) {
        E("parcelamento_ganho", "parcelamento do ganho: comece em 0 meses e termine em 100%");
      }
    }
  }
}

/** Eventos extraordinários de um cenário (#29; regras v2, seção 15). `trilhas`: ids das trilhas do cenário; `parcelas`: lista de parcelas. */
function validarEventos(V, eventos, c, trilhas, parcelas, mesPosicao) {
  if (Array.isArray(eventos) && eventos.length > LIMITES.eventos) return V.erro("EVENTO_INVALIDO", `${c}: no máximo ${LIMITES.eventos} eventos por cenário.`, c);
  if (!V.lista(eventos, c, 0, LIMITES.eventos)) return;
  const E = (caminho, msg) => V.erro("EVENTO_INVALIDO", `${caminho}: ${msg}.`, caminho);
  const incorporadas = new Set();
  const porNome = new Map((Array.isArray(parcelas) ? parcelas : []).filter((p) => ehObjeto(p) && typeof p.nome === "string").map((p) => [p.nome, p]));
  // a incorporação é feita por nome: com nomes repetidos só a primeira parcela seria incorporada e a outra continuaria a pagar percentual
  if (eventos.some((ev) => ehObjeto(ev) && ev.tipo === "incorporacao") && Array.isArray(parcelas)) {
    const nomes = new Set();
    const repetidos = new Set();
    for (const p of parcelas) if (ehObjeto(p) && typeof p.nome === "string") (nomes.has(p.nome) ? repetidos : nomes).add(p.nome);
    for (const nome of repetidos) E(c, `incorporação: o nome de parcela ${citar(nome)} se repete no cenário; use nomes diferentes`);
  }
  eventos.forEach((ev, i) => {
    const ce = `${c}[${i}]`;
    if (!ehObjeto(ev)) return V.erro("FORMATO_INVALIDO", `${ce}: deve ser um objeto.`, ce);
    if (!V.enumeracao(ev.tipo, `${ce}.tipo`, ["reinicio_contagem", "incorporacao"])) return;
    if (!V.objeto(ev, ce, ["mes", "tipo", ev.tipo === "reinicio_contagem" ? "trilhas" : "parcelas"], ev.tipo === "reinicio_contagem" ? ["mes", "tipo"] : ["mes", "tipo", "parcelas"])) return;
    if (V.mes(ev.mes, `${ce}.mes`) && typeof mesPosicao === "string" && mesValido(mesPosicao) && indiceMes(ev.mes) <= indiceMes(mesPosicao)) {
      E(`${ce}.mes`, "evento: o mês deve ser depois do mês da posição");
    }
    if (ev.tipo === "reinicio_contagem") {
      if (Object.hasOwn(ev, "trilhas") && ev.trilhas !== "todas") {
        if (!V.lista(ev.trilhas, `${ce}.trilhas`, 1, LIMITES.trilhas)) return;
        const vistas = new Set();
        ev.trilhas.forEach((id, k) => {
          if (typeof id !== "string" || !trilhas.has(id)) E(`${ce}.trilhas[${k}]`, `reinício: a trilha ${citar(id)} não existe no cenário`);
          else if (vistas.has(id)) E(`${ce}.trilhas[${k}]`, `reinício: a trilha ${citar(id)} se repete`);
          vistas.add(id);
        });
      }
      return;
    }
    if (!V.lista(ev.parcelas, `${ce}.parcelas`, 1, LIMITES.parcelas)) return;
    const integra = new Set();
    ev.parcelas.forEach((nome, k) => {
      const p = typeof nome === "string" ? porNome.get(nome) : undefined;
      if (p === undefined || (p.tipo !== "titulacao" && p.tipo !== "tempo")) E(`${ce}.parcelas[${k}]`, `incorporação: a parcela ${citar(nome)} não existe ou não pode ser incorporada`);
      else if (incorporadas.has(nome)) E(`${ce}.parcelas[${k}]`, `incorporação: a parcela ${citar(nome)} já foi incorporada em outro evento`);
      else {
        incorporadas.add(nome);
        integra.add(p.integra_remuneracao === true);
      }
    });
    if (integra.size > 1) E(`${ce}.parcelas`, "incorporação: as parcelas devem ter o mesmo valor de 'integra remuneração'");
  });
}

const RE_CODIGO_CARGO = /^[A-Za-z0-9][A-Za-z0-9_-]{0,19}$/;

/** Cargos de um cenário (#30; regras v2, seção 16): `eixos` = rótulos dos dois eixos do cenário. */
function validarCargos(V, cargos, c, eixos) {
  if (!V.lista(cargos, c, 0, LIMITES.cargos)) return;
  const vistos = new Set();
  cargos.forEach((g, i) => {
    const cg = `${c}[${i}]`;
    if (!V.objeto(g, cg, ["codigo", "nome", "posicao_eixo1", "posicao_eixo2"])) return;
    if (typeof g.codigo !== "string" || !RE_CODIGO_CARGO.test(g.codigo)) {
      V.erro("FORMATO_INVALIDO", `${cg}.codigo: use 1 a 20 caracteres (letras, números, _ ou -), começando por letra ou número.`, `${cg}.codigo`);
    } else if (vistos.has(g.codigo)) V.erro("VALOR_DUPLICADO", `${cg}.codigo: cargo ${citar(g.codigo)} repetido.`, `${cg}.codigo`);
    else vistos.add(g.codigo);
    V.texto(g.nome, `${cg}.nome`, 60);
    if (eixos === null) return;
    [1, 2].forEach((e) => {
      const campo = `posicao_eixo${e}`;
      if (typeof g[campo] !== "string" || !eixos[e - 1].includes(g[campo])) {
        V.erro("POSICAO_INEXISTENTE", `${cg}.${campo}: cargo ${citar(g.codigo)}: posição ${citar(g[campo])} não existe no eixo ${e}.`, `${cg}.${campo}`);
      }
    });
  });
}

// ------------------------------------------------------------------------------------------- base dentro do JSON

function textoDaCelula(x) {
  if (x === null) return "";
  if (typeof x === "number") return Number.isSafeInteger(x) ? String(x) : null;
  if (typeof x === "string") return x;
  return null;
}

function validarBaseJson(V, doc, carr, caminho, paraCalculo) {
  const base = carr.base;
  if (!V.objeto(base, caminho, ["colunas", "linhas"])) return;
  const ctx = contextoBase(doc, carr.id);
  if (!ctx) return;
  const aceitas = new Set([...COLUNAS_BASE_JSON, ...colunasExtrasAceitas(ctx)]);
  if (!V.lista(base.colunas, `${caminho}.colunas`, COLUNAS_OBRIGATORIAS_JSON.length, aceitas.size)) return;
  const pos = new Map();
  let okCol = true;
  base.colunas.forEach((col, i) => {
    if (typeof col !== "string" || !aceitas.has(col)) {
      const semPrimeiro = typeof col === "string" && col.startsWith("primeiro_ciclo_");
      V.erro(typeof col === "string" ? "CAMPO_DESCONHECIDO" : "FORMATO_INVALIDO", `${caminho}.colunas[${i}]: ${semPrimeiro ? `${citar(col)}: a trilha não tem primeiro interstício diferente` : `coluna desconhecida ${citar(col)}`}.`, `${caminho}.colunas[${i}]`);
      okCol = false;
    } else if (pos.has(col)) {
      V.erro("VALOR_DUPLICADO", `${caminho}.colunas[${i}]: a coluna ${citar(col)} se repete.`, `${caminho}.colunas[${i}]`);
      okCol = false;
    } else pos.set(col, i);
  });
  for (const col of COLUNAS_OBRIGATORIAS_JSON) {
    if (!pos.has(col) && okCol) {
      V.erro("CAMPO_AUSENTE", `${caminho}.colunas: falta a coluna obrigatória "${col}".`, `${caminho}.colunas`);
      okCol = false;
    }
  }
  if (ctx.temSaltos && !pos.has("tempo_cargo_meses") && !pos.has("tempo_servico_meses")) {
    V.erro("CAMPO_AUSENTE", `${caminho}.colunas: o enquadramento com saltos por tempo exige a coluna tempo_cargo_meses ou tempo_servico_meses.`, `${caminho}.colunas`);
    okCol = false;
  }
  if (!okCol) return;
  if (!V.lista(base.linhas, `${caminho}.linhas`, 0, LIMITES.linhasBase)) return;
  if (base.linhas.length === 0) {
    if (paraCalculo) V.erro("BASE_VAZIA", `${caminho}.linhas: a base da carreira ${citar(carr.nome)} não tem linhas; importe a planilha antes de calcular.`, `${caminho}.linhas`);
    else V.aviso("BASE_VAZIA", `${caminho}.linhas: a base da carreira ${citar(carr.nome)} ainda não tem linhas.`, `${caminho}.linhas`);
    return;
  }
  const vistos = new Set();
  base.linhas.forEach((cels, i) => {
    const c = `${caminho}.linhas[${i}]`;
    if (!Array.isArray(cels) || cels.length !== base.colunas.length) {
      return V.erro("FORMATO_INVALIDO", `${c}: a linha deve ter ${base.colunas.length} valores, um por coluna.`, c);
    }
    const textos = new Map();
    let tipoOk = true;
    base.colunas.forEach((col, k) => {
      const t = textoDaCelula(cels[k]);
      if (t === null) {
        V.erro("FORMATO_INVALIDO", `${c}[${k}] (${col}): valor de tipo inválido (use texto, inteiro ou nulo).`, `${c}[${k}]`);
        tipoOk = false;
      } else textos.set(col, t);
    });
    if (!tipoOk) return;
    const v = (col) => textos.get(col) ?? "";
    const caminhoCol = (col) => `${c}[${pos.get(col) ?? 0}]`;
    const r = validarCelulas(ctx, v, (col, cod, msg) => V.erro(cod, `${caminho}.linhas[${i}] (${col}): ${msg}.`, caminhoCol(col)), { checarMeta: false });
    const cod = v("codigo_registro");
    if (vistos.has(cod)) V.erro("VALOR_DUPLICADO", `${caminho}.linhas[${i}] (codigo_registro): código repetido (${citar(cod)}).`, caminhoCol("codigo_registro"));
    vistos.add(cod);
    for (const [col, codigoAviso, msg] of r.avisos) V.aviso(codigoAviso, `${caminho}.linhas[${i}] (${col}): ${msg}.`, caminhoCol(col));
  });
}

// ------------------------------------------------------------------------------------------- horizonte

/**
 * Horizonte do estudo (regras-calculo, seção 2): P = mes_posicao; E0 = ano da menor vigência entre as propostas (ou o
 * ano de P + 1 sem proposta); fim em dezembro de E0 + N - 1. Retorna { P, n, E0, vigencias } ou null se faltar dado.
 */
export function horizonte(doc) {
  const e = doc?.estudo;
  if (!e || !mesValido(e.mes_posicao) || !Number.isSafeInteger(e.exercicios)) return null;
  const P = indiceMes(e.mes_posicao);
  const vigencias = [];
  for (const carr of doc.carreiras ?? []) {
    for (const cen of carr.cenarios ?? []) {
      if (cen.papel === "proposta" && mesValido(cen.inicio_vigencia)) vigencias.push(indiceMes(cen.inicio_vigencia));
    }
  }
  const E0 = vigencias.length ? Math.floor(Math.min(...vigencias) / 12) : Math.floor((P + 1) / 12);
  const n = (E0 + e.exercicios - 1) * 12 + 11 - P;
  return { P, n, E0, vigencias };
}

// ------------------------------------------------------------------------------------------- estudo completo

/**
 * Valida o JSON v1 já lido (objeto). Retorna { ok, erros, avisos }.
 * `paraCalculo`: base vazia vira erro (`calcular` usa isso); sem ele, vira aviso (estudo em edição).
 * Erros e avisos: { codigo, mensagem, caminho } (visão geral, seção 5.6).
 */
export function validarEstudo(doc, { paraCalculo = false } = {}) {
  const V = new Validador();
  const cabecalho = ["formato", "versao_formato", "versao_especificacao", "exportado_em", "tipo_dados", "estudo", "carreiras"];
  if (V.objeto(doc, "", cabecalho)) {
    if (doc.formato !== FORMATO) V.erro("FORMATO_DESCONHECIDO", `formato: o arquivo não é um estudo do simulador-carreiras (esperado "${FORMATO}").`, "formato");
    if (typeof doc.versao_formato !== "number" || !Number.isSafeInteger(doc.versao_formato) || doc.versao_formato < 1 || doc.versao_formato > VERSAO_FORMATO) {
      V.erro("VERSAO_NAO_SUPORTADA", `versao_formato: versão ${typeof doc.versao_formato === "number" ? doc.versao_formato : "inválida"} não suportada (esta versão do simulador lê até a ${VERSAO_FORMATO}).`, "versao_formato");
    }
    if (typeof doc.versao_especificacao !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(doc.versao_especificacao)) {
      V.erro("FORMATO_INVALIDO", "versao_especificacao: use uma data AAAA-MM-DD.", "versao_especificacao");
    } else if (doc.versao_especificacao !== VERSAO_ESPECIFICACAO) {
      V.aviso("ESPECIFICACAO_DIFERENTE", `versao_especificacao: o arquivo usa a especificação de ${doc.versao_especificacao}; esta versão do simulador usa a de ${VERSAO_ESPECIFICACAO}.`, "versao_especificacao");
    }
    if (typeof doc.exportado_em !== "string" || !RE_DATA_HORA.test(doc.exportado_em)) {
      V.erro("FORMATO_INVALIDO", "exportado_em: use data e hora no formato ISO 8601 (ex.: 2026-10-23T14:05:00-03:00).", "exportado_em");
    }
    V.enumeracao(doc.tipo_dados, "tipo_dados", TIPOS_DADOS);
    validarEstudoBloco(V, doc.estudo, "estudo");
    validarCarreiras(V, doc, paraCalculo);
  }
  const erros = V.erros.itens.slice();
  const avisos = V.avisos.itens.slice();
  if (V.erros.omitidos > 0) erros.push({ codigo: "ERROS_OMITIDOS", mensagem: `Mais ${V.erros.omitidos} erros não foram listados.`, caminho: "" });
  if (V.avisos.omitidos > 0) avisos.push({ codigo: "ERROS_OMITIDOS", mensagem: `Mais ${V.avisos.omitidos} avisos não foram listados.`, caminho: "" });
  return { ok: V.erros.total === 0, erros, avisos };
}

/** Campos da carreira que a v2 acrescenta (#14 e #27): cargas horárias, unidade do valor e horas-aula por mês de cada carga. */
function validarCarreiraV2(V, carr, c) {
  let cargas = [];
  let cargasComErro = false; // o que depende da lista de cargas não é conferido: só a mensagem da causa aparece (#496, D3)
  if (Object.hasOwn(carr, "cargas_horarias") && !V.lista(carr.cargas_horarias, `${c}.cargas_horarias`, 0, LIMITES.cargasPorCarreira)) cargasComErro = true;
  else if (Object.hasOwn(carr, "cargas_horarias")) {
    const vistos = new Set();
    let ok = true;
    carr.cargas_horarias.forEach((h, i) => {
      if (!V.inteiro(h, `${c}.cargas_horarias[${i}]`, 1, LIMITES.cargaHorariaMax)) ok = false;
      else if (vistos.has(h)) {
        V.erro("VALOR_DUPLICADO", `${c}.cargas_horarias[${i}]: a carga de ${h} h se repete.`, `${c}.cargas_horarias[${i}]`);
        ok = false;
      } else vistos.add(h);
    });
    if (ok) cargas = carr.cargas_horarias.slice();
    else cargasComErro = true;
  }
  let unidade = "mensal";
  if (Object.hasOwn(carr, "unidade_valor") && V.enumeracao(carr.unidade_valor, `${c}.unidade_valor`, ["mensal", "hora_aula"])) unidade = carr.unidade_valor;
  const ch = `${c}.horas_aula_mes`;
  const U = (msg, cam = ch) => V.erro("UNIDADE_INVALIDA", `${cam}: ${msg}.`, cam);
  if (unidade === "hora_aula" && cargasComErro) {
    // B1: o tamanho da lista continua limitado, mesmo sem as cargas para conferir os itens
    if (Array.isArray(carr.horas_aula_mes)) V.lista(carr.horas_aula_mes, ch, 0, LIMITES.cargasPorCarreira);
  } else if (unidade === "hora_aula") {
    if (cargas.length === 0) U("unidade hora-aula exige tabelas por carga horária (cadastre as cargas)", `${c}.unidade_valor`);
    else {
      const lista = Object.hasOwn(carr, "horas_aula_mes") && Array.isArray(carr.horas_aula_mes) ? carr.horas_aula_mes : null;
      if (lista === null) for (const h of cargas) U(`informe as horas-aula por mês da carga de ${h} h`);
      else if (V.lista(lista, ch, 0, LIMITES.cargasPorCarreira)) {
        const dadas = new Map();
        lista.forEach((it, i) => {
          const ci = `${ch}[${i}]`;
          if (!V.objeto(it, ci, ["carga_horaria", "horas"])) return;
          if (!cargas.includes(it.carga_horaria)) U(`a carga ${citar(it.carga_horaria)} h não é uma das cargas da carreira`, `${ci}.carga_horaria`);
          else if (dadas.has(it.carga_horaria)) V.erro("VALOR_DUPLICADO", `${ci}.carga_horaria: a carga de ${it.carga_horaria} h se repete.`, `${ci}.carga_horaria`);
          else dadas.set(it.carga_horaria, it.horas);
          if (!dinheiroValido(it.horas) || centavosDeTexto(it.horas) <= 0n || centavosDeTexto(it.horas) > BigInt(LIMITES.horasAulaMax * 100)) {
            U(`horas-aula por mês: deve ser maior que 0 e no máximo ${LIMITES.horasAulaMax}, em texto com até 2 casas (ex.: "100.00")`, `${ci}.horas`);
          }
        });
        for (const h of cargas) if (!dadas.has(h)) U(`informe as horas-aula por mês da carga de ${h} h`);
      }
    }
  } else if (Object.hasOwn(carr, "horas_aula_mes") && carr.horas_aula_mes !== null) {
    U("as horas-aula só valem com a unidade hora-aula (deixe nulo)");
  }
  return { cargas: cargasComErro ? null : cargas, unidade };
}

/** Suspensões da contagem da carreira (#24; regras v2, seção 11.1): até 3, valem para todos os cenários. `ids` = ids de trilha de qualquer cenário. */
function validarSuspensoes(V, lista, c, ids, mesPosicao, temSoApos = false) {
  if (Array.isArray(lista) && lista.length > LIMITES.suspensoes) {
    return V.erro("SUSPENSAO_INVALIDA", `${c}: no máximo ${LIMITES.suspensoes} suspensões da contagem por carreira.`, c);
  }
  if (!V.lista(lista, c, 0, LIMITES.suspensoes)) return;
  lista.forEach((s, i) => {
    const ci = `${c}[${i}]`;
    if (!V.objeto(s, ci, ["nome", "inicio", "meses", "pct_servidores", "trilhas", "efeito", "inclui_estagio"], ["nome", "inicio", "meses", "pct_servidores"])) return;
    const nome = typeof s.nome === "string" ? s.nome : "";
    const E = (campo, msg) => V.erro("SUSPENSAO_INVALIDA", `${ci}.${campo}: suspensão ${citar(nome)}: ${msg}.`, `${ci}.${campo}`);
    V.texto(s.nome, `${ci}.nome`, 60);
    if (V.mes(s.inicio, `${ci}.inicio`) && mesValido(mesPosicao) && indiceMes(s.inicio) <= indiceMes(mesPosicao)) E("inicio", "o início deve ser depois do mês da posição");
    if (!(typeof s.meses === "number" && Number.isSafeInteger(s.meses) && s.meses >= 1 && s.meses <= LIMITES.suspensaoMesesMax)) E("meses", `meses fora do limite (1 a ${LIMITES.suspensaoMesesMax})`);
    if (!(percentualValido(s.pct_servidores) && microPercentual(s.pct_servidores) > 0 && microPercentual(s.pct_servidores) <= 100 * MICRO)) E("pct_servidores", "pct_servidores fora do limite (maior que 0 e até 100%)");
    if (Object.hasOwn(s, "trilhas") && s.trilhas !== "todas") {
      if (!Array.isArray(s.trilhas) || s.trilhas.length < 1 || s.trilhas.length > LIMITES.trilhas * LIMITES.cenariosPorCarreira) E("trilhas", "informe \"todas\" ou a lista de ids das trilhas");
      else {
        for (const id of s.trilhas) if (typeof id !== "string" || !ids.has(id)) E("trilhas", `a trilha ${citar(id)} não existe`);
      }
    }
    if (Object.hasOwn(s, "efeito")) V.enumeracao(s.efeito, `${ci}.efeito`, ["congela", "zera"]);
    if (Object.hasOwn(s, "inclui_estagio") && V.booleano(s.inclui_estagio, `${ci}.inclui_estagio`) && s.inclui_estagio && temSoApos) {
      // limite desta implementação (regras v2, seção 23.4): a conclusão do estágio deixa de ser a mesma em todas as coortes
      E("inclui_estagio", "a suspensão que também para o estágio não pode ser usada junto com parcela paga só depois do estágio");
    }
  });
}

/** Atraso médio decimal (regras de população, 22.1): no máximo 3 moedas por carreira (vale com aposentadoria por regra e ingressos). */
function validarAtrasoDecimalCarreira(V, carr, c) {
  const ok = Array.isArray(carr.cenarios) && carr.cenarios.every((x) => ehObjeto(x) && ehObjeto(x.regras) && Array.isArray(x.regras.trilhas) && x.regras.trilhas.every((t) => ehObjeto(t)));
  if (!ok) return;
  const moedas = moedasDaCarreira(carr);
  if (moedas.length === 0) return;
  if (moedas.length > MOEDAS_MAX) {
    V.erro("ATRASO_DECIMAL_DEMAIS", `${c}.cenarios: a carreira tem ${moedas.length} atrasos médios decimais diferentes (trilha e valor); o máximo é ${MOEDAS_MAX}. Use o mesmo valor nos cenários ou arredonde alguns atrasos.`, `${c}.cenarios`);
  }
}

function validarCarreiras(V, doc, paraCalculo) {
  if (!V.lista(doc.carreiras, "carreiras", 1, LIMITES.carreiras)) return;
  const idsC = new Set();
  const nomesC = new Set();
  const estudoOk = V.erros.total === 0; // tudo acima estava íntegro?
  // exercícios do horizonte (cotas e plano de ingressos, etapa 6); null se o estudo não permite calcular
  const hz = estudoOk ? horizonte(doc) : null;
  const anos = hz && hz.n >= 1 && hz.n <= LIMITES.mesesHorizonte ? [...new Set(Array.from({ length: hz.n }, (_, i) => Math.floor((hz.P + i + 1) / 12)))] : null;
  const infos = [];
  doc.carreiras.forEach((carr, a) => {
    const c = `carreiras[${a}]`;
    if (!V.objeto(carr, c, ["id", "nome", "base", "cenarios", "cargas_horarias", "unidade_valor", "horas_aula_mes", "suspensoes", "movimentacao", "base_inativos"], ["id", "nome", "base", "cenarios"])) return;
    const { cargas } = validarCarreiraV2(V, carr, c);
    if (typeof carr.id === "string" && RE_ID_CARREIRA.test(carr.id)) {
      if (idsC.has(carr.id)) V.erro("VALOR_DUPLICADO", `${c}.id: o id ${citar(carr.id)} se repete.`, `${c}.id`);
      idsC.add(carr.id);
    } else V.erro("FORMATO_INVALIDO", `${c}.id: use 12 caracteres [a-z0-9].`, `${c}.id`);
    if (V.texto(carr.nome, `${c}.nome`, LIMITES.nome)) {
      if (nomesC.has(carr.nome)) V.erro("VALOR_DUPLICADO", `${c}.nome: já existe carreira com o nome ${citar(carr.nome)}.`, `${c}.nome`);
      nomesC.add(carr.nome);
    }
    const info = { atual: null, propostas: [], ok: true, trilhas: new Set() };
    infos.push(info);
    if (!V.lista(carr.cenarios, `${c}.cenarios`, 1, LIMITES.cenariosPorCarreira)) {
      info.ok = false;
      return;
    }
    const idsCen = new Set();
    const nomesCen = new Set();
    let nAtual = 0;
    carr.cenarios.forEach((cen, b) => {
      const cc = `${c}.cenarios[${b}]`;
      if (!ehObjeto(cen)) return V.erro("FORMATO_INVALIDO", `${cc}: deve ser um objeto.`, cc);
      const proposta = cen.papel === "proposta";
      const permitidas = ["id", "nome", "papel", "regras"].concat(proposta ? ["inicio_vigencia", "enquadramento", "inativos_acompanham"] : ["inicio_vigencia", "enquadramento"]);
      const obrig = ["id", "nome", "papel", "regras"].concat(proposta ? ["inicio_vigencia", "enquadramento"] : []);
      if (!V.enumeracao(cen.papel, `${cc}.papel`, ["atual", "proposta"])) return;
      if (!V.objeto(cen, cc, permitidas, obrig)) return;
      if (typeof cen.id === "string" && RE_ID.test(cen.id)) {
        if (idsCen.has(cen.id)) V.erro("VALOR_DUPLICADO", `${cc}.id: o id ${citar(cen.id)} se repete na carreira.`, `${cc}.id`);
        idsCen.add(cen.id);
      } else V.erro("FORMATO_INVALIDO", `${cc}.id: use 1 a 32 caracteres (letras, números, _ ou -), começando por letra ou número.`, `${cc}.id`);
      if (V.texto(cen.nome, `${cc}.nome`, LIMITES.nome)) {
        if (nomesCen.has(cen.nome)) V.erro("VALOR_DUPLICADO", `${cc}.nome: já existe cenário com o nome ${citar(cen.nome)} nesta carreira.`, `${cc}.nome`);
        nomesCen.add(cen.nome);
      }
      if (!proposta) {
        nAtual++;
        if ((Object.hasOwn(cen, "inicio_vigencia") && cen.inicio_vigencia !== null) || (Object.hasOwn(cen, "enquadramento") && cen.enquadramento !== null)) {
          V.erro("CAMPO_DESCONHECIDO", `${cc}: o cenário atual não tem início de vigência nem enquadramento.`, cc);
        }
      } else {
        V.mes(cen.inicio_vigencia, `${cc}.inicio_vigencia`);
        if (Object.hasOwn(cen, "inativos_acompanham")) V.booleano(cen.inativos_acompanham, `${cc}.inativos_acompanham`);
      }
      const cr = `${cc}.regras`;
      let eixosInfo = null;
      let versoesInicios = null;
      if (V.objeto(cen.regras, cr, ["eixos", "versoes", "trilhas", "nao_acumulacao", "parcelas", "estagio", "vpni", "eventos", "cargos"], ["eixos", "versoes", "trilhas", "nao_acumulacao", "parcelas"])) {
        eixosInfo = validarEixos(V, cen.regras.eixos, `${cr}.eixos`);
        versoesInicios = validarVersoes(V, cen.regras.versoes, `${cr}.versoes`, eixosInfo, cargas, proposta ? `proposta ${citar(cen.nome)}` : `cenário ${citar(cen.nome)}`);
        const ids = validarTrilhas(V, cen.regras.trilhas, `${cr}.trilhas`, anos);
        for (const id of ids.keys()) info.trilhas.add(id);
        if (Object.hasOwn(cen.regras, "vpni") && cen.regras.vpni !== null) validarVpni(V, cen.regras.vpni, `${cr}.vpni`);
        if (V.lista(cen.regras.nao_acumulacao, `${cr}.nao_acumulacao`, 0, LIMITES.trilhas)) {
          const vistos = new Set();
          cen.regras.nao_acumulacao.forEach((id, k) => {
            if (typeof id !== "string" || !ids.has(id)) V.erro("TRILHA_INVALIDA", `${cr}.nao_acumulacao[${k}]: ${citar(id)} não é o id de uma trilha deste cenário.`, `${cr}.nao_acumulacao[${k}]`);
            else if (vistos.has(id)) V.erro("VALOR_DUPLICADO", `${cr}.nao_acumulacao[${k}]: ${citar(id)} se repete.`, `${cr}.nao_acumulacao[${k}]`);
            vistos.add(id);
          });
        }
        validarParcelas(V, cen.regras.parcelas, `${cr}.parcelas`);
        if (Object.hasOwn(cen.regras, "eventos") && cen.regras.eventos !== null) validarEventos(V, cen.regras.eventos, `${cr}.eventos`, ids, cen.regras.parcelas, doc.estudo?.mes_posicao);
        if (Object.hasOwn(cen.regras, "cargos") && cen.regras.cargos !== null) validarCargos(V, cen.regras.cargos, `${cr}.cargos`, eixosInfo);
        const estagio = Object.hasOwn(cen.regras, "estagio") ? cen.regras.estagio : null;
        if (estagio !== null) validarEstagio(V, estagio, `${cr}.estagio`, ids);
        else if (Array.isArray(cen.regras.parcelas)) {
          cen.regras.parcelas.forEach((p, k) => {
            if (ehObjeto(p) && p.so_apos_estagio === true) {
              V.erro("ESTAGIO_INVALIDO", `${cr}.parcelas[${k}].so_apos_estagio: estágio probatório: a parcela só é paga depois do estágio, mas o cenário não tem estágio.`, `${cr}.parcelas[${k}].so_apos_estagio`);
            }
          });
        }
      }
      const item = { cen, caminho: cc, eixos: eixosInfo, inicios: versoesInicios };
      if (proposta) info.propostas.push(item);
      else info.atual = item;
    });
    validarCotaCompativel(V, carr, c);
    if (nAtual !== 1) {
      V.erro("VALOR_FORA_DO_LIMITE", `${c}.cenarios: a carreira deve ter exatamente um cenário "atual" (tem ${nAtual}).`, `${c}.cenarios`);
      info.ok = false;
    }
    if (Object.hasOwn(carr, "suspensoes")) validarSuspensoes(V, carr.suspensoes, `${c}.suspensoes`, info.trilhas, doc.estudo?.mes_posicao,
      carr.cenarios.some((x) => ehObjeto(x) && ehObjeto(x.regras) && Array.isArray(x.regras.parcelas) && x.regras.parcelas.some((p) => ehObjeto(p) && p.so_apos_estagio === true)));
    if (Object.hasOwn(carr, "movimentacao")) {
      const rotDe = (it) => (it && it.eixos ? [new Set(it.eixos[0]), new Set(it.eixos[1])] : null);
      const tits = new Set();
      for (const cen of carr.cenarios) if (ehObjeto(cen) && ehObjeto(cen.regras) && Array.isArray(cen.regras.parcelas)) for (const p of cen.regras.parcelas) if (ehObjeto(p) && p.tipo === "titulacao" && ehObjeto(p.codigos)) for (const k of Object.keys(p.codigos)) tits.add(k);
      validarMovimentacao(V, carr.movimentacao, `${c}.movimentacao`, {
        mesPosicao: doc.estudo?.mes_posicao, n: hz ? hz.n : null, rot: rotDe(info.atual), titulacoes: tits,
        rotProp: info.propostas.map(rotDe).filter((x) => x !== null),
      });
    }
    validarAtrasoDecimalCarreira(V, carr, c);
    for (const p of info.propostas) {
      validarEnquadramento(V, p.cen.enquadramento, `${p.caminho}.enquadramento`, info.atual?.eixos ?? null, p.eixos);
    }
  });
  // Verificações que dependem do estudo e das regras estarem íntegros.
  if (V.erros.total > 0 || !estudoOk) return;
  const h = horizonte(doc);
  if (h) {
    const P = h.P;
    for (const info of infos) {
      for (const p of info.propostas) {
        const v = indiceMes(p.cen.inicio_vigencia);
        if (v <= P) V.erro("VIGENCIA_INVALIDA", `${p.caminho}.inicio_vigencia: a vigência (${p.cen.inicio_vigencia}) deve ser posterior ao mês da posição (${doc.estudo.mes_posicao}).`, `${p.caminho}.inicio_vigencia`);
      }
    }
    if (V.erros.total === 0) {
      if (h.n < 1 || h.n > LIMITES.mesesHorizonte) {
        V.erro("HORIZONTE_INVALIDO", `estudo.exercicios: o horizonte tem ${h.n} meses; o máximo é ${LIMITES.mesesHorizonte} (aproxime a vigência do mês da posição ou reduza os exercícios).`, "estudo.exercicios");
      } else {
        infos.forEach((info) => {
          const checar = (item, primeiro) => {
            const menor = Math.min(...item.inicios.map(indiceMes));
            if (menor > primeiro) {
              V.erro("SEM_VERSAO_VIGENTE", `${item.caminho}.regras.versoes: o cenário ${citar(item.cen.nome)} não tem versão de tabela vigente em ${textoMes(primeiro)}; a primeira versão começa em ${textoMes(menor)}.`, `${item.caminho}.regras.versoes`);
            }
          };
          checar(info.atual, P + 1);
          for (const p of info.propostas) checar(p, indiceMes(p.cen.inicio_vigencia));
        });
        // Proposta que começa depois do fim do período (ex.: outra proposta, 3 anos ou mais antes, define o começo da conta): não há
        // mês em que ela valha. No cálculo é erro, com o que fazer; em edição é aviso, para o estudo continuar abrindo e gravando.
        const fim = P + h.n;
        for (const info of infos) {
          for (const p of info.propostas) {
            const v = indiceMes(p.cen.inicio_vigencia);
            if (v <= fim) continue;
            const anos = Math.floor(v / 12) - h.E0 + 1;
            const caminho = `${p.caminho}.inicio_vigencia`;
            const saida = anos <= LIMITES.exerciciosMax ? `aumente o número de exercícios do estudo para ${anos} ou mais, ou antecipe a vigência` : "antecipe a vigência";
            V[paraCalculo ? "erro" : "aviso"]("VIGENCIA_INVALIDA", `${caminho}: a proposta ${citar(p.cen.nome)} começa em ${p.cen.inicio_vigencia}, depois do fim do período do estudo (${textoMes(fim)}); ${saida}.`, caminho);
          }
        }
      }
    }
  }
  // A base só é conferida com as regras íntegras (rótulos, trilhas e parcelas servem de referência).
  if (V.erros.total === 0) {
    doc.carreiras.forEach((carr, a) => {
      validarBaseJson(V, doc, carr, `carreiras[${a}].base`, paraCalculo);
      if (Object.hasOwn(carr, "base_inativos")) validarBaseInativosJson(V, doc, carr, `carreiras[${a}].base_inativos`, paraCalculo);
    });
  }
}

/**
 * Cota ativa não convive (ainda) com ganho depois do topo no mesmo cenário nem com VPNI que absorve em qualquer cenário da carreira
 * (o motor guarda os candidatos no estado da massa). Recusa na validação, com o mesmo código do cálculo: COTA_INVALIDA.
 */
function validarCotaCompativel(V, carr, c) {
  const lista = carr.cenarios.filter((x) => ehObjeto(x) && ehObjeto(x.regras));
  const trilhas = (cen) => (Array.isArray(cen.regras.trilhas) ? cen.regras.trilhas.filter(ehObjeto) : []);
  const vpEstado = lista.some((cen) => {
    const v = cen.regras.vpni;
    if (!ehObjeto(v) || !Array.isArray(v.tipos_que_absorvem)) return false;
    const tipos = new Set(v.tipos_que_absorvem);
    const pct = percentualValido(v.absorcao_pct ?? "100") ? microPercentual(v.absorcao_pct ?? "100") : 0;
    return tipos.has("revisao_geral") || (tipos.size > 0 && pct > 0);
  });
  carr.cenarios.forEach((cen, b) => {
    if (!ehObjeto(cen) || !ehObjeto(cen.regras)) return;
    const tr = trilhas(cen);
    if (!tr.some((t) => ehObjeto(t.cota) && t.cota.ativa === true)) return;
    const comTopo = tr.some((t) => t.apos_topo !== undefined && t.apos_topo !== null);
    if (comTopo || vpEstado) {
      const cc = `${c}.cenarios[${b}]`;
      V.erro("COTA_INVALIDA", `${cc}: a cota ainda não funciona junto com ganho depois do topo ou VPNI que absorve. Desligue a cota ou remova o ganho depois do topo ou a absorção da VPNI.`, cc);
    }
  });
}
