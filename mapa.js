// Tela Mapa do sistema do líder (contrato 12.3 e 12.6, ação lider_mapa).
// Leaflet 1.9.4 guardado em vendor/leaflet/ (pacote npm leaflet@1.9.4, integrity sha512-nxS1ynzJOmOlHp+iL3FyWqK89GtNL8U8rvlMOsQdTTssxZwCXh8N2NB3GDQOL+YR3XnWyZAxwQixURb+FA74PA==,
// conferido em 15/12/2026), sem CDN. Mapa de fundo: OpenStreetMap (precisa de internet; sem internet os pontos aparecem sem o fundo).
// Ícone de cada vendedor no último ponto: verde < 5 min, amarelo < 30 min, cinza mais que isso ou sem ponto.
// Toque no ícone (ou na lista) → rota do dia; trechos sem sinal tracejados em vermelho com o horário e o motivo.
// As partes somam o total (regra do Igor, 09/12): rota ativa + sem sinal = expediente decorrido; motivos somam o sem sinal.
import { ic } from './icones.js';
import { esc, data, hora, diaLongo } from './util.js';
import { horaDoDado, htmlSelo } from './guardado.js';

const M = {
  data: hojeTxt(), r: null, sel: '', erro: '', carregando: false, em: null, semRede: false, // 17.2: selo
  mapa: null, grupoV: null, grupoSel: null, ajusteFeito: '', relogio: null,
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
  sem_motivo: 'sem motivo informado', '': 'sem motivo informado',
};
const motivoTxt = (m) => MOTIVOS[m ?? ''] || String(m).replace(/_/g, ' ');
const CONFERENCIA = {
  conferida: ['conferida pela rota', 't-g'], pendente: ['conferindo', 't-n'], sem_passar: ['sem passar no endereço', 't-q'],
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
<div class="grid gmapa"><div class="card mapa-card"><div id="mapa-l" role="region" aria-label="Mapa com a posição dos vendedores"></div>
<div class="mapa-legenda"><span><i style="background:${CORES_PIN.verde}"></i>agora (até 5 min)</span><span><i style="background:${CORES_PIN.amarelo}"></i>até 30 min</span><span><i style="background:${CORES_PIN.cinza}"></i>mais de 30 min</span><span><b class="tracejado"></b>sem sinal</span></div></div>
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
  const lista = vs.map((x) => `<button type="button" class="mapa-v" data-l="mapa-sel" data-id="${esc(x.chave)}">${pinHtml(x)}<span class="flex1"><b>${esc(x.nome)}</b><span class="sub">${esc(quandoPonto(x))}</span></span><span class="mapa-v-num"><b>${esc(fmtKm(x.km))}</b><span class="sub">${num(x.minutos_sem_sinal) ? `${esc(fmtMin(x.minutos_sem_sinal))} sem sinal` : 'sem buraco'}</span></span>${ic('chevron-right')}</button>`).join('')
    || '<div class="vazio">Nenhum vendedor com rota neste dia.</div>';
  return `<div class="card"><div class="lbl">Vendedores · toque para ver a rota</div>${lista}</div>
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

function detalhe(v) {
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
${motivos.length ? `<div class="lbl" style="margin-top:14px">Sem sinal por motivo</div><table><tbody>${motivos.map(([m, min]) => `<tr><td>${esc(motivoTxt(m))}</td><td><b>${esc(fmtMin(min))}</b></td></tr>`).join('')}</tbody></table>${motivos.length > 1 ? `<div class="note">${esc(somaTxt(motivos.map(([, m]) => m), v.minutos_sem_sinal, fmtMin))}</div>` : ''}` : ''}
${buracos.length ? `<div class="lbl" style="margin-top:14px">Trechos sem sinal</div><div class="tl-l">${buracos.map((b) => `<div><span class="tracejado"></span> ${esc(textoBuraco(b))} · ${esc(fmtMin(b.minutos))}${b.aberto ? ' <span class="tag t-m">em aberto</span>' : ''}</div>`).join('')}</div>` : ''}
<div class="lbl" style="margin-top:14px">Leads registrados · ${anot.length}${num(v.leads_longe_da_rota) ? ` (${num(v.leads_longe_da_rota)} longe da rota)` : ''}</div>
<div class="tl-l">${anot.map((a) => `<div><b>${esc(hh(a.em))}</b> · ${esc(a.nome || 'lead')}${a.longe_da_rota ? ` <span class="tag t-q">longe da rota${a.distancia_rota_m != null ? ` · ${Math.round(a.distancia_rota_m)} m` : ''}</span>` : ''}${a.lat == null ? ' <span class="tag t-n">sem posição</span>' : ''}</div>`).join('') || '<div class="sub">Nenhum.</div>'}</div>
<div class="lbl" style="margin-top:14px">Visitas registradas · ${vis.length}</div>
<div class="tl-l">${vis.map((x) => { const [t, c] = CONFERENCIA[x.conferencia] || [x.conferencia || '—', 't-n']; return `<div><b>${esc(hh(x.em))}</b> · ${esc(x.nome || 'lead')} <span class="tag ${c}">${esc(t)}</span></div>`; }).join('') || '<div class="sub">Nenhuma.</div>'}</div>
${num(v.hora_mexida) ? `<div class="banner" style="background:#FFF0D2;color:#5A3D00;margin-top:12px">Hora do celular mexida ${num(v.hora_mexida)}× neste dia.</div>` : ''}
<div class="note">Os pontos de visita ficam onde o celular estava na hora do registro (rota daquela hora).</div></div>`;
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
  }
  desenharCamadas();
  ligarRelogio();
  if (!M.carregando) carregar(!!M.r); // volta ao mapa: atualiza sem apagar o que já está na tela
}

