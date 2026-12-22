// Planilha da base de servidores: leitura de CSV, validação e agrupamento (docs/dados/planilha-base.md; ADR 0001, B1).
// A base não tem dado pessoal: a validação recusa colunas identificadoras e códigos com cara de CPF.
import {
  COLUNAS_BASE_EXTRAS, COLUNAS_OBRIGATORIAS, COLUNAS_PLANILHA, K_MINIMO, LIMITES, PREFIXO_MESES_CUMPRIDOS, PREFIXO_PRIMEIRO_CICLO,
  TERMOS_PROIBIDOS, TIPOS_DADOS,
} from "./constantes.js";
import { kDoEstudo } from "./protecao.js";
import { mesValido } from "./numero.js";
import { atrasoInteiro } from "./atraso.js";
import { Coletor, citar, excedeBytes, normalizarColuna } from "./texto.js";

const RE_CODIGO = /^[A-Za-z0-9][A-Za-z0-9_-]{0,19}$/;
const RE_CPF = /^(\d{11}|\d{3}\.?\d{3}\.?\d{3}-?\d{2})$/;
const RE_INTEIRO = /^\d{1,9}$/;
const RE_VALOR = /^\d{1,9}([.,]\d{1,2})?$/;

// ------------------------------------------------------------------------------------------- CSV

/**
 * Lê CSV (UTF-8 com ou sem BOM, separador ";", aspas duplas). Retorna { cabecalho, linhas, numerosLinha, erros }:
 * `linhas` são listas de textos; `numerosLinha[i]` é a linha do arquivo onde começa a linha de dados i (cabeçalho = 1).
 * A decodificação UTF-8 estrita (`TextDecoder` com `fatal`) é da tela (visão geral, seção 6.2).
 */
export function lerCSV(texto) {
  const erros = [];
  const vazio = { cabecalho: [], linhas: [], numerosLinha: [], erros };
  if (typeof texto !== "string") {
    erros.push({ codigo: "CSV_INVALIDO", linha: 0, coluna: "", mensagem: "O conteúdo do arquivo não é texto." });
    return vazio;
  }
  if (excedeBytes(texto, LIMITES.bytesArquivo)) {
    erros.push({ codigo: "ARQUIVO_GRANDE_DEMAIS", linha: 0, coluna: "", mensagem: "O arquivo passa de 10 MB." });
    return vazio;
  }
  if (texto.charCodeAt(0) === 0xfeff) texto = texto.slice(1);
  const registros = [];
  const numeros = [];
  let campo = "";
  let reg = [];
  let aspas = false;
  let linhaAtual = 1;
  let inicioReg = 1;
  let temConteudo = false;
  const fecharCampo = () => {
    reg.push(campo);
    campo = "";
  };
  const fecharRegistro = () => {
    fecharCampo();
    if (temConteudo || reg.length > 1 || reg[0] !== "") {
      registros.push(reg);
      numeros.push(inicioReg);
    }
    reg = [];
    temConteudo = false;
  };
  for (let i = 0; i < texto.length; i++) {
    const ch = texto[i];
    if (aspas) {
      if (ch === '"') {
        if (texto[i + 1] === '"') {
          campo += '"';
          i++;
        } else aspas = false;
      } else {
        if (ch === "\n") linhaAtual++;
        campo += ch;
      }
    } else if (ch === '"' && campo === "") {
      aspas = true;
      temConteudo = true;
    } else if (ch === ";") {
      fecharCampo();
      temConteudo = true;
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && texto[i + 1] === "\n") i++;
      fecharRegistro();
      linhaAtual++;
      inicioReg = linhaAtual;
    } else {
      campo += ch;
      temConteudo = true;
    }
  }
  if (aspas) {
    erros.push({ codigo: "CSV_INVALIDO", linha: inicioReg, coluna: "", mensagem: `Linha ${inicioReg}: aspas sem fechamento.` });
  }
  if (campo !== "" || reg.length > 0) fecharRegistro();
  if (registros.length === 0) return { cabecalho: [], linhas: [], numerosLinha: [], erros };
  const cabecalho = registros[0].map((c) => c.trim());
  if (cabecalho.length === 1 && /[,\t]/.test(cabecalho[0])) {
    erros.push({
      codigo: "CSV_INVALIDO", linha: 1, coluna: "",
      mensagem: 'Linha 1: o separador de colunas deve ser ponto e vírgula (";"). Salve como "CSV UTF-8" com esse separador.',
    });
  }
  return { cabecalho, linhas: registros.slice(1), numerosLinha: numeros.slice(1), erros };
}

// ------------------------------------------------------------------------------------------- contexto da carreira

/**
 * Dados da carreira que a validação da base consulta. Exige estudo já validado (`validarEstudo`), sem a base.
 * Tabelas de consulta com `Map`: rótulos e códigos vêm do usuário (parecer de segurança, A12).
 */
