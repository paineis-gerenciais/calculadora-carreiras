// Gráficos na tela com Chart.js (especificação, seção 3; visão geral, seção 6.4). Sempre sobre fundo claro, sem animação,
// com legenda no próprio canvas (sem plugin HTML), `role="img"` com descrição textual e a tabela equivalente ao lado
// (quem chama). Cor nunca é o único sinal: cada série tem marcador, traço ou hachura próprios (tokens.md, seção 1.3).
import { COR_COMPONENTE, estiloDoCenario } from '../exportacao/graficos.js';
import { carregarChart } from '../externos/chart.js';
import { criar, esvaziar } from './dom.js';

const cor = (nome) => getComputedStyle(document.documentElement).getPropertyValue(nome).trim();

export { COR_COMPONENTE, estiloDoCenario };

function hachura(corBase, ctx, tam = 8) {
  const c = document.createElement('canvas');
  c.width = tam; c.height = tam;
  const g = c.getContext('2d');
  const k = tam / 8;
  g.fillStyle = corBase; g.fillRect(0, 0, tam, tam);
  g.strokeStyle = '#ffffff'; g.lineWidth = 2 * k;
  g.beginPath(); g.moveTo(0, tam); g.lineTo(tam, 0); g.moveTo(-2 * k, 2 * k); g.lineTo(2 * k, -2 * k); g.moveTo(6 * k, 10 * k); g.lineTo(10 * k, 6 * k); g.stroke();
  return ctx.createPattern(c, 'repeat');
}

const fmtNum = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 });
const fmtNum1 = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const FAMILIA = '"Public Sans", Arial, sans-serif';

const pluginRotulos = {
  id: 'rotulosDeDegrau',
  afterDatasetsDraw(chart, _args, opcoes) {
    const rotulos = opcoes?.rotulos;
    if (!rotulos) return;
    const { ctx } = chart;
    const meta = chart.getDatasetMeta(0);
    ctx.save();
    ctx.font = `600 ${opcoes.tamanho ?? 12}px ${FAMILIA}`;
    ctx.fillStyle = cor('--ink');
    rotulos.forEach((r, i) => {
      if (!r) return;
      const p = meta.data[i];
      ctx.textAlign = i === 0 ? 'left' : 'center'; // o primeiro rótulo nasce no ponto e vai para a direita: não cobre o eixo Y (B2)
      if (p) ctx.fillText(r, p.x + (i === 0 ? 3 : 0), p.y - Math.round((opcoes.tamanho ?? 12) * 0.67));
    });
    ctx.restore();
  },
};

/** Rótulo do valor final das linhas marcadas com `rotuloFinal` (ex.: acumulado do impacto), na cor `ink`, à esquerda do último ponto. */
const pluginRotuloFinal = {
  id: 'rotuloFinal',
  afterDatasetsDraw(chart, _args, opcoes) {
    if (!opcoes?.fmt) return;
    const { ctx } = chart;
    chart.data.datasets.forEach((d, i) => {
      if (!d.rotuloFinal) return;
      let ultimo = d.data.length - 1;
      while (ultimo >= 0 && d.data[ultimo] === null) ultimo--;
      const p = chart.getDatasetMeta(i).data[ultimo];
      if (!p) return;
      const abaixo = d.data[ultimo] < 0;
      ctx.save();
      ctx.font = `700 ${opcoes.tamanho}px ${FAMILIA}`;
      ctx.fillStyle = cor('--ink');
      ctx.textAlign = 'right';
      ctx.textBaseline = abaixo ? 'top' : 'bottom';
      ctx.fillText(opcoes.fmt(d.data[ultimo]), p.x - opcoes.tamanho * 0.6, p.y + (abaixo ? 1 : -1) * opcoes.tamanho * 0.7);
      ctx.restore();
    });
  },
};

/** Fundo branco (a imagem do slide nunca é transparente). */
const pluginFundo = {
  id: 'fundoBranco',
  beforeDraw(chart) {
    const { ctx, width, height } = chart;
    ctx.save();
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    ctx.restore();
  },
};

/**
 * Marca de vigência (linha vertical tracejada) sobre a categoria do exercício em que a vigência começa, na tela e no slide.
 * O texto ("vigência jul/2027", com o mês exato) fica na faixa livre acima da área do gráfico, nunca sobre as linhas nem
 * sobre os rótulos diretos, que ficam dentro da área.
 */
