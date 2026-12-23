// Cadastro dos mecanismos da etapa 3 na tela Carreiras (#19, #21, #23, #24, #25): janela de validade (desde/ate) de trilha, parcela,
// ganho depois do topo e VPNI; parcela ADE por faixas de avaliações; VPNI absorvível; suspensões da contagem. O JSON gerado segue
// docs/dados/regras-calculo-v2-carreira.md (seções 8 a 12 e 20); os erros vêm do validador (motor e validacao-etapa3.js) e
// aparecem no campo. Campos que a lei não define (mês da avaliação, quanto da tabela do ADE vira valor pago, quais aumentos
// absorvem a VPNI, duração e alcance das suspensões) começam vazios de propósito.
import { acoes, botao, campo, comoCartoes, faixa, selo, semCaminho, subsecao } from '../componentes.js';
import { criar } from '../dom.js';
import { campoParaDecimal, decimalParaCampo } from '../formatar.js';
import {
  MAX_FAIXAS_ADE, MAX_SUSPENSOES, MODELOS_VPNI, TIPOS_ABSORCAO, idsDeTrilhasDaCarreira, limparJanela, modeloDaVpni, pctDoMaximoPelasNotas, suspensaoNova, vpniNova,
} from '../modelo.js';
import { campoModelo, inteiroOuTexto } from './campos-modelo.js';

// ----------------------------------------------------------------------------- janela de validade (#25)

/**
 * Dois campos "vale a partir de" e "vale até" (AAAA-MM, opcionais) de um mecanismo. `ler()` devolve o objeto atual e `alvo(estudo)`
 * o objeto a gravar; campo vazio tira a data (sem limite).
 */
export function camposJanela(amb, caminho, ler, alvo, nome, objeto = 'o mecanismo', ajuda = null) {
  const um = (k, texto) => campoModelo(amb, `${caminho}.${k}`, {
    rotulo: `${nome}: ${texto} (AAAA-MM)`, placeholder: '2027-01', ler: () => ler()?.[k] ?? '',
    escrever: (e, v) => { const o = alvo(e); const t = v.trim(); if (t === '') delete o[k]; else o[k] = t; limparJanela(o); },
  });
  return criar('div', { class: 'janela-validade' }, criar('div', { class: 'grade g2' }, um('desde', 'vale a partir de').no, um('ate', 'vale até').no),
    criar('p', { class: 'small muted' }, `Exemplo: 2027-01. Vazio = sem limite. ${ajuda ?? `Fora da janela ${objeto} não vale.`}`));
}

// ----------------------------------------------------------------------------- ADE por faixas (#21)

const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

/** Marca o campo como premissa com um selo de texto (não depende só de cor): "▲ Premissa" ao fim do rótulo. */
const comSeloPremissa = (c) => { c.no.querySelector('label')?.append(' ', selo('Premissa', 'aviso')); return c; };

