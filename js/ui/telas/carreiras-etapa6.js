// Cadastro dos mecanismos da etapa 6 (PR 1) na tela Carreiras: "Quem entra e quem sai" (coortes por data de ingresso #22, ingressos de
// novos servidores #16 e aposentadoria por regra #16) e a cota de vagas da trilha (#20). O JSON gerado segue
// docs/dados/regras-calculo-v2-populacao-fiscal.md (seções 3, 4.1, 5.1, 7.1 e 12) e regras-calculo-v2-carreira.md (seção 20.1). A tela não
// valida nada por conta própria: os erros vêm do validador do motor, com a mensagem dele, e aparecem no campo. Valores que a lei do
// ente define (paridade, percentual do provento, posições de ingresso, janela e vagas da cota) começam vazios.
import { comAjuda } from '../ajuda.js';
import { acoes, botao, campo, comoCartoes, confirmar, faixa, razao, selo, subsecao } from '../componentes.js';
import { criar } from '../dom.js';
import { campoParaDecimal, decimalParaCampo } from '../formatar.js';
import {
  COORTE_UNICA, MAX_COORTES, MAX_GRUPOS_INGRESSO, MAX_INDICE_SEM_PARIDADE, MAX_PLANO_INGRESSOS, MAX_VALORES_COTA,
  aposentadoriaNova, codigosDeCoorte, definirRegra, regraDeCoorte, coorteNova, cotaNova, grupoIngressoNovo, inativosPadrao, ingressosNovo, limparMovimentacao, movimentacaoDe,
  regraAposentadoriaNova, sincronizarPorCoorte, temSemParidade,
} from '../modelo.js';
import { campoModelo, inteiroOuTexto } from './campos-modelo.js';
import { erroDeLista, premissa } from './carreiras-etapa4.js';

const MESES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];

/** Texto de campo opcional: vazio fica `null` (o motor exige a chave com `null`; seção 19.1 das regras de população). */
const opcional = (obj, chave, v) => { const t = String(v).trim(); obj[chave] = t === '' ? null : t; };
/** Inteiro opcional: vazio fica `null`. */
const inteiroOpcional = (obj, chave, v) => { obj[chave] = String(v).trim() === '' ? null : inteiroOuTexto(v); };

/** Liga ou desliga um bloco. Desligar um bloco já preenchido pede confirmação (o que foi digitado se perde). */
function interruptor(amb, { rotulo, ligado, preenchido, apagaTexto, ligar, desligar, atributo }) {
  const c = campo({
    rotulo, tipo: 'caixa', valor: ligado, classe: 'interruptor',
    aoMudar: async (v) => {
      if (v) { amb.mudar(ligar); amb.redesenhar(); return; }
      if (preenchido()) {
        const ok = await confirmar({ titulo: 'Desligar e apagar?', texto: `Ao desligar, ${apagaTexto} é apagado.`, confirmar: 'Desligar e apagar', perigo: true });
        if (!ok) { amb.redesenhar(); return; }
      }
      amb.mudar(desligar);
      amb.redesenhar();
    },
  });
  c.entrada.setAttribute(atributo, '');
  return c;
}

const opcoesPosicao = (eixo, vazio) => [{ valor: '', texto: vazio }, ...eixo.rotulos.map((x) => ({ valor: x, texto: x }))];

/** Remover com confirmação quando a linha já tem dado (`preenchida`), para não apagar trabalho por um clique. */
function botaoRemover(amb, { rotulo, preenchida, aoRemover, desabilitado = false, motivo = null, aviso = null }) {
  const b = botao('Remover', {
    grava: true, variante: 'perigo', desabilitado, atributos: { 'aria-label': rotulo },
    aoClicar: async () => {
      if (preenchida()) {
        const extra = typeof aviso === 'function' ? aviso() : aviso;
        const ok = await confirmar({ titulo: 'Remover?', texto: `${rotulo}? O que foi preenchido nesta linha é apagado.${extra ? ` ${extra}` : ''}`, confirmar: 'Remover', perigo: true });
        if (!ok) return;
      }
      amb.mudar(aoRemover);
      amb.redesenhar();
    },
  });
  return [b, desabilitado && motivo ? razao(b, motivo) : null];
}

// ----------------------------------------------------------------------------- seção "Quem entra e quem sai"

export function painelMovimentacao(p, amb) {
  const a = amb.sel.a;
  const car = amb.carreira();
  const base = `carreiras[${a}].movimentacao`;
  const mov = car.movimentacao ?? { coortes: [], aposentadorias: null, ingressos: null };
  const C = (e) => e.carreiras[a];
  const M = (e) => movimentacaoDe(C(e));
  const atual = car.cenarios.find((c) => c.papel === 'atual');

  p.append(faixa('info', criar('strong', {}, 'Vale para o cenário atual e para a proposta.'),
    ' Quem entra e quem sai é o mesmo nos dois cenários: o número de pessoas não muda entre eles, só o quanto cada pessoa custa. Por isso o impacto da proposta mede só a regra nova. Tudo aqui é opcional.'));

  p.append(blocoCoortes(amb, a, base, mov, C, M));
  p.append(blocoAposentadoria(amb, a, base, car, mov, C, M));
  p.append(blocoIngressos(amb, a, base, car, mov, atual, C, M));
  // com inativos ligados a base de inativos pode ter benefícios sem paridade: o índice aparece mesmo sem aposentadoria por regra (#15)
  if (amb.estudo().estudo.inativos?.ativo && !temSemParidade(car)) p.append(subsecao('Benefícios de inativos sem paridade', indiceSemParidade(amb)));
}

