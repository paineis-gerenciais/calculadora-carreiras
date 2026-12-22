// Etapa 6 da v2, PR 1 (#22 coortes, #16 aposentadoria e ingressos, #20 cotas): validação dos blocos novos do JSON.
// Regras: docs/dados/regras-calculo-v2-populacao-fiscal.md, seções 3, 4, 5, 7 e 19. Entrada hostil: só `Map`/`Set` nas consultas.
import { mesValido, indiceMes } from "./numero.js";

export const LIM_MOV = Object.freeze({ coortes: 12, gruposIngresso: 5, planoIngresso: 360, mesesAposentadoria: 720, quantidadePlano: 100000, indiceSemParidade: 60 });
export const RE_COORTE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,11}$/;
const RE_CODIGO_GRUPO = /^[A-Za-z0-9][A-Za-z0-9_-]{0,11}$/;
const ehObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

/** Código da coorte implícita (carreira sem `coortes`). */
export const COORTE_UNICA = "UNICA";

/** Lista de códigos de coorte da carreira (JSON), com `UNICA` quando não há coortes. */
export function codigosDeCoorte(carr) {
  const l = carr?.movimentacao?.coortes;
  return Array.isArray(l) && l.length > 0 ? l.map((x) => x.codigo) : [COORTE_UNICA];
}

/** Os cortes de coorte só classificam ingressantes (não entram em conta de mês): aceitam anos desde 1900. */
const ANO_MIN_COORTE = 1900;

/**
 * Valida `carreira.movimentacao`. `info` = { mesPosicao, n (meses do horizonte ou null), rot: [Set, Set] (rótulos do atual),
 * titulacoes: Set, rotProp: [Set, Set][] }.
 */
