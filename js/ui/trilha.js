// Ponto de ligação da tela Histórico com a camada de dados (trilha de auditoria, ADR 0002, 3.5). A camada de dados registra o leitor
// com `definirLeitorDeTrilha`; a tela só conhece o formato abaixo. Sem e-mail em nenhum campo: quem gravou aparece pelo `rotulo`.
//
//   lerTrilha(estudoId) -> { ok: true, entradas: [{ em: Date, acao, rotulo: string|null, revisao: number|null, impressao: string|null, impressaoV1?: string|null, campos?: string[]|null }] }
//                       |  { ok: false, mensagem }
/** Leitor padrão: `listarTrilha` da camada de dados (só Editor; últimas 50 entradas). Sem rótulo (membro removido), mostra o início do uid. */
async function leitorDoBanco(estudoId) {
  const { listarTrilha } = await import('../dados/firestore.js');
  const { entradas } = await listarTrilha({ estudoId });
  return {
    ok: true,
    entradas: entradas.map((e) => ({
      em: e.em, acao: e.acao, campos: Array.isArray(e.campos) ? e.campos : null, revisao: e.revisao ?? null, impressao: e.impressao_digital ?? null, impressaoV1: e.impressao_digital_v1 ?? null,
      rotulo: e.rotulo ?? (e.uid ? `Conta ${String(e.uid).slice(0, 6)}…` : null),
    })),
  };
}
let leitor = leitorDoBanco;

export function definirLeitorDeTrilha(fn) { leitor = fn; }
export async function lerTrilha(estudoId) {
  try { return await leitor(estudoId); } catch { return { ok: false, mensagem: 'Não foi possível ler o Histórico agora. Tente de novo.' }; }
}

/** Texto de cada ação da trilha, em linguagem simples. Ação desconhecida aparece como "Alterou o estudo", nunca como código. */
export const TEXTO_ACAO = {
  criar: 'Criou o estudo',
  salvar: 'Salvou alterações',
  importar_base: 'Importou a base de servidores',
  importar_inativos: 'Importou a base de inativos',
  migrar_v1_v2: 'Passou o estudo da v1 para a v2',
  excluir: 'Excluiu o estudo',
};
export const textoDaAcao = (acao) => TEXTO_ACAO[acao] ?? 'Alterou o estudo';

/** Nome simples de cada campo de alto nível do estudo (sem valores). Campo desconhecido vira "outros dados do estudo", nunca o código. */
export const TEXTO_CAMPO = {
  nome: 'nome do estudo', notas: 'notas', mes_posicao: 'mês de referência', exercicios: 'número de exercícios', revisoes_gerais: 'revisões gerais',
  encargos_patronais: 'encargos patronais', encargos_incidem: 'incidência dos encargos', taxa_saida_anual: 'taxa de saída', tolerancia_conferencia: 'tolerância de conferência',
  decimo_terceiro: '13º salário', ferias_terco: '1/3 de férias', fixa_integra_remuneracao: 'parcela fixa', protecao: 'proteção de grupos pequenos',
  lrf: 'limite da LRF', sensibilidade: 'sensibilidade', pacotes: 'pacotes', grupos: 'grupos', logos: 'logos', calendario: 'calendário', inativos: 'inativos',
  tipo_dados: 'tipo de dados',
};
const TEXTO_CARREIRA = { nome: 'nome', cenarios: 'cenários', base: 'base de servidores', base_inativos: 'base de inativos', id: 'identificação' };
/** Tradução de um caminho ("lrf", "carreiras[1].cenarios", "carreiras") para linguagem simples. */
export function textoDoCampo(caminho) {
  const c = /^carreiras\[(\d+)\](?:\.([a-z_0-9]+))?$/.exec(String(caminho));
  if (c) return c[2] ? `${TEXTO_CARREIRA[c[2]] ?? 'dados'} da carreira ${Number(c[1]) + 1}` : `carreira ${Number(c[1]) + 1}`;
  if (caminho === 'carreiras') return 'lista de carreiras';
  return TEXTO_CAMPO[caminho] ?? 'outros dados do estudo';
}
/** Frase do que mudou, ou null quando a entrada não traz campos (entradas antigas, criação, exclusão). */
export function textoDosCampos(campos) {
  if (!Array.isArray(campos)) return null;
  if (!campos.length) return null;
  const itens = [...new Set(campos.map(textoDoCampo))];
  return `Mudou: ${itens.join('; ')}.`;
}
