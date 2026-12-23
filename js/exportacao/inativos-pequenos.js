// Aviso dos inativos gerados por poucas pessoas (etapa 6, decisão do usuário de 2026-12-17: mostrar com aviso). Se o valor "Inativos gerados
// (aposentadorias)" de uma carreira vem de menos de `k` pessoas, ele identifica o provento de poucas pessoas e o mês em que se aposentam.
// Puro: lê só `populacao.aposentados` do resultado (pessoas que se aposentam em cada mês, no cenário atual) e o `k` do estudo.
import { kDoEstudo } from '../motor/protecao.js';

/** Aviso único (tela, Excel, PPTX e camada de carreira da Memória). */
export const avisoInativosPequenos = (k) => `menos de ${k} pessoas: o valor identifica o provento de poucas pessoas; cuidado ao compartilhar`;

/** Pessoas que se aposentam no horizonte (soma de `populacao.aposentados` do cenário atual), ou `null` sem aposentadoria por regra. */
export function pessoasAposentadas(carreira, carreiraDoEstudo = null) {
  const atual = carreira?.cenarios?.find((c) => c.papel === 'atual') ?? carreira?.cenarios?.[0];
  const lista = atual?.populacao?.aposentados;
  const gerados = Array.isArray(lista) && atual?.inativosGerados ? lista.reduce((s, x) => s + Number(x), 0) : null;
  // base de inativos (etapa 6, PR 2): beneficiários da planilha, lidos da própria base do estudo (não dependem das linhas do resultado: A7-3)
  const b = carreiraDoEstudo?.base_inativos;
  let base = null;
  if (b && Array.isArray(b.linhas) && b.linhas.length) {
    const iq = b.colunas.indexOf('quantidade');
    base = b.linhas.reduce((s, l) => s + (iq < 0 || l[iq] === null || l[iq] === undefined || l[iq] === '' ? 1 : Number(l[iq])), 0);
  }
  if (gerados === null && base === null) return null;
  return (gerados ?? 0) + (base ?? 0);
}

/** Carreiras cujos inativos gerados vêm de menos de `k` pessoas (e de pelo menos uma): `[{id, nome, pessoas}]`. */
export function carreirasInativosPequenos(res, estudo) {
  const k = kDoEstudo(estudo);
  const saida = [];
  for (const c of res?.carreiras ?? []) {
    const p = pessoasAposentadas(c, estudo?.carreiras?.find((x) => x.id === c.id));
    if (p !== null && p > 0 && p < k) saida.push({ id: c.id, nome: estudo?.carreiras?.find((x) => x.id === c.id)?.nome ?? c.nome ?? c.id, pessoas: p });
  }
  return saida;
}

/** Texto da faixa de uma carreira: "<carreira>, inativos gerados: menos de k pessoas: ...". */
export const textoAvisoInativos = (estudo, c) => `${c.nome}, ${estudo?.carreiras?.find((x) => x.id === c.id)?.base_inativos ? 'inativos e pensionistas' : 'inativos gerados'}: ${avisoInativosPequenos(kDoEstudo(estudo))}`;
