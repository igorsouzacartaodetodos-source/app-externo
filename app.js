// App do vendedor externo: rotas, cliques, formulários, folhas, GPS e lembretes.
// v0.5 (13.4): + abre Anotar lead · Registrar venda; venda da carteira ou de cliente novo; visita passo a passo;
// sem o "Cheguei" (a rota do APK mostra a chegada); cartão do estado da rota dentro do APK (nativo.js).
// Sem build e sem framework: módulos ES carregados direto pelo navegador.
import { ic } from './icones.js';
import {
  E, iniciar, aoMudar, carteira, lead, ativos, pendentes, registrar, sincronizar, entrar, sair, mensagemLogin,
  checarTelefone, lembrarBairro, lembrarCanal, lembrarSub, descartar, corrigirLeadNovo, ehLider, MEIOS, MOTIVOS_PERDA, MOTIVO_OUTRO,
} from './estado.js';
import {
  telaEntrar, telaDia, telaAnotar, telaCarteira, telaLead, telaEu, blocoQuando, proximosDias,
  telaVendaEscolha, telaVenda, listaVendaCarteira, cartaoRota,
} from './telas.js';
import {
  rotaDisponivel, iniciarRota, pararRota, estadoRota, pedirPermissoes, pedirIgnorarBateria, abrirConfigApp, enviarRotaAgora,
} from './nativo.js';
import { iniciarLider, desenharLider } from './lider.js';
import { htmlEndereco, ligarEndereco, camposEndereco, estadoDoLead } from './endereco.js';
import { SYNC_INTERVALO_MS, GPS_TIMEOUT_MS, LEMBRETE_ANTES_MIN } from './config.js';
import {
  esc, uuid, isoLocal, data, normalizarTelefone, telefoneValido, mascararTelefone, soDigitos, cpfValido,
  mascararCpfDigitando, hora, iniciais,
} from './util.js';

const DEMO = new URLSearchParams(location.search).get('demo') === '1';
const tela = document.getElementById('tela');
const folhas = document.getElementById('folhas');

let rota = { nome: 'dia', id: null };
let carteiraUI = { filtro: 'todos', busca: '', buscaAberta: false };
let form = null;        // estado do formulário Anotar lead
let vendaForm = null;   // estado do formulário Registrar venda (13.4)
let vendaBusca = '';    // busca na lista "Da minha carteira"
let vendaOrigem = '';   // de onde a pessoa veio (o X do Registrar venda volta para lá)
let rotaEstado = null;  // estado do serviço de rota (só dentro do APK)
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
  if (!trocouTela && rota.nome === 'venda' && rota.id && tela.dataset.tela === 'venda-form') { atualizarTagFila(); return; }
  if (!trocouTela && rota.nome === 'venda' && !rota.id && tela.dataset.tela === 'venda') {
    const lista = document.getElementById('lista-venda'); if (lista) lista.innerHTML = listaVendaCarteira(vendaBusca);
    return;
  }

  const foco = document.activeElement && document.activeElement.id;
  const sel = foco && document.activeElement.selectionStart != null ? document.activeElement.selectionStart : null;
  const rolagem = window.scrollY;

  switch (rota.nome) {
    case 'entrar': tela.innerHTML = telaEntrar(erroEntrar); break;
    case 'carteira': tela.innerHTML = telaCarteira(carteiraUI.filtro, carteiraUI.busca, carteiraUI.buscaAberta); break;
    case 'anotar': tela.innerHTML = telaAnotar(form || (form = formNovo())); prepararAnotar(); break;
    case 'lead': tela.innerHTML = telaLead(lead(rota.id)); break;
    case 'eu': tela.innerHTML = telaEu(permissaoLembrete()); break;
    case 'venda': {
      // #venda = escolha (cliente novo ou da carteira); #venda/nova = cliente novo; #venda/<lead_id> = da carteira
      if (rota.id) {
        const l = rota.id === 'nova' ? null : lead(rota.id);
        if (rota.id !== 'nova' && !(l && (l.status === 'ativo' || l.status === 'conflito')) && !(vendaForm && vendaForm.corrigirSeq)) {
          rota = { nome: 'venda', id: null }; tela.innerHTML = telaVendaEscolha(vendaBusca); break;
        }
        if (!vendaForm || (vendaForm.leadId !== rota.id && !(rota.id === 'nova' && !vendaForm.daCarteira))) vendaForm = formVenda(l);
        tela.innerHTML = telaVenda(vendaForm); prepararVenda();
      } else tela.innerHTML = telaVendaEscolha(vendaBusca);
      break;
    }
    case 'mais':
      // + do sistema do líder (líder que vende): abre a escolha por cima do Meu dia
      history.replaceState(null, '', '#dia');
      rota = { nome: 'dia', id: null }; tela.innerHTML = telaDia();
      setTimeout(folhaMais, 0);
      break;
    default: rota = { nome: 'dia', id: null }; tela.innerHTML = telaDia();
  }
  tela.dataset.tela = rota.nome === 'venda' && rota.id ? 'venda-form' : rota.nome;
  if (rota.nome === 'dia' || rota.nome === 'eu') pintarRota();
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