// ----- coortes (#22)

function blocoCoortes(amb, a, base, mov, C, M) {
  const temRegra = (c) => Boolean(c.codigo && regraDeCoorte(mov.aposentadorias?.por_coorte, c.codigo));
  const lista = mov.coortes ?? [];
  const sec = subsecao('Coortes: grupos por data de ingresso');
  comAjuda(sec.querySelector('h3'), 'coorte');
  sec.append(criar('p', { class: 'small' },
    'Coorte é um grupo de servidores que entrou no mesmo período e que a lei trata de outro jeito (por exemplo, quem ingressou antes e depois de uma data de corte). A planilha da base não traz data de ingresso, porque ela identificaria a pessoa: a coluna ',
    criar('code', {}, 'coorte'), ' traz só o código do grupo, que você prepara fora do simulador. Sem coortes, todos formam um grupo só.'));
  if (!lista.length) sec.append(criar('p', { class: 'muted' }, 'Nenhuma coorte cadastrada.'));
  sec.append(erroDeLista(amb, `${base}.coortes`));
  if (lista.length) {
    const cab = criar('tr', {}, ['Nº', 'Código', 'Nome', 'Ingresso de (AAAA-MM)', 'Ingresso até (AAAA-MM)', 'Ações'].map((t) => criar('th', { scope: 'col' }, t)));
    const linhas = lista.map((c, i) => {
      const cam = `${base}.coortes[${i}]`;
      const K = (e) => M(e).coortes[i];
      const cod = campoModelo(amb, `${cam}.codigo`, {
        rotulo: `Coorte ${i + 1}: código`, ocultarRotulo: true, maxlength: 12, ler: () => c.codigo,
        escrever: (e, v) => {
          const novo = v.trim();
          const antigo = K(e).codigo;
          const ap = M(e).aposentadorias;
          // a regra de aposentadoria acompanha o código, para renomear a coorte não apagar o que já foi preenchido
          if (ap && antigo !== novo && novo !== '' && regraDeCoorte(ap.por_coorte, antigo)) { definirRegra(ap.por_coorte, novo, regraDeCoorte(ap.por_coorte, antigo)); delete ap.por_coorte[antigo]; }
          K(e).codigo = novo;
          sincronizarPorCoorte(C(e));
        },
        ajuda: 'Letras, números, _ e -; o mesmo da coluna coorte da planilha.',
      });
      amb.formulario.adicionar(cam, cod); // COORTES_SOBREPOSTAS vem no caminho do item
      cod.entrada.addEventListener('change', () => amb.redesenhar()); // a regra de aposentadoria de cada coorte acompanha o código
      const nome = campoModelo(amb, `${cam}.nome`, { rotulo: `Coorte ${i + 1}: nome`, ocultarRotulo: true, maxlength: 40, ler: () => c.nome, escrever: (e, v) => { K(e).nome = v.trim(); } });
      const de = campoModelo(amb, `${cam}.ingresso_de`, {
        rotulo: `Coorte ${i + 1}: ingresso de (AAAA-MM)`, ocultarRotulo: true, placeholder: 'Opcional', ler: () => c.ingresso_de ?? '', escrever: (e, v) => opcional(K(e), 'ingresso_de', v),
      });
      const ate = campoModelo(amb, `${cam}.ingresso_ate`, {
        rotulo: `Coorte ${i + 1}: ingresso até (AAAA-MM)`, ocultarRotulo: true, placeholder: 'Opcional', ler: () => c.ingresso_ate ?? '', escrever: (e, v) => opcional(K(e), 'ingresso_ate', v),
      });
      const rem = botaoRemover(amb, {
        rotulo: `Remover a coorte ${i + 1}`, preenchida: () => Boolean(c.codigo || c.nome || c.ingresso_de || c.ingresso_ate || temRegra(c)),
        aviso: () => (temRegra(c) ? 'A regra de aposentadoria desta coorte (paridade, percentual do provento e adesão) some junto.' : null),
        aoRemover: (e) => { M(e).coortes.splice(i, 1); sincronizarPorCoorte(C(e)); limparMovimentacao(C(e)); },
      });
      return criar('tr', {}, criar('th', { scope: 'row' }, String(i + 1)), criar('td', {}, cod.no), criar('td', {}, nome.no), criar('td', {}, de.no), criar('td', {}, ate.no), criar('td', {}, rem));
    });
    sec.append(comoCartoes(criar('div', { class: 'rolagem' }, criar('table', { class: 'tabela-campos' },
      criar('caption', { class: 'so-leitor' }, 'Coortes por data de ingresso'), criar('thead', {}, cab), criar('tbody', {}, linhas)))),
    criar('p', { class: 'small muted' }, 'As datas servem para classificar quem entra depois da data da base (os ingressos abaixo): a coorte é a que contém o mês de ingresso. Os intervalos não podem se sobrepor. Com coortes cadastradas, toda linha da planilha precisa de uma coorte.'));
  }
  sec.append(acoes(botao('Adicionar coorte', {
    grava: true, desabilitado: lista.length >= MAX_COORTES, atributos: { id: 'btn-coorte' },
    aoClicar: () => { amb.mudar((e) => { M(e).coortes.push(coorteNova()); sincronizarPorCoorte(C(e)); }); amb.redesenhar(); },
  }), lista.length >= MAX_COORTES ? criar('span', { class: 'small muted' }, `No máximo ${MAX_COORTES} coortes por carreira.`) : null));
  return sec;
}

