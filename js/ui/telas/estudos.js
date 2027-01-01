// T1. Estudos (M1, M9, M11, M8): criar (três caminhos), abrir, duplicar, excluir e importar JSON. Exportar JSON é ponto de entrada (parte 3).
import { ajuda } from '../ajuda.js';
import { LIMITES } from '../../motor/constantes.js';
import { lerEstudo } from '../../motor/formato.js';
import { validarEstudo } from '../../motor/validacao.js';
import { avisarNaProxima, mostrarAvisoPendente, mostrarMensagem } from '../avisos.js';
import {
  abrirDialogo, anunciar, botao, campo, confirmar, esqueletos, faixa, selo, seloTipo, vazio,
} from '../componentes.js';
import { anexar, criar, esvaziar } from '../dom.js';
import {
  abrir, assinar, carregarLista, criarEAbrir, duplicarEstudo, estado, excluirEstudoPorId, importarJson, nomeDoEstudo, pedidoTerminado, temAlteracaoNaoSalva,
} from '../estado.js';
import { executarExportacao } from '../exportadores.js';
import { dataHora } from '../formatar.js';
import { icone } from '../icones.js';
import { podeEditar } from '../perfil.js';
import { estudoNovo, mesAtual } from '../modelo.js';
import { EXEMPLO, MODELOS, carregarModelo, modeloPorId } from '../modelos.js';
import { definirReuniao } from '../reuniao.js';

function listaDeErros(erros, limite = 10) {
  return criar('ul', { class: 'lista-simples' },
    erros.slice(0, limite).map((e) => criar('li', {}, e.mensagem)),
    erros.length > limite ? criar('li', {}, `E mais ${erros.length - limite}.`) : null);
}

/** Pergunta antes de abandonar o estudo aberto com alterações não gravadas. */
async function podeTrocarDeEstudo() {
  if (!temAlteracaoNaoSalva()) return true;
  return confirmar({
    titulo: 'Há alterações não gravadas',
    texto: `O estudo "${nomeDoEstudo()}" tem alterações que ainda não foram gravadas. Se abrir outro estudo agora, elas serão perdidas.`,
    confirmar: 'Abrir mesmo assim', perigo: true,
  });
}

/** Nova tentativa depois de uma criação sem resposta: o estudo aberto é o do primeiro pedido. */
const avisoDoAnterior = (nome) => `O estudo "${nome}", pedido antes, foi criado e está aberto. Nenhum outro foi criado.`;

// ----------------------------------------------------------------------------- novo estudo

