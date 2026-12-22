// Memória de premissas (modelo-parametros.md, seção 14; CA-13). Lista o que governa o resultado, com a origem de cada
// item: "usuario" ou "padrao" (valor igual ao padrão da especificação). Função pura.
import { premissasLrf } from "./lrf.js";
import { premissasSensibilidade } from "./sensibilidade.js";
import { premissasPacotes } from "./pacotes.js";
import { premissasAtrasoDecimal } from "./atraso.js";

const sn = (b) => (b ? "sim" : "não");
const pct = (t) => `${t}%`;

/** Janela por data (#25) em texto, ou "" quando não há limite. */
function janelaTexto(x) {
  if (!x.desde && !x.ate) return "";
  return `; ativo${x.desde ? ` desde ${x.desde}` : ""}${x.ate ? ` até ${x.ate}` : ""}`;
}

function item(grupo, nome, valor, origem = "usuario") {
  return { grupo, item: nome, valor: String(valor), origem };
}

/** Texto do gerador de tabela (parâmetros), para a memória. */
function descreverPct(spec) {
  if (Object.hasOwn(spec, "constante")) return pct(spec.constante);
  if (Object.hasOwn(spec, "lista")) return `lista de ${spec.lista.length} passos (${spec.lista.map(pct).join("; ")})`;
  return `faixas (${spec.faixas.map((f) => `${f.de} a ${f.ate}: ${pct(f.percentual)}`).join("; ")})`;
}

