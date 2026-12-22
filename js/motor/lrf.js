// Limites da LRF, RCL e calendário de mandato e eleitoral (etapa 7, PR 1, #17). Funções puras sobre o estudo e o `Resultado`:
// sem DOM, sem relógio, sem aleatoriedade. Regra e contrato: docs/dados/regras-calculo-v2-populacao-fiscal.md, seções 8 e 21.
// Dinheiro em centavos inteiros (BigInt por dentro, Number na saída); percentuais em micro-percentuais; faixas por frações exatas.
import { CHAVES_PROIBIDAS, ErroMotor } from "./constantes.js";
import { E8, formatarFracao, indiceMes, mesValido, microPercentual, percentualValido, rdiv, rdivS, textoMes } from "./numero.js";
import { tabelaBase, tabelasDaVersao } from "./tabela.js";
import { escolhasDoPacote } from "./pacotes.js";

const MAXS = BigInt(Number.MAX_SAFE_INTEGER);
const RE_DINHEIRO_GRANDE = /^\d{1,13}(\.\d{1,2})?$/;
const RE_DATA = /^(\d{4})-(\d{2})-(\d{2})$/;
const ANO_MIN = 2000;
const ANO_MAX = 2200;

export const ESFERAS = Object.freeze(["uniao", "estado", "municipio"]);
export const PODERES = Object.freeze(["legislativo", "judiciario", "executivo", "ministerio_publico"]);
export const FAIXAS = Object.freeze(["normal", "alerta", "prudencial", "excedido"]);
export const LIMITES_LRF = Object.freeze({ exerciciosRcl: 30, listas: 30, eleicoes: 10, indices: 10, duracaoMin: 1, duracaoMax: 8 });

const NOME_PODER = { legislativo: "Legislativo", judiciario: "Judiciário", executivo: "Executivo", ministerio_publico: "Ministério Público" };
const NOME_ESFERA = { uniao: "União", estado: "estadual", municipio: "municipal" };

/** Limite por Poder (LRF, art. 20, `[FATO]`, seção 8.2): percentual em texto e o inciso. */
const TABELA_LIMITES = Object.freeze({
  uniao: { legislativo: ["2.5", "art. 20, I, a"], judiciario: ["6", "art. 20, I, b"], executivo: ["40.9", "art. 20, I, c"], ministerio_publico: ["0.6", "art. 20, I, d"] },
  estado: { legislativo: ["3", "art. 20, II, a"], judiciario: ["6", "art. 20, II, b"], executivo: ["49", "art. 20, II, c"], ministerio_publico: ["2", "art. 20, II, d"] },
  municipio: { legislativo: ["6", "art. 20, III, a"], executivo: ["54", "art. 20, III, b"] },
});

/** Limite padrão da LRF para a esfera e o Poder, ou `null` se a combinação não existe. `estado_com_tcm`: art. 20, § 4º (±0,4). */
export function limitePadrao(esfera, poder, estadoComTcm = false) {
  const e = TABELA_LIMITES[esfera];
  const x = e ? e[poder] : undefined;
  if (!x) return null;
  let [pct, base] = x;
  if (esfera === "estado" && estadoComTcm === true && poder === "legislativo") { pct = "3.4"; base += " e § 4º"; }
  if (esfera === "estado" && estadoComTcm === true && poder === "executivo") { pct = "48.6"; base += " e § 4º"; }
  return { pct, baseLegal: `LRF, ${base}` };
}

// ------------------------------------------------------------------------------------------- datas (sem relógio)

const bissexto = (a) => (a % 4 === 0 && a % 100 !== 0) || a % 400 === 0;
const diasNoMes = (a, m) => (m === 2 ? (bissexto(a) ? 29 : 28) : [4, 6, 9, 11].includes(m) ? 30 : 31);

/** Dias desde 1970-01-01 de uma data civil (algoritmo de Hinnant; sem `Date`: o motor não lê relógio nem fuso). */
function dia(a, m, d) {
  const y = m <= 2 ? a - 1 : a;
  const era = Math.floor(y / 400);
  const yoe = y - era * 400;
  const doy = Math.floor((153 * (m + (m > 2 ? -3 : 9)) + 2) / 5) + d - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146097 + doe - 719468;
}

/** Inverso de `dia`: { a, m, d }. */
function partes(dias) {
  const z = dias + 719468;
  const era = Math.floor(z / 146097);
  const doe = z - era * 146097;
  const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365);
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const d = doy - Math.floor((153 * mp + 2) / 5) + 1;
  const m = mp < 10 ? mp + 3 : mp - 9;
  return { a: yoe + era * 400 + (m <= 2 ? 1 : 0), m, d };
}

/** "AAAA-MM-DD" real (2000 a 2200) -> dias desde 1970-01-01; `null` se inválida. */
export function diaDe(texto) {
  if (typeof texto !== "string") return null;
  const m = RE_DATA.exec(texto);
  if (!m) return null;
  const a = Number(m[1]);
  const me = Number(m[2]);
  const d = Number(m[3]);
  if (a < ANO_MIN || a > ANO_MAX || me < 1 || me > 12 || d < 1 || d > diasNoMes(a, me)) return null;
  return dia(a, me, d);
}

/** Dias desde 1970-01-01 -> "AAAA-MM-DD". */
export function dataDe(dias) {
  const { a, m, d } = partes(dias);
  const p = (n, w = 2) => String(n).padStart(w, "0");
  return `${p(a, 4)}-${p(m)}-${p(d)}`;
}

/** Soma `n` meses a uma data (dia ajustado ao fim do mês curto). */
export function somarMeses(dias, n) {
  const { a, m, d } = partes(dias);
  const total = a * 12 + (m - 1) + n;
  const na = Math.floor(total / 12);
  const nm = (total % 12) + 1;
  return dia(na, nm, Math.min(d, diasNoMes(na, nm)));
}

/** Primeiro domingo de outubro do ano (Lei 9.504, art. 1º). 1970-01-01 foi quinta-feira (dia da semana 4, domingo = 0). */
export function primeiroDomingoOutubro(ano) {
  const d1 = dia(ano, 10, 1);
  const semana = (((d1 + 4) % 7) + 7) % 7;
  return d1 + ((7 - semana) % 7);
}

const primeiroDiaDoMes = (idx) => dia(Math.floor(idx / 12), (idx % 12) + 1, 1);
const ultimoDiaDoMes = (idx) => dia(Math.floor(idx / 12), (idx % 12) + 1, diasNoMes(Math.floor(idx / 12), (idx % 12) + 1));
/** O mês (índice absoluto) tem algum dia em [de, ate] (dias)? Leitura conservadora de 8.4. */
const mesToca = (idx, de, ate) => primeiroDiaDoMes(idx) <= ate && ultimoDiaDoMes(idx) >= de;

// ------------------------------------------------------------------------------------------- calendário sugerido

function erroCal(mensagem, caminho = "") {
  return new ErroMotor({ codigo: "CALENDARIO_INVALIDO", mensagem, caminho });
}

/**
 * Sugere o calendário de mandato e eleição (seção 21.2). Pura: mesma entrada, mesma saída. O usuário edita e confirma na tela.
 * `esfera`; `a_partir_de` "AAAA-MM-DD" (primeiro dia do horizonte); `ate_ano` (último exercício do horizonte); `duracao_mandato_anos` (1 a 8, padrão 4).
 */
export function sugerirCalendario({ esfera, a_partir_de: aPartirDe, ate_ano: ateAno, duracao_mandato_anos: duracao = 4 } = {}) {
  if (!ESFERAS.includes(esfera)) throw erroCal("Escolha a esfera: união, estado ou município.", "esfera");
  const ini = diaDe(aPartirDe);
  if (ini === null) throw erroCal("a_partir_de: use uma data real AAAA-MM-DD.", "a_partir_de");
  if (!Number.isSafeInteger(ateAno) || ateAno < ANO_MIN || ateAno > ANO_MAX) throw erroCal(`ate_ano: use um ano de ${ANO_MIN} a ${ANO_MAX}.`, "ate_ano");
  if (!Number.isSafeInteger(duracao) || duracao < LIMITES_LRF.duracaoMin || duracao > LIMITES_LRF.duracaoMax) throw erroCal("duracao_mandato_anos: use um inteiro de 1 a 8.", "duracao_mandato_anos");
  const fimHorizonte = dia(ateAno, 12, 31);
  const resto = esfera === "municipio" ? 0 : 2; // município: 2024, 2028...; estado e União: 2026, 2030...
  const posseDia = esfera === "municipio" ? [1, 1] : esfera === "estado" ? [1, 6] : [1, 5];
  const eleicoes = [];
  for (let ano = partes(ini).a - 1; ano <= ateAno + 1; ano++) {
    if (ano % 4 !== resto || ano < ANO_MIN || ano + 1 > ANO_MAX) continue;
    const eleicao = primeiroDomingoOutubro(ano);
    const posse = dia(ano + 1, posseDia[0], posseDia[1]);
    if (posse >= ini && eleicao - 180 <= fimHorizonte) eleicoes.push({ data_eleicao: dataDe(eleicao), data_posse: dataDe(posse), origem: "sugerida" });
  }
  const fim = eleicoes.length > 0 ? dataDe(diaDe(eleicoes[0].data_posse) - 1) : null;
  return {
    fim_mandato: fim,
    duracao_mandato_anos: duracao,
    eleicoes,
    avisos: [{
      codigo: "CALENDARIO_SUGERIDO",
      mensagem: "Datas sugeridas pelo simulador: eleição no primeiro domingo de outubro e posse pela esfera. Confira e confirme; sem a sua confirmação os alertas de calendário não valem.",
    }],
    fontes: [
      { norma: "Lei 9.504/1997, art. 1º (eleições no primeiro domingo de outubro)", rotulo: "FATO" },
      { norma: "CF, art. 29, III (prefeito, posse em 1º de janeiro) e art. 28 (governador, posse em 6 de janeiro)", rotulo: "FATO" },
      { norma: "CF, art. 82 (Presidente, posse em 5 de janeiro): não lido nesta sessão", rotulo: "HIPOTESE" },
      { norma: "Anos de eleição de quatro em quatro anos (município 2028, 2032...; estado e União 2026, 2030...)", rotulo: "HIPOTESE" },
    ],
  };
}

// ------------------------------------------------------------------------------------------- validação

const ehObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

