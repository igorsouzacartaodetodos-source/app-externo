// Rota do vendedor com horários, paradas e velocidade (contrato 19 e 19.1, Igor 21/12, dec. 375).
// Cálculo copiado da simulação aprovada (~/Documents/CDT - Externos/simulacao-rota-paradas-velocidade-v2.html):
//  - parada = ficar num raio de PARADA_RAIO_M (20 m) por PARADA_MIN (15 min) ou mais, medido a partir do 1º ponto;
//  - paradas vizinhas (mesmo raio, intervalo ≤ 5 min) se juntam: o GPS "treme" 10–30 m e partia uma parada em duas;
//  - trechos partidos quando a velocidade muda de faixa (a pé ≤ 6 km/h · 6–15 · > 15), velocidade = distância ÷ tempo
//    numa janela de ±2 pontos; pedaço com menos de 3 min junta ao vizinho;
//  - sem sinal = mais de 5 min sem ponto. A rota do servidor é simplificada (Douglas-Peucker 15 m), então parado ou em
//    linha reta também fica sem ponto por muito tempo: com a lista `buracos` do servidor, só vira "sem sinal" o
//    intervalo que cruza um buraco dele; sem a lista, vale a regra dos 5 min.
// Só cálculo e HTML (sem Leaflet nem DOM): o mapa.js desenha. Todo texto vindo do aparelho passa por esc().
import { esc } from './util.js';

export const PARADA_PADRAO = { raio_m: 20, min: 15 };
export const PARADA_LIMITES = { raio_m: [10, 150], min: [5, 60] }; // 19.1: gestao_config_parada
export const BURACO_MIN = 5;
export const JUNTAR_MIN = 5;
export const PEDACO_MIN = 3;
export const COR_VEL = ['#0F6E56', '#378ADD', '#7F77DD'];
export const COR_PARADA = { com: ['#9FE1CB', '#085041'], sem: ['#F2B84B', '#633806'] };
export const COR_BURACO = '#E5533D';
const NOME_VEL = ['a pé', 'bicicleta ou trânsito lento', 'provável ônibus ou carro'];

const num = (v) => Number(v) || 0;
const p2 = (n) => String(n).padStart(2, '0');
export const hm = (ms) => { const d = new Date(ms); return `${p2(d.getHours())}:${p2(d.getMinutes())}`; };
export function fmtMin(m) {
  const n = Math.round(num(m));
  return n >= 60 ? `${Math.floor(n / 60)}h${p2(n % 60)}` : `${n} min`;
}
export const fmtKm = (k) => num(k).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
export const faixaVel = (v) => (v <= 6 ? 0 : v <= 15 ? 1 : 2);
export const corVel = (v) => COR_VEL[faixaVel(v)];
export const nomeVel = (v) => NOME_VEL[faixaVel(v)];
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const dur = (b) => (b.ate - b.de) / 60000;
export { dur as duracaoMin };

/** Parâmetros da parada: do `lider_mapa.parada` (19.1) ou o padrão 20 m / 15 min (servidor 0.8.3 não manda). */
export function parametrosParada(p) {
  const ok = (v, [a, z]) => Number.isFinite(Number(v)) && Number(v) >= a && Number(v) <= z;
  const raio = p && ok(p.raio_m, PARADA_LIMITES.raio_m) ? Number(p.raio_m) : PARADA_PADRAO.raio_m;
  const min = p && ok(p.min, PARADA_LIMITES.min) ? Number(p.min) : PARADA_PADRAO.min;
  return { raio_m: raio, min, pode_editar: !!(p && p.pode_editar === true), do_servidor: !!(p && typeof p === 'object') };
}
/** Confere os valores digitados pela gestão; devolve a mensagem do erro ou ''. */
export function validarParada(raio, min) {
  const [r0, r1] = PARADA_LIMITES.raio_m; const [m0, m1] = PARADA_LIMITES.min;
  if (!Number.isInteger(Number(raio)) || Number(raio) < r0 || Number(raio) > r1) return `O raio vai de ${r0} a ${r1} m.`;
  if (!Number.isInteger(Number(min)) || Number(min) < m0 || Number(min) > m1) return `O tempo vai de ${m0} a ${m1} min.`;
  return '';
}