const pluginMarcas = {
  id: 'marcasDeVigencia',
  afterDatasetsDraw(chart, _args, opcoes) {
    const marcas = opcoes?.marcas ?? [];
    const { ctx, chartArea, scales } = chart;
    for (const m of marcas) {
      const x = scales.x.getPixelForValue(m.categoria);
      ctx.save();
      ctx.strokeStyle = cor('--ink-soft'); ctx.lineWidth = opcoes.espessura; ctx.setLineDash([opcoes.espessura * 3, opcoes.espessura * 2]);
      ctx.beginPath(); ctx.moveTo(x, chartArea.top - 2); ctx.lineTo(x, chartArea.bottom); ctx.stroke();
      ctx.setLineDash([]);
      ctx.font = `400 ${opcoes.tamanho}px ${FAMILIA}`; ctx.fillStyle = cor('--ink-soft'); ctx.textBaseline = 'bottom';
      const largura = ctx.measureText(m.texto).width;
      const cabeDireita = x + 6 + largura <= chart.width;
      ctx.textAlign = cabeDireita ? 'left' : 'right';
      const xTexto = cabeDireita ? Math.max(x + 6, chartArea.left + 2) : Math.min(x - 6, chart.width - 2);
      ctx.fillText(m.texto, xTexto, chartArea.top - 4);
      ctx.restore();
    }
  },
};

/** Corta o nome com reticências para caber numa linha curta de rótulo. */
export function nomeCurto(nome, maximo) {
  const t = String(nome);
  return t.length <= maximo ? t : `${t.slice(0, Math.max(1, maximo - 1)).trimEnd()}…`;
}

/**
 * Rótulo direto no último ponto de cada série marcada com `rotuloDireto` (nome cortado e valor, numa linha, na cor `ink`),
 * à esquerda do ponto. A série mais alta no fim vai acima; as outras abaixo, afastadas para não se sobreporem (S4, M1, D3).
 * Fica sempre dentro da área do gráfico. Se algum rótulo não couber entre o eixo Y e o ponto (tela estreita), nenhum é
 * desenhado: a legenda identifica as séries.
 */
const pluginRotuloDireto = {
  id: 'rotuloDireto',
  afterDatasetsDraw(chart, _args, opcoes) {
    if (!opcoes?.fmt) return;
    const { ctx, chartArea } = chart;
    const t = opcoes.tamanho;
    const maxNome = chartArea.right - chartArea.left < 420 ? 10 : 16;
    const itens = [];
    chart.data.datasets.forEach((d, i) => {
      if (!d.rotuloDireto) return;
      let ultimo = d.data.length - 1;
      while (ultimo >= 0 && d.data[ultimo] === null) ultimo--;
      const p = chart.getDatasetMeta(i).data[ultimo];
      const antes = ultimo > 0 ? chart.getDatasetMeta(i).data[ultimo - 1] : null;
      if (p) itens.push({ p, sobe: antes ? antes.y > p.y : true, texto: `${nomeCurto(d.label, maxNome)}: ${opcoes.fmt(d.data[ultimo])}` });
    });
    itens.sort((a, b) => a.p.y - b.p.y);
    ctx.save();
    ctx.font = `700 ${t}px ${FAMILIA}`;
    ctx.fillStyle = cor('--ink');
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    const cabem = itens.every((it) => ctx.measureText(it.texto).width + t <= it.p.x + t * 0.4 - chartArea.left);
    if (cabem) {
      const passo = t * 1.3;
      const topo = chartArea.top + t * 0.7;
      const fundo = chartArea.bottom - t * 0.7;
      // série que sobe até o fim: rótulo acima (a linha fica abaixo à esquerda); que desce ou fica reta: abaixo
      const ys = itens.map((it) => Math.max(it.p.y + (it.sobe ? -1 : 1) * passo, topo));
      for (let k = 1; k < ys.length; k++) ys[k] = Math.max(ys[k], ys[k - 1] + passo);
      for (let k = ys.length - 1; k >= 0; k--) {
        if (ys[k] > fundo - (ys.length - 1 - k) * passo) ys[k] = fundo - (ys.length - 1 - k) * passo; // sobra embaixo: sobe o conjunto
      }
      itens.forEach((it, k) => ctx.fillText(it.texto, it.p.x + t * 0.4, ys[k]));
    }
    ctx.restore();
  },
};

/**
 * Valor de cada barra das séries marcadas com `rotuloValor` (S5, M2): no meio da barra, com halo branco para ler sobre
 * a hachura; acima da barra se ela for baixa demais. Dentro da barra, não encosta na linha do acumulado.
 */
