// T2. Cadastro da carreira (F1; CA-01 a CA-04, CA-22, CA-24; redesign v2, parte 2): uma página só, com índice lateral e o estado
// de cada seção (Pronto, Falta, Opcional ou N problemas): estrutura (com cargas horárias e hora-aula), tabela (por carga e por
// fator), trilhas (com primeiro interstício, ganho depois do topo e estágio), parcelas, versões e revisão geral.
// Edita o estudo aberto direto no modelo JSON (estado.editar); o motor valida e cada campo mostra o motivo do erro.
// Abaixo de 860 px a página é só de leitura (campos desabilitados, com o aviso "Edite pelo computador"; spec D10).
import { LIMITES } from '../../motor/constantes.js';
import { mesValido } from '../../motor/numero.js';
import { ajuda, campoComAjuda, comAjuda } from '../ajuda.js';
import { mostrarAvisoPendente } from '../avisos.js';
import {
  acoes, botao, campo, comoCartoes, confirmar, abrirDialogo, faixa, Formulario, nomeDoCaminho, razao, selo, semCaminho, subsecao, tabela,
} from '../componentes.js';
import { SECOES, alvoDoCaminho, ehValorDeExemplo, estadoDasSecoes, secaoDoCaminho } from '../completude.js';
import { anexar, criar, esvaziar, linkRota } from '../dom.js';
import { assinar, editar, estado } from '../estado.js';
import { aplicarLeitura } from '../leitura.js';
import { textoColunasFaltantes } from '../importacao.js';
import { campoParaDecimal, decimalParaCampo, reais } from '../formatar.js';
import {
  MAX_PROPOSTAS, ajustarRegras, cargasDaCarreira, carreiraCopiada, carreiraNova, cenarioDuplicado, notasComAConferir, idsDeTrilhasDaCarreira, lerRotulos, somarMeses, tabelaDaVersao, tabelaDe,
  tabelasDaVersaoUi, versaoDuplicada,
} from '../modelo.js';
import { assinarSelecao, avisarSelecao, escolher, escolherAmbos, escolherCadastro, escolherCarreira, normalizarSelecao, sel } from '../selecao.js';
import { podeEditar } from '../perfil.js';
import { lerEstudo } from '../../motor/formato.js';
import { carregarModelo, modeloPorId } from '../modelos.js';
import { campoModelo } from './campos-modelo.js';
import { marcaCenario } from './resultado-v2.js';
import { painelCargas } from './carreiras-cargas.js';
import { painelVpni, painelSuspensoes } from './carreiras-etapa3.js';
import { painelMovimentacao } from './carreiras-etapa6.js';
import { painelCargos, painelEnquadramentoAvancado, painelEventos } from './carreiras-etapa4.js';
import { faixaImpacto } from './carreiras-impacto.js';
import { painelParcelas, painelTrilhas } from './carreiras-regras.js';
import { painelTabela } from './carreiras-tabela.js';

/** Seleciona carreira e cenário do cadastro antes de abrir a tela. `secao`: seção a mostrar. */
export function selecionarCenario(a, b, secao = 'estrutura') {
  escolherCadastro(a, b, secao);
}

/** Seleção ligada ao caminho de um erro: { a, b, secao } ou null (erro da base ou de algo que a tela não edita). */
export function destinoDoCaminho(caminho) {
  const secao = secaoDoCaminho(caminho);
  if (!secao) return null;
  const alvo = alvoDoCaminho(caminho);
  return { a: alvo?.a, b: alvo?.b ?? undefined, secao };
}

const ESTADO_SELO = { pronto: (t) => selo(t, 'ok'), falta: (t) => selo(t, 'aviso'), opcional: (t) => selo(t, 'neutro'), erro: (t) => selo(t, 'erro') };
/** Termo com "?" ao lado do título de cada seção (um por termo na tela). */
const AJUDA_DA_SECAO = { estrutura: 'eixo', trilhas: 'trilha', parcelas: 'parcela', revisao: 'revisao', vpni: 'vpni', suspensoes: 'suspensao', eventos: 'eventos' };
const ICONE_IX = { pronto: '✔', falta: '▲', opcional: '○', erro: '✖' };

