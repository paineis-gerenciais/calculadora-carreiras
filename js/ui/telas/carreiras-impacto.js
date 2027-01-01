// Faixa fixa "Impacto da proposta" da tela Carreiras (spec D9 e protótipo carreiras.html): mostra o impacto do último cálculo e o
// botão "Atualizar". Nunca recalcula a cada tecla: quando algo muda, avisa "desatualizado" e espera o clique. Só aparece com uma
// proposta escolhida (o impacto é da proposta em relação ao cenário atual).
import { botao, razao } from '../componentes.js';
import { criar, esvaziar } from '../dom.js';
import { aceitarCusto, custoAlto, custoJaAceito, textoDoAviso } from '../custo-calculo.js';
import { assinar, calcular, cancelarCalculo, estado, resultadoAtual } from '../estado.js';
import { percentual } from '../formatar.js';
import { assinarSelecao, normalizarSelecao, sel } from '../selecao.js';
import { mudancaDoPeriodo, somando } from '../periodo.js';
import { linkRota } from '../dom.js';
import { carreirasSemBase } from './calculo-ui.js';
import { comSinal, dadosDoCenario } from './resultado-v2.js';

/** Monta a faixa em `no`. Devolve a função que a desliga. */
export function faixaImpacto(no) {
  let calculando = false;
  let falha = null;
  let aviso = null; // estimativa de custo alto à espera de "Calcular assim mesmo" ou "Cancelar"
  // Região ao vivo permanente: só o conteúdo muda a cada estado (um nó criado já com o texto final nem sempre é anunciado).
  no.setAttribute('aria-live', 'polite');
  // A reserva de rolagem acompanha a altura real da faixa (texto, período, erro ou aviso de custo mudam a altura).
  const raizCss = document.documentElement.style;
  const medida = new ResizeObserver(() => { raizCss.setProperty('--altura-faixa', `${Math.ceil(no.querySelector('.impacto-faixa')?.getBoundingClientRect().height ?? 0)}px`); });
  medida.observe(no);

  const iniciar = async () => {
    aviso = null;
    falha = null;
    calculando = true;
    desenhar();
    try { await calcular({ forcar: true }); } catch (e) { falha = e?.cancelado ? 'O cálculo foi cancelado.' : (e?.erros?.[0]?.mensagem ?? 'Erro inesperado no cálculo.'); }
    calculando = false;
    desenhar();
    // o botão foi recriado: o foco volta a ele sem rolar a página (CA-11)
    if (!document.activeElement || document.activeElement === document.body) no.querySelector('#btn-atualizar-impacto')?.focus({ preventScroll: true });
  };

  const impactoDoUltimoCalculo = () => {
    const r = resultadoAtual();
    if (!r) return null;
    try {
      const d = dadosDoCenario(r.dados);
      if (!d.proposta) return null;
      return { texto: comSinal(d.impTotal), pct: d.pctTotal === 'n/d' ? 'percentual não se aplica' : percentual(d.pctTotal), velho: r.desatualizado, periodo: somando(r.dados) };
    } catch {
      return null; // proposta criada depois do último cálculo
    }
  };

  function desenhar() {
    esvaziar(no);
    if (!estado.estudo) return;
    normalizarSelecao();
    const cen = estado.estudo.carreiras[sel.a].cenarios[sel.b];
    if (cen.papel !== 'proposta') return;
    const motivo = carreirasSemBase().length ? 'Falta a base de servidores para calcular.' : !estado.validacao.ok ? 'Corrija os problemas das regras para calcular.' : null;
    const imp = impactoDoUltimoCalculo();
    const faixaNo = criar('div', {
      class: 'impacto-faixa', role: 'region', 'aria-label': 'Impacto da proposta',
      'data-velho': imp?.velho ? 'true' : null, 'data-estado': calculando ? 'carregando' : aviso ? 'aviso' : falha ? 'erro' : imp ? 'ok' : 'novo',
    });
    const mudou = imp && !imp.velho && !calculando ? mudancaDoPeriodo(estado.periodo) : null;
    if (mudou) faixaNo.dataset.periodo = 'mudou';
    const rot = (t) => criar('span', { class: 'rot' }, t);
    let corpo;
    if (calculando) corpo = [rot('Impacto da proposta'), criar('br'), criar('strong', {}, 'Calculando…')];
    else if (aviso) corpo = [rot('Impacto da proposta'), criar('br'), criar('span', { class: 'impacto-aviso', role: 'alert', id: 'impacto-aviso-custo' }, ...textoDoAviso(aviso))];
    else if (falha) corpo = [rot('Impacto da proposta'), criar('br'), criar('span', { role: 'alert' }, criar('strong', {}, 'Não foi possível calcular.'), ' ', rot(falha))];
    else if (imp) {
      corpo = [rot(`Impacto da proposta, ${imp.periodo}`), criar('br'), criar('strong', { id: 'impacto-valor' }, imp.texto), ' ', rot(`(${imp.pct})`)];
      if (mudou) {
        corpo.push(criar('br'), criar('span', { class: 'rot rot-velho', id: 'impacto-periodo' },
          `O período mudou: era ${mudou.antes} e agora é ${mudou.depois}. `,
          mudou.motivo ? criar('span', { class: 'impacto-motivo' }, `Motivo: ${mudou.motivo}. `) : null,
          linkRota('Ver no Painel', '#/painel', { class: 'link-sobre-cor' })));
      }
      if (imp.velho) corpo.push(criar('br'), criar('span', { class: 'rot rot-velho', id: 'impacto-velho' }, 'desatualizado: clique em Atualizar'));
    } else corpo = [rot('Impacto da proposta'), criar('br'), criar('strong', {}, 'Ainda não calculado')];
    faixaNo.append(criar('div', {}, ...corpo), criar('span', { class: 'esp' }));
    const sobre = (id) => ({ id, class: 'btn btn-sobre-cor' });
    let b;
    if (aviso) {
      b = botao('Calcular assim mesmo', { variante: 'fant', atributos: sobre('btn-calcular-assim-mesmo'), aoClicar: () => { aceitarCusto(); iniciar(); } });
      faixaNo.append(b, botao('Cancelar', { variante: 'fant', atributos: sobre('btn-cancelar-aviso-custo'), aoClicar: () => { aviso = null; desenhar(); no.querySelector('#btn-atualizar-impacto')?.focus(); } }));
      no.append(faixaNo);
      b.focus();
      return;
    }
    b = botao(calculando ? 'Atualizando…' : 'Atualizar', {
      variante: 'fant', desabilitado: calculando || Boolean(motivo), atributos: sobre('btn-atualizar-impacto'),
      aoClicar: () => {
        const alto = custoJaAceito() ? null : custoAlto(estado.estudo);
        if (alto) { aviso = alto; desenhar(); return; }
        iniciar();
      },
    });
    faixaNo.append(b);
    if (motivo) faixaNo.append(razao(b, motivo)); // Element.append(null) escreveria o texto "null"
    if (calculando) faixaNo.append(botao('Cancelar', { variante: 'fant', atributos: sobre('btn-cancelar-impacto'), aoClicar: () => cancelarCalculo() }));
    no.append(faixaNo);
  }

  desenhar();
  const pararEstado = assinar((tipo) => {
    if (tipo === 'estudo') aviso = null; // o estudo mudou: a estimativa deixou de valer
    if (tipo === 'estudo' || tipo === 'resultado' || tipo === 'periodo') desenhar();
  });
  const pararSelecao = assinarSelecao(desenhar);
  return () => { pararEstado(); pararSelecao(); no.removeAttribute('aria-live'); medida.disconnect(); raizCss.removeProperty('--altura-faixa'); };
}