/** Pontos da rota em ordem, com x/y em metros (projeção local, suficiente para alguns km). */
export function prepararPontos(rota) {
  const pts = (rota || []).map((p) => ({ em: new Date(p.em).getTime(), lat: Number(p.lat), lng: Number(p.lng) }))
    .filter((p) => Number.isFinite(p.em) && Number.isFinite(p.lat) && Number.isFinite(p.lng))
    .sort((a, b) => a.em - b.em);
  if (!pts.length) return pts;
  const lat0 = pts[0].lat; const lng0 = pts[0].lng; const k = Math.cos(lat0 * Math.PI / 180);
  for (const p of pts) { p.x = (p.lng - lng0) * 111320 * k; p.y = (p.lat - lat0) * 110540; }
  return pts;
}

/**
 * Blocos do dia (parada | trecho | buraco), em ordem e encostados um no outro: a soma das durações é
 * exatamente do 1º ao último ponto. opcoes: {raio_m, min, buracos (do servidor, opcional), registros (opcional)}.
 */
export function calcularRota(rota, opcoes = {}) {
  const pts = Array.isArray(rota) && rota.length && rota[0].x != null ? rota : prepararPontos(rota);
  const raio = num(opcoes.raio_m) || PARADA_PADRAO.raio_m;
  const minParada = num(opcoes.min) || PARADA_PADRAO.min;
  // 19.2: item do 2º aparelho (aparelho_ordem 2, só a gestão recebe) não pinta a rota do aparelho principal
  const regs = (Array.isArray(opcoes.registros) ? opcoes.registros : []).filter((r) => r && Number(r.aparelho_ordem || 1) !== 2)
    .map((r) => ({ ...r, ms: new Date(r.em).getTime() })).filter((r) => Number.isFinite(r.ms));
  const burSrv = Array.isArray(opcoes.buracos)
    ? opcoes.buracos.map((b) => ({ ...b, i: new Date(b.inicio).getTime(), f: new Date(b.fim).getTime() })).filter((b) => Number.isFinite(b.i) && Number.isFinite(b.f))
    : null;
  const n = pts.length;
  const blocos = [];
  if (n < 2) return { pts, blocos };
  const burDoServidor = (a, b) => (burSrv ? burSrv.find((x) => x.i < pts[b].em && x.f > pts[a].em) : null);
  const ehBuraco = (k) => {
    if (k <= 0 || pts[k].em - pts[k - 1].em <= BURACO_MIN * 60000) return false;
    return burSrv ? !!burDoServidor(k - 1, k) : true;
  };
  const trecho = (a, b) => {
    let m = 0;
    for (let k = a + 1; k <= b; k++) m += dist(pts[k - 1], pts[k]);
    const h = (pts[b].em - pts[a].em) / 3600000;
    return { tipo: 'trecho', de: pts[a].em, ate: pts[b].em, km: m / 1000, kmh: h ? m / 1000 / h : 0, i: a, j: b };
  };
  const fecharTrecho = (a, b) => { // parte o trecho quando a velocidade muda de faixa
    if (b <= a) return;
    const faixa = (k) => {
      const x = pts[Math.max(a, k - 2)]; const z = pts[Math.min(b, k + 2)];
      const h = (z.em - x.em) / 3600000;
      return faixaVel(h ? dist(x, z) / 1000 / h : 0);
    };
    const g = [];
    for (let k = a; k <= b; k++) { const f = faixa(k); const u = g[g.length - 1]; if (u && u.f === f) u.j = k; else g.push({ f, i: k, j: k }); }
    // pedaço curto (< 3 min) junta ao vizinho
    for (let k = g.length - 1; k >= 0; k--) {
      if (g.length > 1 && pts[g[k].j].em - pts[g[k].i].em < PEDACO_MIN * 60000) {
        const al = g[k - 1] || g[k + 1];
        al.i = Math.min(al.i, g[k].i); al.j = Math.max(al.j, g[k].j); g.splice(k, 1);
      }
    }
    // depois de juntar, vizinhos da mesma faixa viram um pedaço só
    for (let k = g.length - 1; k > 0; k--) if (g[k].f === g[k - 1].f) { g[k - 1].j = g[k].j; g.splice(k, 1); }
    g.forEach((x, k) => { const de = k ? g[k - 1].j : a; const ate = k === g.length - 1 ? b : x.j; if (ate > de) blocos.push(trecho(de, ate)); });
  };
  const parada = (i, j) => {
    const sl = pts.slice(i, j + 1);
    const c = { x: sl.reduce((s, q) => s + q.x, 0) / sl.length, y: sl.reduce((s, q) => s + q.y, 0) / sl.length };
    const lat = sl.reduce((s, q) => s + q.lat, 0) / sl.length; const lng = sl.reduce((s, q) => s + q.lng, 0) / sl.length;
    return { tipo: 'parada', de: pts[i].em, ate: pts[j].em, c, lat, lng, regs: regs.filter((r) => r.ms >= pts[i].em && r.ms <= pts[j].em), i, j };
  };
  let i = 0; let ini = 0;
  while (i < n) {
    if (ehBuraco(i)) {
      fecharTrecho(ini, i - 1);
      const s = burDoServidor(i - 1, i);
      blocos.push({ tipo: 'buraco', de: pts[i - 1].em, ate: pts[i].em, i: i - 1, j: i, motivo: s ? String(s.motivo || '') : '', almoco: !!(s && (s.almoco || s.motivo === 'almoco')) });
      ini = i;
    }
    let j = i; const ancora = pts[i];
    while (j + 1 < n && !ehBuraco(j + 1) && dist(ancora, pts[j + 1]) <= raio) j++;
    if ((pts[j].em - pts[i].em) / 60000 >= minParada) {
      fecharTrecho(ini, i);
      blocos.push(parada(i, j));
      i = j; ini = j;
    }
    i++;
  }
  fecharTrecho(ini, n - 1);
  // Junta paradas vizinhas: mesmo lugar (centros a até 1 raio) e no máximo 5 min de trecho entre elas.
  for (let k = 0; k < blocos.length; k++) {
    const a = blocos[k];
    if (a.tipo !== 'parada') continue;
    for (;;) {
      let m = k + 1;
      while (m < blocos.length && blocos[m].tipo === 'trecho') m++;
      const b = blocos[m];
      if (!b || b.tipo !== 'parada' || b.de - a.ate > JUNTAR_MIN * 60000 || dist(a.c, b.c) > raio) break;
      Object.assign(a, parada(a.i, b.j), { juntou: (a.juntou || 1) + (b.juntou || 1) });
      blocos.splice(k + 1, m - k);
    }
  }
  return { pts, blocos };
}