export function telaCarreiras(container) {
  normalizarSelecao();
  mostrarAvisoPendente(container);
  const raiz = criar('div', { class: 'carr' });
  const indiceNo = criar('nav', { class: 'indice', 'aria-label': 'Seções desta página' });
  const corpoNo = criar('div', { class: 'carr-corpo' });
  const avisosNo = criar('div', { class: 'carr-avisos' });
  const colunasNo = criar('div', { class: 'aviso-colunas' });
  const resumoNo = criar('div', { class: 'resumo-erros' });
  const edicao = criar('fieldset', { class: 'edicao' }, criar('legend', { class: 'so-leitor' }, 'Regras da carreira'));
  const topo = criar('div', { class: 'seletores' });
  const secoesNo = criar('div', { class: 'secoes' });
  edicao.append(topo, secoesNo);
  corpoNo.append(avisosNo, colunasNo, resumoNo, edicao);
  raiz.append(indiceNo, corpoNo);
  const impactoNo = criar('div', { class: 'carr-impacto' });
  container.append(raiz, impactoNo);

  const carreira = () => estado.estudo.carreiras[sel.a];
  const cenario = () => carreira().cenarios[sel.b];
  const regras = () => cenario().regras;
  const P = () => `carreiras[${sel.a}].cenarios[${sel.b}]`;
  let secoes = {};
  const mq = window.matchMedia('(max-width: 859px)');

  const ambBase = {
    sel, carreira, cenario, regras, P,
    estudo: () => estado.estudo,
    mudar: (fn, op) => editar(fn, op),
    aplicarErros: () => atualizarErros(),
    irParaSecao: (id) => irParaSecao(id),
    redesenharSecao: (id) => redesenharSecao(id),
  };
  const ambDe = (id) => ({ ...ambBase, formulario: secoes[id].form, redesenhar: () => redesenharSecao(id) });

  // ------------------------------------------------------------- estados das seções
  const atualizarEstados = () => {
    esvaziar(colunasNo);
    const faltam = textoColunasFaltantes(carreira());
    if (faltam) {
      colunasNo.append(faixa('aviso', criar('strong', {}, 'A base gravada precisa ser importada de novo.'), ' ', faltam, ' ', linkRota('Ir para Base de servidores', '#/base')));
    }
    const est = estadoDasSecoes(estado.estudo, sel.a, sel.b, estado.validacao.erros);
    for (const s of SECOES) {
      const x = est[s.id];
      const sc = secoes[s.id];
      if (!sc) continue;
      esvaziar(sc.chip);
      sc.chip.append(ESTADO_SELO[x.estado](x.texto));
      esvaziar(sc.ixEstado);
      sc.ixEstado.className = `ix-estado ix-${x.estado}`;
      sc.ixEstado.append(criar('span', { 'aria-hidden': 'true' }, `${ICONE_IX[x.estado]} `), x.texto);
    }
  };

  // ------------------------------------------------------------- resumo de problemas
  const irParaSecao = (id) => {
    const sc = secoes[id];
    if (!sc) return;
    sc.no.scrollIntoView({ block: 'start' });
    sc.titulo.focus({ preventScroll: true });
    for (const x of Object.values(secoes)) x.ix?.setAttribute('aria-current', x === sc ? 'true' : 'false');
  };
  const irPara = (caminho) => {
    const d = destinoDoCaminho(caminho);
    if (!d) return;
    const mudou = (d.a !== undefined && d.a !== sel.a) || (d.b !== undefined && d.b !== sel.b);
    if (mudou) escolher(d.a ?? sel.a, d.b ?? sel.b);
    irParaSecao(d.secao);
    setTimeout(() => { for (const sc of Object.values(secoes)) sc.form.focar(caminho); }, 0);
  };
  const atualizarErros = () => {
    const erros = estado.validacao.erros;
    for (const sc of Object.values(secoes)) sc.form.aplicar(erros);
    esvaziar(resumoNo);
    atualizarEstados();
    if (!erros.length) return;
    const itens = erros.slice(0, 12).map((e) => {
      const texto = `${nomeDoCaminho(e.caminho)}: ${semCaminho(e.mensagem)}`;
      const eBase = /\.base(\.|\[|$)/.test(e.caminho);
      return criar('li', {}, destinoDoCaminho(e.caminho) ? botao(texto, { variante: 'link', aoClicar: () => irPara(e.caminho) })
        : eBase ? [texto, ' ', linkRota('Ir para Base de servidores', '#/base')] : texto);
    });
    resumoNo.append(criar('div', { class: 'faixa faixa-erro', role: 'alert' },
      criar('span', { 'aria-hidden': 'true' }, '✖'),
      criar('div', { class: 'faixa-texto' },
        criar('strong', { id: 'resumo-titulo' }, `${erros.length} ${erros.length === 1 ? 'problema impede' : 'problemas impedem'} salvar.`),
        criar('ul', { class: 'lista-simples' }, itens, erros.length > 12 ? criar('li', {}, `E mais ${erros.length - 12}.`) : null))));
  };

  // ------------------------------------------------------------- seletores e ações da carreira
  const desenharTopo = () => {
    esvaziar(topo);
    const cs = estado.estudo.carreiras;
    const selCar = campo({
      rotulo: 'Carreira', tipo: 'selecao', valor: String(sel.a), classe: 'campo-curto campo-leitura-ok',
      opcoes: cs.map((c, i) => ({ valor: String(i), texto: c.nome })),
      aoMudar: (v) => { escolherCarreira(Number(v)); },
    });
    const cens = carreira().cenarios;
    const nProp = cens.filter((c) => c.papel === 'proposta').length;
    const bNova = botao('Nova carreira', { grava: true,
      desabilitado: cs.length >= LIMITES.carreiras, atributos: { id: 'btn-nova-carreira' },
      aoClicar: () => dialogoNovaCarreira(),
    });
    const bExc = botao('Excluir carreira', { grava: true,
      variante: 'perigo', desabilitado: cs.length < 2, atributos: { id: 'btn-excluir-carreira' },
      aoClicar: async () => {
        const ok = await confirmar({
          titulo: 'Excluir carreira', texto: `Excluir a carreira "${carreira().nome}", com a base e todos os cenários? Esta ação não tem volta (o estudo grava sozinho).`,
          confirmar: 'Excluir carreira', perigo: true,
        });
        if (!ok) return;
        const id = carreira().id;
        editar((e) => { e.carreiras.splice(sel.a, 1); }, { removerCarreira: id });
        escolherCarreira(0);
      },
    });
    const bDup = botao('Duplicar cenário', { grava: true,
      desabilitado: nProp >= MAX_PROPOSTAS, atributos: { id: 'btn-duplicar-cenario' },
      aoClicar: () => {
        const novo = cenarioDuplicado(estado.estudo, carreira(), cenario().id);
        if (!novo) return;
        editar((e) => { e.carreiras[sel.a].cenarios.push(novo); });
        escolherAmbos(sel.a, carreira().cenarios.length - 1);
      },
    });
    const bExcCen = botao('Excluir cenário', { grava: true,
      variante: 'perigo', desabilitado: cenario().papel === 'atual', atributos: { id: 'btn-excluir-cenario' },
      aoClicar: async () => {
        const ok = await confirmar({ titulo: 'Excluir cenário', texto: `Excluir o cenário "${cenario().nome}"?`, confirmar: 'Excluir cenário', perigo: true });
        if (!ok) return;
        editar((e) => { e.carreiras[sel.a].cenarios.splice(sel.b, 1); });
        escolher(sel.a, carreira().cenarios.findIndex((c) => c.papel === 'atual'));
      },
    });
    // Topo enxuto: carreira, "Nova carreira" (primário) e as ações menos usadas num menu "Mais ações".
    const razoes = [
      nProp >= MAX_PROPOSTAS ? razao(bDup, `No máximo ${MAX_PROPOSTAS} propostas por carreira.`) : null,
      cenario().papel === 'atual' ? razao(bExcCen, 'O cenário atual não pode ser excluído.') : null,
      cs.length < 2 ? razao(bExc, 'O estudo precisa de ao menos uma carreira.') : null,
    ];
    const menuAcoes = criar('details', { class: 'menu-acoes', id: 'menu-acoes-carreira' },
      criar('summary', {}, 'Mais ações'),
      criar('div', { class: 'menu-acoes-lista' }, bDup, razoes[0], bExcCen, razoes[1], bExc, razoes[2]));
    const fecharMenu = () => { menuAcoes.open = false; };
    menuAcoes.addEventListener('keydown', (e) => { if (e.key === 'Escape' && menuAcoes.open) { fecharMenu(); menuAcoes.querySelector('summary').focus(); } });
    menuAcoes.addEventListener('focusout', (e) => { if (menuAcoes.open && !menuAcoes.contains(e.relatedTarget) && e.relatedTarget) fecharMenu(); });
    for (const b of menuAcoes.querySelectorAll('button')) b.addEventListener('click', fecharMenu);
    selCar.no.classList.add('campo-carreira-topo');
    topo.append(criar('div', { class: 'topo-carreira' }, selCar.no, bNova, menuAcoes));
    if (cenario().papel === 'atual') {
      // Ir para a proposta não grava nada: o botão vale também no celular e para o Leitor (data-consulta).
      const irPara = cens.map((c, i) => ({ c, i })).filter((x) => x.c.papel === 'proposta').map(({ c, i }) => botao(`${podeEditar() ? 'Editar' : 'Ver'} a ${c.nome}`, {
        atributos: { 'data-consulta': '', 'data-editar-proposta': String(i) },
        aoClicar: () => { escolher(sel.a, i); document.querySelector('.carr-corpo #s-proposta input:not(:disabled)')?.focus(); },
      }));
      topo.append(criar('div', { class: 'faixa faixa-info nota-atual' },
        criar('p', {}, criar('strong', {}, 'Você está no cenário atual. '), 'Cada proposta segue estas regras até a vigência dela; depois, usa regras próprias, que não mudam junto.',
          nProp ? null : ' Para testar uma ideia sem mexer nele, use "+ Nova proposta".'),
        irPara.length ? criar('div', { class: 'nota-atual-acoes' }, irPara) : null));
    }
  };

  // Nova carreira (CA-8): em branco, cópia de uma carreira do estudo ou do modelo, sempre só com as regras do cenário atual.
  const dialogoNovaCarreira = () => {
    const cs = estado.estudo.carreiras;
    const modelo = modeloPorId('taubate-magisterio');
    const nome = campo({ rotulo: 'Nome da carreira', maxlength: 80, ajuda: 'Igual ao valor da coluna "carreira" da planilha da base.' });
    const opcao = (valor, texto, detalhe, marcada) => criar('label', {},
      criar('input', { type: 'radio', name: 'comeco', value: valor, checked: marcada }), criar('span', {}, texto, detalhe ? criar('span', { class: 'small muted' }, ` ${detalhe}`) : null));
    const origem = campo({
      rotulo: 'Carreira a copiar', tipo: 'selecao', valor: String(sel.a), classe: 'campo-origem',
      opcoes: cs.map((c, i) => ({ valor: String(i), texto: c.nome })),
    });
    origem.no.hidden = true;
    const comeco = criar('fieldset', { class: 'opcoes-comeco' }, criar('legend', {}, 'Começar por'),
      opcao('branco', 'Carreira em branco', null, true),
      opcao('copia', 'Copiar uma carreira deste estudo', cs.length === 1 ? `(${cs[0].nome})` : null),
      origem.no,
      opcao('modelo', 'Copiar do modelo', `(${modelo.titulo.replace(' (modelo)', '')}, ${modelo.selo})`));
    const escolhido = () => comeco.querySelector('input:checked').value;
    const notaModelo = criar('span', { id: 'nota-modelo', hidden: true }, ' As notas do estudo ganham uma linha "a conferir", que leva o aviso ao Excel e ao PowerPoint.');
    const notaCopia = criar('p', { class: 'small', id: 'nota-copia', hidden: true },
      'A cópia leva as regras do cenário atual. ', criar('strong', {}, 'Não leva a base de servidores'),
      ', as propostas nem quem entra e quem sai. As premissas do estudo, como a revisão geral, continuam as deste estudo.', notaModelo);
    comeco.addEventListener('change', () => {
      origem.no.hidden = escolhido() !== 'copia' || cs.length < 2;
      notaCopia.hidden = escolhido() === 'branco';
      notaModelo.hidden = escolhido() !== 'modelo';
    });
    const falha = criar('div', { class: 'dialogo-msg' });

    /** A carreira pronta para entrar no estudo, ou null (com o motivo no diálogo). */
    const montar = async (n) => {
      if (escolhido() === 'branco') return carreiraNova(n, estado.estudo.estudo.mes_posicao);
      if (escolhido() === 'copia') return carreiraCopiada(estado.estudo.carreiras[Number(origem.entrada.value)], n);
      const r = await carregarModelo(modelo.id);
      const lido = r.ok ? lerEstudo(r.texto) : r;
      if (!lido.ok) { falha.append(faixa('erro', r.ok ? 'O arquivo do modelo não passou na validação.' : r.mensagem)); return null; }
      return carreiraCopiada(lido.estudo.carreiras[0], n);
    };

    const dlg = abrirDialogo({
      titulo: 'Nova carreira', corpo: criar('div', {}, comeco, nome.no, notaCopia, falha),
      acoes: [{ texto: 'Cancelar' }, {
        texto: 'Criar carreira', variante: 'prim', manter: true, desabilitado: true,
        aoClicar: async (fechar, b) => {
          const n = nome.entrada.value.trim();
          const existe = estado.estudo.carreiras.some((c) => c.nome === n);
          if (!n || n.length > LIMITES.nome || existe || /^[=+\-@\t]/.test(n)) {
            nome.definirErro(!n ? 'Informe o nome da carreira.' : existe ? 'Já existe uma carreira com este nome.' : 'Use até 80 caracteres, sem começar por =, +, - ou @.');
            nome.entrada.focus();
            return false;
          }
          if (estado.estudo.carreiras.length >= LIMITES.carreiras) { nome.definirErro(`O estudo já tem o máximo de ${LIMITES.carreiras} carreiras.`); return false; }
          esvaziar(falha);
          const notas = escolhido() === 'modelo' ? notasComAConferir(estado.estudo.estudo.notas, n) : undefined;
          if (notas === null) { falha.append(faixa('erro', 'As notas do estudo estão cheias, e a cópia do modelo precisa acrescentar o aviso "a conferir". Abra espaço nas notas (Editar parâmetros, em Cenários) e tente de novo.')); return false; }
          b.disabled = true;
          const nova = await montar(n);
          b.disabled = false;
          if (!nova || !b.isConnected || !b.closest('dialog').open) return false; // cancelado enquanto lia o modelo
          editar((e) => { e.carreiras.push(nova); if (notas !== undefined) e.estudo.notas = notas; });
          fechar();
          escolherCarreira(estado.estudo.carreiras.length - 1);
          // QA B2: o foco vai ao primeiro campo da seção Estrutura da carreira nova, não a um campo qualquer.
          secoes.estrutura?.corpo.querySelector('input:not(:disabled), textarea:not(:disabled)')?.focus();
          return undefined;
        },
      }],
    });
    const criarBotao = dlg.rodape.querySelector('.btn-prim');
    nome.entrada.addEventListener('input', () => { criarBotao.disabled = !nome.entrada.value.trim(); nome.definirErro(null); });
    // Enter no campo do nome cria a carreira (um clique a menos).
    nome.entrada.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); criarBotao.click(); }
    });
    nome.entrada.focus();
  };

  // ------------------------------------------------------------- seções
  const paineis = {
    proposta: (p, amb) => painelProposta(p, amb),
    estrutura: (p, amb) => painelEstrutura(p, amb),
    tabela: (p, amb) => {
      if (ehValorDeExemplo(regras())) {
        p.append(faixa('info', criar('strong', {}, 'Valores de exemplo.'), ' Esta carreira usa o valor-base de modelo (R$ 1.000,00). Troque pela tabela da lei antes de calcular.'));
      }
      painelTabela(p, amb);
    },
    trilhas: (p, amb) => painelTrilhas(p, amb),
    parcelas: (p, amb) => painelParcelas(p, amb),
    versoes: (p, amb) => painelVersoes(p, amb),
    revisao: (p, amb) => painelRevisao(p, amb),
    vpni: (p, amb) => painelVpni(p, amb),
    suspensoes: (p, amb) => painelSuspensoes(p, amb),
    eventos: (p, amb) => painelEventos(p, amb),
    cargos: (p, amb) => painelCargos(p, amb),
    movimentacao: (p, amb) => painelMovimentacao(p, amb),
  };
  /** O que, fora da própria seção, muda o desenho dela: se mudar, a seção se redesenha (sem tirar o foco de quem está digitando). */
  const assinaturas = {
    proposta: () => JSON.stringify([regras().eixos.map((x) => [x.nome, x.rotulos]), cenario().enquadramento?.tipo]),
    estrutura: () => JSON.stringify(cenario().regras.eixos.map((x) => x.nome)),
    tabela: () => JSON.stringify([regras().eixos, cargasDaCarreira(carreira()), regras().versoes.map((v) => v.inicio_vigencia)]),
    trilhas: () => JSON.stringify([regras().eixos.map((e) => e.nome), regras().trilhas.map((t) => [t.id, t.eixo])]),
    parcelas: () => JSON.stringify([Boolean(regras().estagio), regras().parcelas.map((x) => [x.tipo, x.nome])]),
    versoes: () => JSON.stringify([regras().versoes.map((v) => [v.inicio_vigencia, tabelasDaVersaoUi(v).length]), cenario().inicio_vigencia, estado.estudo.estudo.mes_posicao]),
    revisao: () => '',
    vpni: () => '',
    suspensoes: () => JSON.stringify(idsDeTrilhasDaCarreira(carreira())),
    eventos: () => JSON.stringify([regras().trilhas.map((t) => t.id), regras().parcelas.map((x) => [x.nome, x.tipo, x.integra_remuneracao]), estado.estudo.estudo.mes_posicao]),
    cargos: () => JSON.stringify(regras().eixos.map((e) => e.rotulos)),
    movimentacao: () => JSON.stringify(carreira().cenarios.map((c) => c.regras.eixos.map((e) => [e.nome, e.rotulos]))),
  };

  function desenharSecao(id) {
    const sc = secoes[id];
    sc.form.limpar();
    esvaziar(sc.corpo);
    paineis[id](sc.corpo, ambDe(id));
    sc.sig = assinaturas[id]();
    aplicarLeitura(sc.corpo, mq.matches);
  }

  function redesenharSecao(id) {
    const sc = secoes[id];
    const foco = sc.corpo.contains(document.activeElement) ? document.activeElement : null;
    const alvos = () => [...sc.corpo.querySelectorAll('input, select, textarea, button, summary')];
    const posicao = foco ? alvos().indexOf(foco) : -1;
    desenharSecao(id);
    atualizarErros();
    if (posicao >= 0) alvos()[Math.min(posicao, alvos().length - 1)]?.focus();
  }

  const montarSecoes = () => {
    esvaziar(indiceNo);
    esvaziar(secoesNo);
    secoes = {};
    // Proposta: quando começa, antes de "1. Estrutura" (CA-11). Não entra no índice.
    if (cenario().papel === 'proposta') {
      const titulo = criar('h2', { id: 'h-proposta', tabindex: '-1' }, marcaCenario(sel.b), 'Esta proposta: quando começa');
      const corpo = criar('div', { class: 'secao-corpo' });
      const no = criar('section', { class: 'cartao proposta-vig', id: 's-proposta', 'aria-labelledby': 'h-proposta', 'data-secao': 'proposta' }, titulo, corpo);
      secoesNo.append(no);
      secoes.proposta = { no, titulo, corpo, form: new Formulario(), sig: '' };
    }
    for (const s of SECOES) {
      const titulo = criar('h2', { id: `h-${s.id}`, tabindex: '-1' }, s.titulo);
      const chip = criar('span', { class: 'secao-estado' });
      const corpo = criar('div', { class: 'secao-corpo' });
      const no = criar('section', { class: 'cartao secao-carr', id: `s-${s.id}`, 'aria-labelledby': `h-${s.id}`, 'data-secao': s.id },
        criar('div', { class: 'secao-cab' }, AJUDA_DA_SECAO[s.id] ? criar('div', { class: 'titulo-ajuda' }, titulo, ajuda(AJUDA_DA_SECAO[s.id])) : titulo, chip), corpo);
      const ixEstado = criar('span', { class: 'ix-estado' });
      const ix = criar('button', { type: 'button', class: 'indice-item', 'aria-current': 'false', 'data-ir': s.id }, criar('span', { class: 'ix-rotulo' }, s.titulo.replace(/^\d+\.\s*/, '')), ixEstado);
      ix.addEventListener('click', () => irParaSecao(s.id));
      indiceNo.append(ix);
      secoesNo.append(no);
      secoes[s.id] = { no, titulo, chip, corpo, ix, ixEstado, form: new Formulario(), sig: '' };
    }
  };

  let cenarioDesenhado = null;
  const desenharTudo = () => {
    normalizarSelecao();
    cenarioDesenhado = cenario().id;
    desenharTopo();
    esvaziar(avisosNo);
    anexar(avisosNo,
      criar('div', { class: 'aviso-cel' }, faixa('info', criar('strong', {}, 'Edite pelo computador.'), ' No celular esta tela é só de leitura. Nada se perde.')));
    montarSecoes();
    for (const id of Object.keys(secoes)) desenharSecao(id);
    aplicarLeitura(topo, mq.matches);
    atualizarErros();
  };

  const aoMudarLargura = () => { aplicarLeitura(edicao, mq.matches); };
  mq.addEventListener('change', aoMudarLargura);

  let pararSelecao = () => {};
  desenharTudo();
  if (sel.aba && sel.aba !== 'estrutura' && secoes[sel.aba]) {
    const alvo = sel.aba;
    setTimeout(() => irParaSecao(alvo), 0);
  }
  sel.aba = 'estrutura';
  pararSelecao = assinarSelecao(() => { desenharTudo(); });

  const parar = assinar((tipo) => {
    if (tipo !== 'estudo') return;
    // o cenário em tela foi excluído (a seleção já voltou ao atual): as seções antigas não valem mais
    if (cenario().id !== cenarioDesenhado) { desenharTudo(); return; }
    atualizarErros();
    for (const [id, sc] of Object.entries(secoes)) {
      if (sc.corpo.contains(document.activeElement)) continue;
      if (assinaturas[id]() !== sc.sig) { desenharSecao(id); atualizarErros(); }
    }
  });
  const pararImpacto = faixaImpacto(impactoNo);
  return () => { parar(); pararSelecao(); pararImpacto(); mq.removeEventListener('change', aoMudarLargura); };
}

