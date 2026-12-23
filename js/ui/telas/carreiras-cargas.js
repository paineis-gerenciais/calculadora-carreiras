// Cadastro das cargas horárias, da unidade do valor (mensal ou hora-aula) e das horas-aula por mês de cada carga (#14 e #27).
// Parte da seção "1. Estrutura" da tela Carreiras. Sem cargas, a carreira é como na v1 (uma tabela só). As mensagens de erro
// vêm do motor (CARGA_HORARIA_INVALIDA, VALOR_DUPLICADO, UNIDADE_INVALIDA) e aparecem no campo.
import { LIMITES } from '../../motor/constantes.js';
import { campo, subsecao } from '../componentes.js';
import { criar, esvaziar } from '../dom.js';
import { campoParaDecimal, decimalParaCampo } from '../formatar.js';
import { cargasDaCarreira, definirCargas, horasAulaDaCarga } from '../modelo.js';
import { campoModelo } from './campos-modelo.js';

/** "30, 40" -> { ok: true, cargas: [30, 40] } | { ok: false, mensagem }. Vazio = sem cargas. */
export function lerCargas(texto) {
  const partes = String(texto).split(/[\s,;]+/).filter((t) => t !== '');
  const cargas = [];
  for (const t of partes) {
    if (!/^\d{1,3}$/.test(t)) return { ok: false, mensagem: `"${t.slice(0, 12)}" não é uma carga válida. Use números inteiros de horas por semana, separados por vírgula (ex.: 30, 40).` };
    cargas.push(Number(t));
  }
  return { ok: true, cargas };
}

export function painelCargas(p, amb) {
  const a = amb.sel.a;
  const base = `carreiras[${a}]`;
  const unidadeNo = criar('div');
  const cargasAtuais = () => cargasDaCarreira(amb.carreira());

  const campoCargas = campo({
    rotulo: 'Cargas horárias (horas por semana)', valor: cargasAtuais().join(', '), classe: 'campo-curto', inputmode: 'numeric',
    ajuda: `Só se a carreira tem uma tabela para cada carga (ex.: 30, 40). Até ${LIMITES.cargasPorCarreira} cargas. Vazio = uma tabela só, como antes.`,
    aoMudar: (v) => {
      const r = lerCargas(v);
      if (!r.ok) { campoCargas.definirErro(r.mensagem); return; }
      campoCargas.definirErro(null);
      if (r.cargas.join(',') === cargasAtuais().join(',')) return;
      amb.mudar((e) => { definirCargas(e.carreiras[a], r.cargas); });
      desenharUnidade();
    },
  });
  amb.formulario.adicionar(`${base}.cargas_horarias`, campoCargas);
  for (let i = 0; i < LIMITES.cargasPorCarreira + 1; i++) amb.formulario.adicionar(`${base}.cargas_horarias[${i}]`, campoCargas);

  function desenharUnidade() {
    esvaziar(unidadeNo);
    const car = amb.carreira();
    const cargas = cargasAtuais();
    if (!cargas.length) {
      unidadeNo.append(criar('p', { class: 'small muted' }, 'Para pagar por hora-aula, cadastre antes as cargas horárias.'));
      return;
    }
    const unidade = campo({
      rotulo: 'Unidade do valor da tabela', tipo: 'selecao', valor: car.unidade_valor ?? 'mensal', classe: 'campo-curto',
      opcoes: [{ valor: 'mensal', texto: 'Valor mensal' }, { valor: 'hora_aula', texto: 'Valor por hora-aula (converte para o mês)' }],
      aoMudar: (v) => {
        amb.mudar((e) => {
          const c = e.carreiras[a];
          if (v === 'hora_aula') {
            c.unidade_valor = 'hora_aula';
            c.horas_aula_mes = cargasDaCarreira(c).map((h) => ({ carga_horaria: h, horas: horasAulaDaCarga(c, h) }));
          } else {
            delete c.unidade_valor;
            delete c.horas_aula_mes;
          }
        });
        desenharUnidade();
      },
    });
    amb.formulario.adicionar(`${base}.unidade_valor`, unidade);
    unidadeNo.append(criar('div', { class: 'grade g2' }, unidade.no));
    if (car.unidade_valor === 'hora_aula') {
      const grade = criar('div', { class: 'grade g3' });
      cargas.forEach((h, k) => {
        grade.append(campoModelo(amb, `${base}.horas_aula_mes[${k}].horas`, {
          rotulo: `Horas-aula por mês, carga de ${h} h`, inputmode: 'decimal',
          ler: () => decimalParaCampo(horasAulaDaCarga(amb.carreira(), h)),
          escrever: (e, v) => {
            const item = e.carreiras[a].horas_aula_mes.find((x) => x.carga_horaria === h);
            if (item) item.horas = campoParaDecimal(v);
          },
          ajuda: k === 0 ? 'Quantas horas-aula a carga rende por mês (a conversão é parâmetro do estudo). Até 400, com até 2 casas.' : null,
        }).no);
      });
      unidadeNo.append(grade);
    }
    amb.aplicarErros?.();
  }
  desenharUnidade();
  p.append(subsecao('Cargas horárias e unidade do valor', criar('div', { class: 'grade g2' }, campoCargas.no), unidadeNo));
}
