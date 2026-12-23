// Análise de sensibilidade (etapa 7, PR 2, #18; regras de população e fiscal, seções 9.2 e 22). Funções puras: sem DOM, sem relógio, sem sorteio.
// Cada rodada é um cálculo completo (`calcular`) sobre uma cópia variada do estudo; o estudo original nunca é alterado.
import { ErroMotor } from "./constantes.js";
import { calcular } from "./simulacao.js";
import { validarEstudo } from "./validacao.js";
import { baseDeComparacao, blocoComparacao } from "./lrf.js";
import { formatarFracao, microPercentual } from "./numero.js";
import { MOEDAS_MAX, atrasoCentesimos, atrasoEhDecimal, atrasoTexto, moedasDaCarreira } from "./atraso.js";

export const MAX_PARAMETROS = 6;
export const ROTULO_FAIXA = "faixa de sensibilidade, não previsão; cada parâmetro foi variado sozinho, e os extremos combinados são cenários-limite";
export const VERSAO_SENSIBILIDADE = 1;

const RE_VARIACAO = /^-?\d{1,4}(\.\d{1,4})?$/;
const MINUS = "−";

// ------------------------------------------------------------------------------------------- catálogo

/** Um item por (id, variavel). `alvo`: "nenhum" | "carreira" | "trilha". `unidade`: "pontos" | "meses" | "relativo". */
export const CATALOGO_SENSIBILIDADE = Object.freeze([
  { id: "S1", variavel: null, alvo: "trilha", unidade: "pontos", unidadeTexto: "pontos percentuais", rotulo: "Taxa de êxito", padrao: ["-10", "10"] },
  { id: "S2", variavel: null, alvo: "trilha", unidade: "meses", unidadeTexto: "meses", rotulo: "Atraso do efeito", padrao: ["0", "6"], casas: 2 },
  { id: "S3", variavel: null, alvo: "nenhum", unidade: "pontos", unidadeTexto: "pontos percentuais", rotulo: "Taxa anual de saída", padrao: ["-2", "2"] },
  { id: "S4", variavel: null, alvo: "nenhum", unidade: "pontos", unidadeTexto: "pontos percentuais", rotulo: "Revisões gerais", padrao: ["-1", "1"], lista: "em cada revisão" },
  { id: "S5", variavel: null, alvo: "nenhum", unidade: "pontos", unidadeTexto: "pontos percentuais", rotulo: "Encargos patronais", padrao: ["-2", "2"] },
  { id: "S6", variavel: "reposicao_pct", alvo: "carreira", unidade: "pontos", unidadeTexto: "pontos percentuais", rotulo: "Reposição de ingressos", padrao: ["-20", "20"] },
  { id: "S6", variavel: "plano", alvo: "carreira", unidade: "relativo", unidadeTexto: "% do plano de ingressos", rotulo: "Plano de ingressos", padrao: ["-20", "20"], lista: "em cada mês do plano" },
  { id: "S7", variavel: "adesao", alvo: "carreira", unidade: "pontos", unidadeTexto: "pontos percentuais", rotulo: "Adesão anual à aposentadoria", padrao: ["-20", "20"], lista: "em cada coorte" },
  { id: "S7", variavel: "meses", alvo: "carreira", unidade: "meses", unidadeTexto: "meses", rotulo: "Meses até a aposentadoria", padrao: ["-12", "12"], casas: 0, lista: "em cada linha da base" },
  { id: "S8", variavel: null, alvo: "nenhum", unidade: "pontos", unidadeTexto: "pontos percentuais", rotulo: "Índice dos benefícios sem paridade", padrao: ["-1", "1"], lista: "em cada item do índice" },
  { id: "S9", variavel: null, alvo: "nenhum", unidade: "pontos", unidadeTexto: "pontos percentuais", rotulo: "Crescimento anual da RCL", padrao: ["-1", "1"] },
  { id: "S10", variavel: null, alvo: "trilha", unidade: "relativo", unidadeTexto: "% das vagas", rotulo: "Vagas da cota", padrao: ["-20", "20"], lista: "em cada exercício" },
]);

const IDS = new Set(CATALOGO_SENSIBILIDADE.map((c) => c.id));
const VARIAVEIS_VALIDAS = { S6: ["reposicao_pct", "plano"], S7: ["adesao", "meses"] };

function especDe(id, variavel) {
  const v = variavel ?? null;
  return CATALOGO_SENSIBILIDADE.find((c) => c.id === id && (c.variavel === (v ?? (VARIAVEIS_VALIDAS[id] ? VARIAVEIS_VALIDAS[id][0] : null))));
}

const erro = (codigo, mensagem, caminho = "") => ({ codigo, mensagem, caminho });

// ------------------------------------------------------------------------------------------- números (texto <-> micro)

const MICRO = 1000000;
/** Micro (inteiro, 6 casas) -> texto sem zeros à direita ("12.5"). */
export function textoDeMicro(m) {
  const sinal = m < 0 ? "-" : "";
  const a = Math.abs(m);
  const i = Math.floor(a / MICRO);
  const f = String(a % MICRO).padStart(6, "0").replace(/0+$/, "");
  return `${sinal}${i}${f ? `.${f}` : ""}`;
}
const ptNum = (txt) => txt.replace(".", ",");
const comMenos = (txt) => (txt.startsWith("-") ? MINUS + txt.slice(1) : txt);

/** Variação em texto para o gráfico e a Memória: "mais 10 pontos percentuais", "menos 2 meses". */
function descreverVariacao(esp, delta) {
  const m = microPercentual(delta);
  const abs = ptNum(textoDeMicro(Math.abs(m)));
  const quem = esp.lista ? ` ${esp.lista}` : "";
  if (m === 0) return "sem variação";
  const um = abs === "1";
  const unidade = um ? esp.unidadeTexto.replace("pontos percentuais", "ponto percentual").replace("meses", "mês") : esp.unidadeTexto;
  return `${m < 0 ? "menos" : "mais"} ${abs} ${unidade}${quem}`;
}

// ------------------------------------------------------------------------------------------- edição por caminho (cópia ao escrever)