function dialogoNovo(ctx) {
  const nome = campo({ rotulo: 'Nome do estudo', ajuda: 'Até 80 caracteres. Não escreva nomes de pessoas.', maxlength: 80 });
  const tipo = campo({
    rotulo: 'Tipo de dados', tipo: 'selecao', valor: 'ficticio',
    opcoes: [{ valor: 'ficticio', texto: 'Dados fictícios' }, { valor: 'real_anonimizado', texto: 'Real anonimizado' }],
    ajuda: 'Dados fictícios levam a faixa de aviso em todas as telas e arquivos.',
  });
  const mes = campo({ rotulo: 'Mês da posição da base (AAAA-MM)', valor: mesAtual(), ajuda: 'Mês a que se referem a posição e os meses cumpridos da base.' });
  const carreira = campo({ rotulo: 'Nome da primeira carreira', valor: 'Carreira 1', maxlength: 80 });
  const msg = criar('div', { class: 'dialogo-msg' });
  const real = criar('p', { class: 'small', hidden: true }, 'Use somente dados sem identificação pessoal: códigos sequenciais, sem nome, CPF ou matrícula. A base fica no banco de dados, e todas as pessoas com acesso ao simulador, inclusive Leitores, podem lê-la.');
  tipo.entrada.addEventListener('change', () => { real.hidden = tipo.entrada.value !== 'real_anonimizado'; });
  const corpo = criar('div', { class: 'grade-dialogo' }, msg, nome.no, tipo.no, real, mes.no, carreira.no);
  abrirDialogo({
    titulo: 'Criar do zero', corpo,
    acoes: [
      { texto: 'Cancelar', variante: 'fant' },
      {
        texto: 'Criar estudo', variante: 'prim', manter: true,
        aoClicar: async (fechar, b) => {
          esvaziar(msg);
          [nome, mes, carreira].forEach((c) => c.definirErro(null));
          const e = estudoNovo({ nome: nome.entrada.value.trim(), tipoDados: tipo.entrada.value, mesPosicao: mes.entrada.value.trim(), nomeCarreira: carreira.entrada.value.trim() });
          const v = validarEstudo(e);
          if (!v.ok) {
            const por = { 'estudo.nome': nome, 'estudo.mes_posicao': mes, 'carreiras[0].nome': carreira };
            const sem = [];
            for (const er of v.erros) { const c = por[er.caminho]; if (c) c.definirErro(er.mensagem.replace(/^[^:]*:\s*/, '')); else sem.push(er); }
            if (sem.length) msg.append(faixa('erro', listaDeErros(sem)));
            (nome.entrada.getAttribute('aria-invalid') ? nome : mes.entrada.getAttribute('aria-invalid') ? mes : carreira).entrada.focus();
            return false;
          }
          if (!(await podeTrocarDeEstudo())) return false;
          b.disabled = true;
          b.textContent = 'Criando…';
          const r = await criarEAbrir(e, { chave: 'zero' });
          b.disabled = false;
          b.textContent = 'Criar estudo';
          if (!r.ok) { msg.append(faixa('erro', r.mensagem)); return false; }
          avisarNaProxima(r.anterior ? avisoDoAnterior(r.anterior) : r.gravado
            ? `Estudo "${e.estudo.nome}" criado com uma carreira modelo (valores de exemplo). Edite a estrutura e a tabela antes de calcular.`
            : `Estudo criado só na memória desta aba: ${r.mensagem} Veja a barra acima.`, r.gravado ? 'ok' : 'aviso');
          fechar();
          ctx.irPara('carreiras');
          return undefined;
        },
      },
    ],
  });
  nome.entrada.focus();
}

/** Diálogo de um modelo pronto: nome preenchido e premissas a conferir. O tipo é sempre "Dados fictícios". */
function dialogoModelo(ctx, id) {
  const m = modeloPorId(id);
  const nome = campo({ rotulo: 'Nome do estudo', ajuda: 'Até 80 caracteres. Não escreva nomes de pessoas.', maxlength: 80, valor: m.nomeSugerido });
  const msg = criar('div', { class: 'dialogo-msg' });
  const painel = criar('div', { class: 'painel-modelo', id: 'painel-modelo' },
    criar('p', {}, criar('strong', {}, m.titulo), ' ', selo(m.selo, 'aviso'), ' ', seloTipo('ficticio')),
    criar('p', { class: 'small' }, m.resumo),
    criar('p', { class: 'small' }, 'Premissas do modelo (a lei não responde; confira antes de usar):'),
    criar('ul', { class: 'lista-simples small' }, m.premissas.map((t) => criar('li', {}, t))),
    criar('p', { class: 'small muted' }, 'O texto completo fica nas notas do estudo (Editar parâmetros).'));
  abrirDialogo({
    titulo: 'Usar o modelo de Taubaté', corpo: criar('div', { class: 'grade-dialogo' }, msg, nome.no, painel),
    acoes: [
      { texto: 'Cancelar', variante: 'fant' },
      {
        texto: 'Criar estudo', variante: 'prim', manter: true,
        aoClicar: async (fechar, b) => {
          esvaziar(msg);
          nome.definirErro(null);
          return criarPeloModelo(id, nome, msg, b, fechar, ctx);
        },
      },
    ],
  });
  nome.entrada.focus();
}

