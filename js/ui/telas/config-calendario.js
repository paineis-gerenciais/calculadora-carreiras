// Cartão "Mandato e eleições" da tela Configurações (etapa 7, PR 1, #17; regras de população e fiscal, seções 8.4 e 21.1 e 21.2). As datas
// são SUGERIDAS pela função `sugerirCalendario` do motor e só valem depois que o usuário as CONFIRMA: o clique grava `confirmado_em` (o
// motor não lê o relógio) e qualquer mudança nas datas volta o campo para `null`. Sem confirmação, nenhum alerta de calendário é calculado.
import { botao, campo, confirmar, faixa, selo } from '../componentes.js';
import { criar } from '../dom.js';
import { editar, estado } from '../estado.js';
import { campoParaDecimal, decimalParaCampo } from '../formatar.js';
import { podeEditar } from '../perfil.js';
import { sugerirCalendario } from '../../motor/lrf.js';
import { dataBr, hoje, janelaDaSugestao } from '../lrf-formato.js';

export const AVISO_SUGESTAO = 'Datas sugeridas pelo app: eleição no primeiro domingo de outubro e posse pela esfera. Confira com o calendário eleitoral do seu ente antes de confirmar.';
export const AVISO_NAO_CONFIRMADO = 'Datas ainda não confirmadas: os alertas de calendário (180 dias antes do fim do mandato, revisão geral e nomeações em período eleitoral) só aparecem depois da confirmação.';

const PREFIXO = 'estudo.calendario';
const C = (e) => (e.estudo.calendario ??= {});
const calAtual = () => estado.estudo?.estudo?.calendario ?? {};
const inteiroOuTexto = (v) => (/^\d{1,4}$/.test(v.trim()) ? Number(v.trim()) : v.trim());

/** Limpa o bloco quando ele ficou sem nenhum campo preenchido (o motor trata ausente como sem efeito). */
function aparar(e) {
  const c = e.estudo.calendario;
  if (c && !c.fim_mandato && !(c.eleicoes ?? []).length && !(c.indice_recomposicao_pct ?? []).length && c.duracao_mandato_anos === undefined && !c.confirmado_em) delete e.estudo.calendario;
}