export function validarMovimentacao(V, mov, c, info) {
  if (mov === null) return;
  if (!V.objeto(mov, c, ["coortes", "aposentadorias", "ingressos"], [])) return;
  const codigos = new Set();
  if (Object.hasOwn(mov, "coortes") && mov.coortes !== null) {
    if (V.lista(mov.coortes, `${c}.coortes`, 0, LIM_MOV.coortes)) {
      const faixas = [];
      mov.coortes.forEach((x, i) => {
        const cc = `${c}.coortes[${i}]`;
        if (!V.objeto(x, cc, ["codigo", "nome", "ingresso_de", "ingresso_ate"], ["codigo", "nome"])) return;
        if (typeof x.codigo === "string" && RE_COORTE.test(x.codigo) && x.codigo !== COORTE_UNICA) {
          if (codigos.has(x.codigo)) V.erro("VALOR_DUPLICADO", `${cc}.codigo: o código se repete.`, `${cc}.codigo`);
          codigos.add(x.codigo);
        } else V.erro("COORTE_INVALIDA", `${cc}.codigo: use 1 a 12 caracteres (letras, números, _ ou -), começando por letra ou número, diferente de ${COORTE_UNICA}.`, `${cc}.codigo`);
        V.texto(x.nome, `${cc}.nome`, 40);
        let de = null;
        let ate = null;
        if (x.ingresso_de !== undefined && x.ingresso_de !== null && V.mes(x.ingresso_de, `${cc}.ingresso_de`, ANO_MIN_COORTE)) de = indiceMes(x.ingresso_de);
        if (x.ingresso_ate !== undefined && x.ingresso_ate !== null && V.mes(x.ingresso_ate, `${cc}.ingresso_ate`, ANO_MIN_COORTE)) ate = indiceMes(x.ingresso_ate);
        if (de !== null && ate !== null && de > ate) V.erro("COORTE_INVALIDA", `${cc}: ingresso_de deve ser anterior ou igual a ingresso_ate.`, cc);
        faixas.push([de ?? -Infinity, ate ?? Infinity, i]);
      });
      faixas.sort((a, b) => a[0] - b[0]);
      for (let i = 1; i < faixas.length; i++) {
        if (faixas[i][0] <= faixas[i - 1][1]) V.erro("COORTES_SOBREPOSTAS", `${c}.coortes[${faixas[i][2]}]: o intervalo de ingresso cruza o de outra coorte.`, `${c}.coortes[${faixas[i][2]}]`);
      }
    }
  }
  const lista = codigos.size > 0 ? codigos : new Set([COORTE_UNICA]);
  const ap = Object.hasOwn(mov, "aposentadorias") ? mov.aposentadorias : null;
  if (ap !== null) {
    const ca = `${c}.aposentadorias`;
    if (V.objeto(ap, ca, ["ativa", "regime", "atraso_concessao_meses", "ingressantes_meses", "por_coorte"], ["ativa"])) {
      V.booleano(ap.ativa, `${ca}.ativa`);
      if (Object.hasOwn(ap, "regime")) V.enumeracao(ap.regime, `${ca}.regime`, ["rpps", "rgps"]);
      if (Object.hasOwn(ap, "atraso_concessao_meses")) V.inteiro(ap.atraso_concessao_meses, `${ca}.atraso_concessao_meses`, 0, 24);
      if (Object.hasOwn(ap, "ingressantes_meses") && ap.ingressantes_meses !== null) V.inteiro(ap.ingressantes_meses, `${ca}.ingressantes_meses`, 0, LIM_MOV.mesesAposentadoria);
      if (ap.ativa === true) {
        const pc = ap.por_coorte;
        if (!V.objeto(pc, `${ca}.por_coorte`, Object.keys(ehObj(pc) ? pc : {}), [])) return;
        for (const cod of lista) {
          const cp = `${ca}.por_coorte.${cod}`;
          const r = Object.hasOwn(pc, cod) ? pc[cod] : undefined;
          if (!ehObj(r) || typeof r.paridade !== "boolean") {
            V.erro("APOSENTADORIA_SEM_REGRA", `${cp}: informe a regra da coorte ${cod} (paridade sim ou não); não há padrão.`, cp);
            continue;
          }
          if (V.objeto(r, cp, ["adesao_anual_pct", "paridade", "percentual_provento"], ["paridade"])) {
            if (Object.hasOwn(r, "adesao_anual_pct")) V.percentual(r.adesao_anual_pct, `${cp}.adesao_anual_pct`, 0, 100, { exclusivoMin: true });
            if (Object.hasOwn(r, "percentual_provento")) V.percentual(r.percentual_provento, `${cp}.percentual_provento`, 0, 100, { exclusivoMin: true });
          }
        }
        for (const k of Object.keys(ehObj(pc) ? pc : {})) if (!lista.has(k)) V.erro("COORTE_INEXISTENTE", `${ca}.por_coorte.${k}: a coorte não está cadastrada na carreira.`, `${ca}.por_coorte`);
      }
    }
  }
  const ing = Object.hasOwn(mov, "ingressos") ? mov.ingressos : null;
  if (ing !== null) {
    const ci = `${c}.ingressos`;
    if (V.objeto(ing, ci, ["ativo", "plano", "reposicao", "grupos"], ["ativo"])) {
      V.booleano(ing.ativo, `${ci}.ativo`);
      if (Object.hasOwn(ing, "plano") && V.lista(ing.plano, `${ci}.plano`, 0, LIM_MOV.planoIngresso)) {
        const vistos = new Set();
        ing.plano.forEach((x, i) => {
          const cp = `${ci}.plano[${i}]`;
          if (!V.objeto(x, cp, ["mes", "quantidade"])) return;
          if (V.mes(x.mes, `${cp}.mes`)) {
            if (vistos.has(x.mes)) V.erro("VALOR_DUPLICADO", `${cp}.mes: o mês se repete no plano.`, `${cp}.mes`);
            vistos.add(x.mes);
            const t = indiceMes(x.mes) - indiceMes(info.mesPosicao);
            if (t < 1 || (info.n !== null && t > info.n)) V.erro("PLANO_INGRESSO_FORA_DO_HORIZONTE", `${cp}.mes: o mês ${x.mes} está fora do horizonte (depois de ${info.mesPosicao} e até o fim do último exercício).`, `${cp}.mes`);
          }
          V.inteiro(x.quantidade, `${cp}.quantidade`, 1, LIM_MOV.quantidadePlano);
        });
      }
      if (Object.hasOwn(ing, "reposicao")) {
        const cr = `${ci}.reposicao`;
        if (V.objeto(ing.reposicao, cr, ["pct", "motivos", "atraso_meses"], [])) {
          if (Object.hasOwn(ing.reposicao, "pct")) V.percentual(ing.reposicao.pct, `${cr}.pct`, 0, 200);
          if (Object.hasOwn(ing.reposicao, "motivos")) V.enumeracao(ing.reposicao.motivos, `${cr}.motivos`, ["saidas", "aposentadorias", "ambos"]);
          if (Object.hasOwn(ing.reposicao, "atraso_meses")) V.inteiro(ing.reposicao.atraso_meses, `${cr}.atraso_meses`, 0, 60);
        }
      }
      if (ing.ativo === true || Object.hasOwn(ing, "grupos")) {
        if (V.lista(ing.grupos, `${ci}.grupos`, 1, LIM_MOV.gruposIngresso)) {
          let soma = 0;
          let somaOk = true;
          const cods = new Set();
          ing.grupos.forEach((g, i) => {
            const cg = `${ci}.grupos[${i}]`;
            if (!V.objeto(g, cg, ["codigo", "percentual", "posicao_eixo1", "posicao_eixo2", "titulacao", "valor_parcela_fixa", "posicao_proposta_eixo1", "posicao_proposta_eixo2"],
              ["codigo", "percentual", "posicao_eixo1", "posicao_eixo2"])) { somaOk = false; return; }
            if (typeof g.codigo === "string" && RE_CODIGO_GRUPO.test(g.codigo)) {
              if (cods.has(g.codigo)) V.erro("VALOR_DUPLICADO", `${cg}.codigo: o código se repete.`, `${cg}.codigo`);
              cods.add(g.codigo);
            } else V.erro("INGRESSO_INVALIDO", `${cg}.codigo: use 1 a 12 caracteres (letras, números, _ ou -).`, `${cg}.codigo`);
            if (V.percentual(g.percentual, `${cg}.percentual`, 0, 100, { exclusivoMin: true })) soma += Number(g.percentual); else somaOk = false;
            for (const [k, e] of [["posicao_eixo1", 0], ["posicao_eixo2", 1]]) {
              if (typeof g[k] !== "string" || (info.rot && !info.rot[e].has(g[k]))) V.erro("INGRESSO_INVALIDO", `${cg}.${k}: o rótulo não existe no cenário atual.`, `${cg}.${k}`);
            }
            const pp1 = g.posicao_proposta_eixo1 ?? null;
            const pp2 = g.posicao_proposta_eixo2 ?? null;
            if ((pp1 === null) !== (pp2 === null)) V.erro("INGRESSO_INVALIDO", `${cg}: informe as duas posições da proposta ou nenhuma.`, cg);
            if (pp1 !== null && pp2 !== null && info.rotProp) {
              for (const rp of info.rotProp) if (!rp[0].has(pp1) || !rp[1].has(pp2)) V.erro("INGRESSO_INVALIDO", `${cg}: a posição da proposta não existe em todas as propostas.`, cg);
            }
            if (g.titulacao !== undefined && g.titulacao !== null) {
              if (typeof g.titulacao !== "string" || (info.titulacoes && !info.titulacoes.has(g.titulacao))) V.erro("INGRESSO_INVALIDO", `${cg}.titulacao: o código não existe nas parcelas de titulação.`, `${cg}.titulacao`);
            }
            if (Object.hasOwn(g, "valor_parcela_fixa")) V.dinheiro(g.valor_parcela_fixa, `${cg}.valor_parcela_fixa`);
          });
          if (somaOk && Math.abs(soma - 100) > 1e-9) V.erro("GRUPOS_INGRESSO_SOMA", `${ci}.grupos: os percentuais somam ${soma}, e devem somar 100.`, `${ci}.grupos`);
        }
      }
    }
  }
}

