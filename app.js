// App do vendedor externo: rotas, cliques, formulários, folhas, GPS e lembretes.
// v0.5 (13.4): + abre Anotar lead · Registrar venda; venda da carteira ou de cliente novo; visita passo a passo;
// sem o "Cheguei" (a rota do APK mostra a chegada); cartão do estado da rota dentro do APK (nativo.js).
// Sem build e sem framework: módulos ES carregados direto pelo navegador.
import { ic } from './icones.js';
import {
  E, iniciar, aoMudar, carteira, lead, ativos, pendentes, registrar, sincronizar, entrar, sair, mensagemLogin,
  checarTelefone, lembrarBairro, lembrarCanal, lembrarSub, descartar, corrigirLeadNovo, ehLider, MEIOS, MOTIVOS_PERDA, MOTIVO_OUTRO,
  pedirArmazenamentoPersistente, definirPlataforma, quandoMudarRota, horarioRota, idFinal,
  linkCadastro, montarIndicacao, RELACOES, normTipoVenda, online, ruasDoDia, guardarRuasDoDia,
  quandoConfirmar, dispensarConfirmacoes, RESULTADOS_REG, retornoCompleto, consultasAtivas, consultasDoVendedor, atualizarConsultas, regularizacaoAtiva,
  minhasVendas, marcarDocs,
} from './estado.js';
import { htmlMinhasVendas, mesDe } from './vendas.js';
import { ligarTeclado } from './teclado.js';
import { ligarElastico } from './elastico.js';
import { novaConsulta, dadosPaciente, htmlFolhaConsulta, montarPedidoConsulta, clinicasDe, idadeDe, htmlListaConsultas, htmlAproveitarVisita } from './consultas.js';
import { mensagemErro, chamar } from './api.js';
import {
  memoriaPortas, temPortas, portaPorMatricula, ruaDaMemoria, buscarPortas, buscarCpf, registrarPorta, registrarRua, leadDaPorta, RESULTADOS_PORTA,
  buscarPortasRua, ruaCarregada, cpfVisto,
} from './portas.js';
import {
  UIP, telaPortas, telaPorta, htmlListaPortas, montarMapaPortas, desenharPortasNoMapa, soltarMapaPortas, htmlFolhaBater,
  UIR, telaRuasDia, htmlListaRuasDia, montarMapaRuasDia, desenharRuasDiaNoMapa, soltarMapaRuasDia, REG, htmlTelaCliente,
} from './portas-tela.js';
import { novaRegularizacao, htmlFolhaRegularizar, htmlIdeiaRoteiro, montarEventoRegularizacao, PEDE_FOTO } from './regularizacao.js';
import { reduzirImagem, guardarComprovante, novoComprovanteId, comprovantesNaFila, ligarComprovantes, quandoComprovanteEnviado, enviarComprovantes, SITUACAO, textoSituacao } from './comprovante.js';
import { RET, proximoRetornoVisita, situacaoRetorno, chaveRetorno, avisoRegiao, linkRota, horaH } from './retorno.js';
import { ordemDeVisita, pontosDaRua } from './ordem.js';
import { ruaDoItem, posicaoCasa, carregarRuas } from './ruas.js';
import {
  telaEntrar, telaDia, telaAnotar, telaCarteira, telaLead, telaEu, blocoQuando, proximosDias,
  telaVendaEscolha, telaVenda, listaVendaCarteira, cartaoRota, tabbar,
} from './telas.js';
import {
  rotaDisponivel, iniciarRota, pararRota, estadoRota, pedirPermissoes, pedirIgnorarBateria, abrirConfigApp, enviarRotaAgora,
  abrirLinkExterno, posicaoAtual, notificar,
} from './nativo.js';
import { iniciarLider, desenharLider } from './lider.js';
import { htmlEndereco, ligarEndereco, camposEndereco, estadoDoLead } from './endereco.js';
import { SYNC_INTERVALO_MS, GPS_TIMEOUT_MS, LEMBRETE_ANTES_MIN } from './config.js';
import {
  esc, uuid, isoLocal, data, normalizarTelefone, telefoneValido, mascararTelefone, soDigitos, cpfValido,
  mascararCpfDigitando, hora, iniciais,
} from './util.js';

const DEMO = new URLSearchParams(location.search).get('demo') === '1';
// 18.3: elástico no fim da rolagem dentro do APK (no emulador o WebView não mostrou o efeito do sistema); no Chrome do
// celular vale o efeito do próprio sistema. ?elastico=1 liga e ?elastico=0 desliga (teste).
const ELASTICO_Q = new URLSearchParams(location.search).get('elastico');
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
let vendasUI = { mes: '', voltar: '#dia' }; // 18.2: mês escolhido e de onde veio (Meu dia ou Eu)

