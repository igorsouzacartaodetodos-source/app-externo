// Demonstração do Mapeamento (v0.6, contrato 14.9 a 14.11): servidor FICTÍCIO em memória para o líder e para as
// "Ruas do dia" do vendedor. Ruas REAIS da base (ruas.json); casas, nomes, telefones, e-mails e CPFs INVENTADOS
// (matrícula SP1NNNNNNNN, telefone (11) 900NN-NNNN, @exemplo.com, CPF com dígito válido gerado por conta).
// As contas fecham em todo nível: casa = filiado + ex; ex = porta de ouro + não visitar; rua → bairro → unidade.
// Gerado por sorteio com semente fixa: abrir de novo dá os mesmos números.
import { carregarRuas, normalizar, posicaoCasa } from './ruas.js';
import { isoLocal } from './util.js';

export const UNIDADES = { MB: "M'Boi Mirim", PA: 'Parelheiros' };
const subDe = (u) => (/parel|^pa$/i.test(String(u || '')) ? 'PA' : 'MB');
// O vendedor da demonstração do app (TG99) e o time do líder (lider-demo.js).
const TIME = ['Bruno', 'Tânia', 'Léo'];
const NOMES = ['Maria', 'José', 'Francisca', 'Antônio', 'Luiza', 'Paulo', 'Sandra', 'Carlos', 'Rosa', 'Marcos', 'Helena', 'Pedro',
  'Cláudia', 'Sebastião', 'Aparecida', 'Raimundo', 'Teresa', 'Benedito', 'Márcia', 'Jorge', 'Irene', 'Valter', 'Sônia', 'Osvaldo',
  'Rosângela', 'Edson', 'Valdirene', 'Gilberto', 'Neide', 'Wagner', 'Sueli', 'Reinaldo'];
const SOBRENOMES = ['Silva', 'Santos', 'Oliveira', 'Souza', 'Lima', 'Pereira', 'Costa', 'Rodrigues', 'Almeida', 'Nascimento', 'Ferreira',
  'Barbosa', 'Moreira', 'Teixeira', 'Mendes', 'Farias', 'Prado', 'Sales', 'Brito', 'Moura', 'Aguiar', 'Duarte', 'Queiroz', 'Campos'];
const MOTIVOS = ['Inadimplência', 'Inadimplência', 'Pediu cancelamento', 'Não usava os serviços', 'Insatisfação', 'Achou caro'];
// Mesmos textos que o portas.py grava em `fora` (vocabulário 14.12)
const FORA = ['Refiliado (cadastro ativo com o mesmo CPF)', 'Motivo da desfiliação: Mudança de residência', 'Motivo da desfiliação: Falecimento', 'Em negociação com a equipe interna (Sílvia)'];
const PAGAMENTOS = ['Boleto', 'Cartão de crédito', 'Débito em conta', 'Pix'];
const RESULTADOS = ['ninguem', 'ninguem', 'sem_interesse', 'ninguem', 'conversou', 'sem_interesse', 'ja_filiado', 'ninguem', 'nao_existe'];
const CENTRO = { MB: { lat: -23.6720, lng: -46.7620 }, PA: { lat: -23.8200, lng: -46.7300 } };

const p0 = (n, t = 2) => String(n).padStart(t, '0');
const diaTxt = (d) => `${d.getFullYear()}-${p0(d.getMonth() + 1)}-${p0(d.getDate())}`;
function sorteio(semente) { let x = (semente % 2147483646) + 1; return () => { x = (x * 16807) % 2147483647; return (x - 1) / 2147483646; }; }
function cpfFicticio(base9) {
  const c = String(base9).padStart(9, '0').split('').map(Number);
  for (const t of [9, 10]) { let s = 0; for (let i = 0; i < t; i++) s += c[i] * (t + 1 - i); c.push(((s * 10) % 11) % 10); }
  return c.join('');
}
const distM = (a, b) => { const dy = (a.lat - b.lat) * 110574; const dx = (a.lng - b.lng) * 111320 * Math.cos((a.lat * Math.PI) / 180); return Math.sqrt(dx * dx + dy * dy); };
function aoLongo(pts, f) {
  if (pts.length === 1) return pts[0];
  const L = []; let tot = 0;
  for (let k = 1; k < pts.length; k++) { const d = distM(pts[k - 1], pts[k]); L.push(d); tot += d; }
  let alvo = tot * Math.min(1, Math.max(0, f));
  for (let k = 1; k < pts.length; k++) {
    const d = L[k - 1];
    if (alvo <= d || k === pts.length - 1) { const t = d ? Math.min(1, alvo / d) : 0; const a = pts[k - 1]; const b = pts[k]; return { lat: a.lat + (b.lat - a.lat) * t, lng: a.lng + (b.lng - a.lng) * t }; }
    alvo -= d;
  }
  return pts[pts.length - 1];
}
const mediana = (l) => { const s = l.slice().sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : null; };
/** Dia útil `n` dias atrás (sem sábado e domingo), às h:m. */
function diaUtilAtras(n, h, m) {
  const d = new Date(); d.setHours(h, m, 0, 0);
  let k = 0;
  while (k < n || d.getDay() === 0 || d.getDay() === 6) { d.setDate(d.getDate() - 1); if (d.getDay() !== 0 && d.getDay() !== 6) k++; }
  return d;
}

