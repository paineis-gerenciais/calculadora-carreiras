// Aba "Pacotes" da tela Análises (etapa 7, PR 3, #34; regras de população e fiscal, seções 10 e 23; plano-v2, 2.7). Três partes: a árvore de
// grupos (definida uma vez no estudo, até 3 níveis), os pacotes (até 10; cada um escolhe o cenário de cada carreira) e o resultado, com a
// comparação de dois pacotes. Tudo é guardado no estudo; o resultado nunca é gravado. Só o Editor muda grupos e pacotes; o Leitor vê e compara.
// A proteção de grupos pequenos é do motor: esta tela só desenha o que ele devolve.
import { comAjuda } from '../ajuda.js';
import { kDoEstudo } from '../../motor/protecao.js';
import { validarPacotes } from '../../motor/pacotes.js';
import { botao, campo, confirmar, faixa, razao, selo, vazio, anunciar } from '../componentes.js';
import { criar, esvaziar, linkRota } from '../dom.js';
import { editar, estado } from '../estado.js';
import { podeEditar } from '../perfil.js';
import { arvoreComparacao, arvorePacote, botoesAbrirTudo } from '../pacotes-arvore.js';
import { FRASE_PACOTES, ID_ATUAL, ID_PROPOSTAS, LEGENDA_MEDIDAS, MAX_PACOTES, NOTA_PROTECAO, achatar, avisosDoNo, exercicioTexto, legendaComparacao, nomeDoNo, tipoDoNo } from '../pacotes-formato.js';
import * as G from '../pacotes-grupos.js';
import { definirSelecao, gruposDoEstudo, montarSelecao, opcoesDePacote, pacoteDosPapeisDe, pacotesDoEstudo, selecaoAtual } from '../pacotes-estado.js';
import { prepararResultado } from './calculo-ui.js';

// Rascunho da árvore: sobrevive à troca de aba enquanto o mesmo estudo está aberto.
const rascunho = { estudoId: null, lista: [], base: '[]' };
const carreirasDoEstudo = () => estado.estudo.carreiras.map((c) => ({ id: c.id, nome: c.nome }));

function sincronizarRascunho() {
  const gravado = gruposDoEstudo(estado.estudo);
  const json = JSON.stringify(gravado);
  const sujo = rascunho.estudoId === estado.id && !G.igual(rascunho.lista, JSON.parse(rascunho.base));
  if (rascunho.estudoId !== estado.id || (!sujo && rascunho.base !== json)) Object.assign(rascunho, { estudoId: estado.id, lista: G.clonar(gravado), base: json });
}
const rascunhoSujo = () => !G.igual(rascunho.lista, JSON.parse(rascunho.base));

const atualDaCarreira = (c) => (c.cenarios.find((x) => x.papel === 'atual') ?? c.cenarios[0])?.id;
const novoIdPacote = (lista) => { const usados = new Set([...lista.map((p) => p.id), ID_ATUAL, ID_PROPOSTAS]); let n = lista.length + 1; while (usados.has(`p${n}`)) n++; return `p${n}`; };

function gravarPacotes(lista) {
  return editar((e) => { if (lista.length) e.estudo.pacotes = lista; else delete e.estudo.pacotes; });
}