// ---------- rotas ----------
function lerRota() {
  const h = decodeURIComponent(location.hash.replace(/^#/, '')) || 'dia';
  const [nome, id] = h.split('/');
  return { nome, id: id || null };
}

function irPara(hash) {
  // Folha aberta ocupa uma entrada do histórico (voltar do Android fecha a folha): quem navega a partir dela
  // troca essa entrada pela tela nova, para o "voltar" seguinte não cair numa entrada vazia.
  if (folhaNoHistorico || voltarPendente) {
    clearTimeout(voltarPendente); voltarPendente = null;
    folhaNoHistorico = false; folhas.innerHTML = '';
    if (location.hash === hash) { history.back(); desenhar(true); } else location.replace(hash);
    return;
  }
  if (location.hash === hash) desenhar(true); else location.hash = hash;
}

function desenhar(trocouTela = false) {
  const antes = rota.nome;
  rota = lerRota();
  if (rota.nome === 'vendas' && antes !== 'vendas') { vendasUI.voltar = antes === 'eu' ? '#eu' : '#dia'; vendasUI.mes = mesDe(); }
  // Sistema do líder: outra sessão, outra casca (lider.js). Mudanças do vendedor não redesenham o líder.
  document.body.classList.toggle('modo-lider', rota.nome === 'lider');
  if (rota.nome === 'lider') {
    if (trocouTela) { desenharLider(tela, rota.id, true); liderUsouTela = false; tentarAtualizarVersao(); }
    return;
  }
  const semSessao = !E.sessao;
  if ((semSessao && rota.nome !== 'entrar') || (rota.nome === 'entrar' && !semSessao && !DEMO)) {
    if (semSessao) { rota = { nome: 'entrar', id: null }; } else { rota = { nome: 'dia', id: null }; }
  }
  // Anotar lead: não redesenha por mudança de estado (perderia o que está sendo digitado).
  if (!trocouTela && rota.nome === 'anotar' && tela.dataset.tela === 'anotar') { atualizarTagFila(); return; }
  if (!trocouTela && rota.nome === 'venda' && rota.id && tela.dataset.tela === 'venda-form') { atualizarTagFila(); return; }
  // v0.6 Ruas perto: mudança de estado só troca a lista e as marcas do mapa (não recria o mapa).
  if (rota.nome !== 'portas') soltarMapaPortas();
  if (!trocouTela && rota.nome === 'portas' && tela.dataset.tela === 'portas' && temPortas() && document.getElementById('mapa-portas')) { atualizarListaPortas(); return; }
  // v0.6 Ruas do dia (14.11 item 6): o mesmo jeito
  if (rota.nome !== 'ruas-dia') soltarMapaRuasDia();
  if (!trocouTela && rota.nome === 'ruas-dia' && tela.dataset.tela === 'ruas-dia' && document.getElementById('mapa-rdia')) { atualizarListaRuasDia(); return; }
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
    case 'anotar': {
      let veioDoRascunho = false;
      if (!form && rascunhos.anotar) { form = { ...formNovo(), ...rascunhos.anotar.form }; veioDoRascunho = true; }
      tela.innerHTML = telaAnotar(form || (form = formNovo())); prepararAnotar();
      if (veioDoRascunho) avisoRascunho('anotar');
      break;
    }
    case 'lead': tela.innerHTML = telaLead(lead(rota.id)); break;
    case 'eu': tela.innerHTML = telaEu(permissaoLembrete()); break;
    case 'vendas': // 18.2: Minhas vendas
      tela.innerHTML = htmlMinhasVendas({
        lista: minhasVendas(), mes: vendasUI.mes || mesDe(), voltar: vendasUI.voltar,
        servidorSemDocs: !E.demo && E.vendasServidor === null && E.fila.some((ev) => ev.tipo === 'venda_docs'),
        rodape: E.demo ? '<div class="sub" style="text-align:center;margin-top:18px">Demonstração · dados fictícios</div>' : '', tabbar: tabbar('vendas'),
      });
      break;
    case 'venda': {
      // #venda = escolha (cliente novo ou da carteira); #venda/nova = cliente novo; #venda/<lead_id> = da carteira
      if (rota.id) {
        const l = rota.id === 'nova' ? null : lead(rota.id);
        if (rota.id !== 'nova' && !(l && (l.status === 'ativo' || l.status === 'conflito')) && !(vendaForm && vendaForm.corrigirSeq)) {
          rota = { nome: 'venda', id: null }; tela.innerHTML = telaVendaEscolha(vendaBusca); break;
        }
        let veioDoRascunho = false;
        const rv = rascunhos.venda && rascunhos.venda.form;
        if (!vendaForm && rv && !rv.corrigirSeq && (rv.leadId === rota.id || (rota.id === 'nova' && !rv.daCarteira))) { vendaForm = { ...formVenda(l), ...rv, gpsPedido: false }; veioDoRascunho = true; }
        if (!vendaForm || (vendaForm.leadId !== rota.id && !(rota.id === 'nova' && !vendaForm.daCarteira))) vendaForm = formVenda(l);
        tela.innerHTML = telaVenda(vendaForm); prepararVenda();
        if (veioDoRascunho) avisoRascunho('venda');
      } else tela.innerHTML = telaVendaEscolha(vendaBusca);
      break;
    }
    case 'portas':
      tela.innerHTML = telaPortas();
      if (temPortas()) montarMapaPortas(abrirFichaPorta);
      else if (DEMO && !UIP.etapa && !UIP.erro) setTimeout(buscarPortasAgora, 0);
      break;
    case 'ruas-dia':
      tela.innerHTML = telaRuasDia();
      if (document.getElementById('mapa-rdia')) montarMapaRuasDia(abrirFichaPorta);
      setTimeout(carregarRuasDiaAgora, 0);
      break;
    case 'porta':
      tela.innerHTML = telaPorta(rota.id);
      if (DEMO && !temPortas() && !UIP.etapa) setTimeout(buscarPortasAgora, 0);
      break;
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
  // I8: sessão vencida. Sem sinal não adianta pedir a senha: o app segue anotando na fila e pede quando houver rede.
  if (E.precisaSenha && E.sessao && !E.demo && navigator.onLine && !senhaAdiada && !folhas.children.length) abrirFolhaSenha();
  pintarAvisoSenha();
  if (rota.nome === 'dia') pintarRascunhos();
  if (trocouTela) tentarAtualizarVersao();
}

// Faixa fixa no topo quando a sessão venceu (a fila continua funcionando).
let senhaAdiada = false;
function pintarAvisoSenha() {
  let el = document.getElementById('aviso-senha');
  const mostrar = E.precisaSenha && E.sessao && !E.demo && rota.nome !== 'lider' && rota.nome !== 'entrar';
  if (!mostrar) { el && el.remove(); return; }
  if (!el) { el = document.createElement('div'); el.id = 'aviso-senha'; el.setAttribute('role', 'status'); document.body.appendChild(el); }
  el.innerHTML = `${ic('key')}<span class="flex1">${navigator.onLine ? 'Sessão expirada: digite a senha para enviar a fila.' : 'Sessão expirada. Você pode continuar registrando: fica guardado e é enviado quando houver sinal.'}</span>${navigator.onLine ? '<button type="button" data-acao="digitar-senha">Senha</button>' : ''}`;
}

function atualizarTagFila() {
  const t = document.getElementById('tag-fila');
  if (!t) return;
  const n = pendentes().length;
  t.innerHTML = n ? `<span class="tag t-m tag-topo">${ic('clock')} ${n} na fila</span>` : (!navigator.onLine ? `<span class="tag t-n tag-topo">${ic('wifi-off')} sem sinal</span>` : '');
}

window.addEventListener('hashchange', (e) => {
  clearTimeout(voltarPendente); voltarPendente = null;
  folhaNoHistorico = false;
  const novo = lerRota();
  if (novo.nome !== 'anotar' && novo.nome !== 'venda') { form = null; gpsForm = null; }
  if (novo.nome !== 'venda') { vendaForm = null; vendaBusca = ''; vendaOrigem = ''; }
  else if (!vendaOrigem) {
    const antes = String(e.oldURL || '').split('#')[1] || 'dia';
    vendaOrigem = antes.startsWith('venda') ? '#dia' : `#${antes}`;
  }
  fecharFolha(true);
  desenhar(true);
  // 14.6: venda salva (ou visita perdida com contato) muda de tela: a pergunta "Indica alguém?" abre na tela nova.
  if (indicacaoDepois) { const x = indicacaoDepois; indicacaoDepois = null; setTimeout(() => folhaIndicacao(x), 0); }
});

// Voltar do Android (gesto ou botão) com folha aberta: fecha a folha e fica na mesma tela.
window.addEventListener('popstate', () => {
  if (folhaNoHistorico) { folhaNoHistorico = false; folhas.innerHTML = ''; tentarAtualizarVersao(); }
});

// I2/M15: o servidor juntou o lead anotado com um lead que já existia: a ficha aberta passa para o lead final.
window.addEventListener('cdt-lead-trocado', (e) => {
  const trocas = e.detail || {};
  if (vendaForm && trocas[vendaForm.leadId]) vendaForm.leadId = trocas[vendaForm.leadId];
  if ((rota.nome === 'lead' || rota.nome === 'venda') && rota.id && trocas[rota.id]) location.replace(`#${rota.nome}/${encodeURIComponent(trocas[rota.id])}`);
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
let folhaNoHistorico = false; // a folha aberta tem uma entrada própria no histórico
let voltarPendente = null;
function abrirFolha(id, html, aoAbrir) {
  folhas.innerHTML = ''; // troca de folha: reaproveita a entrada do histórico
  clearTimeout(voltarPendente); voltarPendente = null;
  if (!folhaNoHistorico) { history.pushState({ folha: id }, ''); folhaNoHistorico = true; }
  const fundo = document.createElement('div');
  fundo.className = 'fundo-folha';
  fundo.innerHTML = `<div class="folha" role="dialog" aria-modal="true" id="${id}"><div class="puxador" aria-hidden="true"></div>${html}</div>`;
  fundo.addEventListener('click', (e) => { if (e.target === fundo) { if (id === 'folha-senha') senhaAdiada = true; fecharFolha(); } });
  folhas.appendChild(fundo);
  aoAbrir && aoAbrir(fundo.firstElementChild);
  const primeiro = fundo.querySelector('input,textarea,button');
  primeiro && primeiro.focus({ preventScroll: true });
}
/** manterHistorico = a entrada da folha já saiu (voltar do Android ou troca de tela). */
function fecharFolha(manterHistorico = false) {
  folhas.innerHTML = '';
  if (!manterHistorico && folhaNoHistorico) {
    folhaNoHistorico = false;
    // Adia um instante: se logo em seguida houver irPara(), ele troca a entrada em vez de voltar.
    clearTimeout(voltarPendente);
    voltarPendente = setTimeout(() => { voltarPendente = null; history.back(); }, 0);
  }
  setTimeout(tentarAtualizarVersao, 50);
}

const segBool = (acao, sim = 'Sim', nao = 'Não') => `<div class="seg" role="group">${[[true, sim], [false, nao]].map(([v, t]) => `<button type="button" data-acao="${acao}" data-v="${v}" aria-pressed="false">${t}</button>`).join('')}</div>`;
function marcar(grupo, botao) {
  grupo.querySelectorAll('[aria-pressed]').forEach((b) => b.setAttribute('aria-pressed', String(b === botao)));
}

// ---------- + : Anotar lead · Registrar venda (13.4) ----------
function folhaMais() {
  abrirFolha('folha-mais', `<h2>O que você quer fazer?</h2>
<div class="sub">${ehLider() ? 'Na sua carteira de líder' : 'Escolha uma opção'}</div>
<button type="button" class="opcao-grande" data-acao="m-anotar" style="margin-top:14px"><span class="og-ic og-verde">${ic('user-plus')}</span><span class="flex1"><b>Adicionar lead</b><span>Cliente interessado para contato posterior</span></span>${ic('chevron-right')}</button>
<button type="button" class="opcao-grande" data-acao="m-venda"><span class="og-ic og-lime">${ic('trophy')}</span><span class="flex1"><b>Registrar venda</b><span>Da sua carteira ou cliente novo</span></span>${ic('chevron-right')}</button>
${consultasAtivas() || consultasDoVendedor().length ? `<button type="button" class="opcao-grande" data-acao="m-consultas"><span class="og-ic og-azul">${ic('stethoscope')}</span><span class="flex1"><b>Consultas</b><span>Pedidos de consulta e a situação de cada um</span></span>${ic('chevron-right')}</button>` : ''}`, (f) => {
    f.addEventListener('click', (e) => {
      const b = e.target.closest('[data-acao]'); if (!b) return;
      if (b.dataset.acao === 'm-anotar') { fecharFolha(); irPara('#anotar'); }
      if (b.dataset.acao === 'm-venda') { fecharFolha(); irPara('#venda'); }
      if (b.dataset.acao === 'm-consultas') folhaConsultas();
    });
  });
}

// ---------- Registrar visita passo a passo (13.4) ----------
// Uma pergunta por tela; tocar na resposta já avança. Envia os mesmos eventos de antes:
// contato (meio, falou, obs) + conforme o desfecho: agendar · desfecho perdido · desfecho nao_achei · (venda = formulário de venda).
const RESULTADOS = {
  venda: ['trophy', 'Venda', 'Abre o formulário da venda já preenchido'],
  volto: ['calendar', 'Retorno agendado', 'Registrar data e horário do retorno'],
  pensando: ['clock', 'Em negociação', 'Cliente vai decidir; o lead segue na carteira'],
  perdido: ['circle-x', 'Perdido', 'Selecionar o motivo oficial'],
  naoachei: ['map-pin-off', 'Endereço não localizado', 'Endereço inexistente ou o cliente não reside no local: o lead é encerrado'],
  tentativa: ['phone', 'Sem contato', 'Sem atendimento: o lead segue na carteira'],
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
      h = `<h2 class="pergunta">Tipo de contato</h2>${Object.entries(MEIOS).map(([k, v]) => opcao('v-meio', k, ICONE_MEIO[k], v, '', st.meio === k)).join('')}`;
    } else if (st.passo === 'falou') {
      h = `<h2 class="pergunta">Houve contato com o cliente?</h2>${opcao('v-falou', 'sim', 'user-check', 'Sim', 'Falou com o cliente', st.falou === true)}${opcao('v-falou', 'nao', 'user', 'Não', st.meio === 'visita' ? 'Sem atendimento no endereço' : 'Cliente não atendeu ou não respondeu', st.falou === false)}`;
    } else if (st.passo === 'resultado') {
      h = `<h2 class="pergunta">Resultado</h2>${resultados().map((k) => opcao('v-res', k, RESULTADOS[k][0], RESULTADOS[k][1], RESULTADOS[k][2], st.resultado === k)).join('')}`;
    } else if (st.passo === 'quando') {
      h = `<h2 class="pergunta">Data do retorno</h2>${blocoQuando('vv', { dia: st.q.dia, tipo: st.q.tipo })}<div id="f-erro" role="alert"></div>
<button type="button" class="btn b-dark" style="margin-top:14px" data-acao="v-quando-ok">Continuar ${ic('chevron-right')}</button>`;
    } else if (st.passo === 'motivo') {
      h = `<h2 class="pergunta">Motivo da perda</h2><div class="opcoes" id="g-motivo">${MOTIVOS_PERDA.map((m) => `<button type="button" data-acao="v-motivo" data-v="${esc(m)}" aria-pressed="${st.motivo === m}">${esc(m)}</button>`).join('')}</div>
<div id="caixa-outro" ${st.motivo === MOTIVO_OUTRO ? '' : 'hidden'}><label class="lbl" for="v-outro" style="display:block">Descreva o motivo</label><div class="inp"><textarea id="v-outro" rows="2">${esc(st.motivoTexto)}</textarea></div>
<div id="f-erro" role="alert"></div><button type="button" class="btn b-dark" style="margin-top:12px" data-acao="v-outro-ok">Continuar ${ic('chevron-right')}</button></div>`;
    } else {
      const resumo = [MEIOS[st.meio], st.falou ? 'com contato' : 'sem contato', RESULTADOS[st.resultado][1]];
      if (st.resultado === 'volto' && st.q.voltar_em) resumo.push(`volta ${hora(data(st.q.voltar_em))} · ${data(st.q.voltar_em).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })}`);
      if (st.resultado === 'perdido') resumo.push(st.motivo === MOTIVO_OUTRO ? st.motivoTexto : st.motivo);
      h = `<h2 class="pergunta">Observação</h2>
<div class="chips" style="margin-top:4px">${resumo.map((x) => `<span class="tag t-n" style="margin:0 6px 6px 0;padding:6px 10px;font-size:12.5px">${esc(x)}</span>`).join('')}</div>
<div class="inp" style="margin-top:6px"><label class="sr" for="v-obs-visita">Observação (opcional)</label><textarea id="v-obs-visita" rows="3" placeholder="Opcional. Ex.: pediu para voltar com a esposa">${esc(st.obs)}</textarea></div>
${st.resultado === 'naoachei' ? '<div class="banner banner-alerta">O lead sai da sua carteira (encerrado).</div>' : ''}
<button type="button" class="btn b-lime" style="margin-top:14px" data-acao="v-salvar">${ic('check')} Salvar</button>`;
    }
    return topo + h;
  };

  // M1: depois de trocar de passo, ignora toques por 350 ms ("Sim" e "Venda" ficam no mesmo lugar da tela).
  let trocouEm = 0;
  const ir = (passo) => { pilha.push(st.passo); st.passo = passo; trocouEm = Date.now(); pintar(); };
  let raiz = null;
  const pintar = () => {
    const c = raiz.querySelector('#visita-corpo');
    c.innerHTML = corpo();
    const foco = c.querySelector('[aria-pressed="true"], textarea, .opcao-grande, button.btn');
    foco && foco.focus({ preventScroll: true });
  };

  // Para "Retorno agendado": o mesmo seletor de dia + horário + tipo do Marcar retorno.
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

  // M2: grava primeiro e só depois fecha; se o celular não deixar gravar, a folha fica aberta com o erro.
  let salvando = false;
  const salvar = async (botao) => {
    if (salvando) return;
    salvando = true; if (botao) botao.disabled = true;
    const obsUser = (raiz.querySelector('#v-obs-visita')?.value || '').trim();
    const obs = [st.resultado === 'pensando' ? 'Em negociação' : '', obsUser].filter(Boolean).join(' · ');
    const campos = { lead_id: l.lead_id, meio: st.meio, falou: !!st.falou };
    if (obs) campos.obs = obs;
    try {
      await registrar('contato', campos, { gps: st.meio === 'visita' ? st.gps : null });
      if (st.resultado === 'volto') await registrar('agendar', { lead_id: l.lead_id, voltar_em: st.q.voltar_em, voltar_tipo: st.q.voltar_tipo });
      else if (st.resultado === 'perdido') {
        const d = { lead_id: l.lead_id, desfecho: 'perdido', motivo_perda: st.motivo };
        if (st.motivo === MOTIVO_OUTRO) d.motivo_texto = st.motivoTexto;
        await registrar('desfecho', d);
      } else if (st.resultado === 'naoachei') await registrar('desfecho', { lead_id: l.lead_id, desfecho: 'nao_achei' });
    } catch (err) {
      console.error(err);
      salvando = false; if (botao) botao.disabled = false;
      const c = raiz.querySelector('#visita-corpo');
      c && c.insertAdjacentHTML('beforeend', '<div class="banner banner-ruim">Não foi possível gravar no celular. Tente novamente; se continuar, feche e abra o app.</div>');
      return;
    }
    // 14.6: visita com contato → "Indica alguém?" (pode pular). A folha da indicação ocupa o lugar da folha da visita.
    const indicar = st.meio === 'visita' && st.falou === true;
    if (st.resultado === 'volto') {
      if (indicar) folhaIndicacao(l); else fecharFolha();
      pedirPermissaoLembrete();
      toast(`Registrado · volta ${hora(data(st.q.voltar_em))}`);
    } else if (st.resultado === 'perdido') {
      toast('Registrado · lead perdido');
      if (indicar) indicacaoDepois = l;
      irPara('#carteira');
    } else if (st.resultado === 'naoachei') {
      toast('Registrado · lead encerrado');
      irPara('#carteira');
    } else if (indicar) { folhaIndicacao(l); toast('Visita registrada'); }
    else { fecharFolha(); toast(st.meio === 'visita' ? 'Visita registrada' : 'Contato registrado'); }
  };

  abrirFolha('folha-visita', '<div id="visita-corpo"></div>', (f) => {
    raiz = f;
    pintar();
    f.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-acao]'); if (!b) return;
      const a = b.dataset.acao; const v = b.dataset.v;
      if (a !== 'v-fechar' && a !== 'v-voltar' && Date.now() - trocouEm < 350) return; // toque duplo
      if (a === 'vv-dia' || a === 'vv-tipo') return quandoClique(b);
      if (a === 'v-fechar') return fecharFolha();
      if (a === 'v-voltar') { st.passo = pilha.pop() || 'meio'; return pintar(); }
      if (a === 'v-meio') { st.meio = v; return ir('falou'); }
      if (a === 'v-falou') { const novo = v === 'sim'; if (st.falou !== novo) st.resultado = null; st.falou = novo; return ir('resultado'); }
      if (a === 'v-res') {
        st.resultado = v;
        if (v === 'venda') {
          // A visita fica registrada (falou) e o formulário da venda abre já preenchido.
          if (salvando) return;
          salvando = true;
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
      if (a === 'v-salvar') return salvar(b);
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
      // 15.7: reagendar zera a confirmação da ida
      for (const k of Object.keys(RET.confirmados)) if (k.startsWith(`${l.lead_id}|`)) delete RET.confirmados[k];
      guardarRet();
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
  abrirFolha('folha-senha', `<h2>Digite a senha novamente</h2>
<div class="sub">Sua sessão expirou. Nenhum registro foi perdido${pendentes().length ? ` (${pendentes().length} na fila)` : ''}.</div>
<form id="form-senha" novalidate><label class="lbl" for="s-senha" style="display:block">Senha de ${esc(v.chave || '')}</label>
<div class="inp grande"><input id="s-senha" type="password" autocapitalize="none" autocorrect="off" spellcheck="false" autocomplete="current-password" minlength="4"></div>
<div id="f-erro" role="alert"></div>
<button type="submit" class="btn b-lime" style="margin-top:14px">${ic('key')} Entrar</button>
<button type="button" class="btn b-out" style="margin-top:8px" data-acao="senha-depois">Agora não (continuar anotando)</button></form>`, (f) => {
    f.querySelector('[data-acao="senha-depois"]').addEventListener('click', () => { senhaAdiada = true; fecharFolha(); pintarAvisoSenha(); });
    f.querySelector('#form-senha').addEventListener('submit', async (e) => {
      e.preventDefault();
      const botao = f.querySelector('button[type=submit]');
      if (botao.disabled) return;
      const senha = f.querySelector('#s-senha').value;
      if (senha.length < 4) { f.querySelector('#f-erro').innerHTML = '<div class="ajuda ruim">A senha tem 4 letras ou números, ou mais.</div>'; return; }
      botao.disabled = true;
      const r = await entrar(v.chave, senha);
      botao.disabled = false;
      if (!r.ok) { f.querySelector('#f-erro').innerHTML = `<div class="banner banner-ruim">${esc(mensagemLogin(r))}</div>`; return; }
      senhaAdiada = false;
      fecharFolha();
      pintarAvisoSenha();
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
      ajuda.textContent = 'Telefone inválido: precisa de DDD + 9 + 8 números (celular; fixo não é aceito).';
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

  raiz.querySelector('#form-lead').addEventListener('submit', (e) => { e.preventDefault(); travado(salvarLead); });
  if (!tel.value) setTimeout(() => tel.focus(), 50);
}

let salvandoForm = false; // I1: trava de toque duplo do Salvar (Anotar) e do Lançar venda
async function travado(fn) {
  if (salvandoForm) return;
  salvandoForm = true;
  const botoes = document.querySelectorAll('button[type=submit]');
  botoes.forEach((b) => { b.disabled = true; });
  try { await fn(); } finally { salvandoForm = false; botoes.forEach((b) => { b.disabled = false; }); }
}

async function salvarLead() {
  const raiz = tela;
  const st = form;
  const erro = (msg, foco) => {
    raiz.querySelector('#erro-lead').innerHTML = `<div class="banner banner-ruim">${esc(msg)}</div>`;
    if (foco) { const el = raiz.querySelector(foco); el && el.focus(); }
  };
  const tel = normalizarTelefone(raiz.querySelector('#f-tel').value);
  if (!telefoneValido(tel)) return erro('Telefone inválido: precisa de DDD + 9 + 8 números (celular; fixo não é aceito).', '#f-tel');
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
  await apagarRascunho('anotar');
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

/** Formulário da venda: vazio (cliente novo) ou preenchido com o lead da carteira (nome, telefone, endereço, CPF já registrado). */
function formVenda(l) {
  const agora = new Date();
  const f = {
    leadId: l ? l.lead_id : uuid(), daCarteira: !!l, dataVenda: diaISO(agora), horaVenda: hora(agora), hoje: diaISO(agora),
    nome: '', telefoneMascara: '', email: '', cpf: '', matricula: '', obs: '', canal: E.canal, tipoVenda: 'nova',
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
    else { aj.className = 'ajuda'; aj.textContent = f.cpfMascaradoAtual ? `CPF já registrado (${f.cpfMascaradoAtual}): só preencha se for outro.` : 'Precisa do CPF ou da matrícula (um dos dois) para achar no CTN.'; }
  });
  tel.addEventListener('input', () => { tel.value = mascararTelefone(tel.value); f.telefoneMascara = tel.value; ajudaTel.className = 'ajuda'; ajudaTel.textContent = ''; });
  tel.addEventListener('blur', () => {
    const d = normalizarTelefone(tel.value);
    if (!d) return;
    if (!telefoneValido(d)) { ajudaTel.className = 'ajuda ruim'; ajudaTel.textContent = 'Telefone inválido: precisa de DDD + 9 + 8 números (celular; fixo não é aceito).'; return; }
    if (!f.daCarteira) {
      const meu = carteira().find((l) => l.telefone === d && (l.status === 'ativo' || l.status === 'conflito'));
      if (meu) { ajudaTel.className = 'ajuda alerta'; ajudaTel.textContent = `Este telefone já está na sua carteira (${meu.nome}): a venda vai para esse lead.`; }
    } else if (d !== normalizarTelefone(f.telefoneOriginal || (lead(f.leadId) || {}).telefone)) {
      ajudaTel.className = 'ajuda alerta'; ajudaTel.textContent = 'Telefone diferente do lead: o sistema mantém o do lead. Para trocar, use Corrigir dados na ficha.';
    }
  });
  ligarEndereco(raiz, 'v', f, { gps: () => f.gps || null });
  raiz.querySelector('#form-venda').addEventListener('submit', (e) => { e.preventDefault(); travado(salvarVenda); });
  if (!f.daCarteira && !f.nome && !f.corrigirSeq) setTimeout(() => { const r = raiz.querySelector('#v-nome'); r && r.focus(); }, 50);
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
  if (!telefoneValido(tel)) return erro('Telefone inválido: precisa de DDD + 9 + 8 números (celular; fixo não é aceito).', '#v-tel');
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
  const campos = { lead_id: f.leadId, data_venda: dia, hora_venda: hr.padStart(5, '0'), nome, telefone: tel, canal: f.canal || 'Externo (rua)', tipo_venda: normTipoVenda(f.tipoVenda) };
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
  const id = idFinal(f.leadId);
  const corrigiu = !!f.corrigirSeq;
  vendaForm = null;
  await apagarRascunho('venda');
  toast('Venda lançada · aguardando CTN', 'trophy');
  // 14.6: depois da venda, "Indica alguém?" (abre na ficha do lead, pode pular). Correção de venda recusada não pergunta.
  if (!corrigiu) indicacaoDepois = lead(id) || { lead_id: id, nome, canal: campos.canal };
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
    tipoVenda: normTipoVenda(ev.tipo_venda),
  };
  if (!ev.endereco && !ev.bairro && !ev.cep) Object.assign(vendaForm, { ruaTexto: '', rua: null, livre: false, bairro: '' });
  vendaForm.endAntes = 'corrigir'; // na correção o endereço que estiver no formulário vai inteiro
  irPara(`#venda/${encodeURIComponent(ev.lead_id)}`);
}

// ---------- Rota em segundo plano (APK, contrato 12; nativo.js) ----------
// No navegador comum rotaDisponivel() é false: nada aparece e nada é chamado.
async function ligarRotaSeVendedor() {
  if (DEMO || !rotaDisponivel()) return;
  if (!E.sessao || ehLider()) return ligarRotaLider();
  // A sessão leva o token e, se o servidor mandou, inicio/fim/dias_sem_rota (login e sync).
  await iniciarRota(E.sessao);
  await atualizarRota();
}
/**
 * 0.8.6 (21): líder que vende também envia a rota (o servidor aceita com ROTA_LIDER = sim; só a gestão vê).
 * Usa a sessão do sistema do líder guardada NESTE aparelho: quem entrou só para ajudar no celular de um vendedor não a tem.
 */
async function ligarRotaLider() {
  const sl = await E.db.get('sessao_lider');
  if (!sl || !sl.token || !sl.lider || !sl.lider.vende) return;
  let hor = (await E.db.get('rota_lider')) || {};
  const r = await chamar('sync', { token: sl.token, eventos: [] }); // só leitura: horário e feriados de agora
  if (r && r.ok) { hor = horarioRota(r); await E.db.set('rota_lider', hor); }
  const agora = await E.db.get('sessao_lider');
  if (!agora || agora.token !== sl.token) return; // saiu ou trocou de conta enquanto a rede respondia
  await iniciarRota({ token: sl.token, vendedor: { chave: String(sl.lider.chave || '').toUpperCase() }, ...hor });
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
  if (r && r.ok === false && r.erro) toast(r.erro.mensagem || 'Não foi possível concluir agora', 'alert-triangle');
  else if (texto) toast(texto);
  await atualizarRota();
}

// ---------- v0.6: Ruas perto e portas do CTN (14.2 a 14.4) ----------
let gpsPortas = null; // última posição usada nas portas (vai no envelope gps da batida)
function abrirFichaPorta(m) { irPara(`#porta/${encodeURIComponent(m)}`); }
function atualizarListaPortas() {
  if (rota.nome === 'ruas-dia') { atualizarListaRuasDia(); return; }
  const el = document.getElementById('portas-lista');
  if (!el) { desenhar(true); return; }
  const rol = window.scrollY;
  el.innerHTML = htmlListaPortas();
  desenharPortasNoMapa();
  window.scrollTo(0, rol);
}
function atualizarListaRuasDia() {
  const el = document.getElementById('rdia-lista');
  if (!el) { desenhar(true); return; }
  const rol = window.scrollY;
  el.innerHTML = htmlListaRuasDia();
  desenharRuasDiaNoMapa();
  window.scrollTo(0, rol);
}
/** Ruas do dia: busca as casas de cada rua mandada hoje (uma vez por rua; o servidor confere que a rua é do vendedor). */
let demoRuasDiaPedidas = false;
async function carregarRuasDiaAgora({ forcar = false } = {}) {
  if (DEMO && !demoRuasDiaPedidas) {
    demoRuasDiaPedidas = true;
    const md = await import('./mapeamento-demo.js');
    await guardarRuasDoDia(await md.ruasDoDiaDemo(String(E.sessao?.vendedor?.chave || 'TG99')));
    if (rota.nome === 'ruas-dia') { desenhar(true); return; }
  }
  calcularOrdem(forcar);
  const faltam = ruasDoDia().map((x) => Number(x.r)).filter((r) => forcar || (!ruaCarregada(r) && !UIR.pedidas.has(r)));
  if (!faltam.length) return;
  UIR.etapa = 'casas'; UIR.erro = '';
  for (const r of faltam) {
    UIR.pedidas.add(r);
    const resp = await buscarPortasRua(r);
    if (!resp || !resp.ok) { UIR.erro = mensagemErro(resp) || 'Não foi possível buscar as residências agora. Toque em atualizar.'; UIR.pedidas.delete(r); }
  }
  UIR.etapa = '';
  if (rota.nome === 'ruas-dia') atualizarListaRuasDia();
}
/** 15.3: ordem de visita das ruas do dia pelo menor caminho a partir da posição (vizinho mais próximo; cálculo no app). */
let ordemChave = '';
async function calcularOrdem(forcar = false) {
  const lista = ruasDoDia();
  if (!lista.length) { UIR.ordem = null; ordemChave = ''; return; }
  const chave = lista.map((x) => x.r).join(',');
  if (!forcar && UIR.ordem && chave === ordemChave) return;
  ordemChave = chave;
  const idx = await carregarRuas();
  const pos = DEMO ? (await import('./demo.js')).CENTRO_DEMO : ((await posicaoAtual({ maxIdadeMs: 10 * 60000 })) || gpsPortas || null);
  const ruas = lista.map((x) => ({ r: x.r, pts: idx ? pontosDaRua(idx, x.r) : [] }));
  const ok = pos && pos.lat != null;
  UIR.ordem = { origem: ok ? 'posicao' : 'lider', lista: ordemDeVisita(ok ? pos : null, ruas), centro: ok ? { lat: Number(pos.lat), lng: Number(pos.lng) } : null };
  if (rota.nome === 'ruas-dia') atualizarListaRuasDia();
}
async function atualizarRuasDia() {
  if (UIR.etapa) return;
  UIR.etapa = 'sync'; UIR.erro = '';
  if (!DEMO && online()) await sincronizar('ruas-dia'); // o sync traz o ruas_do_dia de agora
  UIR.etapa = '';
  UIR.pedidas.clear();
  await carregarRuasDiaAgora({ forcar: true });
  if (rota.nome === 'ruas-dia') desenhar(true);
}
/** GPS para as portas: demonstração = ponto fixo; APK = ponto do serviço de rota (ou nativo); navegador = geolocation. */
async function posicaoPortas() {
  if (DEMO) return (await import('./demo.js')).CENTRO_DEMO;
  return (await posicaoAtual()) || pegarGPS(10000);
}
async function buscarPortasAgora() {
  if (UIP.etapa) return;
  UIP.erro = ''; UIP.etapa = 'gps';
  if (rota.nome === 'portas' || rota.nome === 'porta') desenhar(true);
  const g = await posicaoPortas();
  if (!g) {
    UIP.etapa = ''; UIP.erro = 'GPS indisponível. Ative a localização do celular (local exato) e tente novamente.';
    if (rota.nome === 'portas' || rota.nome === 'porta') desenhar(true);
    return;
  }
  gpsPortas = g;
  UIP.etapa = 'portas';
  if (rota.nome === 'portas') desenhar(true);
  const r = await buscarPortas(g);
  UIP.etapa = '';
  if (!r || !r.ok) UIP.erro = mensagemErro(r) || 'Não foi possível buscar as residências agora. Tente novamente.';
  else { UIP.abertas.clear(); UIP.abriuPrimeira = false; }
  if (rota.nome === 'portas' || rota.nome === 'porta') desenhar(true); else desenhar(false);
  if (DEMO && r && r.ok) abrirDemoPortas();
}
/** GPS em segundo plano enquanto a folha está aberta (a batida não espera o GPS). */
function renovarGpsPortas() { if (!DEMO) posicaoPortas().then((g) => { if (g) gpsPortas = g; }); }

/** Bater porta: 1 toque grava (Conversou abre o lead). alvo = {p} (porta do CTN) ou {fora:{r,cep,numero,rua,bairro,lat,lng}}. */
function folhaBater(alvo) {
  const { p, fora } = alvo;
  const titulo = p ? `Nº ${p.num || 's/n'} · ${p.n || ''}` : `${fora.rua}, ${fora.numero}`;
  const sub = p ? (p.rua || (ruaDaMemoria(p.r) || {}).rua || '') : 'fora da lista do CTN';
  renovarGpsPortas();
  abrirFolha('folha-bater', htmlFolhaBater(titulo, sub), (f) => {
    let gravando = false;
    f.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-acao="pt-res"]'); if (!b || gravando) return;
      const res = b.dataset.v;
      if (res === 'conversou') return folhaConversou(alvo);
      gravando = true;
      const dados = p ? { r: p.r, cep: p.cep, numero: p.num, m: p.m, resultado: res } : { r: fora.r, cep: fora.cep, numero: fora.numero, resultado: res };
      const ev = await registrarPorta(dados, { gps: gpsPortas && gpsPortas.lat != null ? { lat: gpsPortas.lat, lng: gpsPortas.lng, precisao_m: gpsPortas.precisao_m ?? null } : null });
      gravando = false;
      if (ev.erro) { toast(ev.erro, 'alert-triangle'); return; }
      toast(`Visita registrada · ${RESULTADOS_PORTA[res][0]}`, 'door');
      desenhar(false);
      // 16.1: filiado com quem se falou → "Quer aproveitar a visita?" (consulta, indicação; regularizar só em atraso)
      if (p && p.st === 'filiado' && FALOU.has(res)) folhaAproveitar(p); else fecharFolha();
    });
  });
}
/** 16.1: resultados da visita em que houve conversa com alguém da residência. */
const FALOU = new Set(['sem_interesse', 'ja_filiado']);
function folhaAproveitar(p) {
  abrirFolha('folha-aproveitar', htmlAproveitarVisita(p, { regularizar: !!(p.atraso && regularizacaoAtiva()) }), (f) => {
    if (!consultasAtivas()) { const b = f.querySelector('[data-acao="av-consulta"]'); b && b.remove(); }
    f.addEventListener('click', (e) => {
      const b = e.target.closest('[data-acao]'); if (!b) return;
      const a = b.dataset.acao;
      if (a === 'av-nao') fecharFolha();
      if (a === 'av-consulta') folhaConsulta(p);
      if (a === 'av-indicacao') folhaIndicacao(indicanteDaPorta(p));
      if (a === 'av-regularizar') folhaRegularizar(p);
    });
  });
}

// ---------- v0.8 (16.2): Marcar consulta ----------
const unidadeDoVendedor = () => (E.sessao && E.sessao.vendedor && E.sessao.vendedor.unidade) || '';
function folhaConsulta(p) {
  const unidadeVendedor = unidadeDoVendedor();
  const { lista } = clinicasDe(E.cfg, p.u, unidadeVendedor);
  const st = novaConsulta(p, { cpfCompleto: cpfVisto(p.m), clinicas: lista });
  const consulta_id = { v: '' }; // o mesmo id se o vendedor tocar duas vezes
  const pintar = (f, topo = false) => { f.querySelector('#cs-corpo').innerHTML = htmlFolhaConsulta(p, E.cfg, st, { unidadeVendedor, cpfCtn: p.cpf_m || '' }); if (topo) f.scrollTop = 0; };
  abrirFolha('folha-consulta', '<div id="cs-corpo"></div>', (f) => {
    pintar(f);
    let gravando = false;
    f.addEventListener('input', (e) => {
      const t = e.target;
      if (t.id === 'cs-nome') st.nome = t.value;
      if (t.id === 'cs-tel') { t.value = mascararTelefone(t.value); st.telefone = t.value; }
      if (t.id === 'cs-email') st.email = t.value;
      if (t.id === 'cs-cpf') { t.value = mascararCpfDigitando(t.value); st.cpf = t.value; }
      if (t.id === 'cs-esp-outra') st.especialidade_outra = t.value;
      if (t.id === 'cs-obs') st.observacao = t.value;
      if (t.id === 'cs-nasc') { st.nascimento = t.value; const a = idadeDe(t.value); const el = f.querySelector('#cs-idade'); if (el) el.textContent = a != null && a >= 0 && a <= 120 ? `· ${a} ${a === 1 ? 'ano' : 'anos'}` : ''; }
    });
    f.addEventListener('change', (e) => { if (e.target.id === 'cs-esp') { st.especialidade = e.target.value; pintar(f); const o = f.querySelector('#cs-esp-outra'); o && o.focus(); } });
    f.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-acao]'); if (!b || b.disabled) return;
      const a = b.dataset.acao;
      if (a === 'cs-pac') { if (st.paciente_tipo !== b.dataset.v) { st.paciente_tipo = b.dataset.v; Object.assign(st, dadosPaciente(st.paciente_tipo, p, cpfVisto(p.m))); pintar(f); } return; }
      if (a === 'cs-semail') { st.sem_email = !st.sem_email; if (st.sem_email) st.email = ''; pintar(f); return; }
      if (a === 'cs-cli') { st.clinica = b.dataset.v; f.querySelectorAll('[data-acao="cs-cli"]').forEach((x) => x.setAttribute('aria-checked', String(x === b))); return; }
      if (a === 'cs-turno') { st.turno = b.dataset.v; marcar(b.parentElement, b); return; }
      if (a === 'cs-aut') { st.autorizou = !st.autorizou; b.setAttribute('aria-checked', String(st.autorizou)); return; }
      if (a === 'cs-vercpf') {
        b.disabled = true;
        const r = await buscarCpf(p.m);
        b.disabled = false;
        if (!r || !r.ok) { toast(mensagemErro(r) || 'Não foi possível consultar o CPF agora. Digite o CPF.', 'alert-triangle'); return; }
        st.cpf = mascararCpfDigitando(cpfVisto(p.m)); pintar(f); return;
      }
      if (a !== 'cs-enviar' || gravando) return;
      const r = montarPedidoConsulta(st, { p, cfg: E.cfg, unidadeVendedor, consulta_id: consulta_id.v });
      if (r.erro) {
        f.querySelector('#f-erro').innerHTML = `<div class="ajuda ruim">${esc(r.erro)}</div>`;
        const el = r.foco && f.querySelector(r.foco); if (el) el.focus(); else f.querySelector('#f-erro').scrollIntoView({ block: 'center' });
        return;
      }
      consulta_id.v = r.campos.consulta_id;
      gravando = true;
      await registrar('consulta_pedido', r.campos); // sem sinal: fica na fila e vai no próximo sync
      fecharFolha();
      toast('Pedido de consulta enviado. Você recebe os horários aqui no app.', 'stethoscope');
      desenhar(false);
    });
  });
}
/** 16.3: aba Consultas (em Mais): a lista guardada na hora; com sinal, atualiza pelo consultas_minhas. */
function folhaConsultas() {
  const ui = { carregando: !DEMO && online(), erro: '' };
  const pintar = (f) => { f.querySelector('#cs-corpo').innerHTML = htmlListaConsultas(consultasDoVendedor(), E.cfg, ui); };
  abrirFolha('folha-consultas', '<div id="cs-corpo"></div>', (f) => {
    pintar(f);
    f.addEventListener('click', (e) => { if (e.target.closest('[data-acao="cs-fechar"]')) fecharFolha(); });
    if (ui.carregando) atualizarConsultas().then((r) => {
      ui.carregando = false; if (r && !r.ok) ui.erro = 'Não foi possível atualizar agora. Mostrando a última lista guardada.';
      if (document.body.contains(f)) pintar(f);
    });
  });
}
/** 16.1: o filiado que indica (origem indicacao, matricula_ctn = quem indicou). */
const indicanteDaPorta = (p) => ({ nome: p.n || 'o filiado', matricula: String(p.m || ''), canal: E.canal || 'Externo (rua)' });

// ---------- v0.7.1 (contrato 15.2 + 15.2a): Regularizar mensalidade + Ideia de roteiro (opcional) ----------
const nomeVendedorRoteiro = () => (DEMO ? 'Rafael' : ((E.sessao && E.sessao.vendedor && E.sessao.vendedor.nome) || ''));
/** 15.8: abas de canal com QR grande, necessidade opcional (recolhida), 7 resultados e a foto obrigatória do pagamento. */
function folhaRegularizar(p, inicial = {}) {
  const st = { ...novaRegularizacao(), ...inicial };
  renovarGpsPortas();
  let vendoRoteiro = false;
  const unidadeVendedor = (E.sessao && E.sessao.vendedor && E.sessao.vendedor.unidade) || '';
  const pintar = (f, topo = true) => {
    f.querySelector('#rel-corpo').innerHTML = vendoRoteiro ? htmlIdeiaRoteiro(p, E.cfg, { vendedor: nomeVendedorRoteiro() }) : htmlFolhaRegularizar(p, E.cfg, st, { unidadeVendedor });
    if (topo) f.scrollTop = 0;
  };
  const gravar = async (f, resultado) => {
    const gps = gpsPortas && gpsPortas.lat != null ? { lat: gpsPortas.lat, lng: gpsPortas.lng } : null;
    const comprovante_id = PEDE_FOTO[resultado] && st.foto ? novoComprovanteId() : '';
    const r = montarEventoRegularizacao(p, resultado, { obs: st.obs, gps, necessidade_tipo: st.necessidade_tipo, necessidade: st.necessidade, canal: st.canal, comprovante_id });
    if (r.erro) { f.querySelector('#f-erro').innerHTML = `<div class="ajuda ruim">${esc(r.erro)}</div>`; return false; }
    const ev = await registrar('regularizacao', r.campos);
    if (comprovante_id) {
      await guardarComprovante({ comprovante_id, evento_id: ev.evento_id, matricula: p.m, mime: st.foto.mime, partes: st.foto.partes });
      SITUACAO.set(String(p.m), 'fila');
    }
    REG.set(String(p.m), resultado);
    fecharFolha();
    toast(`Regularização registrada · ${RESULTADOS_REG[resultado]}${comprovante_id ? ' · Comprovante na fila' : ''}`, 'circle-check');
    desenhar(false);
    if (comprovante_id && DEMO) setTimeout(() => enviarComprovantes(), 2500); // demonstração: "sai" sem servidor
    return true;
  };
  abrirFolha('folha-regularizar', '<div id="rel-corpo"></div>', (f) => {
    pintar(f);
    let gravando = false;
    f.addEventListener('input', (e) => { if (e.target.id === 'rel-nec') st.necessidade = e.target.value; if (e.target.id === 'reg-obs') st.obs = e.target.value; });
    f.addEventListener('toggle', (e) => { if (e.target.classList && e.target.classList.contains('rel-nec')) st.nec_aberto = e.target.open; }, true);
    f.addEventListener('change', async (e) => {
      if (!['reg-foto-cam', 'reg-foto-gal'].includes(e.target.id)) return;
      const arq = e.target.files && e.target.files[0]; if (!arq) return;
      f.querySelector('#f-erro').innerHTML = '<div class="ajuda">Preparando a foto…</div>';
      try { st.foto = await reduzirImagem(arq); pintar(f, false); } catch (err) { f.querySelector('#f-erro').innerHTML = `<div class="ajuda ruim">${esc(err.message || 'Não foi possível usar esta foto.')}</div>`; }
    });
    f.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-acao]'); if (!b || b.disabled) return;
      const a = b.dataset.acao;
      if (a === 'rel-roteiro') { vendoRoteiro = true; pintar(f); return; }
      if (a === 'rot-fechar') { vendoRoteiro = false; pintar(f); return; } // volta ao código, sem perder o que foi marcado
      if (a === 'reg-canal') { st.canal = b.dataset.v; pintar(f, false); return; }
      if (a === 'reg-copiar') {
        try { await navigator.clipboard.writeText(b.dataset.v); toast('Chave PIX copiada', 'copy'); } catch (_) { toast(`Chave PIX: ${b.dataset.v}`, 'copy'); }
        return;
      }
      if (a === 'rel-tipo') {
        st.necessidade_tipo = st.necessidade_tipo === b.dataset.v ? '' : b.dataset.v;
        f.querySelectorAll('[data-acao="rel-tipo"]').forEach((c) => { const on = c.dataset.v === st.necessidade_tipo; c.classList.toggle('on', on); c.setAttribute('aria-pressed', String(on)); });
        return;
      }
      if (a === 'reg-foto-voltar') { st.pedindoFoto = ''; st.foto = null; pintar(f); return; }
      if (gravando) return;
      if (a === 'reg-res' && PEDE_FOTO[b.dataset.v]) { st.pedindoFoto = b.dataset.v; pintar(f); return; } // canal: pagou_pix=pix, pagou_site=site, chamou_adimplencia=whatsapp; os demais, a aba aberta (15.9, em montarEventoRegularizacao)
      const res = a === 'reg-res' ? b.dataset.v : a === 'reg-confirmar' ? st.pedindoFoto : '';
      if (!res) return;
      gravando = true;
      try { if (!(await gravar(f, res))) gravando = false; } catch (err) { gravando = false; f.querySelector('#f-erro').innerHTML = `<div class="ajuda ruim">${esc(err.message || 'Não foi possível registrar.')}</div>`; }
    });
  });
}
/** Aberta pela ficha: só o roteiro, para ler. Fechar = fecha a folha. */
function folhaIdeiaRoteiro(p) {
  abrirFolha('folha-roteiro', htmlIdeiaRoteiro(p, E.cfg, { vendedor: nomeVendedorRoteiro() }), (f) => {
    f.addEventListener('click', (e) => { if (e.target.closest('[data-acao="rot-fechar"]')) fecharFolha(); });
  });
}