const pluginRotuloValor = {
  id: 'rotuloValor',
  afterDatasetsDraw(chart, _args, opcoes) {
    if (!opcoes?.fmt) return;
    const { ctx } = chart;
    const t = opcoes.tamanho;
    ctx.save();
    ctx.font = `700 ${t}px ${FAMILIA}`;
    ctx.textAlign = 'center';
    ctx.lineJoin = 'round';
    if ('wordSpacing' in ctx) ctx.wordSpacing = `${(t * 0.2).toFixed(1)}px`; // N3: o halo não pode engolir o espaço de "R$ 0,2 mi"
    chart.data.datasets.forEach((d, i) => {
      if (!d.rotuloValor) return;
      chart.getDatasetMeta(i).data.forEach((barra, j) => {
        const v = d.data[j];
        if (v === null || v === undefined) return;
        const altura = Math.abs(barra.base - barra.y);
        const dentro = altura >= t * 2;
        ctx.textBaseline = 'middle';
        const y = dentro ? (barra.y + barra.base) / 2 : barra.y + (v < 0 ? 1 : -1) * t;
        const texto = opcoes.fmt(v, true);
        ctx.strokeStyle = '#ffffff'; ctx.lineWidth = t * 0.1; ctx.strokeText(texto, barra.x, y);
        ctx.fillStyle = cor('--ink'); ctx.fillText(texto, barra.x, y);
      });
    });
    ctx.restore();
  },
};

/**
 * Configuração do Chart.js para a especificação. `png`: desenho fora da tela para o slide (fonte em px do canvas, traços
 * mais grossos, sem resposta a redimensionamento, fundo branco e marca de vigência).
 */
function montarConfig(spec, ctx2d, { png = false, fonte = 12, escala = 1, larguraPx = 0 } = {}) {
  const divisor = spec.divisor ?? 1;
  const fmt = (v, rotulo = false) => `${spec.prefixo ?? ''}${(rotulo && spec.sufixo === ' mi' ? fmtNum1 : fmtNum).format(v)}${spec.sufixo ?? ''}`; // rótulos em milhões: sempre 1 casa (R$ 4,0 mi)
  const empilhado = spec.tipo === 'barras_empilhadas';
  const datasets = spec.series.map((s, i) => {
    const e = s.estilo ?? estiloDoCenario(i);
    const c = s.cor ? cor(s.cor) : cor(e.cor);
    const ehBarra = (s.tipo ?? (spec.tipo.startsWith('barras') ? 'bar' : 'line')) === 'bar';
    const base = { label: s.nome, rotuloDireto: Boolean(s.rotuloDireto), rotuloValor: Boolean(s.rotuloValor), data: s.valores.map((v) => (v === null ? null : v / divisor)), yAxisID: s.eixo ?? 'y' };
    if (ehBarra) {
      return { ...base, type: 'bar', pointStyle: 'rect', backgroundColor: s.padrao ? hachura(c, ctx2d, 8 * escala) : c, borderColor: c, borderWidth: escala, stack: empilhado ? 's' : undefined };
    }
    return {
      ...base, rotuloFinal: Boolean(s.rotuloFinal), type: 'line', borderColor: c, backgroundColor: c, borderWidth: 3 * escala, borderDash: e.tracejado.map((d) => d * escala), pointStyle: e.marcador,
      pointRadius: (spec.tipo === 'degraus' && spec.categorias.length > 24 ? 0 : spec.categorias.length > 24 ? 2 : 5.5) * escala, pointHoverRadius: 7 * escala, stepped: spec.tipo === 'degraus' ? 'after' : false, tension: 0, spanGaps: false,
    };
  });
  const ink = cor('--ink-soft');
  const grade = cor('--border');
  // no slide, o texto de 14 pt é grande: poucos rótulos no eixo x, para não se sobreporem
  const maiorRotulo = Math.max(...spec.categorias.map((c) => String(c).length));
  const limiteDeRotulos = png ? Math.max(3, Math.floor(larguraPx / (maiorRotulo * fonte * 0.62 + fonte * 1.5))) : 14;
  const fnt = png ? { family: FAMILIA, size: fonte } : undefined; // no slide, todo texto do gráfico tem 14 pt
  const escalas = {
    x: { stacked: empilhado, offset: true, ticks: { color: ink, maxRotation: 0, autoSkip: true, maxTicksLimit: limiteDeRotulos, font: fnt }, grid: { color: grade, lineWidth: escala } },
    y: {
      stacked: empilhado, beginAtZero: spec.comecaEmZero ?? spec.tipo.startsWith('barras'),
      title: { display: Boolean(spec.tituloEixo), text: spec.tituloEixo, color: ink, font: fnt, padding: { top: Math.round(fonte * 0.5), bottom: Math.round(fonte * 0.5) } },
      ticks: { color: ink, callback: (v) => fmt(v), font: fnt }, grid: { color: grade, lineWidth: escala },
    },
  };
  const temY2 = spec.series.some((s) => s.eixo === 'y2');
  if (temY2) escalas.y2 = { position: 'right', ticks: { color: ink, callback: (v) => fmt(v), font: fnt }, grid: { drawOnChartArea: false } };
  const plugins = [pluginRotuloFinal, pluginRotuloDireto, pluginRotuloValor, pluginMarcas, ...(spec.rotulosDegrau ? [pluginRotulos] : [])];
  const opcPlugins = {
    legend: {
      position: 'bottom',
      labels: {
        usePointStyle: true, color: cor('--ink'), font: png ? { family: FAMILIA, size: fonte } : { size: 13 },
        // N2: em tela estreita, o nome longo da série é cortado com reticências para a legenda não sair do quadro
        generateLabels: png ? undefined : (chart) => {
          const itens = chart.constructor.defaults.plugins.legend.labels.generateLabels(chart);
          const maximo = Math.max(12, Math.floor((chart.width - 56) / 7.2));
          return itens.map((it) => ({ ...it, text: nomeCurto(it.text, maximo) }));
        },
        ...(png ? { boxWidth: fonte * 0.8, boxHeight: fonte * 0.8, padding: fonte } : {}),
      },
    },
    tooltip: { callbacks: { label: (c) => `${c.dataset.label}: ${fmt(c.parsed.y)}` }, enabled: !png },
    rotuloFinal: { fmt: (v) => fmt(v, true), tamanho: png ? fonte : 13 },
    rotulosDeDegrau: { rotulos: spec.rotulosDegrau ?? null, tamanho: png ? fonte : 13 },
    rotuloDireto: { fmt: (v) => fmt(v, true), tamanho: png ? fonte : 13 },
    rotuloValor: { fmt, tamanho: png ? fonte : 13 },
    marcasDeVigencia: { marcas: spec.marcas ?? [], tamanho: png ? fonte : 13, espessura: 2 * escala },
  };
  if (png) plugins.push(pluginFundo);
  return {
    type: spec.tipo.startsWith('barras') ? 'bar' : 'line',
    data: { labels: spec.categorias, datasets },
    plugins,
    options: {
      responsive: !png, maintainAspectRatio: false, animation: false, ...(png ? { devicePixelRatio: 1, font: { family: FAMILIA, size: fonte } } : {}),
      layout: { padding: { top: Math.round((png ? fonte : 13) * 1.6) } },
      interaction: { mode: 'index', intersect: false },
      plugins: opcPlugins,
      scales: escalas,
    },
  };
}

