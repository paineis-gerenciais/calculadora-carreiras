// Modo reunião (parte 1 da redesign): fonte maior, sem menu nem controles de edição; a barra do estudo fica, com o seletor de
// cenário, "Sair da reunião" e Exportar. O modo completo (4 telas com setas) vem na parte 2 (#493).
const ouvintes = new Set();
const raiz = () => document.documentElement;

export const emReuniao = () => raiz().classList.contains('modo-reuniao');
export function assinarReuniao(fn) { ouvintes.add(fn); return () => ouvintes.delete(fn); }

export function definirReuniao(ligada) {
  if (emReuniao() === ligada) return;
  raiz().classList.toggle('modo-reuniao', ligada);
  for (const f of [...ouvintes]) f(ligada);
}
export const alternarReuniao = () => definirReuniao(!emReuniao());
