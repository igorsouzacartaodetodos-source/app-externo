// Busca de rua offline (contrato 11.1) e posição da casa pela numeração (11.2).
// O índice ruas.json é carregado uma vez e fica guardado pelo service worker.
// Só endereços: nenhum dado de pessoa entra ou sai daqui.

const IGNORAR = new Set(['rua', 'r', 'av', 'avenida', 'travessa', 'tv', 'trav', 'de', 'da', 'do', 'dos', 'das', 'e']);
let carga = null;   // Promise do índice
let INDICE = null;  // {base:[lat,lon], r:[...], itens:[{i,nome,cep,bairro,sub,toks,pts}]}

/** Sem acento, minúsculo, só letras/números separados por espaço. */
export function normalizar(s) {
  return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/['\u2019`\u00b4]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}
export const cepBonito = (c) => { const d = String(c || '').replace(/\D/g, ''); return d.length === 8 ? `${d.slice(0, 5)}-${d.slice(5)}` : ''; };

/** Monta o índice a partir do JSON (exportado para os testes rodarem sem fetch). */
export function montarIndice(json) {
  const itens = json.r.map((x, i) => ({
    i, nome: x[0], cep: x[1], bairro: x[2], sub: x[3], pts: x[4] || [],
    toks: normalizar(x[0]).split(' ').filter((t) => t && !IGNORAR.has(t)),
  }));
  INDICE = { base: json.base, itens };
  return INDICE;
}

/** Carrega o índice uma vez (em segundo plano). Devolve a Promise; erro → null. */
export function carregarRuas(url = 'ruas.json') {
  if (!carga) {
    carga = fetch(url).then((r) => (r.ok ? r.json() : Promise.reject(new Error('ruas ' + r.status))))
      .then(montarIndice)
      .catch(() => { carga = null; return null; });
  }
  return carga;
}
export const ruasProntas = () => !!INDICE;

// Distância de edição ≤ 1 (troca, falta ou sobra de 1 letra).
function quaseIgual(a, b) {
  if (a === b) return true;
  const la = a.length; const lb = b.length;
  if (Math.abs(la - lb) > 1) return false;
  let i = 0; let j = 0; let dif = 0;
  while (i < la && j < lb) {
    if (a[i] === b[j]) { i++; j++; continue; }
    if (++dif > 1) return false;
    if (la > lb) i++; else if (lb > la) j++; else { i++; j++; }
  }
  return dif + (la - i) + (lb - j) <= 1;
}

/** Quanto uma palavra digitada casa com uma palavra da rua: 0 = começo exato, 2 = 1 letra errada, null = não casa. */
function casaPalavra(q, t) {
  if (t.startsWith(q)) return 0;
  if (q.length < 4) return null;
  // 1 letra errada no pedaço digitado (ou na palavra inteira).
  for (const n of [q.length, q.length - 1, q.length + 1]) {
    if (n > 0 && quaseIgual(q, t.slice(0, n))) return 2;
  }
  return null;
}

const ponto = (base, p) => ({ lat: +(base[0] + p[1] / 1e5).toFixed(6), lng: +(base[1] + p[2] / 1e5).toFixed(6) });
function distKm(a, b) {
  const dy = (a.lat - b.lat) * 111.2; const dx = (a.lng - b.lng) * 111.2 * Math.cos((a.lat * Math.PI) / 180);
  return Math.sqrt(dx * dx + dy * dy);
}

/**
 * Busca ruas. q = o que a pessoa digitou. Opções: subs (siglas das subprefeituras dos últimos leads, mais recente primeiro),
 * gps {lat,lng} do aparelho, limite (8). Devolve [{i,nome,cep,bairro,sub}].
 */
export function buscarRuas(q, { subs = [], gps = null, limite = 8 } = {}) {
  if (!INDICE) return [];
  const cruas = normalizar(q).split(' ').filter(Boolean);
  // "m boi" vira "mboi": letra solta gruda na palavra seguinte (M'Boi digitado com espaço).
  const juntas = [];
  for (let k = 0; k < cruas.length; k++) {
    if (cruas[k].length === 1 && cruas[k] !== 'e' && cruas[k] !== 'r' && cruas[k + 1]) { juntas.push(cruas[k] + cruas[k + 1]); k++; } else juntas.push(cruas[k]);
  }
  const palavras = juntas.filter((t) => !IGNORAR.has(t));
  if (palavras.join('').length < 3) return [];
  const achados = [];
  for (const it of INDICE.itens) {
    let custo = 0; const usadas = new Set(); let ok = true;
    for (const p of palavras) {
      let melhor = null; let qual = -1;
      for (let k = 0; k < it.toks.length; k++) {
        if (usadas.has(k)) continue;
        const c = casaPalavra(p, it.toks[k]);
        if (c != null && (melhor == null || c < melhor)) { melhor = c; qual = k; if (c === 0) break; }
      }
      if (melhor == null) { ok = false; break; }
      usadas.add(qual); custo += melhor + (qual === 0 ? 0 : 0.3); // casar a 1ª palavra da rua conta um pouco mais
    }
    if (!ok) continue;
    custo += (it.toks.length - palavras.length) * 0.05; // nome mais curto (mais parecido) primeiro
    const s = subs.indexOf(it.sub);
    if (s >= 0) custo -= 1.5 - Math.min(s, 4) * 0.2; // mesma subprefeitura dos últimos leads
    if (gps && it.pts.length) custo += Math.min(distKm(gps, ponto(INDICE.base, it.pts[0])), 10) * 0.25; // perto do GPS
    achados.push([custo, it]);
  }
  achados.sort((a, b) => a[0] - b[0] || a[1].nome.localeCompare(b[1].nome) || a[1].cep.localeCompare(b[1].cep));
  return achados.slice(0, limite).map(([, it]) => ({ i: it.i, nome: it.nome, cep: it.cep, bairro: it.bairro, sub: it.sub }));
}

/** Acha o trecho pelo nome + CEP (para recalcular a posição na correção). */
export function acharRua(nome, cep) {
  if (!INDICE) return null;
  const it = INDICE.itens.find((x) => x.cep === cep && x.nome === nome) || INDICE.itens.find((x) => x.cep === cep && normalizar(x.nome) === normalizar(nome));
  return it ? { i: it.i, nome: it.nome, cep: it.cep, bairro: it.bairro, sub: it.sub } : null;
}

/**
 * Posição da casa (11.2): número → ponto igual, ou interpolação linear entre os dois vizinhos, ou a ponta mais próxima.
 * Sem número → primeiro ponto do trecho. Devolve {lat,lng} ou null (trecho sem pontos).
 */
export function posicaoCasa(i, numero, indice = INDICE) {
  const it = indice && indice.itens[i];
  if (!it || !it.pts.length) return null;
  const pts = it.pts; const base = indice.base;
  const n = parseInt((String(numero || '').match(/\d+/) || [''])[0], 10);
  if (!Number.isFinite(n)) return ponto(base, pts[0]);
  if (n <= pts[0][0]) return ponto(base, pts[0]);
  const ult = pts[pts.length - 1];
  if (n >= ult[0]) return ponto(base, ult);
  for (let k = 1; k < pts.length; k++) {
    const a = pts[k - 1]; const b = pts[k];
    if (n === b[0]) return ponto(base, b);
    if (n > a[0] && n < b[0]) {
      const f = (n - a[0]) / (b[0] - a[0]);
      return ponto(base, [n, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f]);
    }
  }
  return ponto(base, pts[0]);
}
