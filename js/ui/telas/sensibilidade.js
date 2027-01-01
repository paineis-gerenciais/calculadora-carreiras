// Aba "Sensibilidade" da tela Análises (etapa 7, PR 2, #18; regras de população e fiscal, seções 9.2 e 22; plano-v2, 2.7). O usuário escolhe de 1 a 6
// parâmetros e a variação de cada um (a configuração fica no estudo; só o Editor a muda); o Leitor vê e roda. A análise faz de 3 a 15 cálculos
// completos num Worker próprio, com barra de progresso e Cancelar, e mostra a tabela (M1, M2, M3) e o gráfico tornado. O resultado nunca
// é gravado. Nada aqui valida por conta própria: as mensagens vêm do motor (validarSensibilidade).
import { comAjuda } from '../ajuda.js';
import { parametrosDisponiveis, validarSensibilidade } from '../../motor/sensibilidade.js';
import { botao, campo, faixa, razao, selo, tabela, anunciar, vazio } from '../componentes.js';
import { custoAltoSensibilidade, estimarCustoSensibilidade, textoDuracaoProporcional } from '../custo-calculo.js';
import { anexar, criar, esvaziar, linkRota } from '../dom.js';
import { editar, estado } from '../estado.js';
import { campoParaDecimal, decimalParaCampo } from '../formatar.js';
import { desenharGrafico } from '../graficos.js';
import { podeEditar } from '../perfil.js';
import { assinarSensibilidade, cancelarSensibilidade, erroSensibilidade, resultadoDesatualizado, resultadoSensibilidade, rodarSensibilidade, tarefaSensibilidade } from '../sensibilidade-estado.js';
import { FRASE_SENSIBILIDADE, MAX_PARAMETROS, MEDIDAS, NOTA_EXITO, anosTexto, chaveDoParametro, comparacaoDoEstudo, textoBaseComparacao, destaqueDoResultado, linhasDoResultado, rodadasPara, tornadoDoResultado } from '../sensibilidade-formato.js';

const configAtual = () => estado.estudo?.estudo?.sensibilidade?.parametros ?? [];
const semNulos = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null));

/** Grava a lista de parâmetros no estudo (lista vazia apaga o bloco: sem bloco, o estudo fica como antes). */
function gravarConfig(lista) {
  return editar((e) => {
    if (lista.length) e.estudo.sensibilidade = { parametros: lista };
    else delete e.estudo.sensibilidade;
  });
}

const textoParametroDisponivel = (p) => (p.aplicavel ? `${p.rotulo} (base: ${p.base})` : `${p.rotulo} (indisponível: ${p.motivo})`);