window.addEventListener('hashchange', (e) => {
  const novo = lerRota();
  if (novo.nome !== 'anotar' && novo.nome !== 'venda') { form = null; gpsForm = null; }
  if (novo.nome !== 'venda') { vendaForm = null; vendaBusca = ''; vendaOrigem = ''; }
  else if (!vendaOrigem) {
    const antes = String(e.oldURL || '').split('#')[1] || 'dia';
    vendaOrigem = antes.startsWith('venda') ? '#dia' : `#${antes}`;
  }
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

// ---------- + : Anotar lead · Registrar venda (13.4) ----------
function folhaMais() {
  abrirFolha('folha-mais', `<h2>O que você quer fazer?</h2>
<div class="sub">${ehLider() ? 'Na sua carteira de líder' : 'Escolha uma opção'}</div>
<button type="button" class="opcao-grande" data-acao="m-anotar" style="margin-top:14px"><span class="og-ic og-verde">${ic('user-plus')}</span><span class="flex1"><b>Anotar lead</b><span>Cliente interessado para voltar depois</span></span>${ic('chevron-right')}</button>
<button type="button" class="opcao-grande" data-acao="m-venda"><span class="og-ic og-lime">${ic('trophy')}</span><span class="flex1"><b>Registrar venda</b><span>Da sua carteira ou cliente novo</span></span>${ic('chevron-right')}</button>`, (f) => {
    f.addEventListener('click', (e) => {
      const b = e.target.closest('[data-acao]'); if (!b) return;
      if (b.dataset.acao === 'm-anotar') { fecharFolha(); irPara('#anotar'); }
      if (b.dataset.acao === 'm-venda') { fecharFolha(); irPara('#venda'); }
    });
  });
}

// ---------- Registrar visita passo a passo (13.4) ----------
// Uma pergunta por tela; tocar na resposta já avança. Envia os mesmos eventos de antes:
// contato (meio, falou, obs) + conforme o desfecho: agendar · desfecho perdido · desfecho nao_achei · (venda = formulário de venda).
const RESULTADOS = {
  venda: ['trophy', 'Venda', 'Abre o formulário da venda já preenchido'],
  volto: ['calendar', 'Volto outro dia', 'Marca quando voltar'],
  pensando: ['clock', 'Ainda pensando', 'Fica na carteira'],
  perdido: ['circle-x', 'Perdido', 'Escolhe o motivo'],
  naoachei: ['map-pin-off', 'Não achei', 'Endereço não existe ou o cliente não mora lá: sai da carteira'],
  tentativa: ['phone', 'Só a tentativa', 'Ninguém atendeu: fica na carteira'],
};
const ICONE_MEIO = { visita: 'home', whatsapp: 'brand-whatsapp', ligacao: 'phone' };

function folhaVisita(l, inicial = {}) {
  const st = { passo: 'meio', meio: null, falou: null, resultado: null, motivo: '', motivoTexto: '', q: { dia: '', tipo: l.voltar_tipo || 'visita' }, obs: '', gps: null, ...inicial };
  const pilha = [];
  if (!DEMO) pegarGPS().then((g) => { st.gps = g; });
  const caminho = () => ['meio', 'falou', 'resultado', ...(st.resultado === 'volto' ? ['quando'] : st.resultado === 'perdido' ? ['motivo'] : []), 'obs'];
  const opcao = (acao, v, icone, titulo, sub, marcado) => `<button type="button" class="opcao-grande" data-acao="${acao}" data-v="${esc(v)}" aria-pressed="${!!marcado}"><span class="og-ic">${ic(icone)}</span><span class="flex1"><b>${esc(titulo)}</b>${sub ? `<span>${esc(sub)}</span>` : ''}</span>${ic('chevron-right')}</button>`;
  const resultados = () => (st.falou ? ['venda', 'volto', 'pensando', 'perdido'] : ['volto', 'naoachei', 'perdido', 'tentativa']);

  const corpo = () => {
    const c = caminho();
    const i = c.indexOf(st.passo);
    const bolinhas = `<div class="bolinhas" role="img" aria-label="Passo ${i + 1} de ${c.length}">${c.map((_, k) => `<i class="${k < i ? 'feito' : k === i ? 'agora' : ''}"></i>`).join('')}</div>`;
    const topo = `<div class="row entre" style="min-height:44px">${pilha.length ? `<button type="button" class="ico-btn" data-acao="v-voltar" aria-label="Voltar um passo" style="margin-left:-12px">${ic('chevron-left')}</button>` : '<span style="width:48px"></span>'}${bolinhas}<button type="button" class="ico-btn" data-acao="v-fechar" aria-label="Fechar sem salvar" style="margin-right:-12px">${ic('x')}</button></div>
<div class="sub" style="text-align:center;margin-top:-2px">${esc(l.nome)}</div>`;
    let h = '';
    if (st.passo === 'meio') {
      h = `<h2 class="pergunta">Como foi?</h2>${Object.entries(MEIOS).map(([k, v]) => opcao('v-meio', k, ICONE_MEIO[k], v, '', st.meio === k)).join('')}`;
    } else if (st.passo === 'falou') {
      h = `<h2 class="pergunta">Falou com o cliente?</h2>${opcao('v-falou', 'sim', 'user-check', 'Sim', 'Conversou com ele', st.falou === true)}${opcao('v-falou', 'nao', 'user', 'Não', st.meio === 'visita' ? 'Ninguém em casa ou não atendeu' : 'Não atendeu ou não respondeu', st.falou === false)}`;
    } else if (st.passo === 'resultado') {
      h = `<h2 class="pergunta">O que aconteceu?</h2>${resultados().map((k) => opcao('v-res', k, RESULTADOS[k][0], RESULTADOS[k][1], RESULTADOS[k][2], st.resultado === k)).join('')}`;
    } else if (st.passo === 'quando') {
      h = `<h2 class="pergunta">Quando você volta?</h2>${blocoQuando('vv', { dia: st.q.dia, tipo: st.q.tipo })}<div id="f-erro" role="alert"></div>
<button type="button" class="btn b-dark" style="margin-top:14px" data-acao="v-quando-ok">Continuar ${ic('chevron-right')}</button>`;
    } else if (st.passo === 'motivo') {
      h = `<h2 class="pergunta">Por que perdeu?</h2><div class="opcoes" id="g-motivo">${MOTIVOS_PERDA.map((m) => `<button type="button" data-acao="v-motivo" data-v="${esc(m)}" aria-pressed="${st.motivo === m}">${esc(m)}</button>`).join('')}</div>
<div id="caixa-outro" ${st.motivo === MOTIVO_OUTRO ? '' : 'hidden'}><label class="lbl" for="v-outro" style="display:block">Descreva o motivo</label><div class="inp"><textarea id="v-outro" rows="2">${esc(st.motivoTexto)}</textarea></div>
<div id="f-erro" role="alert"></div><button type="button" class="btn b-dark" style="margin-top:12px" data-acao="v-outro-ok">Continuar ${ic('chevron-right')}</button></div>`;
    } else {
      const resumo = [MEIOS[st.meio], st.falou ? 'falou com o cliente' : 'não falou', RESULTADOS[st.resultado][1]];
      if (st.resultado === 'volto' && st.q.voltar_em) resumo.push(`volta ${hora(data(st.q.voltar_em))} · ${data(st.q.voltar_em).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })}`);
      if (st.resultado === 'perdido') resumo.push(st.motivo === MOTIVO_OUTRO ? st.motivoTexto : st.motivo);
      h = `<h2 class="pergunta">Alguma observação?</h2>
<div class="chips" style="margin-top:4px">${resumo.map((x) => `<span class="tag t-n" style="margin:0 6px 6px 0;padding:6px 10px;font-size:12.5px">${esc(x)}</span>`).join('')}</div>
<div class="inp" style="margin-top:6px"><label class="sr" for="v-obs-visita">Observação (opcional)</label><textarea id="v-obs-visita" rows="3" placeholder="Opcional. Ex.: pediu para voltar com a esposa">${esc(st.obs)}</textarea></div>
${st.resultado === 'naoachei' ? '<div class="banner banner-alerta">O lead sai da sua carteira (encerrado).</div>' : ''}
<button type="button" class="btn b-lime" style="margin-top:14px" data-acao="v-salvar">${ic('check')} Salvar</button>`;
    }
    return topo + h;
  };

  const ir = (passo) => { pilha.push(st.passo); st.passo = passo; pintar(); };
  let raiz = null;
  const pintar = () => {
    const c = raiz.querySelector('#visita-corpo');
    c.innerHTML = corpo();
    const foco = c.querySelector('[aria-pressed="true"], textarea, .opcao-grande, button.btn');
    foco && foco.focus({ preventScroll: true });
  };

  // Para "Volto outro dia": o mesmo seletor de dia + horário + tipo do Marcar retorno.
  const quandoClique = (b) => {
    const c = raiz.querySelector('#visita-corpo');
    {
      if (b.dataset.acao === 'vv-dia') {
        const mesmo = st.q.dia === b.dataset.dia;
        st.q.dia = mesmo ? '' : b.dataset.dia;
        c.querySelectorAll('[data-acao="vv-dia"]').forEach((x) => x.setAttribute('aria-pressed', String(!mesmo && x === b)));
        c.querySelector('#vv-outro').hidden = st.q.dia !== 'outro';
        c.querySelector('#vv-det').style.opacity = st.q.dia ? '' : '.45';
        if (st.q.dia === 'hoje') { c.querySelector('#vv-h').value = String(Math.min(21, Math.max(7, new Date().getHours() + 1))); c.querySelector('#vv-m').value = '0'; }
      }
      if (b.dataset.acao === 'vv-tipo') { st.q.tipo = b.dataset.tipo; c.querySelectorAll('[data-acao="vv-tipo"]').forEach((x) => x.setAttribute('aria-pressed', String(x === b))); }
    }
  };

  const salvar = async () => {
    const obsUser = (raiz.querySelector('#v-obs-visita')?.value || '').trim();
    const obs = [st.resultado === 'pensando' ? 'Ainda pensando' : '', obsUser].filter(Boolean).join(' · ');
    const campos = { lead_id: l.lead_id, meio: st.meio, falou: !!st.falou };
    if (obs) campos.obs = obs;
    fecharFolha();
    await registrar('contato', campos, { gps: st.meio === 'visita' ? st.gps : null });
    if (st.resultado === 'volto') {
      await registrar('agendar', { lead_id: l.lead_id, voltar_em: st.q.voltar_em, voltar_tipo: st.q.voltar_tipo });
      pedirPermissaoLembrete();
      toast(`Registrado · volta ${hora(data(st.q.voltar_em))}`);
    } else if (st.resultado === 'perdido') {
      const d = { lead_id: l.lead_id, desfecho: 'perdido', motivo_perda: st.motivo };
      if (st.motivo === MOTIVO_OUTRO) d.motivo_texto = st.motivoTexto;
      await registrar('desfecho', d);
      toast('Registrado · lead perdido');
      irPara('#carteira');
    } else if (st.resultado === 'naoachei') {
      await registrar('desfecho', { lead_id: l.lead_id, desfecho: 'nao_achei' });
      toast('Registrado · lead encerrado');
      irPara('#carteira');
    } else toast(st.meio === 'visita' ? 'Visita registrada' : 'Contato registrado');
  };

  abrirFolha('folha-visita', '<div id="visita-corpo"></div>', (f) => {
    raiz = f;
    pintar();
    f.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-acao]'); if (!b) return;
      const a = b.dataset.acao; const v = b.dataset.v;
      if (a === 'vv-dia' || a === 'vv-tipo') return quandoClique(b);
      if (a === 'v-fechar') return fecharFolha();
      if (a === 'v-voltar') { st.passo = pilha.pop() || 'meio'; return pintar(); }
      if (a === 'v-meio') { st.meio = v; return ir('falou'); }
      if (a === 'v-falou') { const novo = v === 'sim'; if (st.falou !== novo) st.resultado = null; st.falou = novo; return ir('resultado'); }
      if (a === 'v-res') {
        st.resultado = v;
        if (v === 'venda') {
          // A visita fica registrada (falou) e o formulário da venda abre já preenchido.
          fecharFolha();
          await registrar('contato', { lead_id: l.lead_id, meio: st.meio, falou: true }, { gps: st.meio === 'visita' ? st.gps : null });
          toast('Visita registrada · agora os dados da venda');
          vendaForm = formVenda(lead(l.lead_id) || l);
          irPara(`#venda/${encodeURIComponent(l.lead_id)}`);
          return;
        }
        return ir(v === 'volto' ? 'quando' : v === 'perdido' ? 'motivo' : 'obs');
      }
      if (a === 'v-quando-ok') {
        const q = lerQuando(raiz, 'vv', st.q);
        if (q.erro) { raiz.querySelector('#f-erro').innerHTML = `<div class="ajuda ruim">${esc(q.erro)}</div>`; return; }
        st.q.voltar_em = q.voltar_em; st.q.voltar_tipo = q.voltar_tipo;
        return ir('obs');
      }
      if (a === 'v-motivo') {
        st.motivo = v;
        if (v === MOTIVO_OUTRO) { pintar(); raiz.querySelector('#v-outro').focus(); return; }
        return ir('obs');
      }
      if (a === 'v-outro-ok') {
        st.motivoTexto = raiz.querySelector('#v-outro').value.trim();
        if (!st.motivoTexto) { raiz.querySelector('#f-erro').innerHTML = '<div class="ajuda ruim">Descreva o motivo.</div>'; return; }
        return ir('obs');
      }
      if (a === 'v-salvar') return salvar();
    });
    f.addEventListener('input', (e) => { if (e.target.id === 'v-obs-visita') st.obs = e.target.value; if (e.target.id === 'v-outro') st.motivoTexto = e.target.value; });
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
      ligarRotaSeVendedor(); // token novo para o serviço de rota
      toast('Pronto, enviando a fila');
    });
  });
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

