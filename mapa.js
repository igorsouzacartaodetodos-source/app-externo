// Tela Mapa do sistema do líder (contrato 12.3 e 12.6, ação lider_mapa).
// Leaflet 1.9.4 guardado em vendor/leaflet/ (pacote npm leaflet@1.9.4, integrity sha512-nxS1ynzJOmOlHp+iL3FyWqK89GtNL8U8rvlMOsQdTTssxZwCXh8N2NB3GDQOL+YR3XnWyZAxwQixURb+FA74PA==,
// conferido em 15/12/2026), sem CDN. Mapa de fundo: OpenStreetMap (precisa de internet; sem internet os pontos aparecem sem o fundo).
// Ícone de cada vendedor no último ponto: verde < 5 min, amarelo < 30 min, cinza mais que isso ou sem ponto.
// Toque no ícone (ou na lista) → rota do dia; trechos sem sinal tracejados em vermelho com o horário e o motivo.
// As partes somam o total (regra do Igor, 09/12): rota ativa + sem sinal = expediente decorrido; motivos somam o sem sinal.
// v0.8.4 (contrato 19): rota do vendedor selecionado com horários, paradas e velocidade (cálculo em rota.js, igual à
// simulação aprovada): balão de horário ao passar/tocar na linha, marcos de 30 min, paradas verde/âmbar, linha do dia
// sincronizada com o mapa nos dois sentidos, lista de paradas/trechos e resumo que fecha no total.
import { ic } from './icones.js';
import { esc, data, hora, diaLongo } from './util.js';
import { horaDoDado, htmlSelo } from './guardado.js';
import {
  calcularRota, resumoRota, parametrosParada, validarParada, textoPonto, htmlBalaoPonto, htmlBalaoBloco, htmlFaixa, htmlLegendaRota,
  htmlResumoRota, htmlListaRota, htmlConfigParada, poucosPontos, corVel, duracaoMin, hm, COR_PARADA, blocoNaHora,
  linhaDesenho, deslocarLinha, setasDaLinha, passagensNoLugar, htmlBalaoPassagens, htmlFoco,
} from './rota.js';
import { desenharRegiao, limitesDaRegiao, siglasDaUnidade } from './regiao.js';

const M = {
  data: hojeTxt(), r: null, sel: '', erro: '', carregando: false, em: null, semRede: false, // 17.2: selo
  mapa: null, grupoV: null, grupoSel: null, ajusteFeito: '', relogio: null,
  rota: null, selK: '', cfgEdit: null, cfgMsg: '', balaoLL: null, quente: null, // v0.8.4 (19)
  balaoFixo: false, regiao: true, grupoReg: null, regiaoDe: '', // v0.8.5 (20): trecho isolado, passagens e nossa região
};
let api = null;
let lerGuardado = async () => null;
let tratarErro = (r) => (r && r.erro && r.erro.mensagem) || 'Não foi possível concluir agora. Tente novamente.';

export function configurarMapa(opcoes) {
  api = opcoes.api;
  if (opcoes.lerGuardado) lerGuardado = opcoes.lerGuardado;
  if (opcoes.tratarErro) tratarErro = opcoes.tratarErro;
}

function hojeTxt(d = new Date()) { return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }
const num = (v) => Number(v) || 0;
const CORES_PIN = { verde: '#2E8B57', amarelo: '#E3A21A', cinza: '#8A9A90' };
export function corDoPonto(min) {
  if (min == null || min === '') return 'cinza';
  if (Number(min) < 5) return 'verde';
  if (Number(min) < 30) return 'amarelo';
  return 'cinza';
}
const MOTIVOS = {
  gps_desligado: 'GPS desligado', sem_permissao: 'sem permissão de localização', economia_bateria: 'economia de bateria',
  sem_internet: 'sem internet', servico_parado: 'app parado', reiniciou: 'celular reiniciou', hora_mexida: 'hora do celular mexida',
  sem_motivo: 'motivo não identificado', '': 'motivo não identificado',
};
const motivoTxt = (m) => MOTIVOS[m ?? ''] || String(m).replace(/_/g, ' ');
const CONFERENCIA = {
  conferida: ['conferida pela rota', 't-g'], pendente: ['conferindo', 't-n'], sem_passar: ['a confirmar: rota longe do endereço', 't-m'],
  sem_rota: ['sem rota para conferir', 't-n'], sem_casa: ['lead sem endereço no mapa', 't-n'], aparelho_gestao: ['aparelho da gestão', 't-n'],
};
const hh = (iso) => { const d = data(iso); return d ? hora(d).replace(':', 'h') : ''; };
function fmtMin(m) {
  const n = Math.round(num(m));
  if (n < 60) return `${n} min`;
  return `${Math.floor(n / 60)}h${String(n % 60).padStart(2, '0')}`;
}
const fmtKm = (k) => `${num(k).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} km`;
const inicial = (nome) => (String(nome || '?').trim()[0] || '?').toUpperCase();
const somaTxt = (partes, total, fmt) => (partes.length > 1 ? `${partes.map(fmt).join(' + ')} = ${fmt(total)}` : fmt(total));
const textoBuraco = (b) => `sem sinal ${hh(b.inicio)}–${b.aberto ? 'agora' : hh(b.fim)} (${motivoTxt(b.motivo)})`;
function quandoPonto(v) {
  if (v.rota_fora_da_planilha) return 'rota deste dia fora do painel';
  if (!v.ultimo_ponto) return 'sem ponto neste dia';
  const m = v.minutos_desde_ultimo_ponto;
  return `último ponto ${hh(v.ultimo_ponto.em)}${m != null && M.data === hojeTxt() ? ` · há ${fmtMin(m)}` : ''}`;
}

// ---------- HTML ----------
export function htmlMapa() {
  const d = data(M.data) || new Date();
  return `<div class="top"><div><h1>Mapa</h1><div class="sub">${esc(diaLongo(d))} · rota desde que o app ligou${M.data === hojeTxt() ? ' · atualiza a cada 2 min' : ''}</div>${seloMapa()}</div>
<div class="row"><label class="chip-l">${ic('calendar')}<span class="sr">Dia</span><input type="date" id="l-data-mapa" value="${esc(M.data)}" max="${hojeTxt()}"></label>
<button type="button" class="chip-l" data-l="mapa-recarregar">${ic('refresh')} Atualizar</button></div></div>
<div id="mapa-erro">${M.erro ? `<div class="banner" style="background:#FDE3DF;color:#7E2214"><b>${esc(M.erro)}</b></div>` : ''}</div>
<div class="grid gmapa"><div class="card mapa-card"><div class="mapa-caixa"><div id="mapa-l" role="region" aria-label="Mapa com a posição dos vendedores"></div><div id="mapa-balao" class="rb" role="status" hidden></div><div id="mapa-foco" class="mapa-foco" role="group" aria-label="Trecho em destaque" hidden></div></div>
<div class="mapa-legenda"><span><i style="background:${CORES_PIN.verde}"></i>agora (até 5 min)</span><span><i style="background:${CORES_PIN.amarelo}"></i>até 30 min</span><span><i style="background:${CORES_PIN.cinza}"></i>mais de 30 min</span><span><b class="tracejado"></b>sem sinal</span><button type="button" class="mapa-reg" id="mapa-regiao" aria-pressed="${M.regiao}"><i></i>Nossa região</button></div>
<div id="mapa-rota" class="mapa-rota"${M.sel ? '' : ' hidden'}><div class="lbl">Linha do dia</div><div id="mapa-rota-faixa">${htmlFaixaAtual()}</div>${htmlLegendaRota()}<div class="note">As setas mostram o sentido: na mesma rua, ida e volta ficam lado a lado. Clique na linha para ver cada horário em que ele passou ali.</div><div id="mapa-rota-conta" class="rf-conta">${htmlContaAtual()}</div><div id="mapa-rota-cfg" class="rc">${htmlCfgAtual()}</div></div></div>
<div id="mapa-painel">${painel()}</div></div>`;
}