// ----- aposentadoria por regra (#16)

function blocoAposentadoria(amb, a, base, car, mov, C, M) {
  const ap = mov.aposentadorias;
  const sec = subsecao('Aposentadoria por regra');
  const preenchido = () => Boolean(ap && (ap.regime !== 'rpps' || ap.atraso_concessao_meses !== 0 || ap.ingressantes_meses != null
    || Object.values(ap.por_coorte ?? {}).some((x) => JSON.stringify(x) !== JSON.stringify(regraAposentadoriaNova()))));
  const liga = interruptor(amb, {
    rotulo: 'Calcular aposentadorias por regra', ligado: Boolean(ap), preenchido, atributo: 'data-aposentadoria',
    apagaTexto: 'o que foi preenchido na aposentadoria por regra',
    ligar: (e) => { const m = M(e); m.aposentadorias = aposentadoriaNova(); sincronizarPorCoorte(C(e)); },
    desligar: (e) => { M(e).aposentadorias = null; limparMovimentacao(C(e)); },
  });
  amb.formulario.adicionar(`${base}.aposentadorias.ativa`, liga);
  sec.append(liga.no, criar('p', { class: 'small' },
    'Parte dos servidores deixa os ativos ao se aposentar e passa a receber provento. Quem se aposenta deixa de gerar encargos patronais. Sem esta regra, só a taxa de saída tira gente da base, e ela não gera provento.'));
  if (!ap) return sec;

  sec.append(faixa('info', criar('strong', {}, 'Coluna da planilha: meses até aposentar.'),
    ' A coluna ', criar('code', {}, 'meses_ate_aposentadoria'),
    ' é uma contagem de meses, de 0 a 720, calculada pelo RH fora do simulador: quantos meses faltam, a partir do mês da posição, para o grupo cumprir a regra de aposentadoria. 0 quer dizer que já cumpriu; vazio, que não se aposenta no horizonte. Nenhuma data, idade ou tempo de contribuição vai para a planilha. Agrupe as linhas e arredonde para múltiplos de 6 meses antes de importar.'));
  sec.append(faixa('aviso', criar('strong', {}, 'Cuidado com a taxa de saída.'),
    ' Com a aposentadoria por regra ligada, a taxa de saída do estudo deve valer só para exoneração e óbito. Se ela também contar aposentadorias, a mesma saída é contada duas vezes. O cálculo mostra um aviso quando as duas estão ligadas.'));

  const regime = campo({
    rotulo: 'Quem paga o provento', tipo: 'selecao', valor: ap.regime,
    opcoes: [{ valor: 'rpps', texto: 'O ente, pelo regime próprio (RPPS)' }, { valor: 'rgps', texto: 'O INSS (RGPS): o servidor sai da conta do ente' }],
    aoMudar: (v) => amb.mudar((e) => { M(e).aposentadorias.regime = v; }),
    ajuda: 'No RGPS o provento é pago pelo INSS: quem se aposenta sai da conta e nada vai para os inativos.',
  });
  amb.formulario.adicionar(`${base}.aposentadorias.regime`, regime);
  const atraso = campoModelo(amb, `${base}.aposentadorias.atraso_concessao_meses`, {
    rotulo: 'Atraso da concessão (meses)', inputmode: 'numeric', ler: () => String(ap.atraso_concessao_meses),
    escrever: (e, v) => { M(e).aposentadorias.atraso_concessao_meses = inteiroOuTexto(v); }, ajuda: 'De 0 a 24. Prazo médio do processo; o provento começa depois dele.',
  });
  const ing = campoModelo(amb, `${base}.aposentadorias.ingressantes_meses`, {
    rotulo: 'Meses até um novo servidor se aposentar', inputmode: 'numeric', ler: () => (ap.ingressantes_meses == null ? '' : String(ap.ingressantes_meses)),
    escrever: (e, v) => inteiroOpcional(M(e).aposentadorias, 'ingressantes_meses', v),
    ajuda: 'Opcional, de 0 a 720. Vazio: nenhum servidor que ingressa no horizonte se aposenta dentro dele.',
  });
  sec.append(criar('div', { class: 'grade g3' }, regime.no, atraso.no, ing.no));

  // regra de cada coorte: paridade sem padrão
  const codigos = codigosDeCoorte(car);
  sec.append(criar('h4', {}, 'Regra de cada coorte'),
    criar('p', { class: 'small' }, criar('strong', {}, 'A paridade não tem padrão: é regra do ente, e você precisa escolher. '),
      'Sem essa escolha o cálculo não roda: o simulador não presume um direito que a lei do ente pode dar ou tirar. ',
      'Com paridade, o provento acompanha a tabela e as revisões gerais. Sem paridade, o valor da aposentadoria fica congelado e só sobe pelo índice abaixo. Na União a paridade vale só para quem ingressou até 31/12/2003 (EC 41/2003, art. 7º; EC 103/2019, art. 4º) ',
      selo('a conferir', 'aviso'), '; em estado e município vale a lei do ente.'),
    erroDeLista(amb, `${base}.aposentadorias.por_coorte`));
  const cab = criar('tr', {}, ['Coorte', 'Paridade (obrigatória)', 'Provento (% da remuneração)', 'Aposentam por ano (% dos elegíveis)'].map((t) => criar('th', { scope: 'col' }, t)));
  const linhas = codigos.map((cod) => {
    const r = regraDeCoorte(ap.por_coorte, cod) ?? regraAposentadoriaNova();
    const cam = `${base}.aposentadorias.por_coorte.${cod}`;
    const R = (e) => regraDeCoorte(M(e).aposentadorias.por_coorte, cod) ?? definirRegra(M(e).aposentadorias.por_coorte, cod, regraAposentadoriaNova());
    const nome = cod === COORTE_UNICA ? 'todos os servidores' : `coorte ${cod}`;
    const par = campo({
      rotulo: `Paridade: ${nome}`, ocultarRotulo: true, tipo: 'selecao', valor: r.paridade === true ? 'sim' : r.paridade === false ? 'nao' : '',
      opcoes: [{ valor: '', texto: 'Escolha' }, { valor: 'sim', texto: 'Com paridade' }, { valor: 'nao', texto: 'Sem paridade' }],
      aoMudar: (v) => { amb.mudar((e) => { R(e).paridade = v === 'sim' ? true : v === 'nao' ? false : null; }); amb.redesenhar(); },
    });
    par.entrada.setAttribute('aria-required', 'true');
    amb.formulario.adicionar(`${cam}.paridade`, par);
    amb.formulario.adicionar(cam, par); // APOSENTADORIA_SEM_REGRA vem no caminho da coorte
    const pct = campoModelo(amb, `${cam}.percentual_provento`, {
      rotulo: `Percentual do provento: ${nome}`, ocultarRotulo: true, inputmode: 'decimal', ler: () => decimalParaCampo(r.percentual_provento),
      escrever: (e, v) => { R(e).percentual_provento = campoParaDecimal(v); },
    });
    const adesao = campoModelo(amb, `${cam}.adesao_anual_pct`, {
      rotulo: `Adesão anual: ${nome}`, ocultarRotulo: true, inputmode: 'decimal', ler: () => decimalParaCampo(r.adesao_anual_pct),
      escrever: (e, v) => { R(e).adesao_anual_pct = campoParaDecimal(v); },
    });
    return criar('tr', {}, criar('th', { scope: 'row' }, cod === COORTE_UNICA ? 'Todos os servidores' : cod), criar('td', {}, par.no), criar('td', {}, pct.no), criar('td', {}, adesao.no));
  });
  sec.append(comoCartoes(criar('div', { class: 'rolagem' }, criar('table', { class: 'tabela-campos' },
    criar('caption', { class: 'so-leitor' }, 'Regra de aposentadoria de cada coorte'), criar('thead', {}, cab), criar('tbody', {}, linhas)))),
  criar('p', { class: 'small muted' }, 'Provento: de mais de 0 até 100. A tela começa com 100 só como ponto de partida: a regra de cálculo depende da lei do ente, então confira. Adesão: de mais de 0 até 100; começa com 100 (todos se aposentam assim que elegíveis; o abono de permanência pode retardar).'));

  if (temSemParidade(car)) sec.append(indiceSemParidade(amb));
  return sec;
}