/**
 * Desenha um gráfico no `container`. `spec`: ver exportacao/graficos.js (especificação neutra). Devolve { destruir }.
 */
export async function desenharGrafico(container, spec) {
  const caixa = criar('div', { class: 'grafico-caixa' });
  const canvas = criar('canvas', { role: 'img', 'aria-label': spec.textoAlternativo });
  caixa.append(canvas);
  container.append(caixa);
  let Chart;
  try {
    Chart = await carregarChart();
  } catch {
    esvaziar(caixa);
    caixa.append(criar('p', { class: 'small muted' }, 'Não foi possível carregar o gráfico. Use a tabela ao lado: ela traz os mesmos números.'));
    return { destruir() {} };
  }
  const ctx2d = canvas.getContext('2d');
  const grafico = new Chart(ctx2d, montarConfig(spec, ctx2d));
  return { destruir() { grafico.destroy(); } };
}

/**
 * Desenha a mesma especificação num canvas fora da tela e devolve um PNG como `data:` (para o PowerPoint). Fundo branco,
 * sem animação, texto de 14 pt na escala do slide (`larguraPol` de largura) e fonte Public Sans.
 */
export async function gerarPngDoGrafico(spec, { largura = 2400, altura = 856, larguraPol = 12.33 } = {}) {
  const Chart = await carregarChart();
  const pxPorPol = largura / larguraPol;
  const fonte = Math.round((14 / 72) * pxPorPol);
  const escala = Math.max(1, Math.round(pxPorPol / 65));
  if (document.fonts?.load) {
    await Promise.allSettled(['400', '600', '700'].map((p) => document.fonts.load(`${p} ${fonte}px "Public Sans"`)));
  }
  const canvas = document.createElement('canvas');
  canvas.width = largura;
  canvas.height = altura;
  const ctx2d = canvas.getContext('2d');
  const grafico = new Chart(ctx2d, montarConfig(spec, ctx2d, { png: true, fonte, escala, larguraPx: largura * 0.85 }));
  grafico.update('none');
  const url = canvas.toDataURL('image/png');
  grafico.destroy();
  return url;
}