export function contextoBase(doc, carreiraId) {
  const carr = doc.carreiras.find((c) => c.id === carreiraId);
  if (!carr) return null;
  const atual = carr.cenarios.find((c) => c.papel === "atual");
  if (!atual) return null;
  const eixos = atual.regras.eixos;
  const idx1 = new Map(eixos[0].rotulos.map((r, i) => [r, i]));
  const idx2 = new Map(eixos[1].rotulos.map((r, i) => [r, i]));
  const ciclo = [null, null];
  // mecanismos da v2 (etapas 2 e 3): primeiro interstício por trilha, ganho depois do topo, estágio, cargas, ADE e VPNI
  const primeiro = [null, null]; // por eixo (só com uma trilha no eixo): { id, ciclo } (ciclo do primeiro período, com o atraso do efeito)
  const trilhas = []; // todas as trilhas do cenário atual, em ordem de cadastro (#19)
  let topo = null;
  for (const tr of atual.regras.trilhas) {
    // atraso médio decimal (#18): o contador da base é validado contra o menor ciclo (`intersticio + a`)
    const cicloTr = tr.intersticio_meses + atrasoInteiro(tr.atraso_efeito_meses);
    const prim = typeof tr.primeiro_intersticio_meses === "number" ? tr.primeiro_intersticio_meses + atrasoInteiro(tr.atraso_efeito_meses) : null;
    trilhas.push({ id: tr.id, eixo: tr.eixo - 1, ciclo: cicloTr, primeiro: prim });
    ciclo[tr.eixo - 1] ??= cicloTr;
    if (prim !== null) primeiro[tr.eixo - 1] ??= { id: tr.id, ciclo: prim };
    if (tr.apos_topo) topo = { eixo: tr.eixo - 1, max: tr.apos_topo.max_vezes, cada: tr.apos_topo.cada_meses };
  }
  const porEixo = [trilhas.filter((t) => t.eixo === 0), trilhas.filter((t) => t.eixo === 1)];
  const est = atual.regras.estagio ?? null;
  const estagio = est ? { total: est.duracao_meses + est.atraso_efeito_meses, modos: new Map(est.trilhas.map((t) => [t.trilha, t.modo])) } : null;
  const codigosTit = new Set();
  let temTempo = false;
  for (const cen of carr.cenarios) {
    for (const p of cen.regras.parcelas) {
      if (p.tipo === "titulacao") for (const c of Object.keys(p.codigos)) codigosTit.add(c);
      else if (p.tipo === "tempo") temTempo = true;
    }
  }
  const colunasPrimeiro = new Map();
  for (const tr of atual.regras.trilhas) if (typeof tr.primeiro_intersticio_meses === "number") colunasPrimeiro.set(PREFIXO_PRIMEIRO_CICLO + tr.id, tr.eixo - 1);
  // contadores de cada trilha (#19): `meses_cumpridos_<id>`; as colunas `_eixo1` e `_eixo2` da v1 valem só com uma trilha no eixo
  const colunasMeses = new Map(trilhas.map((t) => [PREFIXO_MESES_CUMPRIDOS + t.id, t]));
  const ade = atual.regras.parcelas.find((p) => p.tipo === "faixas_avaliacoes");
  // etapa 4: cargos do cenário atual (#30) e saltos por tempo no cargo em alguma proposta (#28)
  const cargos = Array.isArray(atual.regras.cargos) && atual.regras.cargos.length > 0
    ? new Map(atual.regras.cargos.map((g) => [g.codigo, { p1: g.posicao_eixo1, p2: g.posicao_eixo2 }])) : null;
  const temSaltos = carr.cenarios.some((c) => c.papel === "proposta" && c.enquadramento && c.enquadramento.saltos);
  // etapa 6: coortes (#22) e aposentadoria por regra (#16)
  const mov = carr.movimentacao ?? null;
  const coortes = mov && Array.isArray(mov.coortes) && mov.coortes.length > 0 ? new Set(mov.coortes.map((x) => x.codigo)) : null;
  const temAposentadoria = !!(mov && mov.aposentadorias && mov.aposentadorias.ativa === true);
  return {
    cargos, temSaltos, coortes, temAposentadoria,
    nome: carr.nome, idx1, idx2, n: [eixos[0].rotulos.length, eixos[1].rotulos.length], ciclo, codigosTit, temTempo,
    mesPosicao: doc.estudo.mes_posicao, tipoDados: doc.tipo_dados, k: kDoEstudo(doc),
    cargas: Array.isArray(carr.cargas_horarias) ? carr.cargas_horarias : [], primeiro, topo, estagio, colunasPrimeiro,
    trilhas, porEixo, colunasMeses, temAde: ade !== undefined, temVpni: atual.regras.vpni !== undefined && atual.regras.vpni !== null,
    // trilha de cada eixo que só começa a contar depois do estágio (a contagem fica em 0 enquanto ele não conclui)
    iniciaApos: [0, 1].map((e) => {
      const tr = atual.regras.trilhas.find((x) => x.eixo === e + 1);
      return estagio !== null && tr !== undefined && estagio.modos.get(tr.id) === "inicia_apos";
    }),
  };
}

