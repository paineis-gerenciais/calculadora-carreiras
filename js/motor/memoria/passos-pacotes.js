// Pacotes por grupo (etapa 7, #34): passos da conta escrita de cada nó (regras de população e fiscal, seção 23.6). Só na tabela de método.
import { criarFabrica } from "./fabrica.js";

const passo = criarFabrica("pacotes");
const R = (secao) => `regras-calculo-v2-populacao-fiscal, seção ${secao}`;

export const PASSOS_PACOTES = Object.freeze([
  passo("pacotes.soma", "info", "Total do nó no pacote", "Ag(nó, k, m) = Σ C(carreira, cenário do pacote, k, m) das carreiras do nó", null,
    { Ag: "total do nó", C: "custo já calculado da carreira no cenário escolhido pelo pacote", k: "componente de custo", m: "mês" }, R("10")),
  passo("pacotes.impacto", "info", "Impacto do nó", "ΔAg = Ag(pacote) − Ag(atual)", null,
    { ΔAg: "impacto do nó, em qualquer nível", atual: "cenário atual de cada carreira do nó" }, R("10")),
  passo("pacotes.participacao", "info", "Participação e contribuição ao impacto", "participação = Ag(nó) ÷ Ag(pai); contribuição = ΔAg(nó) ÷ ΔAg(pai)", null,
    { pai: "nó de cima da árvore de grupos", "n/d": "denominador zero" }, R("10")),
  passo("pacotes.custo_medio", "info", "Custo médio ponderado", "custo por servidor-mês = Σ custo dos ativos ÷ Σ servidores-mês; por beneficiário-mês = Σ custo dos inativos ÷ Σ beneficiários-mês", null,
    { "servidor-mês": "servidor esperado em um mês (quantidade esperada nos meses do período)", "n/d": "denominador zero" }, R("10")),
  passo("pacotes.protecao", "info", "Aviso de nó pequeno", "carreira ou grupo com menos de k pessoas reais, ou com inativos vindos de menos de k beneficiários, é mostrado com o total e um aviso; nada é juntado nem ocultado", null,
    { k: "mínimo de pessoas por célula do estudo", pessoas: "pessoas reais das bases de ativos e de inativos" }, R("10.1 e 23.4")),
]);