function pinHtml(v, grande = false) {
  const cor = corDoPonto(v.ultimo_ponto ? v.minutos_desde_ultimo_ponto : null);
  return `<span class="pin pin-${cor}${grande ? ' pin-g' : ''}" aria-hidden="true">${esc(inicial(v.nome))}</span>`;
}

function painel() {
  if (!M.r) return `<div class="card vazio">${M.carregando ? 'Carregando o mapa…' : 'Sem dados ainda.'}</div>`;
  const vs = M.r.vendedores || [];
  const v = vs.find((x) => x.chave === M.sel);
  if (v) return detalhe(v);
  const e = M.r.equipe || {};
  const exp = M.r.expediente || {};
  const lista = vs.map((x) => `<button type="button" class="mapa-v" data-l="mapa-sel" data-id="${esc(x.chave)}">${pinHtml(x)}<span class="flex1"><b>${esc(x.nome)}</b><span class="sub">${esc(quandoPonto(x))}</span></span><span class="mapa-v-num"><b>${esc(fmtKm(x.km))}</b><span class="sub">${x.rota_fora_da_planilha ? '' : num(x.minutos_sem_sinal) ? `${esc(fmtMin(x.minutos_sem_sinal))} sem sinal` : 'sem buraco'}</span></span>${ic('chevron-right')}</button>`).join('')
    || '<div class="vazio">Nenhum vendedor com rota neste dia.</div>';
  return `<div class="card"><div class="lbl">Vendedores · toque para ver a rota</div>${lista}${vs.some((x) => x.rota_fora_da_planilha) ? avisoForaDaPlanilha() : ''}</div>
<div class="card" style="margin-top:12px"><div class="lbl">Equipe no dia${exp.dia_util === false ? ' · sem expediente' : ''}</div>
<table><tbody>
<tr><td>Km andados</td><td><b>${esc(fmtKm(e.km))}</b></td></tr>
<tr><td>Rota ativa</td><td><b>${esc(fmtMin(e.minutos_rota_ativa))}</b></td></tr>
<tr><td>Sem sinal</td><td><b>${esc(fmtMin(e.minutos_sem_sinal))}</b></td></tr>
<tr class="total"><td>Expediente decorrido</td><td>${esc(fmtMin(e.minutos_expediente_decorrido))}</td></tr>
<tr><td>Leads registrados</td><td><b>${num(e.leads_anotados)}</b>${num(e.leads_longe_da_rota) ? ` <span class="tag t-q">${num(e.leads_longe_da_rota)} longe da rota</span>` : ''}</td></tr>
</tbody></table>
<div class="note">Km: ${esc(somaTxt(vs.map((x) => x.km), e.km, fmtKm))}<br>Rota ativa + sem sinal = ${esc(fmtMin(e.minutos_rota_ativa))} + ${esc(fmtMin(e.minutos_sem_sinal))} = ${esc(fmtMin(e.minutos_expediente_decorrido))} de expediente (soma de ${num(e.vendedores)} ${num(e.vendedores) === 1 ? 'vendedor' : 'vendedores'})</div></div>`;
}

const diaBr = (d) => (/^\d{4}-\d\d-\d\d$/.test(String(d)) ? `${d.slice(8)}/${d.slice(5, 7)}` : '');
function avisoForaDaPlanilha() {
  const desde = diaBr(M.r && M.r.rota_desde);
  return `<div class="banner" style="background:#EEF4EA;color:#0F3D2E;margin-top:12px">A rota deste dia não está mais no painel${desde ? `, que guarda de ${desde} em diante` : ''}. Os pontos continuam guardados no banco. Isto não quer dizer que o vendedor ficou sem sinal.</div>`;
}

function detalhe(v) {
  if (v.rota_fora_da_planilha) {
    return `<div class="card"><div class="row" style="justify-content:space-between"><div class="row">${pinHtml(v, true)}<div style="font-size:18px;font-weight:700">${esc(v.nome)}</div></div>
<button type="button" class="btn b-out" data-l="mapa-sel" data-id="" aria-label="Ver todos">${ic('users')} Todos</button></div>${avisoForaDaPlanilha()}</div>`;
  }
  const motivos = Object.entries(v.sem_sinal_por_motivo || {}).filter(([, m]) => num(m) > 0);
  const buracos = v.buracos || [];
  const anot = v.leads_anotados || [];
  const vis = v.visitas || [];
  const caixa = (k, val) => `<div class="caixa"><div class="k">${k}</div><b>${val}</b></div>`;
  return `<div class="card">
<div class="row" style="justify-content:space-between"><div class="row">${pinHtml(v, true)}<div><div style="font-size:18px;font-weight:700">${esc(v.nome)}</div><div class="sub">${esc(quandoPonto(v))}</div></div></div>
<button type="button" class="btn b-out" data-l="mapa-sel" data-id="" aria-label="Ver todos">${ic('users')} Todos</button></div>
<div class="grid" style="grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;margin-top:12px">${caixa('Km andados', esc(fmtKm(v.km)))}${caixa('Rota ativa', esc(fmtMin(v.minutos_rota_ativa)))}${caixa('Sem sinal', `<span style="color:${num(v.minutos_sem_sinal) ? '#A8301F' : 'inherit'}">${esc(fmtMin(v.minutos_sem_sinal))}</span>`)}</div>
<div class="note">Rota ativa + sem sinal = ${esc(fmtMin(v.minutos_rota_ativa))} + ${esc(fmtMin(v.minutos_sem_sinal))} = ${esc(fmtMin(v.minutos_expediente_decorrido))} de expediente${v.primeiro_ponto ? ` · primeiro ponto ${esc(hh(v.primeiro_ponto.em))}` : ''} · ${num(v.pontos_no_dia)} pontos</div>
${htmlRotaDetalhe(v)}
${motivos.length ? `<div class="lbl" style="margin-top:14px">Sem sinal por motivo</div><table><tbody>${motivos.map(([m, min]) => `<tr><td>${esc(motivoTxt(m))}</td><td><b>${esc(fmtMin(min))}</b></td></tr>`).join('')}</tbody></table>${motivos.length > 1 ? `<div class="note">${esc(somaTxt(motivos.map(([, m]) => m), v.minutos_sem_sinal, fmtMin))}</div>` : ''}` : ''}
${buracos.length ? `<div class="lbl" style="margin-top:14px">Trechos sem sinal</div><div class="tl-l">${buracos.map((b) => `<div><span class="tracejado"></span> ${esc(textoBuraco(b))} · ${esc(fmtMin(b.minutos))}${b.aberto ? ' <span class="tag t-m">em aberto</span>' : ''}</div>`).join('')}</div>` : ''}
<div class="lbl" style="margin-top:14px">Leads registrados · ${anot.length}${num(v.leads_longe_da_rota) ? ` (${num(v.leads_longe_da_rota)} longe da rota)` : ''}</div>
<div class="tl-l">${anot.map((a) => `<div><b>${esc(hh(a.em))}</b> · ${esc(a.nome || 'lead')}${a.longe_da_rota ? ` <span class="tag t-q">longe da rota${a.distancia_rota_m != null ? ` · ${Math.round(a.distancia_rota_m)} m` : ''}</span>` : ''}${a.lat == null ? ' <span class="tag t-n">sem posição</span>' : ''}</div>`).join('') || '<div class="sub">Nenhum.</div>'}</div>
<div class="lbl" style="margin-top:14px">Visitas registradas · ${vis.length}</div>
<div class="tl-l">${vis.map((x) => { const [t, c] = CONFERENCIA[x.conferencia] || [x.conferencia || '—', 't-n']; return `<div><b>${esc(hh(x.em))}</b> · ${esc(x.nome || 'lead')} <span class="tag ${c}">${esc(t)}</span></div>`; }).join('') || '<div class="sub">Nenhuma.</div>'}</div>
${num(v.hora_mexida) ? `<div class="banner" style="background:#FFF0D2;color:#5A3D00;margin-top:12px">Hora do celular mexida ${num(v.hora_mexida)}× neste dia.</div>` : ''}
<div class="note">Os pontos de visita ficam onde o celular estava na hora do registro (rota daquela hora).</div></div>`;
}