class Edicao {
  constructor(raiz) {
    this.raiz = raiz;
    this.copias = new Set();
    this.raizNova = this.#copiar(raiz);
  }
  #copiar(o) {
    const c = Array.isArray(o) ? o.slice() : { ...o };
    this.copias.add(c);
    return c;
  }
  /** Devolve o objeto de `caminho` já copiado (e os ancestrais), pronto para escrever. */
  alvo(caminho) {
    let atual = this.raizNova;
    for (const k of caminho) {
      let f = atual[k];
      if (!this.copias.has(f)) {
        f = this.#copiar(f);
        atual[k] = f;
      }
      atual = f;
    }
    return atual;
  }
}

// ------------------------------------------------------------------------------------------- achar alvos

function carreiraDe(estudo, alvo) {
  const ci = estudo.carreiras.findIndex((c) => c.id === alvo?.carreira);
  return ci < 0 ? null : { ci, carr: estudo.carreiras[ci] };
}
function trilhaNoAtual(carr, trilhaId) {
  const atual = carr.cenarios.find((c) => c.papel === "atual");
  return atual?.regras.trilhas.find((t) => t.id === trilhaId) ?? null;
}
const temCota = (t) => t && t.cota && t.cota.ativa === true;

/** Valor base em texto de exibição e se o parâmetro se aplica; `{ aplicavel, motivo, base }`. */
function inspecionar(estudo, p) {
  const esp = especDe(p.id, p.variavel);
  const e = estudo.estudo;
  const nao = (motivo) => ({ aplicavel: false, motivo, base: null });
  if (!esp) return nao("Parâmetro desconhecido.");
  let ca = null;
  if (esp.alvo !== "nenhum") {
    ca = carreiraDe(estudo, p.alvo);
    if (!ca) return { ...nao("A carreira do parâmetro não existe no estudo."), inexistente: true };
  }
  const mov = ca?.carr.movimentacao ?? null;
  switch (`${esp.id}${esp.variavel ? `:${esp.variavel}` : ""}`) {
    case "S1": {
      const t = trilhaNoAtual(ca.carr, p.alvo.trilha);
      return t ? { aplicavel: true, motivo: null, base: `${ptNum(String(t.taxa_exito))}%` } : { ...nao("A trilha não existe no cenário atual da carreira."), inexistente: true };
    }
    case "S2": {
      const t = trilhaNoAtual(ca.carr, p.alvo.trilha);
      return t ? { aplicavel: true, motivo: null, base: `${atrasoTexto(t.atraso_efeito_meses)} meses` } : { ...nao("A trilha não existe no cenário atual da carreira."), inexistente: true };
    }
    case "S3": return { aplicavel: true, motivo: null, base: `${ptNum(String(e.taxa_saida_anual))}%` };
    case "S4": return e.revisoes_gerais.length > 0 ? { aplicavel: true, motivo: null, base: "como no estudo" } : nao("O estudo não tem revisão geral.");
    case "S5": return { aplicavel: true, motivo: null, base: `${ptNum(String(e.encargos_patronais))}%` };
    case "S6:reposicao_pct":
      return mov?.ingressos?.ativo === true ? { aplicavel: true, motivo: null, base: `${ptNum(String(mov.ingressos.reposicao?.pct ?? "0"))}%` } : nao("Os ingressos não estão ligados na carreira.");
    case "S6:plano":
      return mov?.ingressos?.ativo === true && (mov.ingressos.plano ?? []).length > 0 ? { aplicavel: true, motivo: null, base: "como no estudo" } : nao("A carreira não tem plano de ingressos.");
    case "S7:adesao":
      return mov?.aposentadorias?.ativa === true ? { aplicavel: true, motivo: null, base: "como no estudo" } : nao("A aposentadoria por regra não está ligada na carreira.");
    case "S7:meses":
      return mov?.aposentadorias?.ativa === true && ca.carr.base.colunas.includes("meses_ate_aposentadoria") ? { aplicavel: true, motivo: null, base: "como na base" }
        : nao("A carreira não tem aposentadoria por regra ligada ou a coluna meses_ate_aposentadoria.");
    case "S8": return e.inativos?.ativo !== false && (e.inativos?.indice_sem_paridade ?? []).length > 0 ? { aplicavel: true, motivo: null, base: "como no estudo" } : nao("O estudo não tem índice dos benefícios sem paridade.");
    case "S9": return e.lrf?.ativo === true ? { aplicavel: true, motivo: null, base: `${ptNum(String(e.lrf.rcl?.crescimento_anual ?? "0"))}% ao ano` } : nao("A LRF não está ligada.");
    case "S10": {
      const tem = ca.carr.cenarios.some((c) => temCota(c.regras.trilhas.find((t) => t.id === p.alvo.trilha)));
      const existe = trilhaNoAtual(ca.carr, p.alvo.trilha) !== null || ca.carr.cenarios.some((c) => c.regras.trilhas.some((t) => t.id === p.alvo.trilha));
      if (!existe) return { ...nao("A trilha não existe na carreira."), inexistente: true };
      return tem ? { aplicavel: true, motivo: null, base: "como no estudo" } : nao("A trilha não tem cota ligada.");
    }
    default: return nao("Parâmetro desconhecido.");
  }
}

// ------------------------------------------------------------------------------------------- lista de escolha da tela

function limitesDe(esp) {
  switch (`${esp.id}${esp.variavel ? `:${esp.variavel}` : ""}`) {
    case "S1": return { min: 0, max: 100 };
    case "S2": return { min: 0, max: 36 };
    case "S3": return { min: 0, max: 50 };
    case "S4": return { min: -50, max: 100 };
    case "S5": return { min: 0, max: 100 };
    case "S6:reposicao_pct": return { min: 0, max: 200 };
    case "S6:plano": return { min: -100, max: 1000 };
    case "S7:adesao": return { min: 0, max: 100, exclusivoMin: true };
    case "S7:meses": return { min: 0, max: 720 };
    case "S8": return { min: -50, max: 100 };
    case "S9": return { min: -50, max: 100 };
    default: return { min: 0, max: 999999999 };
  }
}