/** Valida `trilha.cota`; `anos` = exercícios do horizonte (inteiros) ou null. Devolve true se a cota está ativa. */
export function validarCota(V, cota, c, anos) {
  if (cota === null) return false;
  if (!V.objeto(cota, c, ["ativa", "janela_mes", "modo", "valores", "escopo", "acumula_sobra"], ["ativa"])) return false;
  V.booleano(cota.ativa, `${c}.ativa`);
  if (cota.ativa !== true) return false;
  const campos = ["janela_mes", "modo", "valores"];
  for (const k of campos) if (!Object.hasOwn(cota, k)) V.erro("COTA_INVALIDA", `${c}.${k}: informe o campo.`, `${c}.${k}`);
  if (campos.some((k) => !Object.hasOwn(cota, k))) return true;
  V.inteiro(cota.janela_mes, `${c}.janela_mes`, 1, 12);
  V.enumeracao(cota.modo, `${c}.modo`, ["absoluto", "percentual"]);
  if (Object.hasOwn(cota, "escopo")) V.enumeracao(cota.escopo, `${c}.escopo`, ["carreira", "por_posicao_origem"]);
  if (Object.hasOwn(cota, "acumula_sobra")) V.booleano(cota.acumula_sobra, `${c}.acumula_sobra`);
  const temPadrao = { v: false };
  const exs = new Set();
  if (V.lista(cota.valores, `${c}.valores`, 1, 60)) {
    cota.valores.forEach((x, i) => {
      const cv = `${c}.valores[${i}]`;
      if (!V.objeto(x, cv, ["exercicio", "valor"], ["valor"])) return;
      const ex = x.exercicio ?? null;
      if (ex === null) { if (temPadrao.v) V.erro("VALOR_DUPLICADO", `${cv}: só um valor "para os demais".`, cv); temPadrao.v = true; }
      else if (V.inteiro(ex, `${cv}.exercicio`, 1900, 2300)) { if (exs.has(ex)) V.erro("VALOR_DUPLICADO", `${cv}.exercicio: o exercício se repete.`, cv); exs.add(ex); }
      if (cota.modo === "percentual") V.percentual(x.valor, `${cv}.valor`, 0, 100);
      else if (typeof x.valor !== "string" || !/^\d{1,9}(\.\d{1,4})?$/.test(x.valor)) V.erro("COTA_INVALIDA", `${cv}.valor: use um número decimal em texto (ex.: "80" ou "12.5").`, `${cv}.valor`);
    });
  }
  if (anos && !temPadrao.v) for (const a of anos) if (!exs.has(a)) { V.erro("COTA_SEM_VALOR_NO_EXERCICIO", `${c}.valores: o exercício ${a} não tem valor de vagas e não há valor para os demais.`, `${c}.valores`); break; }
  return true;
}

