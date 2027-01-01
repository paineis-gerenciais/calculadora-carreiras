// Atraso médio decimal da trilha (etapa 7, PR 2, #18; regras de população, seções 9.1 e 22.1). Funções puras.
// `atraso_efeito_meses` é um número JSON: inteiro (0 a 120, como na v1) ou decimal de 0 a 36 com até 2 casas.

export const ATRASO_DECIMAL_MAX = 36;
export const MOEDAS_MAX = 3;

/** O valor é decimal (tem parte fracionária)? Inteiro nunca é. */
export const atrasoEhDecimal = (x) => typeof x === "number" && Number.isFinite(x) && !Number.isInteger(x);

/** Centésimos inteiros do atraso (`1.5` = 150), sem erro de ponto flutuante para até 2 casas. */
export const atrasoCentesimos = (x) => Math.round(x * 100);

/** Parte inteira `a` do atraso médio (o menor dos dois atrasos). */
export const atrasoInteiro = (x) => Math.floor(atrasoCentesimos(x) / 100);

/** Peso `f` (1 a 99, em centésimos) do grupo com atraso `a + 1`; 0 para atraso inteiro. */
export const atrasoFracao = (x) => atrasoCentesimos(x) % 100;

/** Decimal válido: finito, entre 0 e 36, com no máximo 2 casas. */
export function atrasoDecimalValido(x) {
  if (!atrasoEhDecimal(x) || x < 0 || x > ATRASO_DECIMAL_MAX) return false;
  return Math.abs(x * 100 - Math.round(x * 100)) < 1e-7;
}

/** Texto em pt-BR do atraso (`1,5`). */
export const atrasoTexto = (x) => String(x).replace(".", ",");

/**
 * Moedas de uma carreira: cada par (id da trilha, atraso médio decimal) é uma moeda e é compartilhado pelo cenário atual e pelas
 * propostas. `carr` é o JSON da carreira. Devolve `[{ chave, trilha, mu, a, f, cenarios }]` na ordem em que aparecem (atual primeiro);
 * `cenarios` = `[{ id, nome, papel }]` dos cenários que usam a moeda.
 */
export function moedasDaCarreira(carr) {
  const moedas = [];
  const vistas = new Map();
  const cenarios = [...carr.cenarios].sort((x, y) => (x.papel === y.papel ? 0 : x.papel === "atual" ? -1 : 1));
  for (const cen of cenarios) {
    for (const t of cen.regras.trilhas) {
      if (!atrasoEhDecimal(t.atraso_efeito_meses)) continue;
      const chave = `${t.id}|${atrasoCentesimos(t.atraso_efeito_meses)}`;
      const onde = { id: cen.id, nome: cen.nome, papel: cen.papel };
      if (vistas.has(chave)) {
        vistas.get(chave).cenarios.push(onde);
        continue;
      }
      const moeda = { chave, trilha: t.id, mu: t.atraso_efeito_meses, a: atrasoInteiro(t.atraso_efeito_meses), f: atrasoFracao(t.atraso_efeito_meses), cenarios: [onde] };
      vistas.set(chave, moeda);
      moedas.push(moeda);
    }
  }
  return moedas;
}

/**
 * Nome de cada moeda para exibir: o id da trilha; quando a mesma trilha tem atrasos decimais diferentes (um no cenário atual e outro
 * numa proposta), o id com os cenários que usam cada um, senão um atraso esconderia o outro (#533, D6).
 * `ids` (opcional): só cita esses cenários (a evolução individual mostra o atual e uma proposta).
 */
export function rotulosDeMoedas(moedas, ids = null) {
  return moedas.map((m) => {
    if (moedas.filter((x) => x.trilha === m.trilha).length === 1) return m.trilha;
    const nomes = m.cenarios.filter((c) => ids === null || ids.includes(c.id)).map((c) => (c.papel === "atual" ? "cenário atual" : c.nome));
    const lista = nomes.length > 1 ? `${nomes.slice(0, -1).join(", ")} e ${nomes.at(-1)}` : nomes[0];
    return `${m.trilha} (${lista})`;
  });
}

/**
 * Sub-linhas de uma carreira com `k` moedas: `2^k`, numeradas de 1; o bit `b` ligado da sub-linha `v - 1` é o grupo `a + 1` da moeda `b`.
 * Peso = `num / den` com `den = 100^k` (inteiros).
 */
export function subLinhasDe(moedas) {
  const k = moedas.length;
  const lista = [];
  for (let m = 0; m < 2 ** k; m++) {
    let num = 1;
    for (let b = 0; b < k; b++) num *= (m >> b) & 1 ? moedas[b].f : 100 - moedas[b].f;
    lista.push({ numero: m + 1, mascara: m, num, den: 100 ** k });
  }
  return lista;
}

/** Premissas e conta da divisão (22.1): um item por trilha decimal, com os dois grupos. */
export function premissasAtrasoDecimal(estudo) {
  const out = [];
  for (const c of estudo.carreiras) {
    const moedas = moedasDaCarreira(c);
    const rotulos = rotulosDeMoedas(moedas);
    for (const [i, m] of moedas.entries()) {
      const fa = 100 - m.f;
      out.push({
        grupo: `Carreira ${c.nome}`, item: `Atraso médio da trilha ${rotulos[i]}`, origem: "usuario", rotulo: "informado",
        valor: `μ = ${atrasoTexto(m.mu)} mês: ${fa}% dos servidores com ${m.a} ${m.a === 1 ? "mês" : "meses"} e ${m.f}% com ${m.a + 1} meses (2 grupos exatos, sub-linhas)`,
      });
    }
  }
  return out;
}

/** Conta da divisão em sub-linhas por carreira: `{ ok, carreiras }` (22.1). */
export function contaAtrasoDecimal(estudo) {
  const carreiras = [];
  for (const c of estudo.carreiras) {
    const moedas = moedasDaCarreira(c);
    if (moedas.length === 0) continue;
    const rotulos = rotulosDeMoedas(moedas);
    const subs = subLinhasDe(moedas).map((s) => ({
      numero: s.numero, peso: `${s.num}/${s.den}`,
      atrasos: Object.fromEntries(moedas.map((m, b) => [rotulos[b], m.a + ((s.mascara >> b) & 1)])),
    }));
    carreiras.push({
      carreiraId: c.id,
      moedas: moedas.map((m, b) => ({ ...m, rotulo: rotulos[b], pesoA: `${100 - m.f}/100`, pesoA1: `${m.f}/100`, texto: `μ = ${atrasoTexto(m.mu)}: ${100 - m.f}% com ${m.a} e ${m.f}% com ${m.a + 1} meses` })),
      subLinhas: subs,
    });
  }
  return { ok: true, carreiras };
}
