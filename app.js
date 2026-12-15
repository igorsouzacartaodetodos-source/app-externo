// App do vendedor externo, v0.1: rotas, cliques, formulários, folhas, GPS e lembretes.
// Sem build e sem framework: módulos ES carregados direto pelo navegador.
import { ic } from './icones.js';
import {
  E, iniciar, aoMudar, carteira, lead, ativos, pendentes, registrar, sincronizar, entrar, sair, mensagemLogin,
  checarTelefone, lembrarBairro, lembrarCanal, lembrarSub, descartar, corrigirLeadNovo, MEIOS, MOTIVOS_PERDA, MOTIVO_OUTRO,
} from './estado.js';
import { telaEntrar, telaDia, telaAnotar, telaCarteira, telaLead, telaEu, blocoQuando, proximosDias } from './telas.js';
import { iniciarLider, desenharLider } from './lider.js';
import { htmlEndereco, ligarEndereco, camposEndereco, estadoDoLead } from './endereco.js';
import { SYNC_INTERVALO_MS, GPS_TIMEOUT_MS, LEMBRETE_ANTES_MIN } from './config.js';
import {
  esc, uuid, isoLocal, data, normalizarTelefone, telefoneValido, mascararTelefone, soDigitos, cpfValido,
  mascararCpfDigitando, hora,
} from './util.js';

const DEMO = new URLSearchParams(location.search).get('demo') === '1';
const tela = document.getElementById('tela');
const folhas = document.getElementById('folhas');

let rota = { nome: 'dia', id: null };
let carteiraUI = { filtro: 'todos', busca: '', buscaAberta: false };
let form = null;        // estado do formulário Anotar lead
let gpsForm = null;     // posição pega em segundo plano para o lead novo
let erroEntrar = '';