// ---------- geometria das ruas (pública: é a mesma base do app) ----------
function geoRua(rua) {
  const vistos = new Set(); const linhas = [];
  for (const s of rua.segs) {
    if (s.pts.length < 2) continue;
    const k = `${s.ini}|${s.fim}|${s.pts[0].lat.toFixed(5)}`;
    if (vistos.has(k)) continue; vistos.add(k); linhas.push(s);
  }
  if (!linhas.length) return null;
  let comp = 0; let maior = linhas[0]; let compMaior = 0;
  for (const s of linhas) {
    let c = 0; for (let k = 1; k < s.pts.length; k++) c += distM(s.pts[k - 1], s.pts[k]);
    comp += c; if (c > compMaior) { compMaior = c; maior = s; }
  }
  const com = linhas.filter((s) => s.fim > 0);
  if (!com.length) return null;
  const nMin = Math.max(1, Math.min(...com.map((s) => Math.min(s.ini, s.fim))));
  const nMax = Math.max(...com.map((s) => Math.max(s.ini, s.fim)));
  if (!(nMax > nMin + 6)) return null;
  return { comp, meio: aoLongo(maior.pts, 0.5), nMin, nMax };
}
function bairroDe(rua, idx) {
  const c = new Map();
  for (const i of rua.itens) { const b = idx.itens[i].bairro; if (b) c.set(b, (c.get(b) || 0) + 1); }
  let melhor = ''; let n = 0;
  for (const [b, k] of c) if (k > n) { melhor = b; n = k; }
  return melhor;
}

// ---------- a unidade inteira (números por rua; as casas só quando pedem a rua) ----------
const UNI = {};
let INDICE = null;

function gerarUnidade(idx, sub) {
  const rnd = sorteio(sub === 'MB' ? 161226 : 261226);
  const ruas = [];
  idx.ruas.forEach((rua, r) => {
    if (rua.sub !== sub || !rua.temNum) return;
    const g = geoRua(rua); if (!g) return;
    const bairro = bairroDe(rua, idx); if (!bairro) return;
    const dens = 3 + rnd() * 9;                                   // casas por 100 m de rua
    const cabe = Math.max(2, Math.floor((g.nMax - g.nMin + 2) / 3));
    const casas = Math.max(2, Math.min(cabe, 900, Math.round((g.comp / 100) * dens)));
    const filiados = Math.max(1, Math.round(casas * (0.45 + rnd() * 0.2)));
    const ex = casas - filiados;
    const alvos = Math.round(ex * (0.55 + rnd() * 0.2));
    const atraso = Math.max(filiados >= 6 ? 1 : 0, Math.round(filiados * rnd() * 0.12)); // toda rua com 6+ filiados tem pelo menos 1 em atraso (para a demonstração mostrar a etiqueta)
    const sem_posicao = rnd() < 0.12 ? 1 + Math.floor(rnd() * 2) : 0;
    ruas.push({ r, rua: rua.nome, bairro, unidade: UNIDADES[sub], filiados, ex, alvos, atraso, sem_posicao, lat: +g.meio.lat.toFixed(6), lng: +g.meio.lng.toFixed(6), nMin: g.nMin, nMax: g.nMax, cep: idx.itens[rua.itens[0]].cep || '' });
  });
  // bairros: centro = mediana dos meios das ruas
  const porB = new Map();
  for (const x of ruas) { if (!porB.has(x.bairro)) porB.set(x.bairro, []); porB.get(x.bairro).push(x); }
  const bairros = [...porB].map(([bairro, rs]) => ({
    bairro, unidade: UNIDADES[sub], filiados: rs.reduce((s, x) => s + x.filiados, 0), ex: rs.reduce((s, x) => s + x.ex, 0),
    alvos: rs.reduce((s, x) => s + x.alvos, 0), atraso: rs.reduce((s, x) => s + x.atraso, 0), sem_posicao: rs.reduce((s, x) => s + x.sem_posicao, 0),
    lat: mediana(rs.map((x) => x.lat)), lng: mediana(rs.map((x) => x.lng)), ruas: rs.length,
  }));
  // onde a equipe trabalhou: os 3 bairros (com 15+ ruas) mais perto do centro da demonstração
  const trabalho = new Set(bairros.filter((b) => b.ruas >= 15).sort((a, b) => distM(a, CENTRO[sub]) - distM(b, CENTRO[sub])).slice(0, 3).map((b) => b.bairro));
  for (const x of ruas) {
    const s = rnd(); const t = rnd();
    let sit = 'nao_iniciada';
    if (trabalho.has(x.bairro)) sit = s < 0.16 ? 'concluida' : s < 0.42 ? 'em_andamento' : 'nao_iniciada';
    else if (s < 0.012) sit = 'em_andamento';
    if (!x.alvos) sit = 'nao_iniciada';
    const batidos = sit === 'concluida' ? x.alvos : sit === 'em_andamento' ? Math.max(1, Math.min(x.alvos - 1, Math.round(x.alvos * (0.25 + t * 0.5)))) : 0;
    if (sit === 'em_andamento' && x.alvos === 1) sit = 'concluida';
    x.situacao = sit; x.alvos_batidos = sit === 'concluida' ? x.alvos : batidos; x.alvos_faltam = x.alvos - x.alvos_batidos;
    x.por = x.alvos_batidos ? (rnd() < 0.45 ? [TIME[Math.floor(rnd() * 3)]] : [TIME[0], TIME[1]]) : [];
    x.dias_ult = 1 + Math.floor(rnd() * 9);
    x.ultima_batida_em = x.alvos_batidos ? isoLocal(diaUtilAtras(x.dias_ult, 9 + Math.floor(rnd() * 8), Math.floor(rnd() * 60))) : null;
    x.retornos = sit === 'em_andamento' ? Math.floor(rnd() * 4) : 0;
  }
  const out = { sub, ruas, porR: new Map(ruas.map((x) => [x.r, x])), bairros, trabalho, casas: new Map() };
  return out;
}

