// Validação, na tela, dos blocos da etapa 3 (regras-calculo-v2-carreira, seções 8 a 12): várias trilhas no mesmo eixo, ADE por
// faixas, VPNI absorvível, suspensões da contagem e janelas de validade. Funções puras, sem DOM. As mensagens são as das tabelas
// de validação das regras; os caminhos são os do formato (seção 20.1). O motor valida os mesmos blocos quando o cálculo os
// aceita: `validarEstudoNaTela` junta as duas listas sem repetir um erro que o motor já deu no mesmo campo.
import { LIMITES } from '../motor/constantes.js';
import { citar } from '../motor/texto.js';
import { colunasFaltantesDaBase, PREFIXO_MESES_CUMPRIDOS } from './importacao.js';
import { validarEstudo } from '../motor/validacao.js';
import { indiceMes, mesValido } from '../motor/numero.js';
import { ID_TRILHA_RE, MAX_FAIXAS_ADE, MAX_SUSPENSOES, MAX_TRILHAS, TIPOS_ABSORCAO } from './modelo.js';

const E = (codigo, caminho, mensagem) => ({ codigo, caminho, mensagem });
const RE_DEC = /^\d{1,3}(\.\d{1,6})?$/;
const decimal = (t) => (typeof t === 'string' && RE_DEC.test(t) ? Number(t) : null);
const inteiro = (v) => (typeof v === 'number' && Number.isSafeInteger(v) ? v : null);
const mesAnoValido = (t) => mesValido(t) && Number(t.slice(0, 4)) >= 2000 && Number(t.slice(0, 4)) <= 2200;

/** Janela `desde`/`ate` (#25) de um mecanismo: formato do mês e ordem das datas. */
function janela(saida, obj, caminho, nome) {
  if (!obj || typeof obj !== 'object') return;
  for (const k of ['desde', 'ate']) {
    if (obj[k] !== undefined && !mesAnoValido(obj[k])) saida.push(E('VIGENCIA_INVALIDA', `${caminho}.${k}`, `${caminho}.${k}: ${citar(obj[k])} não é um mês válido (AAAA-MM, de 2000 a 2200).`));
  }
  if (mesAnoValido(obj.desde) && mesAnoValido(obj.ate) && indiceMes(obj.desde) > indiceMes(obj.ate)) {
    saida.push(E('JANELA_INVALIDA', `${caminho}.desde`, `${caminho}.desde: mecanismo ${citar(nome)}: a data inicial é posterior à final`));
  }
}

