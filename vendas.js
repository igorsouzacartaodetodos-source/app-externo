// v0.8.3 (contrato 18.2): "Minhas vendas" do vendedor (e da carteira do líder que vende).
// Lista das vendas da mais nova para a mais antiga pela data da venda (data do CTN quando confirmada; senão a data
// lançada), agrupada por dia, com filtro do mês e os 4 marcadores da documentação (Comprovante · Documento · KYC ·
// Formulário). Cada toque grava o evento `venda_docs` com o estado completo dos 4 (pela fila, como todo evento).
// Fonte: a lista `vendas` do sync (servidor 0.8.3). Servidor antigo (sem a lista e sem os campos doc_*): a tela usa as
// vendas da carteira e mostra a documentação como pendente.
import { ic } from './icones.js';
import { esc, data, plural, diaLongo } from './util.js';

export const DOCS = [
  ['comprovante', 'Comprovante', 'receipt'],
  ['documento', 'Documento', 'id'],
  ['kyc', 'KYC', 'shield-check'],
  ['formulario', 'Formulário', 'clipboard-check'],
];
export const SITUACOES = { aguardando_ctn: ['Aguardando CTN', 't-m'], confirmada: ['Confirmada', 't-g'], recusada: ['Recusada', 't-q'] };
const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

const sim = (v) => (typeof v === 'boolean' ? v : /^(sim|s|true|1|x)$/i.test(String(v == null ? '' : v).trim()));
const p2 = (n) => String(n).padStart(2, '0');
export const diaTxt = (d) => (d ? `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}` : '');
export const mesDe = (d = new Date()) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}`;
const soDia = (v) => { const s = String(v || ''); if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10); return diaTxt(data(v)); };

/** Estado dos 4 marcadores vindo do servidor (campo ausente ou vazio = pendente). */
export function docsDoServidor(v) {
  const o = {};
  for (const [k] of DOCS) o[k] = sim(v && v[`doc_${k}`]);
  return o;
}
/** O evento venda_docs mais recente da fila para o lead (vale o mais recente por `em`), ou null. */
export function docsDaFila(leadId, fila = []) {
  let ult = null;
  for (const ev of fila) {
    if (ev.tipo !== 'venda_docs' || ev.lead_id !== leadId || ev._status === 'recusado') continue;
    if (!ult || String(ev.em) >= String(ult.em)) ult = ev;
  }
  if (!ult) return null;
  const o = {};
  for (const [k] of DOCS) o[k] = ult[k] === true;
  return o;
}
export const docPendente = (d) => DOCS.some(([k]) => !d[k]);
export const docsFeitos = (d) => DOCS.filter(([k]) => d[k]).length;

/** Situação a partir do status do lead (carteira) ou da lista do servidor. */
function situacaoDoStatus(st) { return st === 'venda_confirmada' ? 'confirmada' : 'aguardando_ctn'; }

/**
 * Junta a lista do servidor (`vendasServidor`, null = servidor sem a lista) com a carteira do aparelho (vendas lançadas
 * agora, ainda na fila) e a fila (marcadores ainda não enviados). Devolve da mais nova para a mais antiga.
 */
export function montarVendas({ vendasServidor = null, carteira = [], fila = [], trocas = {} } = {}) {
  const mapa = new Map();
  for (const v of Array.isArray(vendasServidor) ? vendasServidor : []) {
    if (!v || !v.lead_id) continue;
    const sit = SITUACOES[v.situacao] ? v.situacao : 'aguardando_ctn';
    mapa.set(String(v.lead_id), {
      lead_id: String(v.lead_id), nome: v.nome || '', matricula: String(v.matricula || ''), situacao: sit,
      data_venda: soDia(v.data_venda) || soDia(v.data_ctn) || soDia(v.venda_em), venda_em: v.venda_em || v.recusada_em || '',
      tipo_venda: v.tipo_venda || '', motivo_recusa: v.motivo_recusa || '', docs: docsDoServidor(v), doc_em: v.doc_em || '',
    });
  }
  // Carteira do aparelho: venda lançada ainda na fila (ou servidor sem a lista `vendas`); venda nova depois de uma recusa.
  for (const l of carteira) {
    if (l.status !== 'venda' && l.status !== 'venda_confirmada') continue;
    const id = String(l.lead_id);
    const ja = mapa.get(id);
    const sit = situacaoDoStatus(l.status);
    if (ja && ja.situacao !== 'recusada') continue; // a lista do servidor vale; só a venda lançada de novo passa por cima da recusa
    const dia = l.status === 'venda_confirmada' ? (soDia(l.venda_data_ctn) || soDia(l.venda_em)) : (soDia(l.venda_em) || soDia(l.criado_em));
    mapa.set(id, {
      lead_id: id, nome: l.nome || (ja && ja.nome) || '', matricula: String(l.matricula || (ja && ja.matricula) || ''), situacao: sit,
      data_venda: dia, venda_em: l.venda_em || '', tipo_venda: l.tipo_venda || '', motivo_recusa: '',
      docs: ja ? ja.docs : docsDoServidor(l), doc_em: ja ? ja.doc_em : (l.doc_em || ''), _fila: !!l._pend,
    });
  }
  const lista = [...mapa.values()];
  for (const v of lista) {
    // fila: o marcador tocado e ainda não enviado vale por cima do servidor (lead_id do aparelho ou o final)
    const ids = [v.lead_id, ...Object.keys(trocas).filter((k) => trocas[k] === v.lead_id)];
    let f = null;
    for (const id of ids) { const x = docsDaFila(id, fila); if (x) f = x; }
    if (f) { v.docs = f; v._docsFila = true; }
    v.pendente = v.situacao !== 'recusada' && docPendente(v.docs);
  }
  lista.sort((a, b) => (a.data_venda === b.data_venda ? String(b.venda_em).localeCompare(String(a.venda_em)) : (a.data_venda < b.data_venda ? 1 : -1)));
  return lista;
}

export const doMes = (lista, mes) => lista.filter((v) => String(v.data_venda).slice(0, 7) === mes);

/** Contagens da lista (do mês escolhido): vendas = lançadas + confirmadas; recusadas à parte (não são venda). */
export function contar(lista) {
  const c = { vendas: 0, pendentes: 0, confirmadas: 0, aguardando: 0, recusadas: 0 };
  for (const v of lista) {
    if (v.situacao === 'recusada') { c.recusadas++; continue; }
    c.vendas++;
    if (v.situacao === 'confirmada') c.confirmadas++; else c.aguardando++;
    if (v.pendente) c.pendentes++;
  }
  return c;
}
/** "12 vendas registradas · 3 com documentação pendente" (contrato 18.2; "registradas" porque inclui as que aguardam o CTN). */
export function textoContador(c) {
  const pend = c.pendentes ? `${c.pendentes} com documentação pendente` : 'documentação completa';
  return `${plural(c.vendas, 'venda registrada', 'vendas registradas')} · ${c.vendas ? pend : 'nenhuma pendência'}`;
}

/** [{dia:'AAAA-MM-DD', itens:[...]}] na ordem da lista. */
export function agruparPorDia(lista) {
  const grupos = [];
  for (const v of lista) {
    const g = grupos[grupos.length - 1];
    if (g && g.dia === v.data_venda) g.itens.push(v); else grupos.push({ dia: v.data_venda, itens: [v] });
  }
  return grupos;
}

/** Meses para o filtro: o atual e os que têm venda (mais novo primeiro). */
export function mesesDaLista(lista, agora = new Date()) {
  const s = new Set([mesDe(agora)]);
  for (const v of lista) if (/^\d{4}-\d{2}/.test(v.data_venda)) s.add(v.data_venda.slice(0, 7));
  return [...s].sort().reverse();
}
export function nomeMes(mes) {
  const [a, m] = String(mes).split('-').map(Number);
  return `${MESES[(m || 1) - 1]}${a !== new Date().getFullYear() ? ` de ${a}` : ''}`;
}
function tituloDia(dia) {
  const d = data(`${dia}T12:00:00`);
  if (!d) return 'Sem data';
  const hoje = new Date(); const ontem = new Date(); ontem.setDate(hoje.getDate() - 1);
  if (diaTxt(d) === diaTxt(hoje)) return `Hoje · ${diaLongo(d).split(', ')[1]}`;
  if (diaTxt(d) === diaTxt(ontem)) return `Ontem · ${diaLongo(d).split(', ')[1]}`;
  return diaLongo(d);
}

/** Os 4 marcadores de uma venda (tocáveis; recusada = só leitura). `acao` = data-acao (vendedor) ou data-l (líder). */
export function htmlMarcadores(v, { atributo = 'data-acao', acao = 'venda-doc', travado = false } = {}) {
  const so = travado || v.situacao === 'recusada';
  return `<div class="docs" role="group" aria-label="Documentação da venda de ${esc(v.nome)}">${DOCS.map(([k, t, icone]) => {
    const feito = !!v.docs[k];
    return `<button type="button" class="doc ${feito ? 'feito' : ''}" ${so ? 'disabled' : `${atributo}="${acao}" data-id="${esc(v.lead_id)}" data-doc="${k}"`} aria-pressed="${feito}" aria-label="${esc(t)}: ${feito ? 'feito' : 'pendente'}">${ic(feito ? 'circle-check' : icone)}<span>${esc(t)}</span></button>`;
  }).join('')}</div>`;
}

function linhaVenda(v) {
  const [sit, cor] = SITUACOES[v.situacao];
  const mat = v.matricula ? `Matrícula ${esc(v.matricula)}` : 'Sem matrícula';
  const extra = [v.tipo_venda === 'migracao' ? 'migração' : '', v._fila ? 'na fila' : ''].filter(Boolean).join(' · ');
  return `<div class="card venda-l${v.situacao === 'recusada' ? ' recusada' : ''}">