// ----------------------------------------------------------------------------- 1 Estrutura

function painelEstrutura(p, amb) {
  const a = amb.sel.a;
  const b = amb.sel.b;
  const base = amb.P();
  const cen = amb.cenario();
  const car = amb.carreira();

  const nomeCar = campoModelo(amb, `carreiras[${a}].nome`, {
    rotulo: 'Nome da carreira', maxlength: 80, ler: () => car.nome, escrever: (e, v) => { e.carreiras[a].nome = v.trim(); },
    ajuda: 'Igual ao valor da coluna "carreira" da planilha da base. Ao trocar o nome, a base já importada não muda.',
  });
  const nomeCen = campoModelo(amb, `${base}.nome`, {
    rotulo: 'Nome do cenário', maxlength: 80, ler: () => cen.nome, escrever: (e, v) => { e.carreiras[a].cenarios[b].nome = v.trim(); },
  });
  p.append(subsecao('Identificação', criar('div', { class: 'grade g2' }, nomeCar.no, nomeCen.no)));

  const eixosSec = subsecao('Eixos e posições');
  const grade = criar('div', { class: 'grade g2' });
  for (let k = 0; k < 2; k++) {
    const eixo = cen.regras.eixos[k];
    const nome = campoModelo(amb, `${base}.regras.eixos[${k}].nome`, {
      rotulo: `Eixo ${k + 1}: nome`, maxlength: 40, ler: () => eixo.nome, escrever: (e, v) => { e.carreiras[a].cenarios[b].regras.eixos[k].nome = v.trim(); },
      ajuda: k === 0 ? 'Ex.: Nível ou Classe.' : 'Ex.: Grau ou Referência.',
    });
    const conta = criar('span', {}, '');
    const rot = campoModelo(amb, `${base}.regras.eixos[${k}].rotulos`, {
      rotulo: `Eixo ${k + 1}: posições, na ordem de progressão`, tipo: 'area', linhas: 3,
      ler: () => eixo.rotulos.join(', '),
      escrever: (e, v) => {
        const r = e.carreiras[a].cenarios[b].regras;
        r.eixos[k].rotulos = lerRotulos(v);
        ajustarRegras(r);
      },
      ajuda: criar('span', {}, 'Separe por vírgula ou quebra de linha. Rótulos livres (ex.: A, B, C… sem K). ', conta),
    });
    const atualizarConta = () => { conta.textContent = `${amb.regras().eixos[k].rotulos.length} posições.`; };
    atualizarConta();
    rot.entrada.addEventListener('change', atualizarConta);
    grade.append(criar('div', {}, nome.no, rot.no));
  }
  eixosSec.append(grade, criar('p', { class: 'small muted' }, 'A matriz com os valores fica na seção "Tabela de vencimentos", logo abaixo.'));
  p.append(eixosSec);

  painelCargas(p, amb);
}