function validarAde(saida, cr, regras, p, i) {
  const c = `${cr}.parcelas[${i}]`;
  const nome = String(p.nome ?? '');
  const f = p.faixas;
  if (!Array.isArray(f) || f.length < 1 || f.length > MAX_FAIXAS_ADE) {
    saida.push(E('FORMATO_INVALIDO', `${c}.faixas`, `${c}.faixas: parcela ${citar(nome)}: informe de 1 a ${MAX_FAIXAS_ADE} faixas`));
  } else {
    let anterior = null;
    let ordem = true;
    f.forEach((x, k) => {
      const am = inteiro(x?.avaliacoes_minimas);
      const pct = decimal(x?.pct);
      if (am === null || am < 1 || pct === null || pct <= 0 || pct > 100) {
        saida.push(E('FORMATO_INVALIDO', `${c}.faixas[${k}]`, `${c}.faixas[${k}]: parcela ${citar(nome)}: faixa ${k + 1} incompleta (avaliações inteiras, a partir de 1, e percentual de mais de 0 até 100)`));
        ordem = false;
      } else {
        if (anterior && (am <= anterior.am || pct <= anterior.pct)) ordem = false;
        anterior = { am, pct };
      }
    });
    if (!ordem) saida.push(E('FORMATO_INVALIDO', `${c}.faixas`, `${c}.faixas: parcela ${citar(nome)}: faixas devem ter avaliações e percentuais crescentes`));
  }
  const mes = inteiro(p.mes_avaliacao);
  if (mes === null || mes < 1 || mes > 12) saida.push(E('VALOR_FORA_DO_LIMITE', `${c}.mes_avaliacao`, `${c}.mes_avaliacao: parcela ${citar(nome)}: mês de avaliação deve ser de 1 a 12`));
  const ts = decimal(p.taxa_satisfatoria);
  if (ts === null || ts > 100) saida.push(E('VALOR_FORA_DO_LIMITE', `${c}.taxa_satisfatoria`, `${c}.taxa_satisfatoria: parcela ${citar(nome)}: taxa de avaliações satisfatórias deve ser de 0 a 100%`));
  const pm = decimal(p.pct_do_maximo);
  if (p.pct_do_maximo === '' || p.pct_do_maximo === undefined || p.pct_do_maximo === null) {
    saida.push(E('FORMATO_INVALIDO', `${c}.pct_do_maximo`, `${c}.pct_do_maximo: parcela ${citar(nome)}: informe quanto da tabela vira valor pago (percentual do valor máximo, de 0 a 100%)`));
  } else if (pm === null || pm > 100) {
    saida.push(E('VALOR_FORA_DO_LIMITE', `${c}.pct_do_maximo`, `${c}.pct_do_maximo: parcela ${citar(nome)}: percentual do valor máximo deve ser de 0 a 100%`));
  }
  const teto = p.teto_conjunto;
  if (teto) {
    for (const [k, n] of (Array.isArray(teto.com_parcelas) ? teto.com_parcelas : []).entries()) {
      const alvo = regras.parcelas.find((x) => x.nome === n);
      if (!alvo || alvo.tipo !== 'tempo') saida.push(E('FORMATO_INVALIDO', `${c}.teto_conjunto.com_parcelas[${k}]`, `${c}.teto_conjunto.com_parcelas[${k}]: teto conjunto: ${citar(n)} não é parcela por tempo`));
    }
    const pmax = decimal(teto.pct_max);
    if (pmax === null || pmax <= 0 || pmax > LIMITES.tetoConjuntoPctMax) saida.push(E('VALOR_FORA_DO_LIMITE', `${c}.teto_conjunto.pct_max`, `${c}.teto_conjunto.pct_max: teto conjunto: o percentual máximo deve ser maior que 0 e no máximo 1.000%`));
  }
}

function validarVpni(saida, cr, v) {
  const c = `${cr}.vpni`;
  const t = v.tipos_que_absorvem;
  if (!Array.isArray(t)) {
    saida.push(E('VPNI_INVALIDA', `${c}.tipos_que_absorvem`, `${c}.tipos_que_absorvem: VPNI: informe quais tipos de aumento absorvem (lista vazia = nenhum)`));
  } else {
    t.forEach((x, k) => {
      if (!TIPOS_ABSORCAO.includes(x) || t.indexOf(x) !== k) saida.push(E('VPNI_INVALIDA', `${c}.tipos_que_absorvem`, `${c}.tipos_que_absorvem[${k}]: VPNI: tipo de aumento ${citar(x)} desconhecido ou repetido`));
    });
  }
  const a = decimal(v.absorcao_pct);
  if (a === null || a > 100) saida.push(E('VPNI_INVALIDA', `${c}.absorcao_pct`, `${c}.absorcao_pct: VPNI: absorção deve ser de 0 a 100%`));
  janela(saida, v, c, 'VPNI');
}