/** Arredonda as partes em minutos inteiros sem mudar a soma (maior resto): as partes mostradas fecham no total. */
export function arredondarSoma(partes) {
  const total = Math.round(partes.reduce((s, x) => s + x, 0));
  const base = partes.map((x) => Math.floor(x));
  let falta = total - base.reduce((s, x) => s + x, 0);
  const ordem = partes.map((x, k) => [x - Math.floor(x), k]).sort((p, q) => q[0] - p[0]);
  for (const [, k] of ordem) { if (falta <= 0) break; base[k]++; falta--; }
  return { partes: base, total };
}

/** Resumo do dia (minutos inteiros que fecham): andando + parado (com + sem registro) + sem sinal (+ almoço) = total. */
export function resumoRota(blocos) {
  const soma = (f) => blocos.filter(f).reduce((s, b) => s + dur(b), 0);
  const brutos = [
    soma((b) => b.tipo === 'trecho'),
    soma((b) => b.tipo === 'parada' && b.regs.length > 0),
    soma((b) => b.tipo === 'parada' && !b.regs.length),
    soma((b) => b.tipo === 'buraco' && !b.almoco),
    soma((b) => b.tipo === 'buraco' && b.almoco),
  ];
  const { partes: [andando, paradoCom, paradoSem, semSinal, almoco], total } = arredondarSoma(brutos);
  const tr = blocos.filter((b) => b.tipo === 'trecho');
  const pa = blocos.filter((b) => b.tipo === 'parada');
  return {
    andando, parado: paradoCom + paradoSem, parado_com: paradoCom, parado_sem: paradoSem, sem_sinal: semSinal, almoco, total,
    km: tr.reduce((s, b) => s + b.km, 0), km_pe: tr.filter((b) => b.kmh <= 6).reduce((s, b) => s + b.km, 0),
    paradas: pa.length, paradas_sem: pa.filter((b) => !b.regs.length).length,
    inicio: blocos.length ? blocos[0].de : null, fim: blocos.length ? blocos[blocos.length - 1].ate : null,
  };
}

