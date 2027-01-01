// Análises (v2): reúne "Comparar carreiras", "Custo médio" e "Evolução individual" em abas de um nível só segmentadas;
// a Sensibilidade (etapa 7, #18) é a quarta aba e os Pacotes (#34), a quinta. As telas de cada análise são as da v1,
// sem mudança de cálculo; a parte 2 da redesign reorganiza o conteúdo (#493).
import { esvaziar, criar } from '../dom.js';
import { avisoCarreirasPequenas, campoCarreira } from './resultado-v2.js';
import { telaComparar } from './comparar.js';
import { telaEvolucao } from './evolucao.js';
import { telaSensibilidade } from './sensibilidade.js';
import { telaPacotes } from './pacotes.js';

// Um nível só de abas (spec 5.1). O cenário vem sempre da barra do estudo: as abas não têm seletor de cenário.
const ABAS = [
  { id: 'comparar', titulo: 'Comparar carreiras', tela: (c, ctx) => telaComparar(c, ctx, { visao: 'composicao' }) },
  { id: 'medio', titulo: 'Custo médio', tela: (c, ctx) => telaComparar(c, ctx, { visao: 'medio' }) },
  { id: 'evolucao', titulo: 'Evolução individual', carreira: true, tela: (c, ctx) => telaEvolucao(c, ctx, { daBarra: true }) },
  { id: 'sensibilidade', titulo: 'Sensibilidade', tela: (c) => telaSensibilidade(c) },
  { id: 'pacotes', titulo: 'Pacotes', semAvisoNoTopo: true, tela: (c) => telaPacotes(c) },
];

const estadoAnalises = { aba: 'comparar' };
/** Define a aba que a tela Análises abre na próxima vez (ex.: link "Sensibilidade" em Cenários). */
export const abrirAbaAnalises = (id) => { if (ABAS.some((a) => a.id === id)) estadoAnalises.aba = id; };

export async function telaAnalises(container, ctx) {
  const nav = criar('div', { class: 'abas-seg', role: 'group', 'aria-label': 'Análises' });
  const carreiraNo = criar('div', { class: 'analise-carreira' });
  const corpo = criar('div', { class: 'analise-corpo' });
  const avisos = avisoCarreirasPequenas();
  container.append(nav, avisos, carreiraNo, corpo);
  let limpeza = null;
  let senha = 0;

  const abrir = async (id) => {
    const minha = ++senha;
    estadoAnalises.aba = id;
    if (typeof limpeza === 'function') { try { limpeza(); } catch { /* a análise anterior já saiu */ } }
    limpeza = null;
    esvaziar(corpo);
    esvaziar(carreiraNo);
    for (const b of nav.querySelectorAll('button[data-aba]')) {
      if (b.dataset.aba === id) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    }
    const aba = ABAS.find((a) => a.id === id);
    // Pacotes lista os grupos pequenos junto do resultado, com o nome de cada um: a faixa do topo repetiria o aviso.
    avisos.hidden = Boolean(aba.semAvisoNoTopo);
    if (aba.carreira) { const c = campoCarreira({ redesenha: false }); if (c) carreiraNo.append(c); }
    const r = await aba.tela(corpo, ctx);
    if (minha !== senha) { if (typeof r === 'function') r(); return; }
    limpeza = r;
  };

  for (const a of ABAS) {
    const b = criar('button', { type: 'button', class: 'aba-seg', 'data-aba': a.id }, a.titulo);
    b.addEventListener('click', () => abrir(a.id));
    nav.append(b);
  }
  await abrir(estadoAnalises.aba);
  return () => { senha++; if (typeof limpeza === 'function') limpeza(); };
}
