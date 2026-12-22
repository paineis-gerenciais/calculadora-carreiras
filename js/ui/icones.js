// Ícones do redesign (v2): caminhos SVG fixos, montados com createElementNS (sem marcação de fora; compatível com a CSP).
// Os caminhos vêm do protótipo aprovado (prototypes/v2-prototipo/shell.js). Ícone é decorativo: o rótulo está sempre no texto.
const NS = 'http://www.w3.org/2000/svg';
const CAMINHOS = {
  painel: 'M3 11l9-8 9 8v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z',
  cenarios: 'M12 3l9 5-9 5-9-5z M3 13l9 5 9-5',
  analises: 'M4 20V4 M4 20h16 M8 16l4-5 3 3 5-7',
  carreiras: 'M3 8h18v12H3z M8 8V5h8v3',
  base: 'M4 6c0-1.7 3.6-3 8-3s8 1.3 8 3-3.6 3-8 3-8-1.3-8-3z M4 6v6c0 1.7 3.6 3 8 3s8-1.3 8-3V6 M4 12v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6',
  premissas: 'M5 3h14v16H7a2 2 0 0 0-2 2z M5 21V5a2 2 0 0 1 2-2',
  exportar: 'M12 3v12 M7 10l5 5 5-5 M4 21h16',
  reuniao: 'M3 4h18v12H3z M12 16v5 M8 21h8',
  calc: 'M6 3h12v18H6z M9 7h6 M9 12h.01 M12 12h.01 M15 12h.01 M9 16h.01 M12 16h.01 M15 16h.01',
  baixo: 'M6 9l6 6 6-6',
  mais: 'M5 12h.01 M12 12h.01 M19 12h.01',
  plus: 'M12 5v14 M5 12h14',
  fechar: 'M6 6l12 12 M18 6L6 18',
  ok: 'M5 12l5 5 9-11',
  alerta: 'M12 3l10 18H2z M12 10v5 M12 18h.01',
  seta: 'M5 12h14 M13 6l6 6-6 6',
  voltar: 'M19 12H5 M11 6l-6 6 6 6',
  arq: 'M6 3h9l4 4v14H6z M15 3v4h4',
  user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8z M4 21c0-4 4-6 8-6s8 2 8 6',
  info: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z M12 11v6 M12 8h.01',
  cfg: 'M4 6h16 M4 12h16 M4 18h16 M9 4v4 M15 10v4 M8 16v4',
  trava: 'M6 11V8a6 6 0 0 1 12 0v3 M5 11h14v10H5z',
  relogio: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z M12 7v5l3 2',
  sair: 'M9 21H5V3h4 M16 17l5-5-5-5 M21 12H9',
  atualiza: 'M20 12a8 8 0 1 1-3-6.2 M20 4v5h-5',
};

/** Ícone decorativo (aria-hidden). `pequeno`: 16 px. */
export function icone(nome, pequeno = false) {
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', pequeno ? 'icone icone-pequeno' : 'icone');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  const p = document.createElementNS(NS, 'path');
  p.setAttribute('d', CAMINHOS[nome] ?? CAMINHOS.info);
  svg.append(p);
  return svg;
}