/** Nomes de coluna que a base aceita além das da v1: as da v2 (etapa 2) e `primeiro_ciclo_<id>` das trilhas do cenário atual. */
export function colunasExtrasAceitas(ctx) {
  return new Set([...COLUNAS_BASE_EXTRAS, ...ctx.colunasPrimeiro.keys(), ...ctx.colunasMeses.keys()]);
}

// ------------------------------------------------------------------------------------------- validação de uma linha

/**
 * Valida os textos de uma linha. `v(coluna)` devolve o texto aparado ("" se vazio). `emitir(coluna, codigo, mensagem)`.
 * `linhaNormal` recebe a linha normalizada se não houver erro. Retorna { ok, linha, avisos: [[coluna, codigo, msg]] }.
 */
export function validarCelulas(ctx, v, emitir, { checarMeta = true } = {}) {
  let ok = true;
  const erro = (col, cod, msg) => {
    ok = false;
    emitir(col, cod, msg);
  };
  const avisos = [];
  const codigo = v("codigo_registro");
  if (RE_CPF.test(codigo)) erro("codigo_registro", "CODIGO_REGISTRO_INVALIDO", "o código parece um CPF; use um código sequencial que não identifique a pessoa");
  else if (!RE_CODIGO.test(codigo)) {
    erro("codigo_registro", "CODIGO_REGISTRO_INVALIDO", "use 1 a 20 caracteres: letras, números, '_' ou '-', começando por letra ou número");
  }
  if (checarMeta && v("carreira") !== ctx.nome) erro("carreira", "VALOR_FORA_DO_LIMITE", `deve ser igual ao nome da carreira do estudo (${citar(ctx.nome)})`);
  // carga horária (#14): obrigatória e da lista quando a carreira tem tabelas por carga; vazia quando não tem
  const tcarga = v("carga_horaria");
  let carga = null;
  if (ctx.cargas.length > 0) {
    if (tcarga === "") erro("carga_horaria", "CARGA_HORARIA_INVALIDA", `obrigatória: a carreira tem tabelas por carga (${ctx.cargas.join(", ")})`);
    else if (!RE_INTEIRO.test(tcarga) || !ctx.cargas.includes(Number(tcarga))) {
      erro("carga_horaria", "CARGA_HORARIA_INVALIDA", `${citar(tcarga)} não é uma das cargas da carreira (${ctx.cargas.join(", ")})`);
    } else carga = Number(tcarga);
  } else if (tcarga !== "") erro("carga_horaria", "CARGA_HORARIA_INVALIDA", "a carreira não tem tabelas por carga");
  // coorte (#22) e meses até a aposentadoria (#16)
  const coorteTxt = v("coorte");
  let coorte = null;
  if (ctx.coortes) {
    if (coorteTxt === "") erro("coorte", "COORTE_INEXISTENTE", "obrigatória: a carreira tem coortes cadastradas");
    else if (!ctx.coortes.has(coorteTxt)) erro("coorte", "COORTE_INEXISTENTE", `${citar(coorteTxt)} não é uma coorte cadastrada na carreira`);
    else coorte = coorteTxt;
  } else if (coorteTxt !== "") erro("coorte", "CAMPO_DESCONHECIDO", "a carreira não tem coortes cadastradas");
  const maTxt = v("meses_ate_aposentadoria");
  let mesesAteAp = null;
  if (maTxt !== "") {
    if (!ctx.temAposentadoria) erro("meses_ate_aposentadoria", "CAMPO_DESCONHECIDO", "a carreira não tem aposentadoria por regra ligada");
    else if (!RE_INTEIRO.test(maTxt) || Number(maTxt) > 720) erro("meses_ate_aposentadoria", "MESES_ATE_APOSENTADORIA_INVALIDO", "use um inteiro de 0 a 720");
    else mesesAteAp = Number(maTxt);
  }
  // posição de ingresso por cargo (#30): com `cargo` e as duas posições vazias, vale a posição do cargo no cenário atual e a linha é de ingressante
  const cargo = v("cargo");
  let p1 = v("posicao_eixo1");
  let p2 = v("posicao_eixo2");
  let cargoPos = false;
  if (cargo !== "") {
    if (ctx.cargos === null) erro("cargo", "CAMPO_DESCONHECIDO", "o cenário atual não tem cargos cadastrados");
    else if (!ctx.cargos.has(cargo)) erro("cargo", "CARGO_INVALIDO", `${citar(cargo)} não está cadastrado no cenário atual`);
    else if (p1 === "" && p2 === "") {
      ({ p1, p2 } = ctx.cargos.get(cargo));
      cargoPos = true;
    } else if (p1 === "" || p2 === "") erro(p1 === "" ? "posicao_eixo1" : "posicao_eixo2", "POSICAO_INEXISTENTE", "informe as duas posições ou nenhuma (com cargo)");
    else avisos.push(["cargo", "CARGO_E_POSICAO_INFORMADOS", "a linha tem cargo e posição: vale a posição informada"]);
  }
  const pos = [ctx.idx1.get(p1), ctx.idx2.get(p2)];
  if (pos[0] === undefined) erro("posicao_eixo1", "POSICAO_INEXISTENTE", `posição inexistente na carreira (${citar(p1)})`);
  if (pos[1] === undefined) erro("posicao_eixo2", "POSICAO_INEXISTENTE", `posição inexistente na carreira (${citar(p2)})`);
  // estágio probatório (#11): meses cumpridos; vazio (ou 0 sem estágio) = estágio já concluído
  const tce = v("meses_estagio_cumpridos");
  let ce = null;
  if (tce === "" && cargoPos && ctx.estagio !== null) ce = 0; // ingressante: o estágio começa
  else if (tce !== "" && !(tce === "0" && ctx.estagio === null)) {
    if (ctx.estagio === null) erro("meses_estagio_cumpridos", "CAMPO_DESCONHECIDO", "o cenário atual não tem estágio probatório");
    else if (!RE_INTEIRO.test(tce)) erro("meses_estagio_cumpridos", "FORMATO_INVALIDO", "informe um número inteiro de meses (0 ou mais)");
    else if (Number(tce) > ctx.estagio.total) erro("meses_estagio_cumpridos", "CONTADOR_ACIMA_DO_CICLO", `maior que a duração do estágio (${ctx.estagio.total} meses)`);
    else ce = Number(tce);
  }
  const emEstagio = ce !== null && ce < ctx.estagio.total;
  // contadores de cada trilha (#19) e primeiro período (#13): coluna `meses_cumpridos_<id>` ou, com uma trilha só no eixo, `meses_cumpridos_eixoN`
  const mesesTr = new Map(); // id -> meses cumpridos
  const pcTr = new Map(); // id -> primeiro_ciclo (só trilhas com primeiro interstício diferente)
  for (const tr of ctx.trilhas) {
    const colEixo = `meses_cumpridos_eixo${tr.eixo + 1}`;
    const colId = PREFIXO_MESES_CUMPRIDOS + tr.id;
    const sozinha = ctx.porEixo[tr.eixo].length === 1;
    const tId = v(colId);
    const tEixo = sozinha ? v(colEixo) : "";
    if (tId !== "" && tEixo !== "" && tId !== tEixo) erro(colId, "VALOR_DUPLICADO", `a trilha tem duas colunas de meses cumpridos com valores diferentes (${colId} e ${colEixo})`);
    // ingressante pelo cargo (#30, seção 16.2): contador vazio vale 0
    const t = tId !== "" ? tId : tEixo !== "" ? tEixo : cargoPos ? "0" : "";
    const col = tId !== "" ? colId : colEixo;
    let limite = tr.ciclo;
    let quando = `ciclo da trilha (${limite} meses)`;
    if (tr.primeiro !== null) {
      // primeiro interstício (#13): `primeiro_ciclo_<id>` = sim | não (padrão não)
      const colPc = PREFIXO_PRIMEIRO_CICLO + tr.id;
      const tp = v(colPc).toLowerCase();
      if (tp === "" && cargoPos) pcTr.set(tr.id, true); // ingressante: primeiro período
      else if (tp === "" || tp === "nao" || tp === "não") pcTr.set(tr.id, false);
      else if (tp === "sim") pcTr.set(tr.id, true);
      else erro(colPc, "FORMATO_INVALIDO", "use 'sim' ou 'não'");
      if (pcTr.get(tr.id) === true) {
        limite = tr.primeiro;
        quando = `primeiro interstício (${limite} meses)`;
      }
    }
    const iniciaApos = ctx.estagio !== null && ctx.estagio.modos.get(tr.id) === "inicia_apos";
    if (!RE_INTEIRO.test(t)) erro(col, "FORMATO_INVALIDO", "informe um número inteiro de meses (0 ou mais)");
    else if (Number(t) > limite) erro(col, "CONTADOR_ACIMA_DO_CICLO", `maior que o ${quando}`);
    else if (emEstagio && iniciaApos && Number(t) !== 0) erro(col, "CONTADOR_ACIMA_DO_CICLO", "deve ser 0 enquanto o estágio não conclui (a contagem só começa depois)");
    else mesesTr.set(tr.id, Number(t));
  }
  const meses = [0, 0];
  const pc = [null, null];
  for (let e = 0; e < 2; e++) {
    const col = `meses_cumpridos_eixo${e + 1}`;
    const t = v(col);
    if (ctx.porEixo[e].length === 0) {
      if (t !== "" && t !== "0") erro(col, "VALOR_FORA_DO_LIMITE", "a carreira não tem trilha neste eixo; deixe vazio ou 0");
    } else if (ctx.porEixo[e].length === 1) {
      meses[e] = mesesTr.get(ctx.porEixo[e][0].id) ?? 0;
      if (pcTr.has(ctx.porEixo[e][0].id)) pc[e] = pcTr.get(ctx.porEixo[e][0].id);
    } else if (t !== "" && t !== "0") {
      erro(col, "CAMPO_DESCONHECIDO", "o eixo tem mais de uma trilha: use a coluna meses_cumpridos_<id> de cada trilha");
    }
  }
  // ganho depois do topo (#12): ganhos já recebidos e meses desde o último ganho (só para quem está no topo do eixo)
  let k0 = 0;
  let g0 = 0;
  for (const [col, max, nome] of [["ganhos_topo_recebidos", ctx.topo?.max, "o máximo de vezes"], ["meses_topo_cumpridos", ctx.topo?.cada, "o intervalo entre ganhos"]]) {
    const t = v(col);
    if (t === "" || t === "0") continue;
    if (ctx.topo === null) erro(col, "CAMPO_DESCONHECIDO", "o cenário atual não tem ganho depois do topo");
    else if (!RE_INTEIRO.test(t)) erro(col, "FORMATO_INVALIDO", "informe um número inteiro (0 ou mais)");
    else if (pos[ctx.topo.eixo] !== ctx.n[ctx.topo.eixo] - 1) erro(col, "CONTADOR_ACIMA_DO_CICLO", "só vale para quem está no topo do eixo");
    else if (Number(t) > max) erro(col, "CONTADOR_ACIMA_DO_CICLO", `maior que ${nome} (${max})`);
    else if (col === "ganhos_topo_recebidos") k0 = Number(t);
    else g0 = Number(t);
  }
  let q = 1;
  const tq = v("quantidade");
  if (tq !== "") {
    if (!/^\d{1,9}$/.test(tq) || Number(tq) < 1 || Number(tq) > LIMITES.quantidadeMax) {
      erro("quantidade", "VALOR_FORA_DO_LIMITE", `use um inteiro de 1 a ${LIMITES.quantidadeMax}`);
    } else q = Number(tq);
  }
  if (checarMeta) {
    const mp = v("mes_posicao");
    if (!mesValido(mp)) erro("mes_posicao", "FORMATO_INVALIDO", "use o formato AAAA-MM");
    else if (mp !== ctx.mesPosicao) erro("mes_posicao", "VALOR_FORA_DO_LIMITE", `diferente do mês da posição do estudo (${ctx.mesPosicao})`);
    const td = v("tipo_dados");
    if (!TIPOS_DADOS.includes(td)) erro("tipo_dados", "FORMATO_INVALIDO", "use 'ficticio' ou 'real_anonimizado'");
    else if (td !== ctx.tipoDados) erro("tipo_dados", "TIPO_DADOS_DIVERGENTE", `diferente do tipo de dados do estudo (${ctx.tipoDados})`);
  }
  let tempo = null;
  const ts = v("tempo_servico_meses");
  if (ts !== "") {
    if (!RE_INTEIRO.test(ts) || Number(ts) > LIMITES.tempoServicoMax) erro("tempo_servico_meses", "VALOR_FORA_DO_LIMITE", `use um inteiro de 0 a ${LIMITES.tempoServicoMax}`);
    else tempo = Number(ts);
  } else if (cargoPos) tempo = 0; // ingressante: sem tempo de serviço
  else if (ctx.temTempo) erro("tempo_servico_meses", "CAMPO_AUSENTE", "obrigatório: a carreira tem parcela por tempo de serviço");
  // tempo no cargo (#28): base dos saltos do enquadramento; vazio usa o tempo de serviço, com aviso
  let tcm = null;
  const tt = v("tempo_cargo_meses");
  if (tt !== "") {
    if (!ctx.temSaltos) erro("tempo_cargo_meses", "CAMPO_DESCONHECIDO", "nenhuma proposta tem saltos por tempo no cargo");
    else if (!RE_INTEIRO.test(tt) || Number(tt) > LIMITES.saltoTempoMax) erro("tempo_cargo_meses", "VALOR_FORA_DO_LIMITE", `use um inteiro de 0 a ${LIMITES.saltoTempoMax}`);
    else tcm = Number(tt);
  } else if (ctx.temSaltos && !cargoPos) {
    if (ts === "") erro("tempo_cargo_meses", "CAMPO_AUSENTE", "informe tempo_cargo_meses ou tempo_servico_meses: os saltos do enquadramento dependem do tempo");
    else avisos.push(["tempo_cargo_meses", "SALTO_SEM_TEMPO_CARGO", "sem tempo no cargo: os saltos usam o tempo de serviço"]);
  }
  const ti = v("titulacao");
  if (ti !== "" && !ctx.codigosTit.has(ti)) erro("titulacao", "TITULACAO_INEXISTENTE", `código sem parcela cadastrada (${citar(ti)})`);
  let fixa = 0;
  const vf = v("valor_parcela_fixa");
  if (vf !== "") {
    if (!RE_VALOR.test(vf)) erro("valor_parcela_fixa", "FORMATO_INVALIDO", "número com até 2 casas decimais, sem separador de milhar");
    else {
      const [inteiro, frac = ""] = vf.replace(",", ".").split(".");
      fixa = Number(inteiro) * 100 + Number((frac + "00").slice(0, 2));
      if (BigInt(fixa) > LIMITES.parcelaFixaMaxCentavos) erro("valor_parcela_fixa", "VALOR_FORA_DO_LIMITE", "acima de R$ 1.000.000,00");
    }
  }
  // adicional de desempenho por faixas (#21): avaliações acumuladas; vazio = linha não elegível (a parcela vale 0 para ela)
  let aval = null;
  const ta = v("avaliacoes_acumuladas");
  if (ta !== "") {
    if (!ctx.temAde) erro("avaliacoes_acumuladas", "CAMPO_DESCONHECIDO", "o cenário atual não tem parcela por faixas de avaliações");
    else if (!RE_INTEIRO.test(ta) || Number(ta) > LIMITES.avaliacoesMax) erro("avaliacoes_acumuladas", "VALOR_FORA_DO_LIMITE", `use um inteiro de 0 a ${LIMITES.avaliacoesMax}`);
    else aval = Number(ta);
  }
  // VPNI (#23): valor em R$ por servidor em `mes_posicao`; exige o bloco `vpni` no cenário atual
  let vpni = 0;
  const tv = v("valor_vpni");
  if (tv !== "") {
    if (!RE_VALOR.test(tv)) erro("valor_vpni", "FORMATO_INVALIDO", "número com até 2 casas decimais, sem separador de milhar");
    else {
      const [inteiro, frac = ""] = tv.replace(",", ".").split(".");
      const c = Number(inteiro) * 100 + Number((frac + "00").slice(0, 2));
      if (BigInt(c) > LIMITES.valorVpniMaxCentavos) erro("valor_vpni", "VALOR_FORA_DO_LIMITE", "fora do limite (acima de R$ 1.000.000,00)");
      else if (c > 0 && !ctx.temVpni) erro("valor_vpni", "VPNI_INVALIDA", "o cenário não tem VPNI cadastrada (defina quais aumentos a absorvem)");
      else vpni = c;
    }
  }
  const kEstudo = ctx.k ?? K_MINIMO;
  if (q < kEstudo) avisos.push(["quantidade", "GRUPO_PEQUENO", `grupo com menos de ${kEstudo} pessoas: risco de identificar alguém`]);
  for (let e = 0; e < 2; e++) {
    if (ctx.ciclo[e] !== null && pos[e] !== undefined && pos[e] === ctx.n[e] - 1) {
      avisos.push([`posicao_eixo${e + 1}`, "POSICAO_NO_TOPO", "posição já no topo do eixo da trilha: a trilha não terá efeito para esta linha"]);
    }
  }
  const linha = ok
    ? { codigo, p1, p2, c1: meses[0], c2: meses[1], q, tempo, titulacao: ti === "" ? null : ti, fixaCent: fixa }
    : null;
  if (linha !== null) {
    // campos da v2 (etapa 2): só entram na linha quando o campo existe, para a linha da v1 manter a mesma forma
    if (carga !== null) linha.carga = carga;
    if (ce !== null) linha.ce = ce;
    if (k0 > 0) linha.k0 = k0;
    if (g0 > 0) linha.g0 = g0;
    if (pc[0] !== null) linha.pc1 = pc[0];
    if (pc[1] !== null) linha.pc2 = pc[1];
    if (aval !== null) linha.av = aval;
    if (vpni > 0) linha.vpniCent = vpni;
    // campos da v2 (etapa 4)
    if (cargo !== "") linha.cargo = cargo;
    if (cargoPos) linha.cargoPos = true;
    if (tcm !== null) linha.tcm = tcm;
    // campos da v2 (etapa 6)
    if (coorte !== null) linha.coorte = coorte;
    if (mesesAteAp !== null) linha.mesesAteAp = mesesAteAp;

    // ct e pcs sem protótipo: um id de trilha como `constructor` não pode ler membro herdado de Object.prototype
    // eixo com mais de uma trilha (#19): contadores e primeiro período por id (c1 e c2 só valem com uma trilha no eixo)
    for (const tr of ctx.trilhas) {
      if (ctx.porEixo[tr.eixo].length < 2) continue;
      if ((mesesTr.get(tr.id) ?? 0) > 0) (linha.ct ??= Object.create(null))[tr.id] = mesesTr.get(tr.id);
      if (pcTr.get(tr.id) === true) (linha.pcs ??= Object.create(null))[tr.id] = true;
    }
  }
  return { ok, linha, avisos };
}

