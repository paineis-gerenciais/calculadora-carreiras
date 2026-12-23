// Estado do estudo aberto, em memória (nada em armazenamento local). Liga as telas ao Firestore (dados/firestore.js,
// carregado sob demanda) e ao motor. Telas assinam as mudanças e leem daqui; só `editar` altera o estudo.
//
// Salvamento: cada edição valida o estudo (validarEstudo) e, se válido, agenda a gravação 2 s depois da última
// alteração (visão geral, seção 3.4). Estudo inválido não é gravado: a barra diz quantos problemas faltam corrigir.
// Concorrência: a revisão lida vai junto; outra aba que gravou antes faz a gravação ser recusada ("estudo alterado em outra aba").
import { classificarErro } from '../dados/erros.js';
import { impressaoDigital, impressaoDigitalV1, remontarEstudo, separarEstudo } from '../dados/estudo-io.js';
import { ID_RE, novoId } from '../dados/serializacao.js';
import { lerEstudo } from '../motor/formato.js';
import { validarEstudo } from '../motor/validacao.js';
import { validarEstudoNaTela } from './validacao-etapa3.js';
import { calcularNoWorker } from './calculo.js';
import { COLUNAS_JSON } from './importacao.js';
import { comInativos } from './inativos.js';
import { verificarLrf } from '../motor/lrf.js';
import { nomeUnico } from './modelo.js';
import { podeEditar } from './perfil.js';
import { camposAlterados, fotografia } from './trilha-campos.js';

const SEM_PERMISSAO = { ok: false, tipo: 'sem_permissao', mensagem: 'Seu perfil só permite consultar os estudos.' };

export const ATRASO_SALVAR_MS = 2000;

let carregarBanco = () => import('../dados/firestore.js');
let moduloBanco = null;
/** Para os testes: substitui o módulo do banco por um dublê. */
export function definirBanco(fabrica) { carregarBanco = fabrica; moduloBanco = null; }
const banco = async () => (moduloBanco ??= await carregarBanco());

export const estado = {
  lista: null,
  id: null,
  estudo: null,
  revisao: 0,
  partesAntigas: {},
  registroPartes: {},
  partesInativosAntigas: {},
  registroInativos: {},
  cabecalho: null,
  gravado: null, // cópia do estudo como foi aberto ou gravado pela última vez: base para a trilha dizer quais campos mudaram
  idsBaseAlterada: new Set(),
  idsInativosAlterados: new Set(),
  removidas: new Set(),
  edicao: 0,
  validacao: { ok: true, erros: [], avisos: [] },
  avisosAbertura: [],
  salvamento: { tipo: 'nenhum', hora: null, mensagem: '' },
  impressao: null,
  resultado: null,
  calculando: null,
  migracao: null, // estudo aberto que veio da v1: { impressaoV1 } até a próxima exportação JSON (ADR 0002, 2.3)
  sessao: null, // { estado: 'logado', perfil, rotulo } depois do login (acesso.js); null enquanto não se sabe
};

const ouvintes = new Set();
export function assinar(fn) { ouvintes.add(fn); return () => ouvintes.delete(fn); }
function notificar(tipo) { for (const f of [...ouvintes]) f(tipo); }

export const estudoAberto = () => estado.estudo !== null;
export const tipoDeDados = () => estado.estudo?.tipo_dados ?? null;
export const nomeDoEstudo = () => estado.estudo?.estudo.nome ?? null;
export const temAlteracaoNaoSalva = () => ['pendente', 'invalido', 'erro', 'conflito', 'salvando'].includes(estado.salvamento.tipo);

function definirSalvamento(tipo, mensagem = '') {
  estado.salvamento = { tipo, hora: tipo === 'salvo' ? new Date() : estado.salvamento.hora, mensagem };
  notificar('salvamento');
}

// ----------------------------------------------------------------------------- impressão digital (O3)