/** Índice anual dos benefícios sem paridade (`estudo.inativos.indice_sem_paridade`, seção 6.1): vale para o estudo inteiro. */
function indiceSemParidade(amb) {
  const est = amb.estudo();
  const lista = est.estudo.inativos?.indice_sem_paridade ?? [];
  const caminho = 'estudo.inativos.indice_sem_paridade';
  const I = (e) => (e.estudo.inativos ??= inativosPadrao()).indice_sem_paridade;
  const sec = criar('div', { class: 'indice-sem-paridade' }, criar('h4', {}, 'Índice de reajuste de quem não tem paridade'),
    criar('p', { class: 'small' }, 'Informe o índice anual da lei do ente (CF, art. 40, § 8º) ', selo('a conferir', 'aviso'), '. Vale para o estudo inteiro, não só para esta carreira. ',
      lista.length ? null : criar('strong', { id: 'rotulo-sem-reajuste' }, 'Sem índice cadastrado: os benefícios sem paridade ficam sem reajuste.')),
    erroDeLista(amb, caminho));
  if (lista.length) {
    const cab = criar('tr', {}, ['Item', 'Data-base (AAAA-MM)', 'Percentual (%)', 'Ações'].map((t) => criar('th', { scope: 'col' }, t)));
    const linhas = lista.map((x, i) => {
      const mes = campoModelo(amb, `${caminho}[${i}].mes`, { rotulo: `Índice ${i + 1}: data-base`, ocultarRotulo: true, ler: () => x.mes, escrever: (e, v) => { I(e)[i].mes = v.trim(); } });
      const pct = campoModelo(amb, `${caminho}[${i}].percentual`, {
        rotulo: `Índice ${i + 1}: percentual`, ocultarRotulo: true, inputmode: 'decimal', ler: () => decimalParaCampo(x.percentual), escrever: (e, v) => { I(e)[i].percentual = campoParaDecimal(v); },
      });
      const rem = botaoRemover(amb, { rotulo: `Remover o índice ${i + 1}`, preenchida: () => Boolean(x.mes || String(x.percentual ?? '') !== ''), aoRemover: (e) => { I(e).splice(i, 1); } });
      return criar('tr', {}, criar('th', { scope: 'row' }, String(i + 1)), criar('td', {}, mes.no), criar('td', {}, pct.no), criar('td', {}, rem));
    });
    sec.append(comoCartoes(criar('div', { class: 'rolagem' }, criar('table', { class: 'tabela-campos' },
      criar('caption', { class: 'so-leitor' }, 'Índice de reajuste dos benefícios sem paridade'), criar('thead', {}, cab), criar('tbody', {}, linhas)))));
  }
  sec.append(acoes(botao('Adicionar índice', {
    grava: true, desabilitado: lista.length >= MAX_INDICE_SEM_PARIDADE, atributos: { id: 'btn-indice-sem-paridade' },
    aoClicar: () => { amb.mudar((e) => { I(e).push({ mes: '', percentual: '' }); }); amb.redesenhar(); },
  })));
  return sec;
}