// ---------- Rota do vendedor selecionado (contrato 19) ----------
/** Parâmetros em uso: o que a gestão está experimentando nos campos, senão o do servidor (ou 20 m / 15 min). */
function parAtual() {
  const p = parametrosParada(M.r && M.r.parada);
  return M.cfgEdit ? { ...p, raio_m: M.cfgEdit.raio_m, min: M.cfgEdit.min } : p;
}
/** Calcula (com cache) a rota do vendedor selecionado. */
function rotaAtual() {
  const v = M.r && (M.r.vendedores || []).find((x) => x.chave === M.sel);
  if (!v) { M.rota = null; return null; }
  const par = parAtual();
  const rota = v.rota || [];
  const chave = `${M.data}|${v.chave}|${rota.length}|${rota.length ? rota[rota.length - 1].em : ''}|${par.raio_m}|${par.min}|${Array.isArray(v.registros) ? v.registros.length : 'x'}|${(v.buracos || []).length}`;
  if (M.rota && M.rota.chave === chave && M.rota.v === v) return M.rota;
  const semRegistros = !Array.isArray(v.registros);
  const { pts, blocos } = calcularRota(rota, { raio_m: par.raio_m, min: par.min, buracos: Array.isArray(v.buracos) ? v.buracos.filter((b) => !b.aberto) : null, registros: v.registros });
  const res = resumoRota(blocos);
  let T0 = null; let T1 = null;
  if (blocos.length) {
    const ini = data(M.r.expediente && M.r.expediente.inicio);
    const t0 = Math.min(blocos[0].de, ini && data(M.data) && ini.toDateString() === new Date(blocos[0].de).toDateString() ? ini.getTime() : Infinity);
    const a = new Date(t0); a.setMinutes(0, 0, 0); T0 = a.getTime();
    const z = new Date(blocos[blocos.length - 1].ate); if (z.getMinutes() || z.getSeconds()) { z.setMinutes(0, 0, 0); z.setHours(z.getHours() + 1); } T1 = z.getTime();
    if (T1 <= T0) T1 = T0 + 3600000;
  }
  M.rota = { chave, v, par, pts, blocos, res, semRegistros, poucos: poucosPontos(v), T0, T1 };
  return M.rota;
}
const chaveBloco = (b) => (b ? `${b.tipo}|${b.de}` : '');
const indiceSel = (R) => (R && M.selK ? R.blocos.findIndex((b) => chaveBloco(b) === M.selK) : -1);

function htmlFaixaAtual() { const R = rotaAtual(); return R && R.blocos.length ? htmlFaixa(R.blocos, R.T0, R.T1) : `<div class="sub">${R && R.v && R.v.rota_fora_da_planilha ? 'A rota deste dia está guardada no banco, fora do painel.' : 'Sem pontos suficientes neste dia para a linha do dia.'}</div>`; }
function htmlContaAtual() {
  const R = rotaAtual(); if (!R || !R.blocos.length) return '';
  const { res } = R;
  const partes = [`Andando ${fmtMin(res.andando)}`, `Parado ${fmtMin(res.parado)}`, `Sem sinal ${fmtMin(res.sem_sinal)}`];
  if (res.almoco) partes.push(`Almoço ${fmtMin(res.almoco)}`);
  return `${esc(partes.join(' + '))} = <b>${esc(fmtMin(res.total))}</b> de rota (${esc(hm(res.inicio))} às ${esc(hm(res.fim))})`;
}
function htmlCfgAtual() {
  const par = parametrosParada(M.r && M.r.parada);
  return `${htmlConfigParada(par, M.cfgEdit)}${M.cfgMsg ? `<div class="rc-msg">${esc(M.cfgMsg)}</div>` : ''}`;
}
function htmlRotaDetalhe() {
  const R = rotaAtual(); if (!R) return '';
  return `<div class="lbl" style="margin-top:14px">Resumo do dia</div><div id="mapa-rota-res">${htmlResumoRota(R.res, { par: R.par, semRegistros: R.semRegistros, poucosPontos: R.poucos })}</div>
<div class="row" style="justify-content:space-between;margin-top:14px"><div class="lbl" style="margin:0">Paradas e trechos · ${R.blocos.length}</div><button type="button" class="mf-v mf-lista" data-foco="tudo" hidden>Ver rota inteira</button></div><div id="mapa-rota-lista" class="rl">${htmlListaRota(R.blocos, { semRegistros: R.semRegistros })}</div>
<div class="note">Toque num item para ver só ele no mapa. Âmbar = parada de ${esc(R.par.min)} min ou mais sem registro no app: pode ser almoço, espera ou conversa ainda não registrada.</div>`;
}
/** Redesenha só o que depende do cálculo (troca dos campos da gestão): faixa, conta, resumo, lista e camadas. */
function redesenharRota() {
  M.rota = null;
  const R = rotaAtual();
  const f = document.getElementById('mapa-rota-faixa'); if (f) f.innerHTML = htmlFaixaAtual();
  const c = document.getElementById('mapa-rota-conta'); if (c) c.innerHTML = htmlContaAtual();
  const r = document.getElementById('mapa-rota-res'); if (r && R) r.innerHTML = htmlResumoRota(R.res, { par: R.par, semRegistros: R.semRegistros, poucosPontos: R.poucos });
  const l = document.getElementById('mapa-rota-lista'); if (l && R) l.innerHTML = htmlListaRota(R.blocos, { semRegistros: R.semRegistros });
  desenharCamadas();
  marcarSel();
}
function atualizarCaixaRota() {
  const box = document.getElementById('mapa-rota'); if (!box) return;
  box.hidden = !M.sel;
  const f = document.getElementById('mapa-rota-faixa'); if (f) f.innerHTML = htmlFaixaAtual();
  const c = document.getElementById('mapa-rota-conta'); if (c) c.innerHTML = htmlContaAtual();
  const cfg = document.getElementById('mapa-rota-cfg');
  // não apaga o que a gestão está digitando
  if (cfg && !(document.activeElement && cfg.contains(document.activeElement))) cfg.innerHTML = htmlCfgAtual();
}
function marcarSel() {
  const k = indiceSel(M.rota);
  if (k < 0 && M.selK && M.rota) M.selK = ''; // o trecho deixou de existir (regra da parada mudou, chegou ponto novo)
  const foco = document.getElementById('mapa-foco');
  if (foco) { foco.hidden = k < 0; foco.innerHTML = k < 0 ? '' : htmlFoco(M.rota.blocos, k); }
  document.querySelectorAll('.mf-lista').forEach((x) => { x.hidden = k < 0; });
  document.querySelectorAll('#mapa-rota-faixa .sel, #mapa-rota-lista .sel').forEach((x) => x.classList.remove('sel'));
  if (k < 0) return;
  document.querySelectorAll(`#mapa-rota-faixa [data-rk="${k}"], #mapa-rota-lista [data-rk="${k}"]`).forEach((x) => x.classList.add('sel'));
}