/** Monta (uma vez) a unidade fictícia. idx = ruas.json já montado (testes); no app carrega o ruas.json. */
export async function unidadeDemo(unidade = 'MB', indice = null) {
  if (/^todas$/i.test(String(unidade))) {
    // gestão com as duas unidades: a mesma base, junta (o índice r da rua é único na base inteira)
    if (UNI.TODAS) return UNI.TODAS;
    const [a, b] = [await unidadeDemo('MB', indice), await unidadeDemo('PA', indice)];
    if (!a || !b) return null;
    UNI.TODAS = { sub: 'TODAS', ruas: [...a.ruas, ...b.ruas], porR: new Map([...a.porR, ...b.porR]), bairros: [...a.bairros, ...b.bairros], trabalho: new Set([...a.trabalho, ...b.trabalho]), casas: a.casas };
    for (const [k, v] of b.casas) UNI.TODAS.casas.set(k, v);
    b.casas = UNI.TODAS.casas;
    return UNI.TODAS;
  }
  const sub = subDe(unidade);
  if (UNI[sub]) return UNI[sub];
  const idx = indice || INDICE || (await carregarRuas());
  if (!idx) return null;
  INDICE = idx;
  UNI[sub] = gerarUnidade(idx, sub);
  return UNI[sub];
}

// ---------- casas de uma rua ----------
const TIPOS_NUM = (n) => (n % 2 === 0 ? 'par' : 'impar');
function numerosDoLado(nMin, nMax, cnt, par, rnd) {
  const out = []; let ant = 0;
  for (let j = 0; j < cnt; j++) {
    let n = Math.round(nMin + ((j + 0.3 + rnd() * 0.4) * (nMax - nMin)) / cnt);
    if ((n % 2 === 0) !== par) n += 1;
    if (n <= ant) n = ant + 2;
    out.push(n); ant = n;
  }
  return out;
}
/** Casas da rua (número, tipo, batida). Sem nome nem posição: barato, serve para o contador e o "onde parou". */
function casasDaRua(U, x) {
  if (U.casas.has(x.r)) return U.casas.get(x.r);
  const rnd = sorteio(x.r * 7919 + 17);
  const n = x.filiados + x.ex;
  const nPar = Math.ceil(n / 2);
  const nums = [...numerosDoLado(x.nMin, x.nMax, nPar, true, rnd), ...numerosDoLado(x.nMin, x.nMax, n - nPar, false, rnd)].sort((a, b) => a - b);
  const tipos = [...Array(x.filiados).fill('fil'), ...Array(x.alvos).fill('ouro'), ...Array(x.ex - x.alvos).fill('nv')];
  for (let k = tipos.length - 1; k > 0; k--) { const j = Math.floor(rnd() * (k + 1)); [tipos[k], tipos[j]] = [tipos[j], tipos[k]]; }
  const casas = nums.map((num, j) => ({ j, num, t: tipos[j], batida: null }));
  // em atraso: os primeiros `atraso` filiados
  casas.filter((c) => c.t === 'fil').slice(0, x.atraso).forEach((c) => { c.atraso = true; });
  // batidas: das portas de ouro de menor número, alternando os lados (o "onde parou" anda dos dois lados)
  const par = casas.filter((c) => c.t === 'ouro' && c.num % 2 === 0); const imp = casas.filter((c) => c.t === 'ouro' && c.num % 2 === 1);
  const ordem = []; for (let k = 0; k < Math.max(par.length, imp.length); k++) { if (par[k]) ordem.push(par[k]); if (imp[k]) ordem.push(imp[k]); }
  const batidas = ordem.slice(0, x.alvos_batidos);
  batidas.forEach((c, k) => {
    const atras = Math.min(x.dias_ult + Math.floor((batidas.length - 1 - k) / 3), x.dias_ult + 9);
    c.batida = { em: isoLocal(diaUtilAtras(atras, 9 + (k % 8), (k * 13) % 60)), resultado: RESULTADOS[(x.r + k) % RESULTADOS.length], vendedor_nome: x.por[k % x.por.length] || TIME[0] };
  });
  if (batidas.length) x.ultima_batida_em = batidas.map((c) => c.batida.em).sort().pop();
  U.casas.set(x.r, casas);
  return casas;
}
function ondeParou(casas) {
  const lado = (l) => (l.length ? { de: Math.min(...l), ate: Math.max(...l) } : null);
  const nums = casas.filter((c) => c.batida).map((c) => c.num);
  return { lado_par: lado(nums.filter((n) => n % 2 === 0)), lado_impar: lado(nums.filter((n) => n % 2 === 1)), numeros_batidos: new Set(nums).size };
}
/** Progresso da rua (14.4) no formato do rua_progresso. */
export function progressoDemo(U, x) {
  const casas = casasDaRua(U, x);
  const op = ondeParou(casas);
  return {
    numeros_batidos: op.numeros_batidos, lado_par: op.lado_par, lado_impar: op.lado_impar, ultima_batida_em: x.ultima_batida_em,
    por: x.por.slice(), alvos_total: x.alvos, alvos_batidos: x.alvos_batidos, alvos_faltam: x.alvos_faltam, retornos: x.retornos,
    situacao: x.situacao,
  };
}