let tempoImpressao = null;
function agendarImpressao() {
  clearTimeout(tempoImpressao);
  tempoImpressao = setTimeout(async () => {
    const edicao = estado.edicao;
    const codigo = estado.estudo ? await impressaoDigital(estado.estudo) : null;
    if (edicao === estado.edicao) { estado.impressao = codigo; notificar('impressao'); }
  }, 150);
}

// ----------------------------------------------------------------------------- abrir, criar, fechar

function zerar() {
  clearTimeout(temporizador);
  Object.assign(estado, {
    id: null, estudo: null, revisao: 0, partesAntigas: {}, registroPartes: {}, partesInativosAntigas: {}, registroInativos: {}, cabecalho: null, gravado: null, idsBaseAlterada: new Set(), idsInativosAlterados: new Set(), removidas: new Set(),
    edicao: estado.edicao + 1, validacao: { ok: true, erros: [], avisos: [] }, avisosAbertura: [],
    salvamento: { tipo: 'nenhum', hora: null, mensagem: '' }, impressao: null, resultado: null, migracao: null,
  });
}

function instalar({ id, estudo, revisao, partesAntigas, registroPartes = {}, partesInativosAntigas = {}, registroInativos = {}, cabecalho = null, avisos = [], salvo = true, migracao = null }) {
  zerar();
  Object.assign(estado, { gravado: fotografia(estudo), id, estudo, revisao, partesAntigas, registroPartes, partesInativosAntigas, registroInativos, cabecalho, avisosAbertura: avisos, migracao });
  estado.validacao = validarEstudoNaTela(estudo);
  if (salvo) estado.salvamento = { tipo: 'salvo', hora: new Date(), mensagem: '' };
  agendarImpressao();
  notificar('estudo');
}

export function fechar() {
  zerar();
  notificar('estudo');
}

/** Lista todos os estudos (páginas de 50). Devolve { ok: true, estudos } | { ok: false, mensagem, tipo }. */
export async function carregarLista() {
  try {
    const b = await banco();
    const todos = [];
    let depois = null;
    do {
      const pagina = await b.listarEstudos({ depois });
      todos.push(...pagina.estudos);
      depois = pagina.proximo;
    } while (depois && todos.length < 1000);
    estado.lista = todos;
    return { ok: true, estudos: todos };
  } catch (e) {
    return { ok: false, ...erroDe(e, 'listar') };
  }
}

function erroDe(e, operacao) {
  if (e?.name === 'ErroAmbienteLocal') {
    return { tipo: 'sem_banco', mensagem: 'Este endereço local não está ligado a nenhum banco de dados. Abra o aplicativo com o parâmetro ?emulador=127.0.0.1:8081 (veja o CLAUDE.md do projeto).' };
  }
  if (e?.name === 'ErroSemConfiguracao') {
    return { tipo: 'sem_banco', mensagem: 'O banco de dados ainda não foi configurado nesta versão. Importar um arquivo JSON e calcular continuam funcionando sem o banco.' };
  }
  return classificarErro(e, operacao);
}

/** Lê um estudo do banco sem abri-lo na tela. Devolve { ok: true, estudo, cabecalho, avisos } ou { ok: false, ... }. */
async function lerDoBanco(id) {
  try {
    const b = await banco();
    const { cabecalho, definicao, partes, registro, partesInativos = {}, registroInativos = {} } = await b.abrirEstudo(id);
    const r = remontarEstudo({ definicao, partes, partesInativos });
    if (!r.ok) return { ok: false, tipo: 'invalido', erros: r.erros, mensagem: `O estudo não pôde ser aberto: ${r.erros[0].mensagem} Importe a última cópia JSON do estudo.` };
    if (r.estudo.tipo_dados !== cabecalho.tipo_dados) {
      return { ok: false, tipo: 'invalido', erros: [], mensagem: 'O estudo não pôde ser aberto: o tipo de dados do cabeçalho difere do conteúdo. Importe a última cópia JSON do estudo.' };
    }
    // Estudo gravado na v1: guarda a impressão digital v1 para a tela mostrar as duas (ADR 0002, 2.3).
    const migracao = r.migradoDe === 1 ? { impressaoV1: await impressaoDigitalV1(r.textoV1) } : null;
    return { ok: true, estudo: r.estudo, cabecalho, avisos: r.avisos, migracao, partesAntigas: cabecalho.resumo?.partes ?? {}, registroPartes: registro ?? {}, partesInativosAntigas: cabecalho.resumo?.partes_inativos ?? {}, registroInativos };
  } catch (e) {
    return { ok: false, ...erroDe(e, 'abrir') };
  }
}