/** Campos da parcela ADE (`c` = caminho da parcela, `i` = índice); devolve a lista de nós para o corpo da parcela. */
export function painelAde(amb, c, parc, i) {
  const a = amb.sel.a;
  const b = amb.sel.b;
  const R = (e) => e.carreiras[a].cenarios[b].regras;
  const P = (e) => R(e).parcelas[i];
  const saida = [];
  saida.push(faixa('info', criar('strong', {}, 'Adicional de desempenho por faixas.'),
    ' O percentual depende de quantas avaliações satisfatórias o servidor acumulou (ex.: 3 avaliações = 6%). A lei chama a tabela de "valor máximo"; o percentual desse valor que é pago de fato você informa abaixo. Só uma parcela deste tipo por cenário. Na planilha da base: coluna ',
    criar('code', {}, 'avaliacoes_acumuladas'), ' (vazia = o servidor não é elegível).'));

  const cab = criar('tr', {}, ['Faixa', 'A partir de (avaliações)', 'Valor máximo da faixa (%)', 'Ações'].map((t) => criar('th', { scope: 'col' }, t)));
  const linhas = parc.faixas.map((f, k) => {
    const am = campoModelo(amb, `${c}.faixas[${k}].avaliacoes_minimas`, {
      rotulo: `Faixa ${k + 1}: a partir de (avaliações)`, ocultarRotulo: true, inputmode: 'numeric', ler: () => String(f.avaliacoes_minimas),
      escrever: (e, v) => { P(e).faixas[k].avaliacoes_minimas = inteiroOuTexto(v); },
    });
    const pct = campoModelo(amb, `${c}.faixas[${k}].pct`, {
      rotulo: `Faixa ${k + 1}: valor máximo da faixa (%)`, ocultarRotulo: true, inputmode: 'decimal', ler: () => decimalParaCampo(f.pct),
      escrever: (e, v) => { P(e).faixas[k].pct = campoParaDecimal(v); },
    });
    const rem = botao('Remover', { grava: true,
      variante: 'perigo', desabilitado: parc.faixas.length < 2, atributos: { 'aria-label': `Remover a faixa ${k + 1} do adicional` },
      aoClicar: () => { amb.mudar((e) => { P(e).faixas.splice(k, 1); }); amb.redesenhar(); },
    });
    return criar('tr', {}, criar('th', { scope: 'row' }, String(k + 1)), criar('td', {}, am.no), criar('td', {}, pct.no), criar('td', {}, rem));
  });
  saida.push(criar('h4', {}, 'Faixas de avaliações'));
  saida.push(comoCartoes(criar('div', { class: 'rolagem' }, criar('table', { class: 'tabela-campos' },
    criar('caption', { class: 'so-leitor' }, 'Faixas do adicional por avaliações'), criar('thead', {}, cab), criar('tbody', {}, linhas)))));
  const erroFaixas = criar('div', { class: 'erro-campo', hidden: true });
  amb.formulario.aoAplicar((erros) => {
    const e = erros.find((x) => x.caminho === `${c}.faixas`);
    erroFaixas.textContent = e ? semCaminho(e.mensagem) : '';
    erroFaixas.hidden = !e;
  });
  saida.push(erroFaixas);
  saida.push(acoes(botao('Adicionar faixa', { grava: true,
    desabilitado: parc.faixas.length >= MAX_FAIXAS_ADE, atributos: { id: 'btn-ade-faixa' },
    aoClicar: () => { amb.mudar((e) => { P(e).faixas.push({ avaliacoes_minimas: '', pct: '' }); }); amb.redesenhar(); },
  })));

  const mes = campo({
    rotulo: 'Mês em que cada avaliação passa a valer', tipo: 'selecao', valor: String(parc.mes_avaliacao),
    opcoes: [{ valor: '', texto: 'Escolha o mês' }, ...MESES.map((m, k) => ({ valor: String(k + 1), texto: `${k + 1} (${m})` }))],
    aoMudar: (v) => amb.mudar((e) => { P(e).mes_avaliacao = v === '' ? '' : Number(v); }),
  });
  amb.formulario.adicionar(`${c}.mes_avaliacao`, mes);
  const exige = campo({
    rotulo: 'Só paga se a última avaliação foi satisfatória', tipo: 'caixa', valor: parc.exige_ultima_satisfatoria,
    aoMudar: (v) => amb.mudar((e) => { P(e).exige_ultima_satisfatoria = v; }),
  });
  amb.formulario.adicionar(`${c}.exige_ultima_satisfatoria`, exige);
  saida.push(criar('div', { class: 'grade g3' }, mes.no,
    campoModelo(amb, `${c}.taxa_satisfatoria`, {
      rotulo: 'Chance de cada avaliação anual ser satisfatória (%)', inputmode: 'decimal', ler: () => decimalParaCampo(parc.taxa_satisfatoria),
      escrever: (e, v) => { P(e).taxa_satisfatoria = campoParaDecimal(v); }, ajuda: '100 = todas satisfatórias (sem sorteio).',
    }).no,
    campoModelo(amb, `${c}.pct_do_maximo`, {
      rotulo: '% do valor máximo da tabela que é pago', inputmode: 'decimal', ler: () => decimalParaCampo(parc.pct_do_maximo),
      escrever: (e, v) => { P(e).pct_do_maximo = campoParaDecimal(v); },
      ajuda: 'Obrigatório. A lei chama a tabela de "valor máximo". Se o órgão paga tudo o que a tabela diz, informe 100. Em MG, calcule pelas notas (atalho abaixo).',
    }).no), exige.no);

  // atalho opcional: notas médias da carreira -> % do valor máximo (Decreto 44.503/2007, Anexo II)
  const notaInst = campo({ rotulo: 'Nota média institucional (0 a 100)', inputmode: 'decimal' });
  const notaInd = campo({ rotulo: 'Nota média individual (0 a 100)', inputmode: 'decimal' });
  const resultado = criar('p', { class: 'small', id: 'ade-atalho-resultado', role: 'status' }, '');
  const calcular = () => {
    if (notaInst.entrada.value.trim() === '' && notaInd.entrada.value.trim() === '') { resultado.textContent = ''; return; }
    const pct = pctDoMaximoPelasNotas(notaInst.entrada.value, notaInd.entrada.value);
    if (pct === null) { resultado.textContent = 'Informe as duas notas, de 0 a 100.'; return; }
    const alvo = amb.formulario.campos.get(`${c}.pct_do_maximo`);
    const havia = Boolean(alvo?.entrada.value.trim()) && alvo.entrada.value.trim() !== decimalParaCampo(pct);
    resultado.textContent = `0,3 × ${notaInst.entrada.value.trim()} + 0,7 × ${notaInd.entrada.value.trim()} = ${decimalParaCampo(pct)}%. Preenchido em "% do valor máximo da tabela que é pago"${havia ? ' (substituiu o valor anterior)' : ''}.`;
    amb.mudar((e) => { P(e).pct_do_maximo = pct; });
    if (alvo) alvo.entrada.value = decimalParaCampo(pct);
  };
  notaInst.entrada.addEventListener('change', calcular);
  notaInd.entrada.addEventListener('change', calcular);
  saida.push(criar('details', { class: 'recolhida', id: 'ade-atalho' }, criar('summary', {}, 'Atalho: calcular o % do valor máximo da tabela que é pago, pelas notas (opcional)'),
    criar('div', { class: 'recolhida-corpo' },
      criar('p', { class: 'small muted' }, 'Em Minas Gerais, o Decreto 44.503/2007 (Anexo II) paga ADE = percentual da faixa × vencimento × (0,3 × nota institucional + 0,7 × nota individual). Digite as médias da carreira e a tela calcula 0,3 × institucional + 0,7 × individual e preenche o campo acima. Você ainda pode editá-lo.'),
      criar('div', { class: 'grade g2' }, notaInst.no, notaInd.no), resultado)));

  // teto conjunto com parcelas por tempo
  const tempos = amb.regras().parcelas.filter((x) => x.tipo === 'tempo');
  const temTeto = Boolean(parc.teto_conjunto);
  const ligaTeto = campo({
    rotulo: 'Há teto para o adicional somado às parcelas por tempo', tipo: 'caixa', valor: temTeto, desabilitado: !temTeto && tempos.length === 0,
    ajuda: tempos.length === 0 && !temTeto ? 'Cadastre antes uma parcela por tempo de serviço.' : null,
    aoMudar: (v) => {
      amb.mudar((e) => { if (v) P(e).teto_conjunto = { com_parcelas: [], pct_max: '' }; else delete P(e).teto_conjunto; });
      amb.redesenhar();
    },
  });
  saida.push(ligaTeto.no);
  if (temTeto) {
    const caixas = tempos.map((t) => campo({
      rotulo: `Teto conjunto inclui a parcela "${t.nome}"`, tipo: 'caixa', valor: parc.teto_conjunto.com_parcelas.includes(t.nome),
      aoMudar: (v) => amb.mudar((e) => {
        const l = P(e).teto_conjunto.com_parcelas;
        const k = l.indexOf(t.nome);
        if (v && k < 0) l.push(t.nome);
        if (!v && k >= 0) l.splice(k, 1);
      }),
    }).no);
    saida.push(criar('div', { class: 'grade g2' }, criar('div', {}, caixas),
      campoModelo(amb, `${c}.teto_conjunto.pct_max`, {
        rotulo: 'Teto conjunto (% do vencimento)', inputmode: 'decimal', ler: () => decimalParaCampo(parc.teto_conjunto.pct_max),
        escrever: (e, v) => { P(e).teto_conjunto.pct_max = campoParaDecimal(v); },
      }).no));
  }
  return saida;
}

