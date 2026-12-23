// Aplicativo Firebase único do navegador, compartilhado pelo Firestore (firestore.js) e pelo Authentication (autenticacao.js).
// Só app/js/dados/ importa vendor/firebase (ADR 0002, 3.6). Escolhe o ambiente como antes: fora da máquina local usa a
// configuração do projeto (se já configurada, G3); na máquina local só conecta ao emulador pedido com ?emulador=host:porta.
import { deleteApp, initializeApp } from '../../vendor/firebase/13.0.0/firebase-app.js';
import config, { PRODUCAO_CONFIGURADA } from './config.js';
import { escolherAmbiente, parametroEmuladorAuth } from './ambiente.js';

export const PROJETO_EMULADOR = 'demo-simulador-carreiras';

export class ErroAmbienteLocal extends Error {
  constructor() { super('ambiente local sem emulador'); this.name = 'ErroAmbienteLocal'; }
}
export class ErroSemConfiguracao extends Error {
  constructor() { super('projeto Firebase ainda não configurado (G3)'); this.name = 'ErroSemConfiguracao'; }
}

// Configuração do emulador: não leva chave nem identificadores do projeto de produção.
const CONFIG_EMULADOR = { apiKey: 'demo-sem-chave', projectId: PROJETO_EMULADOR, appId: '1:0:web:demo' };

let contexto = null;
const aoEncerrar = [];

/** Registra uma função chamada por `encerrarApp()` (cada módulo zera o próprio estado). */
export function registrarEncerramento(fn) { aoEncerrar.push(fn); }

/** Devolve { app, emulador: {host, porta} | null, emuladorAuth: {host, porta} | null, projeto }. Cria o app na primeira chamada. */
export function obterApp(localizacao = window.location) {
  if (contexto) return contexto;
  const ambiente = escolherAmbiente(localizacao);
  if (ambiente.tipo === 'bloqueado') throw new ErroAmbienteLocal();
  const emu = ambiente.tipo === 'emulador' ? { host: ambiente.host, porta: ambiente.porta } : null;
  if (!emu && !PRODUCAO_CONFIGURADA) throw new ErroSemConfiguracao();
  const configuracao = emu ? CONFIG_EMULADOR : config;
  contexto = {
    app: initializeApp(configuracao), emulador: emu, emuladorAuth: emu ? parametroEmuladorAuth(localizacao) : null, projeto: configuracao.projectId,
  };
  return contexto;
}

/** Encerra o app (usado nos testes). */
export async function encerrarApp() {
  const atual = contexto;
  contexto = null;
  for (const fn of aoEncerrar) await fn();
  if (atual) await deleteApp(atual.app);
}