/** Cria o estudo a partir de um modelo pronto: o arquivo do modelo é lido do site, validado e importado como estudo novo com o nome escolhido. */
async function criarPeloModelo(id, nome, msg, b, fechar, ctx) {
  const nomeEstudo = nome.entrada.value.trim();
  if (!nomeEstudo) { nome.definirErro('Informe o nome do estudo.'); nome.entrada.focus(); return false; }
  b.disabled = true;
  b.textContent = 'Criando…';
  const volta = () => { b.disabled = false; b.textContent = 'Criar estudo'; };
  const m = await carregarModelo(id);
  if (!m.ok) {
    volta();
    msg.append(faixa('erro', m.mensagem, m.erros ? listaDeErros(m.erros) : null));
    return false;
  }
  if (!(await podeTrocarDeEstudo())) { volta(); return false; }
  if (estado.lista === null) await carregarLista();
  const r = await importarJson(m.texto, { nome: nomeEstudo, chave: `modelo:${id}` });
  volta();
  if (!r.ok && r.tipo === 'sem_resposta') { msg.append(faixa('erro', r.mensagem)); return false; }
  if (!r.ok && r.tipo === 'nome_existe') {
    nome.definirErro('Já existe um estudo com este nome. Escolha outro nome (sugestão abaixo).');
    nome.entrada.value = r.nomeSugerido;
    nome.entrada.focus();
    return false;
  }
  if (!r.ok) {
    msg.append(faixa('erro', listaDeErros(r.erros ?? [{ mensagem: 'Erro desconhecido.' }])));
    return false;
  }
  avisarNaProxima(r.anterior ? avisoDoAnterior(r.anterior) : r.gravado
    ? `Estudo "${nomeEstudo}" criado pelo modelo ${m.modelo.titulo}: Dados fictícios e premissas a conferir (nas notas, em Editar parâmetros).`
    : `Estudo criado só na memória desta aba: ${r.mensagem} Veja a barra acima.`, r.gravado ? 'ok' : 'aviso');
  fechar();
  ctx.irPara('carreiras');
  return undefined;
}

// ----------------------------------------------------------------------------- exemplo pronto e os três caminhos

/** "Explorar um exemplo pronto": um clique cria um estudo comum a partir do arquivo do exemplo e abre o Painel. */
async function abrirExemplo(ctx, erro) {
  esvaziar(erro);
  const falhou = (mensagem, erros) => { erro.append(faixa('erro', mensagem, erros ? listaDeErros(erros) : null)); return false; };
  const m = await carregarModelo(EXEMPLO.id);
  if (!m.ok) return falhou(m.mensagem, m.erros);
  if (!(await podeTrocarDeEstudo())) return false;
  if (estado.lista === null) {
    const l = await carregarLista();
    if (!l.ok) return falhou(l.mensagem);
  }
  let r = await importarJson(m.texto, { nome: EXEMPLO.nomeSugerido, chave: 'exemplo' });
  if (!r.ok && r.tipo === 'nome_existe') r = await importarJson(m.texto, { nome: r.nomeSugerido, chave: 'exemplo' });
  if (!r.ok && r.tipo === 'sem_resposta') return falhou(r.mensagem);
  if (!r.ok) return falhou('Não foi possível criar o exemplo.', r.erros ?? (r.mensagem ? [{ mensagem: r.mensagem }] : null));
  if (r.anterior) avisarNaProxima(avisoDoAnterior(r.anterior), 'ok');
  else if (!r.gravado) avisarNaProxima(`Estudo criado só na memória desta aba: ${r.mensagem} Veja a barra acima.`, 'aviso');
  definirReuniao(false);
  ctx.irPara('painel');
  return true;
}

/**
 * Os três caminhos de começo (CA-3; especificação v2.1, 3.1). Sem estudos: cartões grandes, o exemplo em destaque. Com estudos:
 * cartões compactos; abaixo de 860 px eles ficam atrás do botão "Novo estudo".
 */
