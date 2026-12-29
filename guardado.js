// v0.8.1 (contrato 17.2): a última resposta das leituras do líder fica guardada no aparelho (IndexedDB, loja kv).
// Ao abrir a tela: mostra a guardada na hora e pede a nova por trás. Sair ou trocar de líder apaga tudo.
// Nada de CPF completo no guardado: a ficha com CPF continua só pela rede.
import { ic } from './icones.js';

// 0.8.8 (23): 'lg2|'. O guardado de antes ('lg|') podia ter vendedor que o líder não vê mais: sai do aparelho ao abrir.
const PREFIXO = 'lg2|';
const PREFIXO_ANTIGO = 'lg|';
/** Leituras guardadas (17.1 + 17.2). lider_portas_resumo só com nivel 'bairro'. */
export const ACOES_GUARDADAS = new Set([
  'lider_painel', 'lider_leads', 'lider_alertas', 'lider_mapa', 'lider_portas_resumo',
  'lider_consultas', 'lider_regularizacoes', 'lider_sugestoes',
]);
export function guardavel(acao, dados = {}) {
  if (!ACOES_GUARDADAS.has(acao)) return false;
  if (acao === 'lider_portas_resumo') return dados && dados.nivel === 'bairro';
  return true;
}

/** JSON com as chaves em ordem (a mesma pergunta dá sempre a mesma chave). */
function ordenado(v) {
  if (Array.isArray(v)) return v.map(ordenado);
  if (v && typeof v === 'object') { const o = {}; for (const k of Object.keys(v).sort()) o[k] = ordenado(v[k]); return o; }
  return v;
}
/** Chave = líder + ação + parâmetros (sem token, sem fresco). */
export function chaveGuardado(lider, acao, dados = {}) {
  const p = {};
  for (const [k, v] of Object.entries(dados || {})) if (k !== 'token' && k !== 'fresco' && v !== undefined) p[k] = v;
  return `${PREFIXO}${String(lider || '').toUpperCase()}|${acao}|${JSON.stringify(ordenado(p))}`;
}

const CPF_FORMATADO = /\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/g;
/**
 * Cópia sem CPF completo: campo com "cpf" no nome (menos os mascarados, *_m) sai do objeto e o objeto ganha
 * `_cpf_pela_rede: true` (a tela sabe que o CPF existe, mas só vem pela rede). CPF formatado dentro de texto vira máscara.
 */
export function semCpf(v) {
  if (Array.isArray(v)) return v.map(semCpf);
  if (v && typeof v === 'object') {
    const o = {};
    let tirou = false;
    for (const [k, x] of Object.entries(v)) {
      if (/cpf/i.test(k) && !/_m$|mascar/i.test(k) && typeof x !== 'boolean') {
        if (String(x == null ? '' : x).replace(/\D/g, '').length >= 11) { tirou = true; continue; }
      }
      o[k] = semCpf(x);
    }
    if (tirou) o._cpf_pela_rede = true;
    return o;
  }
  if (typeof v === 'string') return v.replace(CPF_FORMATADO, (c) => `•••.•••.•••-${c.slice(-2)}`);
  return v;
}

/** Hora do dado: cache.gerado_em do servidor 0.8.1; servidor 0.8.0 (sem cache) = hora em que chegou. */
export function horaDoDado(resp, agora = Date.now()) {
  const g = resp && resp.cache && resp.cache.gerado_em;
  const t = g ? new Date(g).getTime() : NaN;
  return Number.isFinite(t) ? t : agora;
}

export function criarGuardado(db) {
  const ok = () => db && typeof db.get === 'function';
  return {
    async ler(lider, acao, dados) {
      if (!ok() || !lider || !guardavel(acao, dados)) return null;
      try { const g = await db.get(chaveGuardado(lider, acao, dados)); return g && g.resp ? g : null; } catch (_) { return null; }
    },
    async gravar(lider, acao, dados, resp, agora = Date.now()) {
      if (!ok() || !lider || !resp || !resp.ok || !guardavel(acao, dados)) return;
      try { await db.set(chaveGuardado(lider, acao, dados), { em: horaDoDado(resp, agora), resp: semCpf(resp) }); } catch (_) { /* aparelho cheio: segue sem guardar */ }
    },
    /** 0.8.8: apaga o guardado das versões anteriores. */
    async apagarAntigo() {
      if (!ok() || typeof db.chaves !== 'function') return;
      try { for (const c of await db.chaves()) if (String(c).startsWith(PREFIXO_ANTIGO)) await db.del(c); } catch (_) { /* segue */ }
    },
    /** Apaga o guardado (sair: de todos; login: de todos menos o líder que entrou). */
    async apagarTudo(manterLider = '') {
      if (!ok() || typeof db.chaves !== 'function') return;
      const manter = manterLider ? `${PREFIXO}${String(manterLider).toUpperCase()}|` : null;
      try {
        for (const c of await db.chaves()) {
          const k = String(c);
          if (k.startsWith(PREFIXO) && !(manter && k.startsWith(manter))) await db.del(c);
        }
      } catch (_) { /* segue */ }
    },
  };
}

// ---------- selo "Atualizando…" / "Atualizado às 14h32" / "Sem internet · dados de 14h32" ----------
export function horaCurta(t) {
  const d = new Date(t);
  if (!Number.isFinite(d.getTime())) return '';
  return `${d.getHours()}h${String(d.getMinutes()).padStart(2, '0')}`;
}
/** estado = {atualizando, em (ms), semRede} */
export function textoSelo(e = {}) {
  if (e.atualizando) return 'Atualizando…';
  if (e.semRede && e.em) return `Sem internet · dados de ${horaCurta(e.em)}`;
  if (e.semRede) return 'Sem internet';
  if (e.em) return `Atualizado às ${horaCurta(e.em)}`;
  return '';
}
/** botao = atributo do botão Atualizar (ex.: 'data-l="atualizar"'); vazio = sem botão (a tela já tem o seu). */
export function htmlSelo(e = {}, botao = '') {
  const t = textoSelo(e);
  const tom = e.atualizando ? 'busca' : e.semRede ? 'off' : 'ok';
  return `<div class="selo-l selo-${tom}" id="l-selo"><span class="selo-t" role="status" aria-live="polite">${t ? `<i aria-hidden="true"></i>${t}` : ''}</span>${botao ? `<button type="button" class="atu-l" ${botao} aria-label="Atualizar" title="Atualizar" ${e.atualizando ? 'aria-busy="true"' : ''}>${ic('refresh')}</button>` : ''}</div>`;
}