/** Bloco em que está o horário (o 1º que contém, paradas antes de trechos na fronteira). */
export function blocoNaHora(blocos, ms) {
  return blocos.find((b) => b.tipo === 'parada' && ms >= b.de && ms <= b.ate) || blocos.find((b) => ms >= b.de && ms <= b.ate) || null;
}
/** Velocidade no ponto k (janela de ±2 pontos), km/h. */
export function velocidadeNoPonto(pts, k, lim = null) {
  const a = pts[Math.max(lim ? lim.i : 0, k - 2)]; const z = pts[Math.min(lim ? lim.j : pts.length - 1, k + 2)];
  const h = (z.em - a.em) / 3600000;
  return h ? dist(a, z) / 1000 / h : 0;
}
/** Balão de um ponto da linha: { titulo, linha } em texto puro (quem desenha escapa). */
export function textoPonto(pts, blocos, k) {
  const q = pts[k];
  const b = blocoNaHora(blocos, q.em);
  if (b && b.tipo === 'parada') return { titulo: hm(q.em), linha: `parado desde ${hm(b.de)} (${fmtMin(dur(b))} no total)` };
  const v = velocidadeNoPonto(pts, k, b && b.tipo === 'trecho' ? b : null); // a janela não atravessa um buraco
  return { titulo: hm(q.em), linha: `andando a ${Math.round(v)} km/h · ${nomeVel(v)}` };
}
/** Texto curto de um registro (tipo + texto do aparelho). */
const TIPO_REG = { visita: 'Visita', porta: 'Visita', lead: 'Lead novo', lead_novo: 'Lead novo', venda: 'Venda', checkin: 'Check-in', check_in: 'Check-in' };
export const textoRegistro = (r) => String(r.texto || TIPO_REG[r.tipo] || r.tipo || 'registro');