export async function abrir(id) {
  const r = await lerDoBanco(id);
  if (!r.ok) return r;
  instalar({ id, estudo: r.estudo, revisao: r.cabecalho.revisao, partesAntigas: r.partesAntigas, registroPartes: r.registroPartes, partesInativosAntigas: r.partesInativosAntigas, registroInativos: r.registroInativos, cabecalho: r.cabecalho, avisos: r.avisos, migracao: r.migracao ?? null, salvo: !r.migracao }); // v1 ainda não gravada: sem "Salvo às…"
  return { ok: true };
}

/** Cria um estudo e o abre. `estudo` é um JSON v1 válido. Sem banco, o estudo fica só na memória desta aba. */
export async function criarEAbrir(estudo, { avisos = [], migracao = null } = {}) {
  if (!podeEditar()) return SEM_PERMISSAO;
  const id = novoId();
  const todos = new Set(estudo.carreiras.map((c) => c.id));
  const todosInativos = idsComBaseInativos(estudo);
  const sep = await separarEstudo(estudo, { idsBaseAlterada: todos, idsInativosAlterados: todosInativos, revisaoNova: 1 });
  try {
    const b = await banco();
    const r = await b.criarEstudo({ id, nome: estudo.estudo.nome, tipoDados: estudo.tipo_dados, definicaoTexto: sep.definicaoTexto, contagens: sep.contagens, bases: sep.bases, basesInativos: sep.basesInativos, impressaoDigital: await impressaoDigital(estudo) });
    instalar({ id, estudo, revisao: r.revisao, partesAntigas: r.resumo.partes, registroPartes: sep.registro, partesInativosAntigas: r.resumo.partes_inativos ?? {}, registroInativos: sep.registroInativos, avisos, migracao });
    estado.lista = null;
    return { ok: true, id, gravado: true };
  } catch (e) {
    const info = erroDe(e, 'criar');
    instalar({ id: null, estudo, revisao: 0, partesAntigas: {}, avisos, salvo: false, migracao });
    estado.idsBaseAlterada = todos;
    estado.idsInativosAlterados = todosInativos;
    definirSalvamento('erro', info.mensagem);
    return { ok: true, id: null, gravado: false, mensagem: info.mensagem };
  }
}

/** Importa o texto de um JSON v1 como estudo novo, com o nome dado. Recusa tudo ou nada (CA-26). */
export async function importarJson(texto, { nome = null } = {}) {
  if (!podeEditar()) return SEM_PERMISSAO;
  const r = lerEstudo(texto);
  if (!r.ok) return { ok: false, tipo: 'invalido', erros: r.erros };
  const estudo = r.estudo;
  const nomes = (estado.lista ?? []).map((e) => e.nome);
  const final = nome ?? estudo.estudo.nome;
  if (nomes.includes(final)) return { ok: false, tipo: 'nome_existe', nomeSugerido: nomeUnico(final, nomes), avisos: r.avisos };
  estudo.estudo.nome = final;
  estudo.exportado_em = new Date().toISOString();
  // A confirmação das datas é do usuário, no app (revisão de segurança A8-1): um arquivo importado nunca chega já confirmado
  const avisosImportacao = [...r.avisos];
  if (estudo.estudo.calendario?.confirmado_em) {
    estudo.estudo.calendario.confirmado_em = null;
    avisosImportacao.push({ codigo: 'CALENDARIO_CONFIRMACAO_DESFEITA', mensagem: 'A confirmação das datas do calendário foi desfeita na importação: confirme as datas de novo em Configurações.', caminho: 'estudo.calendario.confirmado_em' });
  }
  // JSON da v1 importado: mostra as duas impressões digitais até a próxima exportação (ADR 0002, 2.3)
  const migracao = r.migradoDe === 1 ? { impressaoV1: await impressaoDigitalV1(r.textoV1) } : null;
  const aberto = await criarEAbrir(estudo, { avisos: avisosImportacao, migracao });
  return { ...aberto, avisos: avisosImportacao };
}