/** Erros dos blocos da etapa 3 do estudo, no formato do motor ({ codigo, caminho, mensagem }). Nunca lança. */
export function validarEtapa3(estudo) {
  const saida = [];
  try {
    const mesPosicao = estudo?.estudo?.mes_posicao;
    (estudo?.carreiras ?? []).forEach((car, a) => {
      const idsDaCarreira = new Set();
      (car.cenarios ?? []).forEach((cen, b) => {
        const r = cen.regras;
        if (!r || !Array.isArray(r.trilhas)) return;
        const cr = `carreiras[${a}].cenarios[${b}].regras`;
        if (r.trilhas.length > MAX_TRILHAS) saida.push(E('TRILHA_INVALIDA', `${cr}.trilhas`, `${cr}.trilhas: no máximo ${MAX_TRILHAS} trilhas por cenário`));
        const idNovo = r.trilhas.length > 2 || [1, 2].some((e) => r.trilhas.filter((t) => t.eixo === e).length > 1);
        const vistos = new Set();
        r.trilhas.forEach((t, i) => {
          const c = `${cr}.trilhas[${i}]`;
          // Como no motor (seção 23.4): o formato novo do id só vale quando o cenário usa o que a v1 não aceitava (mais de 2 trilhas
          // ou 2 no mesmo eixo); fora disso o motor valida o id da v1 e nenhum estudo antigo fica inválido.
          if (idNovo && (typeof t.id !== 'string' || !ID_TRILHA_RE.test(t.id) || vistos.has(t.id))) {
            saida.push(E('TRILHA_INVALIDA', `${c}.id`, `${c}.id: trilha: id deve ter de 1 a 20 caracteres a-z, 0-9 e _, único na carreira`));
          }
          vistos.add(t.id);
          idsDaCarreira.add(t.id);
          janela(saida, t, c, t.id);
          if (t.apos_topo) janela(saida, t.apos_topo, `${c}.apos_topo`, `ganho depois do topo (${t.id})`);
        });
        let ades = 0;
        r.parcelas.forEach((p, i) => {
          janela(saida, p, `${cr}.parcelas[${i}]`, p.nome);
          if (p.tipo !== 'faixas_avaliacoes') return;
          ades++;
          if (ades > 1) saida.push(E('FORMATO_INVALIDO', `${cr}.parcelas[${i}]`, `${cr}.parcelas[${i}]: só pode haver uma parcela por faixas de avaliações por cenário`));
          validarAde(saida, cr, r, p, i);
        });
        if (r.vpni) validarVpni(saida, cr, r.vpni);
      });
      const semEstagio = (car.cenarios ?? []).some((cen) => (cen.regras?.parcelas ?? []).some((p) => p.so_apos_estagio === true));
      const susp = car.suspensoes;
      if (Array.isArray(susp)) {
        const cs = `carreiras[${a}].suspensoes`;
        if (susp.length > MAX_SUSPENSOES) saida.push(E('SUSPENSAO_INVALIDA', cs, `${cs}: no máximo ${MAX_SUSPENSOES} suspensões da contagem por carreira`));
        susp.forEach((s, i) => {
          const c = `${cs}[${i}]`;
          const nome = typeof s.nome === 'string' && s.nome.trim() ? s.nome.trim() : `${i + 1}`;
          if (typeof s.nome !== 'string' || s.nome.trim() === '' || s.nome.length > 60) saida.push(E('SUSPENSAO_INVALIDA', `${c}.nome`, `${c}.nome: suspensão ${i + 1}: informe o nome (de 1 a 60 caracteres)`));
          if (!mesAnoValido(s.inicio) || (mesValido(mesPosicao) && indiceMes(s.inicio) <= indiceMes(mesPosicao))) {
            saida.push(E('SUSPENSAO_INVALIDA', `${c}.inicio`, `${c}.inicio: suspensão ${citar(nome)}: o início deve ser depois do mês da posição`));
          }
          const m = inteiro(s.meses);
          if (m === null || m < 1 || m > 120) saida.push(E('SUSPENSAO_INVALIDA', `${c}.meses`, `${c}.meses: suspensão ${citar(nome)}: meses fora do limite (de 1 a 120)`));
          const pct = decimal(s.pct_servidores);
          if (pct === null || pct <= 0 || pct > 100) saida.push(E('SUSPENSAO_INVALIDA', `${c}.pct_servidores`, `${c}.pct_servidores: suspensão ${citar(nome)}: percentual de servidores fora do limite (mais de 0 e até 100)`));
          if (s.inclui_estagio === true && semEstagio) {
            saida.push(E('SUSPENSAO_INVALIDA', `${c}.inclui_estagio`, `${c}.inclui_estagio: suspensão ${citar(nome)}: a suspensão que também para o estágio não pode ser usada junto com parcela paga só depois do estágio.`));
          }
          if (Array.isArray(s.trilhas)) {
            s.trilhas.forEach((id) => {
              if (!idsDaCarreira.has(id)) saida.push(E('SUSPENSAO_INVALIDA', `${c}.trilhas`, `${c}.trilhas: suspensão ${citar(nome)}: a trilha ${citar(id)} não existe`));
            });
          }
        });
      }
    });
  } catch {
    // Estudo malformado: quem avisa é o validador do motor.
  }
  return saida;
}