// ---------- Sentido da rota: ida e volta na mesma rua (contrato 20) ----------
const SETAS = ['→', '↗', '↑', '↖', '←', '↙', '↓', '↘'];
/** Sentido em que ele andava no ponto k: { seta, nome }. Parado (menos de 15 m na janela) = null. */
export function sentidoNoPonto(pts, k, lim = null) {
  const a = pts[Math.max(lim ? lim.i : 0, k - 1)]; const z = pts[Math.min(lim ? lim.j : pts.length - 1, k + 1)];
  if (dist(a, z) < 15) return null;
  const n = (Math.round(Math.atan2(z.y - a.y, z.x - a.x) / (Math.PI / 4)) + 8) % 8;
  return { seta: SETAS[n], nome: ['leste', 'nordeste', 'norte', 'noroeste', 'oeste', 'sudoeste', 'sul', 'sudeste'][n] };
}
/** Linha só para o desenho: tira o tremor do GPS (Douglas-Peucker em metros), sem mexer nos cálculos. */
export function linhaDesenho(pts, tol = 12) {
  if (pts.length <= 2) return pts.slice();
  const fica = new Set([0, pts.length - 1]); const pilha = [[0, pts.length - 1]];
  while (pilha.length) {
    const [a, b] = pilha.pop(); let m = -1; let im = -1;
    for (let i = a + 1; i < b; i++) { const d = noSegmento(pts[i], pts[a], pts[b]).d; if (d > m) { m = d; im = i; } }
    if (m > tol) { fica.add(im); pilha.push([a, im], [im, b]); }
  }
  return pts.filter((_, i) => fica.has(i));
}
function noSegmento(p, a, b) {
  const dx = b.x - a.x; const dy = b.y - a.y; const c = dx * dx + dy * dy;
  const u = c ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / c)) : 0;
  return { d: Math.hypot(p.x - a.x - u * dx, p.y - a.y - u * dy), u };
}
/** Desloca a linha (pixels da tela, y para baixo) para a direita de quem anda: ida e volta ficam lado a lado. */
export function deslocarLinha(px, d) {
  const p = px.filter((q, i) => !i || Math.hypot(q.x - px[i - 1].x, q.y - px[i - 1].y) > 0.5);
  if (p.length < 2) return p;
  const nor = [];
  for (let i = 1; i < p.length; i++) { const dx = p[i].x - p[i - 1].x; const dy = p[i].y - p[i - 1].y; const h = Math.hypot(dx, dy); nor.push({ x: -dy / h, y: dx / h }); }
  return p.map((q, i) => {
    const a = nor[Math.max(0, i - 1)]; const b = nor[Math.min(nor.length - 1, i)];
    let x = a.x + b.x; let y = a.y + b.y; const h = Math.hypot(x, y);
    if (h < 0.3) { x = a.x; y = a.y; } else { x /= h; y /= h; } // meia-volta: usa o lado do trecho que chega
    return { x: q.x + x * d, y: q.y + y * d };
  });
}
/** Setas de sentido ao longo da linha (pixels): [{x, y, graus}], uma a cada `passo`; linha curta ganha uma no meio. */
export function setasDaLinha(px, passo = 90) {
  let total = 0; for (let i = 1; i < px.length; i++) total += Math.hypot(px[i].x - px[i - 1].x, px[i].y - px[i - 1].y);
  if (total < 24) return [];
  const n = Math.max(1, Math.floor(total / passo)); const cada = total / n; const out = [];
  let alvo = cada / 2; let soma = 0;
  for (let i = 1; i < px.length; i++) {
    const dx = px[i].x - px[i - 1].x; const dy = px[i].y - px[i - 1].y; const h = Math.hypot(dx, dy);
    while (h && alvo <= soma + h && out.length < n) { const u = (alvo - soma) / h; out.push({ x: px[i - 1].x + dx * u, y: px[i - 1].y + dy * u, graus: Math.round(Math.atan2(dy, dx) * 180 / Math.PI) }); alvo += cada; }
    soma += h;
  }
  return out;
}
/**
 * Todas as vezes em que ele passou no lugar apontado, em ordem de horário: [{ ms, k, b }] (k = ponto mais próximo,
 * b = bloco). px = os pontos da rota em pixels; so = índice do bloco isolado (ou null). Passagem nova = mais de 3 min depois.
 */
export function passagensNoLugar(px, pts, blocos, cp, tol = 18, so = null) {
  const achados = [];
  blocos.forEach((b, n) => {
    if (b.tipo === 'buraco' || (so != null && so !== n)) return;
    for (let k = b.i + 1; k <= b.j; k++) {
      const { d, u } = noSegmento(cp, px[k - 1], px[k]);
      if (d > tol) continue;
      achados.push({ ms: pts[k - 1].em + (pts[k].em - pts[k - 1].em) * u, k: u < 0.5 ? k - 1 : k, b: n, d });
    }
  });
  achados.sort((p, q) => p.ms - q.ms);
  const out = []; let fim = -Infinity;
  for (const a of achados) {
    const u = out[out.length - 1];
    if (u && (a.ms - fim <= 3 * 60000 || (u.b === a.b && blocos[a.b].tipo === 'parada'))) { if (a.d < u.d) Object.assign(u, a); } else out.push({ ...a });
    fim = a.ms;
  }
  return out;
}