/** Duplica um estudo do banco: cópia com novo id e nome "X (cópia)". O original não muda. */
export async function duplicarEstudo(id) {
  if (!podeEditar()) return SEM_PERMISSAO;
  const r = await lerDoBanco(id);
  if (!r.ok) return r;
  const nomes = (estado.lista ?? []).map((e) => e.nome);
  const nome = nomeUnico(`${r.estudo.estudo.nome} (cópia)`, nomes);
  const estudo = r.estudo;
  estudo.estudo.nome = nome;
  estudo.exportado_em = new Date().toISOString();
  const ids = new Set(estudo.carreiras.map((c) => c.id));
  const sep = await separarEstudo(estudo, { idsBaseAlterada: ids, idsInativosAlterados: idsComBaseInativos(estudo), revisaoNova: 1 });
  try {
    const b = await banco();
    const novo = novoId();
    await b.criarEstudo({ id: novo, nome, tipoDados: estudo.tipo_dados, definicaoTexto: sep.definicaoTexto, contagens: sep.contagens, bases: sep.bases, basesInativos: sep.basesInativos, impressaoDigital: await impressaoDigital(estudo) });
    estado.lista = null;
    return { ok: true, id: novo, nome };
  } catch (e) {
    return { ok: false, ...erroDe(e, 'criar') };
  }
}

export async function excluirEstudoPorId(id) {
  if (!podeEditar()) return SEM_PERMISSAO;
  try {
    const b = await banco();
    await b.excluirEstudo(id);
    if (estado.id === id) fechar();
    estado.lista = null;
    return { ok: true };
  } catch (e) {
    return { ok: false, ...erroDe(e, 'excluir') };
  }
}

/** Carreiras do estudo que têm base de inativos (as partes são gravadas por elas). */
const idsComBaseInativos = (estudo) => new Set(estudo.carreiras.filter((c) => c.base_inativos).map((c) => c.id));

// ----------------------------------------------------------------------------- edição e gravação

let temporizador = null;
let salvando = false;
let repetir = false;

/** Aplica `fn(estudo)` ao estudo aberto, revalida e agenda a gravação. Devolve o resultado da validação. */
export function editar(fn, { removerCarreira = null, baseAlterada = null, inativosAlterada = null } = {}) {
  if (!estado.estudo) throw new Error('nenhum estudo aberto');
  if (!podeEditar()) return estado.validacao; // Leitor: nada muda (a tela já não mostra controles de edição)
  fn(estado.estudo);
  if (removerCarreira) {
    estado.idsBaseAlterada.delete(removerCarreira);
    estado.idsInativosAlterados.delete(removerCarreira);
    if (ID_RE.test(removerCarreira) && (estado.partesAntigas[removerCarreira] || estado.partesInativosAntigas[removerCarreira])) estado.removidas.add(removerCarreira); // com partes de ativos ou só de inativos (A7-1)
  }
  if (baseAlterada) estado.idsBaseAlterada.add(baseAlterada);
  if (inativosAlterada) estado.idsInativosAlterados.add(inativosAlterada);
  estado.edicao++;
  estado.validacao = validarEstudoNaTela(estado.estudo);
  agendarImpressao();
  if (estado.validacao.ok) {
    if (estado.salvamento.tipo !== 'conflito') {
      definirSalvamento('pendente');
      clearTimeout(temporizador);
      temporizador = setTimeout(() => { salvarAgora(); }, ATRASO_SALVAR_MS);
    }
  } else {
    clearTimeout(temporizador);
    definirSalvamento('invalido', `${estado.validacao.erros.length} ${estado.validacao.erros.length === 1 ? 'problema' : 'problemas'}`);
  }
  notificar('estudo');
  return estado.validacao;
}