// ---------- Registrar venda (13.2, 13.4) ----------
const diaISO = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const CAMPOS_VENDA_OPCIONAIS = ['email', 'cpf', 'matricula', 'observacao', 'endereco', 'bairro', 'cep', 'numero', 'lat', 'lng', 'local_origem'];

/** Formulário da venda: vazio (cliente novo) ou preenchido com o lead da carteira (nome, telefone, endereço, CPF já anotado). */
function formVenda(l) {
  const agora = new Date();
  const f = {
    leadId: l ? l.lead_id : uuid(), daCarteira: !!l, dataVenda: diaISO(agora), horaVenda: hora(agora), hoje: diaISO(agora),
    nome: '', telefoneMascara: '', email: '', cpf: '', matricula: '', obs: '', canal: E.canal,
    ruaTexto: '', rua: null, livre: false, bairro: '', numero: '', endAntes: 'null',
  };
  if (l) {
    Object.assign(f, estadoDoLead(l), {
      nome: l.nome || '', nomeCarteira: l.nome || '', temperatura: l.temperatura, telefoneMascara: mascararTelefone(l.telefone),
      email: l.email || '', matricula: l.matricula || '', cpfMascaradoAtual: l.cpf_mascarado || '', canal: l.canal || E.canal,
    });
    const antes = camposEndereco('v', estadoDoLead(l), { canal: f.canal });
    f.endAntes = JSON.stringify(antes.campos || null);
  }
  return f;
}

