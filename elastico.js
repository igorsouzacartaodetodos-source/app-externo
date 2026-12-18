// v0.8.3 (contrato 18.3): "elástico" leve no fim (e no topo) da rolagem principal, para quando o WebView não mostra o
// efeito do sistema (esticar/brilho). No máximo 40 px e volta em 250 ms. Só a página principal: folhas, mapa, telas por
// cima, campos e listas que rolam de lado ficam de fora. Sem preventDefault (a rolagem continua nativa e sem atraso).

export const MAX_PX = 40;
export const VOLTA_MS = 250;

/** Deslocamento do elástico para o dedo que andou `dy` px (positivo = puxando para baixo) na borda `borda`. */
export function deslocamento(dy, borda) {
  if (borda === 'fim' && dy < 0) return -Math.min(MAX_PX, Math.round(-dy * 0.35));
  if (borda === 'topo' && dy > 0) return Math.min(MAX_PX, Math.round(dy * 0.35));
  return 0;
}

const FORA = '.folha,.fundo-folha,#camada-cliente,.leaflet-container,.chips.rola,.lid-modal,input,textarea,select';

export function ligarElastico({ ativo = false, win = window, doc = document } = {}) {
  if (!ativo || !win || !doc || doc._elasticoLigado) return;
  doc._elasticoLigado = true;
  let y0 = 0; let borda = ''; let alvo = null; let atual = 0;
  const raiz = () => doc.scrollingElement || doc.documentElement;
  const naBorda = () => {
    const r = raiz();
    if (r.scrollHeight <= win.innerHeight + 2) return 'ambas';
    if (win.scrollY <= 0) return 'topo';
    if (win.scrollY + win.innerHeight >= r.scrollHeight - 2) return 'fim';
    return '';
  };
  const soltar = () => {
    if (!alvo) return;
    const el = alvo; alvo = null;
    if (!atual) return;
    atual = 0;
    el.style.transition = `transform ${VOLTA_MS}ms cubic-bezier(.2,.8,.3,1)`;
    el.style.transform = '';
    setTimeout(() => { el.style.transition = ''; }, VOLTA_MS + 20);
  };
  doc.addEventListener('touchstart', (e) => {
    alvo = null; atual = 0;
    if (e.touches.length !== 1 || doc.body.classList.contains('modo-lider') || doc.body.classList.contains('teclado')) return;
    if (e.target.closest && e.target.closest(FORA)) return;
    const main = doc.querySelector('#tela > main');
    if (!main) return;
    borda = naBorda(); y0 = e.touches[0].clientY; alvo = main;
  }, { passive: true });
  doc.addEventListener('touchmove', (e) => {
    if (!alvo) return;
    const b = naBorda();
    const dy = e.touches[0].clientY - y0;
    const d = b === 'ambas' ? deslocamento(dy, dy < 0 ? 'fim' : 'topo') : b ? deslocamento(dy, b) : 0;
    if (!b) { y0 = e.touches[0].clientY; if (atual) { atual = 0; alvo.style.transform = ''; } return; }
    if (d === atual) return;
    atual = d;
    alvo.style.transition = '';
    alvo.style.transform = d ? `translateY(${d}px)` : '';
  }, { passive: true });
  doc.addEventListener('touchend', soltar, { passive: true });
  doc.addEventListener('touchcancel', soltar, { passive: true });
}