// ---------- v0.7 (15.6, só demonstração): tela virada para o cliente ----------
function abrirTelaCliente() {
  fecharTelaCliente();
  const d = document.createElement('div'); d.id = 'camada-cliente'; d.innerHTML = htmlTelaCliente();
  document.body.appendChild(d);
  const bt = d.querySelector('[data-acao="fechar-cliente"]'); bt && bt.focus({ preventScroll: true });
}
function fecharTelaCliente() { const d = document.getElementById('camada-cliente'); if (d) d.remove(); }

// ---------- v0.7 (15.4): retorno agendado ----------
async function carregarRet() {
  const agora = Date.now();
  const limpar = (o) => Object.fromEntries(Object.entries(o || {}).filter(([k]) => { const d = data(k.split('|')[1]); return d && agora - d.getTime() < 2 * 86400000; }));
  RET.confirmados = limpar(await E.db.get('retornos_confirmados'));
  RET.avisos = limpar(await E.db.get('retorno_avisos'));
}
async function guardarRet() {
  await E.db.set('retornos_confirmados', RET.confirmados);
  await E.db.set('retorno_avisos', RET.avisos);
}
async function abrirRotaRetorno(l) {
  const url = linkRota(retornoCompleto(l));
  if (!url) { toast('Endereço sem localização. Confira o endereço na ficha do lead.', 'alert-triangle'); return; }
  if (DEMO) { toast('Demonstração: a rota não abre', 'info-circle'); return; }
  const r = await abrirLinkExterno(url);
  if (!r.aberto) toast('Não foi possível abrir a rota agora. Tente novamente.', 'alert-triangle');
}
async function confirmarRetorno(l) {
  await registrar('agendar', { lead_id: l.lead_id, confirmado: true }); // 15.7: sem horário = só confirma a ida
  RET.confirmados[chaveRetorno(l)] = Date.now();
  await guardarRet();
  toast('Ida confirmada', 'circle-check');
  desenhar(false);
  await abrirRotaRetorno(l);
}
/** Aviso único por retorno: depois das 12h, longe mais que RETORNO_RAIO_KM do endereço. Sem posição: nada. */
async function checarRegiao() {
  if (!E.sessao) return;
  const l = proximoRetornoVisita(carteira());
  if (!l || RET.avisos[chaveRetorno(l)]) return;
  const pos = DEMO ? (await import('./demo.js')).CENTRO_DEMO : ((await posicaoAtual({ maxIdadeMs: 10 * 60000 })) || gpsPortas);
  const av = avisoRegiao(retornoCompleto(l), pos, new Date(), Number(E.cfg.retorno_raio_km) || 2);
  if (!av) return;
  RET.avisos[chaveRetorno(l)] = av.texto;
  await guardarRet();
  if (!DEMO) toast(av.texto, 'map-pin'); // na demonstração o aviso fica só no cartão
  if (!DEMO) notificar({ titulo: 'Retorno agendado', texto: av.texto, id: `regiao-${chaveRetorno(l)}` });
  if (rota.nome === 'dia') desenhar(false);
}

