// Premissas da etapa 6 (coortes, aposentadoria por regra, ingressos, cota e inativos): parâmetros definidos pelo usuário que mudam o
// resultado e que a memória de premissas (LRF, art. 16, § 2º) precisa mostrar. Puro. Mesma forma de `motor/premissas.js`:
// `{grupo, item, valor, origem}`. A tela Premissas e a aba Premissas do Excel juntam estas linhas às de `memoriaPremissas`.
import { memoriaPremissas } from '../motor/premissas.js';
import { dataBr } from '../ui/lrf-formato.js';

const sn = (b) => (b ? 'sim' : 'não');
const pct = (t) => `${t}%`;
const item = (grupo, nome, valor) => ({ grupo, item: nome, valor: String(valor), origem: 'usuario' });
const meses = (n) => { const v = Number(n ?? 0); return `${v} ${v === 1 ? 'mês' : 'meses'}`; };
const lista = (x) => (Array.isArray(x) ? x : []);

function carreira(c) {
  const g = `Carreira ${c.nome}`;
  const out = [];
  const mov = c.movimentacao;
  if (mov) {
    for (const k of lista(mov.coortes)) {
      const faixa = [k.ingresso_de ? `de ${k.ingresso_de}` : null, k.ingresso_ate ? `até ${k.ingresso_ate}` : null].filter(Boolean).join(' ');
      out.push(item(g, `Coorte ${k.codigo}`, `${k.nome || 'sem nome'}${faixa ? `; ingresso ${faixa}` : '; sem limite de data'}`));
    }
    const ap = mov.aposentadorias;
    if (ap?.ativa) {
      out.push(item(g, 'Aposentadoria por regra', `${ap.regime === 'rgps' ? 'RGPS (o provento sai da conta do ente)' : 'RPPS (o provento entra nos inativos)'}; atraso da concessão ${meses(ap.atraso_concessao_meses)}${ap.ingressantes_meses != null ? `; ingressantes se aposentam após ${meses(ap.ingressantes_meses)}` : ''}`));
      for (const cod of Object.keys(ap.por_coorte ?? {})) {
        const r = ap.por_coorte[cod];
        out.push(item(g, `Regra de aposentadoria, coorte ${cod}`, `paridade: ${r.paridade === null ? 'não escolhida' : sn(r.paridade)}; provento de ${pct(r.percentual_provento)}; adesão anual de ${pct(r.adesao_anual_pct)}`));
      }
    }
    const ing = mov.ingressos;
    if (ing?.ativo) {
      const plano = lista(ing.plano);
      out.push(item(g, 'Plano de ingressos', plano.length ? plano.map((x) => `${x.mes}: ${x.quantidade}`).join('; ') : 'nenhum ingresso planejado'));
      const rp = ing.reposicao ?? {};
      out.push(item(g, 'Reposição das saídas', `${pct(rp.pct ?? '0')} das saídas (${rp.motivos ?? 'ambos'}), com atraso de ${meses(rp.atraso_meses)}`));
      out.push(item(g, 'Grupos de ingresso', lista(ing.grupos).map((x) => `${x.codigo}: ${pct(x.percentual)} em ${x.posicao_eixo1}-${x.posicao_eixo2}`).join('; ')));
    }
  }
  for (const cen of lista(c.cenarios)) {
    for (const t of lista(cen.regras?.trilhas)) {
      const k = t.cota;
      if (!k?.ativa) continue;
      const vagas = lista(k.valores).map((v) => `${v.exercicio ?? 'demais anos'}: ${v.valor}${k.modo === 'percentual' ? '%' : ''}`).join('; ');
      out.push(item(g, `Cota de vagas, trilha ${t.nome || t.id || t.codigo || ''} (${cen.nome})`,
        `${k.modo === 'percentual' ? 'percentual' : 'número de vagas'}, ${k.escopo === 'por_posicao_origem' ? 'por posição de origem' : 'da carreira toda'}; janela em ${k.janela_mes === '' ? 'mês não escolhido' : `mês ${k.janela_mes}`}; vagas: ${vagas}; sobra de vagas ${k.acumula_sobra ? 'acumula para o ano seguinte' : 'não acumula'}`));
    }
  }
  return out;
}

/** Texto do parcelamento do ganho do enquadramento: "50% na vigência, 100% 6 meses depois". */
const textoParcelas = (lista) => lista.map((x) => `${pct(x.pct_acumulado)} ${Number(x.meses_apos_vigencia) === 0 ? 'na vigência' : `${x.meses_apos_vigencia} ${Number(x.meses_apos_vigencia) === 1 ? 'mês' : 'meses'} depois`}`).join(', ');
const FRASE_RITMO = 'os inativos com paridade recebem o ganho no mesmo ritmo dos ativos (EC 41, art. 7º, a conferir pelo usuário)';

/** O estudo tem inativos e pensionistas (bloco ligado ou alguma base de inativos)? */
export const temInativosNoEstudo = (estudo) => Boolean(estudo.estudo?.inativos?.ativo || (estudo.carreiras ?? []).some((c) => c.base_inativos));

/**
 * Premissas dos inativos em forma curta `{rotulo, valor}` para o Modo reunião e os slides: modo e, se a proposta parcela o ganho do
 * enquadramento, o ritmo (os inativos com paridade o recebem como os ativos). Vazio sem inativos.
 */
