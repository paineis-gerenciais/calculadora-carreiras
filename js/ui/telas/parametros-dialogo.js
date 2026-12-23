// Diálogo "Parâmetros do estudo" (mês da posição, horizonte, encargos, 13º, 1/3 de férias, taxa de saída, notas). Usado em
// Cenários (v2) e em "Projeção e propostas" (v1). Valida o estudo candidato antes de aplicar; ao aplicar, chama `recalcular`.
import { validarEstudo } from '../../motor/validacao.js';
import { abrirDialogo, campo, faixa } from '../componentes.js';
import { criar, esvaziar } from '../dom.js';
import { editar, estado } from '../estado.js';
import { campoParaDecimal, decimalParaCampo } from '../formatar.js';
import { copia, lerRotulos } from '../modelo.js';

export function dialogoParametros(recalcular) {
  const e = estado.estudo.estudo;
  const campos = {};
  const f = (chave, opts) => { campos[chave] = campo(opts); return campos[chave].no; };
  const msg = criar('div', { class: 'dialogo-msg' });
  const mesesFerias = campo({
    rotulo: 'Férias concentradas: meses e percentuais (ex.: 1=50; 7=50)', valor: e.ferias_terco.meses.map((m) => `${m.mes}=${decimalParaCampo(m.percentual)}`).join('; '),
    ajuda: 'Só vale na distribuição "concentrada". Os percentuais devem somar 100.',
  });
  const corpo = criar('div', { class: 'grade-dialogo' }, msg,
    f('nome', { rotulo: 'Nome do estudo', valor: e.nome, maxlength: 80 }),
    f('mes', { rotulo: 'Mês da posição da base (AAAA-MM)', valor: e.mes_posicao }),
    f('ex', { rotulo: 'Horizonte (exercícios)', valor: String(e.exercicios), inputmode: 'numeric', ajuda: 'De 3 a 30, contados do exercício da vigência.' }),
    f('enc', { rotulo: 'Encargos patronais (%)', valor: decimalParaCampo(e.encargos_patronais), inputmode: 'decimal' }),
    f('saida', { rotulo: 'Taxa anual de saída (%)', valor: decimalParaCampo(e.taxa_saida_anual), inputmode: 'decimal', ajuda: 'De 0 a 50. A mesma para todas as linhas e cenários.' }),
    f('d13', { rotulo: 'Calcular o 13º salário', tipo: 'caixa', valor: e.decimo_terceiro.ativo }),
    f('d13mes', { rotulo: 'Mês da 1ª parcela do 13º (vazio = tudo em dezembro)', valor: e.decimo_terceiro.mes_primeira_parcela === null ? '' : String(e.decimo_terceiro.mes_primeira_parcela), inputmode: 'numeric' }),
    f('d13pct', { rotulo: 'Percentual da 1ª parcela do 13º (%)', valor: decimalParaCampo(e.decimo_terceiro.pct_primeira_parcela), inputmode: 'decimal' }),
    f('fer', { rotulo: 'Calcular o adicional de 1/3 de férias', tipo: 'caixa', valor: e.ferias_terco.ativo }),
    f('ferdist', { rotulo: 'Distribuição das férias no ano', tipo: 'selecao', valor: e.ferias_terco.distribuicao, opcoes: [{ valor: 'uniforme', texto: 'Uniforme (1/12 por mês)' }, { valor: 'concentrada', texto: 'Concentrada em meses' }] }),
    mesesFerias.no,
    f('e13', { rotulo: 'Encargos incidem sobre o 13º', tipo: 'caixa', valor: e.encargos_incidem.decimo_terceiro }),
    f('efe', { rotulo: 'Encargos incidem sobre o 1/3 de férias', tipo: 'caixa', valor: e.encargos_incidem.terco_ferias }),
    f('fixa', { rotulo: 'A parcela fixa em reais integra a remuneração (13º e 1/3)', tipo: 'caixa', valor: e.fixa_integra_remuneracao }),
    f('notas', { rotulo: 'Notas livres (sem nomes de pessoas)', tipo: 'area', valor: e.notas, linhas: 3 }));
  abrirDialogo({
    titulo: 'Parâmetros do estudo', largo: true, corpo,
    acoes: [{ texto: 'Cancelar' }, {
      texto: 'Aplicar', variante: 'prim', manter: true,
      aoClicar: (fechar) => {
        esvaziar(msg);
        const v = (k) => campos[k].entrada;
        const num = (t) => (/^\d+$/.test(t.trim()) ? Number(t.trim()) : t.trim());
        const meses = lerRotulos(mesesFerias.entrada.value).map((p) => {
          const [m, pc] = p.split('=');
          return { mes: num(m ?? ''), percentual: campoParaDecimal(pc ?? '') };
        }).filter((x) => x.mes !== '');
        const cand = copia(estado.estudo);
        Object.assign(cand.estudo, {
          nome: v('nome').value.trim(), mes_posicao: v('mes').value.trim(), exercicios: num(v('ex').value),
          encargos_patronais: campoParaDecimal(v('enc').value), taxa_saida_anual: campoParaDecimal(v('saida').value),
          decimo_terceiro: { ativo: v('d13').checked, mes_primeira_parcela: v('d13mes').value.trim() === '' ? null : num(v('d13mes').value), pct_primeira_parcela: campoParaDecimal(v('d13pct').value) },
          ferias_terco: { ativo: v('fer').checked, distribuicao: v('ferdist').value, meses: v('ferdist').value === 'uniforme' ? [] : meses },
          encargos_incidem: { decimo_terceiro: v('e13').checked, terco_ferias: v('efe').checked },
          fixa_integra_remuneracao: v('fixa').checked, notas: v('notas').value,
        });
        const val = validarEstudo(cand);
        if (!val.ok) {
          msg.append(faixa('erro', criar('strong', {}, `${val.erros.length} ${val.erros.length === 1 ? 'problema' : 'problemas'}:`),
            criar('ul', { class: 'lista-simples' }, val.erros.slice(0, 6).map((x) => criar('li', {}, x.mensagem)))));
          return false;
        }
        editar((x) => { x.estudo = cand.estudo; });
        fechar();
        recalcular();
        return undefined;
      },
    }],
  });
}
