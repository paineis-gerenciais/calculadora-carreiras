// Rascunho da árvore de grupos do estudo (etapa 7, PR 3, #34; regras 23.1). Puro: sem DOM. O editor mexe num rascunho e só grava no estudo
// quando ele está completo (toda carreira em exatamente uma folha, nenhum grupo vazio), porque o estudo precisa ser válido a cada gravação.
// Nó do rascunho: `{ id, nome, filhos }` (subgrupos) ou `{ id, nome, carreiras }` (folha, pode estar vazia só no rascunho).
export const MAX_NIVEIS = 3;
export const MAX_NOS = 60;
export const MAX_IRMAOS = 20;
export const MAX_NOME = 80;
const ID_NOVO = /^[A-Za-z0-9][A-Za-z0-9_-]{0,31}$/;

export const clonar = (g) => JSON.parse(JSON.stringify(g ?? []));
export const igual = (a, b) => JSON.stringify(a ?? []) === JSON.stringify(b ?? []);

/** Todos os nós, em ordem, com o nível (1 a 3) e o caminho legível ("Executivo > Saúde"). */
export function percorrer(lista, nivel = 1, caminho = [], saida = []) {
  for (const no of lista ?? []) {
    const c = [...caminho, no.nome];
    saida.push({ no, nivel, caminho: c.join(' > ') });
    if (no.filhos) percorrer(no.filhos, nivel + 1, c, saida);
  }
  return saida;
}
export const contarNos = (lista) => percorrer(lista).length;
export const folhas = (lista) => percorrer(lista).filter((x) => !x.no.filhos);

/** Ids de carreira que estão em alguma folha. */
export const carreirasEmGrupos = (lista) => new Set(folhas(lista).flatMap((x) => x.no.carreiras ?? []));
/** Carreiras do estudo que ainda não estão em nenhuma folha. */
export const semGrupo = (lista, carreiras) => { const em = carreirasEmGrupos(lista); return carreiras.filter((c) => !em.has(c.id)); };

const achar = (lista, id, pai = null) => {
  for (let i = 0; i < lista.length; i++) {
    if (lista[i].id === id) return { no: lista[i], lista, indice: i, pai };
    if (lista[i].filhos) { const r = achar(lista[i].filhos, id, lista[i]); if (r) return r; }
  }
  return null;
};
export const nivelDo = (lista, id) => percorrer(lista).find((x) => x.no.id === id)?.nivel ?? 0;

export function novoId(lista) {
  const usados = new Set(percorrer(lista).map((x) => x.no.id));
  let n = usados.size + 1;
  while (usados.has(`g${n}`)) n++;
  return `g${n}`;
}

/** Por que não dá para criar um grupo em `paiId` (null = primeiro nível); texto vazio se dá. */
export function motivoSemNovoGrupo(lista, paiId) {
  if (contarNos(lista) >= MAX_NOS) return `O limite é de ${MAX_NOS} grupos.`;
  if (paiId === null) return lista.length >= MAX_IRMAOS ? `O limite é de ${MAX_IRMAOS} grupos no mesmo nível.` : '';
  const p = achar(lista, paiId);
  if (!p) return 'O grupo não existe mais.';
  if (nivelDo(lista, paiId) >= MAX_NIVEIS) return `A árvore tem no máximo ${MAX_NIVEIS} níveis.`;
  return (p.no.filhos?.length ?? 0) >= MAX_IRMAOS ? `O limite é de ${MAX_IRMAOS} subgrupos no mesmo grupo.` : '';
}

/** Cria um grupo vazio. Dentro de uma folha com carreiras, as carreiras passam para o novo subgrupo (o grupo guarda subgrupos ou carreiras, não os dois). */
export function adicionarGrupo(lista, paiId, nome) {
  const id = novoId(lista);
  const novo = { id, nome, carreiras: [] };
  if (paiId === null) { lista.push(novo); return { id, moveu: 0 }; }
  const { no } = achar(lista, paiId);
  let moveu = 0;
  if (!no.filhos) { novo.carreiras = no.carreiras ?? []; moveu = novo.carreiras.length; delete no.carreiras; no.filhos = []; }
  no.filhos.push(novo);
  return { id, moveu };
}

export function renomear(lista, id, nome) { const r = achar(lista, id); if (r) r.no.nome = nome; }

/** Apaga o grupo e tudo dentro dele; as carreiras ficam sem grupo. Devolve quantos grupos saíram. */
export function removerGrupo(lista, id) {
  const r = achar(lista, id);
  if (!r) return 0;
  const n = percorrer([r.no]).length;
  r.lista.splice(r.indice, 1);
  if (r.pai && !r.pai.filhos.length) { delete r.pai.filhos; r.pai.carreiras = []; }
  return n;
}

/** Põe a carreira na folha (ou tira de todas, com `folhaId` nulo). */
export function moverCarreira(lista, carreiraId, folhaId) {
  for (const f of folhas(lista)) f.no.carreiras = (f.no.carreiras ?? []).filter((c) => c !== carreiraId);
  if (!folhaId) return;
  const r = achar(lista, folhaId);
  if (r && !r.no.filhos) (r.no.carreiras ??= []).push(carreiraId);
}

/** Folha onde a carreira está, ou null. */
export const folhaDa = (lista, carreiraId) => folhas(lista).find((f) => (f.no.carreiras ?? []).includes(carreiraId))?.no.id ?? null;

/** Texto sem fórmula no início (regra do motor, TEXTO_INVALIDO). */
export const nomeValido = (t) => { const s = String(t ?? '').trim(); return s.length >= 1 && s.length <= MAX_NOME && !/^[=+\-@\t\r]/.test(s); };

/** O que impede de gravar o rascunho: lista de frases em linguagem simples (vazia = pode gravar). */
export function problemas(lista, carreiras) {
  if (!lista.length) return [];
  const p = [];
  const nos = percorrer(lista);
  for (const x of nos) {
    if (!nomeValido(x.no.nome)) p.push(`O nome do grupo "${x.no.nome}" precisa ter de 1 a ${MAX_NOME} caracteres e não pode começar com = + - ou @.`);
    if (!x.no.filhos && !(x.no.carreiras ?? []).length) p.push(`O grupo "${x.caminho}" está vazio: ponha carreiras nele ou apague-o.`);
  }
  const sem = semGrupo(lista, carreiras);
  if (sem.length) p.push(`${sem.length === 1 ? 'A carreira' : 'As carreiras'} ${sem.map((c) => c.nome).join(', ')} ${sem.length === 1 ? 'está' : 'estão'} sem grupo: ponha ${sem.length === 1 ? 'a carreira' : 'cada uma'} num grupo.`);
  return p;
}

/** Versão para gravar no estudo (ordem canônica: id, nome, filhos ou carreiras; sem chaves vazias). */
export function paraEstudo(lista) {
  const f = (no) => (no.filhos ? { id: no.id, nome: String(no.nome).trim(), filhos: no.filhos.map(f) } : { id: no.id, nome: String(no.nome).trim(), carreiras: [...no.carreiras] });
  return lista.map(f);
}
export { ID_NOVO };
