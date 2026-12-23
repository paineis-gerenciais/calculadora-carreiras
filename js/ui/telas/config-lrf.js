// Cartão "Limites da LRF" da tela Configurações (etapa 7, PR 1, #17; regras de população e fiscal, seção 8.1 e 8.2). Liga a verificação,
// escolhe esfera e Poder, mostra o limite da lei (e deixa substituí-lo), recebe a RCL, a despesa total com pessoal (DTP) e as listas por
// exercício. A ferramenta informa; quem decide é o órgão. A validação vem do motor: a mensagem dele aparece no campo ou no cartão.
// Só escreve no estudo as chaves que o usuário preencheu (vazio apaga a chave), para o motor aplicar os padrões dele.
import { botao, campo, confirmar, faixa, selo } from '../componentes.js';
import { criar } from '../dom.js';
import { limiteDaLei } from '../lrf-formato.js';
import { editar, estado } from '../estado.js';
import { campoParaDecimal, decimalParaCampo } from '../formatar.js';
import { podeEditar } from '../perfil.js';

export const ESFERAS = [{ valor: 'uniao', texto: 'União' }, { valor: 'estado', texto: 'Estado' }, { valor: 'municipio', texto: 'Município' }];
const PODERES = {
  uniao: [{ valor: 'legislativo', texto: 'Legislativo (com Tribunal de Contas)' }, { valor: 'judiciario', texto: 'Judiciário' }, { valor: 'executivo', texto: 'Executivo' }, { valor: 'ministerio_publico', texto: 'Ministério Público' }],
  estado: [{ valor: 'legislativo', texto: 'Legislativo (com Tribunal de Contas)' }, { valor: 'judiciario', texto: 'Judiciário' }, { valor: 'executivo', texto: 'Executivo' }, { valor: 'ministerio_publico', texto: 'Ministério Público' }],
  municipio: [{ valor: 'legislativo', texto: 'Legislativo (com Tribunal de Contas)' }, { valor: 'executivo', texto: 'Executivo' }],
};
export const AVISO_RCL_CONSTANTE = 'RCL constante: sem crescimento informado, a receita fica igual à da base em todos os exercícios.';
export const AVISO_SO_O_ESTUDO = 'Só o estudo: sem as outras despesas com pessoal do Poder, o total só tem as carreiras do estudo e tende a ficar abaixo do real.';
export const AVISO_LEI = 'Texto da lei a conferir pelo usuário antes de qualquer uso oficial. A ferramenta informa; a decisão é do órgão.';

const PREFIXO = 'estudo.lrf';
/** Bloco `estudo.lrf` aberto para edição (criado só com `ativo`). */
const L = (e) => (e.estudo.lrf ??= { ativo: false });
const lrfAtual = () => estado.estudo?.estudo?.lrf ?? {};

/** "2028" vira o número 2028; outro texto fica como está (o motor recusa e o campo mostra o motivo). */
const inteiroOuTexto = (v) => (/^\d{1,4}$/.test(v.trim()) ? Number(v.trim()) : v.trim());
/** Remove a chave quando o texto está vazio; senão grava `v`. */
const gravar = (obj, chave, v) => { if (v === '' || v === null || v === undefined) delete obj[chave]; else obj[chave] = v; };

