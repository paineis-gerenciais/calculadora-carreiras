// Cadastro dos mecanismos da etapa 4 na tela Carreiras (#28, #29, #30): enquadramento avançado da proposta (busca por eixo, saltos por
// tempo no cargo e parcelamento do ganho), eventos do cenário (reinício da contagem e incorporação de parcelas) e cargos com posição
// de ingresso. O JSON gerado segue docs/dados/regras-calculo-v2-carreira.md (seções 14 a 16 e 20); os erros vêm do validador do
// motor (com a mensagem do motor) e aparecem no campo. Valores que a lei da carreira define (tempos, passos, parcelas, posições) começam vazios.
import { acoes, botao, campo, comoCartoes, faixa, razao, selo, semCaminho, subsecao } from '../componentes.js';
import { criar } from '../dom.js';
import { campoParaDecimal, decimalParaCampo } from '../formatar.js';
import {
  MAX_CARGOS, MAX_EVENTOS, MAX_FAIXAS_SALTO, MAX_ITENS_PARCELAMENTO, cargoNovo, eventoNovo, parcelamentoNovo, parcelasIncorporaveis, saltosNovo,
} from '../modelo.js';
import { campoModelo, inteiroOuTexto } from './campos-modelo.js';

/** Aviso de erro de uma lista inteira (ex.: "no máximo 10 eventos"): fica no DOM, com role="alert", e só aparece com erro. */
export function erroDeLista(amb, caminho) {
  const no = criar('div', { class: 'erro-campo', role: 'alert', hidden: true });
  amb.formulario.aoAplicar((erros) => {
    const e = erros.find((x) => x.caminho === caminho);
    no.textContent = e ? semCaminho(e.mensagem) : '';
    no.hidden = !e;
  });
  return no;
}

/** Trecho de texto que é decisão de modelagem do usuário, não regra da lei: selo "Premissa" (texto, não só cor) e o texto. */
export const premissa = (...texto) => criar('span', { class: 'premissa-etapa4' }, selo('Premissa', 'aviso'), ' ', ...texto);

// ----------------------------------------------------------------------------- enquadramento avançado (#28)

/** Valor do select de eixo: '' | '1' | '2'. */
const eixoDoCampo = (v) => (v === '' ? '' : Number(v));

/**
 * Critério de busca, saltos por tempo e parcelamento do ganho do enquadramento da proposta (`base` = caminho do cenário). O critério
 * só vale no enquadramento "menor valor igual ou maior"; saltos e parcelamento valem em qualquer tipo.
 */