/** Conversou: confirma nome/telefone/temperatura, cria o lead (origem porta) e abre a visita passo a passo no Resultado. */
function folhaConversou(alvo) {
  const { p, fora } = alvo;
  const base = p || { m: '', n: '', tel: '', rua: fora.rua, num: fora.numero, bai: fora.bairro, cep: fora.cep, lat: fora.lat, lng: fora.lng, r: fora.r };
  const st = { temperatura: '', autorizou: false };
  abrirFolha('folha-conversou', `<h2>Atendimento realizado</h2><div class="sub">Confira os dados: o lead entra na sua carteira${p ? ' com a matrícula do CTN' : ''}.</div>
<label class="lbl" for="pc-nome" style="display:block">Nome</label><div class="inp"><input id="pc-nome" autocapitalize="words" value="${esc(base.n || '')}" placeholder="Nome do cliente"></div>
<label class="lbl" for="pc-tel" style="display:block">Telefone</label><div class="inp"><input id="pc-tel" type="tel" inputmode="numeric" value="${esc(mascararTelefone(base.tel || ''))}" placeholder="(11) 9____-____"></div>
<div class="lbl">Temperatura</div>
<div class="seg" role="group" aria-label="Temperatura">${[['quente', 'sq', 'Quente'], ['morno', 'sm', 'Morno'], ['frio', 'sf', 'Frio']].map(([k, c, t]) => `<button type="button" class="${c}" data-acao="pc-temp" data-v="${k}" aria-pressed="false">${k === 'quente' ? ic('flame') : ''} ${t}</button>`).join('')}</div>
<button type="button" class="linha-chave" role="switch" aria-checked="false" data-acao="pc-aut"><span style="font-size:14px;line-height:1.3">Autorizou contato por WhatsApp e ligação</span><span class="chave" aria-hidden="true"></span></button>
<div id="f-erro" role="alert"></div>
<button type="button" class="btn b-lime" style="margin-top:12px" data-acao="pc-ok">${ic('clipboard-check')} Salvar e registrar a visita</button>`, (f) => {
    const tel = f.querySelector('#pc-tel');
    tel.addEventListener('input', () => { tel.value = mascararTelefone(tel.value); });
    let gravando = false;
    f.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-acao]'); if (!b) return;
      if (b.dataset.acao === 'pc-temp') { st.temperatura = b.dataset.v; marcar(b.parentElement, b); return; }
      if (b.dataset.acao === 'pc-aut') { st.autorizou = !st.autorizou; b.setAttribute('aria-checked', String(st.autorizou)); return; }
      if (b.dataset.acao !== 'pc-ok' || gravando) return;
      const rua = ruaDaMemoria(base.r);
      const montado = leadDaPorta(base, rua, { nome: f.querySelector('#pc-nome').value, telefone: tel.value, temperatura: st.temperatura, autorizou: st.autorizou });
      if (montado.erro) { f.querySelector('#f-erro').innerHTML = `<div class="ajuda ruim">${esc(montado.erro)}</div>`; return; }
      gravando = true;
      const gps = gpsPortas && gpsPortas.lat != null ? { lat: gpsPortas.lat, lng: gpsPortas.lng, precisao_m: gpsPortas.precisao_m ?? null } : null;
      // Telefone que já está na carteira: a batida vai para o lead que já existe (não cria outro).
      const ja = carteira().find((l) => l.telefone === montado.campos.telefone && (l.status === 'ativo' || l.status === 'conflito'));
      const leadId = ja ? ja.lead_id : montado.campos.lead_id;
      if (!ja) await registrar('lead_novo', montado.campos, { gps });
      const dados = p ? { r: p.r, cep: p.cep, numero: p.num, m: p.m } : { r: fora.r, cep: fora.cep, numero: fora.numero };
      const ev = await registrarPorta({ ...dados, resultado: 'conversou', lead_id: leadId }, { gps });
      if (ev.erro) { gravando = false; f.querySelector('#f-erro').innerHTML = `<div class="ajuda ruim">${esc(ev.erro)}</div>`; return; }
      const l = lead(leadId);
      toast(ja ? 'Este telefone já estava na sua carteira' : 'Lead salvo · registre a visita');
      if (l) folhaVisita(l, { passo: 'resultado', meio: 'visita', falou: true });
      else fecharFolha();
    });
  });
}

