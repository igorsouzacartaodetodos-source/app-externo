// Funções pequenas sem estado: datas, telefone (R1), CPF, texto.

export function uuid() {
  if (crypto.randomUUID) return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

const p2 = (n) => String(Math.floor(Math.abs(n))).padStart(2, '0');

/** ISO 8601 com o fuso do aparelho: 2026-12-16T10:00:00-03:00 (contrato, seção 2). */
export function isoLocal(d = new Date()) {
  const off = -d.getTimezoneOffset();
  const sinal = off >= 0 ? '+' : '-';
  return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}T${p2(d.getHours())}:${p2(d.getMinutes())}:${p2(d.getSeconds())}${sinal}${p2(off / 60)}:${p2(off % 60)}`;
}

export function data(v) {
  if (!v) return null;
  // Data sem hora (ex.: vence_em "2026-12-29") é dia local; new Date() leria como meia-noite UTC (dia anterior em SP).
  const so = typeof v === 'string' && /^(\d{4})-(\d\d)-(\d\d)$/.exec(v);
  const d = so ? new Date(Number(so[1]), Number(so[2]) - 1, Number(so[3])) : v instanceof Date ? v : new Date(v);
  return isNaN(d) ? null : d;
}

export const mesmoDia = (a, b) => a && b && a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

const DIAS = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];
const DIAS_CURTO = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

export const hora = (d) => `${p2(d.getHours())}:${p2(d.getMinutes())}`;
export const diaLongo = (d) => `${DIAS[d.getDay()]}, ${d.getDate()} de ${MESES[d.getMonth()]}`;
export const diaCurto = (d) => `${DIAS_CURTO[d.getDay()]} ${d.getDate()}`;
export const nomeDia = (d) => DIAS[d.getDay()].toLowerCase();

export function amanhaDe(d = new Date()) { const x = new Date(d); x.setDate(x.getDate() + 1); return x; }

/** "Hoje 10:00", "Amanhã 15:00", "Sex 18 · 15:00" */
export function quandoCurto(v) {
  const d = data(v);
  if (!d) return '';
  const hoje = new Date();
  if (mesmoDia(d, hoje)) return `Hoje ${hora(d)}`;
  if (mesmoDia(d, amanhaDe(hoje))) return `Amanhã ${hora(d)}`;
  const ontem = new Date(); ontem.setDate(ontem.getDate() - 1);
  if (mesmoDia(d, ontem)) return `Ontem ${hora(d)}`;
  return `${diaCurto(d)} · ${hora(d)}`;
}

/** "Hoje · 10:05", "Segunda, 14 · 15:20" */
export function quandoHistorico(v) {
  const d = data(v);
  if (!d) return '';
  const hoje = new Date();
  if (mesmoDia(d, hoje)) return `Hoje · ${hora(d)}`;
  const ontem = new Date(); ontem.setDate(ontem.getDate() - 1);
  if (mesmoDia(d, ontem)) return `Ontem · ${hora(d)}`;
  return `${DIAS[d.getDay()]}, ${d.getDate()} · ${hora(d)}`;
}

/** Soma dias úteis (seg a sex). Feriados só o servidor conhece; aqui é estimativa para lead ainda na fila. */
export function somarDiasUteis(d, n) {
  const x = new Date(d);
  let falta = n;
  while (falta > 0) {
    x.setDate(x.getDate() + 1);
    if (x.getDay() !== 0 && x.getDay() !== 6) falta--;
  }
  return x;
}

// ---------- Telefone (R1 do contrato) ----------
export const soDigitos = (s) => String(s || '').replace(/\D/g, '');

export function normalizarTelefone(s) {
  let d = soDigitos(s);
  if (d.length === 13 && d.startsWith('55')) d = d.slice(2);
  if (d.length === 10 && /[6-9]/.test(d[2])) d = d.slice(0, 2) + '9' + d.slice(2);
  return d;
}

export const telefoneValido = (d) => /^\d{2}9\d{8}$/.test(d);

/** Máscara enquanto digita: (11) 98765-4321 ou +55 (11) 98765-4321 */
export function mascararTelefone(s) {
  let d = soDigitos(s).slice(0, 13);
  let prefixo = '';
  if (d.length > 11 && d.startsWith('55')) { prefixo = '+55 '; d = d.slice(2); }
  if (!d) return prefixo.trim();
  if (d.length <= 2) return `${prefixo}(${d}`;
  const ddd = d.slice(0, 2);
  const resto = d.slice(2);
  if (resto.length <= 4) return `${prefixo}(${ddd}) ${resto}`;
  if (resto.length <= 8) return `${prefixo}(${ddd}) ${resto.slice(0, 4)}-${resto.slice(4)}`;
  return `${prefixo}(${ddd}) ${resto.slice(0, 5)}-${resto.slice(5, 9)}`;
}

export function telefoneBonito(d) { return d ? mascararTelefone(d) : ''; }

// ---------- CPF ----------
export function cpfValido(s) {
  const c = soDigitos(s);
  if (c.length !== 11 || /^(\d)\1{10}$/.test(c)) return false;
  for (const t of [9, 10]) {
    let soma = 0;
    for (let i = 0; i < t; i++) soma += Number(c[i]) * (t + 1 - i);
    if (((soma * 10) % 11) % 10 !== Number(c[t])) return false;
  }
  return true;
}

export function mascararCpfDigitando(s) {
  const c = soDigitos(s).slice(0, 11);
  return c.replace(/^(\d{3})(\d)/, '$1.$2').replace(/^(\d{3})\.(\d{3})(\d)/, '$1.$2.$3').replace(/\.(\d{3})(\d{1,2})$/, '.$1-$2');
}

/** Igual ao servidor (R5): •••.•••.•••-NN */
export const cpfMascarado = (s) => { const c = soDigitos(s); return c.length === 11 ? `•••.•••.•••-${c.slice(9)}` : ''; };

// ---------- Texto ----------
export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}

export function iniciais(nome) {
  const p = String(nome || '').trim().split(/\s+/).filter(Boolean);
  if (!p.length) return '?';
  const a = p[0][0] || '';
  const b = p.length > 1 ? (p[p.length - 1][0] || '') : (p[0][1] || '');
  return (a + b).toUpperCase();
}

/** Chave para comparar nomes (unidade, clínica): sem acento, sem maiúscula, só letras e números. */
export const chaveNome = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/gi, '').toLowerCase();

export const plural = (n, um, muitos) => `${n} ${n === 1 ? um : muitos}`;