// ---------- HTML (tudo escapado) ----------
/** Balão do lugar apontado. Uma passagem = o horário; mais de uma = a lista, para escolher qual. */
export function htmlBalaoPassagens(lista, pts, blocos, { fixo = false, isolado = false } = {}) {
  const linha = (p) => {
    const b = blocos[p.b];
    if (b.tipo === 'parada') return { h: `${hm(b.de)} → ${hm(b.ate)}`, t: `parado ${fmtMin(dur(b))}` };
    const s = sentidoNoPonto(pts, p.k, b); const v = velocidadeNoPonto(pts, p.k, b);
    return { h: hm(p.ms), t: `${s ? `${s.seta} sentido ${s.nome} · ` : ''}${Math.round(v) < 1 ? 'quase parado' : `${Math.round(v)} km/h, ${nomeVel(v)}`}` };
  };
  const MAX = 6; const vis = lista.slice(0, MAX);
  const bt = (p, txt) => `<button type="button" class="rb-bt" data-rk="${p.b}">${txt}</button>`;
  if (lista.length === 1) {
    const x = linha(lista[0]);
    return `<b>${esc(x.h)}</b>${esc(x.t.charAt(0).toUpperCase() + x.t.slice(1))}${fixo && !isolado ? bt(lista[0], 'Ver só este trecho') : ''}`;
  }
  return `<b>Passou aqui ${lista.length} vezes</b>${vis.map((p, i) => {
    const x = linha(p); const txt = `<span class="rb-n">${i + 1}ª</span> <strong>${esc(x.h)}</strong> · ${esc(x.t)}`;
    return fixo && !isolado ? bt(p, txt) : `<span class="rb-l">${txt}</span>`;
  }).join('')}${lista.length > MAX ? `<span class="rb-l">e mais ${lista.length - MAX}: aproxime o mapa para separar</span>` : ''}${fixo || isolado ? '' : '<span class="rb-dica">Clique para escolher uma</span>'}`;
}
/** Barra do trecho isolado: qual é, anterior, próximo e a volta para a rota inteira. */
export function htmlFoco(blocos, k) {
  const b = blocos[k]; if (!b) return '';
  const nome = b.tipo === 'parada' ? 'Parada' : b.tipo === 'buraco' ? (b.almoco ? 'Almoço' : 'Sem sinal') : 'Trecho';
  const det = b.tipo === 'trecho' ? `${fmtKm(b.km)} km · ${nomeVel(b.kmh)}` : fmtMin(dur(b));
  const seta = (d, t, s) => `<button type="button" class="mf-s" data-foco="${d}" aria-label="${t}"${blocos[k + d] ? '' : ' disabled'}>${s}</button>`;
  return `${seta(-1, 'Anterior', '‹')}<span class="mf-t"><b>${esc(hm(b.de))} → ${esc(hm(b.ate))}</b><span>${k + 1} de ${blocos.length} · ${nome} · ${esc(det)}</span></span>${seta(1, 'Próximo', '›')}<button type="button" class="mf-v" data-foco="tudo">Ver rota inteira</button>`;
}
const MOTIVOS = {
  gps_desligado: 'GPS desligado', sem_permissao: 'sem permissão de localização', economia_bateria: 'economia de bateria',
  sem_internet: 'sem internet', servico_parado: 'app parado', reiniciou: 'celular reiniciou', hora_mexida: 'hora do celular mexida', almoco: 'almoço',
};
const motivoTxt = (m) => (m ? MOTIVOS[m] || String(m).replace(/_/g, ' ') : 'motivo não identificado');

/** Balão de um bloco (parada, trecho ou buraco) em HTML. semRegistros = servidor sem a lista. */
export function htmlBalaoBloco(b, { semRegistros = false } = {}) {
  if (b.tipo === 'parada') {
    const regs = b.regs.length ? b.regs.map((r) => `<br>${esc(hm(r.ms))} · ${esc(textoRegistro(r))}`).join('')
      : ` · <span class="rb-sem">${semRegistros ? 'registros indisponíveis' : 'nada registrado no app'}</span>`;
    return `<b>Parado ${esc(hm(b.de))} → ${esc(hm(b.ate))}</b>${esc(fmtMin(dur(b)))}${regs}`;
  }
  if (b.tipo === 'buraco') return `<b>${b.almoco ? 'Almoço' : 'Sem sinal'} ${esc(hm(b.de))} → ${esc(hm(b.ate))}</b>${esc(fmtMin(dur(b)))} sem pontos${b.almoco ? '' : ` · ${esc(motivoTxt(b.motivo))}`}`;
  return `<b>${esc(hm(b.de))} → ${esc(hm(b.ate))}</b>${esc(fmtKm(b.km))} km a ${Math.round(b.kmh)} km/h · ${esc(nomeVel(b.kmh))}`;
}
export function htmlBalaoPonto(t) { return `<b>${esc(t.titulo)}</b>${esc(t.linha.charAt(0).toUpperCase() + t.linha.slice(1))}`; }