export let TEMPO_LIMITE_GRAVACAO_MS = 15000;
/** Para os testes: reduz o tempo de espera da gravação. */
export function definirTempoLimite(ms) { TEMPO_LIMITE_GRAVACAO_MS = ms; }

/**
 * Grava já. Devolve true se gravou. O SDK do Firestore guarda a gravação e espera a rede voltar em vez de falhar; por isso,
 * sem resposta em TEMPO_LIMITE_GRAVACAO_MS o estado vira "Sem conexão: não salvo" e a gravação segue pendente no SDK
 * (quando terminar, o estado volta a "salvo" e a revisão é atualizada).
 */
export async function salvarAgora() {
  clearTimeout(temporizador);
  if (!estado.estudo) return false;
  if (!estado.validacao.ok) { definirSalvamento('invalido', `${estado.validacao.erros.length} problemas`); return false; }
  if (estado.salvamento.tipo === 'conflito') return false;
  if (salvando) { repetir = true; return false; }
  salvando = true;
  definirSalvamento('salvando');
  const edicao = estado.edicao;
  let liberar = true;
  try {
    const b = await banco();
    const idsBase = new Set(estado.idsBaseAlterada);
    const idsInat = new Set([...estado.idsInativosAlterados].filter((i) => estado.estudo.carreiras.some((c) => c.id === i && c.base_inativos)));
    const partesInat = estado.partesInativosAntigas; // a carreira que perde a base sai pelo `removerInativos` da separação (as partes do banco são apagadas)
    const removidas = [...estado.removidas];
    const criando = estado.id === null;
    const sep = await separarEstudo(estado.estudo, { partesAntigas: estado.partesAntigas, registroAntigo: estado.registroPartes, idsBaseAlterada: idsBase, partesInativosAntigas: partesInat, registroInativosAntigo: estado.registroInativos, idsInativosAlterados: idsInat, revisaoNova: estado.revisao + 1 });
    const comum = {
      nome: estado.estudo.estudo.nome, tipoDados: estado.estudo.tipo_dados, definicaoTexto: sep.definicaoTexto, contagens: sep.contagens,
    };
    const novoIdEstudo = criando ? novoId() : null;
    // Trilha (ADR 0002, 3.5): a impressão digital do que vai ser gravado e, sobre estudo da v1, a da v1 e a versão anterior do cabeçalho.
    const digital = await impressaoDigital(estado.estudo);
    const fotoAgora = fotografia(estado.estudo);
    const campos = criando ? null : camposAlterados(estado.gravado, fotoAgora);
    const trilha = { campos, impressaoDigital: digital, impressaoDigitalV1: estado.migracao?.impressaoV1 ?? null, versaoAnterior: estado.cabecalho?.versao_formato === 1 ? 1 : estado.cabecalho?.versao_formato === 2 ? 2 : undefined };
    const soBase = !criando && (idsBase.size > 0 || idsInat.size > 0 || sep.removerInativos.length > 0) && removidas.length === 0 && typeof b.importarBase === 'function';
    const acaoBase = idsBase.size === 0 && (idsInat.size > 0 || sep.removerInativos.length > 0) ? 'importar_inativos' : 'importar_base';
    const operacao = criando
      ? b.criarEstudo({ id: novoIdEstudo, ...comum, bases: sep.bases, basesInativos: sep.basesInativos, removerInativos: sep.removerInativos, impressaoDigital: digital })
      : soBase
        ? b.importarBase({ id: estado.id, revisao: estado.revisao, ...comum, partesAntigas: estado.partesAntigas, partesInativosAntigas: partesInat, bases: sep.bases, basesInativos: sep.basesInativos, removerInativos: sep.removerInativos, acao: acaoBase, ...trilha })
        : b.salvarEdicao({ id: estado.id, revisao: estado.revisao, ...comum, partesAntigas: estado.partesAntigas, partesInativosAntigas: partesInat, removerCarreiras: removidas, bases: sep.bases, basesInativos: sep.basesInativos, removerInativos: sep.removerInativos, ...trilha });
    const concluir = (r) => {
      if (criando) estado.id = novoIdEstudo;
      estado.revisao = r.revisao;
      estado.gravado = fotoAgora;
      if (estado.cabecalho) estado.cabecalho = { ...estado.cabecalho, versao_formato: 2 }; // depois da gravação o cabeçalho está na v2
      estado.partesAntigas = r.resumo.partes;
      estado.registroPartes = sep.registro;
      estado.partesInativosAntigas = r.resumo.partes_inativos ?? {};
      estado.registroInativos = sep.registroInativos;
      for (const i of idsBase) estado.idsBaseAlterada.delete(i);
      for (const i of idsInat) estado.idsInativosAlterados.delete(i);
      for (const i of removidas) estado.removidas.delete(i);
      estado.lista = null;
    };
    let tempo;
    const limite = new Promise((ok) => { tempo = setTimeout(() => ok(null), TEMPO_LIMITE_GRAVACAO_MS); });
    const r = await Promise.race([operacao, limite]);
    clearTimeout(tempo);
    if (r === null) {
      liberar = false;
      const info = classificarErro({ code: 'unavailable' }, 'salvar');
      definirSalvamento('erro', `${info.mensagem} As alterações serão gravadas quando a conexão voltar: não feche esta aba.`);
      operacao.then((res) => {
        concluir(res);
        definirSalvamento(estado.edicao === edicao ? 'salvo' : 'pendente');
      }, (e) => {
        const i2 = erroDe(e, 'salvar');
        definirSalvamento(i2.tipo === 'conflito' ? 'conflito' : 'erro', i2.mensagem);
      }).finally(() => { salvando = false; });
      return false;
    }
    concluir(r);
    if (estado.edicao === edicao && !repetir) definirSalvamento('salvo');
    else { repetir = false; definirSalvamento('pendente'); temporizador = setTimeout(() => { salvarAgora(); }, 300); }
    return true;
  } catch (e) {
    const info = erroDe(e, 'salvar');
    definirSalvamento(info.tipo === 'conflito' ? 'conflito' : 'erro', info.mensagem);
    return false;
  } finally {
    if (liberar) salvando = false;
  }
}