function prepararVenda() {
  const raiz = tela;
  const f = vendaForm;
  if (!f.gpsPedido && !DEMO) { f.gpsPedido = true; pegarGPS().then((g) => { f.gps = g; }); }
  const tel = raiz.querySelector('#v-tel');
  const ajudaTel = raiz.querySelector('#v-tel-ajuda');
  const liga = (id, k, fn) => raiz.querySelector(id).addEventListener('input', (e) => { if (fn) e.target.value = fn(e.target.value); f[k] = e.target.value; });
  liga('#v-dia', 'dataVenda'); liga('#v-hora', 'horaVenda'); liga('#v-nome', 'nome'); liga('#v-email', 'email');
  liga('#v-mat', 'matricula', (v) => soDigitos(v).slice(0, 20));
  liga('#v-obs', 'obs');
  liga('#v-cpf', 'cpf', mascararCpfDigitando);
  raiz.querySelector('#v-cpf').addEventListener('input', () => {
    const c = soDigitos(f.cpf); const aj = raiz.querySelector('#v-cpf-ajuda');
    if (c.length === 11 && !cpfValido(c)) { aj.className = 'ajuda ruim'; aj.textContent = 'CPF com dígito errado.'; }
    else { aj.className = 'ajuda'; aj.textContent = f.cpfMascaradoAtual ? `CPF já anotado (${f.cpfMascaradoAtual}): só preencha se for outro.` : 'Precisa do CPF ou da matrícula (um dos dois) para achar no CTN.'; }
  });
  tel.addEventListener('input', () => { tel.value = mascararTelefone(tel.value); f.telefoneMascara = tel.value; ajudaTel.className = 'ajuda'; ajudaTel.textContent = ''; });
  tel.addEventListener('blur', () => {
    const d = normalizarTelefone(tel.value);
    if (!d) return;
    if (!telefoneValido(d)) { ajudaTel.className = 'ajuda ruim'; ajudaTel.textContent = 'Telefone inválido: precisa de DDD + 9 + 8 números.'; return; }
    if (!f.daCarteira) {
      const meu = carteira().find((l) => l.telefone === d && (l.status === 'ativo' || l.status === 'conflito'));
      if (meu) { ajudaTel.className = 'ajuda alerta'; ajudaTel.textContent = `Este telefone já está na sua carteira (${meu.nome}): a venda vai para esse lead.`; }
    } else if (d !== normalizarTelefone(f.telefoneOriginal || (lead(f.leadId) || {}).telefone)) {
      ajudaTel.className = 'ajuda alerta'; ajudaTel.textContent = 'Telefone diferente do lead: o sistema mantém o do lead. Para trocar, use Corrigir dados na ficha.';
    }
  });
  ligarEndereco(raiz, 'v', f, { gps: () => f.gps || null });
  raiz.querySelector('#form-venda').addEventListener('submit', (e) => { e.preventDefault(); salvarVenda(); });
  if (!f.daCarteira && !f.nome && !f.corrigirSeq) setTimeout(() => { const r = raiz.querySelector('#v-rua'); r && r.focus(); }, 50);
}