/** Conteúdo do cartão "Esta proposta: quando começa": vigência, enquadramento (e o avançado, recolhido) e inativos. */
function painelProposta(sec, amb) {
  const a = amb.sel.a;
  const b = amb.sel.b;
  const base = amb.P();
  const cen = amb.cenario();
  const vig = campoModelo(amb, `${base}.inicio_vigencia`, {
    rotulo: 'Início da vigência (AAAA-MM)', ler: () => cen.inicio_vigencia, escrever: (e, v) => { e.carreiras[a].cenarios[b].inicio_vigencia = v.trim(); },
    ajuda: 'Mês em que o enquadramento ocorre e a proposta passa a valer; posterior ao mês da posição da base.',
  });
  const tipo = campo({
    rotulo: 'Enquadramento', tipo: 'selecao', valor: cen.enquadramento.tipo,
    opcoes: [
      { valor: 'mesma_posicao', texto: 'Mesma posição (os rótulos dos eixos são iguais)' },
      { valor: 'menor_valor_igual_ou_maior', texto: 'Posição de menor valor igual ou maior' },
      { valor: 'depara', texto: 'De-para digitado, posição a posição' },
    ],
    aoMudar: (v) => {
      // trocar o tipo apaga o critério de busca (ou o de-para digitado): pede confirmação antes
      const perde = cen.enquadramento.criterio ? 'o critério de busca por eixo' : cen.enquadramento.tipo === 'depara' ? 'o de-para digitado' : '';
      if (perde) {
        esvaziar(confirmaTroca);
        const volta = () => { tipo.entrada.value = cen.enquadramento.tipo; esvaziar(confirmaTroca); };
        confirmaTroca.append(faixa('aviso', criar('strong', {}, 'Trocar o tipo apaga dados.'), ` Ao trocar, ${perde} é apagado.`),
          acoes(botao('Trocar e apagar', { grava: true, variante: 'perigo', atributos: { id: 'btn-troca-enquadramento' }, aoClicar: () => { esvaziar(confirmaTroca); trocar(v); } }),
            botao('Manter', { atributos: { id: 'btn-manter-enquadramento' }, aoClicar: volta })));
        return;
      }
      trocar(v);
    },
  });
  const confirmaTroca = criar('div', { id: 'confirma-troca-enquadramento', role: 'status' });
  function trocar(v) {
    {
      amb.mudar((e) => {
        const c = e.carreiras[a].cenarios[b];
        // saltos e parcelamento valem em qualquer tipo (#28): ficam ao trocar o tipo; o critério de busca só vale em "menor valor igual ou maior"
        const { saltos, parcelamento_ganho: parcelas } = c.enquadramento;
        c.enquadramento = v === 'depara' ? { tipo: 'depara', mapa: deparaPadrao(e.carreiras[a], c) } : { tipo: v };
        if (saltos) c.enquadramento.saltos = saltos;
        if (parcelas) c.enquadramento.parcelamento_ganho = parcelas;
      });
      amb.redesenhar();
    }
  }
  amb.formulario.adicionar(`${base}.enquadramento.tipo`, tipo);
  amb.formulario.adicionar(`${base}.enquadramento`, tipo);
  campoComAjuda(vig, 'vigencia');
  campoComAjuda(tipo, 'enquadramento');
  sec.append(criar('div', { class: 'grade g2' }, vig.no, tipo.no), confirmaTroca);
  if (cen.enquadramento.tipo === 'depara') sec.append(editorDepara(amb, a, b, base));
  sec.append(painelEnquadramentoAvancado(amb, a, b, base));
  sec.append(opcaoInativosAcompanham(amb, a, b, cen));
}