/**
 * Troca a base de uma carreira e grava na hora (importação). Devolve { ok: true } ou { ok: false, mensagem }.
 * `linhas`: linhas do JSON v1 (colunas de COLUNAS_JSON, mais as `colunas` extras dos mecanismos da etapa 2, se houver).
 */
export async function gravarBase(carreiraId, linhas, colunas = COLUNAS_JSON) {
  if (!podeEditar()) return SEM_PERMISSAO;
  const validacao = editar((e) => {
    const c = e.carreiras.find((x) => x.id === carreiraId);
    c.base = { colunas: colunas.slice(), linhas };
  }, { baseAlterada: carreiraId });
  if (!validacao.ok) return { ok: false, mensagem: `A base não é compatível com a carreira: ${validacao.erros[0].mensagem}` };
  const gravou = await salvarAgora();
  if (!gravou && estado.salvamento.tipo !== 'salvo') return { ok: false, mensagem: estado.salvamento.mensagem || 'Não foi possível gravar a base.' };
  return { ok: true };
}

/**
 * Troca a base de inativos e pensionistas de uma carreira (`base` = `{ colunas, linhas }` do JSON; `null` remove) e grava na hora.
 * Devolve { ok: true } ou { ok: false, mensagem }.
 */
export async function gravarBaseInativos(carreiraId, base) {
  if (!podeEditar()) return SEM_PERMISSAO;
  const validacao = editar((e) => {
    const c = e.carreiras.find((x) => x.id === carreiraId);
    if (base) c.base_inativos = { colunas: base.colunas.slice(), linhas: base.linhas };
    else delete c.base_inativos;
  }, { inativosAlterada: base ? carreiraId : null });
  if (!validacao.ok) return { ok: false, mensagem: `A base de inativos não é compatível com a carreira: ${validacao.erros[0].mensagem}` };
  const gravou = await salvarAgora();
  if (!gravou && estado.salvamento.tipo !== 'salvo') return { ok: false, mensagem: estado.salvamento.mensagem || 'Não foi possível gravar a base de inativos.' };
  return { ok: true };
}