export function painelEnquadramentoAvancado(amb, a, b, base) {
  const cen = amb.cenario();
  const enq = cen.enquadramento;
  const E = (e) => e.carreiras[a].cenarios[b].enquadramento;
  const eixos = cen.regras.eixos;
  const opcoesEixo = [{ valor: '', texto: 'Escolha o eixo' }, ...eixos.map((x, k) => ({ valor: String(k + 1), texto: `Eixo ${k + 1}: ${x.nome}` }))];
  const saida = [];

  // (a) critério de busca
  if (enq.tipo === 'menor_valor_igual_ou_maior') {
    const crit = campo({
      rotulo: 'Como procurar a posição de destino', tipo: 'selecao', valor: enq.criterio ?? 'menor_valor',
      opcoes: [
        { valor: 'menor_valor', texto: 'Menor valor igual ou maior, em toda a tabela' },
        { valor: 'busca_por_eixo', texto: 'Busca por eixo: primeiro uma classe, depois a outra' },
      ],
      aoMudar: (v) => {
        amb.mudar((e) => {
          const x = E(e);
          if (v === 'busca_por_eixo') { x.criterio = 'busca_por_eixo'; x.eixo_prioridade = ''; } else { delete x.criterio; delete x.eixo_prioridade; }
        });
        amb.redesenhar();
      },
      ajuda: 'Na busca por eixo a tela percorre as posições do eixo de prioridade, da menor para a maior; em cada uma, o outro eixo. O destino é a primeira posição com valor igual ou maior que o atual. Pode dar um destino diferente do "menor valor" da tabela inteira (modelo do TJMT).',
    });
    amb.formulario.adicionar(`${base}.enquadramento.criterio`, crit);
    saida.push(crit.no);
    if (enq.criterio === 'busca_por_eixo') {
      const prio = campo({
        rotulo: 'Eixo de prioridade da busca', tipo: 'selecao', valor: enq.eixo_prioridade === 1 || enq.eixo_prioridade === 2 ? String(enq.eixo_prioridade) : '', opcoes: opcoesEixo,
        aoMudar: (v) => amb.mudar((e) => { E(e).eixo_prioridade = eixoDoCampo(v); }),
      });
      amb.formulario.adicionar(`${base}.enquadramento.eixo_prioridade`, prio);
      saida.push(prio.no);
    }
  }

  // (b) saltos por tempo
  const temSaltos = Boolean(enq.saltos);
  const ligaSaltos = campo({
    rotulo: 'Dar saltos de posição por tempo no cargo', tipo: 'caixa', valor: temSaltos, classe: 'interruptor',
    aoMudar: (v) => { amb.mudar((e) => { if (v) E(e).saltos = saltosNovo(); else delete E(e).saltos; }); amb.redesenhar(); },
  });
  ligaSaltos.entrada.setAttribute('data-saltos', '');
  const blocoSaltos = [ligaSaltos.no];
  if (temSaltos) {
    const sl = enq.saltos;
    blocoSaltos.push(faixa('info', criar('strong', {}, 'Tempo usado nos saltos.'),
      ' O salto usa o tempo no cargo, da coluna ', criar('code', {}, 'tempo_cargo_meses'),
      ' da planilha da base. ', premissa('Se a coluna estiver vazia, o cálculo usa o tempo de serviço (', criar('code', {}, 'tempo_servico_meses'),
        ') e avisa. É uma decisão de modelagem sua, não regra da lei, que fala em tempo no cargo.'),
      ' A faixa mais alta atingida vale: os passos não se somam entre faixas. O salto não passa do topo.'));
    const eixo = campo({
      rotulo: 'Eixo em que os saltos somam passos', tipo: 'selecao', valor: sl.eixo === 1 || sl.eixo === 2 ? String(sl.eixo) : '', opcoes: opcoesEixo,
      aoMudar: (v) => amb.mudar((e) => { E(e).saltos.eixo = eixoDoCampo(v); }),
    });
    amb.formulario.adicionar(`${base}.enquadramento.saltos.eixo`, eixo);
    blocoSaltos.push(eixo.no);
    const cab = criar('tr', {}, ['Faixa', 'A partir de (meses no cargo)', 'Passos a mais', 'Ações'].map((t) => criar('th', { scope: 'col' }, t)));
    const linhas = sl.faixas.map((f, k) => {
      const t = campoModelo(amb, `${base}.enquadramento.saltos.faixas[${k}]`, {
        rotulo: `Faixa de salto ${k + 1}: a partir de (meses no cargo)`, ocultarRotulo: true, inputmode: 'numeric', ler: () => String(f.tempo_minimo_meses),
        escrever: (e, v) => { E(e).saltos.faixas[k].tempo_minimo_meses = inteiroOuTexto(v); },
      });
      const p = campo({
        rotulo: `Faixa de salto ${k + 1}: passos a mais`, ocultarRotulo: true, inputmode: 'numeric', valor: String(f.passos),
        aoMudar: (v) => amb.mudar((e) => { E(e).saltos.faixas[k].passos = inteiroOuTexto(v); }),
      });
      const rem = botao('Remover', { grava: true,
        variante: 'perigo', desabilitado: sl.faixas.length < 2, atributos: { 'aria-label': `Remover a faixa de salto ${k + 1}` },
        aoClicar: () => { amb.mudar((e) => { E(e).saltos.faixas.splice(k, 1); }); amb.redesenhar(); },
      });
      return criar('tr', {}, criar('th', { scope: 'row' }, String(k + 1)), criar('td', {}, t.no), criar('td', {}, p.no),
        criar('td', {}, rem, sl.faixas.length < 2 ? razao(rem, 'Precisa de ao menos 1 faixa.') : null));
    });
    blocoSaltos.push(criar('h4', {}, 'Faixas de salto'),
      criar('p', { class: 'small muted' }, 'Exemplo: 120 meses (10 anos) no cargo = 2 passos a mais. Tempo e passos crescem de uma faixa para a seguinte.'),
      comoCartoes(criar('div', { class: 'rolagem' }, criar('table', { class: 'tabela-campos' },
        criar('caption', { class: 'so-leitor' }, 'Faixas de salto por tempo no cargo'), criar('thead', {}, cab), criar('tbody', {}, linhas)))),
      erroDeLista(amb, `${base}.enquadramento.saltos.faixas`),
      acoes(botao('Adicionar faixa de salto', { grava: true,
        desabilitado: sl.faixas.length >= MAX_FAIXAS_SALTO, atributos: { id: 'btn-salto-faixa' },
        aoClicar: () => { amb.mudar((e) => { E(e).saltos.faixas.push({ tempo_minimo_meses: '', passos: '' }); }); amb.redesenhar(); },
      })));
  }
  saida.push(criar('div', { class: 'trilha-cad', 'data-ligada': String(temSaltos) }, blocoSaltos));

  // (c) parcelamento do ganho
  const temParc = Array.isArray(enq.parcelamento_ganho);
  const ligaParc = campo({
    rotulo: 'Pagar o ganho do enquadramento em parcelas', tipo: 'caixa', valor: temParc, classe: 'interruptor',
    aoMudar: (v) => { amb.mudar((e) => { if (v) E(e).parcelamento_ganho = parcelamentoNovo(); else delete E(e).parcelamento_ganho; }); amb.redesenhar(); },
  });
  ligaParc.entrada.setAttribute('data-parcelamento', '');
  const blocoParc = [ligaParc.no];
  if (temParc) {
    const pg = enq.parcelamento_ganho;
    blocoParc.push(faixa('info', criar('strong', {}, 'Ganho pago em etapas.'),
      ' Ganho é o quanto o enquadramento aumenta o valor de cada servidor. Em cada item você diz quanto desse ganho já foi pago, em percentual acumulado, a partir de quantos meses depois do início da vigência. ',
      premissa('A parte que ainda não foi paga espera sem correção: a revisão geral não a atualiza. É uma decisão de modelagem sua, não regra da lei.'),
      ' O que já foi pago segue as regras normais.'));
    const cab = criar('tr', {}, ['Item', 'Meses depois do início da vigência', 'Já pago do ganho (%, acumulado)', 'Ações'].map((t) => criar('th', { scope: 'col' }, t)));
    const linhas = pg.map((f, k) => {
      const m = campoModelo(amb, `${base}.enquadramento.parcelamento_ganho[${k}]`, {
        rotulo: `Item ${k + 1} do parcelamento: meses depois do início da vigência`, ocultarRotulo: true, inputmode: 'numeric', ler: () => String(f.meses_apos_vigencia),
        escrever: (e, v) => { E(e).parcelamento_ganho[k].meses_apos_vigencia = inteiroOuTexto(v); },
      });
      const p = campo({
        rotulo: `Item ${k + 1} do parcelamento: já pago do ganho (%)`, ocultarRotulo: true, inputmode: 'decimal', valor: decimalParaCampo(f.pct_acumulado),
        aoMudar: (v) => amb.mudar((e) => { E(e).parcelamento_ganho[k].pct_acumulado = campoParaDecimal(v); }),
      });
      const rem = botao('Remover', { grava: true,
        variante: 'perigo', desabilitado: pg.length < 2, atributos: { 'aria-label': `Remover o item ${k + 1} do parcelamento` },
        aoClicar: () => { amb.mudar((e) => { E(e).parcelamento_ganho.splice(k, 1); }); amb.redesenhar(); },
      });
      return criar('tr', {}, criar('th', { scope: 'row' }, String(k + 1)), criar('td', {}, m.no), criar('td', {}, p.no),
        criar('td', {}, rem, pg.length < 2 ? razao(rem, 'Precisa de ao menos 1 item.') : null));
    });
    blocoParc.push(criar('h4', {}, 'Itens do parcelamento'),
      criar('p', { class: 'small muted' }, 'Exemplo: 0 meses = 50% e 12 meses = 100%. O primeiro item começa em 0 meses; meses e percentuais crescem.'),
      criar('p', { class: 'small', id: 'regra-parcelamento-100' }, criar('strong', {}, 'O último item deve chegar a 100%'), ' do ganho. Itens novos entram antes dele.'),
      comoCartoes(criar('div', { class: 'rolagem' }, criar('table', { class: 'tabela-campos' },
        criar('caption', { class: 'so-leitor' }, 'Itens do parcelamento do ganho'), criar('thead', {}, cab), criar('tbody', {}, linhas)))),
      erroDeLista(amb, `${base}.enquadramento.parcelamento_ganho`),
      acoes(botao('Adicionar item', { grava: true,
        desabilitado: pg.length >= MAX_ITENS_PARCELAMENTO, atributos: { id: 'btn-parcelamento-item' },
        aoClicar: () => {
          amb.mudar((e) => {
            const l = E(e).parcelamento_ganho;
            const ult = l.pop(); // o último item (100%) continua por último
            l.push({ meses_apos_vigencia: '', pct_acumulado: '' }, ult);
          });
          amb.redesenhar();
        },
      })));
  }
  saida.push(criar('div', { class: 'trilha-cad', 'data-ligada': String(temParc) }, blocoParc));
  return criar('div', { class: 'enquadramento-avancado' }, saida);
}

