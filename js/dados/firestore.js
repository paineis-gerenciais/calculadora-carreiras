// Única camada que importa o Firebase. Contrato: docs/arquitetura/visao-geral.md, seção 3 (esquema F1) e 3.4 (operações).
// Guarda e lê TEXTO JSON v1; não conhece regras de cálculo. Todo texto lido deve passar pelo validador do motor
// (lerEstudo) antes de chegar à tela. Toda gravação é um writeBatch (atômico) e leva a revisão +1 (concorrência
// otimista, conferida pelas regras). Sem onSnapshot. Nada fica no armazenamento do navegador: cache só em memória.
import {
  collection, connectFirestoreEmulator, doc, getDoc, getDocs, initializeFirestore, limit, memoryLocalCache, orderBy, query,
  serverTimestamp, startAfter, terminate, updateDoc, where, writeBatch,
} from '../../vendor/firebase/13.0.0/firebase-firestore.js';
import { ErroAmbienteLocal, ErroSemConfiguracao, PROJETO_EMULADOR, encerrarApp, obterApp, registrarEncerramento } from './app-firebase.js';
import { exigirEditor } from './sessao-atual.js';
import {
  ErroIntegridade, ErroTamanho, ID_RE, MAX_CARREIRAS, MAX_PARTES_POR_CARREIRA, MAX_PARTES_POR_CARREIRA_V2, MAX_PARTES_TOTAL, conferirConteudo, conferirPartesDoCabecalho, dividirBase, lerRegistroDasPartes, montarConteudo, nomeParte, nomeParteInativos, novoId, partesInativosDoCabecalho,
} from './serializacao.js';

export { classificarErro } from './erros.js';
export { novoId } from './serializacao.js';
export { ErroSemPermissao } from './sessao-atual.js';

export { ErroAmbienteLocal, ErroSemConfiguracao, PROJETO_EMULADOR };
export const TAMANHO_PAGINA = 50;
const MAX_ESCRITAS_POR_LOTE = 500;

let db = null;
let modoEmulador = false;

/**
 * Conecta ao emulador só na máquina local e com o parâmetro explícito ?emulador=host:porta. Na máquina local sem o
 * parâmetro, não conecta a nada (ErroAmbienteLocal). Fora dela, usa a configuração do projeto, se já configurada (G3).
 * Usa o mesmo app do Authentication (app-firebase.js).
 */
export function iniciar(localizacao = window.location) {
  if (db) return { emulador: modoEmulador, projeto: obterApp(localizacao).projeto };
  const { app, emulador, projeto } = obterApp(localizacao);
  db = initializeFirestore(app, { localCache: memoryLocalCache() });
  if (emulador) {
    connectFirestoreEmulator(db, emulador.host, emulador.porta);
    modoEmulador = true;
  }
  return { emulador: modoEmulador, projeto };
}

registrarEncerramento(async () => {
  if (!db) return;
  const atual = db;
  db = null;
  modoEmulador = false;
  await terminate(atual);
});

/** Encerra a conexão e o app (usado nos testes; o app não precisa chamar). */
export async function encerrar() {
  await encerrarApp();
}

function banco() {
  if (!db) iniciar();
  return db;
}

const refCab = (id) => doc(banco(), 'estudos', id);
const refCont = (id, nome) => doc(banco(), 'estudos', id, 'conteudo', nome);

function lerCabecalho(snap) {
  const d = snap.data({ serverTimestamps: 'estimate' });
  const data = (t) => (t && typeof t.toDate === 'function' ? t.toDate() : null);
  return { ...d, id: snap.id, criado_em: data(d.criado_em), atualizado_em: data(d.atualizado_em), ultima_exportacao_json: data(d.ultima_exportacao_json) };
}

function exigirId(id) {
  if (!ID_RE.test(id)) throw new Error('id de estudo inválido');
}

// ----- Leitura -----

/**
 * Lê membros/{uid} (perfil, ADR 0002, 3.2): {papel, rotulo} ou null se não existir ou se as regras negarem. Erro de rede
 * lança (a tela mostra "não foi possível verificar", e não "sem acesso").
 */