/** Registro 14.1 de cada casa (com o CPF à parte, em _cpf, que nunca sai na lista). */
function portasDaRua(U, x) {
  const casas = casasDaRua(U, x);
  if (casas[0] && casas[0].p) return casas.map((c) => c.p);
  const idx = INDICE; const rua = idx.ruas[x.r];
  const hoje = new Date();
  casas.forEach((c) => {
    const rnd = sorteio(x.r * 104729 + c.j * 31 + 5);
    const seq = x.r * 1000 + c.j;                                      // matrícula única por rua e casa
    const iNome = (x.r * 7 + c.j * 5) % NOMES.length;
    const nome = `${NOMES[iNome]} ${SOBRENOMES[(x.r + c.j * 3) % SOBRENOMES.length]} ${SOBRENOMES[(x.r * 3 + c.j * 7 + 1) % SOBRENOMES.length]}`;
    const st = c.t === 'fil' ? 'filiado' : 'ex';
    const nasc = new Date(1950 + Math.floor(rnd() * 46), Math.floor(rnd() * 12), 1 + Math.floor(rnd() * 27));
    const fil = new Date(2014 + Math.floor(rnd() * 10), Math.floor(rnd() * 12), 1 + Math.floor(rnd() * 27));
    const des = new Date(hoje); des.setDate(1); des.setMonth(des.getMonth() - 1 - Math.floor(rnd() * rnd() * 40)); des.setDate(1 + Math.floor(rnd() * 27));
    const meses = st === 'filiado' ? Math.max(1, Math.round((hoje - fil) / (30.4 * 86400000))) : Math.max(1, Math.round((des - fil) / (30.4 * 86400000)));
    const it = rua.itens.map((i) => idx.itens[i]).find((t) => t.nMax && c.num >= t.nMin && c.num <= t.nMax) || idx.itens[rua.itens[0]];
    const pos = posicaoCasa(it.i, String(c.num), idx);
    const cpf = cpfFicticio(410000000 + seq * 7 % 89999999);
    const p = {
      m: `SP1${p0(seq, 8)}`, n: nome, st, r: x.r, rua: x.rua, num: String(c.num), comp: rnd() < 0.15 ? `Casa ${1 + Math.floor(rnd() * 3)}` : '',
      bai: x.bairro, cep: it.cep || x.cep, lat: pos ? pos.lat : null, lng: pos ? pos.lng : null,
      tel: `11900${p0((x.r * 37 + c.j * 101) % 1000000, 6)}`, email: rnd() < 0.55 ? `cliente${p0(seq % 100000, 5)}@exemplo.com` : '',
      nasc: diaTxt(nasc), sexo: iNome % 2 === 0 ? 'F' : 'M', fil: diaTxt(fil), des: st === 'filiado' ? '' : diaTxt(des),
      mot: st === 'filiado' ? '' : MOTIVOS[(x.r + c.j) % MOTIVOS.length], meses, dep: Math.floor(rnd() * 4),
      pag: PAGAMENTOS[(x.r + c.j) % PAGAMENTOS.length],
      fin: st === 'filiado' ? (c.atraso ? 'Mensalidade em atraso' : 'Em dia') : (rnd() < 0.4 ? 'Mensalidades em aberto' : 'Sem pendência'),
      cpf_m: `•••.•••.•••-${cpf.slice(9)}`, alvo: c.t === 'ouro', fora: '', interna: '', atraso: !!c.atraso,
      ultima_batida: c.batida ? { ...c.batida } : null, _cpf: cpf,
    };
    if (c.atraso) { const d = new Date(hoje); d.setMonth(d.getMonth() - 1 - (c.j % 3)); d.setDate(10); p.atraso_desde = diaTxt(d); }
    if (c.t === 'nv') { p.fora = FORA[(x.r + c.j) % FORA.length]; if (/Sílvia/.test(p.fora)) p.interna = 'Sílvia'; }
    c.p = p;
  });
  return casas.map((c) => c.p);
}

// ---------- respostas do "servidor" (formatos de 14.9 a 14.11) ----------
const erro = (codigo, mensagem) => ({ ok: false, erro: { codigo, mensagem } });
const semCpf = ({ _cpf, ...p }) => JSON.parse(JSON.stringify(p));
const naBbox = (b, lat, lng) => !b || (lat != null && lng != null && lat >= b[0] && lat <= b[2] && lng >= b[1] && lng <= b[3]);
const soma = (itens) => itens.reduce((a, i) => { a.filiados += i.filiados; a.ex += i.ex; a.alvos += i.alvos; return a; }, { filiados: 0, ex: 0, alvos: 0 });
function ruaResumo(U, x) {
  const pr = progressoDemo(U, x);
  return {
    r: x.r, rua: x.rua, bairro: x.bairro, unidade: x.unidade, filiados: x.filiados, ex: x.ex, alvos: x.alvos, atraso: x.atraso,
    sem_posicao: x.sem_posicao, lat: x.lat, lng: x.lng, situacao: x.situacao, alvos_batidos: x.alvos_batidos, alvos_faltam: x.alvos_faltam,
    ultima_batida_em: x.ultima_batida_em, lado_par: pr.lado_par, lado_impar: pr.lado_impar, por: pr.por, retornos: x.retornos,
    n_min: x.nMin, n_max: x.nMax, cep: x.cep,
  };
}
function retornosDaRua(U, x) {
  if (!x.retornos) return [];
  const casas = casasDaRua(U, x).filter((c) => c.batida);
  const temps = ['quente', 'morno', 'frio'];
  return casas.slice(-x.retornos).map((c, k) => {
    const d = new Date(); d.setDate(d.getDate() + 1 + k); if (d.getDay() === 6) d.setDate(d.getDate() + 2); if (d.getDay() === 0) d.setDate(d.getDate() + 1);
    d.setHours([18, 10, 17][k % 3], [0, 0, 30][k % 3], 0, 0);
    return { numero: String(c.num), vendedor_nome: c.batida.vendedor_nome, quando: isoLocal(d), temperatura: temps[k % 3] };
  });
}
const itemLista = (p) => ({
  m: p.m, n: p.n, st: p.st, alvo: p.alvo, fora: p.fora, interna: p.interna, r: p.r, rua: p.rua, num: p.num, comp: p.comp, bai: p.bai,
  lat: p.lat, lng: p.lng, ultima_batida: p.ultima_batida ? { ...p.ultima_batida } : null,
  mot: p.mot, des: p.des, meses: p.meses, dep: p.dep, pag: p.pag, atraso: p.atraso,
});