/** Aba Sensibilidade. Devolve a função que desfaz as assinaturas. */
export async function telaSensibilidade(container) {
  const editavel = podeEditar();
  const area = criar('div', { class: 'area-sensibilidade' });
  container.append(area);

  const falta = estado.estudo.carreiras.filter((c) => c.base.linhas.length === 0).map((c) => c.nome);
  if (falta.length) {
    area.append(vazio('Falta a base de servidores', `Importe a base ${falta.length === 1 ? 'da carreira' : 'das carreiras'} ${falta.join(', ')} para analisar a sensibilidade.`, linkRota('Ir para Base de servidores', '#/base')));
    return () => {};
  }

  let senhaRes = 0;
  let viva = true;
  let paraTarefa = () => {};
  let grafico = null;
  let confirmando = false; // custo alto: o botão pede confirmação antes de rodar (revisão de segurança A9-3)

  const cabeca = criar('div', { class: 'cartao cartao-v2 sens-intro' },
    comAjuda(criar('h2', { id: 'h-sens' }, 'Sensibilidade'), 'sensibilidade'),
    criar('p', {}, 'Mostra quanto o impacto acumulado da proposta muda quando você varia alguns parâmetros incertos, um de cada vez, e nos dois cenários-limite (todos juntos no lado que mais aumenta e no que mais reduz o impacto). De 1 a 6 parâmetros; no máximo 15 cálculos completos.'),
    criar('p', { class: 'sens-rotulo' }, FRASE_SENSIBILIDADE));
  const cfgNo = criar('section', { class: 'cartao cartao-v2', 'aria-labelledby': 'h-sens-cfg' });
  const rodarNo = criar('section', { class: 'cartao cartao-v2', 'aria-labelledby': 'h-sens-rodar' });
  const resNo = criar('section', { class: 'cartao cartao-v2', 'aria-labelledby': 'h-sens-res', id: 'sens-resultado' });
  area.append(cabeca, cfgNo, rodarNo, resNo);

  // ---------------------------------------------------------------------------- configuração

  const desenharConfig = () => {
    esvaziar(cfgNo);
    const lista = configAtual();
    const catalogo = parametrosDisponiveis(estado.estudo);
    const porChave = new Map(catalogo.map((p) => [chaveDoParametro(p), p]));
    cfgNo.append(criar('h2', { id: 'h-sens-cfg' }, 'Parâmetros e faixas'),
      criar('p', { class: 'small muted' }, 'A faixa é a variação em relação ao valor do estudo, na unidade de cada parâmetro: de "-10" a "10" pontos, por exemplo, varia a taxa de 80% de 70% a 90%. A configuração fica guardada no estudo.'));
    if (!editavel) cfgNo.append(criar('p', { class: 'small muted' }, 'Só o Editor muda a configuração. Você pode rodar a análise com ela.'));
    const msgErros = criar('div', { id: 'sens-erros', 'aria-live': 'polite' });
    const campos = [];
    if (!lista.length) {
      cfgNo.append(criar('p', { id: 'sens-vazio-cfg' }, 'Nenhum parâmetro escolhido ainda. Escolha de 1 a 6 abaixo para poder rodar.'));
    } else {
      const ul = criar('ul', { class: 'lista-sem-marcador sens-lista', id: 'sens-parametros' });
      lista.forEach((item, i) => {
        const cat = porChave.get(chaveDoParametro(item));
        const nome = cat?.rotulo ?? `${item.id}${item.alvo?.trilha ? ` (${item.alvo.trilha})` : ''}`;
        const unidade = cat?.unidade ?? '';
        const mk = (lado, rotulo) => {
          const c = campo({
            rotulo: `${rotulo}${unidade ? ` (${unidade})` : ''}`, valor: decimalParaCampo(String(item[lado] ?? '')), inputmode: 'decimal', classe: 'campo-curto', desabilitado: !editavel,
            aoMudar: (v) => { gravarConfig(lista.map((x, j) => (j === i ? { ...x, [lado]: campoParaDecimal(v) } : x))); mostrar(); desenharResultado(); },
          });
          c.entrada.setAttribute('aria-label', `${nome}: ${rotulo.toLowerCase()}${unidade ? ` em ${unidade}` : ''}`);
          c.entrada.setAttribute('data-sens-lado', lado);
          campos.push(c);
          return c;
        };
        const min = mk('minimo', 'Variação mínima');
        const max = mk('maximo', 'Variação máxima');
        const rem = botao('Remover', { variante: 'fant', grava: true, atributos: { 'aria-label': `Remover o parâmetro ${nome}`, 'data-sens-remover': String(i) }, aoClicar: () => {
          gravarConfig(lista.filter((_, j) => j !== i));
          desenharConfig(); desenharRodar(); desenharResultado();
          anunciar(`Parâmetro ${nome} removido.`);
        } });
        ul.append(criar('li', { class: 'sens-item', 'data-sens-id': item.id },
          criar('div', { class: 'sens-item-cab' }, criar('strong', {}, nome), cat ? criar('span', { class: 'small muted' }, ` base: ${cat.base}`) : criar('span', { class: 'small muted' }, ' (parâmetro sem correspondência no estudo)')),
          criar('div', { class: 'sens-faixa' }, min.no, max.no, editavel ? rem : null)));
      });
      cfgNo.append(ul);
    }
    // adicionar
    if (editavel) {
      const usados = new Set(lista.map(chaveDoParametro));
      const livres = catalogo.filter((p) => !usados.has(chaveDoParametro(p)));
      const cheio = lista.length >= MAX_PARAMETROS;
      const escolha = campo({
        rotulo: 'Parâmetro para adicionar', tipo: 'selecao', valor: '', desabilitado: cheio || !livres.length,
        opcoes: [{ valor: '', texto: livres.length ? 'Escolha um parâmetro' : 'Todos os parâmetros disponíveis já foram escolhidos' }, ...livres.map((p) => ({ valor: chaveDoParametro(p), texto: textoParametroDisponivel(p), desabilitado: !p.aplicavel }))],
      });
      escolha.entrada.setAttribute('data-sens-escolha', '');
      const add = botao('Adicionar parâmetro', { grava: true, desabilitado: cheio || !livres.length, atributos: { id: 'btn-sens-adicionar' }, aoClicar: () => {
        const p = livres.find((x) => chaveDoParametro(x) === escolha.entrada.value);
        if (!p) { escolha.definirErro('Escolha um parâmetro da lista.'); return; }
        const item = semNulos({ id: p.id, variavel: p.variavel, alvo: p.alvo ?? null, minimo: p.padrao.minimo, maximo: p.padrao.maximo });
        gravarConfig([...lista, item]);
        desenharConfig(); desenharRodar(); desenharResultado();
        anunciar(`Parâmetro ${p.rotulo} adicionado, com a faixa padrão.`);
        cfgNo.querySelector('[data-sens-escolha]')?.focus();
      } });
      anexar(cfgNo, criar('div', { class: 'sens-adicionar' }, escolha.no, add),
        cheio ? razao(add, `O limite é de ${MAX_PARAMETROS} parâmetros.`) : null);
    }
    cfgNo.append(msgErros);
    const mostrar = () => {
      esvaziar(msgErros);
      const v = lista.length ? validarSensibilidade(estado.estudo) : { erros: [], avisos: [] };
      for (const c of campos) c.definirErro('');
      const soltos = [];
      for (const x of v.erros) {
        const m = /sensibilidade\.parametros\[(\d+)\]/.exec(x.caminho ?? '');
        const lado = /\.(minimo|maximo)$/.exec(x.caminho ?? '');
        const alvoCampo = m && lado ? campos[Number(m[1]) * 2 + (lado[1] === 'minimo' ? 0 : 1)] : null;
        if (alvoCampo) alvoCampo.definirErro(x.mensagem); else soltos.push(x);
      }
      if (soltos.length) msgErros.append(faixa('erro', criar('strong', {}, 'A configuração tem problemas.'), criar('ul', { class: 'lista-simples' }, soltos.slice(0, 6).map((x) => criar('li', {}, x.mensagem)))));
      for (const a of v.avisos) if (a.codigo !== 'SENSIBILIDADE_SEM_LRF') msgErros.append(faixa('aviso', a.mensagem));
      desenharRodar();
    };
    mostrar();
  };

  // ---------------------------------------------------------------------------- rodar

  const desenharRodar = () => {
    esvaziar(rodarNo);
    const lista = configAtual();
    const tarefa = tarefaSensibilidade();
    rodarNo.append(criar('h2', { id: 'h-sens-rodar' }, 'Rodar a análise'),
      criar('p', { class: 'small', id: 'sens-base-estudo' }, `Impacto ${textoBaseComparacao(comparacaoDoEstudo(estado.estudo))}. A base é a mesma da LRF: troque no cartão da LRF do Painel ou em Cenários.`));
    const rodadas = rodadasPara(lista.length);
    const v = lista.length ? validarSensibilidade(estado.estudo) : { erros: [], avisos: [] };
    const bloqueio = !estado.validacao.ok ? 'O estudo tem problemas e não pode ser calculado. Corrija-os antes de rodar.'
      : !lista.length ? 'Escolha ao menos um parâmetro.'
        : v.erros.length ? 'Corrija os problemas da configuração antes de rodar.' : null;
    if (lista.length) {
      const seg = estimarCustoSensibilidade(estado.estudo).segundos;
      const alto = custoAltoSensibilidade(estado.estudo) !== null;
      rodarNo.append(criar('p', { id: 'sens-estimativa' }, `${rodadas} cálculos completos (a base, o mínimo e o máximo de cada parâmetro e os dois cenários-limite). Estimativa: ${textoDuracaoProporcional(seg)}; no seu computador pode ser menos.`));
      if (alto) {
        if (!tarefaSensibilidade() && confirmando) {
          rodarNo.append(faixa('aviso', criar('strong', {}, 'Esta análise pode demorar.'), ` Pela estimativa, ela leva ${textoDuracaoProporcional(seg)}. A tela continua livre e você pode cancelar a qualquer momento.`,
            criar('div', { class: 'acoes' },
              botao('Rodar assim mesmo', { variante: 'prim', atributos: { id: 'btn-sens-assim-mesmo' }, aoClicar: () => { confirmando = false; iniciar(); } }),
              botao('Voltar', { atributos: { id: 'btn-sens-voltar' }, aoClicar: () => { confirmando = false; desenharRodar(); rodarNo.querySelector('#btn-sens-rodar')?.focus(); } }))));
        } else rodarNo.append(criar('p', { class: 'small muted' }, 'Esta análise pode demorar: ao rodar, o app pede a sua confirmação.'));
      }
    }
    if (tarefa) {
      const p = tarefa.progresso;
      const pct = p && p.total ? Math.round((p.feitas / p.total) * 100) : 0;
      const texto = p ? `Cálculo ${p.rodada} de ${p.rodadas}: ${p.rotulo ?? ''}` : 'Preparando os cálculos…';
      const barra = criar('progress', { max: '100', value: String(pct), 'aria-label': 'Progresso da sensibilidade', id: 'sens-barra' });
      const cancelar = botao('Cancelar', { atributos: { id: 'btn-sens-cancelar' }, aoClicar: () => { cancelarSensibilidade(); } });
      const status = criar('p', { id: 'sens-progresso', role: 'status', 'aria-live': 'polite' }, texto);
      rodarNo.append(criar('div', { class: 'calculando', 'aria-busy': 'true' }, status, barra, cancelar));
      return;
    }
    const alto = lista.length > 0 && custoAltoSensibilidade(estado.estudo) !== null;
    const b = botao('Rodar a sensibilidade', { variante: 'prim', desabilitado: Boolean(bloqueio), atributos: { id: 'btn-sens-rodar' }, aoClicar: () => {
      if (alto) { confirmando = true; desenharRodar(); rodarNo.querySelector('#btn-sens-assim-mesmo')?.focus(); } else iniciar();
    } });
    rodarNo.append(criar('div', { class: 'acoes' }, b, bloqueio ? razao(b, bloqueio) : null));
    const err = erroSensibilidade();
    if (err?.cancelado) rodarNo.append(criar('p', { id: 'sens-cancelada', role: 'status' }, 'A análise foi cancelada. Nada foi alterado no estudo.'));
    else if (err?.erros) rodarNo.append(faixa('erro', criar('strong', {}, 'Não foi possível rodar a sensibilidade.'), criar('ul', { class: 'lista-simples' }, err.erros.slice(0, 6).map((x) => criar('li', {}, x.mensagem)))));
  };

  /** Atualiza a barra e o texto no lugar (o texto só muda a cada cálculo, para o leitor de tela não repetir a cada 1%). */
  const atualizarProgresso = () => {
    const p = tarefaSensibilidade()?.progresso;
    const barra = rodarNo.querySelector('#sens-barra');
    const status = rodarNo.querySelector('#sens-progresso');
    if (!p || !barra || !status) return;
    barra.value = p.total ? Math.round((p.feitas / p.total) * 100) : 0;
    const texto = `Cálculo ${p.rodada} de ${p.rodadas}: ${p.rotulo ?? ''}`;
    if (status.textContent !== texto) status.textContent = texto;
  };

  const iniciar = () => {
    anunciar('Sensibilidade iniciada.');
    const p = rodarSensibilidade();
    desenharRodar(); desenharResultado();
    rodarNo.querySelector('#btn-sens-cancelar')?.focus();
    p.then(() => { if (viva) anunciar('Sensibilidade concluída.'); }, (e) => { if (viva) anunciar(e?.cancelado ? 'Sensibilidade cancelada.' : 'Não foi possível rodar a sensibilidade.'); });
  };

  // ---------------------------------------------------------------------------- resultado

  const desenharResultado = async () => {
    const minha = ++senhaRes;
    grafico?.destruir();
    grafico = null;
    esvaziar(resNo);
    resNo.append(criar('h2', { id: 'h-sens-res', tabindex: '-1' }, 'Resultado'));
    const res = resultadoSensibilidade();
    if (!res) {
      resNo.append(criar('p', { class: 'small muted', id: 'sens-sem-resultado' }, resultadoDesatualizado()
        ? 'O estudo mudou depois da última análise: o resultado antigo foi descartado. Rode de novo.'
        : tarefaSensibilidade() ? 'Aguarde o fim dos cálculos.' : 'Sem resultado ainda. O resultado não é gravado no estudo: ao abrir o estudo de novo, rode a análise outra vez.'));
      return;
    }
    const ficticio = estado.estudo.tipo_dados === 'ficticio';
    resNo.append(criar('p', { class: 'sens-rotulo', id: 'sens-rotulo-faixa' }, selo('Hipótese', 'aviso'), ' ', (res.rotuloFaixa ? res.rotuloFaixa.charAt(0).toUpperCase() + res.rotuloFaixa.slice(1) : FRASE_SENSIBILIDADE).replace(/\.?$/, '.')),
      criar('p', { id: 'sens-destaque', class: 'sens-destaque' }, destaqueDoResultado(res)),
      criar('p', { class: 'small', id: 'sens-base-usada' }, `Impacto (M1 e M2) ${textoBaseComparacao(res.comparacao)}.`));
    for (const a of res.avisos ?? []) {
      // o aviso da LRF aparece só aqui, em linguagem simples (a configuração não o repete)
      resNo.append(faixa('aviso', a.codigo === 'SENSIBILIDADE_SEM_LRF' ? 'O limite da LRF não está ligado neste estudo; por isso a coluna "Maior % do limite da LRF" aparece como n/d.' : a.mensagem));
    }
    // gráfico e tabela equivalente
    const spec = tornadoDoResultado(res, ficticio);
    const caixa = criar('div', { class: 'grafico sens-grafico', id: 'sens-grafico' });
    caixa.style.setProperty('--sens-n', String(res.tornado.length));
    caixa.style.setProperty('--sens-altura', `${Math.max(300, 56 * res.tornado.length + 130)}px`);
    resNo.append(criar('h3', {}, 'Gráfico: impacto acumulado por parâmetro'), caixa,
      criar('ul', { class: 'sens-legenda lista-sem-marcador', id: 'sens-legenda' },
        criar('li', {}, criar('span', { class: 'sens-amostra sens-amostra-barra', 'aria-hidden': 'true' }), ' Barra: impacto acumulado de cada parâmetro, do valor mínimo ao máximo da faixa.'),
        criar('li', {}, criar('span', { class: 'sens-amostra sens-amostra-base', 'aria-hidden': 'true' }), ' Linha tracejada: impacto acumulado na base (nenhum parâmetro variado).'),
        criar('li', {}, criar('span', { class: 'sens-amostra sens-amostra-faixa', 'aria-hidden': 'true' }), ' Faixa clara com contorno: cenários-limite, com todos os parâmetros juntos.')),
      criar('p', { class: 'small muted' }, NOTA_EXITO));
    const linhas = linhasDoResultado(res);
    const anos = anosTexto(res.base.m2Exercicios);
    const colunas = [{ texto: 'Parâmetro' }, { texto: 'Valores (mínimo / base / máximo)' }, { texto: MEDIDAS.m1 }, { texto: `Impacto de ${anos}` }, { texto: MEDIDAS.m3 }];
    const par = (a, b) => (a === null || a === undefined || a === '' || (a === b && b === 'n/d') ? b : `${a} a ${b}`);
    const rows = linhas.map((l) => {
      const dupla = (k) => (l.valores ? par(l[k][0], l[k][2]) : l[k][1]);
      return { celulas: [`${l.nome}${l.semEfeito ? ' (sem efeito)' : ''}`, l.valores ? l.valores.join(' / ') : '', dupla('m1'), dupla('m2'), dupla('m3')], total: l.tipo !== 'parametro' };
    });
    resNo.append(criar('h3', {}, 'Tabela'), criar('p', { class: 'small muted' }, `Cada faixa vai do resultado com o valor mínimo ao resultado com o valor máximo do parâmetro. O impacto de ${anos} cobre a vigência e os dois exercícios seguintes. Na linha da base há um valor só.`),
      tabela({ legenda: 'Sensibilidade do impacto da proposta', legendaVisivel: false, colunas, linhas: rows, classe: 'tabela-sensibilidade', lista: true }));
    if (minha !== senhaRes) return;
    const g = await desenharGrafico(caixa, spec);
    if (minha !== senhaRes) g.destruir(); else grafico = g;
  };

  desenharConfig();
  desenharRodar();
  await desenharResultado();

  // a tarefa continua fora da aba: ao voltar, a tela mostra o ponto em que está; ao terminar, mostra o resultado
  let estavaRodando = Boolean(tarefaSensibilidade());
  paraTarefa = assinarSensibilidade(() => {
    const rodando = Boolean(tarefaSensibilidade());
    if (rodando && estavaRodando) { atualizarProgresso(); return; } // só a barra e o texto: o foco no Cancelar não se perde
    desenharRodar();
    if (estavaRodando !== rodando) {
      estavaRodando = rodando;
      desenharResultado().then(() => { if (!rodando && viva && (document.activeElement === document.body || !document.activeElement)) resNo.querySelector('#h-sens-res')?.focus(); });
    }
  });
  return () => { viva = false; senhaRes += 1; paraTarefa(); grafico?.destruir(); };
}