export async function lerMembro(uid) {
  if (typeof uid !== 'string' || uid.length < 1 || uid.length > 128 || uid.includes('/')) return null;
  try {
    const snap = await getDoc(doc(banco(), 'membros', uid));
    if (!snap.exists()) return null;
    const d = snap.data();
    return { papel: typeof d.papel === 'string' ? d.papel : null, rotulo: typeof d.rotulo === 'string' ? d.rotulo : null };
  } catch (e) {
    if (e?.code === 'permission-denied') return null;
    throw e;
  }
}

/** Lista os estudos, do mais recente ao mais antigo, em páginas de até 50 (RG-02). `depois` = cursor da página anterior. */
export async function listarEstudos({ depois = null } = {}) {
  const base = [collection(banco(), 'estudos'), orderBy('atualizado_em', 'desc')];
  if (depois) base.push(startAfter(depois));
  const snap = await getDocs(query(...base, limit(TAMANHO_PAGINA)));
  const estudos = snap.docs.map(lerCabecalho);
  return { estudos, proximo: snap.docs.length === TAMANHO_PAGINA ? snap.docs[snap.docs.length - 1] : null };
}

/**
 * Abre um estudo: lê o cabeçalho, a definição e as partes de todas as carreiras (de 3 a 5 leituras). A definição é conferida
 * contra a revisão do cabeçalho; cada parte, contra o registro (sha256 e revisão) que a definição traz. Confere também bytes. Devolve os TEXTOS; quem chama os passa por lerEstudo. Falha de conferência: ErroIntegridade.
 */
export async function abrirEstudo(id) {
  exigirId(id);
  const cabSnap = await getDoc(refCab(id));
  if (!cabSnap.exists()) throw Object.assign(new Error('estudo inexistente'), { code: 'not-found' });
  const cabecalho = lerCabecalho(cabSnap);
  const revisao = cabecalho.revisao;
  const partesCab = conferirPartesDoCabecalho(cabecalho.resumo); // recusa antes de ler qualquer parte (R1)
  const defSnap = await getDoc(refCont(id, 'definicao'));
  if (!defSnap.exists()) throw new ErroIntegridade('definição: documento ausente.');
  const definicao = await conferirConteudo(defSnap.data(), revisao, 'definição');
  // Cada parte é conferida pelo registro da definição (sha256 e revisão em que foi gravada), não pela revisão do
  // cabeçalho: salvar parâmetros não regrava as partes (visão geral, seção 3.3 e 3.4).
  const registro = partesCab.length > 0 ? lerRegistroDasPartes(definicao, partesCab, revisao) : {};
  const pedidos = [];
  for (const [carreiraId, n] of partesCab) {
    for (let nn = 1; nn <= n; nn++) pedidos.push({ rotulo: `parte ${nn} da carreira ${carreiraId}`, nome: nomeParte(carreiraId, nn), carreiraId, ref: registro[carreiraId][nn - 1] });
  }
  // Em sequência, parando na primeira falha (R8): um cabeçalho adulterado não dispara leituras em paralelo.
  // base de inativos e pensionistas (etapa 6, PR 2): mesmas partes e conferências, registro em `base_inativos.registro` da definição
  const partesInat = partesInativosDoCabecalho(cabecalho.resumo);
  const registroInat = partesInat.length > 0 ? lerRegistroDasPartes(definicao, partesInat, revisao, 'base_inativos') : {};
  for (const [carreiraId, n] of partesInat) {
    for (let nn = 1; nn <= n; nn++) pedidos.push({ rotulo: `parte ${nn} dos inativos da carreira ${carreiraId}`, nome: nomeParteInativos(carreiraId, nn), carreiraId, inativos: true, ref: registroInat[carreiraId][nn - 1] });
  }
  const lidos = [];
  for (const p of pedidos) {
    const s = await getDoc(refCont(id, p.nome));
    if (!s.exists()) throw new ErroIntegridade(`${p.rotulo}: documento ausente.`);
    lidos.push({ ...p, texto: await conferirConteudo(s.data(), p.ref.revisao, p.rotulo, p.ref.sha256) });
  }
  const partes = {};
  const partesInativos = {};
  for (const l of lidos) ((l.inativos ? partesInativos : partes)[l.carreiraId] ??= []).push(l.texto);
  return { cabecalho, definicao, partes, registro, partesInativos, registroInativos: registroInat };
}