// Balão (div sobre o mapa, posição presa a um ponto do mapa: acompanha o arrastar e o zoom)
function mostrarBalao(ll, html, fixo = false) {
  const b = document.getElementById('mapa-balao'); if (!b || !M.mapa) return;
  M.balaoFixo = fixo; b.classList.toggle('rb-fixo', fixo);
  b.innerHTML = html; b.hidden = false; M.balaoLL = ll; posicionarBalao();
}
function posicionarBalao() {
  const b = document.getElementById('mapa-balao'); if (!b || b.hidden || !M.mapa || !M.balaoLL) return;
  const p = M.mapa.latLngToContainerPoint(M.balaoLL);
  const w = document.getElementById('mapa-l').clientWidth;
  b.style.left = `${Math.max(b.offsetWidth / 2 + 4, Math.min(w - b.offsetWidth / 2 - 4, p.x))}px`;
  // 20: nunca sai do mapa (balão alto no celular): abre para o lado com mais espaço e encosta na borda
  const h = b.offsetHeight; const H = document.getElementById('mapa-l').clientHeight;
  const baixo = p.y < h + 24 && H - p.y > p.y;
  const y = baixo ? Math.min(p.y, H - h - 22) : Math.max(p.y, h + 18);
  b.style.top = `${y}px`;
  b.classList.toggle('rb-baixo', baixo);
}
function esconderBalao() {
  const b = document.getElementById('mapa-balao'); if (b) b.hidden = true;
  M.balaoLL = null; M.balaoFixo = false;
  if (M.quente) M.quente.setStyle({ opacity: 0, fillOpacity: 0 });
  const c = document.getElementById('rota-cursor'); if (c) c.style.display = 'none';
}
function moverCursor(ms) {
  const R = M.rota; const c = document.getElementById('rota-cursor'); if (!R || !c || R.T1 == null) return;
  c.style.display = 'block'; c.style.left = `${(((ms - R.T0) / (R.T1 - R.T0)) * 100).toFixed(2)}%`;
}
function mostrarPonto(k) {
  const R = M.rota; if (!R) return;
  const q = R.pts[k];
  if (M.quente) M.quente.setLatLng([q.lat, q.lng]).setStyle({ opacity: 1, fillOpacity: 1 });
  mostrarBalao([q.lat, q.lng], htmlBalaoPonto(textoPonto(R.pts, R.blocos, k)));
  moverCursor(q.em);
}
function mostrarParada(b) {
  mostrarBalao([b.lat, b.lng], htmlBalaoBloco(b, { semRegistros: M.rota && M.rota.semRegistros }));
  moverCursor(b.de);
}
/** Passagens no lugar do cursor/toque (com um trecho isolado, só as dele). */
function passagensPerto(cp) {
  const R = M.rota; if (!R || !M.mapa) return [];
  const k = indiceSel(R);
  const px = R.pts.map((q) => M.mapa.latLngToContainerPoint([q.lat, q.lng]));
  return passagensNoLugar(px, R.pts, R.blocos, cp, 18, k < 0 ? null : k);
}
function aoApontarMapa(e) {
  if (!M.rota || !M.rota.pts.length || (M.mapa.dragging && M.mapa.dragging.moving && M.mapa.dragging.moving())) return;
  const clique = e.type === 'click';
  if (M.balaoFixo && !clique) return; // o balão clicado fica até o próximo clique
  const alvo = e.originalEvent && e.originalEvent.target;
  if (alvo && alvo.closest && alvo.closest('.rp-leaflet')) return; // a parada tem o balão dela
  const R = M.rota;
  const lista = passagensPerto(e.containerPoint);
  if (!lista.length) { esconderBalao(); return; }
  const q = R.pts[lista[0].k];
  if (M.quente) M.quente.setLatLng(e.latlng).setStyle({ opacity: 1, fillOpacity: 1 });
  mostrarBalao([e.latlng.lat, e.latlng.lng], htmlBalaoPassagens(lista, R.pts, R.blocos, { fixo: clique, isolado: indiceSel(R) >= 0 }), clique);
  moverCursor(q.em);
}
/** Volta a mostrar a rota do dia inteira. */
export function verRotaInteira() {
  if (!M.selK) return;
  M.selK = ''; M.ajusteFeito = '';
  esconderBalao(); marcarSel(); desenharCamadas();
}
/** Vai até um bloco (lista, faixa ou parada no mapa): destaca nos três lugares e mostra o balão. */
export function selecionarBloco(k) {
  const R = M.rota; const b = R && R.blocos[k]; if (!b) return;
  M.selK = chaveBloco(b);
  marcarSel();
  desenharCamadas();
  const Lf = window.L;
  if (!M.mapa || !Lf) return;
  if (b.tipo === 'parada') {
    M.mapa.setView([b.lat, b.lng], Math.max(M.mapa.getZoom(), 17));
    mostrarParada(b);
  } else {
    const pts = R.pts.slice(b.i, b.j + 1).map((q) => [q.lat, q.lng]);
    M.mapa.fitBounds(Lf.latLngBounds(pts), { padding: [48, 48], maxZoom: 18 });
    esconderBalao(); // 20: a barra do trecho já diz horário, km e velocidade; o balão cobria a linha
    moverCursor(b.de);
  }
  // celular: a lista fica embaixo do mapa; ao tocar num item, o mapa volta para a tela
  const el = document.getElementById('mapa-l');
  const r = el && el.getBoundingClientRect ? el.getBoundingClientRect() : null;
  if (r && (r.top < 0 || r.bottom > window.innerHeight)) {
    el.scrollIntoView({ block: 'start' }); // sem 'smooth': a animação do Leaflet interrompia a rolagem
    const topo = document.querySelector('.lid .side'); // celular: a barra do topo fica presa e cobriria o mapa
    if (topo && getComputedStyle(topo).position === 'sticky') window.scrollBy(0, -(topo.offsetHeight + 8));
  }
}