/** Lê um estudo salvo no banco sem abri-lo na tela (exportação a partir da lista). { ok: true, estudo } | { ok: false, mensagem }. */
export async function lerEstudoSalvo(id) {
  const r = await lerDoBanco(id);
  return r.ok ? { ok: true, estudo: r.estudo } : { ok: false, mensagem: r.mensagem };
}

/** Grava `ultima_exportacao_json` no cabeçalho (RG-14: só esse campo, revisão inalterada). Devolve true se gravou. */
export async function marcarExportado(id) {
  if (!id || !podeEditar()) return false;
  try {
    const b = await banco();
    await b.marcarExportacao(id);
    estado.lista = null;
    if (id === estado.id && estado.migracao) { estado.migracao = null; notificar('impressao'); } // a cópia JSON nova vale como a do estudo atual
    return true;
  } catch {
    return false;
  }
}

// ----------------------------------------------------------------------------- cálculo

/**
 * Resultado do motor para o estudo aberto, calculado no worker. Reaproveita o último se o estudo não mudou.
 * Rejeita com { erros } (lista do motor) ou { cancelado: true }.
 */
export async function calcular({ forcar = false } = {}) {
  const atual = resultadoAtual();
  if (atual && !atual.desatualizado && !forcar) return atual.dados;
  if (estado.calculando) return estado.calculando.promessa;
  const pre = validarEstudo(estado.estudo, { paraCalculo: true });
  if (!pre.ok) throw { erros: pre.erros };
  const edicao = estado.edicao;
  const { promessa, cancelar } = calcularNoWorker(estado.estudo, {}, (p) => {
    if (estado.calculando) { estado.calculando.progresso = p; notificar('calculo'); }
  });
  const final = promessa.then((dados) => {
    const comTotais = comInativos(dados);
    estado.resultado = { dados: comTotais, edicao };
    return comTotais;
  }).finally(() => { estado.calculando = null; notificar('resultado'); });
  estado.calculando = { promessa: final, cancelar, progresso: null, edicao };
  notificar('calculo');
  return final;
}

export function cancelarCalculo() {
  estado.calculando?.cancelar();
}

/** { dados, desatualizado } ou null se nunca calculou neste estudo. */
export function resultadoAtual() {
  if (!estado.resultado) return null;
  return { dados: estado.resultado.dados, desatualizado: estado.resultado.edicao !== estado.edicao };
}

/**
 * Troca a base de comparação da LRF (`lrf.pacote`: id de pacote ou null = primeira proposta de cada carreira; regras 21.7). Grava no estudo e,
 * se o resultado em memória estava em dia, só refaz a LRF e o calendário sobre ele (`verificarLrf`), sem recalcular o estudo; o resultado
 * continua valendo para a edição nova. Sem resultado em dia, ele só fica desatualizado, como em qualquer edição.
 */
export function trocarBaseLrf(pacoteId) {
  const emDia = estado.resultado && estado.resultado.edicao === estado.edicao;
  const v = editar((e) => { if (!e.estudo.lrf) return; if (pacoteId) e.estudo.lrf.pacote = pacoteId; else delete e.estudo.lrf.pacote; });
  if (emDia && v.ok) {
    const dados = estado.resultado.dados;
    const novo = verificarLrf(estado.estudo, dados.bruto ?? dados);
    for (const alvo of dados.bruto && dados.bruto !== dados ? [dados, dados.bruto] : [dados]) { delete alvo.lrf; delete alvo.calendario; Object.assign(alvo, novo); }
    estado.resultado.edicao = estado.edicao;
  }
  return v;
}