// ----------------------------------------------------------------------------- VPNI absorvível (#23)

const ROTULO_TIPO = {
  movimento: 'Progressão, promoção, estágio ou ganho depois do topo (a posição muda)',
  tabela_nova: 'Tabela nova (começa uma versão de tabela)',
  enquadramento: 'Enquadramento da proposta',
  revisao_geral: 'Revisão geral',
};

/** Copia o `vpni` do cenário atual para as propostas que ainda não têm o bloco (padrão ao ligar a VPNI). */
export function copiarVpniParaPropostas(carreira) {
  const atual = carreira.cenarios.find((c) => c.papel === 'atual');
  if (!atual?.regras.vpni) return;
  for (const c of carreira.cenarios) if (c.papel === 'proposta' && !c.regras.vpni) c.regras.vpni = JSON.parse(JSON.stringify(atual.regras.vpni));
}

export function painelVpni(p, amb) {
  const a = amb.sel.a;
  const b = amb.sel.b;
  const R = (e) => e.carreiras[a].cenarios[b].regras;
  const base = `${amb.P()}.regras.vpni`;
  const v = amb.regras().vpni ?? null;

  p.append(faixa('info', criar('strong', {}, 'Vantagem pessoal nominalmente identificada (VPNI).'),
    ' Um valor em reais que o servidor mantém para não perder remuneração. Quais aumentos a absorvem depende da regra da carreira. Os modelos prontos abaixo trazem uma sugestão; confira com a área de pessoal do órgão. Na planilha da base: coluna ',
    criar('code', {}, 'valor_vpni'), '.'));
  const liga = campo({
    rotulo: 'Esta carreira tem VPNI neste cenário', tipo: 'caixa', valor: Boolean(v), classe: 'interruptor',
    aoMudar: (x) => {
      amb.mudar((e) => {
        if (x) {
          R(e).vpni = vpniNova();
          // O motor encerra a VPNI no enquadramento de proposta sem o bloco; por padrão a proposta herda a do cenário atual.
          if (e.carreiras[a].cenarios[b].papel === 'atual') copiarVpniParaPropostas(e.carreiras[a]);
        } else delete R(e).vpni;
      });
      amb.redesenhar();
    },
  });
  liga.entrada.setAttribute('data-vpni', '');
  p.append(criar('div', { class: 'trilha-cad', 'data-ligada': String(Boolean(v)) }, liga.no));
  if (!v) return;

  if (amb.cenario().papel === 'proposta') {
    p.append(criar('p', { class: 'small muted' }, 'A proposta começa com a VPNI do cenário atual. Sem VPNI na proposta, a VPNI da base termina no enquadramento (o cálculo avisa).'));
  }
  const modelo = campo({
    rotulo: 'Como a VPNI é absorvida (modelo pronto)', tipo: 'selecao', valor: modeloDaVpni(v),
    opcoes: [
      { valor: '', texto: 'Escolha o modelo (ou marque os aumentos abaixo)' },
      { valor: 'tjmt', texto: 'Modelo TJMT: absorvida por movimento, tabela nova e enquadramento' },
      { valor: 'mg', texto: 'Modelo MG: não absorvida (só corrigida pela revisão geral; Lei 15.470/2005)' },
      { valor: 'personalizado', texto: 'Personalizado (editado por você)' },
    ],
    aoMudar: (x) => {
      if (x === '' || x === 'personalizado') return;
      amb.mudar((e) => { R(e).vpni.tipos_que_absorvem = [...MODELOS_VPNI[x]]; R(e).vpni.absorcao_pct = '100'; });
      amb.redesenhar();
    },
    ajuda: 'Escolher um modelo preenche os campos abaixo; você pode editá-los. Sem escolha, o estudo não fecha.',
  });
  amb.formulario.adicionar(`${base}.tipos_que_absorvem`, modelo);
  const tjmt = modeloDaVpni(v) === 'tjmt';
  const premissa = (t) => tjmt && (t === 'movimento' || t === 'enquadramento');
  const tipos = criar('fieldset', { class: 'grupo-caixas' }, criar('legend', {}, 'Aumentos que absorvem a VPNI'),
    TIPOS_ABSORCAO.map((t) => { const cx = campo({
      rotulo: ROTULO_TIPO[t], tipo: 'caixa', valor: Array.isArray(v.tipos_que_absorvem) && v.tipos_que_absorvem.includes(t),
      aoMudar: (on) => {
        amb.mudar((e) => {
          const x = R(e).vpni;
          const l = Array.isArray(x.tipos_que_absorvem) ? x.tipos_que_absorvem : [];
          x.tipos_que_absorvem = on ? [...l.filter((y) => y !== t), t] : l.filter((y) => y !== t);
        });
        amb.redesenhar();
      },
    }); return (premissa(t) ? comSeloPremissa(cx) : cx).no; }));
  const avisoTjmt = tjmt ? faixa('aviso', criar('strong', {}, 'Premissas do modelo TJMT: editáveis.'),
    ' A Lei 10.541/2017 (Lei 8.814, art. 40, §§ 4º e 5º) diz só que a VPNI é "gradualmente absorvida pelos aumentos concedidos às carreiras" e que nela "incidirá apenas a revisão geral". ',
    'Em linguagem simples: a lei não detalha quais aumentos absorvem nem quanto. Por isso "movimento", "enquadramento" e os "100%" são suposições deste modelo; a tabela nova e a revisão geral seguem o texto da lei. Confira com a área de pessoal do órgão e edite se for o caso.') : null;
  if (avisoTjmt) avisoTjmt.id = 'vpni-premissa';
  p.append(criar('div', { class: 'trilha-cad', 'data-ligada': 'true' }, modelo.no, avisoTjmt, tipos,
    criar('div', { class: 'grade g2' },
      (() => {
        const c = campoModelo(amb, `${base}.absorcao_pct`, {
          rotulo: 'Parte de cada aumento que absorve a VPNI (%)', inputmode: 'decimal', ler: () => decimalParaCampo(v.absorcao_pct),
          escrever: (e, x) => { R(e).vpni.absorcao_pct = campoParaDecimal(x); }, ajuda: '100 = cada real de aumento reduz a VPNI em um real, até zerar.',
        });
        return (tjmt ? comSeloPremissa(c) : c).no;
      })(),
      campo({
        rotulo: 'A VPNI integra a remuneração (entra na base do 13º e do 1/3 de férias)', tipo: 'caixa', valor: v.integra_remuneracao,
        aoMudar: (on) => amb.mudar((e) => { R(e).vpni.integra_remuneracao = on; }),
      }).no),
    camposJanela(amb, base, () => amb.regras().vpni, (e) => R(e).vpni, 'VPNI', 'a VPNI',
      'Fora da janela a VPNI não é paga, mas a absorção continua sendo calculada.')));
}