// ----- ingressos (#16)

function blocoIngressos(amb, a, base, car, mov, atual, C, M) {
  const ing = mov.ingressos;
  const sec = subsecao('Ingressos de novos servidores');
  const preenchido = () => Boolean(ing && (ing.plano.length || ing.reposicao.pct !== '0' || ing.reposicao.motivos !== 'ambos' || ing.reposicao.atraso_meses !== 0
    || ing.grupos.length !== 1 || ing.grupos.some((g) => g.posicao_eixo1 || g.posicao_eixo2 || g.posicao_proposta_eixo1 || g.posicao_proposta_eixo2)));
  const liga = interruptor(amb, {
    rotulo: 'Incluir ingressos de novos servidores', ligado: Boolean(ing), preenchido, atributo: 'data-ingressos',
    apagaTexto: 'o plano, a reposição e os grupos de ingresso',
    ligar: (e) => { M(e).ingressos = ingressosNovo(); },
    desligar: (e) => { M(e).ingressos = null; limparMovimentacao(C(e)); },
  });
  amb.formulario.adicionar(`${base}.ingressos.ativo`, liga);
  sec.append(liga.no, criar('p', { class: 'small' },
    'Sem ingressos, a base só encolhe: com saída ou aposentadoria ligadas, a despesa fica subestimada em horizontes longos. A quantidade de ingressantes é a mesma nos dois cenários; só a posição em que entram pode mudar na proposta.'));
  if (!ing) return sec;

  // plano de ingressos
  sec.append(criar('h4', {}, 'Plano de ingressos'),
    criar('p', { class: 'small muted' }, 'Quantos servidores entram em cada mês (editais e concursos planejados). Um concurso por ano é uma linha por ano, no mês da posse. Até 360 itens; o mês é posterior ao da posição da base. Quantidade de 1 a 100.000.'),
    erroDeLista(amb, `${base}.ingressos.plano`));
  if (ing.plano.length) {
    const cab = criar('tr', {}, ['Item', 'Mês da posse (AAAA-MM)', 'Quantidade', 'Ações'].map((t) => criar('th', { scope: 'col' }, t)));
    const linhas = ing.plano.map((x, i) => {
      const mes = campoModelo(amb, `${base}.ingressos.plano[${i}].mes`, { rotulo: `Ingresso ${i + 1}: mês`, ocultarRotulo: true, ler: () => x.mes, escrever: (e, v) => { M(e).ingressos.plano[i].mes = v.trim(); } });
      const qtd = campoModelo(amb, `${base}.ingressos.plano[${i}].quantidade`, {
        rotulo: `Ingresso ${i + 1}: quantidade`, ocultarRotulo: true, inputmode: 'numeric', ler: () => String(x.quantidade), escrever: (e, v) => { M(e).ingressos.plano[i].quantidade = inteiroOuTexto(v); },
      });
      const rem = botaoRemover(amb, { rotulo: `Remover o ingresso ${i + 1}`, preenchida: () => Boolean(x.mes || String(x.quantidade ?? '') !== ''), aoRemover: (e) => { M(e).ingressos.plano.splice(i, 1); } });
      return criar('tr', {}, criar('th', { scope: 'row' }, String(i + 1)), criar('td', {}, mes.no), criar('td', {}, qtd.no), criar('td', {}, rem));
    });
    sec.append(comoCartoes(criar('div', { class: 'rolagem' }, criar('table', { class: 'tabela-campos' },
      criar('caption', { class: 'so-leitor' }, 'Plano de ingressos por mês'), criar('thead', {}, cab), criar('tbody', {}, linhas)))));
  } else sec.append(criar('p', { class: 'muted' }, 'Nenhum ingresso no plano. Só a reposição abaixo, se houver, traz gente nova.'));
  sec.append(acoes(botao('Adicionar ingresso', {
    grava: true, desabilitado: ing.plano.length >= MAX_PLANO_INGRESSOS, atributos: { id: 'btn-ingresso-plano' },
    aoClicar: () => { amb.mudar((e) => { M(e).ingressos.plano.push({ mes: '', quantidade: '' }); }); amb.redesenhar(); },
  })));

  // reposição
  const pct = campoModelo(amb, `${base}.ingressos.reposicao.pct`, {
    rotulo: 'Reposição das saídas (%)', inputmode: 'decimal', ler: () => decimalParaCampo(ing.reposicao.pct), escrever: (e, v) => { M(e).ingressos.reposicao.pct = campoParaDecimal(v); },
    ajuda: 'De 0 a 200. A cada mês entram tantos servidores quanto este percentual das saídas. 0: sem reposição.',
  });
  const motivos = campo({
    rotulo: 'O que é reposto', tipo: 'selecao', valor: ing.reposicao.motivos,
    opcoes: [{ valor: 'ambos', texto: 'Saídas e aposentadorias' }, { valor: 'saidas', texto: 'Só as saídas' }, { valor: 'aposentadorias', texto: 'Só as aposentadorias' }],
    aoMudar: (v) => amb.mudar((e) => { M(e).ingressos.reposicao.motivos = v; }),
  });
  amb.formulario.adicionar(`${base}.ingressos.reposicao.motivos`, motivos);
  const atraso = campoModelo(amb, `${base}.ingressos.reposicao.atraso_meses`, {
    rotulo: 'Atraso da reposição (meses)', inputmode: 'numeric', ler: () => String(ing.reposicao.atraso_meses), escrever: (e, v) => { M(e).ingressos.reposicao.atraso_meses = inteiroOuTexto(v); },
    ajuda: 'De 0 a 60. Tempo médio de um concurso.',
  });
  sec.append(criar('h4', {}, 'Reposição'), criar('div', { class: 'grade g3' }, pct.no, motivos.no, atraso.no));

  // grupos de ingresso
  const [e1, e2] = atual.regras.eixos;
  const prop = car.cenarios.filter((c) => c.papel === 'proposta');
  const rotProp = (n) => ({ nome: (prop[0]?.regras.eixos[n].nome ?? [e1, e2][n].nome), rotulos: [...new Set(prop.flatMap((c) => c.regras.eixos[n].rotulos))] });
  sec.append(criar('h4', {}, 'Onde os novos servidores entram'),
    criar('p', { class: 'small' }, 'Cada grupo é um cargo ou regra de entrada, com a sua parte dos ingressantes (os percentuais somam 100) e a posição em que entram no cenário atual. ',
      premissa('Na proposta, quem entra depois da vigência vai para a posição da proposta; se você deixar em branco, o cálculo usa o destino do enquadramento da posição do grupo. Quem entrou antes da vigência é enquadrado como qualquer servidor. É uma decisão de modelagem sua, não regra da lei.')),
    erroDeLista(amb, `${base}.ingressos.grupos`));
  const cab = criar('tr', {}, ['Grupo', 'Código', 'Parte (%)', `Atual: ${e1.nome}`, `Atual: ${e2.nome}`, `Proposta: ${rotProp(0).nome}`, `Proposta: ${rotProp(1).nome}`, 'Ações'].map((t) => criar('th', { scope: 'col' }, t)));
  const extras = [];
  const linhas = ing.grupos.map((g, i) => {
    const cam = `${base}.ingressos.grupos[${i}]`;
    const G = (e) => M(e).ingressos.grupos[i];
    const cod = campoModelo(amb, `${cam}.codigo`, { rotulo: `Grupo ${i + 1}: código`, ocultarRotulo: true, maxlength: 12, ler: () => g.codigo, escrever: (e, v) => { G(e).codigo = v.trim(); } });
    const parte = campoModelo(amb, `${cam}.percentual`, {
      rotulo: `Grupo ${i + 1}: parte dos ingressantes (%)`, ocultarRotulo: true, inputmode: 'decimal', ler: () => decimalParaCampo(g.percentual), escrever: (e, v) => { G(e).percentual = campoParaDecimal(v); },
    });
    const sel = (chave, eixo, vazio, rotulo) => {
      const s = campo({
        rotulo: `Grupo ${i + 1}: ${rotulo}`, ocultarRotulo: true, tipo: 'selecao', valor: g[chave] ?? '', opcoes: opcoesPosicao(eixo, vazio),
        aoMudar: (v) => amb.mudar((e) => opcional(G(e), chave, v)),
      });
      amb.formulario.adicionar(`${cam}.${chave}`, s);
      return s;
    };
    const rem = botaoRemover(amb, {
      rotulo: `Remover o grupo de ingresso ${i + 1}`, preenchida: () => Boolean(g.codigo || String(g.percentual ?? '') !== '' || g.posicao_eixo1 || g.posicao_eixo2 || g.posicao_proposta_eixo1 || g.posicao_proposta_eixo2 || g.titulacao || (g.valor_parcela_fixa && g.valor_parcela_fixa !== '0')),
      aoRemover: (e) => { M(e).ingressos.grupos.splice(i, 1); }, desabilitado: ing.grupos.length < 2, motivo: 'Precisa de ao menos 1 grupo.',
    });
    const tit = campoModelo(amb, `${cam}.titulacao`, {
      rotulo: `Grupo ${i + 1}: código de titulação (opcional)`, maxlength: 12, ler: () => g.titulacao ?? '', escrever: (e, v) => opcional(G(e), 'titulacao', v),
      ajuda: 'Só se a carreira tem parcela por titulação: o código com que o grupo entra.',
    });
    const fixa = campoModelo(amb, `${cam}.valor_parcela_fixa`, {
      rotulo: `Grupo ${i + 1}: parcela fixa por servidor (R$, opcional)`, inputmode: 'decimal', ler: () => (g.valor_parcela_fixa && g.valor_parcela_fixa !== '0' ? decimalParaCampo(g.valor_parcela_fixa) : ''), escrever: (e, v) => { G(e).valor_parcela_fixa = campoParaDecimal(v).trim() || '0'; },
    });
    extras.push(criar('tr', { class: 'linha-extra' }, criar('td', { colspan: 8 }, criar('div', { class: 'grade g2' }, tit.no, fixa.no))));
    return criar('tr', {}, criar('th', { scope: 'row' }, String(i + 1)), criar('td', {}, cod.no), criar('td', {}, parte.no),
      criar('td', {}, sel('posicao_eixo1', e1, 'Escolha', `posição no cenário atual, ${e1.nome}`).no), criar('td', {}, sel('posicao_eixo2', e2, 'Escolha', `posição no cenário atual, ${e2.nome}`).no),
      criar('td', {}, sel('posicao_proposta_eixo1', rotProp(0), 'Pelo enquadramento', `posição na proposta, ${rotProp(0).nome}`).no),
      criar('td', {}, sel('posicao_proposta_eixo2', rotProp(1), 'Pelo enquadramento', `posição na proposta, ${rotProp(1).nome}`).no), criar('td', {}, rem));
  });
  sec.append(comoCartoes(criar('div', { class: 'rolagem' }, criar('table', { class: 'tabela-campos' },
    criar('caption', { class: 'so-leitor' }, 'Grupos de ingresso e posição de entrada'), criar('thead', {}, cab), criar('tbody', {}, linhas.flatMap((l, i) => [l, extras[i]]))))));
  sec.append(acoes(botao('Adicionar grupo de ingresso', {
    grava: true, desabilitado: ing.grupos.length >= MAX_GRUPOS_INGRESSO, atributos: { id: 'btn-grupo-ingresso' },
    aoClicar: () => { amb.mudar((e) => { M(e).ingressos.grupos.push(grupoIngressoNovo(`G${M(e).ingressos.grupos.length + 1}`, '0')); }); amb.redesenhar(); },
  }), ing.grupos.length >= MAX_GRUPOS_INGRESSO ? criar('span', { class: 'small muted' }, `No máximo ${MAX_GRUPOS_INGRESSO} grupos.`) : null));
  return sec;
}

