// Tabela das telas e resolução de rota (hash "#/nome"). Sem DOM: testável em Node.
// Telas e menu da v2 (docs/design/especificacao-v2.md, seções 3 e 4). Cada tela mostra um estado vazio quando não há o que mostrar.
export const TELAS = [
  { id: 'estudos', titulo: 'Estudos', dentroDoEstudo: false,
    vazio: { titulo: 'Nenhum estudo ainda', texto: 'Crie o primeiro estudo ou importe um arquivo JSON.' } },
  { id: 'painel', titulo: 'Painel', dentroDoEstudo: true, grupo: 'Consultar', icone: 'painel',
    vazio: { titulo: 'Sem estudo aberto', texto: 'Abra um estudo para ver o resultado: custo, impacto das propostas e próximos passos.' } },
  { id: 'cenarios', titulo: 'Cenários', dentroDoEstudo: true, grupo: 'Consultar', icone: 'cenarios',
    vazio: { titulo: 'Sem estudo aberto', texto: 'Abra um estudo para comparar o cenário atual com as propostas.' } },
  { id: 'analises', titulo: 'Análises', dentroDoEstudo: true, grupo: 'Consultar', icone: 'analises',
    vazio: { titulo: 'Sem estudo aberto', texto: 'Abra um estudo para comparar carreiras e ver a evolução individual.' } },
  { id: 'carreiras', titulo: 'Carreiras', dentroDoEstudo: true, grupo: 'Cadastro', icone: 'carreiras',
    vazio: { titulo: 'Nenhuma carreira cadastrada', texto: 'Abra um estudo para cadastrar a primeira carreira.' } },
  { id: 'base', titulo: 'Base de servidores', menu: 'Base', dentroDoEstudo: true, grupo: 'Cadastro', icone: 'base',
    vazio: { titulo: 'Sem base de servidores', texto: 'Importe a planilha para projetar a base.' } },
  { id: 'premissas', titulo: 'Premissas e método', dentroDoEstudo: true, grupo: 'Método', icone: 'premissas',
    vazio: { titulo: 'Sem premissas para mostrar', texto: 'Abra um estudo e calcule a projeção para ver a memória de premissas.' } },
  { id: 'configuracoes', titulo: 'Configurações do estudo', dentroDoEstudo: true, oculta: true, icone: 'cfg',
    vazio: { titulo: 'Sem estudo aberto', texto: 'Abra um estudo para ver as configurações: logos, histórico, equipe e cópia do estudo.' } },
  { id: 'historico', titulo: 'Histórico', dentroDoEstudo: true, oculta: true, icone: 'relogio', soEditor: true,
    vazio: { titulo: 'Sem estudo aberto', texto: 'Abra um estudo para ver quem gravou o quê e quando.' } },
  { id: 'mais', titulo: 'Mais', dentroDoEstudo: false, oculta: true,
    vazio: { titulo: 'Mais opções', texto: 'Use esta página para chegar às demais telas.' } },
  // Telas da v1 que continuam acessíveis, fora do menu (a v2 as reúne em Cenários, Análises e na janela Exportar).
  { id: 'evolucao', pai: 'analises', titulo: 'Evolução individual', dentroDoEstudo: true, oculta: true,
    vazio: { titulo: 'Escolha a posição inicial', texto: 'Escolha a carreira e a posição inicial para ver a evolução.' } },
  { id: 'projecao', pai: 'cenarios', titulo: 'Projeção e propostas', dentroDoEstudo: true, oculta: true,
    vazio: { titulo: 'Falta a base de servidores', texto: 'Importe a base para calcular a projeção e comparar propostas.' } },
  { id: 'comparar', pai: 'analises', titulo: 'Comparar carreiras', dentroDoEstudo: true, oculta: true,
    vazio: { titulo: 'Escolha duas ou mais carreiras', texto: 'A comparação precisa de pelo menos duas carreiras no estudo.' } },
  { id: 'memoria', pai: 'premissas', titulo: 'Memória de Cálculo', dentroDoEstudo: true, oculta: true,
    vazio: { titulo: 'Sem Memória de Cálculo para mostrar', texto: 'Abra um estudo com base de servidores para montar o relatório da Memória de Cálculo.' } },
  { id: 'memoria-documento', pai: 'premissas', titulo: 'Memória de Cálculo: documento', dentroDoEstudo: true, oculta: true,
    vazio: { titulo: 'Sem documento para mostrar', texto: 'Abra um estudo e gere o documento na tela Memória de Cálculo.' } },
];

/** Telas do menu lateral, agrupadas (Consultar, Cadastro, Método). */
export const GRUPOS_MENU = ['Consultar', 'Cadastro', 'Método'];
export const telasDoMenu = (grupo) => TELAS.filter((t) => t.grupo === grupo);
/** Rótulo curto do menu (a tela "Base de servidores" aparece como "Base"). */
export const rotuloMenu = (tela) => tela.menu ?? tela.titulo;
/** Destinos da barra inferior do celular. "Mais" abre a página com o restante. */
export const NAV_CELULAR = ['painel', 'cenarios', 'analises', 'mais'];

export const ROTA_PADRAO = 'estudos';
const POR_ID = new Map(TELAS.map((t) => [t.id, t]));

/** "#/carreiras" -> tela de carreiras. Hash vazio -> tela padrão. Hash desconhecido -> null (a casca mostra "não encontrada"). */
export function resolverRota(hash) {
  const h = String(hash ?? '');
  if (h === '' || h === '#' || h === '#/') return POR_ID.get(ROTA_PADRAO);
  const m = /^#\/([a-z-]+)$/.exec(h);
  return (m && POR_ID.get(m[1])) || null;
}

/** Trilha de pão (texto e rota). Dentro do estudo: Estudos > Estudo > Tela. */
export function trilhaDe(tela, nomeDoEstudo = null) {
  if (!tela || tela.id === ROTA_PADRAO) return [{ texto: 'Estudos', rota: null }];
  const itens = [{ texto: 'Estudos', rota: '#/estudos' }];
  if (tela.dentroDoEstudo) itens.push({ texto: nomeDoEstudo ?? 'Nenhum estudo aberto', rota: null });
  itens.push({ texto: tela.titulo, rota: null });
  return itens;
}