/**
 * Validação do estudo para a tela: a do motor mais a dos blocos da etapa 3. Um erro nosso não entra quando o motor já deu um erro
 * no mesmo campo (ou dentro dele). `ok` só é verdadeiro sem erro nenhum.
 */
export function validarEstudoNaTela(estudo) {
  const base = validarEstudo(estudo);
  const extra = validarEtapa3(estudo).filter((x) => !base.erros.some((m) => m.caminho === x.caminho || m.caminho.startsWith(`${x.caminho}.`) || m.caminho.startsWith(`${x.caminho}[`)));
  const erros = agruparErrosDaBase(estudo, [...base.erros, ...extra]);
  if (erros.length === base.erros.length && erros.every((e, k) => e === base.erros[k])) return base;
  return { ...base, ok: erros.length === 0, erros };
}

/** Código do erro "a base precisa ser importada de novo": o botão das telas leva à Base, não às regras. */
export const BASE_PRECISA_REIMPORTAR = 'BASE_SEM_COLUNA_DE_TRILHA';

/**
 * Erros da base gravada, em linguagem simples (QA D4): a causa real vem primeiro (a base precisa da coluna `meses_cumpridos_<id>` de
 * cada trilha e deve ser importada de novo) e o erro igual repetido em várias linhas vira um só, com a contagem de linhas.
 */
function agruparErrosDaBase(estudo, erros) {
  const saida = [];
  const causas = [];
  const semColuna = new Set();
  (estudo?.carreiras ?? []).forEach((car, a) => {
    let falta = [];
    try { falta = colunasFaltantesDaBase(car).filter((x) => x.coluna.startsWith(PREFIXO_MESES_CUMPRIDOS)).map((x) => x.coluna); } catch { falta = []; }
    if (!falta.length) return;
    semColuna.add(a);
    causas.push({
      codigo: BASE_PRECISA_REIMPORTAR, caminho: `carreiras[${a}].base.colunas`,
      mensagem: `A base da carreira ${citar(car.nome)} não tem ${falta.length === 1 ? 'a coluna' : 'as colunas'} ${falta.join(', ')}: com mais de uma trilha no mesmo eixo, a base precisa de uma coluna meses_cumpridos_<id> para cada trilha. Importe a planilha da base de novo, na tela Base de servidores.`,
    });
  });
  const grupos = new Map();
  for (const e of erros) {
    const m = /^carreiras\[(\d+)\]\.base\.linhas\[\d+\] \(([^)]+)\): (.*)$/s.exec(e.mensagem);
    if (!m) { saida.push(e); continue; }
    if (semColuna.has(Number(m[1])) && m[2].startsWith(PREFIXO_MESES_CUMPRIDOS)) continue; // a causa já foi dita acima
    const chave = `${m[1]}|${m[2]}|${m[3]}`;
    const g = grupos.get(chave);
    if (g) g.n += 1;
    else { const novo = { e, n: 1, col: m[2], msg: m[3].replace(/\.$/, '') }; grupos.set(chave, novo); saida.push(novo); }
  }
  const final = saida.map((x) => (x.e === undefined ? x : x.n === 1 ? x.e : { ...x.e, mensagem: `Base, coluna ${x.col}: ${x.msg} (em ${x.n} linhas).` }));
  return [...causas, ...final];
}

/** Para onde levar quem precisa corrigir um erro do motor: Configurações para a LRF e o calendário (revisão de QA D2), Carreiras no resto. */
export function destinoDoErro(erro) {
  const c = String(erro?.caminho ?? '');
  if (/^estudo\.(lrf|calendario)(\.|\[|$)/.test(c)) return { rota: '#/configuracoes', rotulo: 'Ir para Configurações', rotuloCorrigir: 'Corrigir em Configurações' };
  return { rota: '#/carreiras', rotulo: 'Ir para Carreiras', rotuloCorrigir: 'Corrigir regras' };
}