// ---------- rotas ----------
function lerRota() {
  const h = decodeURIComponent(location.hash.replace(/^#/, '')) || 'dia';
  const [nome, id] = h.split('/');
  return { nome, id: id || null };
}

function irPara(hash) {
  if (location.hash === hash) desenhar(true); else location.hash = hash;
}

function desenhar(trocouTela = false) {
  rota = lerRota();
  // Sistema do líder: outra sessão, outra casca (lider.js). Mudanças do vendedor não redesenham o líder.
  document.body.classList.toggle('modo-lider', rota.nome === 'lider');
  if (rota.nome === 'lider') { if (trocouTela) desenharLider(tela, rota.id, true); return; }
  const semSessao = !E.sessao;
  if ((semSessao && rota.nome !== 'entrar') || (rota.nome === 'entrar' && !semSessao && !DEMO)) {
    if (semSessao) { rota = { nome: 'entrar', id: null }; } else { rota = { nome: 'dia', id: null }; }
  }
  // Anotar lead: não redesenha por mudança de estado (perderia o que está sendo digitado).
  if (!trocouTela && rota.nome === 'anotar' && tela.dataset.tela === 'anotar') { atualizarTagFila(); return; }

  const foco = document.activeElement && document.activeElement.id;
  const sel = foco && document.activeElement.selectionStart != null ? document.activeElement.selectionStart : null;
  const rolagem = window.scrollY;

  switch (rota.nome) {
    case 'entrar': tela.innerHTML = telaEntrar(erroEntrar); break;
    case 'carteira': tela.innerHTML = telaCarteira(carteiraUI.filtro, carteiraUI.busca, carteiraUI.buscaAberta); break;
    case 'anotar': tela.innerHTML = telaAnotar(form || (form = formNovo())); prepararAnotar(); break;
    case 'lead': tela.innerHTML = telaLead(lead(rota.id)); break;
    case 'eu': tela.innerHTML = telaEu(permissaoLembrete()); break;
    default: rota = { nome: 'dia', id: null }; tela.innerHTML = telaDia();
  }
  tela.dataset.tela = rota.nome;
  if (trocouTela) { window.scrollTo(0, 0); }
  else {
    window.scrollTo(0, rolagem);
    if (foco) { const el = document.getElementById(foco); if (el) { el.focus(); if (sel != null && el.setSelectionRange) try { el.setSelectionRange(sel, sel); } catch (_) { /* tipo sem seleção */ } } }
  }
  if (E.precisaSenha && E.sessao && !document.getElementById('folha-senha')) abrirFolhaSenha();
}

function atualizarTagFila() {
  const t = document.getElementById('tag-fila');
  if (!t) return;
  const n = pendentes().length;
  t.innerHTML = n ? `<span class="tag t-m tag-topo">${ic('clock')} ${n} na fila</span>` : (!navigator.onLine ? `<span class="tag t-n tag-topo">${ic('wifi-off')} sem sinal</span>` : '');
}

window.addEventListener('hashchange', () => {
  const novo = lerRota();
  if (novo.nome !== 'anotar') { form = null; gpsForm = null; }
  fecharFolha();
  desenhar(true);
});

// ---------- toast ----------
let relogioToast = null;
function toast(texto, icone = 'circle-check') {
  document.querySelector('.toast')?.remove();
  const el = document.createElement('div');
  el.className = 'toast';
  el.setAttribute('role', 'status');
  el.innerHTML = `${ic(icone)}<span>${esc(texto)}</span>`;
  document.body.appendChild(el);
  clearTimeout(relogioToast);
  relogioToast = setTimeout(() => el.remove(), 2600);
}

// ---------- GPS (em segundo plano, nunca trava a tela) ----------
function pegarGPS(timeout = GPS_TIMEOUT_MS) {
  return new Promise((ok) => {
    if (DEMO || !navigator.geolocation) return ok(null);
    let feito = false;
    const fim = (v) => { if (!feito) { feito = true; ok(v); } };
    setTimeout(() => fim(null), timeout + 500);
    navigator.geolocation.getCurrentPosition(
      (p) => fim({ lat: +p.coords.latitude.toFixed(6), lng: +p.coords.longitude.toFixed(6), precisao_m: Math.round(p.coords.accuracy) }),
      () => fim(null),
      { enableHighAccuracy: true, timeout, maximumAge: 60000 },
    );
  });
}

// ---------- folhas (bottom sheet) ----------
function abrirFolha(id, html, aoAbrir) {
  fecharFolha();
  const fundo = document.createElement('div');
  fundo.className = 'fundo-folha';
  fundo.innerHTML = `<div class="folha" role="dialog" aria-modal="true" id="${id}"><div class="puxador" aria-hidden="true"></div>${html}</div>`;
  fundo.addEventListener('click', (e) => { if (e.target === fundo && id !== 'folha-senha') fecharFolha(); });
  folhas.appendChild(fundo);
  aoAbrir && aoAbrir(fundo.firstElementChild);
  const primeiro = fundo.querySelector('input,textarea,button');
  primeiro && primeiro.focus({ preventScroll: true });
}
function fecharFolha() { folhas.innerHTML = ''; }

const segBool = (acao, sim = 'Sim', nao = 'Não') => `<div class="seg" role="group">${[[true, sim], [false, nao]].map(([v, t]) => `<button type="button" data-acao="${acao}" data-v="${v}" aria-pressed="false">${t}</button>`).join('')}</div>`;
function marcar(grupo, botao) {
  grupo.querySelectorAll('[aria-pressed]').forEach((b) => b.setAttribute('aria-pressed', String(b === botao)));
}

// Registrar contato: meio + falou sim/não + obs
function folhaRegistrar(l) {
  const st = { meio: 'visita', falou: null };
  abrirFolha('folha-registrar', `<h2>Registrar contato</h2><div class="sub">${esc(l.nome)}</div>
<div class="lbl">Como foi</div><div class="seg" id="g-meio">${Object.entries(MEIOS).map(([k, v]) => `<button type="button" data-acao="f-meio" data-meio="${k}" aria-pressed="${k === 'visita'}">${v}</button>`).join('')}</div>
<div class="lbl">Falou com o cliente?</div><div id="g-falou">${segBool('f-falou')}</div>
<label class="lbl" for="f-obs" style="display:block">Observação (opcional)</label><div class="inp"><textarea id="f-obs" rows="2" placeholder="Ex.: pediu para voltar sábado"></textarea></div>
<div id="f-erro" role="alert"></div>
<button type="button" class="btn b-lime" style="margin-top:14px" data-acao="f-salvar">${ic('check')} Salvar</button>`, (f) => {
    f.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-acao]'); if (!b) return;
      if (b.dataset.acao === 'f-meio') { st.meio = b.dataset.meio; marcar(f.querySelector('#g-meio'), b); }
      if (b.dataset.acao === 'f-falou') { st.falou = b.dataset.v === 'true'; marcar(f.querySelector('#g-falou'), b); }
      if (b.dataset.acao === 'f-salvar') {
        if (st.falou === null) { f.querySelector('#f-erro').innerHTML = '<div class="ajuda ruim">Diga se falou com o cliente.</div>'; return; }
        const obs = f.querySelector('#f-obs').value.trim();
        const campos = { lead_id: l.lead_id, meio: st.meio, falou: st.falou };
        if (obs) campos.obs = obs;
        fecharFolha();
        await registrar('contato', campos);
        toast('Contato registrado');
      }
    });
  });
}

// Marcar retorno (dia + horário escolhido + tipo)
function lerQuando(raiz, prefixo, st) {
  if (!st.dia) return { erro: 'Escolha o dia do retorno.' };
  let d;
  if (st.dia === 'outro') {
    const v = raiz.querySelector(`#${prefixo}-data`).value;
    if (!v) return { erro: 'Escolha a data do retorno.' };
    const [a, m, dd] = v.split('-').map(Number);
    d = new Date(a, m - 1, dd);
  } else {
    d = new Date(proximosDias().find((x) => x.id === st.dia).d);
  }
  d.setHours(Number(raiz.querySelector(`#${prefixo}-h`).value), Number(raiz.querySelector(`#${prefixo}-m`).value), 0, 0);
  if (d < new Date(Date.now() - 5 * 60000)) return { erro: 'Esse horário já passou. Escolha outro.' };
  return { voltar_em: isoLocal(d), voltar_tipo: st.tipo };
}