export async function telaPacotes(container) {
  const editavel = podeEditar();
  const area = criar('div', { class: 'area-pacotes' });
  container.append(area);
  sincronizarRascunho();
  let viva = true;

  const intro = criar('div', { class: 'cartao cartao-v2' }, comAjuda(criar('h2', { id: 'h-pac' }, 'Pacotes por grupo'), 'pacotes'),
    criar('p', {}, FRASE_PACOTES), criar('p', { class: 'small muted' }, NOTA_PROTECAO));
  const gruposNo = criar('section', { class: 'cartao cartao-v2', 'aria-labelledby': 'h-pac-grupos' });
  const pacotesNo = criar('section', { class: 'cartao cartao-v2', 'aria-labelledby': 'h-pac-lista' });
  const resNo = criar('section', { class: 'cartao cartao-v2', 'aria-labelledby': 'h-pac-res', id: 'pac-resultado' });
  area.append(intro, gruposNo, pacotesNo, resNo);

  // ---------------------------------------------------------------------------- árvore de grupos

  const arvoreSomenteLeitura = (lista) => {
    const carreiras = new Map(estado.estudo.carreiras.map((c) => [c.id, c.nome]));
    const item = (no) => criar('li', {}, criar('strong', {}, no.nome), no.filhos ? criar('ul', {}, no.filhos.map(item)) : criar('span', { class: 'small muted' }, ` (${(no.carreiras ?? []).map((c) => carreiras.get(c) ?? c).join(', ')})`));
    return criar('ul', { class: 'pac-ed-lista', id: 'pac-grupos-leitura' }, lista.map(item));
  };

  const desenharGrupos = () => {
    esvaziar(gruposNo);
    const lista = rascunho.lista;
    const carreiras = carreirasDoEstudo();
    gruposNo.append(criar('h2', { id: 'h-pac-grupos' }, 'Grupos'),
      criar('p', { class: 'small muted' }, 'Defina uma vez a árvore de grupos do estudo (por exemplo, Poder, secretaria e plano de carreiras), com até 3 níveis. Cada carreira fica em um grupo do último nível. Vale para todos os pacotes. As mudanças só valem depois de "Aplicar os grupos ao estudo".'));
    if (!editavel) {
      gruposNo.append(gruposDoEstudo(estado.estudo).length ? arvoreSomenteLeitura(gruposDoEstudo(estado.estudo)) : criar('p', { id: 'pac-sem-grupos' }, 'Sem grupos: o resultado mostra as carreiras direto sob o total do estudo.'),
        criar('p', { class: 'small muted' }, 'Só o Editor muda os grupos e os pacotes. Você pode ver e comparar os resultados.'));
      return;
    }
    if (!lista.length) gruposNo.append(criar('p', { id: 'pac-sem-grupos' }, 'Sem grupos: o resultado mostra as carreiras direto sob o total do estudo. Crie um grupo abaixo para agrupar.'));
    // nomes e remoção
    const nos = G.percorrer(lista);
    if (nos.length) {
      const ul = criar('ul', { class: 'lista-sem-marcador pac-ed-lista', id: 'pac-grupos' });
      for (const x of nos) {
        const quais0 = x.no.filhos ? `${x.no.filhos.length} ${x.no.filhos.length === 1 ? 'subgrupo' : 'subgrupos'}` : `${(x.no.carreiras ?? []).length} ${(x.no.carreiras ?? []).length === 1 ? 'carreira' : 'carreiras'}`;
        const c = campo({ rotulo: 'Nome do grupo', ajuda: `Nível ${x.nivel}${x.caminho.includes(' > ') ? `, dentro de ${x.caminho.slice(0, x.caminho.lastIndexOf(' > '))}` : ''}: ${quais0}`, valor: x.no.nome, maxlength: 80, classe: 'pac-ed-nome', aoMudar: (v) => {
          if (!G.nomeValido(v)) { c.definirErro('Use de 1 a 80 caracteres, sem começar com = + - ou @.'); return; }
          c.definirErro(''); G.renomear(lista, x.no.id, v.trim()); desenharGrupos();
        } });
        c.entrada.setAttribute('data-grupo-nome', x.no.id);
        c.entrada.setAttribute('aria-label', `Nome do grupo ${x.caminho}`);
        const apagar = botao('Apagar', { variante: 'perigo', grava: true, atributos: { 'aria-label': `Apagar o grupo ${x.caminho}`, 'data-grupo-apagar': x.no.id }, aoClicar: async () => {
          const filhos = G.percorrer([x.no]).length - 1;
          const ok = await confirmar({ titulo: 'Apagar o grupo?', texto: `O grupo "${x.caminho}"${filhos ? ` e ${filhos === 1 ? 'seu 1 subgrupo' : `seus ${filhos} subgrupos`}` : ''} será apagado do rascunho. As carreiras dele ficam sem grupo até você pôr cada uma em outro.`, confirmar: 'Apagar o grupo', perigo: true });
          if (!ok) return;
          G.removerGrupo(lista, x.no.id); desenharGrupos(); anunciar(`Grupo ${x.caminho} apagado.`);
          gruposNo.querySelector('#pac-novo-nome')?.focus();
        } });
        ul.append(criar('li', { class: `pac-ed-item pac-ed-n${x.nivel}`, 'data-grupo': x.no.id }, c.no, apagar));
      }
      gruposNo.append(ul);
    }
    // novo grupo
    const dentro = [{ valor: '', texto: 'No primeiro nível' }, ...nos.filter((x) => x.nivel < G.MAX_NIVEIS).map((x) => ({ valor: x.no.id, texto: `Dentro de ${x.caminho}` }))];
    const nome = campo({ rotulo: 'Nome do novo grupo', maxlength: 80 });
    nome.entrada.id = 'pac-novo-nome';
    nome.no.querySelector('label').setAttribute('for', 'pac-novo-nome');
    const onde = campo({ rotulo: 'Onde criar', tipo: 'selecao', opcoes: dentro, valor: '' });
    onde.entrada.setAttribute('data-pac-onde', '');
    const criarB = botao('Adicionar grupo', { grava: true, atributos: { id: 'btn-pac-novo-grupo' }, aoClicar: () => {
      const pai = onde.entrada.value || null;
      if (!G.nomeValido(nome.entrada.value)) { nome.definirErro('Escreva o nome, de 1 a 80 caracteres, sem começar com = + - ou @.'); nome.entrada.focus(); return; }
      const motivo = G.motivoSemNovoGrupo(lista, pai);
      if (motivo) { nome.definirErro(motivo); return; }
      const r = G.adicionarGrupo(lista, pai, nome.entrada.value.trim());
      desenharGrupos();
      anunciar(`Grupo criado.${r.moveu ? ` ${r.moveu} ${r.moveu === 1 ? 'carreira passou' : 'carreiras passaram'} para o novo subgrupo.` : ''}`);
      gruposNo.querySelector('#pac-novo-nome')?.focus();
    } });
    gruposNo.append(criar('div', { class: 'pac-ed-novo' }, nome.no, onde.no, criarB));
    // carreira em grupo
    const fol = G.folhas(lista);
    if (fol.length) {
      const ul = criar('ul', { class: 'lista-sem-marcador pac-ed-lista', id: 'pac-carreiras' });
      for (const c of carreiras) {
        const s = campo({ rotulo: `Grupo da carreira ${c.nome}`, tipo: 'selecao', valor: G.folhaDa(lista, c.id) ?? '', opcoes: [{ valor: '', texto: 'Sem grupo' }, ...fol.map((f) => ({ valor: f.no.id, texto: f.caminho }))], aoMudar: (v) => { G.moverCarreira(lista, c.id, v || null); desenharGrupos(); s2foco(c.id); } });
        s.entrada.setAttribute('data-carreira-grupo', c.id);
        ul.append(criar('li', { class: 'pac-ed-item' }, s.no));
      }
      gruposNo.append(criar('h3', {}, 'Carreiras nos grupos'), ul);
    }
    // aplicar
    const prob = G.problemas(lista, carreiras);
    const sujo = rascunhoSujo();
    if (prob.length) gruposNo.append(faixa('aviso', criar('strong', {}, 'Falta completar os grupos.'), criar('ul', { class: 'lista-simples', id: 'pac-grupos-problemas' }, prob.map((p) => criar('li', {}, p)))));
    const aplicar = botao('Aplicar os grupos ao estudo', { variante: 'prim', grava: true, desabilitado: !sujo || prob.length > 0, atributos: { id: 'btn-pac-aplicar-grupos' }, aoClicar: () => {
      const gravar = G.paraEstudo(lista);
      editar((e) => { if (gravar.length) e.estudo.grupos = gravar; else delete e.estudo.grupos; });
      rascunho.base = JSON.stringify(gruposDoEstudo(estado.estudo));
      rascunho.lista = G.clonar(gruposDoEstudo(estado.estudo));
      desenharGrupos(); desenharResultado();
      anunciar('Grupos aplicados ao estudo.');
      gruposNo.querySelector('#btn-pac-aplicar-grupos')?.focus();
    } });
    const descartar = botao('Descartar alterações', { grava: true, desabilitado: !sujo, atributos: { id: 'btn-pac-descartar-grupos' }, aoClicar: () => { rascunho.lista = G.clonar(JSON.parse(rascunho.base)); desenharGrupos(); anunciar('Alterações descartadas.'); } });
    const remover = gruposDoEstudo(estado.estudo).length ? botao('Remover todos os grupos', { variante: 'perigo', grava: true, atributos: { id: 'btn-pac-remover-grupos' }, aoClicar: async () => {
      const ok = await confirmar({ titulo: 'Remover todos os grupos?', texto: 'A árvore de grupos do estudo será apagada. Os pacotes continuam, e o resultado mostra as carreiras direto sob o total.', confirmar: 'Remover os grupos', perigo: true });
      if (!ok) return;
      editar((e) => { delete e.estudo.grupos; });
      rascunho.base = '[]'; rascunho.lista = [];
      desenharGrupos(); desenharResultado(); anunciar('Grupos removidos do estudo.');
    } }) : null;
    gruposNo.append(criar('div', { class: 'acoes' }, aplicar, descartar, !sujo ? criar('span', { class: 'small muted' }, 'Sem alterações a aplicar.') : criar('span', { class: 'small', id: 'pac-grupos-sujo' }, selo('Alterações ainda não aplicadas', 'aviso'))));
    if (remover) gruposNo.append(criar('div', { class: 'acoes pac-perigo' }, criar('span', { class: 'small muted' }, 'Apaga a árvore inteira do estudo (os pacotes continuam).'), remover));
  };
  const s2foco = (id) => gruposNo.querySelector(`[data-carreira-grupo="${id}"]`)?.focus();

  // ---------------------------------------------------------------------------- pacotes

  const desenharPacotes = () => {
    esvaziar(pacotesNo);
    const lista = pacotesDoEstudo(estado.estudo);
    pacotesNo.append(criar('h2', { id: 'h-pac-lista' }, 'Pacotes'),
      criar('p', { class: 'small muted' }, `Um pacote escolhe, para cada carreira, o cenário que entra na conta: o atual ou uma proposta. Até ${MAX_PACOTES} pacotes por estudo; carreira sem escolha fica no cenário atual. Os pacotes são gravados no estudo na hora, a cada mudança.`));
    if (!lista.length) pacotesNo.append(criar('p', { id: 'pac-sem-pacotes' }, 'Nenhum pacote guardado ainda.' + (editavel ? ' Crie um abaixo.' : ' Os resultados abaixo já oferecem dois pacotes prontos, para comparar.')));
    const ul = criar('ul', { class: 'lista-sem-marcador pac-lista', id: 'pac-pacotes' });
    lista.forEach((p, i) => {
      const nome = campo({ rotulo: `Nome do pacote ${i + 1}`, valor: p.nome, maxlength: 80, desabilitado: !editavel, aoMudar: (v) => {
        if (!G.nomeValido(v)) { nome.definirErro('Use de 1 a 80 caracteres, sem começar com = + - ou @.'); return; }
        nome.definirErro(''); gravarPacotes(pacotesDoEstudo(estado.estudo).map((x) => (x.id === p.id ? { ...x, nome: v.trim() } : x))); desenharResultado();
      } });
      nome.entrada.setAttribute('data-pacote-nome', p.id);
      const escolhas = estado.estudo.carreiras.map((c) => {
        const atual = atualDaCarreira(c);
        const hoje = p.cenarios?.find((x) => x.carreira === c.id)?.cenario ?? atual;
        const s = campo({ rotulo: `Cenário de ${c.nome}`, tipo: 'selecao', valor: c.cenarios.some((x) => x.id === hoje) ? hoje : atual, desabilitado: !editavel,
          opcoes: c.cenarios.map((x) => ({ valor: x.id, texto: x.papel === 'atual' && !/atual/i.test(x.nome) ? `${x.nome} (cenário atual)` : x.nome })),
          aoMudar: (v) => {
            const outros = (p.cenarios ?? []).filter((x) => x.carreira !== c.id);
            const cenarios = v === atual ? outros : [...outros, { carreira: c.id, cenario: v }];
            gravarPacotes(pacotesDoEstudo(estado.estudo).map((x) => (x.id === p.id ? { ...x, cenarios } : x)));
            p.cenarios = cenarios; desenharResultado();
          } });
        s.entrada.setAttribute('data-pacote', p.id); s.entrada.setAttribute('data-carreira', c.id);
        return s.no;
      });
      const apagar = editavel ? botao('Apagar pacote', { variante: 'perigo', grava: true, atributos: { 'aria-label': `Apagar pacote ${p.nome}`, 'data-pacote-apagar': p.id }, aoClicar: async () => {
        const ok = await confirmar({ titulo: 'Apagar o pacote?', texto: `O pacote "${pacotesDoEstudo(estado.estudo).find((x) => x.id === p.id)?.nome ?? p.nome}" será apagado do estudo. Isso não apaga carreiras nem cenários.`, confirmar: 'Apagar o pacote', perigo: true });
        if (!ok) return;
        gravarPacotes(pacotesDoEstudo(estado.estudo).filter((x) => x.id !== p.id));
        desenharPacotes(); desenharResultado(); anunciar('Pacote apagado.');
        pacotesNo.querySelector('#btn-pac-novo')?.focus();
      } }) : null;
      ul.append(criar('li', { class: 'pac-item', 'data-pacote-id': p.id }, criar('div', { class: 'pac-item-nome' }, nome.no, apagar), criar('div', { class: 'pac-item-escolhas' }, escolhas)));
    });
    if (lista.length) pacotesNo.append(ul);
    if (editavel) {
      const cheio = lista.length >= MAX_PACOTES;
      const novo = (papel, rotulo) => {
        const b = botao(rotulo, { grava: true, desabilitado: cheio, atributos: { id: papel === 'atual' ? 'btn-pac-novo' : 'btn-pac-novo-propostas' }, aoClicar: () => {
          const atuais = pacotesDoEstudo(estado.estudo); // a lista de agora: renomear ou trocar cenário não redesenha esta lista
          const base = pacoteDosPapeisDe(estado.estudo, papel, { id: novoIdPacote(atuais), nome: `Pacote ${atuais.length + 1}` });
          gravarPacotes([...atuais, { id: base.id, nome: base.nome, cenarios: base.cenarios.filter((x) => { const c = estado.estudo.carreiras.find((k) => k.id === x.carreira); return c && x.cenario !== atualDaCarreira(c); }) }]);
          desenharPacotes(); desenharResultado(); anunciar('Pacote criado.');
          pacotesNo.querySelector(`[data-pacote-nome="${base.id}"]`)?.focus();
        } });
        return b;
      };
      const b1 = novo('atual', 'Novo pacote (cenário atual)');
      const b2 = novo('proposta', 'Novo pacote (primeira proposta de cada carreira)');
      pacotesNo.append(criar('div', { class: 'acoes' }, b1, b2, cheio ? razao(b1, `O limite é de ${MAX_PACOTES} pacotes.`) : null));
    }
  };

  // ---------------------------------------------------------------------------- resultado

  let senha = 0;
  const desenharResultado = async () => {
    const minha = ++senha;
    esvaziar(resNo);
    resNo.append(criar('h2', { id: 'h-pac-res', tabindex: '-1' }, 'Resultado'));
    const corpo = criar('div', { id: 'pac-corpo' });
    const sel = selecaoAtual(estado.id, estado.estudo);
    const opcoes = opcoesDePacote(estado.estudo);
    const textoOp = (o) => `${o.nome}${o.pronto ? ' (pronto, não guardado)' : ''}`;
    const sA = campo({ rotulo: 'Pacote', tipo: 'selecao', valor: sel.a, opcoes: opcoes.map((o) => ({ valor: o.id, texto: textoOp(o) })), aoMudar: (v) => { definirSelecao({ a: v }); desenharResultado(); } });
    sA.entrada.setAttribute('data-pac-a', '');
    const sB = campo({ rotulo: 'Comparar com', tipo: 'selecao', valor: sel.b ?? '', opcoes: [{ valor: '', texto: 'Nenhum (ver só este pacote)' }, ...opcoes.filter((o) => o.id !== sel.a).map((o) => ({ valor: o.id, texto: textoOp(o) }))], aoMudar: (v) => { definirSelecao({ b: v || null }); desenharResultado(); } });
    sB.entrada.setAttribute('data-pac-b', '');
    resNo.append(criar('div', { class: 'pac-escolha' }, sA.no, sB.no), corpo);
    const res = await prepararResultado(corpo, desenharResultado);
    if (minha !== senha || !viva) return;
    if (!res) return;
    // período: só para um pacote (a comparação é sobre o horizonte todo)
    const periodos = [{ valor: '', texto: 'Todo o horizonte' }, ...res.exercicios.map((e, i) => ({ valor: String(i), texto: exercicioTexto(e) }))];
    const comparando = Boolean(sel.b);
    const sP = campo({ rotulo: 'Período', tipo: 'selecao', valor: sel.periodo === null || sel.periodo >= res.exercicios.length ? '' : String(sel.periodo), opcoes: periodos, desabilitado: comparando,
      ajuda: comparando ? 'A comparação é sobre todo o horizonte.' : null, aoMudar: (v) => { definirSelecao({ periodo: v === '' ? null : Number(v) }); desenharResultado(); } });
    sP.entrada.setAttribute('data-pac-periodo', '');
    resNo.querySelector('.pac-escolha').append(sP.no);
    const v = validarPacotes(estado.estudo);
    for (const a of v.avisos ?? []) corpo.append(faixa('aviso', a.mensagem));
    if (!v.ok) { corpo.append(faixa('erro', criar('strong', {}, 'Os grupos ou os pacotes têm problemas.'), criar('ul', { class: 'lista-simples' }, v.erros.slice(0, 6).map((x) => criar('li', {}, x.mensagem))), v.erros.some((x) => x.codigo === 'GRUPO_CARREIRA_SEM_FOLHA') ? criar('p', {}, 'Ponha a carreira nova num grupo, em "Carreiras nos grupos" acima, e aplique os grupos.') : null)); return; }
    const r = montarSelecao(res, estado.estudo, sel);
    if (r.erro) { corpo.append(faixa('erro', criar('strong', {}, 'Não foi possível montar o pacote.'), criar('ul', { class: 'lista-simples' }, r.erro.slice(0, 6).map((x) => criar('li', {}, x))))); return; }
    const principal = r.comparacao ?? r.a;
    const k = principal.k ?? kDoEstudo(estado.estudo);
    const periodo = comparando || sel.periodo === null || sel.periodo >= res.exercicios.length ? null : sel.periodo;
    const nomeVisoes = r.comparacao ? `Comparação: ${r.comparacao.a.nome} (A) e ${r.comparacao.b.nome} (B)` : `Pacote: ${r.a.pacote.nome}`;
    corpo.append(...[criar('p', { class: 'pac-titulo-res', id: 'pac-titulo-res' }, criar('strong', {}, nomeVisoes), ' ', selo(estado.estudo.tipo_dados === 'ficticio' ? 'Dados fictícios' : 'Real anonimizado', estado.estudo.tipo_dados === 'ficticio' ? 'ficticio' : 'real')),
      r.comparacao ? criar('p', { class: 'pac-legenda-comp', id: 'pac-legenda-comp' }, legendaComparacao(r.comparacao)) : null,
      criar('details', { class: 'recolhida', id: 'pac-legenda' }, criar('summary', {}, criar('span', {}, 'Como ler as medidas')),
        criar('dl', { class: 'recolhida-corpo pac-legenda-lista' }, LEGENDA_MEDIDAS.map(([t, d]) => criar('div', {}, criar('dt', {}, t), criar('dd', {}, d))))),
      criar('p', { class: 'small muted' }, 'Abra e feche cada grupo, ou use os botões abaixo.')].filter(Boolean)); // Element.append escreve "null" para um item nulo (revisão de design, R1)
    if (!r.comparacao) {
      const quais = r.a.pacote.cenarios.map((c) => `${c.carreiraNome}: ${c.cenarioNome}`).join('; ');
      corpo.append(criar('p', { class: 'small', id: 'pac-cenarios' }, `Cenário de cada carreira — ${quais}.`));
    }
    const arvoresNo = criar('div', { class: 'pac-arvores' });
    corpo.append(botoesAbrirTudo(arvoresNo), arvoresNo);
    for (const vis of principal.visoes) {
      const sec = criar('div', { class: 'pac-visao', 'data-visao': vis.bloco }, principal.visoes.length > 1 ? criar('h3', {}, vis.rotulo) : criar('h3', { class: 'so-leitor' }, vis.rotulo));
      sec.append(r.comparacao ? arvoreComparacao(vis, r.comparacao, k) : arvorePacote(vis, periodo, k));
      arvoresNo.append(sec);
    }
    // avisos de nó pequeno, com o nome de cada nó (revisão de design, M1)
    const itensAviso = [];
    for (const vis of principal.visoes) for (const { no } of achatar(vis.raiz)) for (const a of avisosDoNo(no, k, vis.bloco)) itensAviso.push(`${nomeDoNo(no)} (${tipoDoNo(no) === 'Total' ? 'total do estudo' : tipoDoNo(no).toLowerCase()}${principal.visoes.length > 1 ? `, ${vis.rotulo}` : ''}): ${a.texto}.`);
    if (itensAviso.length) corpo.append(criar('h3', { class: 'titulo-pequeno' }, 'Nós com poucas pessoas'), criar('ul', { class: 'lista-simples small pac-avisos', id: 'pac-avisos' }, itensAviso.map((t) => criar('li', {}, t))));
    corpo.append(criar('p', { class: 'small muted' }, 'Para levar o resultado: o Excel (aba Pacotes) e o slide: a janela Exportar leva o pacote ou a comparação mostrados aqui.'));
  };

  if (!estado.estudo.carreiras.length) {
    area.replaceChildren(vazio('Cadastre uma carreira primeiro', 'Os grupos e os pacotes usam as carreiras do estudo.', linkRota('Ir para Carreiras', '#/carreiras')));
    return () => {};
  }
  desenharGrupos();
  desenharPacotes();
  await desenharResultado();
  return () => { viva = false; senha += 1; };
}
