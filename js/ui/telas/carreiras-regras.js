// T2, abas "3 Trilhas" e "4 Parcelas" (CA-04): trilhas de movimento (no máximo uma por eixo) e parcelas percentuais.
import { campoComAjuda, comAjuda } from '../ajuda.js';
import { CHAVES_PROIBIDAS, LIMITES } from '../../motor/constantes.js';
import { acoes, botao, campo, faixa, razao, subsecao, vazio } from '../componentes.js';
import { criar } from '../dom.js';
import { campoParaDecimal, decimalParaCampo } from '../formatar.js';
import { MAX_TRILHAS, aposTopoNovo, parcelaAdeMg, parcelaAdeNova, renomearTrilha, sincronizarEstagio, trilhaNova } from '../modelo.js';
import { atrasoParaCampo, atrasoParaModelo, campoModelo, inteiroOuTexto } from './campos-modelo.js';
import { painelCota } from './carreiras-etapa6.js';
import { nomeDaTrilha, painelEstagio } from './carreiras-estagio.js';
import { camposJanela, painelAde } from './carreiras-etapa3.js';

// ----------------------------------------------------------------------------- 3 Trilhas

const CAMPOS_TRILHA = (amb, c, t, R, i, eixoNome) => {
  const passos = campoModelo(amb, `${c}.passos`, {
    rotulo: 'Passos por evento', inputmode: 'numeric', ler: () => String(t.passos), escrever: (e, v) => { R(e).trilhas[i].passos = inteiroOuTexto(v); },
  });
  const inter = campoModelo(amb, `${c}.intersticio_meses`, {
    rotulo: 'Interstício (meses)', inputmode: 'numeric', ler: () => String(t.intersticio_meses),
    escrever: (e, v) => { R(e).trilhas[i].intersticio_meses = inteiroOuTexto(v); },
  });
  const exito = campoModelo(amb, `${c}.taxa_exito`, {
    rotulo: 'Taxa de êxito (%)', inputmode: 'decimal', ler: () => decimalParaCampo(t.taxa_exito),
    escrever: (e, v) => { R(e).trilhas[i].taxa_exito = campoParaDecimal(v); },
  });
  const atraso = campoModelo(amb, `${c}.atraso_efeito_meses`, {
    rotulo: 'Atraso do efeito financeiro (meses)', inputmode: 'decimal', ler: () => atrasoParaCampo(t.atraso_efeito_meses),
    escrever: (e, v) => { R(e).trilhas[i].atraso_efeito_meses = atrasoParaModelo(v); },
    ajuda: '0 = efeito no mês seguinte ao cumprimento do interstício. De 0 a 36, com até 2 casas decimais: 1,5 = metade dos servidores com 1 mês de atraso e metade com 2.',
  });
  const regra = campo({
    rotulo: `Posição em ${eixoNome(t.eixo === 1 ? 2 : 1)} ao mudar de ${eixoNome(t.eixo)}`, tipo: 'selecao', valor: t.regra_posicao_outro_eixo,
    opcoes: [{ valor: 'manter', texto: 'Mantém a mesma posição' }, { valor: 'primeiro_maior', texto: 'Primeira posição com valor maior' }],
    aoMudar: (v) => amb.mudar((e) => { R(e).trilhas[i].regra_posicao_outro_eixo = v; }),
  });
  amb.formulario.adicionar(`${c}.regra_posicao_outro_eixo`, regra);
  return [criar('div', { class: 'grade g3' }, passos.no, i === 0 ? campoComAjuda(inter, 'intersticio').no : inter.no, exito.no), criar('div', { class: 'grade g2' }, atraso.no, regra.no)];
};