function ligarQuando(raiz, prefixo, st) {
  raiz.addEventListener('click', (e) => {
    const b = e.target.closest('[data-acao]'); if (!b) return;
    if (b.dataset.acao === `${prefixo}-dia`) {
      const mesmo = st.dia === b.dataset.dia;
      st.dia = mesmo ? '' : b.dataset.dia;
      raiz.querySelectorAll(`[data-acao="${prefixo}-dia"]`).forEach((x) => x.setAttribute('aria-pressed', String(!mesmo && x === b)));
      raiz.querySelector(`#${prefixo}-outro`).hidden = st.dia !== 'outro';
      raiz.querySelector(`#${prefixo}-det`).style.opacity = st.dia ? '' : '.45';
      if (st.dia === 'hoje') {
        // Hoje: sugere a próxima hora cheia (o vendedor muda se quiser).
        const h = Math.min(21, Math.max(7, new Date().getHours() + 1));
        raiz.querySelector(`#${prefixo}-h`).value = String(h);
        raiz.querySelector(`#${prefixo}-m`).value = '0';
      }
      if (st.dia === 'outro') raiz.querySelector(`#${prefixo}-data`).focus();
    }
    if (b.dataset.acao === `${prefixo}-tipo`) {
      st.tipo = b.dataset.tipo;
      raiz.querySelectorAll(`[data-acao="${prefixo}-tipo"]`).forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    }
  });
}

function folhaAgendar(l) {
  const st = { dia: '', tipo: l.voltar_tipo || 'visita' };
  abrirFolha('folha-agendar', `<h2>Marcar retorno</h2><div class="sub">${esc(l.nome)}</div><div class="lbl">Quando</div>
${blocoQuando('ag', { tipo: st.tipo })}
<div id="f-erro" role="alert"></div>
<button type="button" class="btn b-lime" style="margin-top:14px" data-acao="f-salvar">${ic('calendar')} Marcar</button>`, (f) => {
    ligarQuando(f, 'ag', st);
    f.addEventListener('click', async (e) => {
      if (!e.target.closest('[data-acao="f-salvar"]')) return;
      const q = lerQuando(f, 'ag', st);
      if (q.erro) { f.querySelector('#f-erro').innerHTML = `<div class="ajuda ruim">${esc(q.erro)}</div>`; return; }
      fecharFolha();
      await registrar('agendar', { lead_id: l.lead_id, ...q });
      pedirPermissaoLembrete();
      toast(`Retorno marcado: ${hora(data(q.voltar_em))}`);
    });
  });
}

function folhaPerdido(l) {
  let motivo = '';
  abrirFolha('folha-perdido', `<h2>Perdido</h2><div class="sub">${esc(l.nome)} · escolha o motivo</div>
<div class="opcoes" id="g-motivo" style="margin-top:12px">${MOTIVOS_PERDA.map((m) => `<button type="button" data-acao="f-motivo" data-m="${esc(m)}" aria-pressed="false">${esc(m)}</button>`).join('')}</div>
<div id="caixa-outro" hidden><label class="lbl" for="f-outro" style="display:block">Descreva o motivo</label><div class="inp"><textarea id="f-outro" rows="2"></textarea></div></div>
<div id="f-erro" role="alert"></div>
<button type="button" class="btn b-dark" style="margin-top:14px" data-acao="f-salvar">${ic('circle-x')} Marcar como perdido</button>`, (f) => {
    f.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-acao]'); if (!b) return;
      if (b.dataset.acao === 'f-motivo') {
        motivo = b.dataset.m; marcar(f.querySelector('#g-motivo'), b);
        f.querySelector('#caixa-outro').hidden = motivo !== MOTIVO_OUTRO;
        if (motivo === MOTIVO_OUTRO) f.querySelector('#f-outro').focus();
      }
      if (b.dataset.acao === 'f-salvar') {
        const txt = f.querySelector('#f-outro').value.trim();
        if (!motivo) { f.querySelector('#f-erro').innerHTML = '<div class="ajuda ruim">Escolha o motivo.</div>'; return; }
        if (motivo === MOTIVO_OUTRO && !txt) { f.querySelector('#f-erro').innerHTML = '<div class="ajuda ruim">Descreva o motivo.</div>'; return; }
        const campos = { lead_id: l.lead_id, desfecho: 'perdido', motivo_perda: motivo };
        if (motivo === MOTIVO_OUTRO) campos.motivo_texto = txt;
        fecharFolha();
        await registrar('desfecho', campos);
        toast('Lead marcado como perdido');
        irPara('#carteira');
      }
    });
  });
}

function folhaFechou(l) {
  abrirFolha('folha-fechou', `<h2>Fechou?</h2><div class="sub">${esc(l.nome)}</div>
<div class="banner banner-ok">A venda só conta quando o CPF aparecer no CTN. Até lá fica "aguardando CPF no CTN".</div>
${l.cpf_mascarado ? `<div class="sub" style="margin-top:12px">CPF já anotado: ${esc(l.cpf_mascarado)}</div>` : `<label class="lbl" for="f-cpf-fechou" style="display:block">CPF do cliente (ajuda a achar no CTN)</label><div class="inp"><input id="f-cpf-fechou" type="text" inputmode="numeric" placeholder="000.000.000-00"></div>`}
<div id="f-erro" role="alert"></div>
<button type="button" class="btn b-lime" style="margin-top:14px" data-acao="f-salvar">${ic('trophy')} Confirmar: fechou</button>`, (f) => {
    const cpf = f.querySelector('#f-cpf-fechou');
    cpf && cpf.addEventListener('input', () => { cpf.value = mascararCpfDigitando(cpf.value); });
    f.addEventListener('click', async (e) => {
      if (!e.target.closest('[data-acao="f-salvar"]')) return;
      const c = cpf ? soDigitos(cpf.value) : '';
      if (c && !cpfValido(c)) { f.querySelector('#f-erro').innerHTML = '<div class="ajuda ruim">CPF com dígito errado. Corrija ou apague.</div>'; return; }
      fecharFolha();
      if (c) await registrar('editar', { lead_id: l.lead_id, campos: { cpf: c } });
      await registrar('desfecho', { lead_id: l.lead_id, desfecho: 'fechou' });
      toast('Fechou! Aguardando CPF no CTN', 'trophy');
    });
  });
}