function dinheiroGrande(V, v, caminho, { positivo = false, codigo = "LRF_INVALIDO" } = {}) {
  if (typeof v !== "string" || !RE_DINHEIRO_GRANDE.test(v)) {
    V.erro(codigo, `${caminho}: use um valor em reais como texto, com ponto e até 2 casas, até 13 dígitos antes do ponto (ex.: "104000000.00").`, caminho);
    return false;
  }
  if (positivo && centavosGrande(v) === 0n) {
    V.erro(codigo, `${caminho}: o valor deve ser maior que zero.`, caminho);
    return false;
  }
  return true;
}
function centavosGrande(texto) {
  const [i, f = ""] = texto.split(".");
  return BigInt(i) * 100n + BigInt((f + "00").slice(0, 2));
}

function listaPorExercicio(V, lista, caminho, { positivo }) {
  if (!V.lista(lista, caminho, 0, LIMITES_LRF.listas)) return;
  const vistos = new Set();
  lista.forEach((x, i) => {
    const c = `${caminho}[${i}]`;
    if (!V.objeto(x, c, ["exercicio", "valor"])) return;
    if (V.inteiro(x.exercicio, `${c}.exercicio`, ANO_MIN, ANO_MAX)) {
      if (vistos.has(x.exercicio)) V.erro("VALOR_DUPLICADO", `${c}.exercicio: o exercício ${x.exercicio} se repete.`, `${c}.exercicio`);
      vistos.add(x.exercicio);
    }
    dinheiroGrande(V, x.valor, `${c}.valor`, { positivo });
  });
}

/** Valida `estudo.lrf` (seções 8.1 e 21.1). `V` é o validador de `validacao.js`. */
export function validarLrf(V, x, c, estudo = null) {
  if (x === null) return;
  const chaves = ["ativo", "esfera", "poder", "estado_com_tcm", "limite_pct_poder", "rcl", "dtp", "inativos_nao_computados_pct", "pacote"];
  if (!V.objeto(x, c, chaves, ["ativo"])) return;
  if (!V.booleano(x.ativo, `${c}.ativo`)) return;
  if (Object.hasOwn(x, "esfera")) V.enumeracao(x.esfera, `${c}.esfera`, ESFERAS);
  if (Object.hasOwn(x, "poder")) V.enumeracao(x.poder, `${c}.poder`, PODERES);
  if (Object.hasOwn(x, "estado_com_tcm") && V.booleano(x.estado_com_tcm, `${c}.estado_com_tcm`) && x.estado_com_tcm === true && x.esfera !== "estado") {
    V.erro("LRF_INVALIDO", `${c}.estado_com_tcm: só vale para a esfera estadual (art. 20, § 4º).`, `${c}.estado_com_tcm`);
  }
  if (x.limite_pct_poder !== undefined && x.limite_pct_poder !== null) {
    if (!percentualValido(x.limite_pct_poder)) V.erro("LRF_INVALIDO", `${c}.limite_pct_poder: use um percentual em texto (ex.: "54") ou null.`, `${c}.limite_pct_poder`);
    else V.percentual(x.limite_pct_poder, `${c}.limite_pct_poder`, 0, 100, { exclusivoMin: true });
  }
  if (x.pacote !== undefined && x.pacote !== null) {
    if (typeof x.pacote !== "string" || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,31}$/.test(x.pacote) || CHAVES_PROIBIDAS.has(x.pacote)) V.erro("LRF_INVALIDO", `${c}.pacote: use o id de um pacote do estudo (1 a 32 caracteres) ou null.`, `${c}.pacote`);
    else if (x.ativo === true && estudo !== null && Array.isArray(estudo.pacotes) && !estudo.pacotes.some((p) => p && p.id === x.pacote)) {
      V.aviso("LRF_PACOTE_INEXISTENTE", `${c}.pacote: o pacote ${x.pacote} não existe no estudo; a LRF não será calculada até escolher outro ou voltar à primeira proposta.`, `${c}.pacote`);
    } else if (x.ativo === true && estudo !== null && !Array.isArray(estudo.pacotes)) {
      V.aviso("LRF_PACOTE_INEXISTENTE", `${c}.pacote: o estudo não tem pacotes; a LRF não será calculada até escolher outro ou voltar à primeira proposta.`, `${c}.pacote`);
    }
  }
  if (Object.hasOwn(x, "inativos_nao_computados_pct")) V.percentual(x.inativos_nao_computados_pct, `${c}.inativos_nao_computados_pct`, 0, 100);
  let temRcl = false;
  const erros0 = V.erros.total;
  if (x.rcl !== undefined && x.rcl !== null) {
    const cr = `${c}.rcl`;
    if (V.objeto(x.rcl, cr, ["base", "exercicios", "quadrimestres", "crescimento_anual"], [])) {
      if (x.rcl.base !== undefined && x.rcl.base !== null && dinheiroGrande(V, x.rcl.base, `${cr}.base`, { positivo: true })) temRcl = true;
      if (Object.hasOwn(x.rcl, "exercicios")) {
        listaPorExercicio(V, x.rcl.exercicios, `${cr}.exercicios`, { positivo: true });
        if (Array.isArray(x.rcl.exercicios) && x.rcl.exercicios.length > 0) temRcl = true;
      }
      if (Object.hasOwn(x.rcl, "quadrimestres") && V.lista(x.rcl.quadrimestres, `${cr}.quadrimestres`, 0, LIMITES_LRF.listas)) {
        const vistos = new Set();
        x.rcl.quadrimestres.forEach((q, i) => {
          const cq = `${cr}.quadrimestres[${i}]`;
          if (!V.objeto(q, cq, ["mes", "valor"])) return;
          if (V.mes(q.mes, `${cq}.mes`, ANO_MIN)) {
            if (!["04", "08", "12"].includes(q.mes.slice(5, 7))) V.erro("LRF_INVALIDO", `${cq}.mes: use abril (04), agosto (08) ou dezembro (12).`, `${cq}.mes`);
            if (vistos.has(q.mes)) V.erro("VALOR_DUPLICADO", `${cq}.mes: o mês ${q.mes} se repete.`, `${cq}.mes`);
            vistos.add(q.mes);
          }
          dinheiroGrande(V, q.valor, `${cq}.valor`, { positivo: true });
        });
      }
      if (Object.hasOwn(x.rcl, "crescimento_anual")) V.percentual(x.rcl.crescimento_anual, `${cr}.crescimento_anual`, -50, 100);
    }
  }
  if (x.ativo === true && temRcl && estudo !== null && V.erros.total === erros0) projecaoRclSegura(V, x, c, estudo);
  let outrasVazia = true;
  if (x.dtp !== undefined && x.dtp !== null) {
    const cd = `${c}.dtp`;
    if (V.objeto(x.dtp, cd, ["base", "outras", "deducoes"], [])) {
      if (x.dtp.base !== undefined && x.dtp.base !== null) dinheiroGrande(V, x.dtp.base, `${cd}.base`);
      if (Object.hasOwn(x.dtp, "outras")) {
        listaPorExercicio(V, x.dtp.outras, `${cd}.outras`, { positivo: false });
        outrasVazia = !Array.isArray(x.dtp.outras) || x.dtp.outras.length === 0;
      }
      if (Object.hasOwn(x.dtp, "deducoes")) listaPorExercicio(V, x.dtp.deducoes, `${cd}.deducoes`, { positivo: false });
    }
  }
  if (x.ativo === true) {
    if (typeof x.esfera !== "string" || typeof x.poder !== "string") {
      V.erro("LRF_INVALIDO", `${c}: escolha a esfera e o Poder.`, c);
    } else if (ESFERAS.includes(x.esfera) && PODERES.includes(x.poder) && limitePadrao(x.esfera, x.poder, false) === null) {
      V.erro("LRF_LIMITE_PODER_INVALIDO", `${c}.poder: o Poder ${NOME_PODER[x.poder]} não existe na esfera ${NOME_ESFERA[x.esfera]} (art. 20).`, `${c}.poder`);
    }
    if (!temRcl) V.erro("LRF_SEM_RCL", `${c}.rcl: informe a RCL (a base ou a lista de exercícios).`, `${c}.rcl`);
    if (outrasVazia) V.aviso("LRF_APENAS_ESTUDO", `${c}.dtp.outras: sem outras despesas com pessoal, o limite compara só a despesa do estudo; a despesa do Poder é maior.`, `${c}.dtp.outras`);
    const cresc = x.rcl && x.rcl.crescimento_anual !== undefined ? x.rcl.crescimento_anual : "0";
    if (percentualValido(cresc) && microPercentual(cresc) === 0) V.aviso("LRF_RCL_CONSTANTE", `${c}.rcl.crescimento_anual: RCL constante (sem crescimento) nos exercícios sem valor informado.`, `${c}.rcl.crescimento_anual`);
    if (!(x.dtp && x.dtp.base !== undefined && x.dtp.base !== null)) V.aviso("LRF_SEM_DTP_BASE", `${c}.dtp.base: sem a despesa dos 12 meses até a posição, a linha de base mostra "n/d" e os quadrimestres sem 12 meses calculados também.`, `${c}.dtp.base`);
  }
}

