// Seleção compartilhada pelas telas do estudo: carreira e cenário ativos (o seletor único da barra do estudo), mais o
// estado da aba da tela Carreiras. Os índices valem para `estado.estudo.carreiras[a].cenarios[b]` (o cenário atual é o 0).
// Reinicia quando outro estudo é aberto. Notifica quem assina (a barra) quando a seleção muda.
import { estado } from './estado.js';

export const sel = { estudo: null, a: 0, b: 0, aba: 'estrutura', versao: 0, carga: 0 };
const ouvintes = new Set();

export function assinarSelecao(fn) { ouvintes.add(fn); return () => ouvintes.delete(fn); }
const avisar = () => { for (const f of [...ouvintes]) f(); };
/** Avisa a barra depois de mudar `sel` direto (a tela Carreiras ainda mexe nele). */
export const avisarSelecao = avisar;

/** Mantém `sel` dentro dos limites do estudo aberto (e reinicia se for outro estudo). */
export function normalizarSelecao() {
  if (!estado.estudo) return sel;
  if (sel.estudo !== estado.estudo) Object.assign(sel, { estudo: estado.estudo, a: 0, b: 0, aba: 'estrutura', versao: 0, carga: 0 });
  const cs = estado.estudo.carreiras;
  sel.a = Math.max(0, Math.min(sel.a, cs.length - 1));
  sel.b = Math.max(0, Math.min(sel.b, cs[sel.a].cenarios.length - 1));
  sel.versao = Math.max(0, Math.min(sel.versao, cs[sel.a].cenarios[sel.b].regras.versoes.length - 1));
  sel.carga = Math.max(0, Math.min(sel.carga, Math.max(0, (cs[sel.a].cargas_horarias?.length ?? 0) - 1)));
  return sel;
}

/** Escolhe carreira e cenário (índices) e avisa a barra. `aba`: aba de Carreiras a abrir (opcional). */
export function escolher(a, b, aba) {
  normalizarSelecao();
  Object.assign(sel, { a, b, versao: 0, carga: 0 });
  if (aba) sel.aba = aba;
  normalizarSelecao();
  avisar();
}

export const carreiraAtiva = () => estado.estudo.carreiras[normalizarSelecao().a];
export const cenarioAtivo = () => carreiraAtiva().cenarios[sel.b];
/** O cenário ativo é uma proposta (e não o atual)? */
export const ehProposta = () => cenarioAtivo().papel === 'proposta';
