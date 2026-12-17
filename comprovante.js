// Comprovante da regularização (v0.7.2, contrato 15.8): foto obrigatória em pagou_pix e pagou_site.
// O app reduz a imagem (lado maior 1000 px, JPEG 0,6), guarda no aparelho (IndexedDB, chave kv `comp_<id>`) e envia
// em partes pelo `comprovante_enviar` depois que o evento `regularizacao` foi aceito. Só sai do aparelho quando todas
// as partes chegaram. O vendedor vê "Comprovante enviado" ou "Comprovante na fila".
import { E, chamarServidor, aoMudar } from './estado.js';
import { uuid } from './util.js';

export const PARTE_MAX = 45000; // caracteres base64 por parte (15.8)
export const PARTES_MAX = 8;
export const LADO_MAX = 1000;
export const QUALIDADE = 0.6;

/** Tamanho final mantendo a proporção: lado maior = no máximo `max`. */
export function medidaReduzida(w, h, max = LADO_MAX) {
  const m = Math.max(w, h);
  if (!m || m <= max) return { w: Math.round(w), h: Math.round(h) };
  const f = max / m;
  return { w: Math.max(1, Math.round(w * f)), h: Math.max(1, Math.round(h * f)) };
}

/** Parte o base64 em pedaços de até PARTE_MAX; mais de PARTES_MAX = null (grande demais). */
export function partirBase64(b64, max = PARTE_MAX, limite = PARTES_MAX) {
  const s = String(b64 || '');
  if (!s) return null;
  const partes = [];
  for (let i = 0; i < s.length; i += max) partes.push(s.slice(i, i + max));
  return partes.length > limite ? null : partes;
}

/**
 * Lê o arquivo da câmera/galeria e devolve {mime, dados (base64 sem cabeçalho), partes, w, h, dataUrl}.
 * Se passar de 8 partes, tenta qualidade menor e depois 800 px. Só no navegador.
 */
export async function reduzirImagem(arquivo) {
  if (!arquivo) throw new Error('Nenhuma foto escolhida.');
  const url = URL.createObjectURL(arquivo);
  try {
    const img = await new Promise((ok, falha) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => falha(new Error('Não foi possível abrir a foto.')); i.src = url; });
    for (const [lado, q] of [[LADO_MAX, QUALIDADE], [LADO_MAX, 0.45], [800, 0.45], [700, 0.35]]) {
      const { w, h } = medidaReduzida(img.naturalWidth, img.naturalHeight, lado);
      const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
      const cx = cv.getContext('2d'); cx.fillStyle = '#fff'; cx.fillRect(0, 0, w, h); cx.drawImage(img, 0, 0, w, h);
      const dataUrl = cv.toDataURL('image/jpeg', q);
      const dados = dataUrl.slice(dataUrl.indexOf(',') + 1);
      const partes = partirBase64(dados);
      if (partes) return { mime: 'image/jpeg', dados, partes, w, h, dataUrl };
    }
    throw new Error('A foto ficou grande demais. Tire outra, mais próxima do comprovante.');
  } finally { URL.revokeObjectURL(url); }
}

// ---------- fila dos comprovantes ----------
const IDX = 'comprovantes'; // [{comprovante_id, evento_id, matricula, total, enviadas:[n], mime, em}]
const OK = 'comprovantes_ok'; // ids enviados inteiros (últimos 100), para mostrar "Comprovante enviado"
const lerIdx = async () => (await E.db.get(IDX)) || [];
let enviando = false;
let aoEnviar = null;
/** Avisa a tela quando um comprovante sai inteiro (toast "Comprovante enviado"). */
export const quandoComprovanteEnviado = (fn) => { aoEnviar = fn; };

/** Novo id de comprovante (vai no evento antes de a foto sair). */
export const novoComprovanteId = () => uuid();