/** Valida `estudo.calendario` (seções 8.1 e 21.1). */
export function validarCalendario(V, x, c) {
  if (x === null) return;
  const chaves = ["fim_mandato", "duracao_mandato_anos", "eleicoes", "indice_recomposicao_pct", "confirmado_em"];
  if (!V.objeto(x, c, chaves, [])) return;
  const data = (v, cam) => {
    if (diaDe(v) === null) { V.erro("CALENDARIO_DATA_INVALIDA", `${cam}: use uma data real AAAA-MM-DD entre ${ANO_MIN} e ${ANO_MAX}.`, cam); return false; }
    return true;
  };
  if (x.fim_mandato !== undefined && x.fim_mandato !== null) data(x.fim_mandato, `${c}.fim_mandato`);
  if (Object.hasOwn(x, "duracao_mandato_anos")) V.inteiro(x.duracao_mandato_anos, `${c}.duracao_mandato_anos`, LIMITES_LRF.duracaoMin, LIMITES_LRF.duracaoMax);
  let nEleicoes = 0;
  if (Object.hasOwn(x, "eleicoes") && V.lista(x.eleicoes, `${c}.eleicoes`, 0, LIMITES_LRF.eleicoes)) {
    nEleicoes = x.eleicoes.length;
    x.eleicoes.forEach((e, i) => {
      const ce = `${c}.eleicoes[${i}]`;
      if (!V.objeto(e, ce, ["data_eleicao", "data_posse", "origem"], ["data_eleicao", "data_posse"])) return;
      const a = data(e.data_eleicao, `${ce}.data_eleicao`);
      const b = data(e.data_posse, `${ce}.data_posse`);
      if (a && b && diaDe(e.data_posse) <= diaDe(e.data_eleicao)) V.erro("CALENDARIO_DATA_INVALIDA", `${ce}.data_posse: a posse deve ser depois da eleição.`, `${ce}.data_posse`);
      if (Object.hasOwn(e, "origem")) V.enumeracao(e.origem, `${ce}.origem`, ["sugerida", "informada"]);
    });
  }
  if (Object.hasOwn(x, "indice_recomposicao_pct") && V.lista(x.indice_recomposicao_pct, `${c}.indice_recomposicao_pct`, 0, LIMITES_LRF.indices)) {
    const vistos = new Set();
    x.indice_recomposicao_pct.forEach((r, i) => {
      const cr = `${c}.indice_recomposicao_pct[${i}]`;
      if (!V.objeto(r, cr, ["exercicio", "percentual"])) return;
      if (V.inteiro(r.exercicio, `${cr}.exercicio`, ANO_MIN, ANO_MAX)) {
        if (vistos.has(r.exercicio)) V.erro("VALOR_DUPLICADO", `${cr}.exercicio: o exercício ${r.exercicio} se repete.`, `${cr}.exercicio`);
        vistos.add(r.exercicio);
      }
      V.percentual(r.percentual, `${cr}.percentual`, 0, 100);
    });
  }
  if (x.confirmado_em !== undefined && x.confirmado_em !== null) {
    if (data(x.confirmado_em, `${c}.confirmado_em`) && (x.fim_mandato === undefined || x.fim_mandato === null) && nEleicoes === 0) {
      V.erro("CALENDARIO_VAZIO_CONFIRMADO", `${c}.confirmado_em: não há datas para confirmar (informe o fim do mandato ou uma eleição).`, `${c}.confirmado_em`);
    }
  }
}

/**
 * A RCL projetada (base × crescimento, por exercício do horizonte e o anterior) não pode arredondar a menos de R$ 0,01 nem passar do
 * maior valor aceito (13 dígitos): senão o cálculo da LRF divide por zero ou estoura (revisão de segurança, A8-2).
 */
function projecaoRclSegura(V, x, c, estudo) {
  if (typeof estudo.mes_posicao !== "string" || !mesValido(estudo.mes_posicao) || !Number.isSafeInteger(estudo.exercicios)) return;
  const y0 = Number(estudo.mes_posicao.slice(0, 4));
  const rcl = criarRcl(x, y0);
  const teto = 999999999999999n; // R$ 9.999.999.999.999,99
  for (let y = y0; y <= y0 + Math.min(estudo.exercicios, 40); y++) {
    const r = rcl(y);
    if (r.origem !== "projetada") continue;
    if (r.valor < 1n || r.valor > teto) {
      const camino = `${c}.rcl.crescimento_anual`;
      V.erro("LRF_RCL_PROJETADA_FORA_DO_LIMITE", `${camino}: a RCL projetada para ${y} fica ${r.valor < 1n ? "abaixo de R$ 0,01" : "acima de R$ 9.999.999.999.999,99"} com o crescimento de ${x.rcl.crescimento_anual ?? "0"}% ao ano. Informe a RCL desse exercício em rcl.exercicios ou corrija o crescimento.`, camino);
      return;
    }
  }
}

// ------------------------------------------------------------------------------------------- texto