async function salvarVenda() {
  const raiz = tela;
  const f = vendaForm;
  const erro = (msg, foco) => {
    raiz.querySelector('#erro-venda').innerHTML = `<div class="banner banner-ruim">${esc(msg)}</div>`;
    if (foco) { const el = raiz.querySelector(foco); el && el.focus(); }
  };
  const dia = raiz.querySelector('#v-dia').value;
  const hr = raiz.querySelector('#v-hora').value;
  if (!/^\d{4}-\d\d-\d\d$/.test(dia)) return erro('Escolha o dia da venda.', '#v-dia');
  if (!/^\d{1,2}:\d\d$/.test(hr)) return erro('Escolha a hora da venda.', '#v-hora');
  const [a, m, d] = dia.split('-').map(Number); const [hh, mm] = hr.split(':').map(Number);
  if (new Date(a, m - 1, d, hh, mm) > new Date(Date.now() + 10 * 60000)) return erro('A data e a hora da venda estão no futuro.', '#v-hora');
  const nome = raiz.querySelector('#v-nome').value.trim();
  if (!nome) return erro('Falta o nome do cliente.', '#v-nome');
  const tel = normalizarTelefone(raiz.querySelector('#v-tel').value);
  if (!telefoneValido(tel)) return erro('Telefone inválido: precisa de DDD + 9 + 8 números.', '#v-tel');
  const email = raiz.querySelector('#v-email').value.trim();
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return erro('E-mail inválido. Corrija ou apague.', '#v-email');
  const cpf = soDigitos(raiz.querySelector('#v-cpf').value);
  if (cpf && !cpfValido(cpf)) return erro('CPF com dígito errado. Corrija ou apague.', '#v-cpf');
  const mat = soDigitos(raiz.querySelector('#v-mat').value);
  if (!cpf && !mat && !f.cpfMascaradoAtual) return erro('Preencha o CPF ou a matrícula (um dos dois) para achar a venda no CTN.', '#v-cpf');
  // Endereço é opcional na venda; se começou a preencher, precisa estar certo.
  const temEnd = !!(String(f.ruaTexto || '').trim() || f.rua || f.livre);
  let end = { campos: null };
  if (temEnd) {
    end = camposEndereco('v', f, { canal: f.canal, gps: f.daCarteira ? null : (f.gps || null) });
    if (end.erro) return erro(end.erro, end.foco);
  }
  const campos = { lead_id: f.leadId, data_venda: dia, hora_venda: hr.padStart(5, '0'), nome, telefone: tel, canal: f.canal || 'Externo (rua)' };
  if (email) campos.email = email.toLowerCase();
  if (cpf) campos.cpf = cpf;
  if (mat) campos.matricula = mat;
  const obs = raiz.querySelector('#v-obs').value.trim();
  if (obs) campos.observacao = obs;
  // Da carteira: endereço só se mudou. Cliente novo: o que tiver (sem endereço, na rua o servidor usa o GPS do envelope).
  if (end.campos && (!f.daCarteira || JSON.stringify(end.campos) !== f.endAntes)) {
    for (const [k, v] of Object.entries(end.campos)) if (v !== '' && v != null) campos[k] = v;
  }
  const gps = f.gps || null;
  if (f.corrigirSeq) {
    await corrigirLeadNovo(f.corrigirSeq, campos, CAMPOS_VENDA_OPCIONAIS);
  } else {
    await registrar('venda', campos, { gps });
  }
  if (end.sub) await lembrarSub(end.sub);
  const id = f.leadId;
  vendaForm = null;
  toast('Venda lançada · aguardando CTN', 'trophy');
  location.replace(`#lead/${encodeURIComponent(id)}`);
}