/** "Inativos com paridade acompanham a proposta" (#15, regras de população 6.1 e 20.1): padrão sim; ausente no JSON vale sim. */
function opcaoInativosAcompanham(amb, a, b, cen) {
  const acompanha = cen.inativos_acompanham !== false;
  const c = campo({
    rotulo: 'Inativos com paridade acompanham a proposta', tipo: 'caixa', valor: acompanha, classe: 'interruptor',
    aoMudar: (v) => amb.mudar((e) => { const x = e.carreiras[a].cenarios[b]; if (v) delete x.inativos_acompanham; else x.inativos_acompanham = false; }),
  });
  c.entrada.setAttribute('data-inativos-acompanham', '');
  const sub = subsecao('Inativos e pensionistas nesta proposta', c.no, criar('p', { class: 'small' },
    'Marcado: aposentados e pensionistas com paridade recebem o enquadramento e a tabela da proposta (EC 41/2003, art. 7º) ', selo('a conferir', 'aviso'),
    '. Desmarque se a proposta alcança só os ingressantes: os inativos seguem a tabela atual e o impacto deles é zero. A validação jurídica é do órgão.'));
  comAjuda(sub.querySelector('h3'), 'paridade');
  return sub;
}

/** Mapa de-para inicial: mesma posição quando o rótulo existe na proposta; senão a primeira. */
function deparaPadrao(carreira, proposta) {
  const atual = carreira.cenarios.find((c) => c.papel === 'atual').regras.eixos;
  const alvo = proposta.regras.eixos;
  const mapa = [];
  for (const r1 of atual[0].rotulos) {
    for (const r2 of atual[1].rotulos) {
      mapa.push({ de: [r1, r2], para: [alvo[0].rotulos.includes(r1) ? r1 : alvo[0].rotulos[0], alvo[1].rotulos.includes(r2) ? r2 : alvo[1].rotulos[0]] });
    }
  }
  return mapa;
}