/** Valor numérico base de um parâmetro escalar (para recortar a variação padrão nos limites); `null` nos de lista. */
function baseNumerica(estudo, p, esp) {
  const e = estudo.estudo;
  const ca = esp.alvo === "nenhum" ? null : carreiraDe(estudo, p.alvo);
  switch (`${esp.id}${esp.variavel ? `:${esp.variavel}` : ""}`) {
    case "S1": return microPercentual(trilhaNoAtual(ca.carr, p.alvo.trilha).taxa_exito) / MICRO;
    case "S2": return trilhaNoAtual(ca.carr, p.alvo.trilha).atraso_efeito_meses;
    case "S3": return microPercentual(e.taxa_saida_anual) / MICRO;
    case "S5": return microPercentual(e.encargos_patronais) / MICRO;
    case "S6:reposicao_pct": return microPercentual(ca.carr.movimentacao.ingressos.reposicao?.pct ?? "0") / MICRO;
    case "S9": return microPercentual(e.lrf.rcl?.crescimento_anual ?? "0") / MICRO;
    case "S7:adesao": {
      const pc = ca.carr.movimentacao.aposentadorias.por_coorte ?? {};
      const v = Object.values(pc).map((r) => microPercentual(r.adesao_anual_pct ?? "100") / MICRO);
      return v.length ? Math.max(...v) : 100;
    }
    default: return null;
  }
}

/** Lista de parâmetros que a tela oferece para o estudo (22.3): um item por carreira ou trilha alvo, com a variação padrão já recortada nos limites. */
export function parametrosDisponiveis(estudo) {
  const itens = [];
  for (const esp of CATALOGO_SENSIBILIDADE) {
    const alvos = [];
    if (esp.alvo === "nenhum") alvos.push(null);
    else if (esp.alvo === "carreira") for (const c of estudo.carreiras) alvos.push({ carreira: c.id });
    else {
      for (const c of estudo.carreiras) {
        const ids = new Set();
        for (const cen of c.cenarios) for (const t of cen.regras.trilhas) ids.add(t.id);
        for (const id of ids) alvos.push({ carreira: c.id, trilha: id });
      }
    }
    for (const alvo of alvos) {
      const p = { id: esp.id, variavel: esp.variavel, alvo };
      const info = inspecionar(estudo, p);
      const lim = limitesDe(esp);
      let [mn, mx] = esp.padrao;
      if (info.aplicavel) {
        const b = baseNumerica(estudo, p, esp);
        if (b !== null && esp.alvo !== "nenhum" || b !== null) {
          const baixo = lim.min - b;
          const alto = lim.max - b;
          if (Number(mn) < baixo) mn = String(Math.ceil(baixo * 100) / 100);
          if (Number(mx) > alto) mx = String(Math.floor(alto * 100) / 100);
          if (esp.id === "S7" && esp.variavel === "adesao" && Number(mx) > 0 && b + Number(mx) > lim.max) mx = String(lim.max - b);
        }
      }
      itens.push({
        id: esp.id, variavel: esp.variavel, alvo, rotulo: rotuloDe(estudo, p, esp), unidade: esp.unidadeTexto, base: info.base, limites: lim,
        padrao: { minimo: mn, maximo: mx }, aplicavel: info.aplicavel, motivo: info.motivo,
      });
    }
  }
  return itens;
}

function rotuloDe(estudo, p, esp) {
  const ca = p.alvo?.carreira ? estudo.carreiras.find((c) => c.id === p.alvo.carreira) : null;
  const onde = ca ? ` (${ca.nome})` : "";
  const tr = p.alvo?.trilha ? ` da trilha ${p.alvo.trilha}` : "";
  return `${esp.rotulo}${tr}${onde}`;
}

// ------------------------------------------------------------------------------------------- aplicar a variação

const somaPct = (txt, delta) => textoDeMicro(microPercentual(txt) + microPercentual(delta));