function abrirCorrecaoVenda(seq) {
  const ev = E.fila.find((x) => x.seq === seq);
  if (!ev) return;
  const l = lead(ev.lead_id);
  vendaForm = {
    ...formVenda(l && (l.status === 'ativo' || l.status === 'conflito') ? l : null),
    leadId: ev.lead_id, corrigirSeq: seq, motivoRecusa: ev._motivo,
    ...estadoDoLead(ev),
    nome: ev.nome || '', telefoneMascara: mascararTelefone(ev.telefone), email: ev.email || '', matricula: ev.matricula || '',
    cpf: ev.cpf ? mascararCpfDigitando(ev.cpf) : '', obs: ev.observacao || '', dataVenda: ev.data_venda, horaVenda: ev.hora_venda, canal: ev.canal || E.canal,
  };
  if (!ev.endereco && !ev.bairro && !ev.cep) Object.assign(vendaForm, { ruaTexto: '', rua: null, livre: false, bairro: '' });
  vendaForm.endAntes = 'corrigir'; // na correção o endereço que estiver no formulário vai inteiro
  irPara(`#venda/${encodeURIComponent(ev.lead_id)}`);
}

// ---------- Rota em segundo plano (APK, contrato 12; nativo.js) ----------
// No navegador comum rotaDisponivel() é false: nada aparece e nada é chamado.
async function ligarRotaSeVendedor() {
  if (DEMO || !E.sessao || ehLider() || !rotaDisponivel()) return;
  await iniciarRota(E.sessao);
  await atualizarRota();
}
async function atualizarRota() {
  if (!rotaDisponivel()) return;
  rotaEstado = await estadoRota();
  pintarRota();
}
function pintarRota() {
  const el = document.getElementById('cartao-rota');
  if (el) el.innerHTML = cartaoRota(rotaEstado);
}
async function acaoRota(fn, texto) {
  const r = await fn();
  if (r && r.ok === false && r.erro) toast(r.erro.mensagem || 'Não deu certo agora', 'alert-triangle');
  else if (texto) toast(texto);
  await atualizarRota();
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
  mais() { folhaMais(); },
  visita(b) { const l = lead(b.dataset.id); l && folhaVisita(l); },
  venda(b) { const l = lead(b.dataset.id); if (!l) return; vendaForm = formVenda(l); irPara(`#venda/${encodeURIComponent(l.lead_id)}`); },
  'venda-nova'() { vendaForm = formVenda(null); irPara('#venda/nova'); },
  'fechar-venda'() { const volta = vendaOrigem || '#dia'; vendaForm = null; irPara(volta); },
  'corrigir-venda'(b) { abrirCorrecaoVenda(Number(b.dataset.seq)); },
  agendar(b) { const l = lead(b.dataset.id); l && folhaAgendar(l); },
  editar(b) { const l = lead(b.dataset.id); l && folhaEditar(l); },
  'rota-ligar'() { return ligarRotaSeVendedor().then(() => toast('Rota ligada', 'route')); },
  'rota-permissoes'() { return acaoRota(pedirPermissoes); },
  'rota-bateria'() { return acaoRota(pedirIgnorarBateria); },
  'rota-config'() { return acaoRota(abrirConfigApp); },
  'rota-enviar'() { return acaoRota(enviarRotaAgora, 'Enviando a rota'); },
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
    const msg = ev.tipo === 'lead_novo' ? `Descartar o lead ${ev.nome || ''}? Ele não vai para o sistema.` : ev.tipo === 'venda' ? `Descartar a venda de ${ev.nome || ''}? Ela não vai para o sistema.` : 'Descartar este item? Ele não vai para o sistema.';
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
    if (await sair()) { await pararRota(); rotaEstado = null; irPara('#entrar'); }
  },
};

