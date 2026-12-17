// QR Code feito no próprio app (v0.7, contrato 15.2): o link oficial de regularização vira QR na tela do vendedor,
// sem serviço externo e sem biblioteca de fora. Modo byte (UTF-8), correção M, versões 1 a 15, máscara escolhida pela
// penalidade da norma (ISO/IEC 18004). Algoritmo no mesmo desenho do "QR Code generator" de Project Nayuki (licença MIT),
// reescrito aqui só com o necessário.

const ECC_M = [-1, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24]; // códigos de correção por bloco (nível M)
const BLOCOS_M = [-1, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10];           // número de blocos (nível M)
const VERSAO_MAX = 15;

function modulosBrutos(v) {
  let r = (16 * v + 128) * v + 64;
  if (v >= 2) { const n = Math.floor(v / 7) + 2; r -= (25 * n - 10) * n - 55; if (v >= 7) r -= 36; }
  return r;
}
const palavrasDeDados = (v) => Math.floor(modulosBrutos(v) / 8) - ECC_M[v] * BLOCOS_M[v];

function posAlinhamento(v) {
  if (v === 1) return [];
  const n = Math.floor(v / 7) + 2;
  const tam = v * 4 + 17;
  const passo = Math.ceil((v * 4 + 4) / (n * 2 - 2)) * 2;
  const out = [6];
  for (let p = tam - 7; out.length < n; p -= passo) out.splice(1, 0, p);
  return out;
}

// ---------- Reed-Solomon em GF(256), polinômio 0x11D ----------
function mul(x, y) {
  let z = 0;
  for (let i = 7; i >= 0; i--) { z = (z << 1) ^ ((z >>> 7) * 0x11d); z ^= ((y >>> i) & 1) * x; }
  return z & 0xff;
}
function divisor(grau) {
  const r = new Array(grau).fill(0); r[grau - 1] = 1;
  let raiz = 1;
  for (let i = 0; i < grau; i++) {
    for (let j = 0; j < r.length; j++) { r[j] = mul(r[j], raiz); if (j + 1 < r.length) r[j] ^= r[j + 1]; }
    raiz = mul(raiz, 0x02);
  }
  return r;
}
function resto(dados, div) {
  const r = new Array(div.length).fill(0);
  for (const b of dados) {
    const f = b ^ r.shift(); r.push(0);
    div.forEach((c, i) => { r[i] ^= mul(c, f); });
  }
  return r;
}

function utf8(texto) {
  if (typeof TextEncoder !== 'undefined') return [...new TextEncoder().encode(texto)];
  return [...unescape(encodeURIComponent(texto))].map((c) => c.charCodeAt(0));
}

/**
 * Matriz do QR (true = módulo escuro) para um texto. Lança erro se o texto não couber na versão 15 (~410 bytes).
 * Devolve { tamanho, versao, mascara, modulos: boolean[linha][coluna] }.
 */