/** Porta que não está no CTN: rua da lista (o contador precisa da rua certa) + número, depois o resultado. */
function folhaPortaFora() {
  const st = { ruaTexto: '', rua: null, livre: false, bairro: '', numero: '' };
  renovarGpsPortas();
  abrirFolha('folha-porta-fora', `<h2>Registrar visita fora da lista</h2><div class="sub">Residência que não está no CTN: escolha a rua e digite o número.</div>
${htmlEndereco('pf', st)}
<div id="f-erro" role="alert"></div>
<button type="button" class="btn b-lime" style="margin-top:14px" data-acao="pf-ok">Continuar ${ic('chevron-right')}</button>`, (f) => {
    ligarEndereco(f, 'pf', st, { gps: () => (gpsPortas && gpsPortas.lat != null ? gpsPortas : null) });
    f.addEventListener('click', (e) => {
      if (!e.target.closest('[data-acao="pf-ok"]')) return;
      const erro = (m, foco) => { f.querySelector('#f-erro').innerHTML = `<div class="ajuda ruim">${esc(m)}</div>`; const el = foco && f.querySelector(foco); el && el.focus(); };
      if (!st.rua || st.rua.i == null) return erro('Escolha a rua na lista (o contador da rua precisa da rua certa).', '#pf-rua');
      const numero = String(st.numero || '').trim();
      if (!numero) return erro('Informe o número da residência.', '#pf-num');
      const r = ruaDoItem(st.rua.i);
      if (r == null) return erro('Escolha a rua na lista.', '#pf-rua');
      const pos = posicaoCasa(st.rua.i, numero);
      folhaBater({ fora: { r, cep: st.rua.cep || '', numero, rua: st.rua.nome, bairro: st.rua.bairro || '', lat: pos ? pos.lat : null, lng: pos ? pos.lng : null } });
    });
  });
}