/** Códigos de registro da base de inativos da carreira (etapa 6, PR 2): únicos entre as duas bases. */
function codigosDaBaseInativos(estudo, carreiraId) {
  const carr = estudo.carreiras.find((c) => c.id === carreiraId);
  const bi = carr?.base_inativos;
  const out = new Set();
  const col = bi && Array.isArray(bi.colunas) ? bi.colunas.indexOf("codigo_registro") : -1;
  if (col >= 0 && Array.isArray(bi.linhas)) for (const l of bi.linhas) if (Array.isArray(l) && typeof l[col] === "string") out.add(l[col]);
  return out;
}

// ------------------------------------------------------------------------------------------- validarBase (CSV)

/**
 * Valida a planilha da base (recusa total, planilha-base.md, seção 5).
 * `cabecalho`: nomes das colunas; `linhas`: listas de textos; `estudo`: JSON v1 já validado; `carreiraId`: carreira alvo.
 * Retorna { ok, erros, avisos, linhas } com `linhas` normalizadas (vazias se houver erro).
 * Erros: { codigo, linha, coluna, mensagem } (linha do arquivo, cabeçalho = 1).
 */
export function validarBase(cabecalho, linhas, { estudo, carreiraId, numerosLinha } = {}) {
  const erros = new Coletor(LIMITES.errosRelatados);
  const avisos = new Coletor(LIMITES.errosRelatados);
  const E = (linha, coluna, codigo, msg) => {
    const onde = linha ? `Linha ${linha}` : "Arquivo";
    erros.add({ codigo, linha, coluna, mensagem: `${onde}${coluna ? `, coluna ${citar(coluna)}` : ""}: ${msg}.` });
  };
  const fim = () => {
    const lista = erros.itens.slice();
    const av = avisos.itens.slice();
    if (erros.omitidos > 0) lista.push({ codigo: "ERROS_OMITIDOS", linha: 0, coluna: "", mensagem: `Mais ${erros.omitidos} erros não foram listados.` });
    if (avisos.omitidos > 0) av.push({ codigo: "ERROS_OMITIDOS", linha: 0, coluna: "", mensagem: `Mais ${avisos.omitidos} avisos não foram listados.` });
    return { ok: erros.total === 0, erros: lista, avisos: av, linhas: erros.total === 0 ? linhasOk : [] };
  };
  const linhasOk = [];
  const ctx = estudo && Array.isArray(estudo.carreiras) ? contextoBase(estudo, carreiraId) : null;
  if (ctx === null) {
    E(0, "", "CAMPO_AUSENTE", "carreira do estudo não encontrada");
    return fim();
  }
  if (!Array.isArray(cabecalho) || !Array.isArray(linhas)) {
    E(0, "", "CSV_INVALIDO", "cabeçalho e linhas devem ser listas");
    return fim();
  }
  const conhecidas = new Set([...COLUNAS_PLANILHA, ...colunasExtrasAceitas(ctx)]);
  const posicaoColuna = new Map();
  cabecalho.forEach((col, i) => {
    if (typeof col !== "string") return;
    if (conhecidas.has(col)) {
      if (posicaoColuna.has(col)) E(1, col, "VALOR_DUPLICADO", "coluna repetida");
      posicaoColuna.set(col, i);
      return;
    }
    const nc = normalizarColuna(col);
    const proibida = TERMOS_PROIBIDOS.some((p) => p === nc || (p.length > 3 && nc.includes(p)));
    if (proibida) E(1, col, "CAMPO_PROIBIDO", "campo identificador proibido");
    else if (col.startsWith(PREFIXO_PRIMEIRO_CICLO)) E(1, col, "CAMPO_DESCONHECIDO", "a trilha não tem primeiro interstício diferente");
    else E(1, col, "CAMPO_DESCONHECIDO", "coluna desconhecida (a importação aceita só as colunas do modelo)");
  });
  for (const col of COLUNAS_OBRIGATORIAS) if (!posicaoColuna.has(col)) E(1, col, "CAMPO_AUSENTE", "coluna obrigatória ausente");
  if (ctx.temSaltos && !posicaoColuna.has("tempo_cargo_meses") && !posicaoColuna.has("tempo_servico_meses")) {
    E(1, "tempo_cargo_meses", "CAMPO_AUSENTE", "o enquadramento com saltos por tempo exige a coluna tempo_cargo_meses ou tempo_servico_meses");
  }
  if (linhas.length === 0) E(0, "", "BASE_VAZIA", "arquivo sem linhas de dados");
  if (linhas.length > LIMITES.linhasBase) E(0, "", "VALOR_FORA_DO_LIMITE", `mais de ${LIMITES.linhasBase} linhas`);
  if (erros.total > 0) return fim();

  const vistos = new Set();
  const codigosInativos = codigosDaBaseInativos(estudo, carreiraId);
  const metas = { mes_posicao: new Set(), tipo_dados: new Set() };
  linhas.forEach((cels, i) => {
    const n = numerosLinha && numerosLinha[i] ? numerosLinha[i] : i + 2;
    if (!Array.isArray(cels) || cels.length !== cabecalho.length) {
      E(n, "", "CSV_INVALIDO", `a linha tem ${Array.isArray(cels) ? cels.length : 0} colunas e o cabeçalho tem ${cabecalho.length}`);
      return;
    }
    const v = (col) => {
      const p = posicaoColuna.get(col);
      return p === undefined ? "" : String(cels[p] ?? "").trim();
    };
    const r = validarCelulas(ctx, v, (col, cod, msg) => E(n, col, cod, msg));
    const cod = v("codigo_registro");
    if (vistos.has(cod)) E(n, "codigo_registro", "VALOR_DUPLICADO", "código repetido");
    else if (codigosInativos.has(cod)) E(n, "codigo_registro", "VALOR_DUPLICADO", "código já usado na base de inativos da carreira (os códigos são únicos entre as duas bases)");
    vistos.add(cod);
    metas.mes_posicao.add(v("mes_posicao"));
    metas.tipo_dados.add(v("tipo_dados"));
    for (const [col, codigo, msg] of r.avisos) avisos.add({ codigo, linha: n, coluna: col, mensagem: `Linha ${n}, coluna ${citar(col)}: ${msg}.` });
    if (r.ok) linhasOk.push(r.linha);
  });
  for (const [col, vs] of Object.entries(metas)) {
    if (vs.size > 1) E(0, col, col === "tipo_dados" ? "TIPO_DADOS_DIVERGENTE" : "VALOR_FORA_DO_LIMITE", "valores diferentes no mesmo arquivo");
  }
  return fim();
}

