// Tabela com um botão por célula: uma parada de Tab só para a tabela inteira e setas para andar entre os valores (roving tabindex).
// A tabela continua tabela (sem role="grid"): o leitor de tela segue lendo linhas e colunas e alcança todos os botões no modo de leitura.

/** Passo de teclado numa grade com buracos: `grade[linha][coluna]` é o botão ou null. Devolve o botão de destino ou null. */
export function destinoNaGrade(grade, linha, coluna, tecla, ctrl = false) {
  const naLinha = (l) => (grade[l] ?? []).filter(Boolean);
  if (tecla === 'Home') return (ctrl ? grade.flat().filter(Boolean) : naLinha(linha))[0] ?? null;
  if (tecla === 'End') return (ctrl ? grade.flat().filter(Boolean) : naLinha(linha)).at(-1) ?? null;
  const [dl, dc] = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[tecla] ?? [0, 0];
  if (!dl && !dc) return null;
  const colunas = Math.max(0, ...grade.map((l) => l.length));
  for (let l = linha + dl, c = coluna + dc; l >= 0 && l < grade.length && c >= 0 && c < colunas; l += dl, c += dc) {
    if (grade[l][c]) return grade[l][c];
  }
  return null;
}

/** Liga o teclado aos botões das células do corpo de `raiz` (a tabela ou o que a envolve). */
export function ligarGradeDeValores(raiz) {
  const grade = [...raiz.querySelectorAll('tbody tr')].map((tr) => [...tr.cells].map((td) => td.querySelector('button')));
  const botoes = grade.flat().filter(Boolean);
  let atual = botoes[0];
  for (const b of botoes) b.tabIndex = b === atual ? 0 : -1;
  const marcar = (b) => {
    if (b === atual) return;
    atual.tabIndex = -1;
    b.tabIndex = 0;
    atual = b;
  };
  // clique, toque ou foco devolvido pelo painel da Memória: a parada de Tab passa a ser o valor em que a pessoa está
  raiz.addEventListener('focusin', (e) => { if (botoes.includes(e.target)) marcar(e.target); });
  raiz.addEventListener('keydown', (e) => {
    if (!botoes.includes(e.target) || e.altKey || e.metaKey || e.shiftKey) return;
    const linha = grade.findIndex((l) => l.includes(e.target));
    const destino = destinoNaGrade(grade, linha, grade[linha].indexOf(e.target), e.key, e.ctrlKey);
    if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
    e.preventDefault(); // na borda, a seta não rola a tabela nem a página
    destino?.focus();
  });
}
