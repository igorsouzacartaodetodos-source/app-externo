// Busca de rua offline (contrato 11.1), entrada por CEP e posição da casa pela numeração (11.2).
// O índice ruas.json é carregado uma vez e fica guardado pelo service worker.
// Formato v2: lista oficial do GeoSampa (linha + numeração de cada segmento) + CEP/bairro/pontos do IBGE (CNEFE).
// Só endereços: nenhum dado de pessoa entra ou sai daqui.

const IGNORAR = new Set(['rua', 'r', 'av', 'avenida', 'travessa', 'tv', 'trav', 'de', 'da', 'do', 'dos', 'das', 'e']);
const TIPO_DITO = new Set(['rua', 'r', 'av', 'avenida', 'travessa', 'tv', 'trav', 'viela', 'estrada', 'est', 'praca', 'alameda', 'passagem', 'acesso', 'beco', 'via', 'caminho', 'escadaria', 'vila']);
let carga = null;   // Promise do índice
let INDICE = null;  // {base, ruas:[...], itens:[{i,r,nome,cep,bairro,sub,nMin,nMax}], porCep: Map}

/** Sem acento, minúsculo, só letras/números separados por espaço. */
export function normalizar(s) {
  return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/['\u2019`\u00b4]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}
export const cepBonito = (c) => { const d = String(c || '').replace(/\D/g, ''); return d.length === 8 ? `${d.slice(0, 5)}-${d.slice(5)}` : ''; };

/** Polyline do Google -> lista de inteiros já somados, em grupos de `passo` (2 = y,x; 3 = número,y,x). */
function decodificar(txt, passo = 2) {
  const out = []; const acc = new Array(passo).fill(0); let i = 0; let k = 0;
  while (i < txt.length) {
    let v = 0; let sh = 0; let b;
    do { b = txt.charCodeAt(i++) - 63; v += (b & 0x1f) * 2 ** sh; sh += 5; } while (b >= 0x20);
    const d = v % 2 ? -(v + 1) / 2 : v / 2;
    acc[k % passo] += d; out.push(acc[k % passo]); k++;
  }
  return out;
}

const M_LAT = 110574;
const mLng = (lat) => 111320 * Math.cos((lat * Math.PI) / 180);
function distM(a, b) {
  const dy = (a.lat - b.lat) * M_LAT; const dx = (a.lng - b.lng) * mLng(a.lat);
  return Math.sqrt(dx * dx + dy * dy);
}
const arred = (p) => ({ lat: +p.lat.toFixed(6), lng: +p.lng.toFixed(6) });

/** Ponto a uma fração f (0..1) do comprimento da linha. */
function aoLongo(pts, f) {
  if (pts.length === 1) return pts[0];
  const L = []; let tot = 0;
  for (let k = 1; k < pts.length; k++) { const d = distM(pts[k - 1], pts[k]); L.push(d); tot += d; }
  let alvo = tot * Math.min(1, Math.max(0, f));
  for (let k = 1; k < pts.length; k++) {
    const d = L[k - 1];
    if (alvo <= d || k === pts.length - 1) {
      const t = d ? Math.min(1, alvo / d) : 0; const a = pts[k - 1]; const b = pts[k];
      return { lat: a.lat + (b.lat - a.lat) * t, lng: a.lng + (b.lng - a.lng) * t };
    }
    alvo -= d;
  }
  return pts[pts.length - 1];
}

/** Âncoras do IBGE (número real da casa -> ponto) em texto polyline -> [[número, dlat, dlon], ...]. */
function ancorasDe(txt) {
  if (Array.isArray(txt)) return txt;
  const a = txt ? decodificar(txt, 3) : []; const out = [];
  for (let k = 0; k < a.length; k += 3) out.push([a[k], a[k + 1], a[k + 2]]);
  return out;
}

function montarRua(x, base, bairros, v) {
  if (v === 1) { // formato antigo: [nome, cep, bairro, sub, pts]
    return { nome: x[0], sub: x[3], segs: [], trechos: [{ cep: x[1], bairro: x[2], nMin: 0, nMax: 0, pts: x[4] || [] }], marcas: 0 };
  }
  const [nome, sub, geo, sg, tr, marcas] = x;
  const v2 = geo ? decodificar(geo) : [];
  const segs = []; let p = 0;
  for (let k = 0; k < sg.length; k += 3) {
    const n = sg[k]; const linha = [];
    for (let j = 0; j < n; j++, p += 2) linha.push({ lat: base[0] + v2[p] / 1e5, lng: base[1] + v2[p + 1] / 1e5 });
    segs.push({ ini: sg[k + 1], fim: sg[k + 2], pts: linha });
  }
  const trechos = tr.map((t) => ({ cep: t[0] || '', bairro: t[1] >= 0 ? bairros[t[1]] : '', nMin: t[2] || 0, nMax: t[3] || 0, pts: ancorasDe(t[4]) }));
  return { nome, sub, segs, trechos, marcas: marcas || 0 };
}

/** Monta o índice a partir do JSON (exportado para os testes rodarem sem fetch). Aceita v1 e v2. */
export function montarIndice(json) {
  const v = json.v || 1; const base = json.base; const bairros = json.b || [];
  const ruas = []; const itens = []; const porCep = new Map();
  json.r.forEach((x) => {
    const r = montarRua(x, base, bairros, v);
    const cru = normalizar(r.nome).split(' ').filter(Boolean);
    r.toks = cru.filter((t) => !IGNORAR.has(t));
    if (!r.toks.length) r.toks = cru.filter((t) => !TIPO_DITO.has(t)); // "Travessa E": o "e" é o nome
    r.temNum = r.segs.some((s) => s.fim > 0);
    const comPts = r.trechos.find((t) => t.pts.length);
    r.ref = r.segs.length ? r.segs[0].pts[0] : comPts ? { lat: base[0] + comPts.pts[0][1] / 1e5, lng: base[1] + comPts.pts[0][2] / 1e5 } : null;
    r.itens = [];
    const ri = ruas.length; ruas.push(r);
    r.trechos.forEach((t) => {
      const it = { i: itens.length, r: ri, nome: r.nome, cep: t.cep, bairro: t.bairro, sub: r.sub, nMin: t.nMin, nMax: t.nMax, pts: t.pts };
      itens.push(it); r.itens.push(it.i);
      if (it.cep) { if (!porCep.has(it.cep)) porCep.set(it.cep, []); porCep.get(it.cep).push(it.i); }
    });
  });
  INDICE = { base, ruas, itens, porCep };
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

const saida = (it, extra = {}) => ({ i: it.i, nome: it.nome, cep: it.cep, bairro: it.bairro, sub: it.sub, ...extra });

/**
 * Busca ruas pelo nome. q = o que a pessoa digitou. Opções: subs (siglas das subprefeituras dos últimos leads, mais recente
 * primeiro), gps {lat,lng} do aparelho, limite (8). Devolve [{i,nome,cep,bairro,sub,outros}]: uma linha por rua (o trecho
 * mais perto do GPS, ou o do começo da rua); outros = quantos CEPs a mais a rua tem (o número escolhe o certo).
 */
export function buscarRuas(q, { subs = [], gps = null, limite = 8 } = {}) {
  if (!INDICE) return [];
  const cruas = normalizar(q).split(' ').filter(Boolean);
  // "m boi" vira "mboi": letra solta gruda na palavra seguinte (M'Boi digitado com espaço). Como a viela codificada tem letra
  // solta de verdade ("B S Dez Três Q..."), a busca tenta também sem grudar e fica com o melhor.
  const juntas = [];
  for (let k = 0; k < cruas.length; k++) {
    if (cruas[k].length === 1 && cruas[k] !== 'e' && cruas[k] !== 'r' && cruas[k + 1]) { juntas.push(cruas[k] + cruas[k + 1]); k++; } else juntas.push(cruas[k]);
  }
  const disseTipo = cruas.some((t) => TIPO_DITO.has(t));
  const ABREV = { r: 'rua', av: 'avenida', tv: 'travessa', trav: 'travessa', est: 'estrada' };
  const tipoQ = cruas.filter((t) => TIPO_DITO.has(t)).map((t) => ABREV[t] || t)[0];
  const variantes = [juntas.filter((t) => !IGNORAR.has(t))];
  if (juntas.length !== cruas.length) variantes.push(cruas.filter((t) => !IGNORAR.has(t)));
  if (!variantes[0].length && disseTipo) variantes.push(cruas.filter((t) => !TIPO_DITO.has(t))); // "travessa e": o "e" é o nome
  // Menos de 3 letras só vale com o tipo dito ("rua a", "travessa cg") e aí a palavra tem que ser igual.
  const validas = variantes.filter((v) => v.length && (v.join('').length >= 3 || disseTipo));
  if (!validas.length) return [];
  const achados = [];
  for (const r of INDICE.ruas) {
    let melhorCusto = null;
    for (const palavras of validas) {
      const curto = palavras.join('').length < 3;
      let custo = 0; const usadas = new Set(); let ok = true;
      for (const p of palavras) {
        let melhor = null; let qual = -1;
        for (let k = 0; k < r.toks.length; k++) {
          if (usadas.has(k)) continue;
          const c = curto ? (r.toks[k] === p ? 0 : null) : casaPalavra(p, r.toks[k]);
          if (c != null && (melhor == null || c < melhor)) { melhor = c; qual = k; if (c === 0) break; }
        }
        if (melhor == null) { ok = false; break; }
        usadas.add(qual); custo += melhor + (qual === 0 ? 0 : 0.3); // casar a 1ª palavra da rua conta um pouco mais
      }
      if (!ok) continue;
      custo += (r.toks.length - palavras.length) * 0.05; // nome mais curto (mais parecido) primeiro
      if (melhorCusto == null || custo < melhorCusto) melhorCusto = custo;
    }
    if (melhorCusto == null) continue;
    let custo = melhorCusto;
    if (tipoQ && normalizar(r.nome).startsWith(tipoQ + ' ')) custo -= 0.4; // disse "travessa": travessa primeiro
    const s = subs.indexOf(r.sub);
    if (s >= 0) custo -= 1.5 - Math.min(s, 4) * 0.2; // mesma subprefeitura dos últimos leads
    if (gps && r.ref) custo += Math.min(distM(gps, r.ref) / 1000, 10) * 0.25; // perto do GPS
    achados.push([custo, r]);
  }
  achados.sort((a, b) => a[0] - b[0] || a[1].nome.localeCompare(b[1].nome));
  return achados.slice(0, limite).map(([, r]) => {
    let it = INDICE.itens[r.itens[0]];
    if (gps && r.itens.length > 1) {
      let melhor = Infinity;
      for (const i of r.itens) {
        const pos = posicaoCasa(i, '');
        const d = pos ? distM(gps, pos) : Infinity;
        if (d < melhor) { melhor = d; it = INDICE.itens[i]; }
      }
    }
    return saida(it, { outros: r.itens.length - 1 });
  });
}

/** v0.6 (14.3): índice da rua na base (`r` das portas) a partir do trecho escolhido na busca (`i`). */
export function ruaDoItem(i, indice = INDICE) {
  const it = indice && indice.itens[i];
  return it ? it.r : null;
}

/**
 * v0.6: ruas que passam a até raioM de um ponto (algum vértice da linha ou âncora do IBGE). Usado na demonstração das
 * portas e para sugerir a rua no "Bater porta fora da lista". Devolve [{r, i, nome, bairro, cep, nMin, nMax, dist}] por distância.
 */
export function ruasPerto(ponto, raioM = 200, indice = INDICE) {
  if (!indice || !ponto) return [];
  const out = [];
  indice.ruas.forEach((r, k) => {
    let melhor = Infinity;
    for (const s of r.segs) for (const p of s.pts) { const d = distM(ponto, p); if (d < melhor) melhor = d; }
    if (melhor === Infinity) {
      for (const i of r.itens) {
        for (const a of indice.itens[i].pts) {
          const d = distM(ponto, { lat: indice.base[0] + a[1] / 1e5, lng: indice.base[1] + a[2] / 1e5 }); if (d < melhor) melhor = d;
        }
      }
    }
    if (melhor > raioM) return;
    const com = r.segs.filter((s) => s.fim > 0);
    const it = indice.itens[r.itens[0]];
    const nMin = com.length ? Math.min(...com.map((s) => Math.min(s.ini, s.fim))) : it.nMin;
    const nMax = com.length ? Math.max(...com.map((s) => Math.max(s.ini, s.fim))) : it.nMax;
    out.push({ r: k, i: it.i, nome: r.nome, bairro: it.bairro, cep: it.cep, nMin, nMax, dist: Math.round(melhor) });
  });
  return out.sort((a, b) => a.dist - b.dist);
}

/** CEP digitado (8 números) → ruas daquele CEP, em ordem de nome. [] se não for CEP ou não estiver na lista. */
export function buscarPorCep(cep) {
  if (!INDICE) return [];
  const d = String(cep || '').replace(/\D/g, '');
  if (d.length !== 8) return [];
  return (INDICE.porCep.get(d) || []).map((i) => saida(INDICE.itens[i])).sort((a, b) => a.nome.localeCompare(b.nome));
}

/** Acha o trecho pelo nome + CEP (para recalcular a posição na correção). */
export function acharRua(nome, cep) {
  if (!INDICE) return null;
  const c = String(cep || '').replace(/\D/g, '');
  const lista = c ? (INDICE.porCep.get(c) || []).map((i) => INDICE.itens[i]) : INDICE.itens;
  const it = lista.find((x) => x.nome === nome) || lista.find((x) => normalizar(x.nome) === normalizar(nome));
  return it ? saida(it) : null;
}

/**
 * O número cai em outro CEP da mesma rua? Devolve o trecho certo (ou o mesmo). Usado quando a rua foi escolhida pelo nome:
 * a pessoa digita o número e o CEP/bairro acompanham. Só troca se a faixa do trecho atual não cobre o número e a de outro cobre.
 */
export function trechoDoNumero(i, numero) {
  const it = INDICE && INDICE.itens[i];
  if (!it) return null;
  const n = parseInt((String(numero || '').match(/\d+/) || [''])[0], 10);
  const r = INDICE.ruas[it.r];
  if (!Number.isFinite(n) || r.itens.length < 2 || (it.nMax && n >= it.nMin && n <= it.nMax)) return saida(it);
  const outro = r.itens.map((k) => INDICE.itens[k]).find((x) => x.nMax && n >= x.nMin && n <= x.nMax);
  return saida(outro || it);
}

/** Âncoras do IBGE: ponto do número, ou interpolação entre os dois vizinhos. null se o número está fora da faixa. */
function pelasAncoras(pts, n, base) {
  const pt = (p) => arred({ lat: base[0] + p[1] / 1e5, lng: base[1] + p[2] / 1e5 });
  if (!pts.length || n < pts[0][0] || n > pts[pts.length - 1][0]) return null;
  for (let k = 0; k < pts.length; k++) {
    const b = pts[k];
    if (n === b[0]) return pt(b);
    if (k && n > pts[k - 1][0] && n < b[0]) {
      const a = pts[k - 1]; const f = (n - a[0]) / (b[0] - a[0]);
      return pt([n, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f]);
    }
  }
  return null;
}

/** Numeração oficial do GeoSampa: segmento que cobre o número (anda na linha na proporção) ou a ponta mais próxima. */
function pelosSegmentos(segs, n) {
  let perto = null;
  for (const s of segs) {
    if (!(s.fim > 0)) continue;
    if (n >= s.ini && n <= s.fim) return arred(aoLongo(s.pts, s.fim > s.ini ? (n - s.ini) / (s.fim - s.ini) : 0.5));
    const d = n < s.ini ? s.ini - n : n - s.fim;
    if (!perto || d < perto[0]) perto = [d, n < s.ini ? s.pts[0] : s.pts[s.pts.length - 1]];
  }
  return perto ? arred(perto[1]) : null;
}

/**
 * Posição da casa (11.2). 1º os endereços reais do IBGE daquele CEP na rua (âncoras: número igual ou interpolação entre os
 * dois vizinhos); depois os dos outros CEPs da mesma rua; fora da faixa das âncoras, a numeração oficial do GeoSampa ao longo
 * da linha; sem nada disso, a âncora mais próxima pelo número ou o meio da rua. Sem número digitado: meio da faixa do CEP
 * escolhido (ou da rua). Devolve {lat,lng} ou null.
 */
export function posicaoCasa(i, numero, indice = INDICE) {
  const it = indice && indice.itens[i];
  if (!it) return null;
  const r = indice.ruas[it.r]; const base = indice.base;
  const outros = r.itens.filter((k) => k !== i).map((k) => indice.itens[k]);
  const todas = [it, ...outros].filter((x) => x.pts.length);
  const pt = (p) => arred({ lat: base[0] + p[1] / 1e5, lng: base[1] + p[2] / 1e5 });
  let n = parseInt((String(numero || '').match(/\d+/) || [''])[0], 10);
  if (!Number.isFinite(n) || n <= 0) {
    const a = todas[0] && todas[0].pts;
    if (it.nMax) n = Math.round((it.nMin + it.nMax) / 2);
    else if (a && a[a.length - 1][0] > 0) n = Math.round((a[0][0] + a[a.length - 1][0]) / 2);
    else if (r.temNum) {
      const com = r.segs.filter((s) => s.fim > 0);
      n = Math.round((Math.min(...com.map((s) => s.ini)) + Math.max(...com.map((s) => s.fim))) / 2);
    } else n = NaN;
  }
  if (Number.isFinite(n)) {
    let p = pelasAncoras(it.pts, n, base);
    if (!p) { // outro CEP da mesma rua cuja faixa cobre o número
      const cobre = outros.filter((x) => x.pts.length).sort((a, b) => ((b.nMin <= n && n <= b.nMax) - (a.nMin <= n && n <= a.nMax)));
      for (const x of cobre) { p = pelasAncoras(x.pts, n, base); if (p) break; }
    }
    if (!p && r.temNum) p = pelosSegmentos(r.segs, n);
    if (p) return p;
    if (todas.length) { // fora da faixa e sem numeração oficial: a âncora da ponta mais perto pelo número
      let melhor = null;
      for (const x of todas) for (const q of [x.pts[0], x.pts[x.pts.length - 1]]) if (!melhor || Math.abs(n - q[0]) < Math.abs(n - melhor[0])) melhor = q;
      return pt(melhor);
    }
  } else if (todas.length) return pt(todas[0].pts[0]);
  if (r.segs.length) { // sem numeração e sem ponto do IBGE: meio do maior segmento
    const vao = (s) => distM(s.pts[0], s.pts[s.pts.length - 1]);
    const maior = r.segs.filter((s) => s.pts.length).sort((a, b) => vao(b) - vao(a))[0];
    return maior ? arred(aoLongo(maior.pts, 0.5)) : null;
  }
  return null;
}