function folhaNaoAchei(l) {
  abrirFolha('folha-naoachei', `<h2>Não achei</h2><div class="sub">${esc(l.nome)}</div>
<div class="banner banner-alerta">O lead sai da sua carteira (encerrado). Se só não tinha ninguém em casa, use "Registrar" e marque que não falou.</div>
<button type="button" class="btn b-dark" style="margin-top:14px" data-acao="f-salvar">${ic('map-pin-off')} Encerrar: não achei</button>
<button type="button" class="btn b-out" style="margin-top:8px" data-acao="f-cancelar">Voltar</button>`, (f) => {
    f.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-acao]'); if (!b) return;
      if (b.dataset.acao === 'f-cancelar') return fecharFolha();
      if (b.dataset.acao === 'f-salvar') {
        fecharFolha();
        await registrar('desfecho', { lead_id: l.lead_id, desfecho: 'nao_achei' });
        toast('Lead encerrado');
        irPara('#carteira');
      }
    });
  });
}

function folhaEditar(l) {
  const stEnd = estadoDoLead(l);
  const antes = JSON.stringify(camposEndereco('e', estadoDoLead(l), { canal: l.canal }).campos || null);
  const campo = (id, rot, val, extra = '') => `<label class="lbl" for="${id}" style="display:block">${rot}</label><div class="inp"><input id="${id}" value="${esc(val ?? '')}" ${extra}></div>`;
  abrirFolha('folha-editar', `<h2>Corrigir dados</h2><div class="sub">Só o que mudou é enviado.</div>
${campo('e-nome', 'Nome', l.nome, 'autocapitalize="words"')}
${htmlEndereco('e', stEnd)}
${campo('e-cpf', `CPF${l.cpf_mascarado ? ` (atual ${esc(l.cpf_mascarado)})` : ''}`, '', 'inputmode="numeric" placeholder="000.000.000-00"')}
${campo('e-dep', 'Dependentes', l.dependentes, 'type="number" inputmode="numeric" min="0" max="20"')}
<label class="lbl" for="e-nec" style="display:block">Necessidade</label><div class="inp"><textarea id="e-nec" rows="2">${esc(l.necessidade || '')}</textarea></div>
<div id="f-erro" role="alert"></div>
<button type="button" class="btn b-lime" style="margin-top:14px" data-acao="f-salvar">${ic('check')} Salvar correção</button>`, (f) => {
    const cpf = f.querySelector('#e-cpf');
    cpf.addEventListener('input', () => { cpf.value = mascararCpfDigitando(cpf.value); });
    ligarEndereco(f, 'e', stEnd, { gps: () => (gpsForm && gpsForm !== 'buscando' ? gpsForm : null) });
    f.addEventListener('click', async (e) => {
      if (!e.target.closest('[data-acao="f-salvar"]')) return;
      const v = (id) => f.querySelector(id).value.trim();
      const campos = {};
      if (v('#e-nome') && v('#e-nome') !== (l.nome || '')) campos.nome = v('#e-nome');
      // Endereço: só vai se mudou; vai o bloco inteiro (endereco, bairro, cep, numero e a casa).
      // Na correção o GPS do aparelho não vira a casa (o vendedor pode estar longe dela).
      const end = camposEndereco('e', stEnd, { canal: l.canal });
      if (end.erro) { f.querySelector('#f-erro').innerHTML = `<div class="ajuda ruim">${esc(end.erro)}</div>`; const el = f.querySelector(end.foco); el && el.focus(); return; }
      if (JSON.stringify(end.campos) !== antes) {
        Object.assign(campos, end.campos);
        if (campos.lat === undefined) { campos.lat = ''; campos.lng = ''; } // endereço novo sem posição: apaga a casa antiga (o Cheguei grava depois)
      }
      const c = soDigitos(v('#e-cpf'));
      if (c) { if (!cpfValido(c)) { f.querySelector('#f-erro').innerHTML = '<div class="ajuda ruim">CPF com dígito errado.</div>'; return; } campos.cpf = c; }
      if (v('#e-dep') !== String(l.dependentes ?? '')) campos.dependentes = v('#e-dep') === '' ? '' : Number(v('#e-dep'));
      if (v('#e-nec') !== (l.necessidade || '')) campos.necessidade = v('#e-nec');
      if (!Object.keys(campos).length) return fecharFolha();
      fecharFolha();
      if (end.sub) await lembrarSub(end.sub);
      await registrar('editar', { lead_id: l.lead_id, campos });
      toast('Correção salva');
    });
  });
}

