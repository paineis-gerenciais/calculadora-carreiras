// Histórico do estudo (ADR 0002, 3.5): últimas gravações, com data, ação e rótulo de quem gravou. Só o Editor vê.
import { botao, esqueletos, faixa, tabela, comoCartoes, vazio } from '../componentes.js';
import { criar, esvaziar } from '../dom.js';
import { estado } from '../estado.js';
import { dataHora } from '../formatar.js';
import { podeVerHistorico } from '../perfil.js';
import { lerTrilha, textoDaAcao, textoDosCampos } from '../trilha.js';

/** Impressão digital da linha; na migração da v1 mostra as duas (ADR 0002, 2.3). */
export function celulaImpressao(e) {
  if (e.acao === 'migrar_v1_v2' && e.impressaoV1) return `v1: ${e.impressaoV1}; v2: ${e.impressao ?? '—'}`;
  return e.impressao ?? '—';
}

/** Ação e, quando a entrada traz, o que mudou (ex.: "Salvou alterações. Mudou: limite da LRF."). */
export function textoDaAcaoCompleta(e) {
  const base = textoDaAcao(e.acao);
  const campos = ['salvar', 'importar_base', 'importar_inativos'].includes(e.acao) ? textoDosCampos(e.campos) : null;
  return campos ? `${base}. ${campos}` : base;
}

export async function telaHistorico(container) {
  if (!podeVerHistorico()) {
    container.append(vazio('Tela só para o Editor', 'O Histórico do estudo é visto apenas por quem edita.'));
    return;
  }
  const area = criar('div', { class: 'historico', id: 'historico' });
  container.append(
    criar('p', { class: 'muted' }, 'Últimas gravações deste estudo: quando, o que foi feito e quem gravou. Mostra no máximo 50 registros.'), area);
  const desenhar = async () => {
    esvaziar(area);
    area.append(esqueletos(3));
    const id = estado.id;
    if (!id) { esvaziar(area); area.append(vazio('Estudo ainda não gravado', 'O Histórico aparece depois da primeira gravação no banco de dados.')); return; }
    const r = await lerTrilha(id);
    esvaziar(area);
    if (!r.ok) {
      area.append(faixa('erro', criar('strong', {}, 'Não foi possível mostrar o Histórico.'), ' ', r.mensagem, ' ',
        botao('Tentar de novo', { aoClicar: desenhar, atributos: { id: 'btn-historico-de-novo' } })));
      return;
    }
    if (!r.entradas.length) { area.append(vazio('Sem registros', 'Este estudo ainda não tem gravações registradas.')); return; }
    area.append(comoCartoes(tabela({
      legenda: 'Histórico de gravações do estudo',
      colunas: [{ texto: 'Data e hora' }, { texto: 'Ação' }, { texto: 'Quem' }, { texto: 'Impressão digital' }],
      linhas: r.entradas.slice(0, 50).map((e) => [dataHora(e.em), textoDaAcaoCompleta(e), e.rotulo || 'Sem rótulo', celulaImpressao(e)]),
      cabecalhoLinha: false,
    })));
  };
  await desenhar();
}