export function memoriaPremissas(estudo, resultado) {
  const e = estudo.estudo;
  const m = [];
  const E = (nome, valor, origem) => m.push(item("Estudo", nome, valor, origem));
  E("Nome", e.nome);
  E("Tipo de dados", estudo.tipo_dados === "ficticio" ? "Dados fictícios" : "Real anonimizado");
  E("Posição de", e.mes_posicao);
  E("Horizonte", `${e.exercicios} exercícios${resultado ? ` (${resultado.meses.length} meses, de ${resultado.meses[0]} a ${resultado.meses[resultado.meses.length - 1]})` : ""}`);
  E("Versão da especificação", estudo.versao_especificacao);
  E("Versão do formato", estudo.versao_formato);
  const rev = e.revisoes_gerais.slice().sort((a, b) => (a.mes < b.mes ? -1 : 1));
  if (rev.length === 0) m.push(item("Revisão geral", "Revisões", `sem revisão geral após ${e.mes_posicao}`, "padrao"));
  for (const r of rev) m.push(item("Revisão geral", r.mes, pct(r.percentual)));
  const enc = (nome, v, padrao) => m.push(item("Encargos e saída", nome, v, v === padrao ? "padrao" : "usuario"));
  m.push(item("Encargos e saída", "Encargos patronais", pct(e.encargos_patronais)));
  enc("Encargos incidem no 13º", sn(e.encargos_incidem.decimo_terceiro), "sim");
  enc("Encargos incidem no 1/3 de férias", sn(e.encargos_incidem.terco_ferias), "não");
  enc("Taxa anual de saída", pct(e.taxa_saida_anual), "0%");
  const d = e.decimo_terceiro;
  if (!d.ativo) m.push(item("13º salário", "Cálculo", "sem 13º", "usuario"));
  else if (d.mes_primeira_parcela === null) m.push(item("13º salário", "Cronograma", "100% em dezembro", "padrao"));
  else m.push(item("13º salário", "Cronograma", `1ª parcela de ${pct(d.pct_primeira_parcela)} em ${d.mes_primeira_parcela}º mês; acerto em dezembro`));
  const f = e.ferias_terco;
  if (!f.ativo) m.push(item("1/3 de férias", "Cálculo", "sem 1/3 de férias", "usuario"));
  else if (f.distribuicao === "uniforme") m.push(item("1/3 de férias", "Distribuição", "uniforme (1/12 por mês)", "padrao"));
  else m.push(item("1/3 de férias", "Distribuição", f.meses.map((x) => `mês ${x.mes}: ${pct(x.percentual)}`).join("; ")));
  m.push(item("Base de cálculo", "Parcela fixa integra a remuneração", sn(e.fixa_integra_remuneracao), e.fixa_integra_remuneracao ? "padrao" : "usuario"));
  if (resultado) m.push(item("Resultado", "Avisos do cálculo", resultado.avisos.length));

  for (const c of estudo.carreiras) {
    const g = `Carreira ${c.nome}`;
    const idx = new Map(c.base.colunas.map((x, i) => [x, i]));
    const iq = idx.get("quantidade");
    const servidores = c.base.linhas.reduce((s, l) => s + (iq === undefined || l[iq] === null ? 1 : l[iq]), 0);
    m.push(item(g, "Linhas da base", c.base.linhas.length));
    m.push(item(g, "Servidores representados", servidores));
    // etapa 2 da v2: cargas horárias e unidade do valor (#14, #27); só aparecem quando a carreira usa
    if (Array.isArray(c.cargas_horarias) && c.cargas_horarias.length) m.push(item(g, "Cargas horárias (tabela de cada uma)", c.cargas_horarias.map((h) => `${h} h`).join("; ")));
    if (c.unidade_valor === "hora_aula") {
      m.push(item(g, "Unidade do valor das tabelas", "hora-aula (R$ por hora-aula)"));
      for (const h of c.horas_aula_mes) m.push(item(g, `Horas-aula por mês, carga de ${h.carga_horaria} h`, h.horas));
    }
    for (const s of c.suspensoes ?? []) {
      // premissa do usuário (PREMISSA_SUSPENSAO): a base não traz o histórico de afastamentos
      m.push(item(g, `Suspensão da contagem: ${s.nome} (premissa)`, `${pct(s.pct_servidores)} dos servidores, ${s.meses} meses a partir de ${s.inicio}, trilhas: ${s.trilhas === undefined || s.trilhas === "todas" ? "todas" : s.trilhas.join(", ")}, efeito: ${s.efeito ?? "congela"}${s.inclui_estagio ? ", também para o estágio" : ""}`));
    }
    for (const cen of c.cenarios) {
      const gc = `${g} / ${cen.nome}`;
      m.push(item(gc, "Papel", cen.papel));
      if (cen.papel === "proposta") {
        m.push(item(gc, "Início da vigência", cen.inicio_vigencia));
        m.push(item(gc, "Enquadramento", cen.enquadramento.tipo));
      }
      const r = cen.regras;
      m.push(item(gc, "Eixos", r.eixos.map((x) => `${x.nome} (${x.rotulos.length})`).join(" × ")));
      for (const v of r.versoes) {
        const ref = `início ${v.inicio_vigencia}, referência ${v.referencia_valores}`;
        // forma da v2: uma tabela por carga horária (a carga aparece no nome do item)
        const tabelas = Array.isArray(v.tabelas) ? v.tabelas : [v];
        for (const t of tabelas) {
          const nome = t.carga_horaria === null || t.carga_horaria === undefined ? "Tabela" : `Tabela, carga de ${t.carga_horaria} h`;
          if (t.modo === "digitada") m.push(item(gc, nome, `${ref}, digitada`));
          else m.push(item(gc, nome, `${ref}, gerador: base R$ ${t.gerador.valor_base}; eixo 1 ${descreverPct(t.gerador.pct_eixo1)}; eixo 2 ${descreverPct(t.gerador.pct_eixo2)}`));
        }
      }
      if (r.estagio) {
        const e = r.estagio;
        const ef = e.efeito.passos >= 1
          ? `efeito: ${e.efeito.passos} passo(s) no eixo ${e.efeito.eixo}, êxito ${pct(e.efeito.taxa_exito)}, ${e.efeito.regra_posicao_outro_eixo}`
          : "sem efeito (só bloqueios)";
        const modos = e.trilhas.filter((x) => x.modo !== "livre").map((x) => `${x.trilha}: ${x.modo}`);
        m.push(item(gc, "Estágio probatório", `${e.duracao_meses} meses, atraso do efeito ${e.atraso_efeito_meses} meses; ${ef}${modos.length ? `; trilhas: ${modos.join(", ")}` : ""}`));
      }
      for (const t of r.trilhas) {
        const extra = [];
        if (typeof t.primeiro_intersticio_meses === "number") extra.push(`primeiro interstício ${t.primeiro_intersticio_meses} meses`);
        if (t.apos_topo) extra.push(`ganho depois do topo: ${pct(t.apos_topo.pct)} a cada ${t.apos_topo.cada_meses} meses, no máximo ${t.apos_topo.max_vezes} vezes, ${t.apos_topo.forma}${janelaTexto(t.apos_topo)}`);
        if (t.desde || t.ate) extra.push(`ativa${janelaTexto(t)}`);
        m.push(item(gc, `Trilha ${t.id}`,
          `eixo ${t.eixo}, ${t.passos} passo(s), interstício ${t.intersticio_meses} meses, êxito ${pct(t.taxa_exito)}, atraso ${t.atraso_efeito_meses} meses, ${t.regra_posicao_outro_eixo}${extra.length ? `; ${extra.join("; ")}` : ""}`,
          "usuario"));
      }
      if (r.nao_acumulacao.length) m.push(item(gc, "Não acumulação", r.nao_acumulacao.join(" > ")));
      for (const p of r.parcelas) {
        let base;
        if (p.tipo === "titulacao") base = `titulação: ${Object.keys(p.codigos).map((k) => `${k} ${pct(p.codigos[k])}`).join("; ")}`;
        else if (p.tipo === "tempo") base = `tempo: ${pct(p.pct_por_bloco)} a cada ${p.bloco_meses} meses, no máximo ${p.max_blocos} blocos`;
        else {
          // ADE por faixas (#21): o percentual do máximo é escolha do usuário (sem padrão) e aparece como tal
          base = `faixas de avaliações (${p.faixas.map((f) => `${f.avaliacoes_minimas} = ${pct(f.pct)}`).join("; ")}), resultado vale a partir do mês ${p.mes_avaliacao}, ` +
            `chance de avaliação satisfatória ${pct(p.taxa_satisfatoria ?? "100")}${p.taxa_satisfatoria === undefined ? " (padrão)" : ""}, ` +
            `exige a última avaliação satisfatória: ${sn(p.exige_ultima_satisfatoria !== false)}, % do máximo pago: ${pct(p.pct_do_maximo)} (informado pelo usuário, sem padrão)` +
            (p.teto_conjunto ? `, teto conjunto de ${pct(p.teto_conjunto.pct_max)} com ${p.teto_conjunto.com_parcelas.join(", ")}` : "");
        }
        const soApos = p.so_apos_estagio === true ? "; paga só depois do estágio: sim" : "";
        m.push({ grupo: gc, item: `Parcela ${p.nome}`, valor: `${base}; integra a remuneração: ${sn(p.integra_remuneracao)}${soApos}${janelaTexto(p)}`, origem: p.integra_remuneracao ? "padrao" : "usuario" });
      }
      if (r.vpni) {
        const v = r.vpni;
        m.push(item(gc, "VPNI", `absorvida por: ${v.tipos_que_absorvem.length ? v.tipos_que_absorvem.join(", ") : "nenhum aumento (só corrigida pela revisão geral)"}; absorção de ${pct(v.absorcao_pct ?? "100")}${v.absorcao_pct === undefined ? " (padrão)" : ""}; integra a remuneração: ${sn(v.integra_remuneracao !== false)}${janelaTexto(v)}`));
      }
    }
  }
  for (const x of premissasAtrasoDecimal(estudo)) m.push(x);
  for (const x of premissasSensibilidade(estudo)) m.push(x);
  for (const x of premissasPacotes(estudo)) m.push(x);
  for (const x of premissasLrf(estudo, resultado)) m.push({ grupo: x.grupo, item: x.item, valor: x.valor, origem: x.origem, rotulo: x.rotulo });
  return m;
}