// ---------- filtros do 14.10/14.11 (o mesmo que o servidor faz) ----------
const FX_DES = { ate_3m: [0, 3], '3a6m': [3, 6], '6a12m': [6, 12], '1a2a': [12, 24], mais_2a: [24, 1e9] };
const FX_MESES = { ate_3: [0, 3], '3a6': [3, 6], '6a12': [6, 12], '12a24': [12, 24], mais_24: [24, 1e9] };
const TIPOS = ['todos', 'ex', 'filiado', 'alvo', 'atraso', 'migrado'];
function mesesAte(txt) {
  const d = new Date(`${String(txt).slice(0, 10)}T12:00:00`); if (Number.isNaN(+d)) return null;
  const h = new Date(); return (h.getFullYear() - d.getFullYear()) * 12 + (h.getMonth() - d.getMonth()) - (h.getDate() < d.getDate() ? 1 : 0);
}
/** Confere os filtros; devolve {f} (os que valeram) ou {erro}. */
export function lerFiltros(d) {
  const f = { ...(d.filtros || {}) };
  if (!f.tipo && d.filtro) f.tipo = d.filtro;
  f.tipo = f.tipo || 'todos';
  if (!TIPOS.includes(f.tipo)) return { erro: 'tipo' };
  if (f.desfiliacao && !FX_DES[f.desfiliacao]) return { erro: 'desfiliacao' };
  if (f.meses && !FX_MESES[f.meses]) return { erro: 'meses' };
  if (f.dependentes && !['sem', 'com'].includes(f.dependentes)) return { erro: 'dependentes' };
  if (f.situacao && !['nao_batida', 'batida', 'retorno'].includes(f.situacao)) return { erro: 'situacao' };
  for (const k of Object.keys(f)) if (f[k] === '' || f[k] == null) delete f[k];
  return { f };
}
const contem = (v, q) => { const qs = (Array.isArray(q) ? q : [q]).map(normalizar).filter(Boolean); return !qs.length || qs.some((x) => normalizar(v || '').includes(x)); };
function passaServidor(p, f, retornos) {
  const t = f.tipo || 'todos';
  if (t === 'alvo' && !p.alvo) return false;
  if (t === 'ex' && p.st === 'filiado') return false;
  if (t === 'filiado' && p.st !== 'filiado') return false;
  if (t === 'atraso' && !(p.st === 'filiado' && p.atraso)) return false;
  if (t === 'migrado' && p.st !== 'migrado') return false;
  if (f.motivo && !contem(p.mot, f.motivo)) return false;
  if (f.pagamento && !contem(p.pag, f.pagamento)) return false;
  if (f.desfiliacao) { const m = p.des ? mesesAte(p.des) : null; const [a, b] = FX_DES[f.desfiliacao]; if (m == null || m < a || m >= b) return false; }
  if (f.des_de && !(p.des && p.des >= f.des_de)) return false;
  if (f.des_ate && !(p.des && p.des.slice(0, 10) <= f.des_ate)) return false;
  if (f.meses) { const m = Number(p.meses); const [a, b] = FX_MESES[f.meses]; if (p.meses === '' || p.meses == null || m < a || m >= b) return false; }
  if (f.dependentes) { const n = Number(p.dep) || 0; if (f.dependentes === 'sem' ? n > 0 : n === 0) return false; }
  if (f.situacao) {
    const b = !!(p.ultima_batida && p.ultima_batida.resultado);
    if (f.situacao === 'nao_batida' && b) return false;
    if (f.situacao === 'batida' && !b) return false;
    if (f.situacao === 'retorno' && !retornos.has(String(p.num))) return false;
  }
  return true;
}
// Iguais ao EXCEL_COLUNAS do servidor (Code.gs, vocabulário 14.12)
const COLUNAS_EXCEL = ['Matrícula', 'Nome', 'Situação', 'Ex-filiado elegível', 'Mensalidade em atraso', 'Motivo de não elegibilidade', 'Rua', 'Número', 'Complemento', 'Bairro', 'CEP', 'Filiação', 'Desfiliação', 'Motivo da desfiliação', 'Meses filiado', 'Dependentes', 'Forma de pagamento', 'Última visita', 'Resultado da visita', 'Vendedor da visita'];
const ST_TXT = { filiado: 'Filiado', ex: 'Ex-filiado', migrado: 'Migrado' };
const RES_TXT = { ninguem: 'Sem atendimento', sem_interesse: 'Sem interesse', conversou: 'Atendimento realizado', ja_filiado: 'Já filiado', nao_existe: 'Endereço inexistente' };
const linhaExcel = (p) => [p.m, p.n, ST_TXT[p.st] || p.st, p.alvo ? 'sim' : 'não', p.atraso ? 'sim' : 'não', p.fora || '',
  p.rua, p.num, p.comp || '', p.bai, p.cep || '', p.fil || '', p.des || '', p.mot || '', p.meses ?? '', p.dep ?? '', p.pag || '',
  p.ultima_batida ? String(p.ultima_batida.em).slice(0, 10) : '', p.ultima_batida ? RES_TXT[p.ultima_batida.resultado] || p.ultima_batida.resultado : '', p.ultima_batida ? p.ultima_batida.vendedor_nome || '' : ''];

// ruas do dia: "vendedor|data" -> [r] (na ordem em que foram mandadas)
const RUAS_DIA = new Map();
let ruasDiaIniciadas = false;
const hojeTxt = () => diaTxt(new Date());
function iniciarRuasDia(U) {
  if (ruasDiaIniciadas || U.sub !== 'MB') return;
  ruasDiaIniciadas = true;
  // Para o vendedor da demonstração (TG99): uma rua em andamento e uma ainda não iniciada, no bairro mais perto do centro.
  const perto = U.ruas.filter((x) => U.trabalho.has(x.bairro) && x.alvos >= 6).sort((a, b) => distM(a, CENTRO.MB) - distM(b, CENTRO.MB));
  const a = perto.find((x) => x.situacao === 'em_andamento');
  const b = perto.find((x) => x.situacao === 'nao_iniciada');
  // v0.7 (15.3): mais 2 ruas não iniciadas, para a ordem de visita ter o que ordenar (4 ruas, na ordem do líder)
  const outras = perto.filter((x) => x.situacao === 'nao_iniciada' && x !== b).slice(0, 2);
  RUAS_DIA.set(`TG99|${hojeTxt()}`, [outras[1], a, outras[0], b].filter(Boolean).map((x) => x.r));
  const c = perto.find((x) => x.situacao === 'em_andamento' && x !== a);
  if (c) RUAS_DIA.set(`TG81|${hojeTxt()}`, [c.r]);
}
/** Ruas do dia de um vendedor ({r, rua, bairro, filiados, ex, alvos, progresso}) — o que o sync/login devolvem. */
export async function ruasDoDiaDemo(vendedor, data = hojeTxt()) {
  const U = await unidadeDemo('MB'); if (!U) return [];
  iniciarRuasDia(U);
  return (RUAS_DIA.get(`${String(vendedor).toUpperCase()}|${data}`) || []).map((r) => U.porR.get(r)).filter(Boolean)
    .map((x) => ({ r: x.r, rua: x.rua, bairro: x.bairro, filiados: x.filiados, ex: x.ex, alvos: x.alvos, progresso: progressoDemo(U, x) }));
}

