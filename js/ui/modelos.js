// Modelos prontos para iniciar um estudo (etapa 8, #33): JSON de estudo em `app/modelos/`, lido do próprio site (nada vai à rede externa).
// Cada modelo traz regras já cadastradas e uma base FICTÍCIA ("Dados fictícios"); as premissas aparecem na criação do estudo e nas notas do estudo.
// Funções sem DOM: testáveis em Node (a busca do arquivo é injetável).
import { lerEstudo } from '../motor/formato.js';

export const MODELOS = [
  {
    id: 'taubate-magisterio',
    titulo: 'Magistério de Taubaté (modelo)',
    arquivo: 'modelos/magisterio-taubate.json',
    nomeSugerido: 'Magistério de Taubaté (Dados fictícios)',
    resumo: 'Regras da LC 512/2023 (hora-aula por nível A a D e etapa I a VIII), jornadas de 24 h e 48 h, progressão horizontal e vertical e duas revisões gerais. A base de servidores é fictícia.',
    selo: 'a conferir',
    premissas: [
      'A tabela vale desde 01/2024 (o artigo de vigência da lei foi vetado).',
      'Jornada de 24 h e 48 h por semana e mês de 4,5 semanas (LC 180/2007): 108 e 216 horas-aula por mês. Substitutos ficam fora.',
      'Revisões gerais de 4% em 04/2024 e de 2,5% em 12/2026, sobre a hora-aula, arredondadas ao centavo a cada revisão. Nenhuma revisão de 2025 foi achada.',
      'Progressão horizontal: uma etapa a cada 24 meses, com êxito de 100%. Estágio probatório não modelado. A etapa VIII é o topo (a lei não diz o que vem depois).',
      'Progressão vertical (nível, por titulação): a lei não dá prazo nem taxa; a trilha vem com êxito de 0%.',
      'Fora do modelo: anuênio de 2% (declarado inconstitucional), progressão por tempo de serviço da LC 1/1990 e sexta-parte.',
    ],
  },
];

export const modeloPorId = (id) => MODELOS.find((m) => m.id === id) ?? null;

/**
 * Estudo do caminho "Explorar um exemplo pronto" (v2.1, CA-3): inventado do começo ao fim e já com uma proposta. Fica fora de
 * `MODELOS` porque não é modelo a conferir: não tem selo nem premissas.
 */
export const EXEMPLO = {
  id: 'tribunal-exemplo',
  arquivo: 'modelos/tribunal-exemplo.json',
  nomeSugerido: 'Tribunal Exemplo: analista judiciário (Dados fictícios)',
};

/**
 * Lê o arquivo do modelo e o valida com as mesmas regras de uma importação. Retorna `{ ok: true, texto, modelo }` ou `{ ok: false, mensagem }`.
 * `buscar` e `base` são injetáveis nos testes.
 */
export async function carregarModelo(id, { buscar = (u) => fetch(u, { cache: 'no-store' }), base = globalThis.document?.baseURI } = {}) {
  const modelo = id === EXEMPLO.id ? EXEMPLO : modeloPorId(id);
  if (!modelo) return { ok: false, mensagem: 'Modelo desconhecido.' };
  let texto;
  try {
    const r = await buscar(new URL(modelo.arquivo, base).href);
    if (!r.ok) return { ok: false, mensagem: 'Não foi possível ler o arquivo do modelo. Tente de novo.' };
    texto = await r.text();
  } catch {
    return { ok: false, mensagem: 'Não foi possível ler o arquivo do modelo. Verifique a conexão e tente de novo.' };
  }
  const lido = lerEstudo(texto);
  if (!lido.ok) return { ok: false, mensagem: 'O arquivo do modelo não passou na validação.', erros: lido.erros };
  if (lido.estudo.tipo_dados !== 'ficticio') return { ok: false, mensagem: 'O modelo precisa estar marcado como Dados fictícios.' };
  return { ok: true, texto, modelo };
}