export function cartaoLrf() {
  const editavel = podeEditar();
  const msg = criar('div', { class: 'msg-lrf', id: 'msg-lrf' });
  const campos = new Map(); // caminho do motor -> campo (para mostrar o erro no lugar certo)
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
  const aplicar = (fn) => mostrarErros(editar(fn));

  /** Campo de texto ligado a uma chave simples do bloco (`lrf.<chave>`), com conversão de entrada e saída. */
  const campoTexto = (chave, rotulo, { ajuda = null, curto = true, dinheiro = false, inputmode = 'decimal', pai = null, caminho = null } = {}) => {
    const alvo = (e) => (pai ? ((L(e)[pai] ??= {})) : L(e));
    const lido = pai ? lrfAtual()[pai]?.[chave] : lrfAtual()[chave];
    const c = campo({
      rotulo, valor: decimalParaCampo(typeof lido === 'string' ? lido : lido == null ? '' : String(lido)), inputmode, classe: curto ? 'campo-curto' : '', desabilitado: !editavel, ajuda,
      aoMudar: (v) => aplicar((e) => {
        const a = alvo(e);
        gravar(a, chave, dinheiro || inputmode === 'decimal' ? campoParaDecimal(v) : v.trim());
        if (pai && !Object.keys(a).length) delete L(e)[pai];
      }),
    });
    campos.set(caminho ?? `${PREFIXO}.${pai ? `${pai}.` : ''}${chave}`, c);
    return c;
  };

  /** Lista `{exercicio, valor}` em `lrf.<pai>.<chave>` (ou `lrf.<chave>`): linhas com ano e valor, adicionar e remover (com confirmação). */
  const listaAnoValor = ({ id, titulo, chave, pai = null, ajuda, campoChave = 'exercicio', rotuloChave = 'exercício', cabeca = 'Adicionar exercício', vazioTxt = 'Nenhum exercício informado.', placeholder = null }) => {
    const ler = () => (pai ? lrfAtual()[pai]?.[chave] : lrfAtual()[chave]) ?? [];
    const lista = (e) => { const a = pai ? ((L(e)[pai] ??= {})) : L(e); return (a[chave] ??= []); };
    const caminho = `${PREFIXO}.${pai ? `${pai}.` : ''}${chave}`;
    const itens = ler();
    const linhas = itens.map((x, i) => {
      const ano = campo({ rotulo: rotuloChave.charAt(0).toUpperCase() + rotuloChave.slice(1), valor: String(x[campoChave] ?? ''), placeholder, inputmode: campoChave === 'mes' ? null : 'numeric', desabilitado: !editavel, aoMudar: (v) => aplicar((e) => { lista(e)[i][campoChave] = campoChave === 'mes' ? v.trim() : inteiroOuTexto(v); }) });
      const val = campo({ rotulo: 'Valor (R$)', valor: decimalParaCampo(x.valor ?? ''), inputmode: 'decimal', desabilitado: !editavel, aoMudar: (v) => aplicar((e) => { lista(e)[i].valor = campoParaDecimal(v); }) });
      ano.entrada.setAttribute('aria-label', `${titulo}, item ${i + 1}: ${rotuloChave}`);
      val.entrada.setAttribute('aria-label', `${titulo}, item ${i + 1}: valor em reais`);
      campos.set(`${caminho}[${i}].${campoChave}`, ano);
      campos.set(`${caminho}[${i}].valor`, val);
      const rem = botao('Remover', { variante: 'fant', grava: true, atributos: { 'aria-label': `Remover ${titulo}, item ${i + 1}` }, aoClicar: async () => {
        if ((x[campoChave] !== '' || x.valor !== '') && !(await confirmar({ titulo: 'Remover este item?', texto: `O item ${x[campoChave] || '(vazio)'} sai da lista "${titulo}".`, confirmar: 'Remover', perigo: true }))) return;
        aplicar((e) => { lista(e).splice(i, 1); const a = pai ? L(e)[pai] : L(e); if (!a[chave].length) delete a[chave]; if (pai && !Object.keys(a).length) delete L(e)[pai]; });
        redesenhar();
      } });
      return criar('li', { class: 'linha-lrf' }, ano.no, val.no, editavel ? rem : null);
    });
    const adicionar = botao(cabeca, { grava: true, atributos: { id: `btn-lrf-${id}` }, aoClicar: () => {
      aplicar((e) => { lista(e).push({ [campoChave]: '', valor: '' }); });
      redesenhar();
    } });
    return criar('div', { class: 'lista-lrf', id: `lista-lrf-${id}` }, criar('h4', {}, titulo), criar('p', { class: 'small muted' }, ajuda),
      itens.length ? criar('ul', { class: 'lista-sem-marcador' }, linhas) : criar('p', { class: 'small muted' }, vazioTxt),
      editavel ? criar('div', { class: 'acoes' }, adicionar) : null);
  };

  function montar() {
    campos.clear();
    const a = lrfAtual();
    const liga = campo({
      rotulo: 'Verificar os limites da LRF', tipo: 'caixa', valor: Boolean(a.ativo), classe: 'interruptor', desabilitado: !editavel,
      aoMudar: (v) => { aplicar((e) => { L(e).ativo = v; }); redesenhar(); },
    });
    liga.entrada.setAttribute('data-lrf-ativo', '');
    const seloEstado = a.ativo ? selo('Ligado', 'ok') : selo('Desligado', 'neutro');
    const cabeca = criar('div', { class: 'cartao-titulo' }, criar('h2', { id: 'h-cfg-lrf' }, 'Limites da LRF'), seloEstado);
    const corpo = criar('div', { class: 'lrf-campos' });
    corpo.hidden = !a.ativo;

    const esfera = campo({
      rotulo: 'Esfera', tipo: 'selecao', valor: a.esfera ?? '', desabilitado: !editavel,
      opcoes: [{ valor: '', texto: 'Escolha a esfera' }, ...ESFERAS],
      aoMudar: (v) => { aplicar((e) => { const l = L(e); gravar(l, 'esfera', v); if (!PODERES[v]?.some((p) => p.valor === l.poder)) delete l.poder; if (v !== 'estado') delete l.estado_com_tcm; }); redesenhar(); },
    });
    esfera.entrada.setAttribute('data-lrf-esfera', '');
    campos.set(`${PREFIXO}.esfera`, esfera);
    const poder = campo({
      rotulo: 'Poder ou órgão', tipo: 'selecao', valor: a.poder ?? '', desabilitado: !editavel || !a.esfera,
      opcoes: [{ valor: '', texto: a.esfera ? 'Escolha o Poder' : 'Escolha a esfera antes' }, ...(PODERES[a.esfera] ?? [])],
      ajuda: 'Um estudo trata um Poder. Carreiras de Poderes diferentes pedem estudos diferentes.',
      aoMudar: (v) => { aplicar((e) => { gravar(L(e), 'poder', v); }); redesenhar(); },
    });
    poder.entrada.setAttribute('data-lrf-poder', '');
    campos.set(`${PREFIXO}.poder`, poder);
    const tcm = a.esfera === 'estado' ? campo({
      rotulo: 'O estado tem Tribunal de Contas dos Municípios', tipo: 'caixa', valor: Boolean(a.estado_com_tcm), classe: 'interruptor', desabilitado: !editavel,
      ajuda: 'LRF, art. 20, § 4º: o limite do Legislativo sobe 0,4 ponto e o do Executivo cai 0,4 ponto.',
      aoMudar: (v) => { aplicar((e) => { if (v) L(e).estado_com_tcm = true; else delete L(e).estado_com_tcm; }); redesenhar(); },
    }) : null;
    if (tcm) { tcm.entrada.setAttribute('data-lrf-tcm', ''); campos.set(`${PREFIXO}.estado_com_tcm`, tcm); }

    const lei = limiteDaLei(a.esfera, a.poder, Boolean(a.estado_com_tcm));
    const limite = campoTexto('limite_pct_poder', 'Limite do Poder (% da RCL), se for diferente da lei', {
      ajuda: lei ? `Pela LRF o limite é ${lei}%. Deixe em branco para usar o da lei; preencha se a LDO ou a repartição entre órgãos (art. 20, § 1º) fixar outro.` : 'Pela LRF o limite depende da esfera e do Poder. Preencha só para substituir o da lei.',
    });
    limite.entrada.setAttribute('data-lrf-limite', '');

    const rclBase = campoTexto('base', 'RCL base (R$)', { pai: 'rcl', dinheiro: true, curto: false, ajuda: 'Receita corrente líquida dos 12 meses até a posição da base, ajustada para o limite de pessoal, como no Relatório de Gestão Fiscal do ente.' });
    rclBase.entrada.setAttribute('data-lrf-rcl-base', '');
    const cresc = campoTexto('crescimento_anual', 'Crescimento anual da RCL (%)', { pai: 'rcl', ajuda: 'Vale para os exercícios sem valor informado abaixo. De -50 a 100.' });
    cresc.entrada.setAttribute('data-lrf-rcl-crescimento', '');
    const rotuloRcl = criar('div', { id: 'lrf-rotulo-rcl' });
    if (a.ativo && (a.rcl?.crescimento_anual === undefined || Number(a.rcl.crescimento_anual) === 0) && !(a.rcl?.exercicios ?? []).length) {
      rotuloRcl.append(criar('p', { class: 'small' }, selo('RCL constante', 'aviso'), ` ${AVISO_RCL_CONSTANTE}`));
    }
    const dtpBase = campoTexto('base', 'Despesa total com pessoal na base (R$)', { pai: 'dtp', dinheiro: true, curto: false, ajuda: 'Despesa com pessoal do Poder nos 12 meses até a posição da base (Relatório de Gestão Fiscal). Sem ela, a linha da base mostra "n/d".' });
    dtpBase.entrada.setAttribute('data-lrf-dtp-base', '');
    const rotuloOutras = criar('div', { id: 'lrf-rotulo-outras' });
    if (a.ativo && !(a.dtp?.outras ?? []).length) rotuloOutras.append(criar('p', { class: 'small' }, selo('Só o estudo', 'aviso'), ` ${AVISO_SO_O_ESTUDO}`));
    const naoComp = campoTexto('inativos_nao_computados_pct', 'Proventos de inativos não computados (%)', {
      ajuda: 'De 0 a 100. Parte dos proventos paga por contribuição dos segurados, compensação financeira ou transferência de equilíbrio atuarial (LRF, art. 19, § 1º, VI). Aporte para cobrir déficit não entra aqui (art. 19, § 3º).',
    });
    naoComp.entrada.setAttribute('data-lrf-nao-computados', '');

    corpo.append(...[esfera.no, poder.no, tcm?.no, limite.no].filter(Boolean),
      criar('h3', {}, 'Receita corrente líquida (RCL)'), rclBase.no, cresc.no, rotuloRcl,
      listaAnoValor({ id: 'rcl', titulo: 'RCL prevista por exercício', pai: 'rcl', chave: 'exercicios', ajuda: 'Valor em reais, nominal. Preencha para os exercícios em que você tem previsão; os demais seguem o crescimento acima.' }),
      listaAnoValor({ id: 'quadrimestres', titulo: 'RCL do quadrimestre (RGF)', pai: 'rcl', chave: 'quadrimestres', campoChave: 'mes', rotuloChave: 'mês (AAAA-MM)', cabeca: 'Adicionar quadrimestre', vazioTxt: 'Nenhum quadrimestre informado: a RCL de abril e agosto é estimada (RCL estimada).', placeholder: 'AAAA-MM',
        ajuda: 'Opcional. O valor do Relatório de Gestão Fiscal para abril (04), agosto (08) ou dezembro (12) substitui a estimativa. Sem ele, a RCL de abril e agosto é estimada pelos meses de cada exercício (hipótese do simulador).' }),
      criar('h3', {}, 'Despesa total com pessoal (DTP)'), dtpBase.no,
      listaAnoValor({ id: 'outras', titulo: 'Outras despesas com pessoal do Poder', pai: 'dtp', chave: 'outras', ajuda: 'O que o Poder gasta fora das carreiras do estudo: demais cargos, comissionados, terceirização (LRF, art. 18, § 1º).' }), rotuloOutras,
      listaAnoValor({ id: 'deducoes', titulo: 'Deduções', pai: 'dtp', chave: 'deducoes', ajuda: 'Despesas não computadas no limite (LRF, art. 19, § 1º, I a V). Valor em reais, por exercício.' }),
      naoComp.no);

    const sec = criar('section', { class: 'cartao cartao-v2', 'aria-labelledby': 'h-cfg-lrf', id: 'cartao-lrf' }, cabeca,
      criar('p', {}, 'Compara a despesa total com pessoal (ativos e inativos) com o limite da Lei de Responsabilidade Fiscal, nos quadrimestres de abril, agosto e dezembro. A ferramenta informa; a decisão é do órgão.'),
      liga.no, corpo, criar('p', { class: 'small' }, selo('a conferir', 'aviso'), ` ${AVISO_LEI}`),
      editavel ? null : criar('p', { class: 'small muted' }, 'Só o Editor pode mudar estes valores.'), msg);
    return sec;
  }
  cartao = montar();
  return cartao;
}