/** Opções avançadas de uma trilha (cartão dentro de "Mais opções"): primeiro interstício (#13) e ganho depois do topo (#12). */
function opcoesAvancadas(amb, c, t, i, R, nome, outraComTopo) {
  const det = criar('div', { class: 'trilha-cad trilha-avancada', 'data-trilha-avancada': String(t.eixo) });
  det.append(criar('h4', {}, nome));
  const corpo = det;
  corpo.append(camposJanela(amb, c, () => R(amb.estudo()).trilhas[i], (e) => R(e).trilhas[i], nome, 'a trilha'));

  const temPrimeiro = typeof t.primeiro_intersticio_meses === 'number';
  const ligaPrimeiro = campo({
    rotulo: `${nome}: o primeiro interstício é diferente dos seguintes`, tipo: 'caixa', valor: temPrimeiro,
    aoMudar: (v) => {
      amb.mudar((e) => {
        const x = R(e).trilhas[i];
        if (v) x.primeiro_intersticio_meses = typeof x.intersticio_meses === 'number' ? x.intersticio_meses : 12;
        else delete x.primeiro_intersticio_meses;
      });
      amb.redesenhar();
    },
  });
  corpo.append(ligaPrimeiro.no);
  if (temPrimeiro) {
    corpo.append(criar('div', { class: 'grade g2' }, campoModelo(amb, `${c}.primeiro_intersticio_meses`, {
      rotulo: `${nome}: primeiro interstício (meses)`, inputmode: 'numeric', ler: () => String(t.primeiro_intersticio_meses),
      escrever: (e, v) => { R(e).trilhas[i].primeiro_intersticio_meses = inteiroOuTexto(v); },
      ajuda: 'De 0 a 1.200. Vale só para o primeiro movimento; os seguintes usam o interstício comum. Na planilha: coluna primeiro_ciclo_<id>.',
    }).no));
  }

  const temTopo = Boolean(t.apos_topo);
  const ligaTopo = campo({
    rotulo: `${nome}: ganho depois do topo`, tipo: 'caixa', valor: temTopo, desabilitado: !temTopo && outraComTopo,
    ajuda: !temTopo && outraComTopo ? 'No máximo uma trilha por cenário tem ganho depois do topo.' : 'Quem chega ao topo do eixo continua ganhando um percentual a cada intervalo, até um máximo de vezes.',
    aoMudar: (v) => {
      amb.mudar((e) => {
        const x = R(e).trilhas[i];
        if (v) x.apos_topo = aposTopoNovo();
        else delete x.apos_topo;
      });
      amb.redesenhar();
    },
  });
  corpo.append(ligaTopo.no);
  if (temTopo) {
    const forma = campo({
      rotulo: `${nome}: como os ganhos se acumulam`, tipo: 'selecao', valor: t.apos_topo.forma ?? '', classe: 'campo-largo',
      opcoes: [{ valor: '', texto: 'Escolha (a lei da carreira diz qual)' }, { valor: 'somado', texto: 'Somado: cada ganho é % sobre o valor-base do topo' },
        { valor: 'composto', texto: 'Composto: cada ganho é % sobre o valor já reajustado' }],
      aoMudar: (v) => amb.mudar((e) => { R(e).trilhas[i].apos_topo.forma = v; }),
    });
    amb.formulario.adicionar(`${c}.apos_topo.forma`, forma);
    corpo.append(criar('div', { class: 'grade g3' },
      campoModelo(amb, `${c}.apos_topo.pct`, {
        rotulo: `${nome}: percentual de cada ganho (%)`, inputmode: 'decimal', ler: () => decimalParaCampo(t.apos_topo.pct),
        escrever: (e, v) => { R(e).trilhas[i].apos_topo.pct = campoParaDecimal(v); },
      }).no,
      campoModelo(amb, `${c}.apos_topo.cada_meses`, {
        rotulo: `${nome}: a cada quantos meses`, inputmode: 'numeric', ler: () => String(t.apos_topo.cada_meses),
        escrever: (e, v) => { R(e).trilhas[i].apos_topo.cada_meses = inteiroOuTexto(v); },
        ajuda: '48 = a cada 4 anos.',
      }).no,
      campoModelo(amb, `${c}.apos_topo.max_vezes`, {
        rotulo: `${nome}: máximo de vezes`, inputmode: 'numeric', ler: () => String(t.apos_topo.max_vezes),
        escrever: (e, v) => { R(e).trilhas[i].apos_topo.max_vezes = inteiroOuTexto(v); },
      }).no),
    forma.no,
    camposJanela(amb, `${c}.apos_topo`, () => R(amb.estudo()).trilhas[i].apos_topo, (e) => R(e).trilhas[i].apos_topo, `${nome}: janela do ganho`, 'o ganho',
      'Fora da janela não há ganho novo; o que já foi conquistado continua pago.'));
  }
  return det;
}