function caminhos(ctx, { vazioDeEstudos }) {
  const erro = criar('div', { class: 'caminho-erro' });
  let criando = false;
  const cartao = (id, titulo, texto, rotulo, aoClicar, destaque = false) => {
    const b = botao(rotulo, { grava: true, variante: destaque ? 'prim' : 'fant', atributos: { id: `btn-caminho-${id}` } });
    b.addEventListener('click', () => aoClicar(b));
    return criar('section', { class: destaque ? 'caminho caminho-destaque' : 'caminho', 'aria-labelledby': `h-caminho-${id}` },
      criar('h2', { id: `h-caminho-${id}` }, titulo), criar('p', { class: 'small' }, texto), b);
  };
  const exemplo = async (b) => {
    if (criando) return;
    criando = true;
    const rotulo = b.textContent;
    const botoes = [...grade.querySelectorAll('button')];
    botoes.forEach((x) => { x.disabled = true; });
    b.textContent = 'Criando…';
    const ok = await abrirExemplo(ctx, erro).catch(() => {
      erro.append(faixa('erro', 'Não foi possível criar o exemplo. Tente de novo.'));
      return false;
    });
    criando = false;
    if (ok) return;
    botoes.forEach((x) => { x.disabled = false; });
    b.textContent = rotulo;
    b.focus();
  };
  const grade = criar('div', { class: vazioDeEstudos ? 'caminhos' : 'caminhos caminhos-compactos', id: 'caminhos' },
    cartao('exemplo', 'Explorar um exemplo pronto', vazioDeEstudos ? 'Um estudo com base fictícia e uma proposta já calculada. Bom para conhecer o resultado antes de cadastrar.' : 'Com proposta calculada.',
      'Abrir o exemplo', exemplo, vazioDeEstudos),
    cartao('modelo', 'Usar o modelo de Taubaté', vazioDeEstudos ? 'Regras do magistério já cadastradas, com itens a conferir, e base fictícia. Só o cenário atual.' : 'Regras prontas, base fictícia.',
      'Usar o modelo', () => dialogoModelo(ctx, MODELOS[0].id)),
    cartao('zero', 'Criar do zero', vazioDeEstudos ? 'Você cadastra a carreira, a tabela, as trilhas e importa a base.' : 'Suas regras e sua base.',
      'Criar do zero', () => dialogoNovo(ctx)));
  const area = criar('div', { class: 'caminhos-area' });
  if (!vazioDeEstudos) {
    const novo = botao('Novo estudo', { grava: true, variante: 'prim', atributos: { id: 'btn-novo-estudo', 'aria-expanded': 'false', 'aria-controls': 'caminhos' } });
    novo.classList.add('caminhos-abre');
    novo.addEventListener('click', () => {
      const abrirAgora = novo.getAttribute('aria-expanded') !== 'true';
      novo.setAttribute('aria-expanded', String(abrirAgora));
      area.classList.toggle('aberta', abrirAgora);
    });
    area.append(novo);
  }
  area.append(grade, erro);
  return area;
}

// ----------------------------------------------------------------------------- importar JSON

