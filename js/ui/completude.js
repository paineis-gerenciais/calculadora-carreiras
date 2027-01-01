// Estado de completude das seções da tela Carreiras e dos pré-requisitos da tela Base (redesign, parte 2). Funções puras, sem DOM:
// leem o estudo e a lista de erros do motor (estado.validacao.erros) e dizem, por seção, "Pronto", "Falta", "Opcional" ou
// "N problemas". As mensagens vêm do motor; aqui só se decide a que seção cada erro pertence.
import { cargasDaCarreira, tabelasDaVersaoUi } from './modelo.js';
import { PREFIXO_MESES_CUMPRIDOS, usaAposentadoria, usaCoortes, usaMovimentacao, usaSaltos } from './importacao.js';

export const SECOES = [
  { id: 'estrutura', titulo: '1. Estrutura' },
  { id: 'tabela', titulo: '2. Tabela de vencimentos' },
  { id: 'trilhas', titulo: '3. Trilhas e estágio' },
  { id: 'parcelas', titulo: '4. Parcelas' },
  { id: 'versoes', titulo: '5. Versões' },
  { id: 'revisao', titulo: '6. Revisão geral' },
  { id: 'vpni', titulo: '7. Vantagem pessoal (VPNI)' },
  { id: 'suspensoes', titulo: '8. Suspensões da contagem' },
  { id: 'eventos', titulo: '9. Eventos do cenário' },
  { id: 'cargos', titulo: '10. Cargos e posição de ingresso' },
  { id: 'movimentacao', titulo: '11. Quem entra e quem sai' },
];