/** Vendedor: ruas_do_dia_portas (14.11 item 6) e o CPF das portas dessas ruas. */
export async function responderVendedorMapeamento(acao, d = {}, vendedor = 'TG99') {
  const U = await unidadeDemo('MB'); if (!U) return erro('sem_ruas', 'Lista de ruas indisponível agora.');
  iniciarRuasDia(U);
  const minhas = RUAS_DIA.get(`${vendedor}|${hojeTxt()}`) || [];
  if (acao === 'ruas_do_dia_portas') {
    const r = Number(d.r);
    if (!minhas.includes(r)) return erro('rua_fora_do_dia', 'Esta rua não está nas suas ruas de hoje.');
    const x = U.porR.get(r);
    return {
      ok: true, raio_m: 0, centro: null, portas: portasDaRua(U, x).map(semCpf),
      ruas: [{ r: x.r, rua: x.rua, bairro: x.bairro, filiados: x.filiados, ex: x.ex, alvos: x.alvos, progresso: progressoDemo(U, x) }],
      servidor_em: isoLocal(),
    };
  }
  if (acao === 'portas_cpf') {
    for (const r of minhas) {
      const p = portasDaRua(U, U.porR.get(r)).find((q) => q.m === d.m);
      if (p) return { ok: true, m: p.m, cpf: p._cpf };
    }
    return erro('fora_do_raio', 'Esta residência não está no raio da sua última consulta nem nas suas ruas do dia.');
  }
  if (acao === 'ruas_do_dia') return { ok: true, ruas_do_dia: await ruasDoDiaDemo(vendedor) };
  return erro('acao_desconhecida', acao);
}