// ----------------------------------------------------------------------------- eventos do cenário (#29)

/** Lista de caixas "marque as opções" com erro da lista (`caminho`) ao fim. */
function grupoDeCaixas(amb, caminho, legenda, itens, marcado, aoMarcar) {
  const f = criar('fieldset', { class: 'grupo-caixas' }, criar('legend', {}, legenda),
    itens.map((x) => campo({ rotulo: x.rotulo, tipo: 'caixa', valor: marcado(x.id), aoMudar: (on) => aoMarcar(x.id, on) }).no),
    erroDeLista(amb, caminho));
  return f;
}

export function painelEventos(p, amb) {
  const a = amb.sel.a;
  const b = amb.sel.b;
  const R = (e) => e.carreiras[a].cenarios[b].regras;
  const r = amb.regras();
  const lista = r.eventos ?? [];
  const base = `${amb.P()}.regras.eventos`;

  p.append(faixa('info', criar('strong', {}, 'Eventos com data.'),
    ' Reinício da contagem: os contadores das trilhas voltam a zero no mês do evento (o primeiro ciclo e o estágio não mudam). ',
    'Incorporação de parcelas: no mês do evento, o valor que as parcelas pagariam vira um valor fixo por servidor. Depois, ', premissa('esse valor só acompanha a revisão geral; progressão, tabela nova e enquadramento não o mudam. É uma decisão de modelagem sua, não regra da lei.'), ' ',
    'Uma tabela nova com valor-base novo não é evento: cadastre como versão da tabela.'));
  if (amb.cenario().papel === 'proposta') {
    p.append(criar('ul', { class: 'small muted' },
      criar('li', {}, 'Incorporação feita no cenário atual antes da vigência: a proposta herda e continua pagando o valor fixo.'),
      criar('li', {}, 'Reinício da contagem feito no cenário atual antes da vigência: já vale para a proposta, porque os contadores passam no enquadramento.'),
      criar('li', {}, 'Evento marcado aqui, na própria proposta, para antes da vigência: é ignorado. Na proposta, o evento só vale a partir do início da vigência.')));
  }
  if (!lista.length) p.append(criar('p', { class: 'muted' }, 'Nenhum evento cadastrado. Opcional.'));
  p.append(erroDeLista(amb, base));

  lista.forEach((ev, i) => {
    const c = `${base}[${i}]`;
    const V = (e) => R(e).eventos[i];
    const corpo = [];
    corpo.push(criar('div', { class: 'grade g2' },
      campoModelo(amb, `${c}.mes`, {
        rotulo: `Evento ${i + 1}: mês (AAAA-MM)`, placeholder: '2027-03', ler: () => ev.mes, escrever: (e, v) => { V(e).mes = v.trim(); },
        ajuda: 'Exemplo: 2027-03. Depois do mês da posição da base.',
      }).no,
      criar('div', {}, criar('p', { class: 'small', id: `ev-tipo-${i}` }, criar('strong', {}, 'Tipo do evento: '), ev.tipo === 'incorporacao' ? 'incorporação de parcelas' : 'reinício da contagem'))));
    if (ev.tipo === 'reinicio_contagem') {
      const todas = ev.trilhas === 'todas';
      const tr = campo({
        rotulo: `Evento ${i + 1}: trilhas afetadas`, tipo: 'selecao', valor: todas ? 'todas' : 'escolher',
        opcoes: [{ valor: 'todas', texto: 'Todas as trilhas' }, { valor: 'escolher', texto: 'Só as trilhas que eu marcar' }],
        aoMudar: (v) => { amb.mudar((e) => { V(e).trilhas = v === 'todas' ? 'todas' : r.trilhas.map((t) => t.id); }); amb.redesenhar(); },
      });
      corpo.push(tr.no);
      if (!todas) {
        corpo.push(grupoDeCaixas(amb, `${c}.trilhas`, `Evento ${i + 1}: marque as trilhas`, r.trilhas.map((t) => ({ id: t.id, rotulo: `Trilha ${t.id}` })),
          (id) => ev.trilhas.includes(id), (id, on) => {
            amb.mudar((e) => { const l = V(e).trilhas; const k = l.indexOf(id); if (on && k < 0) l.push(id); if (!on && k >= 0) l.splice(k, 1); });
          }));
      }
    } else {
      const opcoes = parcelasIncorporaveis(r);
      if (!opcoes.length) corpo.push(criar('p', { class: 'small muted' }, 'Cadastre antes uma parcela por titulação ou por tempo de serviço. A parcela por faixas de avaliações não pode ser incorporada.'));
      corpo.push(grupoDeCaixas(amb, `${c}.parcelas`, `Evento ${i + 1}: parcelas incorporadas (todas com o mesmo valor de "integra a remuneração")`,
        opcoes.map((x) => ({ id: x.nome, rotulo: `${x.nome}${x.integra_remuneracao ? ' (integra a remuneração)' : ' (não integra a remuneração)'}` })),
        (id) => (ev.parcelas ?? []).includes(id), (id, on) => {
          amb.mudar((e) => { const l = V(e).parcelas; const k = l.indexOf(id); if (on && k < 0) l.push(id); if (!on && k >= 0) l.splice(k, 1); });
        }));
    }
    corpo.push(acoes(botao('Remover evento', { grava: true,
      variante: 'perigo', atributos: { 'aria-label': `Remover evento ${i + 1}` },
      aoClicar: () => { amb.mudar((e) => { R(e).eventos.splice(i, 1); if (!R(e).eventos.length) delete R(e).eventos; }); amb.redesenhar(); },
    })));
    p.append(subsecao(`Evento ${i + 1}: ${ev.tipo === 'incorporacao' ? 'incorporação de parcelas' : 'reinício da contagem'}`, ...corpo));
  });

  const cheio = lista.length >= MAX_EVENTOS;
  const novo = (tipo) => () => { amb.mudar((e) => { (R(e).eventos ??= []).push(eventoNovo(e.estudo.mes_posicao, tipo)); }); amb.redesenhar(); };
  p.append(acoes(
    botao('Adicionar reinício da contagem', { grava: true, desabilitado: cheio, atributos: { id: 'btn-evento-reinicio' }, aoClicar: novo('reinicio_contagem') }),
    botao('Adicionar incorporação de parcelas', { grava: true, desabilitado: cheio, atributos: { id: 'btn-evento-incorporacao' }, aoClicar: novo('incorporacao') }),
    cheio ? criar('span', { class: 'small muted' }, `No máximo ${MAX_EVENTOS} eventos por cenário.`) : null));
}