/** Aplica a variação `delta` do parâmetro `p` na cópia `ed` do estudo; devolve avisos. Pura sobre `ed`. */
function aplicar(ed, estudo, p, delta) {
  const esp = especDe(p.id, p.variavel);
  const chave = `${esp.id}${esp.variavel ? `:${esp.variavel}` : ""}`;
  const avisos = [];
  const dm = microPercentual(delta);
  const alvoCarr = esp.alvo === "nenhum" ? null : carreiraDe(estudo, p.alvo);
  const cenariosDaTrilha = () => {
    const lista = [];
    alvoCarr.carr.cenarios.forEach((cen, cj) => cen.regras.trilhas.forEach((t, ti) => { if (t.id === p.alvo.trilha) lista.push([cj, ti, t]); }));
    return lista;
  };
  switch (chave) {
    case "S1":
      for (const [cj, ti, t] of cenariosDaTrilha()) ed.alvo(["carreiras", alvoCarr.ci, "cenarios", cj, "regras", "trilhas", ti]).taxa_exito = somaPct(t.taxa_exito, delta);
      break;
    case "S2":
      for (const [cj, ti, t] of cenariosDaTrilha()) {
        const novo = Math.round(atrasoCentesimos(t.atraso_efeito_meses) + Math.round(dm / 10000)) / 100;
        ed.alvo(["carreiras", alvoCarr.ci, "cenarios", cj, "regras", "trilhas", ti]).atraso_efeito_meses = novo;
      }
      break;
    case "S3": ed.alvo(["estudo"]).taxa_saida_anual = somaPct(estudo.estudo.taxa_saida_anual, delta); break;
    case "S4":
      estudo.estudo.revisoes_gerais.forEach((r, i) => { ed.alvo(["estudo", "revisoes_gerais", i]).percentual = somaPct(r.percentual, delta); });
      break;
    case "S5": ed.alvo(["estudo"]).encargos_patronais = somaPct(estudo.estudo.encargos_patronais, delta); break;
    case "S6:reposicao_pct": {
      const ing = ed.alvo(["carreiras", alvoCarr.ci, "movimentacao", "ingressos"]);
      ing.reposicao = { ...(ing.reposicao ?? {}), pct: somaPct(ing.reposicao?.pct ?? "0", delta) };
      break;
    }
    case "S6:plano": {
      const ing = estudo.carreiras[alvoCarr.ci].movimentacao.ingressos;
      ing.plano.forEach((x, i) => {
        const novo = Math.max(1, Math.round((x.quantidade * (100 * MICRO + dm)) / (100 * MICRO)));
        ed.alvo(["carreiras", alvoCarr.ci, "movimentacao", "ingressos", "plano", i]).quantidade = novo;
      });
      break;
    }
    case "S7:adesao": {
      const pc = alvoCarr.carr.movimentacao.aposentadorias.por_coorte ?? {};
      for (const k of Object.keys(pc)) ed.alvo(["carreiras", alvoCarr.ci, "movimentacao", "aposentadorias", "por_coorte", k]).adesao_anual_pct = somaPct(pc[k].adesao_anual_pct ?? "100", delta);
      break;
    }
    case "S7:meses": {
      const col = alvoCarr.carr.base.colunas.indexOf("meses_ate_aposentadoria");
      const base = ed.alvo(["carreiras", alvoCarr.ci, "base"]);
      const d = Math.round(dm / MICRO);
      let recortou = false;
      base.linhas = alvoCarr.carr.base.linhas.map((l) => {
        const v = l[col];
        if (v === null || v === "" || v === undefined) return l;
        const novo = Math.min(720, Math.max(0, Number(v) + d));
        if (novo !== Number(v) + d) recortou = true;
        if (novo === Number(v)) return l;
        const c = l.slice();
        c[col] = novo;
        return c;
      });
      if (recortou) avisos.push({ codigo: "SENSIBILIDADE_MESES_RECORTADOS", mensagem: "Alguns meses até a aposentadoria passariam de 0 a 720 e foram recortados nos limites." });
      break;
    }
    case "S8":
      estudo.estudo.inativos.indice_sem_paridade.forEach((r, i) => { ed.alvo(["estudo", "inativos", "indice_sem_paridade", i]).percentual = somaPct(r.percentual, delta); });
      break;
    case "S9": {
      const rcl = ed.alvo(["estudo", "lrf", "rcl"]);
      rcl.crescimento_anual = somaPct(estudo.estudo.lrf.rcl?.crescimento_anual ?? "0", delta);
      break;
    }
    case "S10":
      for (const [cj, ti, t] of cenariosDaTrilha()) {
        if (!temCota(t)) continue;
        t.cota.valores.forEach((v, vi) => {
          const x = microPercentual(v.valor) * (100 * MICRO + dm) / (100 * MICRO);
          const txt = textoDeMicro(Math.round(x / 100) * 100); // 4 casas
          ed.alvo(["carreiras", alvoCarr.ci, "cenarios", cj, "regras", "trilhas", ti, "cota", "valores", vi]).valor = txt;
        });
      }
      break;
    default: break;
  }
  return avisos;
}

/** Variante do estudo para uma lista de ajustes `[{ parametro: {..}, delta }]`; o original não muda e a base grande é compartilhada. */
function variar(estudo, ajustes) {
  const ed = new Edicao(estudo);
  const avisos = [];
  for (const a of ajustes) avisos.push(...aplicar(ed, estudo, a.parametro, a.delta));
  const copia = ed.raizNova;
  if (Object.hasOwn(copia, "estudo") && copia.estudo && Object.hasOwn(copia.estudo, "sensibilidade")) {
    const e = ed.alvo(["estudo"]);
    delete e.sensibilidade;
  }
  return { estudo: copia, avisos };
}

/** `estudoDaRodada(estudo, rodada)` (22.4). */
export function estudoDaRodada(estudo, rodada) {
  const cfg = estudo.estudo.sensibilidade?.parametros ?? [];
  const ajustes = (rodada.ajustes ?? []).map((a) => ({ parametro: cfg[a.parametroIndice], delta: a.valor }));
  return variar(estudo, ajustes).estudo;
}

// ------------------------------------------------------------------------------------------- validação da configuração

/** Valida a FORMA de `estudo.sensibilidade` (chamada por `validarEstudo`); o valor e o alvo ficam para `validarSensibilidade`. */
export function validarSensibilidadeForma(V, x, c) {
  if (x === null) return;
  if (!V.objeto(x, c, ["parametros"], ["parametros"])) return;
  // a lista é validada sem limites aqui: um erro só (SENSIBILIDADE_PARAMETRO) para 0 ou mais de 6 itens
  if (!V.lista(x.parametros, `${c}.parametros`, 0, 1000000)) return;
  if (x.parametros.length === 0 || x.parametros.length > MAX_PARAMETROS) {
    V.erro("SENSIBILIDADE_PARAMETRO", `${c}.parametros: escolha de 1 a ${MAX_PARAMETROS} parâmetros (tem ${x.parametros.length}).`, `${c}.parametros`);
    return;
  }
  const vistos = new Set();
  x.parametros.forEach((p, i) => {
    const cp = `${c}.parametros[${i}]`;
    if (!V.objeto(p, cp, ["id", "variavel", "alvo", "minimo", "maximo"], ["id", "minimo", "maximo"])) return;
    if (!V.enumeracao(p.id, `${cp}.id`, [...IDS])) return;
    const variavel = Object.hasOwn(p, "variavel") ? p.variavel : null;
    if (variavel !== null) {
      if (!VARIAVEIS_VALIDAS[p.id]) V.erro("CAMPO_DESCONHECIDO", `${cp}.variavel: ${p.id} não tem variável.`, `${cp}.variavel`);
      else V.enumeracao(variavel, `${cp}.variavel`, VARIAVEIS_VALIDAS[p.id]);
    }
    const esp = especDe(p.id, variavel);
    const alvo = Object.hasOwn(p, "alvo") ? p.alvo : null;
    if (esp) {
      if (esp.alvo === "nenhum") {
        if (alvo !== null) V.erro("FORMATO_INVALIDO", `${cp}.alvo: ${p.id} vale para o estudo todo (alvo nulo).`, `${cp}.alvo`);
      } else {
        const chaves = esp.alvo === "trilha" ? ["carreira", "trilha"] : ["carreira"];
        if (V.objeto(alvo, `${cp}.alvo`, chaves, chaves)) {
          for (const k of chaves) V.texto(alvo[k], `${cp}.alvo.${k}`, 64);
        }
      }
    }
    let ok = true;
    for (const k of ["minimo", "maximo"]) {
      if (typeof p[k] !== "string" || !RE_VARIACAO.test(p[k])) {
        V.erro("FORMATO_INVALIDO", `${cp}.${k}: use a variação como texto com sinal opcional e até 4 casas (ex.: "-10" ou "0.5").`, `${cp}.${k}`);
        ok = false;
      }
    }
    if (ok && esp) {
      for (const k of ["minimo", "maximo"]) {
        const casas = (p[k].split(".")[1] ?? "").length;
        if (esp.casas !== undefined && casas > esp.casas) {
          V.erro("SENSIBILIDADE_PARAMETRO", `${cp}.${k}: a variação de ${esp.rotulo.toLowerCase()} admite até ${esp.casas} casa${esp.casas === 1 ? "" : "s"}.`, `${cp}.${k}`);
          ok = false;
        }
      }
    }
    if (ok && microPercentual(p.minimo) >= microPercentual(p.maximo)) {
      V.erro("SENSIBILIDADE_PARAMETRO", `${cp}: o mínimo (${p.minimo}) deve ser menor que o máximo (${p.maximo}).`, cp);
    }
    if (esp) {
      const chave = JSON.stringify([p.id, variavel ?? esp.variavel, alvo]);
      if (vistos.has(chave)) V.erro("VALOR_DUPLICADO", `${cp}: o parâmetro já foi escolhido com o mesmo alvo.`, cp);
      vistos.add(chave);
    }
  });
}