/** Líder: lider_portas_resumo/busca/lista, lider_porta, portas_cpf, lider_portas_excel, lider_ruas_do_dia. */
export async function responderLiderMapeamento(acao, d = {}, { unidadeLider = "M'Boi Mirim", vendedores = [] } = {}) {
  const gestao = /^todas$/i.test(String(unidadeLider));
  const pedida = gestao ? (d.unidade || 'TODAS') : unidadeLider;
  if (!gestao && d.unidade && subDe(d.unidade) !== subDe(unidadeLider)) return erro('negado', 'Acesso restrito à sua unidade.');
  const U = await unidadeDemo(pedida); if (!U) return erro('sem_ruas', 'Lista de ruas indisponível agora.');
  iniciarRuasDia(await unidadeDemo('MB'));
  const agora = isoLocal();
  switch (acao) {
    case 'lider_portas_resumo': {
      const nivel = d.nivel || 'bairro';
      const bb = Array.isArray(d.bbox) ? d.bbox.map(Number) : null;
      let itens;
      if (nivel === 'bairro') itens = U.bairros.filter((b) => naBbox(bb, b.lat, b.lng)).map((b) => ({ ...b }));
      else if (nivel === 'rua') {
        itens = U.ruas.filter((x) => naBbox(bb, x.lat, x.lng) && (!d.bairro || normalizar(x.bairro) === normalizar(d.bairro)))
          .sort((a, b) => b.alvos - a.alvos || a.r - b.r).slice(0, 3000).map((x) => ruaResumo(U, x));
      } else return erro('dados_invalidos', 'nivel precisa ser bairro ou rua.');
      const totais = soma(itens);
      totais.sem_posicao = itens.reduce((s, i) => s + (i.sem_posicao || 0), 0);
      totais.atraso = itens.reduce((s, i) => s + (i.atraso || 0), 0);
      return { ok: true, nivel, unidade: UNIDADES[U.sub], itens, totais, servidor_em: agora };
    }
    case 'lider_portas_busca': {
      const q = normalizar(d.texto);
      if (q.replace(/\s/g, '').length < 3) return erro('dados_invalidos', 'Digite pelo menos 3 letras.');
      const toks = q.split(' ').filter((t) => t && !['de', 'da', 'do', 'dos', 'das', 'e'].includes(t)); // "estrada do m'boi" acha a Estrada M'Boi Mirim
      const casa = (nome) => { const n = ` ${normalizar(nome)} `; return toks.every((t) => n.includes(` ${t}`)); };
      const ruas = U.ruas.filter((x) => casa(x.rua)).sort((a, b) => b.alvos - a.alvos || a.r - b.r).slice(0, 30).map((x) => ruaResumo(U, x));
      const bairros = U.bairros.filter((b) => casa(b.bairro)).slice(0, 30).map((b) => ({ ...b }));
      return { ok: true, ruas, bairros, servidor_em: agora };
    }
    case 'lider_portas_lista':
    case 'lider_portas_excel': {
      const lf = lerFiltros(d);
      if (lf.erro) return erro('dados_invalidos', `Filtro inválido: ${lf.erro}.`);
      let ruas;
      const r = d.r === '' || d.r == null ? null : Number(d.r);
      if (r != null) { const x = U.porR.get(r); if (!x) return erro('rua_sem_portas', 'Nenhuma residência do CTN nesta rua.'); ruas = [x]; }
      else if (d.bairro) { ruas = U.ruas.filter((x) => normalizar(x.bairro) === normalizar(d.bairro)); if (!ruas.length) return erro('bairro_sem_portas', 'Bairro não encontrado na sua unidade.'); }
      else if (acao === 'lider_portas_excel') ruas = U.ruas;
      else return erro('dados_invalidos', 'Informe r ou bairro.');
      const todas = ruas.flatMap((x) => portasDaRua(U, x));
      const ret = new Set(ruas.length < 400 ? ruas.flatMap((x) => retornosDaRua(U, x)).map((t) => String(t.numero)) : []);
      const numero = (p) => parseInt(String(p.num).replace(/\D/g, ''), 10) || 1e9;
      const sel = todas.filter((p) => passaServidor(p, lf.f, ret))
        .sort((a, b) => a.bai.localeCompare(b.bai, 'pt-BR') || a.rua.localeCompare(b.rua, 'pt-BR') || numero(a) - numero(b) || a.m.localeCompare(b.m));
      if (acao === 'lider_portas_excel') {
        const nome = r != null ? normalizar(U.porR.get(r).rua) : d.bairro ? normalizar(d.bairro) : normalizar(UNIDADES[U.sub] || 'unidade');
        return { ok: true, arquivo: `portas-${nome.replace(/\s+/g, '-')}-${hojeTxt()}.xlsx`, colunas: COLUNAS_EXCEL, linhas: sel.slice(0, 20000).map(linhaExcel), total: sel.length, cortado: sel.length > 20000, filtros: lf.f, servidor_em: agora };
      }
      const itens = sel.map(itemLista);
      const out = { ok: true, itens: itens.slice(0, 3000), total: itens.length, filtros: lf.f, servidor_em: agora };
      if (r != null) out.retornos = retornosDaRua(U, ruas[0]);
      return out;
    }
    case 'rua_progresso': {
      const rs = (Array.isArray(d.rs) ? d.rs : [d.r]).map(Number).filter((r) => U.porR.has(r)).slice(0, 50);
      if (!rs.length) return erro('dados_invalidos', 'Rua inválida.');
      return { ok: true, ruas: rs.map((r) => { const x = U.porR.get(r); return { r, rua: x.rua, bairro: x.bairro, unidade: x.unidade, ...progressoDemo(U, x) }; }), servidor_em: agora };
    }
    case 'lider_porta': {
      const m = String(d.m || '');
      const seq = Number(m.replace(/\D/g, '')) - 100000000;
      const x = U.porR.get(Math.floor(seq / 1000));
      const p = x && portasDaRua(U, x).find((q) => q.m === m);
      if (!p) return erro('porta_nao_existe', 'Matrícula não encontrada no mapeamento.');
      const chave = (nome) => (vendedores.find((v) => v.nome === nome) || {}).chave || '';
      const batidas = p.ultima_batida ? [{ em: p.ultima_batida.em, resultado: p.ultima_batida.resultado, vendedor: chave(p.ultima_batida.vendedor_nome), vendedor_nome: p.ultima_batida.vendedor_nome, lead_id: '' }] : [];
      if (p.ultima_batida && p.ultima_batida.resultado === 'ninguem') {
        const antes = new Date(p.ultima_batida.em); antes.setDate(antes.getDate() - 7); if (antes.getDay() === 0) antes.setDate(antes.getDate() - 2); if (antes.getDay() === 6) antes.setDate(antes.getDate() - 1);
        batidas.push({ em: isoLocal(antes), resultado: 'ninguem', vendedor: chave(TIME[1]), vendedor_nome: TIME[1], lead_id: '' });
      }
      const { _cpf, ...porta } = p;
      return { ok: true, porta: JSON.parse(JSON.stringify(porta)), batidas, leads: [], servidor_em: agora };
    }
    case 'portas_cpf': {
      const m = String(d.m || '');
      const x = U.porR.get(Math.floor((Number(m.replace(/\D/g, '')) - 100000000) / 1000));
      const p = x && portasDaRua(U, x).find((q) => q.m === m);
      return p ? { ok: true, m: p.m, cpf: p._cpf } : erro('porta_nao_existe', 'Matrícula não encontrada no mapeamento.');
    }
    case 'lider_ruas_do_dia': {
      const v = String(d.vendedor || '').toUpperCase();
      if (!vendedores.some((x) => x.chave === v)) return erro('negado', 'Vendedor fora da sua unidade.');
      if (!/^\d{4}-\d\d-\d\d$/.test(String(d.data || ''))) return erro('dados_invalidos', 'Data inválida.');
      if (d.data < hojeTxt()) return erro('dados_invalidos', 'O dia já passou.');
      const dd = new Date(`${d.data}T12:00:00`);
      if (dd.getDay() === 0 || dd.getDay() === 6) return erro('recusado', 'Sábado e domingo não têm expediente.');
      const rs = (Array.isArray(d.rs) ? d.rs : []).map(Number).filter((r) => U.porR.has(r));
      if (!rs.length && !d.remover) return { ok: true, vendedor: v, data: d.data, ruas: (RUAS_DIA.get(`${v}|${d.data}`) || []).map((r) => U.porR.get(r)).filter(Boolean).map((x) => ({ r: x.r, rua: x.rua, bairro: x.bairro })), servidor_em: agora };
      if (rs.length > 30) return erro('dados_invalidos', 'Até 30 ruas por vendedor por dia.');
      const k = `${v}|${d.data}`;
      const atual = RUAS_DIA.get(k) || [];
      const novo = d.remover ? (rs.length ? atual.filter((r) => !rs.includes(r)) : []) : [...atual, ...rs.filter((r) => !atual.includes(r))];
      if (novo.length > 30) return erro('dados_invalidos', 'Até 30 ruas por vendedor por dia.');
      RUAS_DIA.set(k, novo);
      return {
        ok: true, vendedor: v, data: d.data,
        ruas: novo.map((r) => U.porR.get(r)).filter(Boolean).map((x) => ({ r: x.r, rua: x.rua, bairro: x.bairro })),
        servidor_em: agora,
      };
    }
    case 'lider_sugestoes': {
      const dia = String(d.dia || '');
      if (!/^\d{4}-\d\d-\d\d$/.test(dia)) return erro('dados_invalidos', 'Dia inválido.');
      return { ok: true, ...sugestoesDemo(U, dia, vendedores), servidor_em: agora };
    }
    case 'lider_sugestoes_aceitar': {
      // 15.7: com chave = um vendedor (rs opcional); sem chave = todas do dia; rs sem chave = dados_invalidos
      const dia = String(d.dia || ''); const v = String(d.chave || '').toUpperCase();
      if (!/^\d{4}-\d\d-\d\d$/.test(dia)) return erro('dados_invalidos', 'Dia inválido.');
      if (dia < hojeTxt()) return erro('dados_invalidos', 'O dia já passou.');
      if (!v && Array.isArray(d.rs)) return erro('dados_invalidos', 'Escolha o vendedor das ruas.');
      const sug = sugestoesDemo(U, dia, vendedores);
      const alvos = v ? sug.vendedores.filter((x) => x.chave === v) : sug.vendedores;
      const aceitas = [];
      for (const sv of alvos) {
        const pedidas = v && Array.isArray(d.rs) ? d.rs.map(Number) : sv.ruas.filter((x) => !x.aceita).map((x) => x.r);
        const rs = pedidas.filter((r) => sv.ruas.some((x) => x.r === r));
        if (!rs.length) continue;
        const k = `${sv.chave}|${dia}`;
        const atual = RUAS_DIA.get(k) || [];
        RUAS_DIA.set(k, [...atual, ...rs.filter((r) => !atual.includes(r))]);
        for (const x of sv.ruas) if (rs.includes(x.r)) { x.aceita = true; x.atribuida = true; }
        aceitas.push({ chave: sv.chave, nome: sv.nome, ruas: rs.map((r) => U.porR.get(r)).filter(Boolean).map((x) => ({ r: x.r, rua: x.rua, bairro: x.bairro })) });
      }
      if (!aceitas.length) return erro('sem_sugestao', 'Nenhuma rua sugerida para aceitar neste dia.');
      return { ok: true, dia, aceitas, servidor_em: agora };
    }
    default: return null;
  }
}