export function pararMapa() {
  clearInterval(M.relogio); M.relogio = null;
  if (M.mapa) { try { M.mapa.remove(); } catch (_) { /* já saiu */ } }
  M.mapa = null; M.grupoV = null; M.grupoSel = null; M.ajusteFeito = '';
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

function desenharCamadas() {
  const Lf = window.L;
  if (!Lf || !M.mapa || !M.r) return;
  M.grupoV.clearLayers(); M.grupoSel.clearLayers();
  const vs = M.r.vendedores || [];
  const limitesV = [];
  for (const v of vs) {
    if (!v.ultimo_ponto) continue;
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
    pedacos.forEach((pd) => { if (pd.length > 1) Lf.polyline(pd, { color: '#0F3D2E', weight: 4, opacity: 0.85 }).addTo(M.grupoSel); });
    for (const b of buracos) {
      const a = posicaoNaHora(rota, b.inicio); const z = posicaoNaHora(rota, b.fim);
      if (!a || !z || (Math.abs(a[0] - z[0]) < 1e-6 && Math.abs(a[1] - z[1]) < 1e-6)) continue; // sem ponto antes (começo do dia): só na lista
      const linha = Lf.polyline([a, z], { color: '#E5533D', weight: 5, dashArray: '10 8', opacity: 1 }).addTo(M.grupoSel);
      // etiqueta acima do tracejado (não por cima dele)
      // C2: o Leaflet põe o texto do tooltip como HTML; o motivo vem do aparelho (texto livre): sempre escapar.
      linha.bindTooltip(esc(textoBuraco(b)), { permanent: true, direction: 'top', offset: [0, -12], className: 'tt-buraco' });
    }
    if (pts.length) {
      Lf.circleMarker(pts[0], { radius: 6, color: '#0F3D2E', weight: 3, fillColor: '#fff', fillOpacity: 1 })
        .bindTooltip(esc(`início ${hh(rota[0].em)}`), { direction: 'top' }).addTo(M.grupoSel);
    }
    for (const a of v.leads_anotados || []) {
      if (a.lat == null || a.lng == null) continue;
      Lf.circleMarker([a.lat, a.lng], { radius: 7, color: a.longe_da_rota ? '#E5533D' : '#0F3D2E', weight: 2.5, fillColor: '#C8F04D', fillOpacity: 1 })
        .bindPopup(`<b>Lead registrado ${esc(hh(a.em))}</b><br>${esc(a.nome || '')}${a.longe_da_rota ? '<br>longe da rota' : ''}`).addTo(M.grupoSel);
    }
    for (const c of v.checkins || []) {
      if (c.lat == null || c.lng == null) continue;
      Lf.circleMarker([c.lat, c.lng], { radius: 6, color: '#24578A', weight: 2, fillColor: '#E0EEFA', fillOpacity: 1 })
        .bindPopup(`<b>Check-in ${esc(hh(c.em))}</b><br>${esc(c.nome || '')}`).addTo(M.grupoSel);
    }
    for (const x of v.visitas || []) {
      const pos = posicaoNaHora(rota, x.em);
      if (!pos) continue;
      const cor = x.conferencia === 'conferida' ? '#2E8B57' : x.conferencia === 'sem_passar' ? '#E5533D' : '#8A9A90';
      const [t] = CONFERENCIA[x.conferencia] || [x.conferencia || ''];
      Lf.circleMarker(pos, { radius: 7, color: '#fff', weight: 2.5, fillColor: cor, fillOpacity: 1 })
        .bindPopup(`<b>Visita ${esc(hh(x.em))}</b><br>${esc(x.nome || '')}<br>${esc(t)}`).addTo(M.grupoSel);
    }
    const lim = [...pts];
    if (v.ultimo_ponto) lim.push([v.ultimo_ponto.lat, v.ultimo_ponto.lng]);
    if (lim.length && M.ajusteFeito !== `${M.data}|${v.chave}`) {
      M.mapa.fitBounds(Lf.latLngBounds(lim), { padding: [36, 36], maxZoom: 17 });
      M.ajusteFeito = `${M.data}|${v.chave}`;
    }
  } else if (limitesV.length && M.ajusteFeito !== `${M.data}|todos`) {
    if (limitesV.length === 1) M.mapa.setView(limitesV[0], 15);
    else M.mapa.fitBounds(Lf.latLngBounds(limitesV), { padding: [48, 48], maxZoom: 16 });
    M.ajusteFeito = `${M.data}|todos`;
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
  desenharCamadas();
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
  M.sel = chave || '';
  if (!M.sel) M.ajusteFeito = ''; // volta a enquadrar todos
  atualizarMapa();
}

export function trocarDataMapa(d) {
  if (!/^\d{4}-\d\d-\d\d$/.test(d)) return;
  M.data = d; M.r = null; M.em = null; M.semRede = false; M.ajusteFeito = ''; M.diaDeHoje = hojeTxt();
  const campo = document.getElementById('l-data-mapa');
  if (campo) { campo.value = d; campo.max = hojeTxt(); }
  atualizarMapa();
  carregar();
}

/** Só na demonstração: ?vsel=<chave> já abre a rota de um vendedor. */
export function preselecionarMapa(chave) { if (chave) M.sel = chave; }

/** Ao sair do líder: esquece tudo. */
export function limparMapa() { pararMapa(); Object.assign(M, { data: hojeTxt(), r: null, sel: '', erro: '', carregando: false, em: null, semRede: false }); }