function normalizar(p) {
  const esp = especDe(p.id, p.variavel ?? null);
  return { id: p.id, variavel: esp?.variavel ?? null, alvo: p.alvo ?? null, minimo: p.minimo, maximo: p.maximo };
}

/**
 * `validarSensibilidade(estudo)`: confere alvos, aplicabilidade e, rodando a validação do estudo, o valor resultante do mínimo e do máximo
 * de cada parâmetro (22.4). Devolve `{ ok, erros, avisos }`.
 */
export function validarSensibilidade(estudo) {
  const erros = [];
  const avisos = [];
  const cfg = estudo?.estudo?.sensibilidade;
  if (!cfg || !Array.isArray(cfg.parametros) || cfg.parametros.length === 0) {
    return { ok: false, erros: [erro("SENSIBILIDADE_PARAMETRO", "Escolha de 1 a 6 parâmetros para a análise de sensibilidade.", "estudo.sensibilidade")], avisos };
  }
  if (cfg.parametros.length > MAX_PARAMETROS) erros.push(erro("SENSIBILIDADE_PARAMETRO", `Escolha no máximo ${MAX_PARAMETROS} parâmetros (tem ${cfg.parametros.length}).`, "estudo.sensibilidade.parametros"));
  const base = validarEstudo(estudo, { paraCalculo: true });
  if (!base.ok) return { ok: false, erros: [...erros, ...base.erros], avisos };
  let comparacao = null;
  try {
    comparacao = baseDeComparacao(estudo); // 21.7: a base de M1, M2 e M3 é a da LRF
  } catch (e) {
    return { ok: false, erros: [...erros, ...(e.erros ?? [erro("LRF_PACOTE_INEXISTENTE", String(e.message ?? e), "estudo.lrf.pacote")])], avisos };
  }
  cfg.parametros.slice(0, MAX_PARAMETROS).forEach((raw, i) => {
    const p = normalizar(raw);
    const caminho = `estudo.sensibilidade.parametros[${i}]`;
    const esp = especDe(p.id, p.variavel);
    const info = inspecionar(estudo, p);
    const nome = esp ? rotuloDe(estudo, p, esp) : p.id;
    if (!info.aplicavel) {
      erros.push(erro(info.inexistente ? "SENSIBILIDADE_ALVO_INEXISTENTE" : "SENSIBILIDADE_INAPLICAVEL", `${nome}: ${info.motivo}`, caminho));
      return;
    }
    for (const lado of ["minimo", "maximo"]) {
      const { estudo: v, avisos: av } = variar(estudo, [{ parametro: p, delta: p[lado] }]);
      const val = validarEstudo(v, { paraCalculo: true });
      if (!val.ok) {
        erros.push(erro("SENSIBILIDADE_PARAMETRO", `${nome}, ${lado === "minimo" ? "mínimo" : "máximo"} (variação ${p[lado]}): ${val.erros[0].mensagem}`, `${caminho}.${lado}`));
      }
      for (const a of av) if (!avisos.some((x) => x.codigo === a.codigo)) avisos.push(a);
    }
  });
  if (erros.length === 0) validarExtremosDeAtraso(estudo, cfg.parametros.slice(0, MAX_PARAMETROS).map(normalizar), erros);
  if (!(estudo.estudo.lrf?.ativo === true)) avisos.push({ codigo: "SENSIBILIDADE_SEM_LRF", mensagem: "A LRF não está ligada: o maior percentual do limite (M3) aparece como n/d." });
  if (!estudo.carreiras.some((c) => c.cenarios.some((x) => x.papel === "proposta"))) {
    avisos.push({ codigo: "SENSIBILIDADE_SEM_PROPOSTA", mensagem: "Nenhuma carreira tem proposta: o impacto (M1 e M2) é zero em todas as rodadas." });
  } else if (comparacao.tipo === "pacote" && !estudo.carreiras.some((c) => propostaDe(c, comparacao.escolhas))) {
    avisos.push({ codigo: "SENSIBILIDADE_SEM_PROPOSTA", mensagem: `O pacote ${comparacao.pacoteNome} (base de comparação da LRF) não escolhe nenhuma proposta: o impacto (M1 e M2) é zero em todas as rodadas.` });
  }
  return { ok: erros.length === 0, erros, avisos };
}

/**
 * Os extremos combinados (22.4) escolhem mínimo ou máximo de cada parâmetro só depois de medir; para não falhar na rodada 6, confere antes
 * todas as combinações de lados dos parâmetros S2 (atraso): nenhuma carreira pode passar de `MOEDAS_MAX` atrasos decimais (A9-2).
 */