// ---------- v0.6: Indicação na hora (14.6) ----------
let indicacaoDepois = null; // lead de quem indicou, para abrir a pergunta depois de trocar de tela
function folhaIndicacao(l) {
  const st = { rel: '', ruaTexto: '', rua: null, livre: false, bairro: '', numero: '' };
  abrirFolha('folha-indicacao', `<h2>Indicação</h2><div class="sub">Registrar indicação: ${esc(l.nome || 'o cliente')} conhece alguém com interesse no Cartão de TODOS? Se não houver, toque em Pular.</div>
<label class="lbl" for="in-nome" style="display:block">Nome</label><div class="inp"><input id="in-nome" autocapitalize="words" autocomplete="off" placeholder="Nome de quem foi indicado"></div>
<label class="lbl" for="in-tel" style="display:block">Telefone</label><div class="inp"><input id="in-tel" type="tel" inputmode="numeric" placeholder="(11) 9____-____"></div>
<div class="lbl">Relação</div>
<div class="chips" role="group" aria-label="Relação com quem indicou">${RELACOES.map((r) => `<button type="button" class="chip" data-acao="in-rel" data-v="${esc(r)}" aria-pressed="false">${esc(r)}</button>`).join('')}</div>
<details class="recolhe"><summary class="lbl">Endereço (opcional) ${ic('chevron-down')}</summary>${htmlEndereco('in', st)}</details>
<div id="f-erro" role="alert"></div>
<button type="button" class="btn b-lime" style="margin-top:12px" data-acao="in-salvar">${ic('user-share')} Salvar indicação</button>
<button type="button" class="btn b-out" style="margin-top:8px" data-acao="in-pular">Pular</button>`, (f) => {
    const tel = f.querySelector('#in-tel');
    tel.addEventListener('input', () => { tel.value = mascararTelefone(tel.value); });
    ligarEndereco(f, 'in', st, { gps: () => (gpsPortas && gpsPortas.lat != null ? gpsPortas : null) });
    let gravando = false;
    f.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-acao]'); if (!b) return;
      if (b.dataset.acao === 'in-rel') { st.rel = st.rel === b.dataset.v ? '' : b.dataset.v; f.querySelectorAll('[data-acao="in-rel"]').forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.v === st.rel))); return; }
      if (b.dataset.acao === 'in-pular') { fecharFolha(); return; }
      if (b.dataset.acao !== 'in-salvar' || gravando) return;
      const erro = (m, foco) => { f.querySelector('#f-erro').innerHTML = `<div class="ajuda ruim">${esc(m)}</div>`; const el = foco && f.querySelector(foco); el && el.focus(); };
      const canal = l.canal || E.canal || 'Externo (rua)';
      let endereco = null;
      if (String(st.ruaTexto || '').trim() || st.rua || st.livre) {
        const end = camposEndereco('in', st, { canal, gps: null });
        if (end.erro) return erro(end.erro, end.foco);
        endereco = end.campos;
      }
      const m = montarIndicacao({ nome: f.querySelector('#in-nome').value, telefone: tel.value, relacao: st.rel, indicadoPor: l.lead_id || '', matriculaCtn: l.matricula || '', canal, endereco });
      if (m.erro) return erro(m.erro, m.foco);
      if (carteira().some((x) => x.telefone === m.campos.telefone && (x.status === 'ativo' || x.status === 'conflito'))) return erro('Este telefone já está na sua carteira.', '#in-tel');
      gravando = true;
      await registrar('lead_novo', m.campos);
      fecharFolha();
      toast('Indicação salva na sua carteira', 'user-share');
    });
  });
}