function editorDepara(amb, a, b, base) {
  const car = amb.carreira();
  const cen = amb.cenario();
  const atual = car.cenarios.find((c) => c.papel === 'atual').regras.eixos;
  const alvo = cen.regras.eixos;
  const cabecalho = criar('tr', {}, ['Posição atual', `${alvo[0].nome} na proposta`, `${alvo[1].nome} na proposta`].map((t) => criar('th', { scope: 'col' }, t)));
  const linhas = cen.enquadramento.mapa.map((m, i) => {
    const s1 = campo({
      rotulo: `${m.de.join('-')}: ${alvo[0].nome} na proposta`, ocultarRotulo: true, tipo: 'selecao', valor: m.para[0],
      opcoes: alvo[0].rotulos.map((r) => ({ valor: r, texto: r })),
      aoMudar: (v) => amb.mudar((e) => { e.carreiras[a].cenarios[b].enquadramento.mapa[i].para[0] = v; }),
    });
    const s2 = campo({
      rotulo: `${m.de.join('-')}: ${alvo[1].nome} na proposta`, ocultarRotulo: true, tipo: 'selecao', valor: m.para[1],
      opcoes: alvo[1].rotulos.map((r) => ({ valor: r, texto: r })),
      aoMudar: (v) => amb.mudar((e) => { e.carreiras[a].cenarios[b].enquadramento.mapa[i].para[1] = v; }),
    });
    return criar('tr', {}, criar('th', { scope: 'row' }, m.de.join('-')), criar('td', {}, s1.no), criar('td', {}, s2.no));
  });
  const reavaliar = botao('Refazer o mapa a partir dos rótulos', { grava: true,
    aoClicar: () => { amb.mudar((e) => { const c = e.carreiras[a].cenarios[b]; c.enquadramento.mapa = deparaPadrao(e.carreiras[a], c); }); amb.redesenhar(); },
  });
  return criar('div', {},
    criar('p', { class: 'small muted' }, 'Cada posição do cenário atual vai para uma posição da proposta. Todas as posições precisam ter destino.'),
    criar('div', { class: 'rolagem rolagem-alta' }, criar('table', {}, criar('caption', {}, 'De-para do enquadramento'), criar('thead', {}, cabecalho), criar('tbody', {}, linhas))),
    acoes(reavaliar));
}

