// Cartão "Logos do estudo" da tela Configurações (etapa 8, #32; plano-v2.md, seção 2.8). A lista de logos vem de `logos.json` no site
// publicado (ui/logos-site.js); o estudo guarda só o código de cada escolha em `estudo.logos`. Sem escolha valem os logos atuais. O Leitor
// só vê. Arquivo que não abre mostra o texto alternativo, nunca imagem quebrada.
import { campo, faixa, selo } from '../componentes.js';
import { criar } from '../dom.js';
import { editar, estado } from '../estado.js';
import { podeEditar } from '../perfil.js';
import { criarImagemLogo, enderecoDoLogo, listaDeLogos, resolverLogos } from '../logos-site.js';

const ROTULO = { esquerda: 'Logo da esquerda', direita: 'Logo da direita' };
export const TEXTO_PADRAO = 'Logo atual (padrão do site)';

const logosAtuais = () => estado.estudo?.estudo?.logos ?? null;

/** Remove o bloco quando as duas escolhas ficaram vazias (ausente = logos atuais). */
function aparar(e) {
  const l = e.estudo.logos;
  if (l && !l.esquerda && !l.direita) delete e.estudo.logos;
}

/** Prévia do arquivo: imagem com o texto alternativo, trocada por caixa de texto se o arquivo não abrir. */
function previa(lado, item) {
  const nome = item ? item.nome : 'logo atual';
  const alt = `Prévia do ${ROTULO[lado].toLowerCase()}: ${nome}`;
  const caixa = () => criar('span', { class: 'logo-texto logo-previa-texto', role: 'img', 'aria-label': alt }, `${alt} (arquivo não encontrado)`);
  const img = criarImagemLogo({ arquivo: enderecoDoLogo(lado, item), alt, classe: 'logo-previa-img', dados: { lado } });
  img.addEventListener('error', () => img.replaceWith(caixa()), { once: true });
  return img;
}

export function cartaoLogos() {
  const editavel = podeEditar();
  const cartao = criar('section', { class: 'cartao cartao-v2', 'aria-labelledby': 'h-cfg-logos', id: 'cartao-logos' });
  const corpo = criar('div', { class: 'logos-corpo' });
  let seloNo = selo('Carregando', 'neutro');
  cartao.append(criar('div', { class: 'cartao-titulo' }, criar('h2', { id: 'h-cfg-logos' }, 'Logos do estudo'), seloNo),
    criar('p', {}, 'Escolha o logo da esquerda e o da direita que saem nas telas e nos slides deste estudo. Sem escolha, valem os logos atuais.'), corpo);

  const pintar = (lista) => {
    corpo.replaceChildren();
    const r = resolverLogos(lista, logosAtuais());
    const novoSelo = selo(r.esquerda || r.direita ? 'Escolhidos' : 'Logos atuais', r.esquerda || r.direita ? 'ok' : 'neutro');
    seloNo.replaceWith(novoSelo);
    seloNo = novoSelo;
    if (!lista) corpo.append(faixa('info', 'A lista de logos deste site não está disponível agora. Valem os logos atuais.'));
    else if (lista.descartados) corpo.append(faixa('aviso', `${lista.descartados} ${lista.descartados === 1 ? 'item da lista foi ignorado' : 'itens da lista foram ignorados'} por nome de arquivo ou código inválido.`));
    for (const f of r.faltando) {
      corpo.append(faixa('aviso', `O logo escolhido para ${f.lado === 'esquerda' ? 'a esquerda' : 'a direita'} (${f.id}) não está na lista do site. Vale o logo atual.${editavel ? ' Escolha outro na lista abaixo.' : ''}`));
    }
    const grade = criar('div', { class: 'logos-grade' });
    for (const lado of ['esquerda', 'direita']) {
      const item = r[lado];
      const bloco = criar('div', { class: 'logos-lado', 'data-lado': lado });
      if (editavel && lista && lista.itens.length) {
        // código que a lista não tem: opção visível e selecionada; escolher "padrão" limpa o código do estudo
        const orfao = r.faltando.find((f) => f.lado === lado);
        const c = campo({ rotulo: ROTULO[lado], tipo: 'selecao', valor: item ? item.id : (orfao ? orfao.id : ''),
          opcoes: [...(orfao ? [{ valor: orfao.id, texto: `Logo que a lista não tem (${orfao.id})` }] : []), { valor: '', texto: TEXTO_PADRAO }, ...lista.itens.map((i) => ({ valor: i.id, texto: i.nome }))],
          aoMudar: (v) => {
            editar((e) => { e.estudo.logos = { ...(e.estudo.logos ?? {}), [lado]: v === '' ? null : v }; aparar(e); });
            pintar(lista);
            document.querySelector(`#cartao-logos [data-lado="${lado}"] select`)?.focus();
          } });
        bloco.append(c.no);
      } else {
        bloco.append(criar('p', {}, criar('strong', {}, `${ROTULO[lado]}: `), item ? item.nome : TEXTO_PADRAO));
      }
      bloco.append(criar('div', { class: 'logo-previa' }, previa(lado, item)));
      grade.append(bloco);
    }
    corpo.append(grade);
    if (!editavel) corpo.append(criar('p', { class: 'small muted' }, 'Só o Editor pode mudar os logos.'));
    else if (lista && !lista.itens.length) corpo.append(criar('p', { class: 'small muted' }, 'A lista do site está vazia: valem os logos atuais.'));
  };
  pintar(null);
  // Abrir Configurações busca a lista de novo; o cabeçalho acompanha.
  listaDeLogos({ atualizar: true }).then((lista) => { pintar(lista); window.dispatchEvent(new Event('logos-atualizados')); });
  return cartao;
}
