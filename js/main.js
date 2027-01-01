// Ponto de entrada: primeiro o acesso (login e perfil, ADR 0002); só com perfil de Editor ou Leitor a casca, a barra e as telas
// (T1 a T8 da especificação) são carregadas e ligadas. Sem sessão, nenhum estudo nem dado é pedido ao banco.
import { definirSessao, iniciarAcesso } from './ui/acesso.js';
import { criarSessaoApp } from './ui/sessao-app.js';

async function ligarAplicativo() {
  const [{ iniciarBarra }, { iniciarCasca }, { gravacaoEmCurso, temAlteracaoNaoSalva }, { iniciarPalcoReuniao }, { telas }] = await Promise.all([
    import('./ui/barra.js'), import('./ui/casca.js'), import('./ui/estado.js'), import('./ui/palco-reuniao.js'), import('./ui/telas/indice.js'),
  ]);
  await import('./ui/exportacao-ui.js');
  iniciarBarra(document);
  iniciarPalcoReuniao(document);
  iniciarCasca(document, window, { telas });
  window.addEventListener('beforeunload', (e) => {
    if (temAlteracaoNaoSalva() || gravacaoEmCurso()) { e.preventDefault(); e.returnValue = ''; }
  });
}

definirSessao(await criarSessaoApp());
iniciarAcesso({ aoPronto: () => { ligarAplicativo(); } });