/** Seção da tela Carreiras a que pertence um caminho de erro do motor, ou null se não for dela (ex.: a base). */
export function secaoDoCaminho(caminho) {
  if (/^estudo\.revisoes_gerais/.test(caminho)) return 'revisao';
  if (/^estudo\.inativos\.indice_sem_paridade/.test(caminho)) return 'movimentacao';
  const m = /^carreiras\[(\d+)\](?:\.cenarios\[(\d+)\])?(.*)$/.exec(caminho);
  if (!m) return null;
  const resto = m[3];
  if (/^\.suspensoes/.test(resto)) return 'suspensoes';
  if (/^\.movimentacao/.test(resto)) return 'movimentacao';
  if (/\.regras\.vpni/.test(resto)) return 'vpni';
  if (/\.regras\.eventos/.test(resto)) return 'eventos';
  if (/\.regras\.cargos/.test(resto)) return 'cargos';
  if (/^\.base(\.|\[|$)/.test(resto)) return null;
  if (/\.regras\.versoes\[\d+\]\.(valores|gerador|tabelas|modo|carga_horaria)/.test(resto)) return 'tabela';
  if (/\.regras\.versoes/.test(resto)) return 'versoes';
  if (/\.regras\.(trilhas|nao_acumulacao|estagio)/.test(resto)) return 'trilhas';
  if (/\.regras\.parcelas/.test(resto)) return 'parcelas';
  return 'estrutura';
}

/** Carreira e cenário a que pertence um caminho: { a, b } (b = 0 para erro da carreira, sem cenário). */
export function alvoDoCaminho(caminho) {
  const m = /^carreiras\[(\d+)\](?:\.cenarios\[(\d+)\])?/.exec(caminho);
  return m ? { a: Number(m[1]), b: m[2] === undefined ? null : Number(m[2]) } : null;
}

const PLURAL = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;

/** Valor-base de modelo (R$ 1.000,00) ainda não trocado pela tabela da lei. */
export function ehValorDeExemplo(regras) {
  return regras.versoes.some((v) => tabelasDaVersaoUi(v).some((t) => t.modo === 'gerador' && t.gerador?.valor_base === '1000.00'));
}

/**
 * Estado de cada seção da carreira `a`, cenário `b`. Retorna { [id]: { estado, texto, erros } } com `estado` em
 * 'pronto' | 'falta' | 'opcional' | 'erro'. Erros de outros cenários da mesma carreira contam só para a seção da carreira.
 */
export function estadoDasSecoes(estudo, a, b, erros) {
  const carr = estudo.carreiras[a];
  const cen = carr.cenarios[b];
  const contagem = Object.fromEntries(SECOES.map((s) => [s.id, 0]));
  for (const e of erros) {
    const alvo = alvoDoCaminho(e.caminho ?? '');
    const sec = secaoDoCaminho(e.caminho ?? '');
    if (!sec) continue;
    if (e.caminho.startsWith('estudo.')) { contagem[sec]++; continue; }
    if (!alvo || alvo.a !== a) continue;
    if (alvo.b !== null && alvo.b !== b) continue;
    contagem[sec]++;
  }
  const r = cen.regras;
  const saida = {};
  for (const s of SECOES) {
    const n = contagem[s.id];
    if (n > 0) { saida[s.id] = { estado: 'erro', texto: PLURAL(n, 'problema', 'problemas'), erros: n }; continue; }
    let estado = 'pronto';
    let texto = 'Pronto';
    if (s.id === 'tabela' && ehValorDeExemplo(r)) { estado = 'falta'; texto = 'Falta'; }
    if (s.id === 'trilhas' && r.trilhas.length === 0) { estado = 'falta'; texto = 'Falta'; }
    if (s.id === 'parcelas' && r.parcelas.length === 0) { estado = 'opcional'; texto = 'Opcional'; }
    if (s.id === 'revisao' && estudo.estudo.revisoes_gerais.length === 0) { estado = 'opcional'; texto = 'Opcional'; }
    if (s.id === 'vpni' && !r.vpni) { estado = 'opcional'; texto = 'Opcional'; }
    if (s.id === 'suspensoes' && !(carr.suspensoes ?? []).length) { estado = 'opcional'; texto = 'Opcional'; }
    if (s.id === 'eventos' && !(r.eventos ?? []).length) { estado = 'opcional'; texto = 'Opcional'; }
    if (s.id === 'cargos' && !(r.cargos ?? []).length) { estado = 'opcional'; texto = 'Opcional'; }
    if (s.id === 'movimentacao' && !usaMovimentacao(carr)) { estado = 'opcional'; texto = 'Opcional'; }
    saida[s.id] = { estado, texto, erros: 0 };
  }
  return saida;
}

const ROTULO_ERRO = { proposta: 'Vigência e enquadramento', base: 'Base de servidores' };

/**
 * O que falta para o estudo ficar completo (CA-4; especificação v2.1, 3.3): fonte única do Painel, de Carreiras, da Base e do
 * menu. Por carreira, os itens "Falta" do cenário atual (tabela, trilhas, base) e os de cada proposta (tabela, trilhas, com o
 * nome dela), pelo mesmo critério das seções de Carreiras; depois, os erros de validação juntados por seção. Cada item: { tipo: 'tabela'|'trilhas'|'base'|'erro', a, b (índices; null se não for de uma carreira), secao, titulo,
 * texto, problemas, precisaReimportar, erro }. Com 2 ou mais carreiras, o título leva o nome dela.
 */
export function faltasDoEstudo(estudo, erros) {
  const varias = estudo.carreiras.length > 1;
  const comNome = (titulo, a) => (varias && a !== null ? `${titulo}: ${estudo.carreiras[a].nome}` : titulo);
  const itens = [];
  estudo.carreiras.forEach((carr, a) => {
    const atual = Math.max(0, carr.cenarios.findIndex((c) => c.papel === 'atual'));
    const item = (tipo, b, secao, titulo, texto) => itens.push({ tipo, a, b, secao, titulo: comNome(titulo, a), texto, problemas: 0 });
    const regrasQueFaltam = (b) => {
      const est = estadoDasSecoes(estudo, a, b, erros);
      const nome = b === atual ? null : carr.cenarios[b].nome;
      const titulo = (t) => (nome ? `${t} (${nome})` : t);
      const texto = (t) => (nome ? `Na ${nome}: ${t[0].toLowerCase()}${t.slice(1)}` : t);
      if (est.tabela.estado === 'falta') item('tabela', b, 'tabela', titulo('Tabela de vencimentos'), texto('A tabela ainda tem o valor-base de exemplo (R$ 1.000,00). Troque pelos valores da lei.'));
      if (est.trilhas.estado === 'falta') item('trilhas', b, 'trilhas', titulo('Trilhas'), texto('Nenhuma trilha ligada. Ligue Progressão, Promoção ou as duas.'));
    };
    regrasQueFaltam(atual);
    if (!carr.base.linhas.length) item('base', atual, null, 'Base de servidores', `Falta importar a planilha de ${carr.nome}.`);
    carr.cenarios.forEach((c, b) => { if (c.papel === 'proposta') regrasQueFaltam(b); });
  });
  const grupos = new Map();
  for (const e of erros) {
    const caminho = e.caminho ?? '';
    const alvo = alvoDoCaminho(caminho);
    // vigência e enquadramento são editados no cartão da proposta, que vem antes das seções
    const noCartao = /\.cenarios\[\d+\]\.(inicio_vigencia|enquadramento|inativos_acompanham)/.test(caminho);
    const secao = noCartao ? 'proposta' : secaoDoCaminho(caminho) ?? (/\.base(\.|\[|$)/.test(caminho) ? 'base' : 'outro');
    const a = alvo && estudo.carreiras[alvo.a] ? alvo.a : null;
    const b = a === null ? null : (alvo.b ?? Math.max(0, estudo.carreiras[a].cenarios.findIndex((c) => c.papel === 'atual')));
    const chave = `${a}|${b}|${secao}`;
    if (!grupos.has(chave)) grupos.set(chave, { a, b, secao, erros: [] });
    grupos.get(chave).erros.push(e);
  }
  for (const g of grupos.values()) {
    const proposta = g.a !== null && estudo.carreiras[g.a].cenarios[g.b]?.papel === 'proposta' ? estudo.carreiras[g.a].cenarios[g.b].nome : null;
    const secao = ROTULO_ERRO[g.secao] ?? SECOES.find((s) => s.id === g.secao)?.titulo.replace(/^\d+\.\s*/, '') ?? 'Problema no estudo';
    itens.push({
      tipo: 'erro', a: g.a, b: g.b, secao: g.secao, titulo: comNome(proposta ? `${secao} (${proposta})` : secao, g.a),
      texto: g.erros[0].mensagem, problemas: g.erros.length, erro: g.erros[0],
    });
  }
  return itens;
}

/** Marcas de "Falta" do menu (Carreiras e Base de servidores), pela mesma lista. */
export function marcasDeFalta(estudo, erros) {
  const itens = faltasDoEstudo(estudo, erros);
  const daBase = (i) => i.tipo === 'base' || i.secao === 'base';
  return { carreiras: itens.some((i) => !daBase(i)), base: itens.some(daBase) };
}

/** Descrição curta de cada seção, para a lista de pré-requisitos da Base (o que a planilha precisa trazer). */
export function prerequisitosDaBase(estudo, a, erros) {
  const carr = estudo.carreiras[a];
  const atual = carr.cenarios.find((c) => c.papel === 'atual');
  const b = carr.cenarios.indexOf(atual);
  const est = estadoDasSecoes(estudo, a, b, erros);
  const r = atual.regras;
  const cargas = cargasDaCarreira(carr);
  const [e1, e2] = r.eixos;
  const itens = [];
  itens.push({
    id: 'estrutura', titulo: 'Estrutura e tabela', secao: 'tabela',
    estado: est.estrutura.estado === 'erro' || est.tabela.estado === 'erro' ? 'erro' : est.tabela.estado === 'falta' ? 'falta' : 'pronto',
    texto: `${e1.rotulos.length} ${e1.nome.toLowerCase()}(s) × ${e2.rotulos.length} ${e2.nome.toLowerCase()}(s). A planilha precisa trazer ${e1.nome.toLowerCase()} e ${e2.nome.toLowerCase()} de cada linha.`,
    aviso: est.tabela.estado === 'falta' ? 'A tabela ainda tem o valor-base de exemplo (R$ 1.000,00): troque pelos valores da lei antes de calcular.' : null,
    bloqueia: est.estrutura.estado === 'erro' || est.tabela.estado === 'erro',
  });
  if (cargas.length) {
    itens.push({
      id: 'cargas', titulo: 'Cargas horárias', secao: 'estrutura', estado: est.estrutura.estado === 'erro' ? 'erro' : 'pronto',
      texto: `Cargas de ${cargas.join(', ')} h por semana. A planilha precisa trazer a coluna carga_horaria em cada linha.`,
      bloqueia: est.estrutura.estado === 'erro',
    });
  }
  const trilhas = r.trilhas;
  itens.push({
    id: 'trilhas', titulo: 'Trilhas', secao: 'trilhas',
    estado: est.trilhas.estado === 'erro' ? 'erro' : trilhas.length ? 'pronto' : 'falta',
    texto: trilhas.length
      ? `${trilhas.map((t) => (t.eixo === 1 ? 'Promoção' : 'Progressão')).join(' e ')} ligada${trilhas.length > 1 ? 's' : ''}. A planilha precisa trazer os meses já cumpridos de cada trilha.`
      : 'Nenhuma trilha ligada. Sem isso a planilha não pode ser conferida.',
    bloqueia: est.trilhas.estado === 'erro' || trilhas.length === 0,
  });
  if (r.estagio) {
    itens.push({
      id: 'estagio', titulo: 'Estágio probatório', secao: 'trilhas', estado: est.trilhas.estado === 'erro' ? 'erro' : 'pronto',
      texto: `Estágio de ${r.estagio.duracao_meses} meses. A coluna meses_estagio_cumpridos é opcional: vazia = estágio já concluído.`,
      bloqueia: est.trilhas.estado === 'erro',
    });
  }
  const comTopo = trilhas.find((t) => t.apos_topo);
  if (comTopo) {
    itens.push({
      id: 'topo', titulo: 'Ganho depois do topo', secao: 'trilhas', estado: est.trilhas.estado === 'erro' ? 'erro' : 'pronto',
      texto: 'As colunas ganhos_topo_recebidos e meses_topo_cumpridos são opcionais e valem só para quem já está no topo.',
      bloqueia: est.trilhas.estado === 'erro',
    });
  }
  const primeiros = trilhas.filter((t) => typeof t.primeiro_intersticio_meses === 'number');
  if (primeiros.length) {
    itens.push({
      id: 'primeiro', titulo: 'Primeiro interstício', secao: 'trilhas', estado: est.trilhas.estado === 'erro' ? 'erro' : 'pronto',
      texto: `A planilha pode trazer ${primeiros.map((t) => `primeiro_ciclo_${t.id}`).join(' e ')} (sim ou não; vazio = não).`,
      bloqueia: est.trilhas.estado === 'erro',
    });
  }
  const temTit = r.parcelas.some((p) => p.tipo === 'titulacao');
  const temTempo = r.parcelas.some((p) => p.tipo === 'tempo');
  itens.push({
    id: 'parcelas', titulo: 'Parcelas', secao: 'parcelas',
    estado: est.parcelas.estado === 'erro' ? 'erro' : r.parcelas.length ? 'pronto' : 'opcional',
    texto: !r.parcelas.length ? 'Nenhuma parcela cadastrada (é opcional).'
      : !temTit && !temTempo ? 'Só o adicional por faixas de avaliações: veja o item abaixo para a coluna da planilha.'
        : `${[temTit ? 'Titulação' : null, temTempo ? 'Tempo de serviço' : null].filter(Boolean).join(' e ')}. A planilha precisa trazer ${[temTit ? 'o código de titulação' : null, temTempo ? 'o tempo de serviço em meses' : null].filter(Boolean).join(' e ')}.`,
    bloqueia: est.parcelas.estado === 'erro',
  });
  if (r.parcelas.some((p) => p.tipo === 'faixas_avaliacoes')) {
    itens.push({
      id: 'ade', titulo: 'Adicional por faixas de avaliações', secao: 'parcelas', estado: est.parcelas.estado === 'erro' ? 'erro' : 'pronto',
      texto: 'A coluna avaliacoes_acumuladas traz as avaliações satisfatórias de cada grupo; vazia = o grupo não é elegível e o adicional vale 0.',
      bloqueia: est.parcelas.estado === 'erro',
    });
  }
  if (r.vpni) {
    itens.push({
      id: 'vpni', titulo: 'VPNI', secao: 'vpni', estado: est.vpni.estado === 'erro' ? 'erro' : 'pronto',
      texto: 'A coluna valor_vpni traz o valor em reais por servidor na posição da base; vazia = sem VPNI.',
      bloqueia: est.vpni.estado === 'erro',
    });
  }
  if (usaSaltos(carr)) {
    itens.push({
      id: 'saltos', titulo: 'Saltos por tempo no enquadramento', secao: 'estrutura', estado: est.estrutura.estado === 'erro' ? 'erro' : 'pronto',
      texto: 'A planilha precisa trazer ao menos uma destas colunas: tempo_cargo_meses (meses no cargo) ou tempo_servico_meses (tempo de serviço). Sem tempo_cargo_meses, ou com a célula vazia, os saltos usam o tempo de serviço e a tela avisa, porque a lei fala em tempo no cargo. Sem nenhuma das duas, o cálculo recusa a base.',
      bloqueia: est.estrutura.estado === 'erro',
    });
  }
  if ((r.cargos ?? []).length) {
    itens.push({
      id: 'cargos', titulo: 'Cargos', secao: 'cargos', estado: est.cargos.estado === 'erro' ? 'erro' : 'pronto',
      texto: `${r.cargos.length} cargo${r.cargos.length === 1 ? '' : 's'} cadastrado${r.cargos.length === 1 ? '' : 's'}. A coluna cargo traz o código do cargo; as colunas de posição continuam na planilha, mas podem ficar em branco nas linhas com cargo: o cálculo usa a posição de ingresso do cargo no cenário atual.`,
      bloqueia: est.cargos.estado === 'erro',
    });
  }
  if (usaCoortes(carr)) {
    itens.push({
      id: 'coortes', titulo: 'Coortes', secao: 'movimentacao', estado: est.movimentacao.estado === 'erro' ? 'erro' : 'pronto',
      texto: `${carr.movimentacao.coortes.length} coorte${carr.movimentacao.coortes.length === 1 ? '' : 's'} cadastrada${carr.movimentacao.coortes.length === 1 ? '' : 's'}. A coluna coorte é obrigatória e traz o código do grupo por data de ingresso; a planilha não traz a data.`,
      bloqueia: est.movimentacao.estado === 'erro',
    });
  }
  if (usaAposentadoria(carr)) {
    itens.push({
      id: 'aposentadoria', titulo: 'Aposentadoria por regra', secao: 'movimentacao', estado: est.movimentacao.estado === 'erro' ? 'erro' : 'pronto',
      texto: 'A coluna meses_ate_aposentadoria é opcional: uma contagem de meses (0 a 720) calculada pelo RH, sem datas. 0 = já cumpriu a regra; vazia = não se aposenta no horizonte.',
      bloqueia: est.movimentacao.estado === 'erro',
    });
  }
  // O que falta numa proposta não impede importar a base (não bloqueia), mas a Base diz o mesmo que o Painel e o menu.
  const propostas = faltasDoEstudo(estudo, erros).filter((f) => f.a === a && f.b !== b && (f.tipo === 'tabela' || f.tipo === 'trilhas'));
  for (const f of propostas) {
    const it = itens.find((x) => x.id === (f.tipo === 'tabela' ? 'estrutura' : 'trilhas'));
    if (it.estado === 'erro') continue;
    if (it.estado === 'pronto') { it.estado = 'falta'; it.destino = { b: f.b, secao: f.secao }; }
    it.aviso = [it.aviso, f.texto].filter(Boolean).join(' ');
  }
  return itens;
}

/** Colunas esperadas na planilha da carreira, em ordem, com as opcionais marcadas. */
export function colunasEsperadas(estudo, a) {
  const carr = estudo.carreiras[a];
  const atual = carr.cenarios.find((c) => c.papel === 'atual');
  const r = atual.regras;
  const obrig = ['codigo_registro', 'carreira', 'posicao_eixo1', 'posicao_eixo2', 'mes_posicao', 'tipo_dados'];
  const cargas = cargasDaCarreira(carr).length > 0;
  const opc = ['meses_cumpridos_eixo1', 'meses_cumpridos_eixo2', 'quantidade', 'tempo_servico_meses', 'titulacao', 'valor_parcela_fixa'];
  if (cargas) obrig.splice(2, 0, 'carga_horaria');
  if (r.estagio) opc.push('meses_estagio_cumpridos');
  if (r.trilhas.some((t) => t.apos_topo)) opc.push('ganhos_topo_recebidos', 'meses_topo_cumpridos');
  for (const t of r.trilhas) if (typeof t.primeiro_intersticio_meses === 'number') opc.push(`primeiro_ciclo_${t.id}`);
  // Eixo com mais de uma trilha: cada trilha tem a sua coluna meses_cumpridos_<id> e a do eixo sai (seção 8.1); eixo com uma só mantém a da v1.
  for (const eixo of [1, 2]) {
    const doEixo = r.trilhas.filter((t) => t.eixo === eixo);
    if (doEixo.length > 1) opc.splice(opc.indexOf(`meses_cumpridos_eixo${eixo}`), 1, ...doEixo.map((t) => PREFIXO_MESES_CUMPRIDOS + t.id));
  }
  if (r.parcelas.some((p) => p.tipo === 'faixas_avaliacoes')) opc.push('avaliacoes_acumuladas');
  if (r.vpni) opc.push('valor_vpni');
  if (usaSaltos(carr)) opc.push('tempo_cargo_meses');
  if ((r.cargos ?? []).length) opc.push('cargo');
  if (usaCoortes(carr)) obrig.push('coorte');
  if (usaAposentadoria(carr)) opc.push('meses_ate_aposentadoria');
  return { obrigatorias: obrig, opcionais: opc };
}
