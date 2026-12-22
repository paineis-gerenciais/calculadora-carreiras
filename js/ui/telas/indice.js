// Telas do MVP por id de rota (ver ui/rotas.js).
import { telaBase } from './base.js';
import { telaCarreiras } from './carreiras.js';
import { telaConfiguracoes } from './configuracoes.js';
import { telaComparar } from './comparar.js';
import { telaEstudos } from './estudos.js';
import { telaHistorico } from './historico.js';
import { telaEvolucao } from './evolucao.js';
import { telaAnalises } from './analises.js';
import { telaCenarios } from './cenarios.js';
import { telaMais } from './mais.js';
import { telaPainel } from './painel.js';
import { telaMemoria } from './memoria.js';
import { telaMemoriaDocumento } from './memoria-documento.js';
import { telaPremissas } from './premissas.js';
import { telaProjecao } from './projecao.js';

export const telas = {
  estudos: telaEstudos,
  carreiras: telaCarreiras,
  base: telaBase,
  evolucao: telaEvolucao,
  projecao: telaProjecao,
  comparar: telaComparar,
  premissas: telaPremissas,
  memoria: telaMemoria,
  'memoria-documento': telaMemoriaDocumento,
  painel: telaPainel,
  cenarios: telaCenarios,
  analises: telaAnalises,
  configuracoes: telaConfiguracoes,
  historico: telaHistorico,
  mais: telaMais,
};