export function painelTrilhas(p, amb) {
  const a = amb.sel.a;
  const b = amb.sel.b;
  const base = `${amb.P()}.regras`;
  const r = amb.regras();
  const R = (e) => e.carreiras[a].cenarios[b].regras;
  const eixoNome = (n) => r.eixos[n - 1]?.nome ?? `Eixo ${n}`;
  const rotulo = (eixo) => `${eixo === 2 ? 'Progressão' : 'Promoção'} (eixo ${eixoNome(eixo)})`;

  p.append(criar('p', { class: 'small muted' }, 'Ligue cada trilha que a carreira tem (até 6 por cenário, inclusive várias no mesmo eixo; as que vencem no mesmo mês somam, a menos que você escolha o contrário). A carreira não evolui sem ao menos uma.'));
  const grade = criar('div', { class: 'trilhas-cad' });
  const avancadas = [];
  for (const eixo of [2, 1]) {
    const indices = r.trilhas.map((x, k) => (x.eixo === eixo ? k : -1)).filter((k) => k >= 0);
    const primeiro = indices[0];
    const t0 = primeiro !== undefined ? r.trilhas[primeiro] : null;
    const liga = campo({
      rotulo: rotulo(eixo), tipo: 'caixa', valor: Boolean(t0), classe: 'interruptor',
      aoMudar: (v) => {
        amb.mudar((e) => {
          const reg = R(e);
          if (v) reg.trilhas.push(trilhaNova(reg, eixo));
          else {
            const k = reg.trilhas.findIndex((x) => x.eixo === eixo);
            const [tirada] = reg.trilhas.splice(k, 1);
            reg.nao_acumulacao = reg.nao_acumulacao.filter((id) => id !== tirada.id);
          }
          sincronizarEstagio(reg);
        });
        amb.redesenhar();
      },
    });
    liga.entrada.setAttribute('data-trilha', String(eixo));
    const cartao = criar('div', { class: 'trilha-cad', 'data-ligada': String(Boolean(t0)) }, liga.no);
    grade.append(cartao);
    indices.forEach((i, ordem) => {
      const t = r.trilhas[i];
      const c = `${base}.trilhas[${i}]`;
      const nome = nomeDaTrilha(r, t);
      const alvo = ordem === 0 ? cartao : criar('div', { class: 'trilha-cad trilha-extra', 'data-ligada': 'true', 'data-trilha-extra': t.id },
        criar('h4', {}, nome));
      if (ordem > 0) grade.append(alvo);
      const outraComTopo = r.trilhas.some((x, k) => k !== i && x.apos_topo);
      const idCampo = campoModelo(amb, `${c}.id`, {
        rotulo: `${nome}: identificador`, maxlength: 20, ler: () => t.id,
        escrever: (e, v) => { const antigo = R(e).trilhas[i].id; renomearTrilha(e.carreiras[a], antigo, v.trim()); },
        ajuda: criar('span', {}, 'Letras minúsculas, números e _. Na planilha da base: coluna ', criar('code', {}, `meses_cumpridos_${t.id}`), '.'),
      });
      alvo.append(...CAMPOS_TRILHA(amb, c, t, R, i, eixoNome), idCampo.no);
      if (ordem > 0) {
        alvo.append(acoes(botao('Remover trilha', { grava: true,
          variante: 'perigo', atributos: { 'aria-label': `Remover trilha ${nome}` },
          aoClicar: () => {
            amb.mudar((e) => {
              const reg = R(e);
              const [tirada] = reg.trilhas.splice(i, 1);
              reg.nao_acumulacao = reg.nao_acumulacao.filter((id) => id !== tirada.id);
              sincronizarEstagio(reg);
            });
            amb.redesenhar();
          },
        })));
      }
      avancadas.push(opcoesAvancadas(amb, c, t, i, R, nome, outraComTopo));
    });
    if (t0) {
      const nomeEixo = eixo === 2 ? 'progressão' : 'promoção';
      const cheio = r.trilhas.length >= MAX_TRILHAS;
      const adicionar = botao(`Adicionar outra trilha de ${nomeEixo}`, { grava: true,
        desabilitado: cheio, atributos: { id: `btn-trilha-extra-${eixo}` },
        aoClicar: () => { amb.mudar((e) => { const reg = R(e); reg.trilhas.push(trilhaNova(reg, eixo)); sincronizarEstagio(reg); }); amb.redesenhar(); },
      });
      cartao.append(acoes(adicionar, cheio ? razao(adicionar, `O limite é de ${MAX_TRILHAS} trilhas por cenário. Remova uma para adicionar outra.`) : null));
    }
  }
  p.append(grade);

  if (r.trilhas.length >= 2) {
    const atual = r.nao_acumulacao.length >= 2 ? r.nao_acumulacao[0] : '';
    const duas = r.trilhas.length === 2;
    const na = campo({
      rotulo: duas ? 'Quando as duas trilhas vencem no mesmo mês' : 'Quando mais de uma trilha vence no mesmo mês', tipo: 'selecao', valor: atual,
      opcoes: [
        { valor: '', texto: duas ? 'As duas valem' : 'Todas valem (somam)' },
        ...r.trilhas.map((t, k) => ({ valor: t.id, texto: `Só a trilha ${k + 1} vale (${nomeDaTrilha(r, t)})` })),
      ],
      aoMudar: (v) => amb.mudar((e) => {
        const reg = R(e);
        reg.nao_acumulacao = v === '' ? [] : [v, ...reg.trilhas.map((x) => x.id).filter((id) => id !== v)];
      }),
      ajuda: 'Só a trilha escolhida conta nesse mês; nas outras, a contagem recomeça do zero.',
    });
    amb.formulario.adicionar(`${base}.nao_acumulacao`, na);
    const subNa = subsecao('Não acumulação', criar('p', { class: 'small', id: 'regra-mesmo-mes' },
      'Por padrão, trilhas que vencem no mesmo mês somam: duas trilhas de +1 passo no mesmo eixo dão +2 passos naquele mês, na ordem em que foram cadastradas. Para que valha só uma, escolha abaixo.'), na.no);
    comAjuda(subNa.querySelector('h3'), 'acumulacao');
    p.append(subNa);
  }
  painelCota(p, amb);
  p.append(criar('p', { class: 'small muted' }, 'Os meses cumpridos da base só valem de 0 até interstício + atraso de cada trilha.'));
  // Uma só sanfona para tudo o que é avançado (como no protótipo aprovado). Abre sozinha se algum avançado estiver ligado.
  const algumLigado = Boolean(r.estagio) || r.trilhas.some((t) => t.apos_topo || typeof t.primeiro_intersticio_meses === 'number');
  const mais = criar('details', { class: 'recolhida', id: 'mais-opcoes-trilhas' });
  mais.open = algumLigado || maisAberta;
  mais.addEventListener('toggle', () => { maisAberta = mais.open; });
  const corpoMais = criar('div', { class: 'recolhida-corpo' });
  mais.append(criar('summary', {}, 'Mais opções (estágio probatório, ganho depois do topo, primeiro interstício)'), corpoMais);
  corpoMais.append(...avancadas);
  painelEstagio(corpoMais, amb);
  p.append(mais);
}

