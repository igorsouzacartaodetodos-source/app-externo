// v0.8.3 (contrato 18.1): teclado sem cobrir o campo.
// - O APK 0.1.2 encolhe a tela acima do teclado (nativo, MainActivity); o Chrome do celular faz o mesmo com
//   `interactive-widget=resizes-content` no index.html.
// - Aqui, no app web: ao focar um campo de texto, rola até ele ficar visível acima do teclado (visualViewport) e,
//   enquanto se digita, a barra de abas flutuante some e os botões fixos do rodapé voltam para o fim da página
//   (classe `teclado` no body), para não ficarem por cima do campo nem do teclado.

const NAO_TEXTO = new Set(['checkbox', 'radio', 'button', 'submit', 'reset', 'range', 'file', 'color', 'image', 'hidden']);

/** Campo que abre o teclado? */
export function ehCampoTexto(el) {
  if (!el || !el.tagName) return false;
  const t = el.tagName.toLowerCase();
  if (t === 'textarea') return !el.readOnly && !el.disabled;
  if (t === 'input') return !NAO_TEXTO.has(String(el.type || 'text').toLowerCase()) && !el.readOnly && !el.disabled;
  return el.isContentEditable === true;
}

/**
 * Quanto rolar (px; positivo = descer) para o retângulo `r` do campo ficar dentro da área visível `vv`
 * ({offsetTop, height} da visualViewport, nas coordenadas da tela). 0 = já está visível.
 * Folga de `baixo` px acima do teclado e `topo` px abaixo do topo; campo mais alto que a área: alinha o topo.
 */
export function quantoRolar(r, vv, { topo = 12, baixo = 16 } = {}) {
  const ini = (vv.offsetTop || 0) + topo;
  const fim = (vv.offsetTop || 0) + vv.height - baixo;
  if (r.top >= ini && r.bottom <= fim) return 0;
  if (r.bottom > fim) return Math.min(r.bottom - fim, r.top - ini);
  return r.top - ini;
}

/** Liga o comportamento (uma vez). Só em tela de toque: no computador o teclado não cobre nada. */
export function ligarTeclado(win = window, doc = document) {
  if (!win || !doc || doc._tecladoLigado) return;
  doc._tecladoLigado = true;
  const toque = !win.matchMedia || win.matchMedia('(pointer: coarse)').matches;
  const vv = win.visualViewport || null;
  let timers = [];

  const garantir = (el) => {
    if (!el || !el.isConnected || doc.activeElement !== el || !el.getBoundingClientRect) return;
    const area = vv ? { offsetTop: vv.offsetTop, height: vv.height } : { offsetTop: 0, height: win.innerHeight };
    const d = quantoRolar(el.getBoundingClientRect(), area);
    if (!d) return;
    // scrollIntoView rola também a folha (painel que rola por dentro) que contém o campo
    try { el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'smooth' }); } catch (_) { el.scrollIntoView(false); }
  };
  const agendar = (el) => {
    timers.forEach(clearTimeout);
    // o teclado leva ~250–400 ms para subir; confere em três momentos
    timers = [80, 320, 650].map((ms) => setTimeout(() => garantir(el), ms));
  };

  doc.addEventListener('focusin', (e) => {
    if (!ehCampoTexto(e.target)) return;
    if (toque) doc.body.classList.add('teclado');
    agendar(e.target);
  });
  doc.addEventListener('focusout', () => {
    setTimeout(() => { if (!ehCampoTexto(doc.activeElement)) doc.body.classList.remove('teclado'); }, 150);
  });
  const aoMudarTamanho = () => { const el = doc.activeElement; if (ehCampoTexto(el)) agendar(el); };
  if (vv) vv.addEventListener('resize', aoMudarTamanho);
  win.addEventListener('resize', aoMudarTamanho);
}