// ------------------------------------------------------------------------------------------- agrupamento (ADR, decisão B1)

/**
 * Junta as linhas iguais em todas as colunas de cálculo (posição, meses cumpridos, tempo de serviço, titulação, parcela
 * fixa e as colunas da v2), somando `quantidade`. Os códigos viram G0001, G0002… (os originais não são guardados).
 * Retorna { linhas, agrupadas, avisos }: `agrupadas` = quantas linhas deixaram de existir.
 */
export function agruparBase(linhas) {
  const grupos = new Map();
  for (const l of linhas) {
    const chave = [l.p1, l.p2, l.c1, l.c2, l.tempo ?? "", l.titulacao ?? "", l.fixaCent, l.carga ?? "", l.ce ?? "", l.k0 ?? 0, l.g0 ?? 0, l.pc1 ?? "", l.pc2 ?? "", l.av ?? "", l.vpniCent ?? 0, l.cargo ?? "", l.cargoPos ? 1 : 0, l.tcm ?? "", l.coorte ?? "", l.mesesAteAp ?? "", l.ct ? JSON.stringify(l.ct) : "", l.pcs ? JSON.stringify(l.pcs) : ""].join("\u0001");
    const g = grupos.get(chave);
    if (g) g.q += l.q;
    else grupos.set(chave, { ...l, q: l.q });
  }
  const largura = Math.max(4, String(grupos.size).length);
  let k = 0;
  const saida = [];
  for (const g of grupos.values()) {
    k++;
    saida.push({ ...g, codigo: `G${String(k).padStart(largura, "0")}` });
  }
  const agrupadas = linhas.length - saida.length;
  const avisos = agrupadas > 0
    ? [{ codigo: "LINHAS_AGRUPADAS", mensagem: `${agrupadas} linhas iguais foram juntadas em outras, somando a quantidade (${linhas.length} para ${saida.length} linhas).` }]
    : [];
  return { linhas: saida, agrupadas, avisos };
}