// Linha do dia e campos da gestão: ouvintes únicos no documento (a tela é redesenhada por innerHTML).
let ouvindoRota = false;
function ligarOuvintesRota() {
  if (ouvindoRota || typeof document === 'undefined' || !document.addEventListener) return;
  ouvindoRota = true;
  const naFaixa = (e) => {
    const f = e.target.closest && e.target.closest('#rota-faixa'); const R = M.rota;
    if (!f || !R || !R.pts.length || R.T1 == null) return;
    const r = f.getBoundingClientRect(); const ms = R.T0 + ((e.clientX - r.left) / r.width) * (R.T1 - R.T0);
    let k = 0; R.pts.forEach((q, n) => { if (Math.abs(q.em - ms) < Math.abs(R.pts[k].em - ms)) k = n; });
    if (Math.abs(R.pts[k].em - ms) > 6 * 60000) return;
    const b = blocoNaHora(R.blocos, ms);
    if (b && b.tipo === 'parada') { if (M.quente) M.quente.setStyle({ opacity: 0, fillOpacity: 0 }); mostrarParada(b); moverCursor(ms); } else mostrarPonto(k);
  };
  document.addEventListener('pointermove', (e) => { if (e.pointerType !== 'touch' || e.buttons) naFaixa(e); });
  document.addEventListener('pointerout', (e) => { if (e.target.closest && e.target.closest('#rota-faixa') && !(e.relatedTarget && e.relatedTarget.closest && e.relatedTarget.closest('#rota-faixa')) && e.pointerType === 'mouse') esconderBalao(); });
  document.addEventListener('click', (e) => {
    const it = e.target.closest && e.target.closest('#mapa-rota-faixa [data-rk], #mapa-rota-lista [data-rk], #mapa-balao [data-rk]');
    if (it) { e.preventDefault(); const k = Number(it.dataset.rk); if (k === indiceSel(M.rota)) verRotaInteira(); else selecionarBloco(k); return; }
    const fc = e.target.closest && e.target.closest('[data-foco]');
    if (fc) { e.preventDefault(); if (fc.dataset.foco === 'tudo') verRotaInteira(); else selecionarBloco(indiceSel(M.rota) + Number(fc.dataset.foco)); return; }
    const rg = e.target.closest && e.target.closest('#mapa-regiao');
    if (rg) { e.preventDefault(); M.regiao = !M.regiao; rg.setAttribute('aria-pressed', String(M.regiao)); atualizarRegiao(); return; }
    if (e.target.closest && e.target.closest('#rota-cfg-salvar')) { e.preventDefault(); salvarParada(); }
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && M.selK && document.getElementById('mapa-l')) verRotaInteira(); });
  document.addEventListener('input', (e) => {
    if (!e.target || (e.target.id !== 'rota-cfg-raio' && e.target.id !== 'rota-cfg-min')) return;
    const raio = Number(document.getElementById('rota-cfg-raio').value); const min = Number(document.getElementById('rota-cfg-min').value);
    const msg = document.getElementById('rota-cfg-msg');
    const erro = validarParada(raio, min);
    if (erro) { if (msg) msg.textContent = erro; return; }
    M.cfgEdit = { raio_m: raio, min }; M.cfgMsg = '';
    if (msg) msg.textContent = 'Recalculado na tela. Salve para valer para os líderes.';
    redesenharRota();
  });
}
let salvando = false;
async function salvarParada() {
  if (salvando || !api) return;
  const raio = Number(document.getElementById('rota-cfg-raio')?.value); const min = Number(document.getElementById('rota-cfg-min')?.value);
  const msg = document.getElementById('rota-cfg-msg');
  const erro = validarParada(raio, min);
  if (erro) { if (msg) msg.textContent = erro; return; }
  salvando = true;
  const bt = document.getElementById('rota-cfg-salvar'); if (bt) bt.disabled = true;
  const r = await api('gestao_config_parada', { raio_m: raio, min });
  salvando = false; if (bt) bt.disabled = false;
  if (r && r.ok) {
    const p = (r.parada && typeof r.parada === 'object') ? r.parada : { raio_m: raio, min };
    if (M.r) M.r.parada = { ...(M.r.parada || {}), raio_m: Number(p.raio_m), min: Number(p.min), pode_editar: true };
    M.cfgEdit = null; M.cfgMsg = `Salvo: Parada = ${Number(p.min)} min em ${Number(p.raio_m)} m, para todas as unidades.`;
  } else {
    const t = r && r.erro && r.erro.codigo === 'sem_permissao' ? 'Só a gestão altera a regra da parada.' : tratarErro(r);
    if (t == null) return;
    M.cfgMsg = t;
  }
  const cfg = document.getElementById('mapa-rota-cfg'); if (cfg) cfg.innerHTML = htmlCfgAtual();
  redesenharRota();
}