// ---------- Rascunho do Anotar e da Venda (I9) ----------
// O que está sendo digitado vai para o celular (IndexedDB) a cada campo: voltar do Android, ligação ou o
// Android fechar o app não apagam mais. Vale por 24 h. Some ao salvar ou ao descartar.
const rascunhos = { anotar: null, venda: null };
const RASCUNHO_VALE_MS = 24 * 3600000;
let relogioRascunho = null;
const semTransitorio = (f) => { const o = {}; for (const [k, v] of Object.entries(f || {})) if (!['gps', 'gpsPedido'].includes(k) && typeof v !== 'function') o[k] = v; return o; };
function guardarRascunho() {
  if (DEMO) return;
  const tipo = tela.dataset.tela === 'anotar' ? 'anotar' : tela.dataset.tela === 'venda-form' ? 'venda' : '';
  if (!tipo) return;
  clearTimeout(relogioRascunho);
  relogioRascunho = setTimeout(async () => {
    const f = tipo === 'anotar' ? form : vendaForm;
    if (!f || f.corrigirSeq) return; // correção de item recusado: o item já está guardado na fila
    const vazio = tipo === 'anotar' ? !(f.telefoneMascara || f.nome || f.ruaTexto || f.cpf) : !(f.nome || f.telefoneMascara || f.cpf || f.matricula) || (f.daCarteira && !f.cpf && !f.matricula && !f.obs && !f.email);
    if (vazio) { await apagarRascunho(tipo); return; }
    rascunhos[tipo] = { form: JSON.parse(JSON.stringify(semTransitorio(f))), salvo_em: Date.now() };
    try { await E.db.set(`rascunho_${tipo}`, rascunhos[tipo]); } catch (_) { /* sem espaço: segue sem rascunho */ }
  }, 400);
}
async function apagarRascunho(tipo) {
  clearTimeout(relogioRascunho);
  rascunhos[tipo] = null;
  if (!DEMO && E.db) try { await E.db.del(`rascunho_${tipo}`); } catch (_) { /* nada */ }
}
async function carregarRascunhos() {
  for (const tipo of ['anotar', 'venda']) {
    const r = await E.db.get(`rascunho_${tipo}`);
    if (r && r.form && Date.now() - (r.salvo_em || 0) < RASCUNHO_VALE_MS) rascunhos[tipo] = r;
    else if (r) await E.db.del(`rascunho_${tipo}`);
  }
}
const quemDoRascunho = (f) => f.nome || f.telefoneMascara || 'cliente sem nome';
function avisoRascunho(tipo) {
  const alvo = tela.querySelector(tipo === 'anotar' ? '#form-lead' : '#form-venda');
  if (!alvo) return;
  alvo.insertAdjacentHTML('afterbegin', `<div class="banner banner-ok" id="aviso-rascunho" style="display:flex;gap:8px;align-items:center">${ic('history')}<span class="flex1">Continuando ${tipo === 'anotar' ? 'o cadastro do lead' : 'a venda'} que ficou em aberto.</span><button type="button" class="link-mini" data-acao="descartar-rascunho" data-tipo="${tipo}">Descartar</button></div>`);
}
function pintarRascunhos() {
  const el = document.getElementById('rascunhos');
  if (!el) return;
  const itens = [];
  if (rascunhos.anotar) itens.push(['anotar', '#anotar', `Continuar o cadastro de ${quemDoRascunho(rascunhos.anotar.form)}`]);
  const rv = rascunhos.venda && rascunhos.venda.form;
  if (rv) itens.push(['venda', `#venda/${encodeURIComponent(rv.daCarteira ? rv.leadId : 'nova')}`, `Continuar a venda de ${quemDoRascunho(rv)}`]);
  el.innerHTML = itens.map(([tipo, destino, texto]) => `<div class="card rascunho" style="margin-top:10px;padding:10px 14px;display:flex;gap:10px;align-items:center">${ic('history')}<button type="button" class="flex1" style="text-align:left;font-weight:700" data-acao="continuar-rascunho" data-destino="${esc(destino)}">${esc(texto)}</button><button type="button" class="link-mini" data-acao="descartar-rascunho" data-tipo="${tipo}">Descartar</button></div>`).join('');
}
document.addEventListener('input', guardarRascunho);
document.addEventListener('change', guardarRascunho);
document.addEventListener('click', (e) => { if (e.target.closest('#tela') && e.target.closest('[data-acao],button')) guardarRascunho(); });

