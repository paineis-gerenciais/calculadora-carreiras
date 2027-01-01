// Estágio probatório (#11), dentro da seção "3. Trilhas" da tela Carreiras: duração, atraso, efeito ao concluir e o modo de cada
// trilha durante o estágio (livre, adia ou inicia depois). Ligado por uma caixa; desligado = como na v1. Os erros vêm do motor
// (ESTAGIO_INVALIDO) e aparecem no campo.
import { comAjuda } from '../ajuda.js';
import { campo } from '../componentes.js';
import { criar } from '../dom.js';
import { campoParaDecimal, decimalParaCampo } from '../formatar.js';
import { estagioNovo, sincronizarEstagio } from '../modelo.js';
import { campoModelo, inteiroOuTexto } from './campos-modelo.js';

const MODOS = [
  { valor: 'livre', texto: 'Livre: o estágio não afeta a trilha' },
  { valor: 'adia', texto: 'Adia: conta o tempo, mas o efeito só vale quando o estágio conclui' },
  { valor: 'inicia_apos', texto: 'Inicia depois: a contagem só começa quando o estágio conclui' },
];

/** Nome da trilha na tela: "Progressão (eixo Grau)"; a segunda trilha do mesmo eixo vira "Progressão 2 (eixo Grau)" e assim por diante. */
export function nomeDaTrilha(regras, t) {
  const eixo = regras.eixos[t.eixo - 1]?.nome ?? `eixo ${t.eixo}`;
  const k = regras.trilhas.filter((x) => x.eixo === t.eixo).findIndex((x) => x === t || x.id === t.id);
  const tipo = t.eixo === 2 ? 'Progressão' : 'Promoção';
  return `${tipo}${k > 0 ? ` ${k + 1}` : ''} (eixo ${eixo})`;
}

export function painelEstagio(p, amb) {
  const a = amb.sel.a;
  const b = amb.sel.b;
  const R = (e) => e.carreiras[a].cenarios[b].regras;
  const r = amb.regras();
  const est = r.estagio ?? null;
  const base = `${amb.P()}.regras.estagio`;

  // Cartão como os das trilhas (título de nível 4 e interruptor), dentro de "Mais opções".
  const det = criar('div', { class: 'trilha-cad trilha-estagio', id: 'bloco-estagio', 'data-ligada': String(Boolean(est)) });
  const corpo = det;
  corpo.append(comAjuda(criar('h4', {}, 'Estágio probatório'), 'estagio'));

  const liga = campo({
    rotulo: 'A carreira tem estágio probatório', tipo: 'caixa', valor: Boolean(est),
    ajuda: 'Duração em meses, efeito ao concluir (ex.: +1 grau) e o que acontece com cada trilha durante o estágio.', classe: 'interruptor',
    aoMudar: (v) => {
      amb.mudar((e) => {
        const reg = R(e);
        if (v) reg.estagio = estagioNovo(reg);
        else {
          delete reg.estagio;
          for (const parc of reg.parcelas) delete parc.so_apos_estagio;
        }
      });
      amb.redesenhar();
    },
  });
  corpo.append(liga.no);
  if (!est) { p.append(det); return; }

  corpo.append(criar('div', { class: 'grade g3' },
    campoModelo(amb, `${base}.duracao_meses`, {
      rotulo: 'Duração do estágio (meses)', inputmode: 'numeric', ler: () => String(est.duracao_meses),
      escrever: (e, v) => { R(e).estagio.duracao_meses = inteiroOuTexto(v); },
    }).no,
    campoModelo(amb, `${base}.atraso_efeito_meses`, {
      rotulo: 'Atraso do efeito do estágio (meses)', inputmode: 'numeric', ler: () => String(est.atraso_efeito_meses),
      escrever: (e, v) => { R(e).estagio.atraso_efeito_meses = inteiroOuTexto(v); },
      ajuda: '0 = o efeito vale no mês seguinte ao fim do estágio.',
    }).no));

  const eixoSel = campo({
    rotulo: 'Efeito ao concluir: eixo que muda', tipo: 'selecao', valor: String(est.efeito.eixo ?? 2),
    opcoes: [1, 2].map((n) => ({ valor: String(n), texto: `${n}: ${r.eixos[n - 1].nome}` })),
    aoMudar: (v) => amb.mudar((e) => { R(e).estagio.efeito.eixo = Number(v); }),
  });
  amb.formulario.adicionar(`${base}.efeito.eixo`, eixoSel);
  const regra = campo({
    rotulo: 'Posição no outro eixo ao mudar', tipo: 'selecao', valor: est.efeito.regra_posicao_outro_eixo,
    opcoes: [{ valor: 'manter', texto: 'Mantém a mesma posição' }, { valor: 'primeiro_maior', texto: 'Primeira posição com valor maior' }],
    aoMudar: (v) => amb.mudar((e) => { R(e).estagio.efeito.regra_posicao_outro_eixo = v; }),
  });
  amb.formulario.adicionar(`${base}.efeito.regra_posicao_outro_eixo`, regra);
  corpo.append(criar('div', { class: 'grade g2' }, eixoSel.no,
    campoModelo(amb, `${base}.efeito.passos`, {
      rotulo: 'Efeito ao concluir: passos', inputmode: 'numeric', ler: () => String(est.efeito.passos),
      escrever: (e, v) => { R(e).estagio.efeito.passos = inteiroOuTexto(v); },
      ajuda: '0 = o estágio só bloqueia trilhas, sem mudar de posição.',
    }).no,
    campoModelo(amb, `${base}.efeito.taxa_exito`, {
      rotulo: 'Efeito ao concluir: taxa de êxito (%)', inputmode: 'decimal', ler: () => decimalParaCampo(est.efeito.taxa_exito),
      escrever: (e, v) => { R(e).estagio.efeito.taxa_exito = campoParaDecimal(v); },
    }).no, regra.no));

  if (r.trilhas.length) {
    const grade = criar('div', { class: 'grade' });
    r.trilhas.forEach((t) => {
      const i = est.trilhas.findIndex((x) => x.trilha === t.id);
      const atual = i >= 0 ? est.trilhas[i].modo : 'livre';
      const sel = campo({
        rotulo: `${nomeDaTrilha(r, t)} durante o estágio`, tipo: 'selecao', valor: atual, opcoes: MODOS,
        aoMudar: (v) => amb.mudar((e) => {
          const reg = sincronizarEstagio(R(e));
          const k = reg.estagio.trilhas.findIndex((x) => x.trilha === t.id);
          reg.estagio.trilhas[k].modo = v;
        }),
      });
      amb.formulario.adicionar(`${base}.trilhas[${i}].modo`, sel);
      grade.append(sel.no);
    });
    corpo.append(grade);
  } else {
    corpo.append(criar('p', { class: 'small muted' }, 'Ligue as trilhas acima para escolher como cada uma se comporta durante o estágio.'));
  }
  corpo.append(criar('p', { class: 'small muted' }, 'Na planilha da base, a coluna meses_estagio_cumpridos diz quantos meses cada grupo já cumpriu; vazia = estágio já concluído.'));
  p.append(det);
}