/** Camadas da rota: trechos coloridos pela velocidade, paradas, marcos de 30 min, destaque do bloco escolhido. */
function desenharRotaCamadas(Lf, v) {
  const R = rotaAtual(); if (!R) return;
  const g = M.grupoSel;
  const k = indiceSel(R);
  const sel = k >= 0 ? R.blocos[k] : null;
  const vis = (b) => !sel || b === sel; // 20: com um trecho escolhido, só ele aparece
  const z = M.mapa.getZoom(); const lado = z >= 16 ? 5 : z >= 14 ? 4 : 2.5;
  for (const b of R.blocos) {
    if (b.tipo !== 'trecho' || !vis(b)) continue;
    const px = deslocarLinha(linhaDesenho(R.pts.slice(b.i, b.j + 1)).map((q) => M.mapa.latLngToLayerPoint([q.lat, q.lng])), lado);
    if (px.length < 2) continue;
    const ll = px.map((q) => M.mapa.layerPointToLatLng(Lf.point(q.x, q.y)));
    Lf.polyline(ll, { color: '#fff', weight: 8, opacity: 0.85, lineCap: 'round', lineJoin: 'round', interactive: false }).addTo(g);
    Lf.polyline(ll, { color: corVel(b.kmh), weight: 5, opacity: 0.95, lineCap: 'round', lineJoin: 'round', interactive: false }).addTo(g);
    for (const s of setasDaLinha(px, sel ? 70 : 95)) {
      Lf.marker(M.mapa.layerPointToLatLng(Lf.point(s.x, s.y)), { interactive: false, keyboard: false, zIndexOffset: 200,
        icon: Lf.divIcon({ className: 'rs-leaflet', html: `<svg viewBox="0 0 14 14" width="14" height="14" style="transform:rotate(${s.graus}deg)" aria-hidden="true"><path d="M3 1.5 11.5 7 3 12.5 5 7z" fill="#fff" stroke="#14231B" stroke-width="1.1" stroke-linejoin="round"/></svg>`, iconSize: [14, 14], iconAnchor: [7, 7] }) }).addTo(g);
    }
  }
  if (sel && sel.tipo === 'parada') Lf.circle([sel.lat, sel.lng], { radius: R.par.raio_m, color: '#0F3D2E', weight: 2, fillColor: '#C8F04D', fillOpacity: 0.25, interactive: false }).addTo(g);
  if (sel && sel.tipo !== 'parada') { // começo e fim do trecho isolado, com o horário
    [[sel.i, 'início', 'left'], [sel.j, 'fim', 'right']].forEach(([n, t, dir]) => {
      const q = R.pts[n];
      Lf.circleMarker([q.lat, q.lng], { radius: 6, color: '#0F3D2E', weight: 3, fillColor: t === 'fim' ? '#C8F04D' : '#fff', fillOpacity: 1, interactive: false })
        .bindTooltip(esc(`${t} ${hm(q.em)}`), { permanent: true, direction: dir, offset: [dir === 'left' ? -8 : 8, 0], className: 'tt-hora' }).addTo(g);
    });
  }
  // buraco sem a lista do servidor (servidor antigo/rota sem buracos): tracejado entre os pontos
  if (!Array.isArray(v.buracos)) {
    for (const b of R.blocos.filter((x) => x.tipo === 'buraco' && !sel)) {
      Lf.polyline([[R.pts[b.i].lat, R.pts[b.i].lng], [R.pts[b.j].lat, R.pts[b.j].lng]], { color: '#E5533D', weight: 5, dashArray: '10 8', interactive: false }).addTo(g);
    }
  }
  if (sel && sel.tipo === 'buraco') {
    const p = [R.pts[sel.i], R.pts[sel.j]].map((q) => [q.lat, q.lng]);
    Lf.polyline(p, { color: '#E5533D', weight: 5, dashArray: '10 8', interactive: false }).addTo(g);
  }
  // marcos de 30 em 30 min (fora de parada e de buraco)
  if (R.blocos.length) {
    const t0 = new Date(R.blocos[0].de); t0.setSeconds(0, 0); t0.setMinutes(t0.getMinutes() < 30 ? 30 : 60);
    for (let t = t0.getTime(); t < R.blocos[R.blocos.length - 1].ate; t += 30 * 60000) {
      const b = blocoNaHora(R.blocos, t);
      if (!b || b.tipo !== 'trecho' || !vis(b)) continue;
      const pos = posicaoNaHora(v.rota || [], new Date(t).toISOString());
      if (!pos) continue;
      Lf.circleMarker(pos, { radius: 3.5, color: '#0F3D2E', weight: 2.5, fillColor: '#fff', fillOpacity: 1, interactive: false })
        .bindTooltip(esc(hm(t)), { permanent: true, direction: 'right', offset: [6, 0], className: 'tt-hora' }).addTo(g);
    }
  }
  R.blocos.forEach((b, n) => {
    if (b.tipo !== 'parada' || !vis(b)) return;
    const sem = !b.regs.length; const [fundo, txt] = sem ? COR_PARADA.sem : COR_PARADA.com;
    const d = duracaoMin(b); const tam = Math.round(Math.min(46, 30 + d / 4));
    const icone = Lf.divIcon({ className: 'rp-leaflet', html: `<span class="rp${n === k ? ' rp-sel' : ''}" style="width:${tam}px;height:${tam}px;background:${fundo};color:${txt}">${Math.round(d)}m</span>`, iconSize: [tam, tam], iconAnchor: [tam / 2, tam / 2] });
    Lf.marker([b.lat, b.lng], { icon: icone, keyboard: true, title: `Parado ${hm(b.de)} a ${hm(b.ate)}`, zIndexOffset: 500 })
      .on('mouseover', () => mostrarParada(b)).on('mouseout', () => { if (indiceSel(M.rota) !== n) esconderBalao(); })
      .on('click', () => selecionarBloco(n)).addTo(g);
  });
  M.quente = Lf.circleMarker(R.pts.length ? [R.pts[0].lat, R.pts[0].lng] : CENTRO, { radius: 8, color: '#fff', weight: 3, fillColor: '#14231B', fillOpacity: 0, opacity: 0, interactive: false }).addTo(g);
}

// ---------- Leaflet ----------
let carregandoLeaflet = null;
export function carregarLeaflet() {
  if (window.L && window.L.map) return Promise.resolve(window.L);
  if (!carregandoLeaflet) {
    carregandoLeaflet = new Promise((ok, falha) => {
      if (!document.querySelector('link[data-leaflet]')) {
        const l = document.createElement('link');
        l.rel = 'stylesheet'; l.href = 'vendor/leaflet/leaflet.css'; l.dataset.leaflet = '1';
        document.head.appendChild(l);
      }
      const s = document.createElement('script');
      s.src = 'vendor/leaflet/leaflet.js';
      s.onload = () => ok(window.L);
      s.onerror = () => { carregandoLeaflet = null; falha(new Error('Leaflet não carregou')); };
      document.head.appendChild(s);
    });
  }
  return carregandoLeaflet;
}

const CENTRO = [-23.685, -46.765]; // M'Boi Mirim / Parelheiros (ajusta aos pontos quando houver)

/** Monta o mapa no #mapa-l que acabou de ser desenhado. Chame depois de pôr htmlMapa() na tela. */
export async function montarMapa() {
  const el = document.getElementById('mapa-l');
  if (!el) return;
  try {
    await carregarLeaflet();
  } catch (_) {
    el.innerHTML = '<div class="vazio">Não foi possível abrir o mapa agora (verifique a conexão). A lista ao lado continua válida.</div>';
  }
  const Lf = window.L;
  if (Lf && document.body.contains(el) && !el._leaflet_id) {
    if (M.mapa) { try { M.mapa.remove(); } catch (_) { /* já saiu da tela */ } }
    M.mapa = Lf.map(el, { zoomControl: true, attributionControl: true }).setView(CENTRO, 13);
    Lf.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19, attribution: '&copy; colaboradores do <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    }).addTo(M.mapa);
    M.grupoV = Lf.layerGroup().addTo(M.mapa);
    M.grupoSel = Lf.layerGroup().addTo(M.mapa);
    M.ajusteFeito = '';
    // 19: balão de horário ao passar o cursor ou tocar na linha
    M.mapa.on('mousemove', aoApontarMapa).on('click', aoApontarMapa).on('mouseout', () => { if (!M.balaoFixo) esconderBalao(); }).on('move zoom', posicionarBalao);
    // 20: as linhas lado a lado e as setas são medidas em pixels: refaz quando o zoom muda
    M.mapa.on('zoomend', () => { if (M.sel) desenharCamadas(); });
  }
  ligarOuvintesRota();
  desenharCamadas();
  ligarRelogio();
  if (!M.carregando) carregar(!!M.r); // volta ao mapa: atualiza sem apagar o que já está na tela
}