// ----------------------------------------------------------------------------- 5 Versões

function situacaoDaVersao(regras, v, i, vigenteIdx) {
  if (i === vigenteIdx) return selo('Vigente', 'ok');
  const ref = vigenteIdx >= 0 ? regras.versoes[vigenteIdx].inicio_vigencia : null;
  if (ref && mesValido(v.inicio_vigencia) && v.inicio_vigencia > ref) return selo('Futura', 'info');
  return selo('Encerrada', 'neutro');
}

function painelVersoes(p, amb) {
  const a = amb.sel.a;
  const b = amb.sel.b;
  const base = amb.P();
  const cen = amb.cenario();
  const r = amb.regras();
  const estudo = amb.estudo();
  const referencia = cen.papel === 'proposta' ? cen.inicio_vigencia : somarMeses(estudo.estudo.mes_posicao, 1);
  let vigente = -1;
  if (mesValido(referencia)) {
    r.versoes.forEach((v, i) => {
      if (mesValido(v.inicio_vigencia) && v.inicio_vigencia <= referencia && (vigente < 0 || v.inicio_vigencia > r.versoes[vigente].inicio_vigencia)) vigente = i;
    });
  }
  const sec = criar('div', {});
  sec.append(criar('p', { class: 'small muted' }, `Cada versão vale do mês de início até o mês anterior ao início da próxima. "Vigente" = a que vale em ${referencia}. Os valores de cada versão se referem ao poder de compra do mês de referência; as revisões gerais posteriores a ele são aplicadas.`));
  const celulasSituacao = [];
  const celulaSituacao = (i, no) => { const td = criar('td', {}, no); celulasSituacao[i] = td; return td; };
  /** Recalcula "Vigente / Futura / Encerrada" depois de mudar um início, sem redesenhar a tabela (o foco fica onde está). */
  const atualizarSituacoes = () => {
    const rr = amb.regras();
    let vig = -1;
    if (mesValido(referencia)) {
      rr.versoes.forEach((x, k) => {
        if (mesValido(x.inicio_vigencia) && x.inicio_vigencia <= referencia && (vig < 0 || x.inicio_vigencia > rr.versoes[vig].inicio_vigencia)) vig = k;
      });
    }
    rr.versoes.forEach((x, k) => { esvaziar(celulasSituacao[k]); celulasSituacao[k].append(situacaoDaVersao(rr, x, k, vig)); });
  };
  const cab = criar('tr', {}, ['Versão', 'Início da vigência (AAAA-MM)', 'Valores em moeda de (AAAA-MM)', 'Modo', 'Situação', 'Ações'].map((t) => criar('th', { scope: 'col' }, t)));
  const linhas = r.versoes.map((v, i) => {
    const ini = campoModelo(amb, `${base}.regras.versoes[${i}].inicio_vigencia`, {
      rotulo: `Versão ${i + 1}: início da vigência`, ocultarRotulo: true, ler: () => v.inicio_vigencia,
      escrever: (e, x) => { e.carreiras[a].cenarios[b].regras.versoes[i].inicio_vigencia = x.trim(); },
    });
    ini.entrada.addEventListener('change', () => atualizarSituacoes());
    const ref = campoModelo(amb, `${base}.regras.versoes[${i}].referencia_valores`, {
      rotulo: `Versão ${i + 1}: valores em moeda de`, ocultarRotulo: true, ler: () => v.referencia_valores,
      escrever: (e, x) => { e.carreiras[a].cenarios[b].regras.versoes[i].referencia_valores = x.trim(); },
    });
    const editar_ = botao('Editar tabela', { atributos: { 'aria-label': `Editar tabela da versão ${i + 1}` }, aoClicar: () => { amb.sel.versao = i; amb.redesenharSecao('tabela'); amb.irParaSecao('tabela'); } });
    const rem = botao('Remover', { grava: true,
      variante: 'perigo', desabilitado: r.versoes.length < 2, atributos: { 'aria-label': `Remover a versão ${i + 1}` },
      aoClicar: () => { amb.mudar((e) => { e.carreiras[a].cenarios[b].regras.versoes.splice(i, 1); }); amb.sel.versao = 0; amb.redesenhar(); },
    });
    return criar('tr', {},
      criar('th', { scope: 'row' }, `Versão ${i + 1}`), criar('td', {}, ini.no), criar('td', {}, ref.no),
      criar('td', {}, Array.isArray(v.tabelas) ? `Uma por carga (${v.tabelas.length})` : v.modo === 'gerador' ? 'Gerada por percentuais' : 'Digitada'), celulaSituacao(i, situacaoDaVersao(r, v, i, vigente)),
      criar('td', {}, criar('div', { class: 'acoes acoes-linha' }, editar_, rem)));
  });
  sec.append(comoCartoes(criar('div', { class: 'rolagem' }, criar('table', { class: 'tabela-campos' },
    criar('caption', { class: 'so-leitor' }, 'Versões da tabela'), criar('thead', {}, cab), criar('tbody', {}, linhas)))));
  const nova = botao('Nova versão a partir desta', { grava: true,
    desabilitado: r.versoes.length >= LIMITES.versoes, atributos: { id: 'btn-nova-versao' },
    aoClicar: () => {
      amb.mudar((e) => {
        const reg = e.carreiras[a].cenarios[b].regras;
        reg.versoes.push(versaoDuplicada(reg, reg.versoes[Math.min(amb.sel.versao, reg.versoes.length - 1)]));
      });
      amb.sel.versao = amb.regras().versoes.length - 1;
      amb.redesenhar();
    },
  });
  sec.append(acoes(nova), criar('p', { class: 'small muted' }, `A nova versão copia a tabela da versão ${amb.sel.versao + 1}, com início 12 meses depois da última. Ajuste o início e os valores.`));
  p.append(sec);
}