// Sessão venceu (token_expirado): pede a senha de novo SEM apagar a fila.
function abrirFolhaSenha() {
  const v = E.sessao?.vendedor || {};
  abrirFolha('folha-senha', `<h2>Digite a senha de novo</h2>
<div class="sub">Sua sessão venceu. Nada do que você anotou foi perdido${pendentes().length ? ` (${pendentes().length} na fila)` : ''}.</div>
<form id="form-senha" novalidate><label class="lbl" for="s-senha" style="display:block">Senha de ${esc(v.chave || '')}</label>
<div class="inp grande"><input id="s-senha" type="password" autocapitalize="none" autocorrect="off" spellcheck="false" autocomplete="current-password" minlength="4"></div>
<div id="f-erro" role="alert"></div>
<button type="submit" class="btn b-lime" style="margin-top:14px">${ic('key')} Entrar</button></form>`, (f) => {
    f.querySelector('#form-senha').addEventListener('submit', async (e) => {
      e.preventDefault();
      const senha = f.querySelector('#s-senha').value;
      if (senha.length < 4) { f.querySelector('#f-erro').innerHTML = '<div class="ajuda ruim">A senha tem 4 letras ou números, ou mais.</div>'; return; }
      const r = await entrar(v.chave, senha);
      if (!r.ok) { f.querySelector('#f-erro').innerHTML = `<div class="banner banner-ruim">${esc(mensagemLogin(r))}</div>`; return; }
      fecharFolha();
      toast('Pronto, enviando a fila');
    });
  });
}

// ---------- Cheguei ----------
async function cheguei(id) {
  const l = lead(id);
  if (!l) return;
  if (DEMO) { toast('Demonstração: o GPS não é usado'); return; }
  toast('Pegando o GPS…', 'current-location');
  const gps = await pegarGPS();
  if (!gps) { toast('Sem GPS agora. Tente ao ar livre ou use Registrar.', 'alert-triangle'); return; }
  await registrar('cheguei', { lead_id: id }, { gps });
  toast('Chegada registrada');
}

// ---------- Anotar lead ----------
function formNovo() {
  return { temperatura: '', dia: '', hora: 10, minuto: 0, tipo: 'visita', autorizou: false, canal: E.canal, opcionaisAbertos: false, cpfAberto: false, ruaTexto: '', rua: null, livre: false, bairro: '', numero: '' };
}

function prepararAnotar() {
  const raiz = tela;
  const tel = raiz.querySelector('#f-tel');
  const ajuda = raiz.querySelector('#tel-ajuda');
  const icone = raiz.querySelector('#tel-ico');
  const gpsEl = raiz.querySelector('#gps-status');
  const st = form;

  // GPS em segundo plano (8 s); sem GPS o lead é salvo assim mesmo.
  const mostrarGPS = () => {
    if (DEMO) gpsEl.innerHTML = `<span style="color:#0F6B45">${ic('current-location')} GPS ok</span>`;
    else if (gpsForm === 'buscando') gpsEl.innerHTML = `${ic('current-location')} buscando GPS…`;
    else if (gpsForm) gpsEl.innerHTML = `<span style="color:#0F6B45">${ic('current-location')} GPS ok</span>`;
    else gpsEl.innerHTML = `${ic('map-pin-off')} sem GPS (o lead salva assim mesmo)`;
  };
  if (!gpsForm && !DEMO) {
    gpsForm = 'buscando';
    pegarGPS().then((g) => { if (gpsForm === 'buscando') gpsForm = g; if (document.getElementById('gps-status')) mostrarGPS(); });
  }
  mostrarGPS();

  const validarTel = (final) => {
    const d = normalizarTelefone(tel.value);
    raiz.querySelector('#caixa-tel').classList.remove('erro');
    icone.innerHTML = '';
    ajuda.className = 'ajuda'; ajuda.textContent = '';
    if (!d) return false;
    if (telefoneValido(d)) { icone.innerHTML = `<span style="color:#2E8B57">${ic('circle-check')}</span>`; return true; }
    if (final || d.length >= 11) {
      raiz.querySelector('#caixa-tel').classList.add('erro');
      ajuda.className = 'ajuda ruim';
      ajuda.textContent = 'Telefone inválido: precisa de DDD + 9 + 8 números.';
    }
    return false;
  };
  tel.addEventListener('input', () => { tel.value = mascararTelefone(tel.value); st.telefoneMascara = tel.value; validarTel(false); });
  tel.addEventListener('blur', async () => {
    if (!validarTel(true)) return;
    const d = normalizarTelefone(tel.value);
    // 1) Já está na carteira do aparelho? (funciona sem sinal)
    const meu = carteira().find((l) => l.telefone === d && !st.corrigirSeq);
    if (meu) { toast('Este telefone já está na sua carteira'); irPara(`#lead/${encodeURIComponent(meu.lead_id)}`); return; }
    // 2) Com sinal, pergunta ao servidor.
    const r = await checarTelefone(d);
    if (!r || normalizarTelefone(tel.value) !== d || tela.dataset.tela !== 'anotar') return;
    if (r.situacao === 'seu') {
      toast('Este telefone já é seu');
      if (lead(r.lead_id)) irPara(`#lead/${encodeURIComponent(r.lead_id)}`);
      else { await sincronizar('checar'); irPara(lead(r.lead_id) ? `#lead/${encodeURIComponent(r.lead_id)}` : '#carteira'); }
    } else if (r.situacao === 'outro_vendedor') {
      ajuda.className = 'ajuda alerta';
      ajuda.textContent = 'Este telefone já está com outro vendedor. Se salvar, o líder decide de quem fica.';
    }
  });
  if (tel.value) validarTel(false);

  const nome = raiz.querySelector('#f-nome');
  nome.addEventListener('input', () => { st.nome = nome.value; });
  ligarEndereco(raiz, 'f', st, { gps: () => (gpsForm && gpsForm !== 'buscando' ? gpsForm : null) });
  const cpf = raiz.querySelector('#f-cpf');
  cpf.addEventListener('input', () => {
    cpf.value = mascararCpfDigitando(cpf.value); st.cpf = cpf.value;
    const c = soDigitos(cpf.value);
    const aj = raiz.querySelector('#cpf-ajuda');
    if (c.length === 11 && !cpfValido(c)) { aj.className = 'ajuda ruim'; aj.textContent = 'CPF com dígito errado.'; } else { aj.className = 'ajuda'; aj.textContent = ''; }
  });
  ['#f-dep', '#f-nec'].forEach((id) => raiz.querySelector(id).addEventListener('input', (e) => {
    st[{ '#f-dep': 'dependentes', '#f-nec': 'necessidade' }[id]] = e.target.value;
  }));
  raiz.querySelector('#vq-h').addEventListener('change', (e) => { st.hora = Number(e.target.value); });
  raiz.querySelector('#vq-m').addEventListener('change', (e) => { st.minuto = Number(e.target.value); });
  raiz.querySelector('#vq-data').addEventListener('change', (e) => { st.dataOutro = e.target.value; });
  ligarQuando(raiz.querySelector('#form-lead'), 'vq', st);

  raiz.querySelector('#form-lead').addEventListener('submit', (e) => { e.preventDefault(); salvarLead(); });
  if (!tel.value) setTimeout(() => tel.focus(), 50);
}