// ----------------------------------------------------------------------------- cota de vagas na trilha (#20)

/** Cota de vagas das trilhas do cenário (no máximo uma trilha por cenário), no fim da seção Trilhas. */
export function painelCota(p, amb) {
  const a = amb.sel.a;
  const b = amb.sel.b;
  const r = amb.regras();
  const base = `${amb.P()}.regras`;
  const R = (e) => e.carreiras[a].cenarios[b].regras;
  const sec = subsecao('Cota de vagas');
  comAjuda(sec.querySelector('h3'), 'cota');
  sec.append(criar('p', { class: 'small' },
    'Algumas carreiras limitam por lei quantos servidores podem subir por ano (cota por classe, vagas por nível, teto de promoções). Quando há mais candidatos do que vagas, vale o ',
    criar('strong', {}, 'rateio proporcional'),
    ': todos os candidatos avançam na mesma proporção (vagas dividido por candidatos). Quem não avança tenta de novo na janela do ano seguinte, sem cumprir o interstício outra vez. Uma cota vale para uma trilha por cenário.'),
  criar('p', { class: 'small muted', id: 'exemplo-rateio-cota' }, 'Exemplo: 400 candidatos e 80 vagas. Avança 1 em cada 5 (20%) e os outros 320 esperam.'));
  sec.append(erroDeLista(amb, `${base}.trilhas`));
  if (!r.trilhas.length) { sec.append(criar('p', { class: 'muted' }, 'Ligue uma trilha antes para cadastrar a cota de vagas. Opcional.')); p.append(sec); return; }

  const i = r.trilhas.findIndex((t) => t.cota);
  const nomeTrilha = (t, k) => `Trilha ${k + 1}: ${t.eixo === 1 ? 'promoção' : 'progressão'} (${t.id})`;
  const escolha = campo({
    rotulo: 'Trilha com cota de vagas', tipo: 'selecao', valor: i < 0 ? '' : String(i),
    opcoes: [{ valor: '', texto: 'Nenhuma: sem limite de vagas' }, ...r.trilhas.map((t, k) => ({ valor: String(k), texto: nomeTrilha(t, k) }))],
    aoMudar: async (v) => {
      const cota = i >= 0 ? r.trilhas[i].cota : null;
      const mexida = Boolean(cota && (cota.janela_mes !== '' || cota.modo !== '' || cota.valores.length !== 1 || cota.valores[0].valor !== '' || cota.escopo !== 'carreira' || cota.acumula_sobra));
      if (mexida) {
        const ok = await confirmar({ titulo: 'Trocar a cota de trilha?', texto: 'A cota atual (vagas, janela e opções) é apagada.', confirmar: 'Trocar e apagar', perigo: true });
        if (!ok) { amb.redesenhar(); return; }
      }
      amb.mudar((e) => {
        for (const t of R(e).trilhas) delete t.cota;
        if (v !== '') R(e).trilhas[Number(v)].cota = cotaNova();
      });
      amb.redesenhar();
    },
    ajuda: 'No máximo uma trilha por cenário tem cota.',
  });
  escolha.entrada.setAttribute('data-cota-trilha', '');
  sec.append(escolha.no);
  if (i < 0) { p.append(sec); return; }

  const t = r.trilhas[i];
  const c = t.cota;
  const cam = `${base}.trilhas[${i}].cota`;
  const T = (e) => R(e).trilhas[i].cota;
  const janela = campo({
    rotulo: 'Mês em que as vagas são concedidas', tipo: 'selecao', valor: c.janela_mes === '' ? '' : String(c.janela_mes),
    opcoes: [{ valor: '', texto: 'Escolha' }, ...MESES.map((m, k) => ({ valor: String(k + 1), texto: m }))],
    aoMudar: (v) => amb.mudar((e) => { T(e).janela_mes = v === '' ? '' : Number(v); }),
    ajuda: 'Vem da lei ou da prática do órgão. Quem já cumpriu os requisitos espera esse mês.',
  });
  amb.formulario.adicionar(`${cam}.janela_mes`, janela);
  const modo = campo({
    rotulo: 'Como a cota é medida', tipo: 'selecao', valor: c.modo,
    opcoes: [{ valor: '', texto: 'Escolha' }, { valor: 'absoluto', texto: 'Número de vagas' }, { valor: 'percentual', texto: 'Percentual dos servidores' }],
    aoMudar: (v) => { amb.mudar((e) => { T(e).modo = v; }); amb.redesenhar(); },
  });
  amb.formulario.adicionar(`${cam}.modo`, modo);
  const escopo = campo({
    rotulo: 'A quem a cota se aplica', tipo: 'selecao', valor: c.escopo,
    opcoes: [{ valor: 'carreira', texto: 'Uma cota para a carreira toda' }, { valor: 'por_posicao_origem', texto: 'Uma cota para cada posição de origem' }],
    aoMudar: (v) => amb.mudar((e) => { T(e).escopo = v; }),
    ajuda: 'Por posição de origem: por exemplo, 20% dos servidores da classe A, e a mesma conta para cada outra classe.',
  });
  amb.formulario.adicionar(`${cam}.escopo`, escopo);
  sec.append(criar('div', { class: 'grade g3' }, janela.no, modo.no, escopo.no));

  // vagas por exercício
  const unidade = c.modo === 'percentual' ? 'Percentual (%)' : c.modo === 'absoluto' ? 'Vagas por ano' : 'Valor';
  sec.append(criar('h4', {}, 'Vagas por ano'),
    criar('p', { class: 'small muted' }, 'Informe o ano e o valor da lei, da LDO ou da dotação. Uma linha sem ano vale para todos os anos que não tiverem linha própria; todo ano do horizonte precisa de um valor.'),
    erroDeLista(amb, `${cam}.valores`));
  const cab = criar('tr', {}, ['Item', 'Ano (vazio = demais anos)', unidade, 'Ações'].map((x) => criar('th', { scope: 'col' }, x)));
  const linhas = c.valores.map((v, k) => {
    const ano = campoModelo(amb, `${cam}.valores[${k}].exercicio`, {
      rotulo: `Cota ${k + 1}: ano`, ocultarRotulo: true, inputmode: 'numeric', placeholder: 'Demais anos', ler: () => (v.exercicio == null ? '' : String(v.exercicio)),
      escrever: (e, x) => inteiroOpcional(T(e).valores[k], 'exercicio', x),
    });
    const val = campoModelo(amb, `${cam}.valores[${k}].valor`, {
      rotulo: `Cota ${k + 1}: ${unidade.toLowerCase()}`, ocultarRotulo: true, inputmode: 'decimal', ler: () => decimalParaCampo(v.valor), escrever: (e, x) => { T(e).valores[k].valor = campoParaDecimal(x); },
    });
    const [rem, razaoRem] = botaoRemover(amb, {
      rotulo: `Remover a linha ${k + 1} da cota`, preenchida: () => Boolean(v.exercicio != null || String(v.valor ?? '') !== ''),
      aoRemover: (e) => { T(e).valores.splice(k, 1); }, desabilitado: c.valores.length < 2, motivo: 'Precisa de ao menos 1 linha.',
    });
    return criar('tr', {}, criar('th', { scope: 'row' }, String(k + 1)), criar('td', {}, ano.no), criar('td', {}, val.no),
      criar('td', {}, rem, razaoRem));
  });
  sec.append(comoCartoes(criar('div', { class: 'rolagem' }, criar('table', { class: 'tabela-campos' },
    criar('caption', { class: 'so-leitor' }, 'Vagas por ano da cota'), criar('thead', {}, cab), criar('tbody', {}, linhas)))),
  acoes(botao('Adicionar ano', {
    grava: true, desabilitado: c.valores.length >= MAX_VALORES_COTA, atributos: { id: 'btn-cota-valor' },
    aoClicar: () => { amb.mudar((e) => { T(e).valores.push({ exercicio: null, valor: '' }); }); amb.redesenhar(); },
  })));

  // sobra de vagas
  const acumula = campo({
    rotulo: 'A sobra de vagas acumula para o ano seguinte', tipo: 'caixa', valor: c.acumula_sobra, classe: 'interruptor',
    aoMudar: (v) => { amb.mudar((e) => { T(e).acumula_sobra = v; }); amb.redesenhar(); },
  });
  acumula.entrada.setAttribute('data-cota-acumula', '');
  amb.formulario.adicionar(`${cam}.acumula_sobra`, acumula);
  sec.append(acumula.no, criar('p', { class: 'small', id: 'nota-sobra-vagas' },
    c.acumula_sobra ? premissa('As vagas que sobram num ano (menos candidatos que vagas) somam às do ano seguinte, e mais vagas acumuladas deixam o rateio menos restritivo nos anos seguintes. Ligue só se a lei do ente prevê isso.')
      : premissa('Desligada: a vaga que sobra num ano se perde e não passa para o ano seguinte. Ligue só se a lei do ente prevê acumular.')));
  sec.append(criar('p', { class: 'small muted' }, 'A cota decide quem é contemplado; a taxa de êxito da trilha decide quem cumpre os requisitos. Se a proposta não tiver trilha no mesmo eixo, quem espera vaga na vigência deixa de esperar e o cálculo avisa.'));
  p.append(sec);
}