<div class="row entre" style="align-items:flex-start;gap:10px"><div class="flex1" style="min-width:0"><div class="nome linha1">${esc(v.nome || 'Cliente')}</div><div class="sub" style="margin:1px 0 0">${mat}${extra ? ` · ${esc(extra)}` : ''}</div></div><span class="tag ${cor}" style="margin:2px 0 0">${esc(sit)}</span></div>
${v.situacao === 'recusada' ? `<div class="sub vl-rec">${ic('ban')} Recusada pelo líder${v.motivo_recusa ? `: ${esc(v.motivo_recusa)}` : ''}</div>` : htmlMarcadores(v)}
</div>`;
}

/** Tela "Minhas vendas". `lista` = montarVendas(...); `mes` = 'AAAA-MM'; `voltar` = hash de onde veio. */
export function htmlMinhasVendas({ lista, mes, voltar = '#dia', servidorSemDocs = false, rodape = '', tabbar = '' }) {
  const meses = mesesDaLista(lista);
  const doM = doMes(lista, mes);
  const c = contar(doM);
  const partes = [c.confirmadas ? plural(c.confirmadas, 'confirmada no CTN', 'confirmadas no CTN') : '', c.aguardando ? plural(c.aguardando, 'aguardando o CTN', 'aguardando o CTN') : ''].filter(Boolean).join(' · ');
  const grupos = agruparPorDia(doM);
  return `<main class="wrap" id="minhas-vendas">