// ----------------------------------------------------------------------------- cargos e posição de ingresso (#30)

export function painelCargos(p, amb) {
  const a = amb.sel.a;
  const b = amb.sel.b;
  const R = (e) => e.carreiras[a].cenarios[b].regras;
  const r = amb.regras();
  const lista = r.cargos ?? [];
  const base = `${amb.P()}.regras.cargos`;

  p.append(faixa('info', criar('strong', {}, 'Posição de ingresso por cargo.'),
    ' Cadastre os cargos e a posição em que cada um ingressa. Na planilha da base, a coluna ', criar('code', {}, 'cargo'),
    ' traz o código do cargo e as colunas de posição podem ficar em branco: o cálculo usa a posição do cargo no cenário atual e trata a pessoa como ingressante (contadores em zero). ',
    'Se a linha trouxer cargo e posição, vale a posição da linha e o cálculo avisa. A proposta pode ter posições diferentes, se a estrutura nova mudar. Quem decide qual cargo ingressa onde é o órgão: confira com a área de pessoal.'));
  if (amb.cenario().papel === 'proposta' && !lista.length) {
    p.append(criar('p', { class: 'small', id: 'cargos-proposta-sem' }, 'A posição de entrada vem sempre dos cargos do cenário atual. Sem cargos aqui, a proposta usa as posições do cenário atual; cadastre cargos só se a estrutura nova mudar essas posições.'));
  }
  if (!lista.length) p.append(criar('p', { class: 'muted' }, 'Nenhum cargo cadastrado. Opcional.'));
  p.append(erroDeLista(amb, base));

  if (lista.length) {
    const [e1, e2] = r.eixos;
    const opcoesPos = (eixo) => [{ valor: '', texto: 'Escolha' }, ...eixo.rotulos.map((x) => ({ valor: x, texto: x }))];
    const cab = criar('tr', {}, ['Nº', 'Código', 'Nome', `Posição: ${e1.nome}`, `Posição: ${e2.nome}`, 'Ações'].map((t) => criar('th', { scope: 'col' }, t)));
    const linhas = lista.map((g, i) => {
      const c = `${base}[${i}]`;
      const cod = campoModelo(amb, `${c}.codigo`, {
        rotulo: `Cargo ${i + 1}: código`, ocultarRotulo: true, maxlength: 20, ajuda: 'Letras, números, _ e -; o mesmo da coluna cargo da planilha.', ler: () => g.codigo, escrever: (e, v) => { R(e).cargos[i].codigo = v.trim(); },
      });
      const nome = campoModelo(amb, `${c}.nome`, {
        rotulo: `Cargo ${i + 1}: nome`, ocultarRotulo: true, maxlength: 60, ler: () => g.nome, escrever: (e, v) => { R(e).cargos[i].nome = v.trim(); },
      });
      const sel = (n, eixo) => {
        const s = campo({
          rotulo: `Cargo ${i + 1}: posição no eixo ${n} (${eixo.nome})`, ocultarRotulo: true, tipo: 'selecao', valor: g[`posicao_eixo${n}`] ?? '', opcoes: opcoesPos(eixo),
          aoMudar: (v) => amb.mudar((e) => { R(e).cargos[i][`posicao_eixo${n}`] = v; }),
        });
        amb.formulario.adicionar(`${c}.posicao_eixo${n}`, s);
        return s;
      };
      const rem = botao('Remover', { grava: true,
        variante: 'perigo', atributos: { 'aria-label': `Remover o cargo ${i + 1}` },
        aoClicar: () => { amb.mudar((e) => { R(e).cargos.splice(i, 1); if (!R(e).cargos.length) delete R(e).cargos; }); amb.redesenhar(); },
      });
      return criar('tr', {}, criar('th', { scope: 'row' }, String(i + 1)), criar('td', {}, cod.no), criar('td', {}, nome.no),
        criar('td', {}, sel(1, e1).no), criar('td', {}, sel(2, e2).no), criar('td', {}, rem));
    });
    p.append(comoCartoes(criar('div', { class: 'rolagem' }, criar('table', { class: 'tabela-campos' },
      criar('caption', { class: 'so-leitor' }, 'Cargos e posição de ingresso'), criar('thead', {}, cab), criar('tbody', {}, linhas)))));
    p.append(criar('p', { class: 'small muted' }, 'Código: de 1 a 20 caracteres (letras, números, _ e -), único. É o código que a planilha usa na coluna cargo, nunca o nome do cargo com a pessoa.'));
  }
  p.append(acoes(botao('Adicionar cargo', { grava: true,
    desabilitado: lista.length >= MAX_CARGOS, atributos: { id: 'btn-cargo' },
    aoClicar: () => { amb.mudar((e) => { (R(e).cargos ??= []).push(cargoNovo()); }); amb.redesenhar(); },
  }), lista.length >= MAX_CARGOS ? criar('span', { class: 'small muted' }, `No máximo ${MAX_CARGOS} cargos por cenário.`) : null));
}
