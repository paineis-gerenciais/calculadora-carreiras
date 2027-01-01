// Período somado (especificação v2.1, 3.2; CA-2 e CA-6): anos que o impacto soma, o aviso de quando eles mudam e as partes da
// frase do impacto. Funções puras, sem DOM. A regra do período é a do motor (`horizonte`): aqui só se compara e se explica.

const anoDe = (mes) => Number(String(mes).slice(0, 4));
const anoSeguinte = (mes) => Math.floor((anoDe(mes) * 12 + Number(String(mes).slice(5, 7))) / 12); // ano do mês seguinte

export const textoAnos = (de, ate) => (de === ate ? String(de) : `${de} a ${ate}`);
export const textoQuantidade = (n) => `${n} ${n === 1 ? 'ano' : 'anos'}`;

/** { de, ate, n } dos exercícios de um resultado. */
export const periodoDoResultado = (res) => ({ de: res.exercicios[0].ano, ate: res.exercicios[res.exercicios.length - 1].ano, n: res.exercicios.length });
export const textoPeriodo = (p) => textoAnos(p.de, p.ate);
/** "somando 2027 a 2029 (3 anos)" para um resultado do motor. */
export function somando(res) {
  const p = periodoDoResultado(res);
  return `somando ${textoPeriodo(p)} (${textoQuantidade(p.n)})`;
}

/** O que, no estudo, decide o período: posição da base, número de exercícios e a proposta de vigência mais cedo. */
export function parametrosDoPeriodo(estudo) {
  let menor = null;
  for (const car of estudo.carreiras) {
    for (const c of car.cenarios) {
      if (c.papel !== 'proposta' || !/^\d{4}-\d{2}$/.test(c.inicio_vigencia ?? '')) continue;
      if (!menor || c.inicio_vigencia < menor.vigencia) menor = { vigencia: c.inicio_vigencia, proposta: `${car.id}/${c.id}`, nome: c.nome };
    }
  }
  return { posicao: estudo.estudo.mes_posicao, exercicios: estudo.estudo.exercicios, vigencia: menor?.vigencia ?? null, proposta: menor?.proposta ?? null, nome: menor?.nome ?? null };
}

const mesmoPeriodo = (a, b) => a.de === b.de && a.ate === b.ate;

/**
 * Histórico do período na sessão: `base` é o último período visto (ou dispensado) e `atual` o do último cálculo. Com os dois
 * diferentes há aviso. Enquanto o aviso está pendente, a comparação continua sendo com a base; se o período volta a ela, o aviso some.
 */
export function registrarPeriodo(historico, novo) {
  if (!historico) return { base: novo, atual: novo };
  const pendente = !mesmoPeriodo(historico.base, historico.atual);
  let base = historico.base;
  if (!pendente) base = mesmoPeriodo(historico.atual, novo) ? novo : historico.atual;
  return { base: mesmoPeriodo(base, novo) ? novo : base, atual: novo };
}

function motivos(a, b) {
  const saida = [];
  const conta = `o estudo conta ${textoQuantidade(b.exercicios)} a partir do ano da vigência`;
  const anoBase = (p) => (p.vigencia ? anoDe(p.vigencia) : anoSeguinte(p.posicao));
  if ((a.vigencia || b.vigencia) && anoBase(a) !== anoBase(b)) {
    if (!a.vigencia) saida.push(`o estudo passou a ter proposta, com vigência ${b.vigencia}, e ${conta}`);
    else if (!b.vigencia) saida.push('o estudo ficou sem proposta, e os anos passam a contar a partir da posição da base');
    else if (a.proposta === b.proposta) saida.push(`a vigência passou de ${a.vigencia} para ${b.vigencia}, e ${conta}`);
    else saida.push(`a proposta que começa mais cedo passou a ser a ${b.nome}, com vigência ${b.vigencia} (antes, ${a.vigencia}), e ${conta}`);
  }
  if (a.exercicios !== b.exercicios) saida.push(`o número de exercícios do estudo passou de ${a.exercicios} para ${b.exercicios}`);
  if (a.posicao !== b.posicao && (anoSeguinte(a.posicao) !== anoSeguinte(b.posicao))) saida.push(`a posição da base passou de ${a.posicao} para ${b.posicao}`);
  return saida;
}

/** { antes, depois, motivo } quando o período mudou e o aviso não foi dispensado; senão null. */
export function mudancaDoPeriodo(historico) {
  if (!historico || mesmoPeriodo(historico.base, historico.atual)) return null;
  const { base, atual } = historico;
  const texto = (p) => `${textoPeriodo(p)} (${textoQuantidade(p.n)})`;
  return { antes: texto(base), depois: texto(atual), motivo: motivos(base, atual).join('; ') };
}

/** Sentido do impacto para a frase: 'mais' | 'menos' | 'igual', e se há percentual (custo atual zero não tem). */
export function sentidoDoImpacto(impTotal, pctTotal) {
  return {
    sentido: impTotal > 0 ? 'mais' : impTotal < 0 ? 'menos' : 'igual',
    temPercentual: pctTotal !== 'n/d' && Number.isFinite(Number(pctTotal)),
  };
}