function dialogoImportar(ctx) {
  const arquivo = criar('input', { type: 'file', id: 'arquivo-json', accept: '.json,application/json' });
  const rotuloArq = criar('label', { for: 'arquivo-json' }, 'Arquivo JSON do estudo');
  const status = criar('div', { class: 'dialogo-msg', role: 'status' });
  const nome = campo({ rotulo: 'Nome do novo estudo', ajuda: 'A importação sempre cria um estudo novo; nenhum estudo existente é alterado.', maxlength: 80 });
  nome.no.hidden = true;
  let texto = null;
  let botaoImportar = null;
  const corpo = criar('div', { class: 'grade-dialogo' }, criar('div', { class: 'campo' }, rotuloArq, arquivo), status, nome.no);

  arquivo.addEventListener('change', async () => {
    texto = null;
    esvaziar(status);
    nome.no.hidden = true;
    if (botaoImportar) botaoImportar.disabled = true;
    const f = arquivo.files?.[0];
    if (!f) return;
    if (f.size > LIMITES.bytesArquivo) {
      status.append(faixa('erro', criar('strong', {}, 'Arquivo recusado: passa de 10 MB.'), ' Nenhum estudo existente foi alterado.'));
      return;
    }
    status.append(criar('p', {}, 'Validando…'));
    const lido = await f.text();
    const r = lerEstudo(lido);
    esvaziar(status);
    if (!r.ok) {
      status.append(faixa('erro', criar('strong', {}, 'Arquivo recusado.'), listaDeErros(r.erros), criar('p', { class: 'small' }, 'Nenhum estudo existente foi alterado.')));
      return;
    }
    texto = lido;
    const linhas = r.estudo.carreiras.reduce((s, c) => s + c.base.linhas.length, 0);
    status.append(faixa('ok', criar('strong', {}, 'Arquivo válido.'),
      ` ${r.estudo.carreiras.length} carreira(s), ${linhas} linha(s) de base, `, r.estudo.tipo_dados === 'ficticio' ? 'Dados fictícios' : 'Real anonimizado', '.',
      r.avisos.length ? criar('p', { class: 'small' }, `${r.avisos.length} aviso(s): ${r.avisos[0].mensagem}`) : null));
    nome.entrada.value = r.estudo.estudo.nome;
    nome.no.hidden = false;
    if (botaoImportar) botaoImportar.disabled = false;
  });

  const d = abrirDialogo({
    titulo: 'Importar estudo (JSON)', corpo,
    acoes: [
      { texto: 'Cancelar', variante: 'fant' },
      {
        texto: 'Importar como estudo novo', variante: 'prim', manter: true, desabilitado: true,
        aoClicar: async (fechar, b) => {
          if (!texto) return false;
          nome.definirErro(null);
          const novoNome = nome.entrada.value.trim();
          if (!(await podeTrocarDeEstudo())) return false;
          if (estado.lista === null) await carregarLista();
          b.disabled = true;
          const r = await importarJson(texto, { nome: novoNome, chave: 'importar' });
          b.disabled = false;
          if (!r.ok && r.tipo === 'sem_resposta') { esvaziar(status); status.append(faixa('erro', r.mensagem)); return false; }
          if (!r.ok && r.tipo === 'nome_existe') {
            nome.definirErro('Já existe um estudo com este nome. Escolha outro nome (sugestão abaixo).');
            nome.entrada.value = r.nomeSugerido;
            nome.entrada.focus();
            return false;
          }
          if (!r.ok) {
            esvaziar(status);
            status.append(faixa('erro', criar('strong', {}, 'Arquivo recusado.'), listaDeErros(r.erros ?? [{ mensagem: 'Erro desconhecido.' }])));
            return false;
          }
          avisarNaProxima(r.anterior ? avisoDoAnterior(r.anterior) : r.gravado
            ? 'Importado como novo estudo; o original não foi alterado.'
            : `Estudo importado só na memória desta aba: ${r.mensagem}`, r.gravado ? 'ok' : 'aviso');
          fechar();
          ctx.irPara('carreiras');
          return undefined;
        },
      },
    ],
  });
  botaoImportar = d.rodape.querySelectorAll('button')[1];
}

// ----------------------------------------------------------------------------- cartão do estudo