export function cartaoCalendario() {
  const editavel = podeEditar();
  const msg = criar('div', { class: 'msg-calendario', id: 'msg-calendario' });
  const campos = new Map();
  let cartao;
  const redesenhar = () => { const novo = montar(); cartao.replaceWith(novo); cartao = novo; };
  const mostrarErros = (r) => {
    msg.replaceChildren();
    for (const c of campos.values()) c.definirErro('');
    const erros = (r?.erros ?? []).filter((x) => String(x.caminho ?? '').startsWith(PREFIXO));
    const soltos = [];
    for (const x of erros) { const c = campos.get(x.caminho); if (c) c.definirErro(x.mensagem); else soltos.push(x); }
    if (soltos.length) msg.append(faixa('erro', soltos[0].mensagem));
  };
  /** Edita as DATAS: a confirmação some, e o motor volta a tratar as datas como sugestão. */
  const editarDatas = (fn) => { const r = editar((e) => { fn(e); const c = e.estudo.calendario; if (c) c.confirmado_em = null; aparar(e); }); mostrarErros(r); pintar(); return r; };
  const editarOutro = (fn) => { const r = editar((e) => { fn(e); aparar(e); }); mostrarErros(r); return r; };
  let pintar = () => {}; // atualiza o estado e o botão de confirmar sem refazer o cartão (o foco e os erros dos campos ficam)

  /** Campo com rótulo visível curto; o nome acessível leva também o item ("Eleição 1: eleição"). */
  const comNome = (c, nomeAcessivel) => { c.entrada.setAttribute('aria-label', nomeAcessivel); return c; };

  function listaEleicoes(itens) {
    const lista = (e) => (C(e).eleicoes ??= []);
    const linhas = itens.map((x, i) => {
      const caminho = `${PREFIXO}.eleicoes[${i}]`;
      const el = comNome(campo({ rotulo: 'Eleição', valor: x.data_eleicao ?? '', placeholder: 'AAAA-MM-DD', desabilitado: !editavel,
        aoMudar: (v) => { editarDatas((e) => { const it = lista(e)[i]; it.data_eleicao = v.trim(); it.origem = 'informada'; }); } }), `Eleição ${i + 1}: data da eleição (AAAA-MM-DD)`);
      const po = comNome(campo({ rotulo: 'Posse', valor: x.data_posse ?? '', placeholder: 'AAAA-MM-DD', desabilitado: !editavel,
        aoMudar: (v) => { editarDatas((e) => { const it = lista(e)[i]; it.data_posse = v.trim(); it.origem = 'informada'; }); } }), `Eleição ${i + 1}: data da posse (AAAA-MM-DD)`);
      campos.set(`${caminho}.data_eleicao`, el);
      campos.set(`${caminho}.data_posse`, po);
      const rem = botao('Remover', { grava: true, atributos: { 'aria-label': `Remover a eleição ${i + 1}` }, aoClicar: async () => {
        if (!(await confirmar({ titulo: 'Remover esta eleição?', texto: `A eleição de ${dataBr(x.data_eleicao) || '(sem data)'} sai do calendário e a confirmação das datas é desfeita.`, confirmar: 'Remover', perigo: true }))) return;
        editarDatas((e) => { lista(e).splice(i, 1); if (!lista(e).length) delete C(e).eleicoes; });
        redesenhar();
      } });
      return criar('li', { class: 'linha-lrf' }, criar('span', { class: 'etiqueta' }, `Eleição ${i + 1}: ${x.origem === 'informada' ? 'informada por você' : 'sugerida pelo app'}`), el.no, po.no, editavel ? rem : null);
    });
    const add = botao('Adicionar eleição', { grava: true, desabilitado: itens.length >= 10, atributos: { id: 'btn-cal-eleicao' }, aoClicar: () => {
      editarDatas((e) => { lista(e).push({ data_eleicao: '', data_posse: '', origem: 'informada' }); });
      redesenhar();
    } });
    return criar('div', { class: 'lista-lrf', id: 'lista-cal-eleicoes' }, criar('h4', {}, 'Eleições e posses'),
      criar('p', { class: 'small muted' }, 'Uma linha por eleição, com a data da eleição e a da posse dos eleitos, no formato AAAA-MM-DD.'),
      itens.length ? criar('ul', { class: 'lista-sem-marcador' }, linhas) : criar('p', { class: 'small muted' }, 'Nenhuma eleição informada.'),
      editavel ? criar('div', { class: 'acoes' }, add) : null);
  }

  function listaIndice(itens) {
    const lista = (e) => (C(e).indice_recomposicao_pct ??= []);
    const linhas = itens.map((x, i) => {
      const caminho = `${PREFIXO}.indice_recomposicao_pct[${i}]`;
      const ex = comNome(campo({ rotulo: 'Ano da eleição', valor: String(x.exercicio ?? ''), inputmode: 'numeric', desabilitado: !editavel,
        aoMudar: (v) => { editarOutro((e) => { lista(e)[i].exercicio = inteiroOuTexto(v); }); } }), `Índice ${i + 1}: ano da eleição`);
      const pc = comNome(campo({ rotulo: 'Inflação do ano (%)', valor: decimalParaCampo(x.percentual ?? ''), inputmode: 'decimal', desabilitado: !editavel,
        aoMudar: (v) => { editarOutro((e) => { lista(e)[i].percentual = campoParaDecimal(v); }); } }), `Índice ${i + 1}: inflação do ano (%)`);
      campos.set(`${caminho}.exercicio`, ex);
      campos.set(`${caminho}.percentual`, pc);
      const rem = botao('Remover', { grava: true, atributos: { 'aria-label': `Remover o índice ${i + 1}` }, aoClicar: async () => {
        if ((x.exercicio !== '' || x.percentual !== '') && !(await confirmar({ titulo: 'Remover este índice?', texto: `O índice de ${x.exercicio || '(sem ano)'} sai da lista.`, confirmar: 'Remover', perigo: true }))) return;
        editarOutro((e) => { lista(e).splice(i, 1); if (!lista(e).length) delete C(e).indice_recomposicao_pct; });
        redesenhar();
      } });
      return criar('li', { class: 'linha-lrf' }, ex.no, pc.no, editavel ? rem : null);
    });
    const add = botao('Adicionar índice', { grava: true, desabilitado: itens.length >= 10, atributos: { id: 'btn-cal-indice' }, aoClicar: () => {
      editarOutro((e) => { lista(e).push({ exercicio: '', percentual: '' }); });
      redesenhar();
    } });
    return criar('div', { class: 'lista-lrf', id: 'lista-cal-indice' }, criar('h4', {}, 'Inflação do ano da eleição (opcional)'),
      criar('p', { class: 'small muted' }, 'Para comparar a revisão geral com a recomposição da perda de poder aquisitivo (Lei 9.504, art. 73, VIII). Sem ela, o aviso de revisão só informa.'),
      itens.length ? criar('ul', { class: 'lista-sem-marcador' }, linhas) : null,
      editavel ? criar('div', { class: 'acoes' }, add) : null);
  }

  /** Fontes da sugestão (norma e se é fato ou hipótese), com o selo "a conferir" (revisão de segurança A8-3). */
  function blocoFontes() {
    let fontes = [];
    const e0 = estado.estudo.estudo;
    const esfera = e0.lrf?.esfera;
    if (esfera) { try { fontes = sugerirCalendario({ esfera, ...janelaDaSugestao(e0.mes_posicao, e0.exercicios) }).fontes; } catch { fontes = []; } }
    fontes = [...fontes, { norma: 'LRF, art. 21 (aumento de despesa com pessoal nos 180 dias antes do fim do mandato)', rotulo: 'FATO' },
      { norma: 'Lei 9.504/1997, art. 73, V e VIII (nomeações e revisão geral no período eleitoral)', rotulo: 'FATO' }];
    return criar('details', { class: 'recolhida', id: 'cal-fontes' }, criar('summary', {}, 'Base legal das datas e dos alertas ', selo('a conferir', 'aviso')),
      criar('div', { class: 'recolhida-corpo' }, criar('ul', {}, fontes.map((f) => criar('li', { class: 'small' }, `${f.norma} `, selo(f.rotulo === 'FATO' ? 'fato' : 'hipótese', f.rotulo === 'FATO' ? 'info' : 'aviso'))))));
  }

  function montar() {
    campos.clear();
    const a = calAtual();
    const status = criar('div', { class: 'cal-status', id: 'cal-status', role: 'status' }); // anuncia quando a confirmação cai
    const cabeca = criar('div', { class: 'cartao-titulo' }, criar('h2', { id: 'h-cfg-calendario' }, 'Mandato e eleições'));

    const fim = campo({ rotulo: 'Fim do mandato do titular do Poder (AAAA-MM-DD)', valor: a.fim_mandato ?? '', placeholder: 'AAAA-MM-DD', classe: 'campo-curto', desabilitado: !editavel,
      ajuda: 'Os alertas de aumento de despesa olham os 180 dias antes dessa data (LRF, art. 21).',
      aoMudar: (v) => { editarDatas((e) => { if (v.trim()) C(e).fim_mandato = v.trim(); else delete C(e).fim_mandato; }); } });
    fim.entrada.setAttribute('data-cal-fim', '');
    campos.set(`${PREFIXO}.fim_mandato`, fim);
    const dur = campo({ rotulo: 'Duração do mandato (anos)', valor: String(a.duracao_mandato_anos ?? 4), inputmode: 'numeric', classe: 'campo-curto', desabilitado: !editavel,
      ajuda: 'De 1 a 8. Os mandatos seguintes dentro do horizonte seguem essa duração. O padrão é 4.',
      aoMudar: (v) => { editarDatas((e) => { const n = inteiroOuTexto(v); if (n === 4) delete C(e).duracao_mandato_anos; else C(e).duracao_mandato_anos = n; }); } });
    dur.entrada.setAttribute('data-cal-duracao', '');
    campos.set(`${PREFIXO}.duracao_mandato_anos`, dur);

    const temDatasAgora = () => { const b = calAtual(); return Boolean(b.fim_mandato) || (b.eleicoes ?? []).length > 0; };
    const sugerir = botao(temDatasAgora() ? 'Gerar datas de novo' : 'Sugerir datas', { grava: true, atributos: { id: 'btn-cal-sugerir' }, aoClicar: async () => {
      msg.replaceChildren();
      const e0 = estado.estudo.estudo;
      const esfera = e0.lrf?.esfera; // lido no clique: o cartão da LRF pode ter mudado a esfera depois que este foi desenhado
      if (!esfera) { msg.append(faixa('aviso', 'Escolha a esfera (União, estado ou município) no cartão "Limites da LRF" para sugerir as datas.')); return; }
      if (temDatasAgora() && !(await confirmar({ titulo: 'Gerar as datas de novo?', texto: 'As datas atuais serão trocadas pelas sugeridas e a confirmação será desfeita.', confirmar: 'Gerar de novo' }))) return;
      let s;
      try { s = sugerirCalendario({ esfera, ...janelaDaSugestao(e0.mes_posicao, e0.exercicios), duracao_mandato_anos: calAtual().duracao_mandato_anos ?? 4 }); } catch (err) { msg.append(faixa('erro', err?.erros?.[0]?.mensagem ?? err?.mensagem ?? 'Não foi possível sugerir as datas.')); return; }
      editarDatas((e) => { const c = C(e); if (s.fim_mandato) c.fim_mandato = s.fim_mandato; else delete c.fim_mandato; c.eleicoes = s.eleicoes.map((x) => ({ ...x })); if (!c.eleicoes.length) delete c.eleicoes; });
      redesenhar();
    } });
    const confirmarBt = botao('Confirmo estas datas', { variante: 'prim', grava: true, atributos: { id: 'btn-cal-confirmar' }, aoClicar: () => {
      mostrarErros(editar((e) => { C(e).confirmado_em = hoje(); }));
      pintar();
    } });
    pintar = () => {
      const b = calAtual();
      const tem = Boolean(b.fim_mandato) || (b.eleicoes ?? []).length > 0;
      const ok = Boolean(b.confirmado_em);
      status.replaceChildren(
        ok ? criar('p', { class: 'small', id: 'cal-aviso-estado' }, selo(`Datas confirmadas em ${dataBr(b.confirmado_em)}`, 'ok'), ' Confirmadas pelo usuário. Os alertas de calendário valem.')
          : tem ? criar('p', { class: 'small', id: 'cal-aviso-estado' }, selo('Datas não confirmadas', 'aviso'), ` ${AVISO_NAO_CONFIRMADO}`)
            : criar('p', { class: 'small', id: 'cal-aviso-estado' }, selo('Sem datas', 'neutro'), ' Sugira as datas ou informe-as abaixo.'),
        ...(tem && !ok ? [criar('p', { class: 'small' }, selo('Sugestão', 'aviso'), ` ${AVISO_SUGESTAO}`)] : []));
      confirmarBt.disabled = !tem || ok;
    };
    pintar();

    return criar('section', { class: 'cartao cartao-v2', 'aria-labelledby': 'h-cfg-calendario', id: 'cartao-calendario' }, cabeca,
      criar('p', {}, 'Datas do fim do mandato e das eleições, para avisar quando um aumento cai em período vedado. O app sugere; só vale depois que você confirma.'),
      status,
      editavel ? criar('div', { class: 'acoes acoes-calendario' }, sugerir, confirmarBt) : criar('p', { class: 'small muted' }, 'Só o Editor pode mudar estas datas.'),
      msg, fim.no, dur.no, listaEleicoes(a.eleicoes ?? []), listaIndice(a.indice_recomposicao_pct ?? []), blocoFontes());
  }
  cartao = montar();
  return cartao;
}