// ----------------------------------------------------------------------------- suspensões da contagem (#24)

export function painelSuspensoes(p, amb) {
  const a = amb.sel.a;
  const car = amb.carreira();
  const lista = car.suspensoes ?? [];
  const C = (e) => e.carreiras[a];
  const ids = idsDeTrilhasDaCarreira(car);

  if (!lista.length) p.append(criar('p', { class: 'small muted' }, 'Opcional. Premissa sua: a base não tem afastamentos.'));
  else p.append(faixa('aviso', criar('strong', {}, 'Premissa sua, não dado da base.'),
    ' A base não tem histórico de afastamentos: você informa "tal percentual dos servidores se afasta neste período". Esse percentual não está em lei; é dado do órgão. Sem ele, o resultado é um cenário de sensibilidade, não uma previsão. A suspensão vale para todos os cenários da carreira, para o impacto medir só a proposta.'));
  if (!lista.length) p.append(criar('p', { class: 'muted' }, 'Nenhuma suspensão cadastrada.'));

  lista.forEach((s, i) => {
    const c = `carreiras[${a}].suspensoes[${i}]`;
    const S = (e) => C(e).suspensoes[i];
    const todas = s.trilhas === 'todas';
    const tr = campo({
      rotulo: `Suspensão ${i + 1}: trilhas afetadas`, tipo: 'selecao', valor: todas ? 'todas' : 'escolher',
      opcoes: [{ valor: 'todas', texto: 'Todas as trilhas' }, { valor: 'escolher', texto: 'Só as trilhas que eu marcar' }],
      aoMudar: (v) => { amb.mudar((e) => { S(e).trilhas = v === 'todas' ? 'todas' : [...ids]; }); amb.redesenhar(); },
    });
    amb.formulario.adicionar(`${c}.trilhas`, tr);
    const efeito = campo({
      rotulo: `Suspensão ${i + 1}: efeito sobre a contagem`, tipo: 'selecao', valor: s.efeito,
      opcoes: [{ valor: 'congela', texto: 'Congela: a contagem para e depois retoma' }, { valor: 'zera', texto: 'Zera: recomeça do 0 depois do fim' }],
      aoMudar: (v) => amb.mudar((e) => { S(e).efeito = v; }),
    });
    amb.formulario.adicionar(`${c}.efeito`, efeito);
    const corpo = [
      criar('div', { class: 'grade g2' },
        campoModelo(amb, `${c}.nome`, { rotulo: `Suspensão ${i + 1}: nome`, maxlength: 60, ler: () => s.nome, escrever: (e, v) => { S(e).nome = v.trim(); }, ajuda: 'Ex.: licença de saúde acima de 90 dias.' }).no,
        campoModelo(amb, `${c}.inicio`, { rotulo: `Suspensão ${i + 1}: primeiro mês (AAAA-MM)`, ler: () => s.inicio, escrever: (e, v) => { S(e).inicio = v.trim(); }, ajuda: 'Depois do mês da posição da base.' }).no),
      criar('div', { class: 'grade g3' },
        campoModelo(amb, `${c}.meses`, { rotulo: `Suspensão ${i + 1}: duração (meses)`, inputmode: 'numeric', ler: () => String(s.meses), escrever: (e, v) => { S(e).meses = inteiroOuTexto(v); }, ajuda: 'De 1 a 120.' }).no,
        comSeloPremissa(campoModelo(amb, `${c}.pct_servidores`, {
          rotulo: `Suspensão ${i + 1}: servidores afastados (%)`, inputmode: 'decimal', ler: () => decimalParaCampo(s.pct_servidores),
          escrever: (e, v) => { S(e).pct_servidores = campoParaDecimal(v); }, ajuda: 'Maior que 0, até 100.',
        })).no, efeito.no),
      tr.no,
    ];
    if (!todas) {
      corpo.push(criar('fieldset', { class: 'grupo-caixas' }, criar('legend', {}, 'Marque as trilhas'),
        ids.map((id) => campo({
          rotulo: `Trilha ${id}`, tipo: 'caixa', valor: s.trilhas.includes(id),
          aoMudar: (on) => amb.mudar((e) => {
            const l = S(e).trilhas;
            const k = l.indexOf(id);
            if (on && k < 0) l.push(id);
            if (!on && k >= 0) l.splice(k, 1);
          }),
        }).no)));
    }
    const incEst = campo({
      rotulo: `Suspensão ${i + 1}: também para a contagem do estágio probatório`, tipo: 'caixa', valor: s.inclui_estagio,
      aoMudar: (v) => amb.mudar((e) => { S(e).inclui_estagio = v; }),
    });
    amb.formulario.adicionar(`${c}.inclui_estagio`, incEst);
    corpo.push(incEst.no);
    corpo.push(acoes(botao('Remover suspensão', { grava: true,
      variante: 'perigo', atributos: { 'aria-label': `Remover suspensão ${i + 1}` },
      aoClicar: () => { amb.mudar((e) => { C(e).suspensoes.splice(i, 1); if (!C(e).suspensoes.length) delete C(e).suspensoes; }); amb.redesenhar(); },
    })));
    p.append(subsecao(`Suspensão ${i + 1}${s.nome ? `: ${s.nome}` : ''}`, ...corpo));
  });

  p.append(acoes(botao('Adicionar suspensão', { grava: true,
    desabilitado: lista.length >= MAX_SUSPENSOES, atributos: { id: 'btn-suspensao' },
    aoClicar: () => {
      amb.mudar((e) => { const car2 = C(e); (car2.suspensoes ??= []).push(suspensaoNova(e.estudo.mes_posicao)); });
      amb.redesenhar();
    },
  }), lista.length >= MAX_SUSPENSOES ? criar('span', { class: 'small muted' }, `No máximo ${MAX_SUSPENSOES} suspensões por carreira.`) : null));
}