// ----------------------------------------------------------------------------- 6 Revisão geral

function painelRevisao(p, amb) {
  const estudo = amb.estudo();
  const rev = estudo.estudo.revisoes_gerais;
  const sec = criar('div', {});
  sec.append(criar('p', { class: 'small muted' }, 'Aplicada ao cenário atual e à proposta (CA-14). Cada linha é uma data-base. Percentual de -50% a +100%.'));
  if (!rev.length) {
    sec.append(criar('p', {}, `Sem revisão geral após ${estudo.estudo.mes_posicao}.`));
  } else {
    const cab = criar('tr', {}, ['Data-base (AAAA-MM)', 'Percentual (%)', 'Ações'].map((t) => criar('th', { scope: 'col' }, t)));
    const linhas = rev.map((r, i) => {
      const mes = campoModelo(amb, `estudo.revisoes_gerais[${i}].mes`, {
        rotulo: `Revisão ${i + 1}: data-base`, ocultarRotulo: true, ler: () => r.mes, escrever: (e, v) => { e.estudo.revisoes_gerais[i].mes = v.trim(); },
      });
      const pct = campoModelo(amb, `estudo.revisoes_gerais[${i}].percentual`, {
        rotulo: `Revisão ${i + 1}: percentual`, ocultarRotulo: true, inputmode: 'decimal', ler: () => decimalParaCampo(r.percentual),
        escrever: (e, v) => { e.estudo.revisoes_gerais[i].percentual = campoParaDecimal(v); },
      });
      const rem = botao('Remover', { grava: true, variante: 'perigo', atributos: { 'aria-label': `Remover a revisão ${i + 1}` }, aoClicar: () => { amb.mudar((e) => { e.estudo.revisoes_gerais.splice(i, 1); }); amb.redesenhar(); } });
      return criar('tr', {}, criar('th', { scope: 'row' }, String(i + 1)), criar('td', {}, mes.no), criar('td', {}, pct.no), criar('td', {}, rem));
    });
    sec.append(comoCartoes(criar('div', { class: 'rolagem' }, criar('table', { class: 'tabela-campos' }, criar('caption', { class: 'so-leitor' }, 'Revisões gerais'), criar('thead', {}, cab), criar('tbody', {}, linhas)))));
  }
  const add = botao('Adicionar revisão', { grava: true,
    desabilitado: rev.length >= LIMITES.revisoesGerais, atributos: { id: 'btn-nova-revisao' },
    aoClicar: () => {
      amb.mudar((e) => {
        const ult = e.estudo.revisoes_gerais.map((x) => x.mes).filter(mesValido).sort().pop();
        const mes = ult ? somarMeses(ult, 12) : somarMeses(e.estudo.mes_posicao, 5);
        e.estudo.revisoes_gerais.push({ mes, percentual: '0' });
      });
      amb.redesenhar();
    },
  });
  sec.append(acoes(add));
  p.append(sec);
}