function validarExtremosDeAtraso(estudo, ps, erros) {
  const idx = ps.map((p, i) => [p, i]).filter(([p]) => p.id === "S2");
  if (idx.length === 0) return;
  for (let m = 0; m < 2 ** idx.length; m++) {
    const ajustes = idx.map(([p], b) => ({ parametro: p, delta: p[(m >> b) & 1 ? "maximo" : "minimo"] }));
    const { estudo: v } = variar(estudo, ajustes);
    for (const c of v.carreiras) {
      const n = moedasDaCarreira(c).length;
      if (n <= MOEDAS_MAX) continue;
      const lados = idx.map(([p, i], b) => `${p.id} (parâmetro ${i + 1}) no ${(m >> b) & 1 ? "máximo" : "mínimo"}`).join(", ");
      erros.push(erro("ATRASO_DECIMAL_DEMAIS", `Combinando ${lados}, a carreira ${c.nome} teria ${n} atrasos médios decimais diferentes (trilha e valor); o máximo é ${MOEDAS_MAX}. Reduza as variações de atraso ou use o mesmo valor nos cenários.`, `estudo.sensibilidade.parametros[${idx[0][1]}]`));
      return;
    }
  }
}

// ------------------------------------------------------------------------------------------- rodadas

/** Rodadas determinísticas `1 + 2k` (22.4). `total` = `1 + 2k + 2`. */
export function gerarRodadas(estudo) {
  const val = validarSensibilidade(estudo);
  const cfg = estudo?.estudo?.sensibilidade?.parametros ?? [];
  if (!val.ok) return { rodadas: [], total: 1, erros: val.erros, avisos: val.avisos };
  const ps = cfg.map(normalizar);
  const rodadas = [{ indice: 0, tipo: "base", parametro: null, ajustes: [], rotulo: "Base (estudo como está)" }];
  ps.forEach((p, i) => {
    const esp = especDe(p.id, p.variavel);
    const nome = rotuloDe(estudo, p, esp);
    for (const tipo of ["minimo", "maximo"]) {
      rodadas.push({ indice: rodadas.length, tipo, parametro: i, ajustes: [{ parametroIndice: i, valor: p[tipo] }], rotulo: `${nome}: ${tipo === "minimo" ? "mínimo" : "máximo"} (${descreverVariacao(esp, p[tipo])})` });
    }
  });
  return { rodadas, total: rodadas.length + 2, erros: [], avisos: val.avisos };
}

/** Quantas execuções completas a análise faz (para o aviso de custo): `1 + 2k + 2`, ou 1 com configuração vazia. */
export function estimarRodadas(estudo) {
  const k = Array.isArray(estudo?.estudo?.sensibilidade?.parametros) ? Math.min(estudo.estudo.sensibilidade.parametros.length, MAX_PARAMETROS) : 0;
  return k === 0 ? 1 : 1 + 2 * k + 2;
}

/** Os dois extremos combinados, pelo sinal medido (22.4). `medidas`: `[{ indice, m1 }]` das `1 + 2k` primeiras rodadas. */
export function rodadasExtremas(estudo, medidas) {
  const ps = estudo.estudo.sensibilidade.parametros.map(normalizar);
  const m1 = new Map(medidas.map((m) => [m.indice, m.m1]));
  const alto = [];
  const baixo = [];
  ps.forEach((p, i) => {
    const mn = m1.get(1 + 2 * i);
    const mx = m1.get(2 + 2 * i);
    const ladoAlto = mx >= mn ? "maximo" : "minimo";
    const ladoBaixo = ladoAlto === "maximo" ? "minimo" : "maximo";
    alto.push({ parametroIndice: i, valor: p[ladoAlto], lado: ladoAlto });
    baixo.push({ parametroIndice: i, valor: p[ladoBaixo], lado: ladoBaixo });
  });
  const n = 1 + 2 * ps.length;
  return [
    { indice: n, tipo: "extremo_baixo", parametro: null, ajustes: baixo, rotulo: "Extremo baixo (todos os parâmetros no lado que menos custa)" },
    { indice: n + 1, tipo: "extremo_alto", parametro: null, ajustes: alto, rotulo: "Extremo alto (todos os parâmetros no lado que mais custa)" },
  ];
}

// ------------------------------------------------------------------------------------------- medidas

/**
 * Série mensal de impacto (proposta − atual), em centavos, somada nas carreiras (22.4). A "proposta" é a base de comparação da LRF (21.7):
 * o cenário que `escolhas` (`Map` carreira → id do cenário) indica, ou, com `escolhas` nulo, a primeira proposta de cada carreira.
 */
function propostaDe(c, escolhas) {
  return escolhas === null ? c.cenarios.find((x) => x.papel === "proposta") : c.cenarios.find((x) => x.id === escolhas.get(c.id) && x.papel === "proposta");
}

function impactoMensal(resultado, escolhas = null) {
  const n = resultado.meses.length;
  const imp = new Array(n).fill(0);
  const aParte = resultado.inativos?.modo === "a_parte";
  let temProposta = false;
  for (const c of resultado.carreiras) {
    const atual = c.cenarios.find((x) => x.papel === "atual");
    const prop = propostaDe(c, escolhas);
    if (!atual || !prop) continue;
    temProposta = true;
    const serie = (x) => (!aParte && Array.isArray(x.totalComInativos) ? x.totalComInativos : x.mensal.total);
    const a = serie(atual);
    const p = serie(prop);
    for (let i = 0; i < n; i++) imp[i] += p[i] - a[i];
  }
  return { imp, temProposta };
}

