// Modo "só leitura" do cadastro abaixo de 860 px (spec do redesign, D10): Carreiras e Base mostram tudo, mas os controles ficam
// desabilitados (não escondidos), com o aviso "Edite pelo computador". Controle a controle, e não por <fieldset disabled>: leitores
// de tela e o axe tratam o conteúdo de um fieldset desabilitado como inalcançável, e as tabelas largas precisam continuar
// alcançáveis pelo teclado para rolar. O que já estava desabilitado por regra da tela volta como estava ao sair do modo.

/** Liga (`leitura` = true) ou desliga o modo só leitura em tudo o que está dentro de `raiz`. Pode ser chamada de novo após redesenhar. */
export function aplicarLeitura(raiz, leitura) {
  for (const c of raiz.querySelectorAll('input, select, textarea, button')) {
    if (c.hasAttribute?.('data-consulta')) continue; // só muda o que se vê (não grava): continua ligado
    if (leitura) {
      if (!c.disabled) { c.disabled = true; c.dataset.leitura = 'sim'; }
    } else if (c.dataset.leitura === 'sim') {
      c.disabled = false;
      delete c.dataset.leitura;
    }
  }
  for (const r of raiz.querySelectorAll('.rolagem')) {
    if (r.getAttribute('role') === 'region' && r.dataset.leituraRolagem !== 'sim') continue; // já é região com rótulo (componente tabela)
    if (leitura) {
      r.setAttribute('tabindex', '0');
      r.setAttribute('role', 'region');
      r.setAttribute('aria-label', r.querySelector('caption')?.textContent || 'Tabela');
      r.dataset.leituraRolagem = 'sim';
    } else if (r.dataset.leituraRolagem === 'sim') {
      r.removeAttribute('tabindex');
      r.removeAttribute('role');
      r.removeAttribute('aria-label');
      delete r.dataset.leituraRolagem;
    }
  }
}