<div class="topo-volta"><a href="${esc(voltar)}" class="ico-btn" aria-label="Voltar" style="margin-left:-12px">${ic('chevron-left')}</a><div style="font-weight:700;font-size:16px">Minhas vendas</div><span style="width:48px"></span></div>
<div class="card mv-topo"><div class="mv-n">${esc(textoContador(c))}</div>${partes ? `<div class="mv-p">${esc(partes)}</div>` : ''}${c.recusadas ? `<div class="mv-p">${esc(plural(c.recusadas, 'venda recusada pelo líder (não conta)', 'vendas recusadas pelo líder (não contam)'))}</div>` : ''}</div>
<div class="chips rola" style="margin-top:12px" role="group" aria-label="Mês">${meses.map((m) => `<button type="button" class="chip" data-acao="vendas-mes" data-v="${esc(m)}" aria-pressed="${m === mes}">${esc(nomeMes(m))}</button>`).join('')}</div>
${servidorSemDocs ? `<div class="banner banner-alerta" style="margin-top:6px">${ic('info-circle')} A documentação marcada aqui fica guardada no celular e é enviada quando o sistema for atualizado.</div>` : ''}
<div class="sub" style="margin:8px 2px 0">Toque em cada item quando a documentação estiver pronta.</div>
${grupos.length ? grupos.map((g) => `<div class="lbl">${esc(tituloDia(g.dia))} · ${esc(plural(g.itens.length, 'venda', 'vendas'))}</div>${g.itens.map(linhaVenda).join('')}`).join('') : `<div class="card vazio" style="margin-top:14px">Nenhuma venda em ${esc(nomeMes(mes))}.</div>`}
${rodape}
</main>${tabbar}`;
}