async function salvarLead() {
  const raiz = tela;
  const st = form;
  const erro = (msg, foco) => {
    raiz.querySelector('#erro-lead').innerHTML = `<div class="banner banner-ruim">${esc(msg)}</div>`;
    if (foco) { const el = raiz.querySelector(foco); el && el.focus(); }
  };
  const tel = normalizarTelefone(raiz.querySelector('#f-tel').value);
  if (!telefoneValido(tel)) return erro('Telefone inválido: precisa de DDD + 9 + 8 números.', '#f-tel');
  const nome = raiz.querySelector('#f-nome').value.trim();
  if (!nome) return erro('Falta o nome.', '#f-nome');
  const gps = gpsForm && gpsForm !== 'buscando' ? gpsForm : null;
  const end = camposEndereco('f', st, { canal: st.canal || 'Externo (rua)', gps });
  if (end.erro) return erro(end.erro, end.foco);
  if (!st.temperatura) return erro('Escolha Quente, Morno ou Frio.');
  const campos = {
    lead_id: '', telefone: tel, nome, temperatura: st.temperatura,
    autorizou_contato: !!st.autorizou, canal: st.canal || 'Externo (rua)',
  };
  // Endereço da casa (11.2): endereco "Rua X, 123", bairro, cep, numero, lat/lng da casa e local_origem.
  for (const [k, v] of Object.entries(end.campos)) if (v !== '' && v != null) campos[k] = v;
  if (st.dia) {
    const q = lerQuando(raiz.querySelector('#form-lead'), 'vq', st);
    if (q.erro) return erro(q.erro);
    Object.assign(campos, q);
  }
  const cpf = soDigitos(raiz.querySelector('#f-cpf').value);
  if (cpf) { if (!cpfValido(cpf)) return erro('CPF com dígito errado. Corrija ou apague.', '#f-cpf'); campos.cpf = cpf; }
  const dep = raiz.querySelector('#f-dep').value;
  if (dep !== '') campos.dependentes = Number(dep);
  const nec = raiz.querySelector('#f-nec').value.trim();
  if (nec) campos.necessidade = nec;

  if (st.corrigirSeq) {
    const ev = E.fila.find((x) => x.seq === st.corrigirSeq);
    campos.lead_id = ev ? ev.lead_id : uuid();
    await corrigirLeadNovo(st.corrigirSeq, campos, ['endereco', 'cep', 'numero', 'lat', 'lng', 'local_origem', 'cpf', 'dependentes', 'necessidade', 'voltar_em', 'voltar_tipo']);
  } else {
    campos.lead_id = uuid();
    await registrar('lead_novo', campos, { gps });
  }
  await lembrarBairro(campos.bairro);
  if (end.sub) await lembrarSub(end.sub);
  await lembrarCanal(campos.canal);
  if (campos.voltar_em) pedirPermissaoLembrete();
  form = null; gpsForm = null;
  irPara('#dia');
  toast('Salvo');
}