/** Linha do dia: blocos proporcionais ao tempo entre T0 e T1 (ms). */
export function htmlFaixa(blocos, T0, T1) {
  if (!blocos.length) return '';
  const partes = [];
  const vazio = (min) => { if (min > 0) partes.push(`<div class="rf-vazio" style="flex:${min.toFixed(2)}"></div>`); };
  vazio((blocos[0].de - T0) / 60000);
  blocos.forEach((b, k) => {
    const cor = b.tipo === 'parada' ? (b.regs.length ? COR_PARADA.com[0] : COR_PARADA.sem[0]) : b.tipo === 'trecho' ? corVel(b.kmh) : '';
    const tit = b.tipo === 'parada' ? `Parado ${hm(b.de)}–${hm(b.ate)} (${fmtMin(dur(b))})` : b.tipo === 'buraco' ? `${b.almoco ? 'Almoço' : 'Sem sinal'} ${hm(b.de)}–${hm(b.ate)}` : `${hm(b.de)}–${hm(b.ate)} · ${Math.round(b.kmh)} km/h`;
    partes.push(`<div class="rf-b${b.tipo === 'buraco' ? (b.almoco ? ' rf-alm' : ' rf-bur') : ''}" data-rk="${k}" title="${esc(tit)}" style="flex:${Math.max(1, dur(b)).toFixed(2)}${cor ? `;background:${cor}` : ''}"></div>`);
  });
  vazio((T1 - blocos[blocos.length - 1].ate) / 60000);
  const horas = [];
  const h0 = new Date(T0); h0.setMinutes(0, 0, 0);
  const passo = (T1 - T0) / 3600000 > 8 ? 2 : 1;
  for (let t = h0.getTime(); t <= T1; t += 3600000) {
    const d = new Date(t);
    if (t < T0 || d.getHours() % passo) continue;
    horas.push(`<span style="left:${(((t - T0) / (T1 - T0)) * 100).toFixed(2)}%">${d.getHours()}h</span>`);
  }
  return `<div class="rf" id="rota-faixa" role="group" aria-label="Linha do dia: toque num pedaço para ver no mapa">${partes.join('')}<div class="rf-cursor" id="rota-cursor"></div></div><div class="rf-horas">${horas.join('')}</div>`;
}

export function htmlLegendaRota() {
  const i = (cor, t, cls = '') => `<span><i class="${cls}" style="${cor ? `background:${cor}` : ''}"></i>${t}</span>`;
  return `<div class="rf-leg">${i(COR_VEL[0], 'A pé (até 6 km/h)')}${i(COR_VEL[1], '6 a 15 km/h')}${i(COR_VEL[2], 'Acima de 15 km/h')}${i(COR_PARADA.com[0], 'Parada com registro')}${i(COR_PARADA.sem[0], 'Parada sem registro')}${i('', 'Sem sinal', 'rf-i-bur')}</div>`;
}

/** Conta escrita: Andando + Parado + Sem sinal (+ Almoço) = total. */
export function textoConta(res) {
  const partes = [`Andando ${fmtMin(res.andando)}`, `Parado ${fmtMin(res.parado)}`, `Sem sinal ${fmtMin(res.sem_sinal)}`];
  if (res.almoco) partes.push(`Almoço ${fmtMin(res.almoco)}`);
  return `${partes.join(' + ')} = ${fmtMin(res.total)}`;
}

export function htmlResumoRota(res, { par, semRegistros = false, poucosPontos = false } = {}) {
  const linha = (t, v, cor) => `<tr><td>${t}</td><td><b${cor ? ` style="color:${cor}"` : ''}>${esc(v)}</b></td></tr>`;
  return `<table class="rr"><tbody>
${linha('Andando', fmtMin(res.andando))}
${linha('Parado com registro', fmtMin(res.parado_com))}
${linha('Parado sem registro', fmtMin(res.parado_sem), res.parado_sem ? '#854F0B' : '')}
${linha('Sem sinal', fmtMin(res.sem_sinal), res.sem_sinal ? '#A8301F' : '')}
${res.almoco ? linha('Almoço', fmtMin(res.almoco)) : ''}
<tr class="total"><td>Total de rota</td><td>${esc(fmtMin(res.total))}</td></tr>
${linha(`Km nos trechos (${fmtKm(res.km_pe)} a pé)`, `${fmtKm(res.km)} km`)}
${linha(`Paradas de ${par.min} min ou mais`, `${res.paradas} (${res.paradas_sem} sem registro)`)}
</tbody></table>
<div class="note">${esc(textoConta(res))}${res.inicio != null ? ` de rota (${esc(hm(res.inicio))} às ${esc(hm(res.fim))})` : ''}. Parado = com registro + sem registro = ${esc(fmtMin(res.parado_com))} + ${esc(fmtMin(res.parado_sem))} = ${esc(fmtMin(res.parado))}.</div>
${semRegistros ? '<div class="banner rr-aviso">Servidor sem a lista de registros do dia: registros indisponíveis, todas as paradas aparecem como "sem registro".</div>' : ''}
${poucosPontos ? '<div class="banner rr-aviso">Poucos pontos neste dia (rota pelo navegador ou celular com a tela apagada): a velocidade fica imprecisa.</div>' : ''}`;
}