function cartaoEstudo(e, { recarregar, ctx, aviso, sucesso }) {
  const aberto = estado.id === e.id;
  const resumo = e.resumo ?? {};
  const semCopia = !e.ultima_exportacao_json;
  const alteradoDepois = !semCopia && e.atualizado_em && e.atualizado_em > e.ultima_exportacao_json;
  const botoes = criar('div', { class: 'acoes acoes-cartao' });
  const semBase = (resumo.linhas_base ?? 0) === 0;
  const li = criar('li', { class: 'cartao cartao-estudo', 'data-estudo': e.id, 'data-nome': e.nome });
  const titulo = criar(podeEditar() ? 'h3' : 'h2', { class: 'cartao-titulo' }, e.nome, ' ', seloTipo(e.tipo_dados));

  const desenharBotoes = () => {
    esvaziar(botoes);
    /** Abre o estudo (se ainda não estiver aberto) e vai para o Painel; com `reuniao`, já em modo reunião. */
    const abrirEstudo = (reuniao) => async (_, b) => {
      if (!aberto && !(await podeTrocarDeEstudo())) return;
      // depois de um conflito entre abas, o que está na memória não grava mais: "Continuar" relê o estudo do banco
      const reler = aberto && estado.salvamento.tipo === 'conflito';
      if (reler && !(await confirmar({
        titulo: 'Abrir a versão mais recente?',
        texto: 'Este estudo foi alterado em outra aba ou por outra pessoa. Abrir a versão mais recente descarta o que você mudou nesta aba e que não foi gravado. Para guardar as suas mudanças, cancele e use "Exportar JSON" antes.',
        confirmar: 'Descartar e abrir a mais recente', cancelar: 'Cancelar', perigo: true,
      }))) return;
      b.disabled = true;
      const r = aberto && !reler ? { ok: true } : await abrir(e.id);
      b.disabled = false;
      if (!r.ok) { aviso(r.mensagem); return; }
      if (reler) avisarNaProxima('Estudo relido do banco, com a versão mais recente. As alterações desta aba que não tinham sido gravadas foram descartadas.', 'aviso');
      definirReuniao(reuniao);
      ctx.irPara('painel');
    };
    const bAbrir = botao(aberto ? 'Continuar' : 'Abrir', {
      variante: 'prim',
      atributos: { 'aria-label': `${aberto ? 'Continuar' : 'Abrir'} o estudo ${e.nome}` },
      aoClicar: abrirEstudo(false),
    });
    bAbrir.append(icone('seta', true));
    const bReuniao = botao('', {
      desabilitado: semBase,
      atributos: { 'aria-label': `Abrir em reunião o estudo ${e.nome}`, 'data-acao': 'abrir-reuniao' },
      aoClicar: abrirEstudo(true),
    });
    bReuniao.append(icone('reuniao', true), 'Abrir em reunião');
    const bDup = botao('Duplicar', { grava: true,
      atributos: { 'aria-label': `Duplicar o estudo ${e.nome}` },
      aoClicar: async (_, b) => {
        b.disabled = true;
        const r = await duplicarEstudo(e.id);
        b.disabled = false;
        if (!r.ok) { aviso(r.mensagem); return; }
        await recarregar();
        sucesso(`Estudo duplicado como "${r.nome}".`);
      },
    });
    const bExp = botao('Exportar JSON', { grava: true,
      atributos: { 'aria-label': `Exportar JSON do estudo ${e.nome}`, 'data-exportar': 'json' },
      aoClicar: async (_, b) => {
        b.disabled = true;
        const r = await executarExportacao('json', { id: e.id, origem: 'lista' });
        b.disabled = false;
        if (!r.ok) { aviso(r.mensagem); return; }
        await recarregar();
        sucesso(r.mensagem);
        for (const a of r.avisos ?? []) sucesso(a, 'aviso');
      },
    });
    const bExc = botao('Excluir', { grava: true,
      variante: 'perigo', atributos: { 'aria-label': `Excluir o estudo ${e.nome}` },
      aoClicar: () => confirmarExclusao(),
    });
    anexar(botoes, criar('div', { class: 'acoes-principais' }, bAbrir, bReuniao, semBase ? criar('span', { class: 'small muted' }, 'Falta a base de servidores.') : null),
      podeEditar() ? criar('div', { class: 'acoes-secundarias' }, bDup, bExp, bExc) : null);
  };

  const confirmarExclusao = () => {
    esvaziar(botoes);
    const sim = botao('Excluir definitivamente', { variante: 'perigo', atributos: { 'aria-label': `Excluir definitivamente o estudo ${e.nome}` } });
    const nao = botao('Cancelar', { aoClicar: () => { desenharBotoes(); botoes.querySelector('button:last-of-type')?.focus(); } });
    botoes.append(criar('p', { class: 'confirmacao', role: 'group', 'aria-label': 'Confirmar exclusão' },
      criar('strong', {}, `Excluir "${e.nome}"?`), ' Não há lixeira: o estudo some do banco. Exporte uma cópia JSON antes se for precisar dele.'), sim, nao);
    sim.addEventListener('click', async () => {
      sim.disabled = true;
      const r = await excluirEstudoPorId(e.id);
      if (!r.ok) { sim.disabled = false; aviso(r.mensagem); return; }
      anunciar('Estudo excluído.');
      await recarregar();
      sucesso(`Estudo "${e.nome}" excluído.`);
    });
    nao.focus();
  };
  desenharBotoes();

  li.append(titulo,
    criar('p', { class: 'estudo-selos' }, semBase ? selo('Falta a base', 'aviso') : selo('Base gravada', 'ok'), aberto ? selo('Aberto', 'info') : null),
    criar('p', { class: 'small muted' },
      `${resumo.carreiras ?? 0} carreira(s) · ${resumo.linhas_base ?? 0} linha(s) de base · ${resumo.servidores ?? 0} servidor(es)`),
    criar('p', { class: 'small muted' }, `Última alteração: ${dataHora(e.atualizado_em)}`),
    criar('p', { class: 'small' },
      semCopia ? [selo('Sem cópia JSON', 'aviso'), ' Exporte uma cópia antes de levar números a uma reunião.']
        : alteradoDepois ? [selo('Alterado depois da última cópia', 'aviso'), ` Última cópia JSON: ${dataHora(e.ultima_exportacao_json)}.`]
          : `Última cópia JSON: ${dataHora(e.ultima_exportacao_json)}.`),
    botoes);
  return li;
}