export function pararMapa() {
  clearInterval(M.relogio); M.relogio = null;
  if (M.mapa) { try { M.mapa.remove(); } catch (_) { /* já saiu */ } }
  M.mapa = null; M.grupoV = null; M.grupoSel = null; M.ajusteFeito = ''; M.quente = null; M.balaoLL = null; M.grupoReg = null; M.regiaoDe = ''; M.balaoFixo = false;
}

const INTERVALO_MS = 2 * 60000; // I12: a cada 2 min (antes 1 min), só com a tela visível
let ultimaCarga = 0;
let ouvindoVisibilidade = false;
function aoVoltarParaTela() {
  if (document.visibilityState !== 'visible' || !document.getElementById('mapa-l')) return;
  // M4: deixado aberto de um dia para o outro, o mapa passa para o dia novo.
  if (M.diaDeHoje && M.diaDeHoje !== hojeTxt() && M.data === M.diaDeHoje) { trocarDataMapa(hojeTxt()); return; }
  if (M.data === hojeTxt() && Date.now() - ultimaCarga > INTERVALO_MS && !M.carregando) carregar(true);
}
function ligarRelogio() {
  clearInterval(M.relogio);
  M.diaDeHoje = hojeTxt();
  if (!ouvindoVisibilidade) { document.addEventListener('visibilitychange', aoVoltarParaTela); ouvindoVisibilidade = true; }
  // Atualiza a cada 60 s só com a tela do mapa aberta e visível (e só o dia de hoje muda).
  M.relogio = setInterval(() => {
    if (!document.getElementById('mapa-l')) { pararMapa(); return; }
    if (document.visibilityState !== 'visible') return; // aba oculta: não busca
    if (M.diaDeHoje !== hojeTxt()) { aoVoltarParaTela(); return; }
    if (M.data === hojeTxt() && !M.carregando) carregar(true);
  }, INTERVALO_MS);
}

/** Posição na rota numa hora (interpola entre os dois pontos vizinhos). */
function posicaoNaHora(rota, iso) {
  const t = data(iso)?.getTime();
  if (!rota.length || t == null) return null;
  let ant = null;
  for (const p of rota) {
    const tp = data(p.em).getTime();
    if (tp >= t) {
      if (!ant) return [p.lat, p.lng];
      const ta = data(ant.em).getTime();
      const f = tp === ta ? 0 : (t - ta) / (tp - ta);
      return [ant.lat + (p.lat - ant.lat) * f, ant.lng + (p.lng - ant.lng) * f];
    }
    ant = p;
  }
  return [ant.lat, ant.lng];
}

/** 20: contorno da nossa região (o líder vê a unidade dele; a gestão, as duas). */
function atualizarRegiao() {
  const Lf = window.L; if (!Lf || !M.mapa) return;
  const u = M.regiao && M.r ? String(M.r.unidade || '') : '';
  if (M.grupoReg && M.regiaoDe === u) return;
  if (M.grupoReg) M.grupoReg.remove();
  M.grupoReg = u ? desenharRegiao(Lf, M.mapa, u) : null; M.regiaoDe = u;
}

function desenharCamadas() {
  const Lf = window.L;
  if (!Lf || !M.mapa || !M.r) return;
  atualizarRegiao();
  M.grupoV.clearLayers(); M.grupoSel.clearLayers();
  const vs = M.r.vendedores || [];
  const limitesV = [];
  const Rs = M.selK ? rotaAtual() : null; const ks = indiceSel(Rs); const so = ks >= 0 ? Rs.blocos[ks] : null;
  const noTrecho = (em) => { if (!so) return true; const t = data(em)?.getTime(); return t >= so.de && t <= so.ate; };
  for (const v of vs) {
    if (!v.ultimo_ponto || so) continue;
    const ll = [v.ultimo_ponto.lat, v.ultimo_ponto.lng];
    limitesV.push(ll);
    const icone = Lf.divIcon({ className: 'pin-leaflet', html: pinHtml(v, v.chave === M.sel), iconSize: [36, 36], iconAnchor: [18, 18] });
    Lf.marker(ll, { icon: icone, title: `${v.nome} · ${quandoPonto(v)}`, keyboard: true, zIndexOffset: v.chave === M.sel ? 1000 : 0 })
      .on('click', () => selecionarMapa(v.chave)).addTo(M.grupoV);
  }
  const v = vs.find((x) => x.chave === M.sel);
  if (v) {
    const rota = v.rota || [];
    const pts = rota.map((p) => [p.lat, p.lng]);
    const buracos = (v.buracos || []).filter((b) => !b.aberto);
    // A rota em pedaços: corta onde há buraco (o tracejado vermelho liga as pontas).
    const pedacos = []; let atual = [];
    let k = 0;
    for (const p of rota) {
      const tp = data(p.em).getTime();
      while (k < buracos.length && data(buracos[k].fim).getTime() <= tp) {
        if (atual.length) pedacos.push(atual);
        atual = [];
        k++;
      }
      atual.push([p.lat, p.lng]);
    }
    if (atual.length) pedacos.push(atual);
    // 19: a linha sai colorida pela velocidade (trechos), com paradas e marcos de horário (rota.js)
    if (!rotaAtual() || !M.rota.blocos.length) pedacos.forEach((pd) => { if (pd.length > 1) Lf.polyline(pd, { color: '#0F3D2E', weight: 4, opacity: 0.85 }).addTo(M.grupoSel); });
    else desenharRotaCamadas(Lf, v);
    for (const b of so ? [] : buracos) {
      const a = posicaoNaHora(rota, b.inicio); const z = posicaoNaHora(rota, b.fim);
      if (!a || !z || (Math.abs(a[0] - z[0]) < 1e-6 && Math.abs(a[1] - z[1]) < 1e-6)) continue; // sem ponto antes (começo do dia): só na lista
      const linha = Lf.polyline([a, z], { color: '#E5533D', weight: 5, dashArray: '10 8', opacity: 1 }).addTo(M.grupoSel);
      // etiqueta acima do tracejado (não por cima dele)
      // C2: o Leaflet põe o texto do tooltip como HTML; o motivo vem do aparelho (texto livre): sempre escapar.
      linha.bindTooltip(esc(textoBuraco(b)), { permanent: num(b.minutos) >= 30, // os curtos aparecem ao apontar ou tocar (se amontoavam)
         direction: 'top', offset: [0, -12], className: 'tt-buraco' });
    }
    if (pts.length && !so) {
      Lf.circleMarker(pts[0], { radius: 6, color: '#0F3D2E', weight: 3, fillColor: '#fff', fillOpacity: 1 })
        .bindTooltip(esc(`início ${hh(rota[0].em)}`), { direction: 'top' }).addTo(M.grupoSel);
    }
    for (const a of v.leads_anotados || []) {
      if (a.lat == null || a.lng == null || !noTrecho(a.em)) continue;
      Lf.circleMarker([a.lat, a.lng], { radius: 7, color: a.longe_da_rota ? '#E5533D' : '#0F3D2E', weight: 2.5, fillColor: '#C8F04D', fillOpacity: 1 })
        .bindPopup(`<b>Lead registrado ${esc(hh(a.em))}</b><br>${esc(a.nome || '')}${a.longe_da_rota ? '<br>longe da rota' : ''}`).addTo(M.grupoSel);
    }
    for (const c of v.checkins || []) {
      if (c.lat == null || c.lng == null || !noTrecho(c.em)) continue;
      Lf.circleMarker([c.lat, c.lng], { radius: 6, color: '#24578A', weight: 2, fillColor: '#E0EEFA', fillOpacity: 1 })
        .bindPopup(`<b>Check-in ${esc(hh(c.em))}</b><br>${esc(c.nome || '')}`).addTo(M.grupoSel);
    }
    for (const x of v.visitas || []) {
      const pos = posicaoNaHora(rota, x.em);
      if (!pos || !noTrecho(x.em)) continue;
      const cor = x.conferencia === 'conferida' ? '#2E8B57' : x.conferencia === 'sem_passar' ? '#E3A21A' : '#8A9A90';
      const [t] = CONFERENCIA[x.conferencia] || [x.conferencia || ''];
      Lf.circleMarker(pos, { radius: 7, color: '#fff', weight: 2.5, fillColor: cor, fillOpacity: 1 })
        .bindPopup(`<b>Visita ${esc(hh(x.em))}</b><br>${esc(x.nome || '')}<br>${esc(t)}`).addTo(M.grupoSel);
    }
    const lim = [...pts];
    if (v.ultimo_ponto) lim.push([v.ultimo_ponto.lat, v.ultimo_ponto.lng]);
    if (lim.length && M.ajusteFeito !== `${M.data}|${v.chave}`) {
      M.ajusteFeito = `${M.data}|${v.chave}`; // antes do fitBounds: o zoomend redesenha
      if (!so) M.mapa.fitBounds(Lf.latLngBounds(lim), { padding: [36, 36], maxZoom: 17 });
    }
  } else if (limitesV.length && M.ajusteFeito !== `${M.data}|todos`) {
    if (limitesV.length === 1) M.mapa.setView(limitesV[0], 15);
    else M.mapa.fitBounds(Lf.latLngBounds(limitesV), { padding: [48, 48], maxZoom: 16 });
    M.ajusteFeito = `${M.data}|todos`;
  } else if (!v && !limitesV.length && M.ajusteFeito !== `${M.data}|regiao` && siglasDaUnidade(M.r.unidade).length) {
    M.ajusteFeito = `${M.data}|regiao`; // ninguém com ponto no dia: mostra a região
    M.mapa.fitBounds(Lf.latLngBounds(limitesDaRegiao(M.r.unidade)), { padding: [16, 16] });
  }
}