/** Guarda a foto na fila do aparelho. Devolve o registro do índice. */
export async function guardarComprovante({ comprovante_id, evento_id, matricula = '', mime = 'image/jpeg', partes }) {
  if (!comprovante_id || !evento_id || !Array.isArray(partes) || !partes.length) throw new Error('Comprovante incompleto.');
  await E.db.set(`comp_${comprovante_id}`, partes);
  const idx = (await lerIdx()).filter((c) => c.comprovante_id !== comprovante_id);
  const reg = { comprovante_id, evento_id, matricula: String(matricula), total: partes.length, enviadas: [], mime, em: new Date().toISOString() };
  idx.push(reg);
  await E.db.set(IDX, idx);
  return reg;
}

/** Comprovantes ainda no aparelho. */
export const comprovantesNaFila = async () => lerIdx();

/** 'enviado' | 'fila' | '' (desconhecido). */
export async function estadoComprovante(id) {
  if (!id) return '';
  if ((await lerIdx()).some((c) => c.comprovante_id === id)) return 'fila';
  if (((await E.db.get(OK)) || []).includes(id)) return 'enviado';
  return '';
}
/** Última situação conhecida por matrícula (para a ficha), sem ler o banco a cada desenho. */
export const SITUACAO = new Map(); // matrícula → 'fila' | 'enviado'
export async function atualizarSituacao() {
  const idx = await lerIdx();
  const ok = new Set((await E.db.get(OK)) || []);
  for (const [m, st] of [...SITUACAO]) if (st === 'fila' && !idx.some((c) => c.matricula === m)) SITUACAO.set(m, 'enviado');
  for (const c of idx) SITUACAO.set(c.matricula, 'fila');
  return { fila: idx.length, ok: ok.size };
}
export const textoSituacao = (st) => (st === 'enviado' ? 'Comprovante enviado' : st === 'fila' ? 'Comprovante na fila' : '');

/**
 * Envia as partes que faltam. O evento tem de já ter saído da fila de eventos (aceito pelo servidor); evento recusado
 * deixa o comprovante guardado. Parada no 1º erro (sem sinal, sessão): tenta de novo no próximo ciclo.
 * `chamar` só para os testes. Na demonstração, marca como enviado sem servidor.
 */
export async function enviarComprovantes({ chamar = chamarServidor } = {}) {
  if (enviando || !E.db) return { enviados: 0 };
  enviando = true;
  let enviados = 0;
  try {
    for (const c of await lerIdx()) {
      if (E.fila.some((ev) => ev.evento_id === c.evento_id)) continue; // evento ainda não aceito (ou recusado)
      const partes = (await E.db.get(`comp_${c.comprovante_id}`)) || [];
      let erro = false;
      if (!E.demo) {
        for (let i = 0; i < partes.length; i++) {
          const parte = i + 1;
          if (c.enviadas.includes(parte)) continue;
          const r = await chamar('comprovante_enviar', { evento_id: c.evento_id, comprovante_id: c.comprovante_id, parte, total: partes.length, mime: c.mime, dados: partes[i] });
          if (!r || !r.ok) { erro = true; break; }
          c.enviadas.push(parte);
          const idx = await lerIdx();
          await E.db.set(IDX, idx.map((x) => (x.comprovante_id === c.comprovante_id ? { ...x, enviadas: c.enviadas.slice() } : x)));
        }
      }
      if (erro) break;
      await E.db.del(`comp_${c.comprovante_id}`);
      await E.db.set(IDX, (await lerIdx()).filter((x) => x.comprovante_id !== c.comprovante_id));
      await E.db.set(OK, [...((await E.db.get(OK)) || []), c.comprovante_id].slice(-100));
      SITUACAO.set(c.matricula, 'enviado');
      enviados++;
      if (aoEnviar) try { aoEnviar(c); } catch (e) { console.error(e); }
    }
  } finally { enviando = false; }
  return { enviados };
}

/** Liga o envio automático: depois de cada mudança com a fila de eventos vazia daquele evento (sync aplicado). */
let ligado = false;
export function ligarComprovantes() {
  if (ligado) return; ligado = true;
  atualizarSituacao().catch(() => {});
  let t = null;
  aoMudar(() => { if (E.sincronizando) return; clearTimeout(t); t = setTimeout(() => { enviarComprovantes().catch(() => {}); }, 800); });
}