// ---------- Versão nova do app (I7: atualização automática) ----------
// O service worker novo entra sozinho (skipWaiting). Quando ele assume e o vendedor NÃO está no meio de um
// formulário ou folha, a página recarrega sozinha; senão recarrega assim que ele sair do formulário.
let versaoNova = false;
// 0.8.7 (22): líder e gestão consultam (pesquisa, filtro, rua aberta, trecho da rota) sem campo em foco, e a recarga
// apagava a consulta. Se a pessoa já mexeu na tela, a versão nova espera ela trocar de aba.
let liderUsouTela = false;
for (const ev of ['pointerdown', 'keydown', 'input', 'wheel']) document.addEventListener(ev, () => { if (rota.nome === 'lider') liderUsouTela = true; }, { passive: true, capture: true });
function noMeioDeAlgo() {
  if (rota.nome === 'lider' && liderUsouTela) return true;
  if (folhas.children.length || document.querySelector('[role="dialog"]')) return true;
  if (rota.nome === 'anotar' || (rota.nome === 'venda' && rota.id)) return true;
  const a = document.activeElement;
  return !!(a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA') && a.value);
}
function tentarAtualizarVersao() {
  if (!versaoNova || noMeioDeAlgo()) return;
  versaoNova = false;
  location.reload();
}
function ligarAtualizacao(reg, tinhaControlador) {
  let ultimaBusca = Date.now();
  const buscar = () => { ultimaBusca = Date.now(); reg.update().catch(() => { /* sem sinal: tenta depois */ }); };
  buscar();
  setInterval(buscar, 30 * 60000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && Date.now() - ultimaBusca > 5 * 60000) buscar(); });
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!tinhaControlador) return; // primeira instalação: já está na versão certa
    versaoNova = true;
    tentarAtualizarVersao();
  });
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
  'vendas-mes'(b) { vendasUI.mes = b.dataset.v; desenhar(); }, // 18.2
  async 'venda-doc'(b) { // 18.2: marca/desmarca 1 dos 4 itens; o evento leva o estado completo
    const v = minhasVendas().find((x) => x.lead_id === b.dataset.id);
    if (!v || v.situacao === 'recusada') return;
    const docs = { ...v.docs, [b.dataset.doc]: !v.docs[b.dataset.doc] };
    await marcarDocs(v.lead_id, docs);
  },
  'tipo-venda'(b) { if (!vendaForm) return; vendaForm.tipoVenda = normTipoVenda(b.dataset.v); marcar(b.parentElement, b); },
  async cadastrar() {
    const u = linkCadastro();
    if (!u) { toast('Peça ao líder o seu link oficial', 'info-circle'); return; }
    if (DEMO) { toast('Demonstração: o link oficial não abre', 'info-circle'); return; }
    const r = await abrirLinkExterno(u);
    if (!r.aberto) toast('Não foi possível abrir o link agora. Tente novamente.', 'alert-triangle');
  },
  'portas-buscar'() { return buscarPortasAgora(); },
  'rd-abrir'(b) {
    const r = Number(b.dataset.r);
    if (UIR.abertas.has(r)) UIR.abertas.delete(r); else UIR.abertas.add(r);
    atualizarListaRuasDia();
  },
  'rd-atualizar'() { return atualizarRuasDia(); },
  'rua-abrir'(b) {
    const r = Number(b.dataset.r);
    if (UIP.abertas.has(r)) UIP.abertas.delete(r); else UIP.abertas.add(r);
    atualizarListaPortas();
  },
  async 'rua-concluir'(b) {
    const rua = ruaDaMemoria(b.dataset.r);
    await registrarRua(b.dataset.r, true);
    toast(`${rua ? rua.rua : 'Rua'} concluída`, 'flag');
    atualizarListaPortas();
  },
  async 'rua-reabrir'(b) { await registrarRua(b.dataset.r, false); toast('Rua reaberta'); atualizarListaPortas(); },
  bater(b) { const p = portaPorMatricula(b.dataset.m); if (p) folhaBater({ p }); },
  // v0.7
  'conf-ok'() { return dispensarConfirmacoes(); },
  regularizar(b) { const p = portaPorMatricula(b.dataset.m); if (p) folhaRegularizar(p); },
  consulta(b) { const p = portaPorMatricula(b.dataset.m); if (p) folhaConsulta(p); },
  'indicar-filiado'(b) { const p = portaPorMatricula(b.dataset.m); if (p) folhaIndicacao(indicanteDaPorta(p)); },
  consultas() { folhaConsultas(); },
  'rel-roteiro'(b) { const p = portaPorMatricula(b.dataset.m); if (p) folhaIdeiaRoteiro(p); },
  'mostrar-cliente'() { abrirTelaCliente(); },
  'fechar-cliente'() { fecharTelaCliente(); },
  'ret-confirmar'(b) { const l = lead(b.dataset.id); if (l) return confirmarRetorno(l); },
  'ret-reagendar'(b) { const l = lead(b.dataset.id); if (l) folhaAgendar(l); },
  'ret-rota'(b) { const l = lead(b.dataset.id); if (l) return abrirRotaRetorno(l); },
  'porta-fora'() { folhaPortaFora(); },
  async 'ver-cpf'(b) {
    b.disabled = true;
    const r = await buscarCpf(b.dataset.m);
    b.disabled = false;
    if (!r || !r.ok) { toast(mensagemErro(r) || 'Não foi possível consultar o CPF agora.', 'alert-triangle'); return; }
    desenhar(false);
  },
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
  'fechar-venda'() { const volta = vendaOrigem || '#dia'; vendaForm = null; apagarRascunho('venda'); irPara(volta); },
  'digitar-senha'() { senhaAdiada = false; if (!navigator.onLine) { toast('Sem sinal agora. Quando tiver, digite a senha.', 'wifi-off'); return; } abrirFolhaSenha(); },
  'continuar-rascunho'(b) { irPara(b.dataset.destino); },
  async 'descartar-rascunho'(b) {
    if (!confirm('Descartar o que foi digitado?')) return;
    await apagarRascunho(b.dataset.tipo);
    if (b.dataset.tipo === 'anotar') { form = null; if (rota.nome === 'anotar') desenhar(true); }
    if (b.dataset.tipo === 'venda') { vendaForm = null; if (rota.nome === 'venda' && rota.id) irPara('#venda'); }
    pintarRascunhos();
  },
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
    const comps = await comprovantesNaFila();
    if (comps.length) { toast(`Ainda há ${comps.length} ${comps.length === 1 ? 'comprovante' : 'comprovantes'} na fila. Conecte-se à internet antes de sair.`, 'alert-triangle'); return; }
    if (!confirm('Sair deste celular? Para entrar novamente, são necessárias a senha e a conexão com a internet.')) return;
    if (await sair()) { await pararRota(); rotaEstado = null; rascunhos.anotar = rascunhos.venda = null; irPara('#entrar'); }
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
    const ehVisita = l.voltar_tipo === 'visita';
    const antesMin = ehVisita ? (Number(E.cfg.retorno_lembrete_min) || 60) : LEMBRETE_ANTES_MIN; // 15.4
    if (falta <= antesMin * 60000 && falta > -5 * 60000 && !avisados[chave]) {
      avisados[chave] = agora; mudou = true;
      const tipo = (MEIOS[l.voltar_tipo] || 'retorno').toLowerCase();
      const titulo = ehVisita ? `Retorno às ${horaH(d)} com ${String(l.nome || '').replace(/\.+$/, '')}. Confirmar ida?` : `${hora(d)} · ${l.nome}`;
      const corpo = `${tipo === 'visita' ? 'Visita' : tipo === 'whatsapp' ? 'Chamar no WhatsApp' : 'Ligar'} · ${l.bairro || ''}`;
      toast(ehVisita ? titulo : `Daqui a pouco: ${titulo}`, 'bell-ringing');
      if (ehVisita && rota.nome === 'dia') desenhar(false); // o cartão fixo mostra Confirmar/Reagendar
      const nat = await notificar({ titulo, texto: corpo, id: chave, extra: { lead_id: l.lead_id } });
      if (nat.disponivel) continue;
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
  if (rotaDisponivel()) definirPlataforma('apk'); // dentro do APK: login e sync vão com plataforma:'apk'
  try {
    await iniciar({ demo: DEMO, dadosDemo: dados });
    await iniciarLider({ db: E.db, demo: DEMO });
    if (!DEMO) await carregarRascunhos();
    await carregarRet(); // 15.4
    if (DEMO) E.clinica = (await import('./demo.js')).CLINICA_DEMO; // 15.6: só na demonstração
  } catch (err) {
    tela.innerHTML = `<main class="wrap"><div class="banner banner-ruim">Este navegador não deixou guardar dados no celular. Abra no Chrome (Android) ou Safari (iPhone), fora da aba anônima.</div></main>`;
    console.error(err);
    return;
  }
  aoMudar(() => desenhar(false));
  // 15.1: venda confirmada no CTN → notificação do APK (se houver ponte) + aviso na tela; o cartão fica em Meu dia
  quandoConfirmar((novas) => {
    for (const c of novas) notificar({ titulo: 'Venda confirmada no CTN', texto: c.nome || '', id: `conf-${c.lead_id}` });
    toast(novas.length === 1 ? `Venda confirmada no CTN: ${novas[0].nome}` : `${novas.length} vendas confirmadas no CTN`, 'trophy');
  });
  // 15.8: comprovantes da regularização saem sozinhos depois do evento aceito; aviso quando sai inteiro
  quandoComprovanteEnviado(() => { toast('Comprovante enviado', 'circle-check'); desenhar(false); });
  ligarComprovantes();
  ligarTeclado(); // 18.1: campo focado sobe acima do teclado; abas e botões fixos não cobrem o campo
  ligarElastico({ ativo: ELASTICO_Q === '1' || (ELASTICO_Q !== '0' && rotaDisponivel()) }); // 18.3
  desenhar(true);
  if (DEMO) { abrirDemo(); checarRegiao(); }

  if (!DEMO) {
    pedirArmazenamentoPersistente().then(() => { if (rota.nome === 'eu') desenhar(); });
    quandoMudarRota(() => ligarRotaSeVendedor()); // horário ou dias sem rota mudaram no servidor
    window.addEventListener('cdt-lider-entrou', () => ligarRotaSeVendedor()); // 21
    window.addEventListener('cdt-sessao-lider', () => ligarRotaSeVendedor()); // 21: sessão vencida e renovada
    window.addEventListener('cdt-lider-saiu', () => { if (!E.sessao) pararRota().then(() => { rotaEstado = null; }); }); // 21
    sincronizar('abrir');
    window.addEventListener('online', () => { senhaAdiada = false; desenhar(); sincronizar('online'); });
    window.addEventListener('offline', () => desenhar());
    // I12: com fila vazia, busca a carteira a cada 5 min (com item na fila, a cada SYNC_INTERVALO_MS).
    let ultimoCiclo = 0;
    setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      if (!pendentes().length && Date.now() - ultimoCiclo < 5 * 60000) return;
      ultimoCiclo = Date.now();
      sincronizar('intervalo');
    }, SYNC_INTERVALO_MS);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { sincronizar('voltou'); checarLembretes(); } });
    setInterval(checarLembretes, 30000);
    checarLembretes();
    setInterval(() => { if (document.visibilityState === 'visible') checarRegiao(); }, 5 * 60000); // 15.4
    checarRegiao();
    ligarRotaSeVendedor();
    setInterval(() => { if (document.visibilityState === 'visible' && document.getElementById('cartao-rota')) atualizarRota(); }, 30000);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') atualizarRota(); });
    if ('serviceWorker' in navigator) {
      const tinhaControlador = !!navigator.serviceWorker.controller;
      navigator.serviceWorker.register('sw.js').then((reg) => ligarAtualizacao(reg, tinhaControlador)).catch((e) => console.warn('service worker', e));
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
  if (abrir === 'indicacao') { const l = lead(q.get('lead') || '') || ativos()[0]; if (l) folhaIndicacao(l); }
  if (abrir === 'porta-fora') folhaPortaFora();
  if (abrir === 'cliente') abrirTelaCliente(); // 15.6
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

/** Demonstração: ?abrir=bater&m=<matrícula> abre a folha da batida depois que as portas fictícias carregam. */
let demoPortasAberta = false;
/** Só na demonstração: uma imagem neutra no lugar da foto do comprovante (não imita comprovante de banco). */
function fotoDemo() {
  const cv = document.createElement('canvas'); cv.width = 600; cv.height = 800;
  const c = cv.getContext('2d');
  c.fillStyle = '#E9EEE6'; c.fillRect(0, 0, 600, 800);
  c.fillStyle = '#9FB3A6'; c.font = '600 34px system-ui, sans-serif'; c.textAlign = 'center';
  c.fillText('Imagem de demonstração', 300, 390); c.font = '26px system-ui, sans-serif'; c.fillText('(foto do comprovante)', 300, 436);
  const dataUrl = cv.toDataURL('image/jpeg', 0.6);
  return { mime: 'image/jpeg', dataUrl, dados: dataUrl.split(',')[1], partes: [dataUrl.split(',')[1]], w: 600, h: 800 };
}
function abrirDemoPortas() {
  if (demoPortasAberta) return;
  demoPortasAberta = true;
  const q = new URLSearchParams(location.search);
  if (q.get('abrir') === 'bater') { const p = portaPorMatricula(q.get('m') || ''); if (p) folhaBater({ p }); }
  // v0.7.1/0.7.2: ?abrir=regularizar|roteiro[&m=<matrícula>][&nec=1][&canal=site|whatsapp|pix][&foto=1|2]
  if (q.get('abrir') === 'regularizar' || q.get('abrir') === 'roteiro') {
    const p = portaPorMatricula(q.get('m') || '') || memoriaPortas().portas.find((x) => x.st === 'filiado' && x.atraso);
    if (p && q.get('abrir') === 'roteiro') folhaIdeiaRoteiro(p);
    else if (p) {
      const ini = q.get('nec') === '1' ? { nec_aberto: true, necessidade_tipo: 'exame', necessidade: 'Exame de sangue para o filho' } : {};
      if (['site', 'whatsapp', 'pix'].includes(q.get('canal'))) ini.canal = q.get('canal');
      if (q.get('foto')) { ini.canal = 'pix'; ini.pedindoFoto = 'pagou_pix'; if (q.get('foto') === '2') ini.foto = fotoDemo(); }
      folhaRegularizar(p, ini);
    }
  }
  // v0.8: ?abrir=consulta|aproveitar[&m=<matrícula>][&dep=1][&ok=1] · ?abrir=consultas
  if (['consulta', 'aproveitar'].includes(q.get('abrir'))) {
    const p = portaPorMatricula(q.get('m') || '') || memoriaPortas().portas.find((x) => x.st === 'filiado' && x.atraso);
    if (p && q.get('abrir') === 'aproveitar') folhaAproveitar(p);
    else if (p) {
      folhaConsulta(p);
      const f = document.getElementById('folha-consulta');
      if (f && q.get('ok') === '1') { // demonstração: o pedido preenchido, pronto para enviar
        f.querySelector('[data-acao="cs-vercpf"]')?.click();
        setTimeout(() => {
          const sel = f.querySelector('#cs-esp'); if (sel) { sel.value = 'Cardiologia'; sel.dispatchEvent(new Event('change', { bubbles: true })); }
          f.querySelector('[data-acao="cs-cli"]')?.click(); f.querySelector('[data-acao="cs-turno"][data-v="manha"]')?.click(); f.querySelector('[data-acao="cs-aut"]')?.click();
        }, 300);
      }
    }
  }
  if (q.get('abrir') === 'consultas') folhaConsultas();
  const r = q.get('rua');
  if (r != null && ruaDaMemoria(r)) { UIP.abertas.clear(); UIP.abertas.add(Number(r)); atualizarListaPortas(); }
}

comecar();