/** Redesenha só o painel e as camadas (o mapa continua onde o líder deixou). */
export function atualizarMapa() {
  const p = document.getElementById('mapa-painel');
  if (p) p.innerHTML = painel();
  const er = document.getElementById('mapa-erro');
  if (er) er.innerHTML = M.erro ? `<div class="banner" style="background:#FDE3DF;color:#7E2214"><b>${esc(M.erro)}</b></div>` : '';
  const sl = document.getElementById('l-selo');
  if (sl) sl.outerHTML = seloMapa();
  atualizarCaixaRota();
  desenharCamadas();
  marcarSel();
}

/** Selo do topo (17.2): o Mapa já tem o próprio botão Atualizar, então o selo vem sem botão. */
function seloMapa() { return htmlSelo({ atualizando: M.carregando, em: M.em, semRede: M.semRede }); }

/** silencioso = sem apagar o aviso; fresco = botão Atualizar (ignora o cache do servidor). */
export async function carregar(silencioso = false, { fresco = false } = {}) {
  if (!api) return;
  M.carregando = true;
  ultimaCarga = Date.now();
  const pedidoData = M.data;
  // 17.2: sem nada na tela, a última resposta guardada aparece na hora
  let mudou = !silencioso;
  if (!M.r) {
    const g = await lerGuardado('lider_mapa', { data: pedidoData });
    if (g && pedidoData === M.data && !M.r) { M.r = g.resp; M.em = g.em; M.semRede = false; mudou = true; }
  }
  if (!silencioso) M.erro = '';
  if (mudou) atualizarMapa();
  else { const sl = document.getElementById('l-selo'); if (sl) sl.outerHTML = seloMapa(); } // só o selo "Atualizando…"
  const r = await api('lider_mapa', fresco ? { data: pedidoData, fresco: true } : { data: pedidoData });
  if (pedidoData !== M.data) { M.carregando = false; return; } // trocou o dia no meio: vale a busca nova
  M.carregando = false;
  if (r && r.ok) {
    M.r = r; M.erro = ''; M.em = horaDoDado(r); M.semRede = false;
    if (M.sel && !(r.vendedores || []).some((v) => v.chave === M.sel)) M.sel = '';
  } else {
    const t = tratarErro(r);
    if (t == null) return; // sessão saiu: o lider.js já trocou a tela
    if (r && r.erro && r.erro.codigo === 'sem_rede' && M.r) M.semRede = true; // dado na tela: só o selo avisa
    else M.erro = t;
  }
  atualizarMapa();
}

export function selecionarMapa(chave) {
  if ((chave || '') !== M.sel) { M.selK = ''; esconderBalao(); }
  M.sel = chave || '';
  if (!M.sel) M.ajusteFeito = ''; // volta a enquadrar todos
  atualizarMapa();
}

export function trocarDataMapa(d) {
  if (!/^\d{4}-\d\d-\d\d$/.test(d)) return;
  M.data = d; M.r = null; M.em = null; M.semRede = false; M.ajusteFeito = ''; M.diaDeHoje = hojeTxt(); M.selK = ''; M.rota = null; esconderBalao();
  const campo = document.getElementById('l-data-mapa');
  if (campo) { campo.value = d; campo.max = hojeTxt(); }
  atualizarMapa();
  carregar();
}

/** Só na demonstração: ?vsel=<chave> já abre a rota de um vendedor. */
export function preselecionarMapa(chave) { if (chave) M.sel = chave; }

/** Ao sair do líder: esquece tudo. */
export function limparMapa() { pararMapa(); Object.assign(M, { data: hojeTxt(), r: null, sel: '', erro: '', carregando: false, em: null, semRede: false, rota: null, selK: '', cfgEdit: null, cfgMsg: '' }); }

// ---------- só para os testes (sem DOM) ----------
export const _paraTeste = { M, rotaAtual, htmlRotaDetalhe, htmlCfgAtual, htmlFaixaAtual, htmlContaAtual };