export function htmlListaRota(blocos, { semRegistros = false } = {}) {
  if (!blocos.length) return '<div class="sub">Sem pontos suficientes para montar a rota.</div>';
  return blocos.map((b, k) => {
    let bol; let t; let s;
    if (b.tipo === 'parada') {
      const [fundo, txt] = b.regs.length ? COR_PARADA.com : COR_PARADA.sem;
      bol = `<span class="rl-bol" style="background:${fundo};color:${txt}">${Math.round(dur(b))}m</span>`;
      t = `Parado ${hm(b.de)} → ${hm(b.ate)}`;
      s = b.regs.length ? b.regs.map((r) => `${hm(r.ms)} · ${textoRegistro(r)}`).join(' · ') : semRegistros ? 'Registros indisponíveis' : 'Nada registrado no app';
    } else if (b.tipo === 'buraco') {
      bol = `<span class="rl-bol" style="background:#FCEBEB;color:#A8301F">${b.almoco ? 'A' : '!'}</span>`;
      t = `${b.almoco ? 'Almoço' : 'Sem sinal'} ${hm(b.de)} → ${hm(b.ate)}`;
      s = `${fmtMin(dur(b))} sem pontos${b.almoco ? '' : ` · ${motivoTxt(b.motivo)}`}`;
    } else {
      bol = `<span class="rl-bol" style="background:${corVel(b.kmh)};color:#fff">${Math.round(b.kmh)}</span>`;
      t = `${hm(b.de)} → ${hm(b.ate)} · ${fmtKm(b.km)} km`;
      s = `${Math.round(b.kmh)} km/h · ${nomeVel(b.kmh)}`;
    }
    return `<button type="button" class="rl-item" data-rk="${k}">${bol}<span class="flex1"><span class="rl-t">${esc(t)}</span><span class="rl-s">${esc(s)}</span></span></button>`;
  }).join('');
}

/** Regra da parada: campos só para a gestão (pode_editar); o líder só lê. */
export function htmlConfigParada(par, editando = null) {
  if (!par.pode_editar) return `<div class="rc-txt">Parada = ${esc(par.min)} min em ${esc(par.raio_m)} m (definido pela gestão)</div>`;
  const r = editando ? editando.raio_m : par.raio_m; const m = editando ? editando.min : par.min;
  const [r0, r1] = PARADA_LIMITES.raio_m; const [m0, m1] = PARADA_LIMITES.min;
  return `<div class="rc-form">Parada = ficar num raio de <input id="rota-cfg-raio" type="number" inputmode="numeric" min="${r0}" max="${r1}" value="${esc(r)}" aria-label="Raio da parada em metros"> m por <input id="rota-cfg-min" type="number" inputmode="numeric" min="${m0}" max="${m1}" value="${esc(m)}" aria-label="Tempo mínimo da parada em minutos"> min ou mais
<button type="button" class="btn b-dark" id="rota-cfg-salvar">Salvar para todas as unidades</button></div>
<div class="rc-txt" id="rota-cfg-msg">Mude e veja recalcular; só vale para os líderes depois de salvar (gestão).</div>`;
}

/** Rota com poucos pontos para o tempo de rota (APK manda ~1 por minuto): velocidade imprecisa. */
export function poucosPontos(v) {
  const p = num(v && v.pontos_no_dia); const min = num(v && v.minutos_rota_ativa);
  return min >= 60 && p / min < 0.2;
}