/** `{ m1, m2, m2Exercicios, m3, m3Mes, porExercicio }` de um resultado (22.4). */
export function medidasDoResultado(resultado, escolhas = null) {
  const { imp } = impactoMensal(resultado, escolhas);
  const porExercicio = resultado.exercicios.map((ex) => {
    let valor = 0;
    for (let i = ex.inicio; i <= ex.fim; i++) valor += imp[i];
    return { ano: ex.ano, meses: ex.meses, valor };
  });
  const m1 = porExercicio.reduce((s, x) => s + x.valor, 0);
  // exercício da primeira vigência entre as carreiras
  const vigencias = [];
  for (const c of resultado.carreiras) {
    const prop = propostaDe(c, escolhas);
    if (prop?.inicioVigencia) vigencias.push(prop.inicioVigencia);
  }
  vigencias.sort();
  const anoVig = vigencias.length ? Number(vigencias[0].slice(0, 4)) : resultado.exercicios[0].ano;
  const trio = porExercicio.filter((x) => x.ano >= anoVig && x.ano < anoVig + 3);
  const m2 = trio.reduce((s, x) => s + x.valor, 0);
  let m3 = null;
  let m3Mes = null;
  let maior = -Infinity;
  for (const q of resultado.lrf?.quadrimestres ?? []) {
    if (q.nd || !q.cenarios) continue;
    const v = Number(q.cenarios.proposta.pctLimite);
    if (v > maior) {
      maior = v;
      m3 = q.cenarios.proposta.pctLimite;
      m3Mes = q.mes;
    }
  }
  return { m1, m2, m2Exercicios: trio.map((x) => x.ano), m3, m3Mes, porExercicio };
}

// ------------------------------------------------------------------------------------------- execução

const DESCRICAO_LADO = { minimo: "mínimo", maximo: "máximo" };

/**
 * Executa a análise (22.4): `1 + 2k` rodadas, depois os dois extremos pelo sinal medido. `aoProgresso({ rodada, rodadas, rotulo, feitas, total })`;
 * `cancelado()` verdadeiro lança `SENSIBILIDADE_CANCELADA`. Determinística: a mesma entrada dá o mesmo objeto.
 */
export function executarSensibilidade(estudo, { aoProgresso = null, cancelado = null } = {}) {
  const plano = gerarRodadas(estudo);
  if (plano.erros.length > 0) throw new ErroMotor(plano.erros);
  const cfg = estudo.estudo.sensibilidade.parametros.map(normalizar);
  const comparacao = baseDeComparacao(estudo); // 21.7: a mesma base da LRF (lrf.pacote ou a primeira proposta)
  const total = plano.total;
  const vistas = [];
  const verificar = () => {
    if (typeof cancelado === "function" && cancelado()) throw new ErroMotor({ codigo: "SENSIBILIDADE_CANCELADA", mensagem: "A análise de sensibilidade foi cancelada.", caminho: "" });
  };
  const rodar = (rodada, n) => {
    verificar();
    aoProgresso?.({ rodada: n, rodadas: total, rotulo: rodada.rotulo, feitas: 0, total: 0 });
    const variado = estudoDaRodada(estudo, rodada);
    const res = calcular(variado, { linhas: false }, (p) => {
      verificar();
      aoProgresso?.({ rodada: n, rodadas: total, rotulo: rodada.rotulo, feitas: p.feitas, total: p.total });
    });
    const m = medidasDoResultado(res, comparacao.escolhas);
    const r = { indice: rodada.indice, tipo: rodada.tipo, rotulo: rodada.rotulo, parametro: rodada.parametro, ajustes: rodada.ajustes.map((a) => ({ ...a })), m1: m.m1, m2: m.m2, m2Exercicios: m.m2Exercicios, m3: m.m3, m3Mes: m.m3Mes, impactoPorExercicio: m.porExercicio };
    vistas.push(r);
    return r;
  };
  plano.rodadas.forEach((r, i) => rodar(r, i + 1));
  const extremas = rodadasExtremas(estudo, vistas.map((v) => ({ indice: v.indice, m1: v.m1 })));
  extremas.forEach((r, i) => rodar(r, plano.rodadas.length + i + 1));
  return montarResultado(estudo, cfg, vistas, plano.avisos, comparacao);
}

function valoresExibidos(estudo, p, esp) {
  const info = inspecionar(estudo, p);
  const base = baseNumerica(estudo, p, esp);
  if (base === null || esp.lista) {
    return { minimo: descreverVariacao(esp, p.minimo), base: info.base ?? "como no estudo", maximo: descreverVariacao(esp, p.maximo) };
  }
  const un = esp.unidade === "meses" ? " meses" : "%";
  const fmt = (d) => {
    const v = esp.unidade === "meses" ? Math.round((base * 100) + (microPercentual(d) / 10000)) / 100 : (microPercentual(String(base)) + microPercentual(d)) / MICRO;
    return `${ptNum(String(Math.round(v * 1e6) / 1e6))}${un}`;
  };
  return { minimo: fmt(p.minimo), base: info.base, maximo: fmt(p.maximo) };
}

function montarResultado(estudo, cfg, rodadas, avisosPlano, comparacao) {
  const base = rodadas[0];
  const medidas = (r) => ({ m1: r.m1, m2: r.m2, m3: r.m3 });
  const parametros = cfg.map((p, i) => {
    const esp = especDe(p.id, p.variavel);
    const mn = rodadas[1 + 2 * i];
    const mx = rodadas[2 + 2 * i];
    return {
      indice: i, id: p.id, variavel: esp.variavel, alvo: p.alvo, rotulo: rotuloDe(estudo, p, esp), unidade: esp.unidadeTexto,
      valores: valoresExibidos(estudo, p, esp), variacao: { minimo: p.minimo, maximo: p.maximo },
      minimo: medidas(mn), baseMedidas: medidas(base), maximo: medidas(mx),
      amplitudeM1: Math.abs(mx.m1 - mn.m1), ladoAlto: mx.m1 >= mn.m1 ? "maximo" : "minimo",
      semEfeito: mn.m1 === base.m1 && mx.m1 === base.m1,
    };
  });
  const n = 1 + 2 * cfg.length;
  const baixo = rodadas[n];
  const alto = rodadas[n + 1];
  const tornado = parametros
    .map((p) => ({ indice: p.indice, rotulo: p.rotulo, minimo: p.minimo.m1, base: base.m1, maximo: p.maximo.m1, amplitude: p.amplitudeM1 }))
    .sort((a, b) => b.amplitude - a.amplitude || a.indice - b.indice);
  const lados = (r) => r.ajustes.map((a) => ({ parametroIndice: a.parametroIndice, lado: a.lado }));
  const avisos = [...avisosPlano];
  for (const p of parametros) if (p.semEfeito) avisos.push({ codigo: "SENSIBILIDADE_SEM_EFEITO", mensagem: `${p.rotulo}: variar este parâmetro não mudou o impacto acumulado.`, parametroIndice: p.indice });
  return {
    versao: VERSAO_SENSIBILIDADE,
    rodadasTotal: rodadas.length,
    comparacao: blocoComparacao({ carreiras: estudo.carreiras }, comparacao),
    rotuloFaixa: ROTULO_FAIXA,
    temLrf: estudo.estudo.lrf?.ativo === true,
    base: { m1: base.m1, m2: base.m2, m2Exercicios: base.m2Exercicios, m3: base.m3, m3Mes: base.m3Mes },
    parametros,
    extremos: {
      baixo: { ajustes: lados(baixo), m1: baixo.m1, m2: baixo.m2, m3: baixo.m3 },
      alto: { ajustes: lados(alto), m1: alto.m1, m2: alto.m2, m3: alto.m3 },
      faixaM1: { minimo: baixo.m1, maximo: alto.m1 },
    },
    tornado,
    rodadas,
    premissas: premissasSensibilidade(estudo),
    avisos,
  };
}

