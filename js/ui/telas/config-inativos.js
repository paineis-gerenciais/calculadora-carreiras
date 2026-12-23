// Cartão "Inativos e pensionistas" da tela Configurações (etapa 6, PR 2, #15; regras de população, seções 6.1 e 6.8): liga o bloco,
// escolhe o modo da chave (`somar` é o padrão; `a_parte` mostra um bloco à parte, sem somar aos ativos), a extinção anual dos
// benefícios (0% com aviso) e os encargos sobre proventos (0%). O índice dos sem paridade fica na tela Carreiras (seção 11) e é só
// apontado daqui. A validação vem do motor: a mensagem dele aparece no cartão.
import { campo, faixa, selo } from '../componentes.js';
import { criar } from '../dom.js';
import { editar, estado } from '../estado.js';
import { campoParaDecimal, decimalParaCampo } from '../formatar.js';
import { inativosPadrao } from '../modelo.js';
import { podeEditar } from '../perfil.js';

export const TEXTO_MODO_SOMAR = 'Somar: os inativos e pensionistas entram no total do estudo e no impacto, como mais um componente do custo.';
export const TEXTO_MODO_A_PARTE = 'Conta à parte: os inativos e pensionistas aparecem num bloco próprio, com custo e impacto próprios, e não somam ao total dos ativos.';
export const AVISO_A_PARTE_APOSENTADORIA = 'Com aposentadorias por regra ligadas e a conta à parte, os ativos caem e a despesa migra para o bloco dos inativos: o total dos ativos sozinho não mostra economia real.';

/** Alguma carreira tem aposentadoria por regra ligada? */
export const temAposentadoriaPorRegra = (estudo) => (estudo?.carreiras ?? []).some((c) => c.movimentacao?.aposentadorias?.ativa);

export function cartaoInativos() {
  const ina = () => estado.estudo.estudo.inativos ?? inativosPadrao();
  const editavel = podeEditar();
  const I = (e) => (e.estudo.inativos ??= inativosPadrao());
  const msg = criar('div', { class: 'msg-inativos' });
  const mostrarErros = (r) => {
    msg.replaceChildren();
    const erros = (r?.erros ?? []).filter((x) => String(x.caminho ?? '').startsWith('estudo.inativos'));
    if (erros.length) msg.append(faixa('erro', erros[0].mensagem));
  };
  const aplicar = (fn) => { mostrarErros(editar(fn)); };

  const liga = campo({
    rotulo: 'Incluir inativos e pensionistas no estudo', tipo: 'caixa', valor: ina().ativo, classe: 'interruptor', desabilitado: !editavel,
    aoMudar: (v) => { aplicar((e) => { I(e).ativo = v; }); atualizar(); },
  });
  liga.entrada.setAttribute('data-inativos-ativo', '');
  const modo = campo({
    rotulo: 'Como mostrar a despesa com inativos e pensionistas', tipo: 'selecao', valor: ina().modo, desabilitado: !editavel,
    ajuda: 'Muda o total mostrado no Painel, nos Cenários, no Excel e nos slides.',
    opcoes: [{ valor: 'somar', texto: 'Somar ao total (padrão)' }, { valor: 'a_parte', texto: 'Conta à parte' }],
    aoMudar: (v) => { aplicar((e) => { I(e).modo = v; }); atualizar(); },
  });
  modo.entrada.setAttribute('data-inativos-modo', '');
  const explicacaoModo = criar('p', { class: 'small', id: 'inativos-modo-explicacao' });
  const avisoModo = criar('div', {});
  const extincao = campo({
    rotulo: 'Extinção anual dos benefícios (%)', valor: decimalParaCampo(ina().taxa_extincao_anual), inputmode: 'decimal', classe: 'campo-curto', desabilitado: !editavel,
    ajuda: 'De 0 a 50. Parte dos benefícios acaba a cada ano (óbito sem pensão e fim do direito). O simulador não calcula a pensão que nasce do óbito de um aposentado.',
    aoMudar: (v) => { aplicar((e) => { I(e).taxa_extincao_anual = campoParaDecimal(v); }); atualizar(); },
  });
  const rotuloExtincao = criar('div', {});
  const encargos = campo({
    rotulo: 'Encargos sobre proventos (%)', valor: decimalParaCampo(ina().encargos_pct), inputmode: 'decimal', classe: 'campo-curto', desabilitado: !editavel,
    ajuda: 'De 0 a 100. O padrão é 0: o encargo patronal incide sobre os ativos, não sobre proventos. Informe um valor só se a lei do ente cobrar encargo sobre proventos.',
    aoMudar: (v) => { aplicar((e) => { I(e).encargos_pct = campoParaDecimal(v); }); atualizar(); },
  });
  const corpo = criar('div', { class: 'inativos-campos' });
  const seloEstado = criar('span', {});
  const cabeca = criar('div', { class: 'cartao-titulo' }, criar('h2', { id: 'h-cfg-inativos' }, 'Inativos e pensionistas'), seloEstado);

  function atualizar() {
    const a = ina();
    seloEstado.replaceChildren(a.ativo ? selo('Ligado', 'ok') : selo('Desligado', 'neutro'));
    corpo.hidden = !a.ativo;
    explicacaoModo.textContent = a.modo === 'a_parte' ? TEXTO_MODO_A_PARTE : TEXTO_MODO_SOMAR;
    avisoModo.replaceChildren();
    if (a.modo === 'a_parte' && temAposentadoriaPorRegra(estado.estudo)) avisoModo.append(faixa('aviso', AVISO_A_PARTE_APOSENTADORIA));
    rotuloExtincao.replaceChildren();
    if (a.ativo && Number(a.taxa_extincao_anual || 0) === 0) {
      rotuloExtincao.append(criar('p', { class: 'small', id: 'rotulo-sem-extincao' }, selo('Sem extinção de benefícios', 'aviso'),
        ' Com 0% o número de benefícios fica igual ao longo do horizonte, o que tende a superestimar o custo em prazos longos.'));
    }
  }
  corpo.append(modo.no, explicacaoModo, avisoModo, extincao.no, rotuloExtincao, encargos.no,
    criar('p', { class: 'small muted' }, 'Falta algo? O índice dos benefícios sem paridade fica em Carreiras, seção 11, e a planilha dos inativos em Base, parte Inativos e pensionistas.'));
  atualizar();
  return criar('section', { class: 'cartao cartao-v2', 'aria-labelledby': 'h-cfg-inativos', id: 'cartao-inativos' }, cabeca,
    criar('p', {}, 'Despesa com aposentados e pensionistas. Escolha se ela entra no total ou fica numa conta à parte.'),
    liga.no, corpo, editavel ? null : criar('p', { class: 'small muted' }, 'Só o Editor pode mudar estes valores.'), msg);
}
