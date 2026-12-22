// Avisos da base da etapa 4 em linguagem simples (regras-calculo-v2-carreira, seção 23.5): o motor dá um aviso por linha da planilha
// (`SALTO_SEM_TEMPO_CARGO` e `CARGO_E_POSICAO_INFORMADOS`); a tela junta as linhas de cada carreira numa frase só, com a contagem.
// Os outros avisos ficam como o motor os escreveu.

const FRASES = {
  SALTO_SEM_TEMPO_CARGO: (n, nome) => `Carreira ${nome}: ${n} ${n === 1 ? 'linha da base está sem tempo no cargo' : 'linhas da base estão sem tempo no cargo'} (coluna tempo_cargo_meses vazia). `
    + 'Nelas, os saltos do enquadramento usam o tempo de serviço, mas a lei fala em tempo no cargo. Efeito: se o tempo no cargo for menor que o de serviço, essas pessoas podem receber mais saltos do que a lei dá, e o custo da proposta sai maior. Preencha a coluna e importe a base de novo para corrigir.',
  CARGO_E_POSICAO_INFORMADOS: (n, nome) => `Carreira ${nome}: ${n} ${n === 1 ? 'linha traz' : 'linhas trazem'} cargo e posição. `
    + 'Vale a posição da planilha; o cargo só define a posição quando ela fica em branco.',
};

/**
 * Separa os avisos em dois grupos: `simples` (um item por código e carreira, com a frase em linguagem simples e a contagem de linhas)
 * e `outros` (os demais, sem mudança). `nomeDaCarreira(aviso)` devolve o nome da carreira do aviso.
 */
export function avisosEmLinguagemSimples(avisos, nomeDaCarreira = () => '') {
  const grupos = new Map();
  const outros = [];
  for (const a of avisos ?? []) {
    if (!Object.hasOwn(FRASES, a.codigo)) { outros.push(a); continue; }
    const nome = nomeDaCarreira(a) ?? '';
    const chave = `${a.codigo}\u0001${nome}`;
    const g = grupos.get(chave);
    if (g) g.n += 1;
    else grupos.set(chave, { codigo: a.codigo, nome, n: 1 });
  }
  const simples = [...grupos.values()].map((g) => ({ codigo: g.codigo, linhas: g.n, texto: FRASES[g.codigo](g.n, g.nome ? `"${g.nome}"` : 'da base') }));
  return { simples, outros };
}

/** Nome da carreira de um aviso do validador do estudo (`caminho` = `carreiras[n]...`). */
export function nomeDaCarreiraDoCaminho(estudo) {
  return (a) => {
    const m = /^carreiras\[(\d+)\]/.exec(a.caminho ?? '');
    return m ? estudo?.carreiras?.[Number(m[1])]?.nome ?? '' : '';
  };
}