// ------------------------------------------------------------------------------------------- Memória de Cálculo

/** Premissas da sensibilidade para a Memória (22.9); `[]` sem configuração. */
export function premissasSensibilidade(estudo) {
  const cfg = estudo?.estudo?.sensibilidade;
  if (!cfg || !Array.isArray(cfg.parametros) || cfg.parametros.length === 0) return [];
  const out = [];
  const it = (item, valor, origem = "usuario", rotulo = null) => out.push({ grupo: "Sensibilidade", item, valor, origem, rotulo: rotulo ?? (origem === "usuario" ? "informado" : "padrao") });
  const pc = estudo.estudo.lrf?.pacote ? (estudo.estudo.pacotes ?? []).find((x) => x.id === estudo.estudo.lrf.pacote) : null;
  it("Base de comparação", pc ? `pacote ${pc.nome} (a mesma da LRF): M1, M2 e M3 medem o impacto do que o pacote escolhe em cada carreira` : "primeira proposta de cada carreira (a mesma da LRF)", pc ? "usuario" : "padrao");
  it("Método", "um parâmetro por vez (mínimo e máximo) mais dois cenários-limite combinados; cada rodada é um cálculo completo, determinístico e exato, sem sorteio", "padrao");
  cfg.parametros.forEach((raw) => {
    const p = normalizar(raw);
    const esp = especDe(p.id, p.variavel);
    if (!esp) return;
    const info = inspecionar(estudo, p);
    it(rotuloDe(estudo, p, esp), `mínimo: ${descreverVariacao(esp, p.minimo)}; máximo: ${descreverVariacao(esp, p.maximo)}${info.base ? `; valor no estudo: ${info.base}` : ""}`);
  });
  if (cfg.parametros.some((p) => p.id === "S1")) it("Taxa de êxito", "a mesma variação no cenário atual e na proposta (é comportamento dos servidores)", "padrao", "hipotese");
  it("Leitura", ROTULO_FAIXA, "padrao");
  return out;
}

const reais = (c) => `${c < 0 ? "-" : ""}${Math.floor(Math.abs(c) / 100).toLocaleString("pt-BR")},${String(Math.abs(c) % 100).padStart(2, "0")}`;

/** Conta escrita de uma rodada (22.9): `{ ok, titulo, passos }`. `indice` = posição em `resultado.rodadas`. */
export function contaSensibilidade(resultado, indice) {
  const r = resultado.rodadas[indice];
  if (!r) return { ok: false, titulo: "Rodada inexistente", passos: [] };
  const termos = r.impactoPorExercicio.map((x) => x.valor);
  const soma = termos.reduce((s, x) => s + x, 0);
  const trio = r.impactoPorExercicio.filter((x) => r.m2Exercicios.includes(x.ano));
  const somaTrio = trio.reduce((s, x) => s + x.valor, 0);
  const lista = (xs) => xs.map(reais).join(" + ").replace(/\+ -/g, "- ");
  const passos = [
    { id: `sensibilidade.rodada/${r.indice}/m1`, passo: "sensibilidade.rodada", nome: "Impacto acumulado (M1)", conta: `M1 = soma dos exercícios de (proposta − atual): ${lista(termos)} = ${reais(soma)}`, valor: { u: "centavos", v: r.m1 } },
    { id: `sensibilidade.rodada/${r.indice}/m2`, passo: "sensibilidade.rodada", nome: "Impacto dos três primeiros exercícios (M2)", conta: `M2 = ${lista(trio.map((x) => x.valor))} = ${reais(somaTrio)} (exercícios ${r.m2Exercicios.join(", ")})`, valor: { u: "centavos", v: r.m2 } },
    { id: `sensibilidade.rodada/${r.indice}/m3`, passo: "sensibilidade.rodada", nome: "Maior percentual do limite da LRF (M3)", conta: r.m3 === null ? "M3 = n/d (LRF desligada ou sem quadrimestre calculado)" : `M3 = maior %limite dos quadrimestres da proposta = ${r.m3.replace(".", ",")}% em ${r.m3Mes}`, valor: { u: "texto", v: r.m3 ?? "n/d" } },
  ];
  if (r.tipo === "extremo_baixo" || r.tipo === "extremo_alto") {
    passos.push({
      id: `sensibilidade.extremos/${r.indice}`, passo: "sensibilidade.extremos", nome: "Parâmetros do cenário-limite",
      conta: r.ajustes.map((a) => `parâmetro ${a.parametroIndice + 1}: ${DESCRICAO_LADO[a.lado]}`).join("; "), valor: { u: "texto", v: r.tipo },
    });
  }
  return { ok: soma === r.m1 && somaTrio === r.m2, titulo: r.rotulo, passos };
}

void atrasoEhDecimal;
void formatarFracao;