export function premissasInativosResumo(estudo) {
  if (!temInativosNoEstudo(estudo)) return [];
  const ina = estudo.estudo?.inativos ?? {};
  const out = [{ rotulo: 'Inativos e pensionistas', valor: `${ina.modo === 'a_parte' ? 'conta à parte, sem somar aos ativos' : 'somados ao total'}; extinção ${pct(ina.taxa_extincao_anual ?? '0')}${Number(ina.taxa_extincao_anual ?? 0) === 0 ? ' (sem extinção de benefícios)' : ''}` }];
  for (const c of estudo.carreiras ?? []) {
    for (const cen of lista(c.cenarios)) {
      const p = lista(cen.enquadramento?.parcelamento_ganho);
      if (cen.papel === 'proposta' && p.length) { out.push({ rotulo: 'Ganho do enquadramento parcelado', valor: `${textoParcelas(p)}; ${cen.inativos_acompanham === false ? 'os inativos não acompanham a proposta' : FRASE_RITMO}` }); return out; }
    }
  }
  return out;
}

const NOME_ESFERA = { uniao: 'União', estado: 'estado', municipio: 'município' };
const NOME_PODER = { legislativo: 'Legislativo', judiciario: 'Judiciário', executivo: 'Executivo', ministerio_publico: 'Ministério Público' };
const virgula = (t) => String(t).replace('.', ',');

/**
 * Premissas da LRF e do calendário em forma curta `{rotulo, valor}` para o Modo reunião e os slides (etapa 7, #17). Vazio sem os blocos.
 * Com o resultado, usa o limite e o rótulo da RCL do motor; sem ele, só o que o estudo informa.
 */
export function premissasLrfResumo(estudo, resultado = null) {
  const out = [];
  const l = estudo.estudo?.lrf;
  if (l?.ativo) {
    const lim = resultado?.lrf?.naoCalculada ? null : resultado?.lrf?.limite;
    const partes = [`${NOME_PODER[l.poder] ?? l.poder} (${NOME_ESFERA[l.esfera] ?? l.esfera})`];
    if (lim) partes.push(`limite de ${virgula(lim.pct)}% da RCL (${lim.origem === 'padrao' ? 'padrão da LRF' : 'informado'})`);
    partes.push('quadrimestres, ativos e inativos');
    if (resultado?.lrf?.somenteEstudo ?? lista(l.dtp?.outras).length === 0) partes.push('só o estudo');
    if (resultado?.lrf?.rotuloRcl === 'RCL constante' || (!resultado && !lista(l.rcl?.exercicios).length && Number(l.rcl?.crescimento_anual ?? 0) === 0)) partes.push('RCL constante');
    out.push({ rotulo: 'Limites da LRF', valor: partes.join('; ') });
  }
  const c = estudo.estudo?.calendario;
  if (c) out.push({ rotulo: 'Calendário de mandato e eleições', valor: c.confirmado_em ? `datas confirmadas pelo usuário em ${dataBr(c.confirmado_em)}` : 'datas sugeridas, não confirmadas: sem alertas de calendário' });
  return out;
}

/** Linhas de premissa da etapa 6 do estudo (vazio num estudo da v1). */
export function premissasEtapa6(estudo) {
  const out = [];
  const ina = estudo.estudo?.inativos ?? {};
  const temBase = (estudo.carreiras ?? []).some((c) => c.base_inativos);
  if (ina?.ativo || temBase) {
    out.push(item('Inativos e pensionistas', 'Tratamento no total', ina.modo === 'a_parte' ? 'conta à parte (bloco próprio, sem somar aos ativos)' : 'somados ao total do estudo'));
    if (ina.modo === 'a_parte' && (estudo.carreiras ?? []).some((c) => c.movimentacao?.aposentadorias?.ativa)) {
      out.push(item('Inativos e pensionistas', 'Aviso', 'aposentadorias por regra ligadas e conta à parte: os ativos caem e a despesa migra para o bloco dos inativos'));
    }
    out.push(item('Inativos e pensionistas', 'Índice de reajuste sem paridade', lista(ina.indice_sem_paridade).length ? ina.indice_sem_paridade.map((x) => `${x.mes}: ${pct(x.percentual)}`).join('; ') : 'sem índice: os benefícios sem paridade ficam sem reajuste'));
    out.push(item('Inativos e pensionistas', 'Extinção anual dos benefícios', `${pct(ina.taxa_extincao_anual ?? '0')}${Number(ina.taxa_extincao_anual ?? 0) === 0 ? ' (sem extinção de benefícios)' : ''}`));
    out.push(item('Inativos e pensionistas', 'Encargos sobre os inativos', pct(ina.encargos_pct ?? '0')));
    out.push(item('Inativos e pensionistas', '13º dos inativos', 'segue o cronograma do 13º dos ativos do estudo'));
    for (const c of estudo.carreiras ?? []) {
      if (c.base_inativos) out.push(item('Inativos e pensionistas', `Base de inativos, carreira ${c.nome}`, `${lista(c.base_inativos.linhas).length} linha(s) da planilha de inativos`));
      for (const cen of lista(c.cenarios)) {
        const parc = lista(cen.enquadramento?.parcelamento_ganho);
        if (cen.papel === 'proposta' && parc.length) out.push(item('Inativos e pensionistas', `Ganho do enquadramento parcelado (${c.nome}, ${cen.nome})`, `${textoParcelas(parc)}; ${cen.inativos_acompanham === false ? 'os inativos não acompanham a proposta' : FRASE_RITMO}`));
        if (cen.papel === 'proposta' && cen.inativos_acompanham === false) out.push(item('Inativos e pensionistas', `Paridade acompanha a proposta (${c.nome}, ${cen.nome})`, 'não: os inativos com paridade seguem a tabela do cenário atual e o impacto deles é zero'));
      }
    }
  }
  for (const c of estudo.carreiras ?? []) out.push(...carreira(c));
  return out;
}

/** `memoriaPremissas` com as premissas da etapa 6 acrescentadas ao fim. */
export const premissasCompletas = (estudo, resultado) => [...memoriaPremissas(estudo, resultado), ...premissasEtapa6(estudo)];