export function gerarQR(texto) {
  const bytes = utf8(String(texto));
  let v = 1;
  for (; v <= VERSAO_MAX; v++) if (4 + (v < 10 ? 8 : 16) + bytes.length * 8 <= palavrasDeDados(v) * 8) break;
  if (v > VERSAO_MAX) throw new Error('Texto longo demais para o QR');
  const capBits = palavrasDeDados(v) * 8;
  const bits = [];
  const por = (val, n) => { for (let i = n - 1; i >= 0; i--) bits.push((val >>> i) & 1); };
  por(0b0100, 4); por(bytes.length, v < 10 ? 8 : 16); bytes.forEach((b) => por(b, 8));
  por(0, Math.min(4, capBits - bits.length));
  por(0, (8 - (bits.length % 8)) % 8);
  for (let pad = 0xec; bits.length < capBits; pad ^= 0xec ^ 0x11) por(pad, 8);
  const dados = [];
  for (let i = 0; i < bits.length; i += 8) dados.push(bits.slice(i, i + 8).reduce((a, b) => (a << 1) | b, 0));

  // blocos + correção, intercalados
  const nb = BLOCOS_M[v]; const eccLen = ECC_M[v];
  const brutas = Math.floor(modulosBrutos(v) / 8);
  const curtos = nb - (brutas % nb);
  const tamCurto = Math.floor(brutas / nb);
  const div = divisor(eccLen);
  const blocos = [];
  for (let i = 0, k = 0; i < nb; i++) {
    const d = dados.slice(k, k + tamCurto - eccLen + (i < curtos ? 0 : 1));
    k += d.length;
    const ecc = resto(d, div);
    if (i < curtos) d.push(0);
    blocos.push(d.concat(ecc));
  }
  const final = [];
  for (let i = 0; i < blocos[0].length; i++) {
    for (let j = 0; j < blocos.length; j++) if (i !== tamCurto - eccLen || j >= curtos) final.push(blocos[j][i]);
  }

  const n = v * 4 + 17;
  const mod = Array.from({ length: n }, () => new Array(n).fill(false));
  const fun = Array.from({ length: n }, () => new Array(n).fill(false));
  const set = (x, y, escuro) => { mod[y][x] = !!escuro; fun[y][x] = true; };

  // padrões fixos
  for (let i = 0; i < n; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
  const finder = (cx, cy) => {
    for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
      const d = Math.max(Math.abs(dx), Math.abs(dy)); const x = cx + dx; const y = cy + dy;
      if (x >= 0 && x < n && y >= 0 && y < n) set(x, y, d !== 2 && d !== 4);
    }
  };
  finder(3, 3); finder(n - 4, 3); finder(3, n - 4);
  const al = posAlinhamento(v);
  for (let i = 0; i < al.length; i++) for (let j = 0; j < al.length; j++) {
    if ((i === 0 && j === 0) || (i === 0 && j === al.length - 1) || (i === al.length - 1 && j === 0)) continue;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(al[i] + dx, al[j] + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
  }
  const formato = (mascara) => {
    const d = (0 << 3) | mascara; // nível M = 00
    let r = d;
    for (let i = 0; i < 10; i++) r = (r << 1) ^ ((r >>> 9) * 0x537);
    const b = ((d << 10) | r) ^ 0x5412;
    const bit = (i) => ((b >>> i) & 1) === 1;
    for (let i = 0; i <= 5; i++) set(8, i, bit(i));
    set(8, 7, bit(6)); set(8, 8, bit(7)); set(7, 8, bit(8));
    for (let i = 9; i < 15; i++) set(14 - i, 8, bit(i));
    for (let i = 0; i < 8; i++) set(n - 1 - i, 8, bit(i));
    for (let i = 8; i < 15; i++) set(8, n - 15 + i, bit(i));
    set(8, n - 8, true);
  };
  formato(0);
  if (v >= 7) {
    let r = v;
    for (let i = 0; i < 12; i++) r = (r << 1) ^ ((r >>> 11) * 0x1f25);
    const b = (v << 12) | r;
    for (let i = 0; i < 18; i++) { const bit = ((b >>> i) & 1) === 1; const a = n - 11 + (i % 3); const c = Math.floor(i / 3); set(a, c, bit); set(c, a, bit); }
  }

  // dados em zigue-zague
  let i = 0;
  for (let dir = n - 1; dir >= 1; dir -= 2) {
    if (dir === 6) dir = 5;
    for (let vert = 0; vert < n; vert++) for (let j = 0; j < 2; j++) {
      const x = dir - j; const subindo = ((dir + 1) & 2) === 0; const y = subindo ? n - 1 - vert : vert;
      if (!fun[y][x] && i < final.length * 8) { mod[y][x] = ((final[i >>> 3] >>> (7 - (i & 7))) & 1) === 1; i++; }
    }
  }

  const aplicar = (m) => {
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      if (fun[y][x]) continue;
      let inv;
      switch (m) {
        case 0: inv = (x + y) % 2 === 0; break;
        case 1: inv = y % 2 === 0; break;
        case 2: inv = x % 3 === 0; break;
        case 3: inv = (x + y) % 3 === 0; break;
        case 4: inv = (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0; break;
        case 5: inv = ((x * y) % 2) + ((x * y) % 3) === 0; break;
        case 6: inv = (((x * y) % 2) + ((x * y) % 3)) % 2 === 0; break;
        default: inv = (((x + y) % 2) + ((x * y) % 3)) % 2 === 0;
      }
      if (inv) mod[y][x] = !mod[y][x];
    }
  };
  let melhor = 0; let menor = Infinity;
  for (let m = 0; m < 8; m++) {
    aplicar(m); formato(m);
    const p = penalidade(mod, n);
    if (p < menor) { menor = p; melhor = m; }
    aplicar(m); // desfaz (XOR)
  }
  aplicar(melhor); formato(melhor);
  return { tamanho: n, versao: v, mascara: melhor, modulos: mod };
}

/** Penalidade da norma: corridas de 5+, blocos 2×2, padrão parecido com o localizador e equilíbrio claro/escuro. */
function penalidade(m, n) {
  let p = 0;
  const linha = (get) => {
    let corrida = 1;
    for (let i = 1; i < n; i++) {
      if (get(i) === get(i - 1)) { corrida++; if (corrida === 5) p += 3; else if (corrida > 5) p++; } else corrida = 1;
    }
    for (let i = 0; i + 10 < n; i++) {
      const s = [];
      for (let k = 0; k < 11; k++) s.push(get(i + k) ? 1 : 0);
      const t = s.join('');
      if (t === '10111010000' || t === '00001011101') p += 40;
    }
  };
  for (let y = 0; y < n; y++) linha((x) => m[y][x]);
  for (let x = 0; x < n; x++) linha((y) => m[y][x]);
  let escuros = 0;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    if (m[y][x]) escuros++;
    if (x < n - 1 && y < n - 1 && m[y][x] === m[y][x + 1] && m[y][x] === m[y + 1][x] && m[y][x] === m[y + 1][x + 1]) p += 3;
  }
  const k = Math.ceil(Math.abs(escuros * 20 - n * n * 10) / (n * n)) - 1;
  return p + Math.max(0, k) * 10;
}

/** SVG do QR (fundo branco, 4 módulos de margem). Escala livre pelo CSS (viewBox). */
export function qrSvg(texto, { rotulo = 'QR Code' } = {}) {
  const q = gerarQR(texto);
  const m = 4; const t = q.tamanho + m * 2;
  let d = '';
  for (let y = 0; y < q.tamanho; y++) for (let x = 0; x < q.tamanho; x++) if (q.modulos[y][x]) d += `M${x + m} ${y + m}h1v1h-1z`;
  return `<svg class="qr" viewBox="0 0 ${t} ${t}" role="img" aria-label="${String(rotulo).replace(/"/g, '&quot;')}" shape-rendering="crispEdges" xmlns="http://www.w3.org/2000/svg"><rect width="${t}" height="${t}" fill="#fff"/><path d="${d}" fill="#14231B"/></svg>`;
}
