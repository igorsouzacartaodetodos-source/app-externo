// Ordem de visita das Ruas do dia (v0.7, contrato 15.3): menor caminho a partir de onde o vendedor está, pelo
// "vizinho mais próximo". Entra na rua pelo ponto mais próximo, sai pela ponta oposta e dali procura a próxima rua.
// Cálculo só no aparelho, com a base pública de ruas (ruas.json). Sem posição: fica a ordem em que o líder atribuiu.

export function distM(a, b) {
  const dy = (a.lat - b.lat) * 110574;
  const dx = (a.lng - b.lng) * 111320 * Math.cos((a.lat * Math.PI) / 180);
  return Math.sqrt(dx * dx + dy * dy);
}

/** Pontos de uma rua da base (ruas.json já montado): todos os pontos dos trechos. */
export function pontosDaRua(idx, r) {
  const rua = idx && idx.ruas && idx.ruas[Number(r)];
  if (!rua || !Array.isArray(rua.segs)) return [];
  const out = [];
  for (const s of rua.segs) for (const p of s.pts || []) if (p && p.lat != null && p.lng != null) out.push({ lat: Number(p.lat), lng: Number(p.lng) });
  return out;
}

/**
 * ruas = [{r, pts:[{lat,lng}]}] na ordem do líder. origem = {lat,lng} ou null.
 * Devolve [{r, ordem (1…), dist_m (do ponto anterior até a entrada da rua; null sem posição), entrada:{lat,lng}|null}].
 * Rua sem geometria vai para o fim, na ordem do líder.
 */
export function ordemDeVisita(origem, ruas) {
  const lista = (ruas || []).map((x, i) => ({ r: Number(x.r), pts: (x.pts || []).filter((p) => p && Number.isFinite(p.lat) && Number.isFinite(p.lng)), i }));
  const comGeo = lista.filter((x) => x.pts.length);
  const semGeo = lista.filter((x) => !x.pts.length);
  const okOrigem = origem && Number.isFinite(Number(origem.lat)) && Number.isFinite(Number(origem.lng));
  if (!okOrigem) {
    return lista.map((x, k) => ({ r: x.r, ordem: k + 1, dist_m: null, entrada: x.pts[0] || null }));
  }
  let aqui = { lat: Number(origem.lat), lng: Number(origem.lng) };
  const faltam = comGeo.slice();
  const out = [];
  while (faltam.length) {
    let melhor = null;
    for (const x of faltam) {
      for (const p of x.pts) {
        const d = distM(aqui, p);
        if (!melhor || d < melhor.d - 0.01 || (Math.abs(d - melhor.d) <= 0.01 && x.i < melhor.x.i)) melhor = { x, p, d };
      }
    }
    faltam.splice(faltam.indexOf(melhor.x), 1);
    // sai pela ponta mais longe da entrada (percorre a rua inteira)
    let saida = melhor.p; let dm = -1;
    for (const p of melhor.x.pts) { const d = distM(melhor.p, p); if (d > dm) { dm = d; saida = p; } }
    out.push({ r: melhor.x.r, ordem: out.length + 1, dist_m: Math.round(melhor.d), entrada: melhor.p });
    aqui = saida;
  }
  for (const x of semGeo) out.push({ r: x.r, ordem: out.length + 1, dist_m: null, entrada: null });
  return out;
}

/** "a 350 m" · "a 1,2 km" */
export function textoDistancia(m) {
  if (m == null || !Number.isFinite(Number(m))) return '';
  const v = Number(m);
  if (v < 1000) return `a ${Math.max(10, Math.round(v / 10) * 10)} m`;
  return `a ${(v / 1000).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} km`;
}