/** Valida `estudo.inativos` (regra 6.1; este PR usa índice, extinção e encargos). */
export function validarInativos(V, x, c) {
  if (x === null) return;
  if (!V.objeto(x, c, ["ativo", "modo", "indice_sem_paridade", "taxa_extincao_anual", "encargos_pct"], [])) return;
  if (Object.hasOwn(x, "ativo")) V.booleano(x.ativo, `${c}.ativo`);
  if (Object.hasOwn(x, "modo")) V.enumeracao(x.modo, `${c}.modo`, ["somar", "a_parte"]);
  if (Object.hasOwn(x, "taxa_extincao_anual")) V.percentual(x.taxa_extincao_anual, `${c}.taxa_extincao_anual`, 0, 50);
  if (Object.hasOwn(x, "encargos_pct")) V.percentual(x.encargos_pct, `${c}.encargos_pct`, 0, 100);
  if (Object.hasOwn(x, "indice_sem_paridade") && V.lista(x.indice_sem_paridade, `${c}.indice_sem_paridade`, 0, LIM_MOV.indiceSemParidade)) {
    const vistos = new Set();
    x.indice_sem_paridade.forEach((r, i) => {
      const cr = `${c}.indice_sem_paridade[${i}]`;
      if (!V.objeto(r, cr, ["mes", "percentual"])) return;
      if (V.mes(r.mes, `${cr}.mes`)) {
        if (vistos.has(r.mes)) V.erro("VALOR_DUPLICADO", `${cr}.mes: o mês se repete.`, `${cr}.mes`);
        vistos.add(r.mes);
      }
      V.percentual(r.percentual, `${cr}.percentual`, -50, 100);
    });
  }
}
void mesValido;