function abrirCorrecao(seq) {
  const ev = E.fila.find((x) => x.seq === seq);
  if (!ev) return;
  const d = data(ev.voltar_em);
  form = {
    ...estadoDoLead(ev),
    corrigirSeq: seq, motivoRecusa: ev._motivo, telefoneMascara: mascararTelefone(ev.telefone), nome: ev.nome,
    temperatura: ev.temperatura, autorizou: ev.autorizou_contato, canal: ev.canal, tipo: ev.voltar_tipo || 'visita',
    dia: d && d > new Date() ? 'outro' : '', dataOutro: d ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` : '',
    hora: d ? d.getHours() : 10, minuto: d ? d.getMinutes() - (d.getMinutes() % 15) : 0,
    cpf: ev.cpf ? mascararCpfDigitando(ev.cpf) : '', cpfAberto: !!ev.cpf, dependentes: ev.dependentes, necessidade: ev.necessidade,
    opcionaisAbertos: !!(ev.dependentes || ev.necessidade),
  };
  // GPS do aparelho na anotação original (envelope), não a casa.
  gpsForm = ev.gps || (ev.local_origem === 'gps' && ev.lat != null ? { lat: ev.lat, lng: ev.lng } : null);
  if (location.hash === '#anotar') desenhar(true); else location.hash = '#anotar';
}

// ---------- cliques (delegação) ----------
const acoes = {
  temp(b) { form.temperatura = b.dataset.temp; marcar(b.parentElement, b); },
  autorizou(b) { form.autorizou = !form.autorizou; b.setAttribute('aria-checked', String(form.autorizou)); },
  canal(b) { form.canal = b.dataset.canal; marcar(b.parentElement, b); },
  'abre-cpf'(b) {
    form.cpfAberto = !form.cpfAberto;
    tela.querySelector('#bloco-cpf').hidden = !form.cpfAberto;
    b.setAttribute('aria-expanded', String(form.cpfAberto));
    b.firstElementChild.outerHTML = ic(form.cpfAberto ? 'chevron-up' : 'plus');
    if (form.cpfAberto) tela.querySelector('#f-cpf').focus();
  },
  opcionais(b) {
    form.opcionaisAbertos = !form.opcionaisAbertos;
    tela.querySelector('#opcionais').hidden = !form.opcionaisAbertos;
    b.setAttribute('aria-expanded', String(form.opcionaisAbertos));
    b.lastElementChild.outerHTML = ic(form.opcionaisAbertos ? 'chevron-up' : 'chevron-down');
  },
  filtro(b) { carteiraUI.filtro = b.dataset.filtro; desenhar(); },
  'abrir-busca'() {
    carteiraUI.buscaAberta = !carteiraUI.buscaAberta;
    if (!carteiraUI.buscaAberta) carteiraUI.busca = '';
    desenhar();
    const i = document.getElementById('f-busca'); i && i.focus();
  },
  voltar() { if (history.length > 1) history.back(); else irPara('#carteira'); },
  cheguei(b) { cheguei(b.dataset.id); },
  registrar(b) { const l = lead(b.dataset.id); l && folhaRegistrar(l); },
  agendar(b) { const l = lead(b.dataset.id); l && folhaAgendar(l); },
  perdido(b) { const l = lead(b.dataset.id); l && folhaPerdido(l); },
  fechou(b) { const l = lead(b.dataset.id); l && folhaFechou(l); },
  'nao-achei'(b) { const l = lead(b.dataset.id); l && folhaNaoAchei(l); },
  editar(b) { const l = lead(b.dataset.id); l && folhaEditar(l); },
  async 'trocar-temp'(b) {
    const l = lead(b.dataset.id);
    if (!l || l.temperatura === b.dataset.temp) return;
    await registrar('temperatura', { lead_id: l.lead_id, temperatura: b.dataset.temp });
    toast('Temperatura trocada');
  },
  corrigir(b) { abrirCorrecao(Number(b.dataset.seq)); },
  async descartar(b) {
    const ev = E.fila.find((x) => x.seq === Number(b.dataset.seq));
    if (!ev) return;
    const msg = ev.tipo === 'lead_novo' ? `Descartar o lead ${ev.nome || ''}? Ele não vai para o sistema.` : 'Descartar este item? Ele não vai para o sistema.';
    if (!confirm(msg)) return;
    await descartar(ev.seq);
    toast('Descartado', 'trash');
    if (rota.nome === 'lead' && !lead(rota.id)) irPara('#carteira');
  },
  async enviar() {
    if (DEMO) { toast('Demonstração: nada é enviado', 'info-circle'); return; }
    if (!navigator.onLine) { toast('Sem sinal. Os itens ficam guardados.', 'wifi-off'); return; }
    await sincronizar('botao');
    toast(pendentes().length ? 'Ainda há itens na fila' : 'Tudo enviado', pendentes().length ? 'alert-triangle' : 'cloud-check');
  },
  async lembretes() { await pedirPermissaoLembrete(true); desenhar(); },
  async sair() {
    if (E.fila.length) {
      toast(`Ainda há ${E.fila.length} ${E.fila.length === 1 ? 'item' : 'itens'} para enviar ou corrigir. Envie antes de sair.`, 'alert-triangle');
      return;
    }
    if (!confirm('Sair deste celular? Para entrar de novo precisa da senha e de sinal.')) return;
    if (await sair()) irPara('#entrar');
  },
};

document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-acao]');
  if (!b || folhas.contains(b)) return; // folhas tratam os próprios cliques
  const fn = acoes[b.dataset.acao];
  if (fn) { e.preventDefault(); fn(b, e); }
});

document.addEventListener('input', (e) => {
  if (e.target.id === 'f-busca') {
    carteiraUI.busca = e.target.value;
    // Só a lista muda; o campo de busca continua com o foco.
    const tmp = document.createElement('div');
    tmp.innerHTML = telaCarteira(carteiraUI.filtro, carteiraUI.busca, true);
    const nova = tmp.querySelector('#lista-carteira');
    const atual = document.getElementById('lista-carteira');
    if (nova && atual) atual.replaceWith(nova);
  }
});

document.addEventListener('submit', async (e) => {
  if (e.target.id !== 'form-entrar') return;
  e.preventDefault();
  const chave = e.target.querySelector('#f-chave').value.trim();
  const senha = e.target.querySelector('#f-senha').value;
  const caixa = document.getElementById('erro-entrar');
  const mostrar = (m) => { caixa.innerHTML = `<div class="banner banner-ruim">${esc(m)}</div>`; };
  if (!chave) return mostrar('Digite sua chave (ex.: TG11).');
  if (senha.length < 4) return mostrar('A senha tem 4 letras ou números, ou mais.');
  const botao = e.target.querySelector('button[type=submit]');
  botao.disabled = true;
  const r = await entrar(chave, senha);
  botao.disabled = false;
  if (!r.ok) { erroEntrar = ''; return mostrar(mensagemLogin(r)); }
  erroEntrar = '';
  irPara('#dia');
});

// ---------- lembretes de retorno ----------
// Com o app ABERTO: notificação local 15 min antes do retorno (e aviso na tela).
// Em segundo plano NÃO é garantido: o navegador pode pausar a página; no iPhone só funciona com o app
// instalado na tela inicial (iOS 16.4+). Lembrete garantido com o app fechado exigiria push do servidor (fora da v0.1).
function permissaoLembrete() {
  if (!('Notification' in window)) return 'indisponivel';
  return Notification.permission;
}

async function pedirPermissaoLembrete(forcar = false) {
  if (DEMO || !('Notification' in window)) return;
  if (Notification.permission === 'default' || (forcar && Notification.permission !== 'granted')) {
    try { await Notification.requestPermission(); } catch (_) { /* navegador antigo */ }
  }
  if (forcar && Notification.permission === 'denied') toast('Lembretes bloqueados. Libere nas configurações do celular.', 'bell');
}

async function checarLembretes() {
  if (DEMO || !E.sessao) return;
  const avisados = (await E.db.get('lembretes_avisados')) || {};
  const agora = Date.now();
  let mudou = false;
  for (const l of ativos()) {
    const d = data(l.voltar_em);
    if (!d) continue;
    const falta = d.getTime() - agora;
    const chave = `${l.lead_id}|${l.voltar_em}`;
    if (falta <= LEMBRETE_ANTES_MIN * 60000 && falta > -5 * 60000 && !avisados[chave]) {
      avisados[chave] = agora; mudou = true;
      const tipo = (MEIOS[l.voltar_tipo] || 'retorno').toLowerCase();
      const titulo = `${hora(d)} · ${l.nome}`;
      const corpo = `${tipo === 'visita' ? 'Visita' : tipo === 'whatsapp' ? 'Chamar no WhatsApp' : 'Ligar'} · ${l.bairro || ''}`;
      toast(`Daqui a pouco: ${titulo}`, 'bell-ringing');
      if (permissaoLembrete() === 'granted') {
        try {
          const reg = navigator.serviceWorker && (await navigator.serviceWorker.getRegistration());
          if (reg) await reg.showNotification(titulo, { body: corpo, tag: chave, icon: 'icone-192.png', badge: 'icone-192.png', data: { lead_id: l.lead_id } });
          else new Notification(titulo, { body: corpo, tag: chave, icon: 'icone-192.png' });
        } catch (_) { /* sem notificação: fica o aviso na tela */ }
      }
    }
  }
  if (mudou) {
    for (const k of Object.keys(avisados)) if (agora - avisados[k] > 3 * 86400000) delete avisados[k];
    await E.db.set('lembretes_avisados', avisados);
  }
}

// ---------- início ----------
async function comecar() {
  let dados = null;
  if (DEMO) dados = (await import('./demo.js')).dadosDemo();
  try {
    await iniciar({ demo: DEMO, dadosDemo: dados });
    await iniciarLider({ db: E.db, demo: DEMO });
  } catch (err) {
    tela.innerHTML = `<main class="wrap"><div class="banner banner-ruim">Este navegador não deixou guardar dados no celular. Abra no Chrome (Android) ou Safari (iPhone), fora da aba anônima.</div></main>`;
    console.error(err);
    return;
  }
  aoMudar(() => desenhar(false));
  desenhar(true);

  if (!DEMO) {
    sincronizar('abrir');
    window.addEventListener('online', () => { desenhar(); sincronizar('online'); });
    window.addEventListener('offline', () => desenhar());
    setInterval(() => { if (document.visibilityState === 'visible') sincronizar('intervalo'); }, SYNC_INTERVALO_MS);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { sincronizar('voltou'); checarLembretes(); } });
    setInterval(checarLembretes, 30000);
    checarLembretes();
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('sw.js').catch((e) => console.warn('service worker', e));
      navigator.serviceWorker.addEventListener('message', (e) => { if (e.data && e.data.abrir_lead) irPara(`#lead/${encodeURIComponent(e.data.abrir_lead)}`); });
    }
  }
}

comecar();