// ----- Gravação -----

const RESUMO_VAZIO = { carreiras: 0, linhas_base: 0, servidores: 0 };
const ACOES_DE_GRAVACAO = ['criar', 'salvar', 'importar_base', 'importar_inativos', 'migrar_v1_v2'];
const RE_DIGITAL = /^[0-9a-f]{12}$/;

/** Nome do estudo para a trilha: 1 a 80 caracteres, sem controle (as regras conferem `nomeOk`). */
function nomeParaTrilha(nome) {
  const limpo = String(nome ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').slice(0, 80);
  return limpo.length >= 1 ? limpo : 'Estudo sem nome';
}
const digitalOuNulo = (v) => (typeof v === 'string' && RE_DIGITAL.test(v) ? v : null);
/** Ano UTC da partição da trilha (as regras usam `request.time.year()`, também UTC). */
const anoDaTrilha = () => String(new Date().getUTCFullYear());
/** Campos alterados (só caminhos, sem valores): campo opcional da entrada, só em `salvar` e nas importações. Entradas antigas não o têm. */
const CAMPO_TRILHA_RE = /^[a-z_0-9[\].]{1,40}$/;
function camposDaEntrada(campos, acao) {
  if (!Array.isArray(campos) || ['criar', 'migrar_v1_v2', 'excluir'].includes(acao)) return {};
  const limpos = [...new Set(campos.filter((c) => typeof c === 'string' && CAMPO_TRILHA_RE.test(c)))].slice(0, 12);
  return { campos: limpos };
}
const refEntrada = (id, sufixo) => doc(banco(), 'auditoria', anoDaTrilha(), 'entradas', `${id}-${sufixo}`);

/**
 * Núcleo das gravações: um writeBatch com cabeçalho + definição + partes novas + exclusão das partes que sobraram + a
 * entrada da trilha de auditoria (as regras exigem a entrada no mesmo lote). Só o Editor grava (exigirEditor).
 *  - revisaoAtual: 0 para criar; senão a revisão que a tela leu (a gravação grava revisaoAtual + 1).
 *  - contagens: {carreiras, linhas_base, servidores} do estudo depois da gravação.
 *  - partesAntigas: resumo.partes lido do cabeçalho (carreiraId -> nº de partes), para saber o que excluir.
 *  - partesInativosAntigas: resumo.partes_inativos lido do cabeçalho; `basesInativos`: { carreiraId: {colunas, linhas} } das bases de inativos a (re)gravar; `removerInativos`: ids de carreiras que perderam a base de inativos (as partes saem).
 *  - bases: { carreiraId: {colunas, linhas} } só das carreiras cuja base é (re)gravada.
 *  - removerCarreiras: ids de carreiras que saíram do estudo (suas partes são excluídas).
 *  - acao: 'salvar' (padrão ao editar), 'importar_base' ou 'importar_inativos'; ao criar é sempre 'criar' e, sobre cabeçalho v1,
 *    sempre 'migrar_v1_v2'. versaoAnterior: versao_formato do cabeçalho lido (1 ou 2); omitida, a camada lê o cabeçalho.
 */
async function gravarEstudo({
  id, revisaoAtual, nome, tipoDados, definicaoTexto, contagens = RESUMO_VAZIO, partesAntigas = {}, partesInativosAntigas = {},
  bases = {}, basesInativos = {}, removerInativos = [], removerCarreiras = [], acao = 'salvar', versaoAnterior, impressaoDigital = null, impressaoDigitalV1 = null, campos = null,
}) {
  exigirId(id);
  const uid = exigirEditor();
  const nova = revisaoAtual + 1;
  const criando = revisaoAtual === 0;
  if (!ACOES_DE_GRAVACAO.includes(acao)) throw new Error('ação de gravação inválida');
  let anterior = criando ? null : versaoAnterior;
  if (!criando && anterior !== 1 && anterior !== 2) {
    const s = await getDoc(refCab(id));
    anterior = s.exists() ? s.data().versao_formato : 2;
  }
  const migrando = !criando && anterior === 1;
  const acaoFinal = criando ? 'criar' : migrando ? 'migrar_v1_v2' : acao;
  const partes = { ...partesAntigas };
  const partesInativos = { ...partesInativosAntigas };
  for (const c of removerCarreiras) delete partes[c];
  for (const c of removerCarreiras) delete partesInativos[c];
  const novos = [];
  const exclusoes = [];
  for (const c of removerCarreiras) {
    for (let nn = 1; nn <= (partesAntigas[c] ?? 0); nn++) exclusoes.push(nomeParte(c, nn));
    for (let nn = 1; nn <= (partesInativosAntigas[c] ?? 0); nn++) exclusoes.push(nomeParteInativos(c, nn));
  }
  for (const [carreiraId, base] of Object.entries(bases)) {
    const textos = dividirBase({ carreiraId, colunas: base.colunas, linhas: base.linhas });
    if (textos.length > MAX_PARTES_POR_CARREIRA_V2) throw new ErroTamanho(`A base de uma carreira precisaria de ${textos.length} partes; o limite é ${MAX_PARTES_POR_CARREIRA_V2}. Reduza a base.`);
    partes[carreiraId] = textos.length;
    textos.forEach((t, i) => novos.push({ nome: nomeParte(carreiraId, i + 1), texto: t }));
    for (let nn = textos.length + 1; nn <= (partesAntigas[carreiraId] ?? 0); nn++) exclusoes.push(nomeParte(carreiraId, nn));
  }
  for (const c of removerInativos) {
    if (Object.hasOwn(basesInativos, c)) continue;
    for (let nn = 1; nn <= (partesInativosAntigas[c] ?? 0); nn++) exclusoes.push(nomeParteInativos(c, nn));
    delete partesInativos[c];
  }
  for (const [carreiraId, base] of Object.entries(basesInativos)) {
    const textos = dividirBase({ carreiraId, colunas: base.colunas, linhas: base.linhas });
    if (textos.length > MAX_PARTES_POR_CARREIRA_V2) throw new ErroTamanho(`A base de inativos de uma carreira precisaria de ${textos.length} partes; o limite é ${MAX_PARTES_POR_CARREIRA_V2}. Reduza a base.`);
    partesInativos[carreiraId] = textos.length;
    textos.forEach((t, i) => novos.push({ nome: nomeParteInativos(carreiraId, i + 1), texto: t }));
    for (let nn = textos.length + 1; nn <= (partesInativosAntigas[carreiraId] ?? 0); nn++) exclusoes.push(nomeParteInativos(carreiraId, nn));
  }
  if (Object.keys(partes).length > MAX_CARREIRAS) throw new ErroTamanho(`O estudo aceita até ${MAX_CARREIRAS} carreiras com base.`);
  const somaPartes = Object.values(partes).reduce((s, n) => s + n, 0) + Object.values(partesInativos).reduce((s, n) => s + n, 0);
  if (somaPartes > MAX_PARTES_TOTAL) throw new ErroTamanho(`A base de todas as carreiras precisaria de ${somaPartes} partes; o limite é ${MAX_PARTES_TOTAL} no total. Reduza a base.`);
  if (3 + novos.length + exclusoes.length > MAX_ESCRITAS_POR_LOTE) throw new ErroTamanho('Gravação grande demais para um lote.');

  const resumo = { carreiras: contagens.carreiras, linhas_base: contagens.linhas_base, servidores: contagens.servidores, partes, partes_inativos: partesInativos };
  const lote = writeBatch(banco());
  if (criando) {
    lote.set(refCab(id), {
      nome, tipo_dados: tipoDados, versao_formato: 2, revisao: nova, criado_em: serverTimestamp(), atualizado_em: serverTimestamp(),
      criado_por: uid, atualizado_por: uid, resumo, ultima_exportacao_json: null,
    });
  } else {
    lote.update(refCab(id), {
      nome, tipo_dados: tipoDados, versao_formato: 2, revisao: nova, atualizado_em: serverTimestamp(), atualizado_por: uid, resumo,
      ...(migrando ? { criado_por: null } : {}),
    });
  }
  lote.set(refCont(id, 'definicao'), await montarConteudo(nova, definicaoTexto));
  for (const p of novos) lote.set(refCont(id, p.nome), await montarConteudo(nova, p.texto));
  for (const nomeDoc of exclusoes) lote.delete(refCont(id, nomeDoc));
  lote.set(refEntrada(id, String(nova)), {
    estudo_id: id, revisao: nova, acao: acaoFinal, uid, em: serverTimestamp(), impressao_digital: digitalOuNulo(impressaoDigital),
    impressao_digital_v1: migrando ? digitalOuNulo(impressaoDigitalV1) : null, nome_estudo: nomeParaTrilha(nome),
    ...camposDaEntrada(campos, acaoFinal),
  });
  await lote.commit();
  return { id, revisao: nova, resumo };
}

/** Criar estudo: cabeçalho + definição + entrada da trilha, e as partes se já houver base. Devolve {id, revisao: 1, resumo}. Só o Editor. */
export function criarEstudo({ nome, tipoDados, definicaoTexto, contagens, bases = {}, basesInativos = {}, id = novoId(), impressaoDigital = null }) {
  return gravarEstudo({ id, revisaoAtual: 0, nome, tipoDados, definicaoTexto, contagens, bases, basesInativos, acao: 'criar', impressaoDigital });
}

/**
 * Salvar edição de parâmetros: cabeçalho + definição + entrada (3 gravações). A tela chama depois de 2 s sem digitação.
 * `bases` (opcional): bases a regravar no mesmo lote. Sobre estudo v1 grava em v2 e registra `migrar_v1_v2` com as duas
 * impressões digitais (`impressaoDigital` e `impressaoDigitalV1`).
 */
export function salvarEdicao({ id, revisao, nome, tipoDados, definicaoTexto, contagens, partesAntigas, partesInativosAntigas, removerCarreiras, bases, basesInativos, removerInativos, versaoAnterior, impressaoDigital, impressaoDigitalV1, campos }) {
  return gravarEstudo({ id, revisaoAtual: revisao, nome, tipoDados, definicaoTexto, contagens, partesAntigas, partesInativosAntigas, removerCarreiras, bases, basesInativos, removerInativos, acao: 'salvar', versaoAnterior, impressaoDigital, impressaoDigitalV1, campos });
}

/** Importar a base de uma ou mais carreiras: cabeçalho + definição + partes novas + exclusão das partes antigas a mais + entrada. `acao`: 'importar_base' (padrão) ou 'importar_inativos'. */
export function importarBase({ id, revisao, nome, tipoDados, definicaoTexto, contagens, partesAntigas, partesInativosAntigas, bases, basesInativos, removerInativos, acao = 'importar_base', versaoAnterior, impressaoDigital, impressaoDigitalV1, campos }) {
  return gravarEstudo({ id, revisaoAtual: revisao, nome, tipoDados, definicaoTexto, contagens, partesAntigas, partesInativosAntigas, bases, basesInativos, removerInativos, acao, versaoAnterior, impressaoDigital, impressaoDigitalV1, campos });
}

/**
 * Excluir estudo: cabeçalho + definição + partes + a entrada `{id}-excluido`, num lote só quando o estudo respeita os tetos
 * (RV-07). Sem lixeira (decisão do G2). Só o Editor. Tolerante (R1): não depende de o cabeçalho estar coerente. Ignora entradas
 * de `resumo.partes` e `resumo.partes_inativos` fora do formato e limita cada valor a 1..99. O primeiro lote leva o cabeçalho, a
 * definição e a entrada (até 500 operações); o que sobrar de partes de estudo fora do padrão vai em lotes seguintes (sem
 * cabeçalho, a regra RG-31 aceita a limpeza de partes órfãs).
 */
export async function excluirEstudo(id, { impressaoDigital = null } = {}) {
  exigirId(id);
  const uid = exigirEditor();
  const snap = await getDoc(refCab(id));
  const partesDoc = [];
  if (snap.exists()) {
    const resumo = snap.data().resumo;
    for (const [prefixo, mapa] of [['base', resumo?.partes], ['inativos', resumo?.partes_inativos]]) {
      const itens = mapa && typeof mapa === 'object' && !Array.isArray(mapa) ? Object.entries(mapa).slice(0, MAX_CARREIRAS) : [];
      for (const [carreiraId, n] of itens) {
        if (!ID_RE.test(carreiraId) || !Number.isInteger(n) || n < 1) continue;
        for (let nn = 1; nn <= Math.min(n, MAX_PARTES_POR_CARREIRA); nn++) partesDoc.push(`${prefixo}-${carreiraId}-${String(nn).padStart(2, '0')}`);
      }
    }
  }
  const primeiro = partesDoc.slice(0, MAX_ESCRITAS_POR_LOTE - 3);
  const lote = writeBatch(banco());
  for (const nome of primeiro) lote.delete(refCont(id, nome));
  lote.delete(refCont(id, 'definicao'));
  if (snap.exists()) {
    lote.delete(refCab(id));
    lote.set(refEntrada(id, 'excluido'), {
      estudo_id: id, revisao: null, acao: 'excluir', uid, em: serverTimestamp(), impressao_digital: digitalOuNulo(impressaoDigital),
      impressao_digital_v1: null, nome_estudo: nomeParaTrilha(snap.data().nome),
    });
  }
  await lote.commit();
  for (let i = primeiro.length; i < partesDoc.length; i += MAX_ESCRITAS_POR_LOTE) {
    const resto = writeBatch(banco());
    for (const nome of partesDoc.slice(i, i + MAX_ESCRITAS_POR_LOTE)) resto.delete(refCont(id, nome));
    await resto.commit();
  }
}

/** Marca a exportação do JSON (RG-14): só `ultima_exportacao_json`, com carimbo do servidor; a revisão não muda. */
export async function marcarExportacao(id) {
  exigirId(id);
  exigirEditor();
  await updateDoc(refCab(id), { ultima_exportacao_json: serverTimestamp() });
}

/**
 * Trilha de auditoria de um estudo, para a tela Histórico (só o Editor; o Leitor não lê a trilha). Últimas 50 entradas da
 * partição do ano atual (UTC) e, se faltarem, da anterior. `rotulo` vem de membros/{uid}; `null` se o membro foi removido.
 * Devolve { entradas: [{id, estudo_id, revisao, acao, uid, rotulo, em: Date, impressao_digital, impressao_digital_v1,
 * nome_estudo}], proximo: null }. A consulta usa o índice (estudo_id, em decrescente) de firestore.indexes.json.
 */
export async function listarTrilha({ estudoId } = {}) {
  exigirId(estudoId);
  exigirEditor();
  const ano = new Date().getUTCFullYear();
  const entradas = [];
  for (const a of [ano, ano - 1]) {
    if (entradas.length >= TAMANHO_PAGINA) break;
    const snap = await getDocs(query(collection(banco(), 'auditoria', String(a), 'entradas'), where('estudo_id', '==', estudoId), orderBy('em', 'desc'), limit(TAMANHO_PAGINA - entradas.length)));
    for (const d of snap.docs) {
      const x = d.data({ serverTimestamps: 'estimate' });
      entradas.push({
        id: d.id, estudo_id: x.estudo_id, revisao: x.revisao ?? null, acao: x.acao, uid: x.uid, rotulo: null,
        em: x.em && typeof x.em.toDate === 'function' ? x.em.toDate() : null,
        impressao_digital: x.impressao_digital ?? null, impressao_digital_v1: x.impressao_digital_v1 ?? null, nome_estudo: x.nome_estudo,
        campos: Array.isArray(x.campos) ? x.campos.filter((c) => typeof c === 'string').slice(0, 12) : null,
      });
    }
  }
  const rotulos = new Map();
  for (const uid of new Set(entradas.map((e) => e.uid))) {
    try { rotulos.set(uid, (await lerMembro(uid))?.rotulo ?? null); } catch { rotulos.set(uid, null); }
  }
  for (const e of entradas) e.rotulo = rotulos.get(e.uid) ?? null;
  return { entradas, proximo: null };
}