/** Lembra se o usuário abriu "Mais opções" (a tela é redesenhada a cada mudança). */
let maisAberta = false;

// ----------------------------------------------------------------------------- 4 Parcelas

export function painelParcelas(p, amb) {
  const a = amb.sel.a;
  const b = amb.sel.b;
  const base = `${amb.P()}.regras`;
  const r = amb.regras();
  const R = (e) => e.carreiras[a].cenarios[b].regras;

  p.append(faixa('info', criar('strong', {}, 'Sem efeito cascata.'), ' Uma parcela incide sobre o vencimento da tabela, nunca sobre outra parcela. A parcela fixa em reais vem da coluna "valor_parcela_fixa" da base.'));

  if (!r.parcelas.length) {
    p.append(vazio('Nenhuma parcela cadastrada', 'Parcelas percentuais são opcionais.'));
  }

  r.parcelas.forEach((parc, i) => {
    const c = `${base}.parcelas[${i}]`;
    const nome = campoModelo(amb, `${c}.nome`, {
      rotulo: 'Nome da parcela', maxlength: 60, ler: () => parc.nome, escrever: (e, v) => { R(e).parcelas[i].nome = v.trim(); },
    });
    const integra = campo({
      rotulo: 'Integra a remuneração (entra na base do 13º e do 1/3 de férias)', tipo: 'caixa', valor: parc.integra_remuneracao,
      aoMudar: (v) => amb.mudar((e) => { R(e).parcelas[i].integra_remuneracao = v; }),
    });
    const rem = botao('Remover parcela', { grava: true,
      variante: 'perigo', atributos: { 'aria-label': `Remover parcela ${parc.nome}` },
      aoClicar: () => { amb.mudar((e) => { R(e).parcelas.splice(i, 1); }); amb.redesenhar(); },
    });
    const corpo = [criar('div', { class: 'grade g2' }, nome.no, integra.no)];
    if (r.estagio || parc.so_apos_estagio) {
      const aposEstagio = campo({
        rotulo: 'Só é paga depois do estágio probatório', tipo: 'caixa', valor: Boolean(parc.so_apos_estagio),
        aoMudar: (v) => amb.mudar((e) => { if (v) R(e).parcelas[i].so_apos_estagio = true; else delete R(e).parcelas[i].so_apos_estagio; }),
      });
      amb.formulario.adicionar(`${c}.so_apos_estagio`, aposEstagio);
      corpo.push(aposEstagio.no);
    }
    if (parc.tipo === 'titulacao') {
      corpo.push(criar('h4', {}, 'Percentual por código de titulação'));
      Object.entries(parc.codigos).forEach(([cod, pct]) => {
        const cc = `${c}.codigos.${cod}`;
        const codCampo = campo({
          rotulo: `Código ${cod}`, valor: cod, maxlength: 20,
          aoMudar: (v) => {
            const novo = v.trim();
            if (CHAVES_PROIBIDAS.has(novo)) { codCampo.definirErro('Código não aceito.'); return; }
            amb.mudar((e) => {
              const antigos = R(e).parcelas[i].codigos;
              const nova = {};
              for (const [k, val] of Object.entries(antigos)) {
                if (k === cod) Object.defineProperty(nova, novo, { value: val, enumerable: true, writable: true, configurable: true });
                else Object.defineProperty(nova, k, { value: val, enumerable: true, writable: true, configurable: true });
              }
              R(e).parcelas[i].codigos = nova;
            });
            amb.redesenhar();
          },
        });
        const pctCampo = campoModelo(amb, cc, {
          rotulo: `Percentual do código ${cod} (%)`, inputmode: 'decimal', ler: () => decimalParaCampo(pct),
          escrever: (e, v) => { R(e).parcelas[i].codigos[cod] = campoParaDecimal(v); },
        });
        const tira = botao('Remover código', { grava: true,
          atributos: { 'aria-label': `Remover código ${cod}` },
          aoClicar: () => { amb.mudar((e) => { delete R(e).parcelas[i].codigos[cod]; }); amb.redesenhar(); },
        });
        corpo.push(criar('div', { class: 'grade g3 linha-codigo' }, codCampo.no, pctCampo.no, criar('div', { class: 'campo' }, tira)));
      });
      corpo.push(acoes(botao('Adicionar código', { grava: true,
        aoClicar: () => {
          amb.mudar((e) => {
            const cods = R(e).parcelas[i].codigos;
            const usados = new Set(r.parcelas.flatMap((x) => (x.tipo === 'titulacao' ? Object.keys(x.codigos) : [])));
            let n = 1;
            while (usados.has(`T${n}`) || Object.hasOwn(cods, `T${n}`)) n++;
            cods[`T${n}`] = '0';
          });
          amb.redesenhar();
        },
      })));
    } else if (parc.tipo === 'faixas_avaliacoes') {
      corpo.push(...painelAde(amb, c, parc, i));
    } else {
      corpo.push(criar('div', { class: 'grade g3' },
        campoModelo(amb, `${c}.pct_por_bloco`, {
          rotulo: 'Percentual por bloco (%)', inputmode: 'decimal', ler: () => decimalParaCampo(parc.pct_por_bloco),
          escrever: (e, v) => { R(e).parcelas[i].pct_por_bloco = campoParaDecimal(v); },
        }).no,
        campoModelo(amb, `${c}.bloco_meses`, {
          rotulo: 'Meses por bloco', inputmode: 'numeric', ler: () => String(parc.bloco_meses),
          escrever: (e, v) => { R(e).parcelas[i].bloco_meses = inteiroOuTexto(v); },
        }).no,
        campoModelo(amb, `${c}.max_blocos`, {
          rotulo: 'Máximo de blocos', inputmode: 'numeric', ler: () => String(parc.max_blocos),
          escrever: (e, v) => { R(e).parcelas[i].max_blocos = inteiroOuTexto(v); },
        }).no));
      corpo.push(criar('p', { class: 'small muted' }, 'Percentual da parcela = percentual por bloco × blocos completos de tempo de serviço (da base, mais os meses projetados), até o máximo.'));
    }
    corpo.push(camposJanela(amb, c, () => R(amb.estudo()).parcelas[i], (e) => R(e).parcelas[i], `Parcela ${i + 1}`, 'a parcela',
      'Fora da janela a parcela vale 0 (inclusive no 13º e no 1/3 de férias). Tempo de serviço e avaliações continuam contando pelo calendário.'));
    corpo.push(acoes(rem));
    p.append(subsecao(`Parcela ${i + 1}: ${parc.nome} (${{ titulacao: 'por titulação', faixas_avaliacoes: 'por faixas de avaliações' }[parc.tipo] ?? 'por tempo de serviço'})`, ...corpo));
  });

  const cheio = r.parcelas.length >= LIMITES.parcelas;
  p.append(acoes(
    botao('Adicionar parcela por titulação', { grava: true,
      desabilitado: cheio, atributos: { id: 'btn-parcela-titulacao' },
      aoClicar: () => {
        amb.mudar((e) => {
          const usados = new Set(R(e).parcelas.flatMap((x) => (x.tipo === 'titulacao' ? Object.keys(x.codigos) : [])));
          let n = 1;
          while (usados.has(`T${n}`)) n++;
          R(e).parcelas.push({ nome: `Titulação ${R(e).parcelas.length + 1}`, tipo: 'titulacao', integra_remuneracao: true, codigos: { [`T${n}`]: '0' } });
        });
        amb.redesenhar();
      },
    }),
    botao('Adicionar parcela por faixas de avaliações (ADE)', { grava: true,
      desabilitado: cheio || r.parcelas.some((x) => x.tipo === 'faixas_avaliacoes'), atributos: { id: 'btn-parcela-ade' },
      aoClicar: () => { amb.mudar((e) => { R(e).parcelas.push(parcelaAdeNova()); }); amb.redesenhar(); },
    }),
    botao('Adicionar ADE de Minas Gerais (modelo pronto)', { grava: true,
      desabilitado: cheio || r.parcelas.some((x) => x.tipo === 'faixas_avaliacoes'), atributos: { id: 'btn-parcela-ade-mg' },
      aoClicar: () => { amb.mudar((e) => { R(e).parcelas.push(parcelaAdeMg(R(e))); }); amb.redesenhar(); },
    }),
    botao('Adicionar parcela por tempo de serviço', { grava: true,
      desabilitado: cheio, atributos: { id: 'btn-parcela-tempo' },
      aoClicar: () => {
        amb.mudar((e) => { R(e).parcelas.push({ nome: `Tempo ${R(e).parcelas.length + 1}`, tipo: 'tempo', integra_remuneracao: true, pct_por_bloco: '1', bloco_meses: 60, max_blocos: 7 }); });
        amb.redesenhar();
      },
    })));
}