document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-acao]');
  if (!b || folhas.contains(b)) return; // folhas tratam os próprios cliques
  const fn = acoes[b.dataset.acao];
  if (fn) { e.preventDefault(); fn(b, e); }
});

document.addEventListener('input', (e) => {
  if (e.target.id === 'v-busca') {
    vendaBusca = e.target.value;
    const lista = document.getElementById('lista-venda');
    if (lista) lista.innerHTML = listaVendaCarteira(vendaBusca);
  }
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
  ligarRotaSeVendedor();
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
  if (DEMO) abrirDemo();

  if (!DEMO) {
    sincronizar('abrir');
    window.addEventListener('online', () => { desenhar(); sincronizar('online'); });
    window.addEventListener('offline', () => desenhar());
    setInterval(() => { if (document.visibilityState === 'visible') sincronizar('intervalo'); }, SYNC_INTERVALO_MS);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { sincronizar('voltou'); checarLembretes(); } });
    setInterval(checarLembretes, 30000);
    checarLembretes();
    ligarRotaSeVendedor();
    setInterval(() => { if (document.visibilityState === 'visible' && document.getElementById('cartao-rota')) atualizarRota(); }, 30000);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') atualizarRota(); });
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('sw.js').catch((e) => console.warn('service worker', e));
      navigator.serviceWorker.addEventListener('message', (e) => { if (e.data && e.data.abrir_lead) irPara(`#lead/${encodeURIComponent(e.data.abrir_lead)}`); });
    }
  }
}

/**
 * Só na demonstração (para conferir telas e tirar prints): ?abrir=mais abre a escolha do +;
 * ?abrir=visita&lead=<id>&passo=meio|falou|resultado|quando|motivo|obs abre a visita passo a passo naquele passo.
 */
function abrirDemo() {
  const q = new URLSearchParams(location.search);
  const abrir = q.get('abrir');
  if (abrir === 'mais') folhaMais();
  if (abrir === 'visita') {
    const l = lead(q.get('lead') || '') || ativos()[0];
    if (!l) return;
    const passo = q.get('passo') || 'meio';
    const ini = { passo };
    if (passo !== 'meio') ini.meio = 'visita';
    if (!['meio', 'falou'].includes(passo)) ini.falou = true;
    if (passo === 'quando') ini.resultado = 'volto';
    if (passo === 'motivo') ini.resultado = 'perdido';
    folhaVisita(l, ini);
  }
}

comecar();
