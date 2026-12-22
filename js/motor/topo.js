// Ganho depois do topo (#12; docs/dados/regras-calculo-v2-carreira.md, seção 4): estado por massa `(k, u)` nas posições do
// topo do eixo da trilha que tem `apos_topo`. `k` = ganhos recebidos; `u` = mês (índice t) em que começou a contagem do
// próximo ganho, de modo que `g = t − u` (meses completos desde a chegada ou desde o último ganho) e o ganho vem no mês
// `u + cada_meses`. Guardar `u` no lugar de `g` mantém a chave da massa estável entre os ganhos (nada é refeito todo mês).
//
// A massa de uma linha é um `Map<chave, peso>`. Chave simples (menor que S = n1 × n2) = posição `s`, sem estado. Chave com
// estado = s + S × (1 + k × W + (u − uMin)), com uMin = 1 − cada_meses (a linha da base no topo com g = cada começa em
// u = uMin) e W = n + cada_meses (u vai de uMin a n). Módulo puro: sem DOM, sem Firebase, sem relógio.
import { E8, microPercentual, rdiv } from "./numero.js";

/**
 * `desdeT` e `ateT` (opcionais): janela do mecanismo em meses do horizonte (#25, regras v2, seção 12.2). Fora dela `g` não
 * aumenta e não há ganho; o valor já adquirido (`k`) continua pago. Com janela, o relógio da contagem (`clk`) só anda nos meses
 * ativos; sem janela `clk` é `null` e o relógio é o próprio mês.
 */
export function criarTopo({ eixo, aposTopo, n1, n2, n, desdeT = null, ateT = null }) {
  const cada = aposTopo.cada_meses;
  const S = n1 * n2;
  const W = n + cada;
  const topo = {
    eixo, n1, n2, S, cada, max: aposTopo.max_vezes, forma: aposTopo.forma, pct: aposTopo.pct,
    micro: BigInt(microPercentual(aposTopo.pct)), uMin: 1 - cada, W, cache: new WeakMap(),
    // tamanho do espaço das chaves da massa: acima dele a chave carrega outra dimensão (VPNI), que estes módulos preservam
    B: S * (2 + (aposTopo.max_vezes + 1) * W), clk: null, ativoM: null,
  };
  if (desdeT !== null || ateT !== null) {
    topo.clk = new Array(n + 2).fill(1);
    topo.ativoM = new Array(n + 2).fill(true);
    for (let t = 1; t <= n; t++) {
      const ativo = (desdeT === null || t >= desdeT) && (ateT === null || t <= ateT);
      topo.ativoM[t] = ativo;
      topo.clk[t + 1] = topo.clk[t] + (ativo ? 1 : 0);
    }
  }
  return topo;
}

/** Relógio da contagem no mês `t` (o próprio mês, ou o número de meses ativos antes dele mais 1). */
export function relogio(topo, t) {
  return topo.clk === null ? t : topo.clk[t];
}

/** A posição `s` está na linha do topo (última posição do eixo da trilha)? */
export function noTopo(topo, s) {
  return topo.eixo === 0 ? Math.floor(s / topo.n2) === topo.n1 - 1 : s % topo.n2 === topo.n2 - 1;
}

export function chaveTopo(topo, s, k, u) {
  if (k >= topo.max) u = topo.uMin; // todos os ganhos recebidos: o `u` não importa mais, e as massas se juntam
  return s + topo.S * (1 + k * topo.W + (u - topo.uMin));
}

/** `{ s, k, u }` de uma chave; chave simples volta com `k = -1` (sem estado). */
export function decodificar(topo, chave) {
  chave %= topo.B;
  if (chave < topo.S) return { s: chave, k: -1, u: 0 };
  const r = Math.floor(chave / topo.S) - 1;
  return { s: chave % topo.S, k: Math.floor(r / topo.W), u: (r % topo.W) + topo.uMin };
}

/** Fator do ganho `k` como fração `[num, den]`: somado = 1 + k·x; composto = (1 + x)^k. */
export function fatorGanho(topo, k) {
  if (topo.forma === "somado") return [E8 + BigInt(k) * topo.micro, E8];
  return [(E8 + topo.micro) ** BigInt(k), E8 ** BigInt(k)];
}

/** Valor efetivo da célula `s` com `k` ganhos: arredonda ao centavo (uma vez por célula, como as revisões gerais). */
export function valorEfetivo(topo, tabela, s, k) {
  let porTabela = topo.cache.get(tabela);
  if (porTabela === undefined) {
    porTabela = new Map();
    topo.cache.set(tabela, porTabela);
  }
  const chave = s + topo.S * k;
  let v = porTabela.get(chave);
  if (v === undefined) {
    if (k === 0) v = tabela[s];
    else {
      const [num, den] = fatorGanho(topo, k);
      v = rdiv(tabela[s] * num, den);
    }
    porTabela.set(chave, v);
  }
  return v;
}

/** Valor (centavos BigInt) da posição de uma chave da massa. */
export function valorDaChave(topo, tabela, chave) {
  chave %= topo.B;
  if (chave < topo.S) return tabela[chave];
  const { s, k } = decodificar(topo, chave);
  return valorEfetivo(topo, tabela, s, k);
}

/** Primeiro mês em que algum estado da massa recebe ganho (`Infinity` se nenhum). */
export function proximoGanho(topo, massa) {
  let prox = Infinity;
  for (const chave of massa.keys()) {
    if (chave % topo.B < topo.S) continue;
    const { k, u } = decodificar(topo, chave);
    if (k < topo.max && u + topo.cada < prox) prox = u + topo.cada;
  }
  return prox;
}

/**
 * Passo 7 do mês `t` (regras v2, seção 18): quem está no topo com `k < max` e `g ≥ cada` passa a `(k + 1, g = 0)`.
 * Devolve a lista de ganhos `[{ s, k, w }]` (k = ganhos recebidos depois do ganho) ou `null` se nada mudou.
 */
export function aplicarGanhos(topo, st, t) {
  if (topo.ativoM !== null && !topo.ativoM[t]) return null; // fora da janela: nada muda
  const c = relogio(topo, t);
  if (st.prox > c) return null;
  const nova = new Map();
  const ganhos = [];
  for (const [chave, w] of st.massa) {
    let destino = chave;
    if (chave % topo.B >= topo.S) {
      const { s, k, u } = decodificar(topo, chave);
      if (k < topo.max && u + topo.cada <= c) {
        destino = chaveTopo(topo, s, k + 1, c) + (chave - (chave % topo.B));
        ganhos.push({ s, k: k + 1, w });
      }
    }
    const x = nova.get(destino);
    nova.set(destino, x === undefined ? w : x + w);
  }
  st.massa = nova;
  st.ver++;
  st.prox = proximoGanho(topo, nova);
  return ganhos.length ? ganhos : null;
}