const reais = (c) => {
  const n = BigInt(c);
  const neg = n < 0n;
  const a = neg ? -n : n;
  const inteiro = (a / 100n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `${neg ? "−" : ""}R$ ${inteiro},${String(a % 100n).padStart(2, "0")}`;
};
const ptPct = (t) => `${t.replace(".", ",")}%`;
/** Percentual com 4 casas ("93.8889") em texto de 2 casas ("93,89%"), metade para cima. */
const ptPct2 = (t) => {
  const neg = t.startsWith("-");
  const [i, f = ""] = (neg ? t.slice(1) : t).split(".");
  const n = rdiv(BigInt(i) * 10000n + BigInt((f + "0000").slice(0, 4)), 100n);
  return `${neg && n !== 0n ? "−" : ""}${n / 100n},${String(n % 100n).padStart(2, "0")}%`;
};
const NOMES_MES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
/** "2028-07" -> "jul/2028". */
const mesBr = (m) => `${NOMES_MES[Number(m.slice(5, 7)) - 1]}/${m.slice(0, 4)}`;
/** Lista de meses "AAAA-MM" em texto: sequência seguida vira "jul a dez/2028"; senão "jul/2028, set/2028". */
function mesesBr(lista) {
  if (lista.length === 0) return "";
  const seg = lista.every((m, k) => k === 0 || indiceMes(m) === indiceMes(lista[k - 1]) + 1);
  if (lista.length === 1) return mesBr(lista[0]);
  if (!seg) return lista.map(mesBr).join(", ");
  const a = lista[0];
  const b = lista[lista.length - 1];
  return a.slice(0, 4) === b.slice(0, 4) ? `${NOMES_MES[Number(a.slice(5, 7)) - 1]} a ${mesBr(b)}` : `${mesBr(a)} a ${mesBr(b)}`;
}
/** Dias desde 1970-01-01 (ou "AAAA-MM-DD") em "dd/mm/aaaa". */
const dataBr = (x) => {
  const t = typeof x === "number" ? dataDe(x) : x;
  return `${t.slice(8, 10)}/${t.slice(5, 7)}/${t.slice(0, 4)}`;
};
const nomeCen = (p) => (p === "atual" ? "no cenário atual" : p === "proposta" ? "na proposta" : "nos dois cenários");
const ordQ = (q) => `${q}º quadrimestre`;
const NOME_FAIXA = { normal: "normal", alerta: "alerta", prudencial: "prudencial", excedido: "excedido" };

// ------------------------------------------------------------------------------------------- séries do resultado

const soma = (xs) => xs.reduce((s, v) => s + v, 0n);

function prefixo(serie) {
  const p = new Array(serie.length + 1);
  p[0] = 0n;
  for (let i = 0; i < serie.length; i++) p[i + 1] = p[i] + BigInt(serie[i]);
  return p;
}

/**
 * Séries (BigInt, por mês) de um cenário de papel `papel`, por carreira e somadas. `escolhas` (21.7): `Map` carreira → id do cenário que faz o papel
 * de "proposta" (o pacote escolhido); `null` = a primeira proposta de cada carreira, como sempre foi.
 */
function seriesDoPapel(res, papel, escolhas = null) {
  const n = res.meses.length;
  const zero = () => new Array(n).fill(0n);
  const tot = { ativos: zero(), inativos: zero(), d13Ativos: zero(), ferias: zero(), d13Inativos: zero(), ordinaria: zero(), ingressantes: zero() };
  const porCarreira = [];
  let propostas = 0;
  for (const carr of res.carreiras) {
    const atual = carr.cenarios.find((x) => x.papel === "atual");
    const prop = escolhas === null ? carr.cenarios.find((x) => x.papel === "proposta") : carr.cenarios.find((x) => x.id === escolhas.get(carr.id) && x.papel === "proposta");
    if (prop) propostas++;
    const outro = escolhas === null || prop ? null : carr.cenarios.find((x) => x.id === escolhas.get(carr.id));
    const cen = papel === "atual" ? atual : prop ?? outro ?? atual;
    if (!cen) continue;
    const ina = cen.inativos ?? null;
    const reg = { carreiraId: carr.id, nome: carr.nome, ativos: cen.mensal.total.map(BigInt), inativos: ina ? ina.mensal.total.map(BigInt) : zero() };
    porCarreira.push(reg);
    for (let i = 0; i < n; i++) {
      tot.ativos[i] += reg.ativos[i];
      tot.inativos[i] += reg.inativos[i];
      tot.d13Ativos[i] += BigInt(cen.mensal.decimo_terceiro[i]);
      tot.ferias[i] += BigInt(cen.mensal.terco_ferias[i]);
      if (ina) tot.d13Inativos[i] += BigInt(ina.mensal.decimo_terceiro[i]);
      tot.ordinaria[i] += BigInt(cen.mensal.vencimento[i]) + BigInt(cen.mensal.parcelas[i]) + (ina ? BigInt(ina.mensal.proventos[i]) : 0n);
    }
    const pop = (atual ?? cen).populacao;
    if (pop) for (let i = 0; i < n; i++) if (Number(pop.ingressantes[i]) > 0) tot.ingressantes[i] += 1n;
  }
  return { tot, porCarreira, temProposta: propostas > 0 };
}

/**
 * Base de comparação da "proposta" (21.7): `opcoes.pacote` (id ou objeto; `null` força a primeira proposta; ausente usa `estudo.lrf.pacote`).
 * Devolve `{ tipo, pacoteId, pacoteNome, escolhas }` (`escolhas` nulo na primeira proposta); `ErroMotor` se o pacote não existe ou é inválido.
 */
export function baseDeComparacao(doc, opcoes = {}) {
  const sel = opcoes.pacote !== undefined ? opcoes.pacote : (doc.estudo.lrf?.pacote ?? null);
  if (sel === null) return { tipo: "primeira_proposta", pacoteId: null, pacoteNome: null, escolhas: null };
  if (typeof sel === "string" && !(doc.estudo.pacotes ?? []).some((x) => x.id === sel)) {
    throw new ErroMotor({ codigo: "LRF_PACOTE_INEXISTENTE", mensagem: `A base de comparação da LRF é o pacote ${sel.slice(0, 32)}, que não existe no estudo.`, caminho: "estudo.lrf.pacote" });
  }
  const { pacote, escolhas } = escolhasDoPacote(doc, sel);
  return { tipo: "pacote", pacoteId: pacote.id, pacoteNome: pacote.nome, escolhas };
}

/** Bloco `comparacao` do resultado (21.7): qual base foi usada e o cenário de cada carreira. */
export function blocoComparacao(res, base) {
  const cenarios = res.carreiras.map((c) => {
    const x = base.escolhas === null ? c.cenarios.find((y) => y.papel === "proposta") ?? c.cenarios.find((y) => y.papel === "atual") : c.cenarios.find((y) => y.id === base.escolhas.get(c.id));
    return { carreiraId: c.id, cenarioId: x ? x.id : null, papel: x ? x.papel : null };
  });
  return { tipo: base.tipo, pacoteId: base.pacoteId, pacoteNome: base.pacoteNome, cenarios };
}

/** `Map` carreira → cenário da base de comparação guardada num `comparacao` do resultado (a conta escrita refaz a soma com ela). */
function escolhasDe(comparacao) {
  return comparacao && comparacao.tipo === "pacote" ? new Map(comparacao.cenarios.map((x) => [x.carreiraId, x.cenarioId])) : null;
}

function checarSeguro(x, onde) {
  if (x > MAXS || x < -MAXS) throw new ErroMotor({ codigo: "RESULTADO_GRANDE_DEMAIS", mensagem: `Um valor da LRF (${onde}) passa do maior valor que o simulador consegue representar com exatidão.`, caminho: "" });
  return Number(x);
}

// ------------------------------------------------------------------------------------------- LRF

function mapaLista(lista) {
  return new Map((lista ?? []).map((x) => [x.exercicio, centavosGrande(x.valor)]));
}

/** RCL do exercício `y` (centavos, BigInt) e a origem: informada ou projetada a partir do exercício conhecido mais próximo (seção 8.3). */
function criarRcl(lrf, y0) {
  const conhecidos = mapaLista(lrf.rcl?.exercicios);
  if (lrf.rcl?.base !== undefined && lrf.rcl?.base !== null && !conhecidos.has(y0)) conhecidos.set(y0, centavosGrande(lrf.rcl.base));
  const g = microPercentual(lrf.rcl?.crescimento_anual ?? "0");
  const fator = E8 + BigInt(g);
  const cache = new Map();
  return (y) => {
    if (cache.has(y)) return cache.get(y);
    let r;
    if (conhecidos.has(y)) r = { valor: conhecidos.get(y), origem: "informada" };
    else {
      let melhor = null;
      for (const k of conhecidos.keys()) if (melhor === null || Math.abs(k - y) < Math.abs(melhor - y) || (Math.abs(k - y) === Math.abs(melhor - y) && k < melhor)) melhor = k;
      const d = y - melhor;
      const v = conhecidos.get(melhor);
      const exp = BigInt(Math.abs(d));
      const valor = d >= 0 ? rdiv(v * fator ** exp, E8 ** exp) : rdiv(v * E8 ** exp, fator ** exp);
      r = { valor, origem: "projetada" };
    }
    cache.set(y, r);
    return r;
  };
}

/** Janela de despesa informada por exercício (`outras`, `deducoes`) distribuída por igual nos 12 meses (seção 8.3). */
function janelaInformada(mapa, anosDosMeses, ausentes, tem) {
  let num = 0n;
  for (const y of anosDosMeses) {
    if (mapa.has(y)) num += mapa.get(y);
    else if (tem) ausentes.add(y);
  }
  return rdiv(num, 12n);
}

function faixaDe(D, RCL, micro) {
  const A = D * E8 * 100n;
  const T = (k) => BigInt(k) * micro * RCL;
  if (A <= T(90)) return 0;
  if (A <= T(95)) return 1;
  if (A <= T(100)) return 2;
  return 3;
}

function metricas(D, RCL, micro) {
  if (RCL <= 0n) throw new ErroMotor({ codigo: "LRF_INVALIDO", mensagem: "A RCL do quadrimestre é zero ou negativa.", caminho: "estudo.lrf.rcl" });
  const A = D * E8 * 100n;
  const T = (k) => BigInt(k) * micro * RCL;
  const faixa = faixaDe(D, RCL, micro);
  const denM = 100n * E8;
  const excessoNum = D * E8 - micro * RCL;
  return {
    pctRcl: formatarFracao(D * 100n, RCL, 4),
    pctLimite: formatarFracao(A, micro * RCL, 4),
    faixa: FAIXAS[faixa],
    faixaIndice: faixa,
    margemAlerta: rdivS(T(90) - A, denM),
    margemPrudencial: rdivS(T(95) - A, denM),
    margemMaxima: rdivS(T(100) - A, denM),
    excesso: faixa === 3 ? rdivS(excessoNum, E8) : 0n,
    minimoPrimeiroQuadrimestre: faixa === 3 ? rdivS(excessoNum, 3n * E8) : 0n,
  };
}

const numM = (m, onde) => ({
  pctRcl: m.pctRcl, pctLimite: m.pctLimite, faixa: m.faixa,
  margemAlerta: checarSeguro(m.margemAlerta, onde), margemPrudencial: checarSeguro(m.margemPrudencial, onde), margemMaxima: checarSeguro(m.margemMaxima, onde),
  excesso: checarSeguro(m.excesso, onde), minimoPrimeiroQuadrimestre: checarSeguro(m.minimoPrimeiroQuadrimestre, onde),
});

/** Ajuste de competência (seção 8.3): 13º e 1/3 de férias da janela pelos meses do exercício a que pertencem. */
function ajusteCompetencia(res, serie, fim) {
  const pref = prefixo(serie);
  const de = fim - 11;
  const pago = pref[fim + 1] - pref[de];
  let num12 = 0n; // numerador sobre 12
  let aprox = false;
  for (const ex of res.exercicios) {
    const a = Math.max(ex.inicio, de);
    const b = Math.min(ex.fim, fim);
    if (a > b) continue;
    const cnt = BigInt(b - a + 1);
    if (ex.meses === 12) num12 += cnt * (pref[ex.fim + 1] - pref[ex.inicio]);
    else {
      num12 += 12n * (pref[b + 1] - pref[a]); // exercício inicial parcial: fica no mês do pagamento
      aprox = true;
    }
  }
  return { ajuste: rdivS(num12 - 12n * pago, 12n), aprox };
}

function nomePoder(l) {
  return `${NOME_PODER[l.poder]}${l.esfera === "uniao" ? " da União" : l.esfera === "estado" ? " estadual" : " municipal"}`;
}

/** Linha de base do RGF em `mes_posicao` (seção 8.3). */
function linhaBase(lrf, y0, mesPosicao, micro, rclDe) {
  if (lrf.rcl?.base === undefined || lrf.rcl?.base === null) return null;
  const RCL = centavosGrande(lrf.rcl.base);
  void rclDe;
  const base = { mes: mesPosicao, rcl: checarSeguro(RCL, "RCL"), limite: checarSeguro(rdiv(micro * RCL, E8), "limite"), dtp: null, pctRcl: null, pctLimite: null, faixa: null, margemAlerta: null, margemPrudencial: null, margemMaxima: null };
  if (lrf.dtp?.base !== undefined && lrf.dtp?.base !== null) {
    const D = centavosGrande(lrf.dtp.base);
    const m = numM(metricas(D, RCL, micro), "linha de base");
    Object.assign(base, { dtp: checarSeguro(D, "despesa"), ...m });
  }
  void y0;
  return base;
}

const BASE_LEGAL = {
  L1: "LRF, art. 59, § 1º, II",
  L2: "LRF, art. 22, parágrafo único, I a V",
  L3: "LRF, arts. 19 e 23",
  L4: "Derivado: comparação entre os cenários",
  L5: "LRF, art. 22, parágrafo único, IV",
  C1: "LRF, art. 21, II e § 1º, I",
  C2: "LRF, art. 21, III e IV, b",
  C3: "LRF, art. 21 (leitura do órgão)",
  E1: "Lei 9.504/1997, art. 73, VIII",
  E2: "Lei 9.504/1997, art. 73, V",
};
const CAUTELA = " A ferramenta informa; quem decide é o órgão.";

function alerta(codigo, cenario, mes, extra) {
  return { codigo, cenario, mes, exercicio: null, q: null, subtipo: null, gravidade: "atencao", baseLegal: BASE_LEGAL[codigo], hipotese: false, origemHipotese: null, texto: "", meses: mes === null ? [] : [mes], ...extra };
}

function verificarLrfBloco(doc, res, avisos, base) {
  const lrf = doc.estudo.lrf;
  const n = res.meses.length;
  const y0 = Number(doc.estudo.mes_posicao.slice(0, 4));
  const padrao = limitePadrao(lrf.esfera, lrf.poder, lrf.estado_com_tcm === true);
  const informado = lrf.limite_pct_poder !== undefined && lrf.limite_pct_poder !== null;
  const pctTxt = informado ? lrf.limite_pct_poder : padrao.pct;
  const micro = BigInt(microPercentual(pctTxt));
  const ncMicro = BigInt(microPercentual(lrf.inativos_nao_computados_pct ?? "0"));
  const rclDe = criarRcl(lrf, y0);
  const outras = mapaLista(lrf.dtp?.outras);
  const deducoes = mapaLista(lrf.dtp?.deducoes);
  const temOutras = outras.size > 0;
  const temDed = deducoes.size > 0;
  const S = { atual: seriesDoPapel(res, "atual"), proposta: seriesDoPapel(res, "proposta", base.escolhas) };
  if (base.tipo === "pacote" && !S.proposta.temProposta) avisos.push({ codigo: "LRF_PACOTE_SEM_PROPOSTA", mensagem: `O pacote ${base.pacoteNome} não escolhe nenhuma proposta: a proposta da LRF vale o cenário atual.` });
  const temInativos = res.carreiras.some((c) => c.cenarios.some((x) => x.inativos));
  if (!temInativos) avisos.push({ codigo: "LRF_INATIVOS_AUSENTES", mensagem: "O estudo não tem inativos nem pensionistas: a despesa com pessoal da LRF considera só os ativos. Confira se o ente tem inativos." });
  const prefAt = {};
  for (const p of ["atual", "proposta"]) {
    const t = S[p].tot;
    prefAt[p] = { ativos: prefixo(t.ativos), inativos: prefixo(t.inativos), porCarreira: S[p].porCarreira.map((c) => ({ id: c.carreiraId, ativos: prefixo(c.ativos), inativos: prefixo(c.inativos) })) };
  }
  const sazA = { atual: S.atual.tot.d13Ativos.map((x, i) => x + S.atual.tot.ferias[i]), proposta: S.proposta.tot.d13Ativos.map((x, i) => x + S.proposta.tot.ferias[i]) };
  const quadrimestres = [];
  const rclQuad = new Map((lrf.rcl?.quadrimestres ?? []).map((x) => [x.mes, centavosGrande(x.valor)]));
  const dtpBase = lrf.dtp?.base !== undefined && lrf.dtp?.base !== null ? centavosGrande(lrf.dtp.base) : null;
  let nCompletado = 0;
  let nRclInformada = 0;
  const ausentes = new Set();
  let ndConta = 0;
  let ponderada = false;
  let aproxAviso = false;
  for (let i = 0; i < n; i++) {
    const mm = Number(res.meses[i].slice(5, 7));
    if (mm !== 4 && mm !== 8 && mm !== 12) continue;
    const q = mm / 4;
    const y = Number(res.meses[i].slice(0, 4));
    const falta = Math.max(0, 11 - i); // meses da janela antes do primeiro mês calculado
    const base = { exercicio: y, q, mes: res.meses[i], indice: i, nd: false, motivo: null, mesesCalculados: Math.min(i + 1, 12), mesesDaBase: falta, completadoPelaBase: falta > 0, competenciaAproximada: false };
    if (falta > 0 && dtpBase === null) {
      ndConta++;
      quadrimestres.push({ ...base, nd: true, motivo: "MENOS_DE_12_MESES", completadoPelaBase: false, mesesDaBase: 0, rcl: null, limite: null, outras: null, deducoes: null, cenarios: null });
      continue;
    }
    if (falta > 0) nCompletado++;
    const de = i - 11 + falta; // primeiro mês calculado da janela
    // RCL do quadrimestre (hipótese da seção 8.3)
    const a = rclDe(y);
    const b = q === 3 ? null : rclDe(y - 1);
    let RCL;
    let pesos;
    let origem;
    if (rclQuad.has(res.meses[i])) {
      RCL = rclQuad.get(res.meses[i]);
      origem = "informada_quadrimestre";
      pesos = [{ exercicio: y, meses: 12, valor: checarSeguro(RCL, "RCL"), origem, mes: res.meses[i] }];
      nRclInformada++;
    } else if (q === 3) { RCL = a.valor; pesos = [{ exercicio: y, meses: 12, valor: checarSeguro(a.valor, "RCL"), origem: a.origem }]; origem = a.origem; }
    else {
      const mesesAnt = q === 1 ? 8n : 4n;
      RCL = rdiv(mesesAnt * b.valor + (12n - mesesAnt) * a.valor, 12n);
      pesos = [{ exercicio: y - 1, meses: Number(mesesAnt), valor: checarSeguro(b.valor, "RCL"), origem: b.origem }, { exercicio: y, meses: 12 - Number(mesesAnt), valor: checarSeguro(a.valor, "RCL"), origem: a.origem }];
      origem = "ponderada";
      ponderada = true;
    }
    const anos = [];
    for (let k = de; k <= i; k++) anos.push(Number(res.meses[k].slice(0, 4)));
    const outraQ = janelaInformada(outras, anos, ausentes, temOutras);
    const dedQ = janelaInformada(deducoes, anos, ausentes, temDed);
    const limiteQ = rdiv(micro * RCL, E8);
    const cenarios = {};
    let aprox = false;
    for (const p of ["atual", "proposta"]) {
      const pa = prefAt[p];
      const ativos = pa.ativos[i + 1] - pa.ativos[de];
      const inat = pa.inativos[i + 1] - pa.inativos[de];
      const ajA = falta > 0 ? { ajuste: 0n, aprox: false } : ajusteCompetencia(res, sazA[p], i);
      const ajI = falta > 0 ? { ajuste: 0n, aprox: false } : ajusteCompetencia(res, S[p].tot.d13Inativos, i);
      const daBase = falta > 0 ? rdiv(BigInt(falta) * dtpBase, 12n) : 0n;
      if (ajA.aprox || ajI.aprox) aprox = true;
      const nc = rdiv(ncMicro * (inat + ajI.ajuste < 0n ? 0n : inat + ajI.ajuste), E8);
      const D = ativos + ajA.ajuste + inat + ajI.ajuste - nc - dedQ + outraQ + daBase;
      const m = numM(metricas(D, RCL, micro), `${res.meses[i]}`);
      cenarios[p] = {
        ativos: checarSeguro(ativos, "ativos"), ajusteAtivos: checarSeguro(ajA.ajuste, "ajuste"), inativos: checarSeguro(inat, "inativos"), ajusteInativos: checarSeguro(ajI.ajuste, "ajuste"),
        naoComputados: checarSeguro(nc, "inativos não computados"), deducoes: checarSeguro(dedQ, "deduções"), outras: checarSeguro(outraQ, "outras despesas"), daBase: checarSeguro(daBase, "despesa da base"), dtp: checarSeguro(D, "despesa"),
        ...m,
        porCarreira: pa.porCarreira.map((c) => ({ carreiraId: c.id, ativos: checarSeguro(c.ativos[i + 1] - c.ativos[de], "ativos"), inativos: checarSeguro(c.inativos[i + 1] - c.inativos[de], "inativos") })),
      };
    }
    if (aprox) aproxAviso = true;
    quadrimestres.push({ ...base, competenciaAproximada: aprox, rcl: { centavos: checarSeguro(RCL, "RCL"), origem, pesos }, limite: checarSeguro(limiteQ, "limite"), outras: checarSeguro(outraQ, "outras"), deducoes: checarSeguro(dedQ, "deduções"), cenarios });
  }
  const linha = linhaBase(lrf, y0, doc.estudo.mes_posicao, micro, rclDe);
  // alertas L1 a L5
  const alertas = [];
  const ingresso = (p, k0, k1) => {
    const meses = [];
    for (let k = k0; k <= k1; k++) if (S[p].tot.ingressantes[k] > 0n) meses.push(res.meses[k]);
    return meses;
  };
  const fimMandato = confirmadoCal(doc.estudo.calendario) ? doc.estudo.calendario.fim_mandato ?? null : null;
  const baseFaixa = linha && linha.faixa ? FAIXAS.indexOf(linha.faixa) : -1;
  const faixaDo = (qd, p) => FAIXAS.indexOf(qd.cenarios[p].faixa);
  for (const qd of quadrimestres) {
    if (qd.nd) continue;
    const loc = `no ${ordQ(qd.q)} de ${qd.exercicio} (${mesBr(qd.mes)})`;
    for (const p of ["atual", "proposta"]) {
      if (p === "proposta" && !S.proposta.temProposta) continue;
      const c = qd.cenarios[p];
      const f = faixaDo(qd, p);
      const reg = { exercicio: qd.exercicio, q: qd.q };
      const quem = p === "atual" ? "O cenário atual" : "A proposta";
      if (f === 1) alertas.push(alerta("L1", p, qd.mes, { ...reg, gravidade: "informativo", texto: `${quem} chega a ${ptPct2(c.pctLimite)} do limite de despesa com pessoal ${loc}: faixa de alerta (acima de 90% do limite). Nessa faixa a LRF manda o Tribunal de Contas alertar o Poder.${CAUTELA}` }));
      if (f === 2) {
        const forte = p === "atual" || FAIXAS.indexOf(qd.cenarios.atual.faixa) >= 2 || baseFaixa >= 2;
        alertas.push(alerta("L2", p, qd.mes, {
          ...reg, subtipo: forte ? "forte" : "cruzamento", gravidade: "vedacao",
          texto: `${quem} chega a ${ptPct2(c.pctLimite)} do limite ${loc}: faixa prudencial (acima de 95%). ${forte ? "O Poder já está nessa faixa antes da proposta: a vedação já vale." : "Só a proposta chega a essa faixa: se ela for aprovada, o Poder passa a ter a vedação."} Ficam vedados conceder vantagem, aumento ou reajuste (salvo revisão geral e decisão judicial), criar cargo, alterar estrutura de carreira que aumente a despesa, prover cargo (salvo reposição por aposentadoria ou falecimento em educação, saúde e segurança) e fazer hora extra.${CAUTELA}`,
        }));
      }
      if (f === 3) {
        const ultimo = fimMandato !== null && qd.q === 1 && Number(fimMandato.slice(0, 4)) === qd.exercicio;
        alertas.push(alerta("L3", p, qd.mes, {
          ...reg, gravidade: "vedacao",
          texto: `${quem} passa do limite de despesa com pessoal ${loc}: ${ptPct2(c.pctLimite)} do limite, excesso de ${reais(c.excesso)}. O excesso deve ser eliminado nos dois quadrimestres seguintes, pelo menos um terço (${reais(c.minimoPrimeiroQuadrimestre)}) no primeiro.${ultimo ? " É o primeiro quadrimestre do último ano do mandato: as restrições valem de imediato." : ""}${CAUTELA}`,
        }));
      }
      if (f >= 2) {
        const mi = ingresso(p, qd.indice - 3, qd.indice);
        if (mi.length > 0) alertas.push(alerta("L5", p, mi[0], { ...reg, meses: mi, texto: `Há ingressos de servidores (${mesesBr(mi)}) em quadrimestre já na faixa ${NOME_FAIXA[FAIXAS[f]]} ${nomeCen(p)}. O provimento de cargo é vedado nessa faixa, salvo reposição por aposentadoria ou falecimento em educação, saúde e segurança.${CAUTELA}` }));
      }
    }
    if (S.proposta.temProposta) {
      const fa = faixaDo(qd, "atual");
      const fp = faixaDo(qd, "proposta");
      if (fp > fa) {
        alertas.push(alerta("L4", "proposta", qd.mes, { exercicio: qd.exercicio, q: qd.q, texto: `A proposta piora a faixa de despesa com pessoal ${loc}: de ${NOME_FAIXA[FAIXAS[fa]]} (${ptPct2(qd.cenarios.atual.pctLimite)} do limite) para ${NOME_FAIXA[FAIXAS[fp]]} (${ptPct2(qd.cenarios.proposta.pctLimite)}).${CAUTELA}` }));
      }
    }
  }
  const ordemAl = (x) => `${String(x.exercicio).padStart(4, "0")}${x.q}${x.codigo}${x.cenario}`;
  alertas.sort((x, y) => (ordemAl(x) < ordemAl(y) ? -1 : ordemAl(x) > ordemAl(y) ? 1 : 0));
  // resumo
  const resumo = { atual: null, proposta: null, mudaDeFaixa: false, nQuadrimestresNd: ndConta, nQuadrimestresCompletados: nCompletado, semDados: ndConta === quadrimestres.length };
  for (const p of ["atual", "proposta"]) {
    let pior = -1;
    let mesPior = null;
    let pctPior = null;
    let mesMax = null;
    let maxPct = null;
    for (const qd of quadrimestres) {
      if (qd.nd) continue;
      const f = faixaDo(qd, p);
      const v = qd.cenarios[p].pctLimite;
      if (f > pior) { pior = f; mesPior = qd.mes; pctPior = v; }
      if (maxPct === null || Number(v) > Number(maxPct)) { maxPct = v; mesMax = qd.mes; }
    }
    resumo[p] = { pior: pior < 0 ? null : FAIXAS[pior], mesPrimeiroNaFaixa: mesPior, pctLimitePrimeiroNaFaixa: pctPior, mesDoMaximo: mesMax, pctLimite: maxPct };
  }
  resumo.mudaDeFaixa = resumo.atual.pior !== resumo.proposta.pior;
  // avisos do resultado
  const av = [];
  if (nCompletado > 0) av.push({ codigo: "LRF_QUADRIMESTRE_COMPLETADO", mensagem: `${nCompletado} ${nCompletado === 1 ? "quadrimestre foi completado" : "quadrimestres foram completados"} com a despesa da linha de base (1/12 por mês que falta; premissa): o estudo não tem 12 meses calculados até ${nCompletado === 1 ? "ele" : "eles"}.` });
  if (nRclInformada > 0) av.push({ codigo: "LRF_RCL_INFORMADA", mensagem: `${nRclInformada} ${nRclInformada === 1 ? "quadrimestre usa" : "quadrimestres usam"} a RCL do RGF informada no lugar da estimativa.` });
  if (ndConta > 0) av.push({ codigo: "LRF_QUADRIMESTRE_PARCIAL", mensagem: `${ndConta} ${ndConta === 1 ? "quadrimestre" : "quadrimestres"} sem 12 meses calculados e sem a despesa da linha de base: "n/d".` });
  if (ponderada) av.push({ codigo: "LRF_RCL_PONDERADA", mensagem: "A RCL de abril e de agosto é uma média dos exercícios vizinhos ponderada pelos meses (hipótese: receita igual em todos os meses). Informe a RCL do quadrimestre do RGF quando tiver." });
  if (aproxAviso) av.push({ codigo: "LRF_COMPETENCIA_APROXIMADA", mensagem: "Há quadrimestre com exercício inicial parcial: o 13º e o 1/3 de férias dele ficam no mês do pagamento." });
  if (ausentes.size > 0) av.push({ codigo: "LRF_OUTRAS_SEM_VALOR", mensagem: `Exercício sem valor nas outras despesas ou nas deduções (${[...ausentes].sort().join(", ")}): contado como R$ 0,00.` });
  for (const x of avisos) av.push(x);
  const rotuloRcl = rotuloDaRcl(lrf);
  const saida = {
    versao: 1, esfera: lrf.esfera, poder: lrf.poder,
    limite: { pct: pctTxt, origem: informado ? "informado" : "padrao", baseLegal: informado ? "Informado pelo usuário" : padrao.baseLegal },
    inativosNaoComputadosPct: lrf.inativos_nao_computados_pct ?? "0", somenteEstudo: !temOutras,
    rotuloRcl, base: linha, comparacao: blocoComparacao(res, base), quadrimestres, alertas, resumo, premissas: [], avisos: av,
  };
  saida.premissas = premissasLrfItens(doc, saida).map((x) => ({ chave: x.item, rotulo: x.rotulo, texto: x.valor }));
  return saida;
}

function rotuloDaRcl(lrf) {
  const g = microPercentual(lrf.rcl?.crescimento_anual ?? "0");
  const lista = (lrf.rcl?.exercicios ?? []).length;
  if (g === 0) return lista > 0 ? "RCL informada por exercício; RCL constante nos demais" : "RCL constante";
  return `RCL com crescimento de ${lrf.rcl.crescimento_anual}% ao ano nos exercícios sem valor informado`;
}

// ------------------------------------------------------------------------------------------- calendário

function confirmadoCal(cal) {
  return cal !== undefined && cal !== null && cal.confirmado_em !== undefined && cal.confirmado_em !== null;
}

function verificarCalendarioBloco(doc, res, base) {
  const cal = doc.estudo.calendario;
  const n = res.meses.length;
  const idx = res.meses.map(indiceMes);
  const h0 = primeiroDiaDoMes(idx[0]);
  const h1 = ultimoDiaDoMes(idx[n - 1]);
  const dur = cal.duracao_mandato_anos ?? 4;
  const fimDia = cal.fim_mandato ? diaDe(cal.fim_mandato) : null;
  const eleicoes = (cal.eleicoes ?? []).map((e) => ({ eleicao: diaDe(e.data_eleicao), posse: diaDe(e.data_posse), origem: e.origem ?? null }));
  const fins = [];
  if (fimDia !== null) {
    const { a, m, d } = partes(fimDia);
    for (let k = 0; k < 200; k++) {
      const ano = a + k * dur;
      if (ano > ANO_MAX) break;
      const f = dia(ano, m, Math.min(d, diasNoMes(ano, m)));
      if (f - 180 > h1) break;
      if (f >= h0) fins.push(f);
    }
  }
  const janelas = [];
  for (const f of fins) janelas.push({ tipo: "mandato_180", de: dataDe(f - 180), ate: dataDe(f), fim: dataDe(f) });
  for (const e of eleicoes) {
    janelas.push({ tipo: "revisao_geral", de: dataDe(e.eleicao - 180), ate: dataDe(e.posse), eleicao: dataDe(e.eleicao) });
    janelas.push({ tipo: "nomeacoes", de: dataDe(somarMeses(e.eleicao, -3)), ate: dataDe(e.posse), eleicao: dataDe(e.eleicao) });
  }
  const situacao = fimDia === null && eleicoes.length === 0 ? "vazio" : confirmadoCal(cal) ? "confirmado" : "nao_confirmado";
  const saida = { versao: 1, comparacao: blocoComparacao(res, base), situacao, confirmadoEm: confirmadoCal(cal) ? cal.confirmado_em : null, fimMandato: cal.fim_mandato ?? null, duracaoMandatoAnos: dur, fimsDeMandato: fins.map(dataDe), janelas, alertas: [], avisos: [] };
  if (situacao === "nao_confirmado") {
    saida.avisos.push({ codigo: "CALENDARIO_NAO_CONFIRMADO", mensagem: "As datas do calendário ainda não foram confirmadas: os alertas de mandato e de período eleitoral só valem depois da sua confirmação." });
    return saida;
  }
  if (situacao === "vazio") return saida;
  if (fimDia === null) saida.avisos.push({ codigo: "CALENDARIO_SEM_FIM_MANDATO", mensagem: "O calendário confirmado não tem o fim do mandato: os alertas dos 180 dias finais (C1 a C3) não saem." });
  const dentro = (de, ate) => {
    const lista = [];
    for (let i = 0; i < n; i++) if (mesToca(idx[i], de, ate)) lista.push(i);
    return lista;
  };
  const S = { atual: seriesDoPapel(res, "atual"), proposta: seriesDoPapel(res, "proposta", base.escolhas) };
  const total = (p, i) => S[p].tot.ativos[i] + S[p].tot.inativos[i];
  const alertas = [];
  const tx = (lista) => lista.map((i) => res.meses[i]);
  for (const f of fins) {
    const win = dentro(f - 180, f);
    if (win.length === 0) continue;
    const jan = `${dataBr(f - 180)} a ${dataBr(f)}`;
    if (S.proposta.temProposta) {
      const pos = win.filter((i) => total("proposta", i) - total("atual", i) > 0n);
      if (pos.length > 0) alertas.push(alerta("C1", "proposta", res.meses[pos[0]], { gravidade: "vedacao", meses: tx(pos).slice(0, 24), texto: `A proposta aumenta a despesa com pessoal em ${mesesBr(tx(pos).slice(0, 6))}${pos.length > 6 ? " e outros meses" : ""}, dentro dos 180 dias antes do fim do mandato (${jan}). A LRF considera nulo o ato que resulte em aumento da despesa com pessoal nesse período.${CAUTELA}` }));
    }
    const ref = win[0] - 1;
    if (ref >= 0) {
      const sobe = {};
      for (const p of ["atual", "proposta"]) sobe[p] = win.filter((i) => S[p].tot.ordinaria[i] > S[p].tot.ordinaria[ref]);
      const iguais = sobe.atual.length > 0 && sobe.atual.join() === sobe.proposta.join();
      const emitir = (p, lista) => alertas.push(alerta("C3", p, res.meses[lista[0]], { gravidade: "informativo", hipotese: true, origemHipotese: "leitura_do_orgao", meses: tx(lista).slice(0, 24), texto: `A remuneração ordinária ${nomeCen(p)} sobe em relação ao mês anterior à janela dos 180 dias finais do mandato (${jan}), em ${mesesBr(tx(lista).slice(0, 6))}. Inclui revisão geral e progressões. A leitura de que isso é aumento vedado é do órgão (o art. 21 não traz a ressalva da revisão geral).${CAUTELA}` }));
      if (iguais && S.proposta.temProposta) emitir("ambos", sobe.atual);
      else {
        if (sobe.atual.length > 0) emitir("atual", sobe.atual);
        if (sobe.proposta.length > 0 && S.proposta.temProposta) emitir("proposta", sobe.proposta);
      }
    }
  }
  // C2: versão de tabela ou parcela do ganho depois do fim do mandato (seção 21.3, item 3)
  if (fins.length > 0 || fimDia !== null) for (const al of alertasC2(doc, res, fimDia, dur, base)) alertas.push(al);
  for (const e of eleicoes) {
    const ano = partes(e.eleicao).a;
    const revDe = e.eleicao - 180;
    const revJan = dentro(revDe, e.posse);
    const ind = (cal.indice_recomposicao_pct ?? []).find((x) => x.exercicio === ano);
    for (const r of doc.estudo.revisoes_gerais ?? []) {
      const ri = indiceMes(r.mes);
      if (!mesToca(ri, revDe, e.posse) || r.mes <= doc.estudo.mes_posicao) continue;
      let subtipo = "sem_indice";
      let grav = "atencao";
      let comp = "Sem o índice de recomposição do ano da eleição para comparar, não dá para dizer se ela excede a recomposição da perda do poder aquisitivo.";
      if (ind) {
        if (microPercentual(r.percentual) > microPercentual(ind.percentual)) { subtipo = "excede_recomposicao"; comp = `Ela (${ptPct(r.percentual)}) excede a recomposição informada (${ptPct(ind.percentual)}).`; }
        else { subtipo = "dentro_da_recomposicao"; grav = "informativo"; comp = `Ela (${ptPct(r.percentual)}) não excede a recomposição informada (${ptPct(ind.percentual)}).`; }
      }
      alertas.push(alerta("E1", "ambos", r.mes, { subtipo, gravidade: grav, hipotese: true, origemHipotese: "interpretacao_do_app", texto: `Revisão geral em ${mesBr(r.mes)}, dentro do período de 180 dias antes da eleição de ${dataBr(e.eleicao)} até a posse (${dataBr(revDe)} a ${dataBr(e.posse)}). ${comp} A lei veda a revisão geral que exceda a recomposição nesse período; a interpretação de que o prazo começa 180 dias antes da eleição é do simulador (hipótese do app).${CAUTELA}` }));
    }
    void revJan;
    const nomDe = somarMeses(e.eleicao, -3);
    const nom = dentro(nomDe, e.posse).filter((i) => S.atual.tot.ingressantes[i] > 0n || S.proposta.tot.ingressantes[i] > 0n);
    if (nom.length > 0) alertas.push(alerta("E2", "ambos", res.meses[nom[0]], { gravidade: "atencao", meses: tx(nom).slice(0, 24), texto: `Há ingressos de servidores esperados em ${mesesBr(tx(nom).slice(0, 6))}, entre três meses antes da eleição de ${dataBr(e.eleicao)} e a posse (${dataBr(nomDe)} a ${dataBr(e.posse)}). A lei veda nomear, contratar ou admitir nesse período, com ressalvas (concurso homologado antes do prazo, cargo em comissão, serviço essencial); o simulador não avalia as ressalvas.${CAUTELA}` }));
  }
  const ord = (x) => `${x.mes}${x.codigo}${x.cenario}`;
  alertas.sort((x, y) => (ord(x) < ord(y) ? -1 : ord(x) > ord(y) ? 1 : 0));
  saida.alertas = alertas;
  return saida;
}

/** C2 (seção 21.3, item 3): versões de tabela e parcelas do ganho depois do fim do mandato em que a proposta começa. */
function alertasC2(doc, res, fimDia, dur, base) {
  const out = [];
  if (fimDia === null) return out;
  const h1 = ultimoDiaDoMes(indiceMes(res.meses[res.meses.length - 1]));
  for (const carr of doc.carreiras) {
    for (const cen of carr.cenarios) {
      if (cen.papel !== "proposta") continue;
      if (base.escolhas !== null && base.escolhas.get(carr.id) !== cen.id) continue; // 21.7: só os cenários que o pacote escolhe
      const v0 = diaDe(`${cen.inicio_vigencia}-01`);
      if (v0 === null) continue;
      // fim do mandato em que cai o início da vigência: o primeiro fim >= V
      let fim = fimDia;
      const { a, m, d } = partes(fimDia);
      for (let k = 0; fim < v0 && k < 200; k++) fim = dia(a + k * dur, m, Math.min(d, diasNoMes(a + k * dur, m)));
      if (fim < v0) continue;
      const mesFim = (idxMes) => primeiroDiaDoMes(idxMes) > fim;
      const versoes = cen.regras.versoes.slice().sort((x, y) => indiceMes(x.inicio_vigencia) - indiceMes(y.inicio_vigencia));
      for (let k = 1; k < versoes.length; k++) {
        const vi = indiceMes(versoes[k].inicio_vigencia);
        if (!mesFim(vi) || primeiroDiaDoMes(vi) > h1) continue;
        if (versaoAcima(cen, versoes[k], versoes[k - 1])) {
          out.push(alerta("C2", "proposta", versoes[k].inicio_vigencia, { subtipo: "tabela", gravidade: "vedacao", texto: `A proposta (${cen.nome}, carreira ${carr.nome}) tem nova versão de tabela com início em ${mesBr(versoes[k].inicio_vigencia)}, depois do fim do mandato (${dataBr(fim)}), com valores acima da versão anterior. A LRF veda aumento que preveja parcelas a serem implementadas depois do fim do mandato.${CAUTELA}` }));
        }
      }
      const parc = Array.isArray(cen.enquadramento?.parcelamento_ganho) ? cen.enquadramento.parcelamento_ganho.slice().sort((x, y) => x.meses_apos_vigencia - y.meses_apos_vigencia) : [];
      for (let k = 0; k < parc.length; k++) {
        const antes = k === 0 ? 0 : microPercentual(parc[k - 1].pct_acumulado);
        if (microPercentual(parc[k].pct_acumulado) <= antes) continue;
        const mi = indiceMes(cen.inicio_vigencia) + parc[k].meses_apos_vigencia;
        if (!mesFim(mi) || primeiroDiaDoMes(mi) > h1) continue;
        out.push(alerta("C2", "proposta", textoMes(mi), { subtipo: "parcela_do_ganho", gravidade: "vedacao", texto: `A proposta (${cen.nome}, carreira ${carr.nome}) paga uma parcela do ganho do enquadramento em ${mesBr(textoMes(mi))}, depois do fim do mandato (${dataBr(fim)}). A LRF veda aumento que preveja parcelas a serem implementadas depois do fim do mandato.${CAUTELA}` }));
      }
    }
  }
  return out;
}

function versaoAcima(cen, nova, anterior) {
  try {
    const eixos = cen.regras.eixos;
    const ta = new Map(tabelasDaVersao(anterior).map((t) => [t.carga, t.json]));
    for (const t of tabelasDaVersao(nova)) {
      const ant = ta.get(t.carga);
      if (!ant) continue;
      const x = tabelaBase(t.json, eixos);
      const y = tabelaBase(ant, eixos);
      for (let i = 0; i < x.length; i++) if (x[i] > y[i]) return true;
    }
  } catch {
    return false;
  }
  return false;
}

// ------------------------------------------------------------------------------------------- ponto de entrada

/**
 * Verifica a LRF e o calendário sobre o `Resultado` do motor (seções 21.3 a 21.5). Devolve `{ lrf?, calendario? }`: só as chaves cujo bloco
 * existe e (LRF) está ligado. Pura. `calcular` chama esta função e acrescenta as chaves ao resultado.
 */
export function verificarLrf(doc, res, opcoes = {}) {
  const saida = {};
  const e = doc.estudo;
  let base;
  let erroBase = null;
  try {
    base = baseDeComparacao(doc, opcoes);
  } catch (erro) {
    erroBase = erro;
    base = { tipo: "primeira_proposta", pacoteId: null, pacoteNome: null, escolhas: null };
  }
  // a LRF e o calendário nunca derrubam o resultado dos ativos: se algo falhar só aqui, vira aviso (revisão de segurança, A8-2)
  if (e.lrf && e.lrf.ativo === true) {
    try {
      if (erroBase !== null) throw erroBase;
      saida.lrf = verificarLrfBloco(doc, res, [], base);
    } catch (erro) {
      saida.lrf = lrfNaoCalculada(doc, erro, res);
    }
  }
  if (e.calendario) {
    try {
      if (erroBase !== null) throw erroBase;
      saida.calendario = verificarCalendarioBloco(doc, res, base);
    } catch (erro) {
      saida.calendario = {
        versao: 1, comparacao: blocoComparacao(res, { tipo: "primeira_proposta", pacoteId: null, pacoteNome: null, escolhas: null }), situacao: "vazio", naoCalculado: true, confirmadoEm: null, fimMandato: null, duracaoMandatoAnos: 4, fimsDeMandato: [], janelas: [], alertas: [],
        avisos: [{ codigo: "CALENDARIO_NAO_CALCULADO", mensagem: `Os alertas de calendário não puderam ser calculados: ${mensagemDe(erro)}` }],
      };
    }
  }
  return saida;
}

const mensagemDe = (erro) => String(erro && erro.erros ? erro.erros[0].mensagem : erro && erro.message ? erro.message : erro).slice(0, 200);

/** Bloco da LRF quando o cálculo falhou só nela (campos vazios, mesma forma; `naoCalculada: true`). */
function lrfNaoCalculada(doc, erro, res) {
  const l = verificarLrfBlocoSemResultado(doc);
  const vazio = { pior: null, mesPrimeiroNaFaixa: null, pctLimitePrimeiroNaFaixa: null, mesDoMaximo: null, pctLimite: null };
  return {
    versao: 1, naoCalculada: true, esfera: doc.estudo.lrf.esfera, poder: doc.estudo.lrf.poder, limite: l ? l.limite : null,
    inativosNaoComputadosPct: doc.estudo.lrf.inativos_nao_computados_pct ?? "0", somenteEstudo: (doc.estudo.lrf.dtp?.outras ?? []).length === 0, rotuloRcl: rotuloDaRcl(doc.estudo.lrf),
    base: null, comparacao: blocoComparacao(res, { tipo: "primeira_proposta", pacoteId: null, pacoteNome: null, escolhas: null }), quadrimestres: [], alertas: [], resumo: { atual: { ...vazio }, proposta: { ...vazio }, mudaDeFaixa: false, nQuadrimestresNd: 0, nQuadrimestresCompletados: 0, semDados: true },
    premissas: [], avisos: [{ codigo: "LRF_NAO_CALCULADA", mensagem: `A verificação da LRF não pôde ser calculada: ${mensagemDe(erro)} Os demais resultados do estudo não foram afetados.` }],
  };
}

// ------------------------------------------------------------------------------------------- memória de premissas e conta escrita

function premissasLrfItens(doc, l) {
  const lrf = doc.estudo.lrf;
  const g = "LRF";
  const it = (item, valor, origem, rotulo) => ({ grupo: g, item, valor: String(valor), origem, rotulo });
  const out = [];
  out.push(it("Esfera e Poder", `${nomePoder(lrf)}`, "usuario", "informado"));
  out.push(it("Limite do Poder", `${ptPct(l.limite.pct)} da RCL (${l.limite.baseLegal})${l.limite.origem === "padrao" ? "; padrão da LRF" : "; informado"}`, l.limite.origem === "padrao" ? "padrao" : "usuario", l.limite.origem === "padrao" ? "padrao" : "informado"));
  const cmp = l.comparacao ?? (lrf.pacote ? { tipo: "pacote", pacoteNome: (doc.estudo.pacotes ?? []).find((x) => x.id === lrf.pacote)?.nome ?? lrf.pacote } : { tipo: "primeira_proposta" });
  out.push(it("Base de comparação", cmp.tipo === "pacote" ? `pacote ${cmp.pacoteNome}: a "proposta" da LRF vale o cenário que o pacote escolhe em cada carreira` : "primeira proposta de cada carreira (o atual onde não há proposta)", cmp.tipo === "pacote" ? "usuario" : "padrao", cmp.tipo === "pacote" ? "informado" : "padrao"));
  out.push(it("Apuração", "nos quadrimestres (abril, agosto e dezembro), cada um com os 12 meses anteriores; sem 12 meses calculados, n/d", "usuario", "informado"));
  out.push(it("Despesa com pessoal", "ativos e inativos sempre somados, qualquer que seja a chave dos inativos; remuneração bruta, com encargos", "padrao", "padrao"));
  const lista = lrf.rcl?.exercicios ?? [];
  out.push(it("RCL por exercício", `${l.rotuloRcl}${lrf.rcl?.base ? `; base de R$ ${lrf.rcl.base} em ${doc.estudo.mes_posicao}` : ""}${lista.length ? `; informada: ${lista.map((x) => `${x.exercicio} R$ ${x.valor}`).join("; ")}` : ""}`, "usuario", lista.length || lrf.rcl?.base ? "informado" : "padrao"));
  const qi = lrf.rcl?.quadrimestres ?? [];
  if (qi.length > 0) out.push(it("RCL do quadrimestre (RGF)", `informada: ${qi.map((x) => `${mesBr(x.mes)} R$ ${x.valor}`).join("; ")}; substitui a estimativa nesses quadrimestres`, "usuario", "informado"));
  if (l.quadrimestres && l.quadrimestres.some((x) => x.completadoPelaBase)) {
    const k = l.quadrimestres.filter((x) => x.completadoPelaBase).map((x) => x.mes);
    out.push(it("Primeiro quadrimestre completado com a linha de base", `${k.map(mesBr).join(", ")}: os meses sem cálculo valem 1/12 da despesa com pessoal informada (R$ ${lrf.dtp.base}) cada; hipótese do simulador`, "padrao", "hipotese"));
  }
  out.push(it("RCL de abril e agosto", "sem a RCL do RGF informada, média ponderada pelos meses das RCL dos exercícios vizinhos (8/12 e 4/12 em abril, 4/12 e 8/12 em agosto); supõe receita igual em todos os meses; hipótese do simulador", "padrao", "hipotese"));
  out.push(it("Outras despesas com pessoal", l.somenteEstudo ? "não informadas: só o estudo (a despesa do Poder é maior)" : (lrf.dtp.outras).map((x) => `${x.exercicio} R$ ${x.valor}`).join("; "), l.somenteEstudo ? "padrao" : "usuario", l.somenteEstudo ? "padrao" : "informado"));
  if ((lrf.dtp?.deducoes ?? []).length > 0) out.push(it("Deduções (art. 19, § 1º)", lrf.dtp.deducoes.map((x) => `${x.exercicio} R$ ${x.valor}`).join("; "), "usuario", "informado"));
  out.push(it("Inativos não computados", ptPct(l.inativosNaoComputadosPct), l.inativosNaoComputadosPct === "0" ? "padrao" : "usuario", l.inativosNaoComputadosPct === "0" ? "padrao" : "informado"));
  out.push(it("Regime de competência", "13º e 1/3 de férias distribuídos pelos meses do exercício a que pertencem (ajuste em abril e agosto); encargos sobre eles ficam no mês do pagamento; hipótese do simulador", "padrao", "hipotese"));
  return out;
}

function premissasCalendarioItens(doc) {
  const cal = doc.estudo.calendario;
  const g = "Calendário";
  const it = (item, valor, origem, rotulo) => ({ grupo: g, item, valor: String(valor), origem, rotulo });
  const out = [];
  out.push(it("Fim do mandato", cal.fim_mandato ?? "não informado", cal.fim_mandato ? "usuario" : "padrao", cal.fim_mandato ? "informado" : "padrao"));
  out.push(it("Duração do mandato", `${cal.duracao_mandato_anos ?? 4} anos`, cal.duracao_mandato_anos === undefined ? "padrao" : "usuario", cal.duracao_mandato_anos === undefined ? "padrao" : "informado"));
  for (const e of cal.eleicoes ?? []) out.push(it(`Eleição ${dataBr(e.data_eleicao)}`, `posse em ${dataBr(e.data_posse)}; ${e.origem === "informada" ? "data informada pelo usuário" : "data sugerida pelo simulador"}`, e.origem === "informada" ? "usuario" : "padrao", e.origem === "informada" ? "informado" : "sugerido"));
  for (const r of cal.indice_recomposicao_pct ?? []) out.push(it(`Recomposição ${r.exercicio}`, ptPct(r.percentual), "usuario", "informado"));
  out.push(it("Confirmação", cal.confirmado_em ? `datas confirmadas pelo usuário em ${dataBr(cal.confirmado_em)}` : "datas NÃO confirmadas: os alertas de calendário não valem", cal.confirmado_em ? "usuario" : "padrao", cal.confirmado_em ? "informado" : "sugerido"));
  return out;
}

/** Itens da memória de premissas da LRF e do calendário (`{grupo, item, valor, origem, rotulo}`; `origem` `usuario` ou `padrao`). */
export function premissasLrf(doc, resultado) {
  const out = [];
  if (doc.estudo.lrf && doc.estudo.lrf.ativo === true) {
    const l = resultado && resultado.lrf && !resultado.lrf.naoCalculada ? resultado.lrf : verificarLrfBlocoSemResultado(doc);
    if (l) out.push(...premissasLrfItens(doc, l));
  }
  if (doc.estudo.calendario) out.push(...premissasCalendarioItens(doc));
  return out;
}

function verificarLrfBlocoSemResultado(doc) {
  const lrf = doc.estudo.lrf;
  const padrao = limitePadrao(lrf.esfera, lrf.poder, lrf.estado_com_tcm === true);
  if (!padrao && (lrf.limite_pct_poder === undefined || lrf.limite_pct_poder === null)) return null;
  const informado = lrf.limite_pct_poder !== undefined && lrf.limite_pct_poder !== null;
  return {
    limite: { pct: informado ? lrf.limite_pct_poder : padrao.pct, origem: informado ? "informado" : "padrao", baseLegal: informado ? "Informado pelo usuário" : padrao.baseLegal },
    inativosNaoComputadosPct: lrf.inativos_nao_computados_pct ?? "0", somenteEstudo: (lrf.dtp?.outras ?? []).length === 0, rotuloRcl: rotuloDaRcl(lrf),
  };
}

const ptValor = (v, u) => (u === "centavos" ? reais(v).replace("R$ ", "") : String(v));

/**
 * Conta escrita da despesa com pessoal e do %limite de um quadrimestre (seção 21.5). `resultado` traz `lrf`; `indice` = posição em
 * `lrf.quadrimestres`; `papel` `atual` ou `proposta`. A soma é refeita dos termos e das séries do `Resultado` e confere com `dtp`.
 */
export function contaLrf(resultado, indice, papel) {
  const l = resultado.lrf;
  if (!l) throw new ErroMotor({ codigo: "ALVO_INVALIDO", mensagem: "O resultado não tem LRF.", caminho: "" });
  const qd = l.quadrimestres[indice];
  if (!qd || (papel !== "atual" && papel !== "proposta")) throw new ErroMotor({ codigo: "ALVO_INVALIDO", mensagem: "Quadrimestre ou cenário inexistente.", caminho: "" });
  const titulo = `Despesa com pessoal, ${ordQ(qd.q)} de ${qd.exercicio} (${mesBr(qd.mes)}), ${papel === "atual" ? "cenário atual" : "proposta"}`;
  if (qd.nd) return { ok: true, titulo, fecha: null, dtpMotor: null, passos: [{ id: "lrf.dtp", passo: "lrf.dtp", nome: "Despesa total com pessoal", conta: "n/d: exige 12 meses calculados", valor: { u: "texto", v: "n/d" } }] };
  const c = qd.cenarios[papel];
  const m = (v) => ptValor(v, "centavos");
  const passos = [];
  const P = (passo, nome, conta, valor) => passos.push({ id: `${passo}${passos.length}`, passo, nome, conta, valor });
  P("lrf.rcl", "RCL do quadrimestre", `RCL = ${qd.rcl.pesos.map((p) => `${p.meses}/12 × ${m(p.valor)} (${p.origem}, exercício ${p.exercicio})`).join(" + ")} = ${m(qd.rcl.centavos)}`, { u: "centavos", v: qd.rcl.centavos });
  for (const k of c.porCarreira) P("lrf.dtp", `Carreira ${k.carreiraId}`, `ATIV_${k.carreiraId} = ${m(k.ativos)}; INAT_${k.carreiraId} = ${m(k.inativos)}`, { u: "centavos", v: k.ativos + k.inativos });
  P("lrf.competencia", "Ajuste de competência", `AJ = ${m(c.ajusteAtivos)} (ativos) + ${m(c.ajusteInativos)} (inativos)`, { u: "centavos", v: c.ajusteAtivos + c.ajusteInativos });
  const dtpRefeita = c.ativos + c.ajusteAtivos + c.inativos + c.ajusteInativos - c.naoComputados - c.deducoes + c.outras + c.daBase;
  P("lrf.dtp", "Despesa total com pessoal",
    `DTP = ${m(c.ativos)} + ${m(c.ajusteAtivos)} + ${m(c.inativos)} + ${m(c.ajusteInativos)} − ${m(c.naoComputados)} − ${m(c.deducoes)} + ${m(c.outras)}${qd.completadoPelaBase ? ` + ${m(c.daBase)} (${qd.mesesDaBase} meses da linha de base)` : ""} = ${m(c.dtp)}`, { u: "centavos", v: c.dtp });
  P("lrf.limite", "Limite do Poder", `L = ${ptPct(l.limite.pct)} × ${m(qd.rcl.centavos)} = ${m(qd.limite)}`, { u: "centavos", v: qd.limite });
  P("lrf.faixa", "Percentual do limite e faixa", `%RCL = ${c.pctRcl.replace(".", ",")}%; %limite = DTP ÷ L = ${c.pctLimite.replace(".", ",")}%; faixa ${c.faixa}; margem até o limite = ${m(c.margemMaxima)}${c.excesso > 0 ? `; excesso = ${m(c.excesso)}` : ""}`, { u: "texto", v: c.faixa });
  // refaz a soma a partir das séries do Resultado, sem usar os termos guardados
  const s = seriesDoPapel(resultado, papel, escolhasDe(l.comparacao));
  const de = qd.indice - 11 + qd.mesesDaBase;
  const ativosSerie = soma(s.tot.ativos.slice(de, qd.indice + 1));
  const inatSerie = soma(s.tot.inativos.slice(de, qd.indice + 1));
  const dtpMotor = ativosSerie + inatSerie + BigInt(c.ajusteAtivos) + BigInt(c.ajusteInativos) - BigInt(c.naoComputados) - BigInt(c.deducoes) + BigInt(c.outras) + BigInt(c.daBase);
  const fecha = BigInt(dtpRefeita) === BigInt(c.dtp) && dtpMotor === BigInt(c.dtp) && ativosSerie === BigInt(c.ativos) && inatSerie === BigInt(c.inativos)
    && c.porCarreira.reduce((x, k) => x + k.ativos, 0) === c.ativos && c.porCarreira.reduce((x, k) => x + k.inativos, 0) === c.inativos;
  return { ok: true, titulo, fecha, dtpMotor: checarSeguro(dtpMotor, "despesa"), passos };
}
