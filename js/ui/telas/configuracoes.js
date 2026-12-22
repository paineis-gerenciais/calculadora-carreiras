// Configurações do estudo (v2, ponto de entrada): Equipe e perfis chega em etapa seguinte e aparece como
// "Em breve" (spec D12). A cópia JSON já existe: baixa-se pela janela Exportar.
import { anunciar, botao, campo, faixa, selo } from '../componentes.js';
import { K_LIMITE_MAX, K_LIMITE_MIN, kDoEstudo } from '../../motor/protecao.js';
import { editar, estado } from '../estado.js';
import { anexar, criar, linkRota } from '../dom.js';
import { icone } from '../icones.js';
import { podeEditar, podeExportarJson } from '../perfil.js';
import { abrirJanelaExportar } from '../janela-exportar.js';
import { cartaoInativos } from './config-inativos.js';
import { cartaoLrf } from './config-lrf.js';
import { cartaoCalendario } from './config-calendario.js';
import { cartaoLogos } from './config-logos.js';

const EM_BREVE = [
  { id: 'equipe', titulo: 'Equipe e perfis', texto: 'Quem pode editar e quem só consulta o estudo (acesso com login).' },
];

/** Cartão "Proteção de grupos pequenos": o Editor muda o `k` do estudo (3 a 10); o Leitor só vê o valor. */
function cartaoProtecao() {
  let k = kDoEstudo(estado.estudo);
  const explicacao = (n) => `Grupos com menos de ${n} pessoas aparecem juntos numa linha só, para ninguém ser identificado. Se mesmo juntos tiverem menos de ${n} pessoas, o valor não aparece. Os totais não mudam; uma carreira inteira com menos de ${n} pessoas mostra o total com um aviso.`;
  const seloK = (n) => selo(`Mínimo de ${n} pessoas`, 'ok');
  let seloNo = seloK(k);
  const cabeca = criar('div', { class: 'cartao-titulo' }, criar('h2', { id: 'h-cfg-protecao' }, 'Proteção de grupos pequenos'), seloNo);
  const paragrafo = criar('p', { id: 'protecao-explicacao' }, explicacao(k));
  if (!podeEditar()) {
    return criar('section', { class: 'cartao cartao-v2', 'aria-labelledby': 'h-cfg-protecao', id: 'cartao-protecao' }, cabeca, paragrafo,
      criar('p', { class: 'small muted' }, 'Só o Editor pode mudar este valor.'));
  }
  const entrada = campo({
    rotulo: 'Mínimo de pessoas por grupo (de 3 a 10)', valor: String(k), inputmode: 'numeric', classe: 'campo-curto', maxlength: 2,
    ajuda: 'Quanto maior o número, mais proteção e menos detalhe nas linhas. O padrão é 3.',
  });
  // a faixa de sucesso e a de erro já têm o próprio papel (status, alert); a de informação é anunciada à parte: nada é lido duas vezes
  const msg = criar('div', {});
  const salvar = botao('Salvar o mínimo', { variante: 'prim', atributos: { id: 'btn-salvar-protecao' } });
  salvar.addEventListener('click', () => {
    msg.replaceChildren();
    const texto = entrada.entrada.value.trim();
    const novo = /^\d{1,2}$/.test(texto) ? Number(texto) : NaN;
    if (!Number.isInteger(novo) || novo < K_LIMITE_MIN || novo > K_LIMITE_MAX) {
      entrada.definirErro(`Use um número inteiro de ${K_LIMITE_MIN} a ${K_LIMITE_MAX}.`);
      entrada.entrada.focus();
      return;
    }
    entrada.definirErro('');
    if (novo === k) { const t = 'O mínimo já é esse. Nada mudou.'; msg.append(faixa('info', t)); anunciar(t); return; }
    const r = editar((e) => { e.estudo.protecao = { k_minimo: novo }; });
    if (r && r.ok === false) { msg.append(faixa('erro', 'Não foi possível aplicar: o estudo tem problemas a corrigir.')); return; }
    const t = `Mínimo de pessoas por grupo mudou de ${k} para ${novo}. Vale para todas as saídas do estudo.`;
    msg.append(faixa('ok', t));
    k = novo;
    const novoSelo = seloK(k);
    seloNo.replaceWith(novoSelo);
    seloNo = novoSelo;
    paragrafo.textContent = explicacao(k);
    entrada.entrada.value = String(k);
  });
  return criar('section', { class: 'cartao cartao-v2', 'aria-labelledby': 'h-cfg-protecao', id: 'cartao-protecao' }, cabeca, paragrafo,
    entrada.no, criar('div', { class: 'acoes' }, salvar), msg);
}

export function telaConfiguracoes(container) {
  const exp = botao('', { variante: 'fant', atributos: { id: 'btn-config-exportar' } });
  exp.append(icone('exportar', true), 'Abrir Exportar');
  exp.addEventListener('click', () => abrirJanelaExportar());
  anexar(container,
    estado.estudo ? cartaoProtecao() : null,
    estado.estudo ? cartaoInativos() : null,
    estado.estudo ? cartaoLrf() : null,
    estado.estudo ? cartaoCalendario() : null,
    estado.estudo ? cartaoLogos() : null,
    podeExportarJson() ? criar('section', { class: 'cartao cartao-v2', 'aria-labelledby': 'h-cfg-json' },
      criar('div', { class: 'cartao-titulo' }, criar('h2', { id: 'h-cfg-json' }, 'Cópia do estudo (JSON)'), selo('Disponível', 'ok')),
      criar('p', {}, 'A cópia completa do estudo é a cópia de segurança. Exporte antes de cada reunião com gestores.'),
      criar('div', { class: 'acoes' }, exp)) : null,
    podeEditar() ? criar('section', { class: 'cartao cartao-v2', 'aria-labelledby': 'h-cfg-historico' },
      criar('div', { class: 'cartao-titulo' }, criar('h2', { id: 'h-cfg-historico' }, 'Histórico'), selo('Disponível', 'ok')),
      criar('p', {}, 'Quem gravou o quê e quando neste estudo.'),
      criar('div', { class: 'acoes' }, linkRota('Abrir o Histórico', '#/historico', { class: 'btn btn-fant', id: 'link-config-historico' }))) : null,
    EM_BREVE.map((x) => criar('section', { class: 'cartao cartao-v2', 'aria-labelledby': `h-cfg-${x.id}`, 'data-em-breve': x.id },
      criar('div', { class: 'cartao-titulo' }, criar('h2', { id: `h-cfg-${x.id}` }, x.titulo), selo('Em breve', 'neutro')),
      criar('p', { class: 'muted' }, x.texto))));
}