// ----------------------------------------------------------------------------- tela

export async function telaEstudos(container, ctx) {
  mostrarAvisoPendente(container);
  if (podeEditar()) {
    // ao lado do título da tela (especificação v2.1, 3.1)
    container.parentElement.querySelector('.titulo-linha')?.append(
      botao('Importar JSON', { grava: true, aoClicar: () => dialogoImportar(ctx), atributos: { id: 'btn-importar-json' } }),
      ajuda('json'));
  }
  const erroNo = criar('div', { class: 'area-erro' });
  const area = criar('div', { class: 'lista-estudos' });
  container.append(erroNo, area);
  const aviso = (mensagem) => { esvaziar(erroNo); erroNo.append(faixa('erro', mensagem)); };
  const sucesso = (texto, tipo = 'ok') => mostrarMensagem(erroNo, texto, tipo);

  const recarregar = async () => {
    esvaziar(area);
    esvaziar(erroNo);
    area.append(esqueletos(3));
    const r = await carregarLista();
    esvaziar(area);
    if (!r.ok) {
      area.append(faixa('erro', criar('strong', {}, r.tipo === 'sem_banco' ? 'Banco de dados indisponível.' : 'Não foi possível carregar os estudos.'), ' ', r.mensagem, ' ',
        botao('Tentar de novo', { aoClicar: recarregar })));
      return;
    }
    if (!r.estudos.length) {
      if (!podeEditar()) { area.append(vazio('Nenhum estudo ainda', 'Quando o Editor criar um estudo, ele aparece aqui.')); return; }
      area.append(criar('p', { class: 'caminhos-intro' }, 'Nenhum estudo ainda. Escolha por onde começar.'), caminhos(ctx, { vazioDeEstudos: true }));
      return;
    }
    if (podeEditar()) area.append(caminhos(ctx, { vazioDeEstudos: false }), criar('h2', { class: 'seus-estudos' }, 'Seus estudos'));
    area.append(criar('ul', { class: 'lista-cartoes lista-cartoes-v2' }, r.estudos.map((e) => cartaoEstudo(e, { recarregar, ctx, aviso, sucesso }))));
  };
  // Criação que ficou sem resposta e terminou depois: a lista mostra o estudo (ou o motivo de não ter sido criado).
  const contarPedido = () => {
    const p = pedidoTerminado({ visto: !document.querySelector('dialog[open]') }); // com diálogo aberto, a nova tentativa ainda o encontra
    if (!p) return;
    if (p.ok) sucesso(`O estudo "${p.nome}" foi criado quando a conexão voltou. Não precisa pedir de novo.`, 'aviso');
    else aviso(`O estudo "${p.nome}" não foi criado: ${p.mensagem}`);
  };
  await recarregar();
  contarPedido();
  return assinar((tipo) => { if (tipo === 'criacao') recarregar().then(contarPedido); });
}
