// Chamadas ao servidor (contrato, seção 2).
// POST com corpo JSON em texto e Content-Type text/plain (evita preflight de CORS no Apps Script).
// O Apps Script responde com redirecionamento (302 para googleusercontent): redirect 'follow'.
import { API_URL } from './config.js';

/** Normaliza o erro: o contrato usa {codigo,mensagem}, mas a R8 cita erro:"ocupado" (texto). Aceita os dois. */
export function codigoErro(resp) {
  const e = resp && resp.erro;
  if (!e) return '';
  return typeof e === 'string' ? e : (e.codigo || '');
}

export function mensagemErro(resp) {
  const e = resp && resp.erro;
  return e && typeof e === 'object' && e.mensagem ? e.mensagem : '';
}

export async function chamar(acao, dados = {}, { timeoutMs = 30000 } = {}) {
  if (!navigator.onLine) return { ok: false, erro: { codigo: 'sem_rede', mensagem: 'Sem internet agora.' } };
  const ctrl = new AbortController();
  const relogio = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const r = await fetch(API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ acao, ...dados }),
      redirect: 'follow',
      cache: 'no-store',
      signal: ctrl.signal,
    });
    const texto = await r.text();
    try {
      const j = JSON.parse(texto);
      if (j && typeof j === 'object') return j;
    } catch (_) { /* cai abaixo */ }
    return { ok: false, erro: { codigo: 'resposta_invalida', mensagem: 'Resposta inválida do servidor. Uma nova tentativa será feita.' } };
  } catch (_) {
    return { ok: false, erro: { codigo: 'sem_rede', mensagem: 'Sem internet agora.' } };
  } finally {
    clearTimeout(relogio);
  }
}