// ---------- v0.7 (15.3): ruas sugeridas pela análise noturna (FICTÍCIO: ruas reais, números da unidade fictícia) ----------
const SUGESTOES = new Map();
const FAIXAS = ['atendimento maior entre 10h e 12h', 'atendimento maior entre 14h e 16h', 'atendimento maior entre 9h e 11h'];
/** {dia, origem, vendedores:[{chave, nome, ruas:[{r, rua, bairro, ordem, motivo, alvos_faltam, aceita}]}], observacoes_lider}. */
function sugestoesDemo(U, dia, vendedores) {
  const k = `${U.sub}|${dia}`;
  if (SUGESTOES.has(k)) return SUGESTOES.get(k);
  const vs = (vendedores || []).filter((v) => !v.e_lider && v.ativo !== false).slice(0, 3);
  const qtd = [4, 5, 3];
  const usadas = new Set([...RUAS_DIA].filter(([kk]) => kk.endsWith(`|${dia}`)).flatMap(([, rs]) => rs));
  const livres = U.ruas.filter((x) => x.situacao !== 'concluida' && x.alvos_faltam >= 4 && !usadas.has(x.r));
  // uma âncora por vendedor (bairros de trabalho, do mais perto do centro ao mais longe) e as ruas mais próximas dela
  const ancoras = [...U.trabalho].map((b) => livres.filter((x) => x.bairro === b).sort((a, c) => distM(a, CENTRO[U.sub]) - distM(c, CENTRO[U.sub]))[0]).filter(Boolean);
  const pegas = new Set();
  const out = vs.map((v, i) => {
    const an = ancoras[i % Math.max(1, ancoras.length)];
    const ruas = an ? livres.filter((x) => !pegas.has(x.r)).sort((a, c) => distM(a, an) - distM(c, an)).slice(0, qtd[i] || 3) : [];
    ruas.forEach((x) => pegas.add(x.r));
    return {
      chave: v.chave, nome: String(v.nome).replace(/\s*\(.*\)\s*$/, ''),
      ruas: ruas.map((x, j) => ({
        r: x.r, rua: x.rua, bairro: x.bairro, ordem: j + 1, alvos_faltam: x.alvos_faltam, aceita: false, atribuida: false,
        motivo: `${x.alvos_faltam} ex-filiados elegíveis pendentes de visita; ${x.situacao === 'em_andamento' ? 'rua em andamento, continuidade' : 'rua ainda não visitada'}; ${FAIXAS[(i + j) % FAIXAS.length]}`.slice(0, 140),
      })),
    };
  }).filter((v) => v.ruas.length);
  const porV = out.map((v) => v.ruas.reduce((s, x) => s + x.alvos_faltam, 0));
  const total = porV.reduce((a, b) => a + b, 0);
  const nRuas = out.reduce((s, v) => s + v.ruas.length, 0);
  const res = {
    dia, unidade: UNIDADES[U.sub], origem: 'analise', vendedores: out,
    observacoes_lider: [
      `${nRuas} ruas sugeridas · ${porV.join(' + ')} = ${total} ex-filiados elegíveis pendentes de visita.`,
      'Cada vendedor fica num bairro só, próximo de onde terminou o último dia. Nenhuma rua concluída nos últimos 15 dias foi repetida.',
    ],
  };
  SUGESTOES.set(k, res);
  return res;
}

/** Só nos testes: zera tudo (outro índice). */
export function _zerarMapeamentoDemo() { for (const k of Object.keys(UNI)) delete UNI[k]; INDICE = null; RUAS_DIA.clear(); ruasDiaIniciadas = false; SUGESTOES.clear(); }
