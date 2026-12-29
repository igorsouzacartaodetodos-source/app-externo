// Sistema do líder (v0.2, contrato seção 9): rota #lider/..., tela larga com menu lateral.
// O líder trabalha ONLINE (sem fila): erro de rede mostra aviso e botão "Tentar de novo".
// CPF completo só aparece na ficha do lead; nunca em lista, log ou console.
import { ic } from './icones.js';
import { chamar, codigoErro, mensagemErro } from './api.js';
import { cepBonito } from './ruas.js';
import { esc, iniciais, data, mesmoDia, hora, diaLongo, diaCurto, telefoneBonito, soDigitos, uuid, isoLocal } from './util.js';
import { DOCS, docsDoServidor, docPendente, htmlMarcadores } from './vendas.js';
import { E as EV, usarSessaoLider, sair as sairCarteira, ehLider, RESULTADOS_REG, CANAIS_REG } from './estado.js';
import {
  configurarMapa, htmlMapa, montarMapa, pararMapa, atualizarMapa, carregar as carregarMapa, selecionarMapa, trocarDataMapa,
  preselecionarMapa, limparMapa,
} from './mapa.js';
import { criarGuardado, guardavel, horaDoDado, htmlSelo } from './guardado.js';
import { VERSAO } from './config.js';
import { configurarMapeamento, htmlMapeamento, montarMapeamento, atualizarMapeamento, pararMapeamento, limparMapeamento, abrirDemoMapeamento } from './mapeamento.js';

const L = {
  db: null,
  demo: false,
  sessao: null,                 // {token, expira_em, lider:{chave,nome,unidade}}
  tela: null,
  aba: 'hoje',
  erroEntrar: '',
  vendedores: [],               // última lista do painel (para filtros, transferir, conflito)
  alertasAbertos: null,
  hoje: { periodo: 'dia', data: hojeTxt(), r: null, alertas: null, carregando: false, erro: '' },
  equipe: { data: hojeTxt(), r: null, carregando: false, erro: '' },
  leads: { busca: '', vendedor: '', status: '', sel: null, lista: null, carregando: false, erro: '' },
  atencao: { status: 'aberto', sel: null, lista: null, carregando: false, erro: '' },
  vend: { r: null, carregando: false, erro: '' },
  mes: { mes: mesTxt(), r: null, carregando: false, erro: '' }, // v0.6 (14.7): Mês e Ranking usam a mesma leitura
};

const ABAS = [
  ['hoje', 'layout-dashboard', 'Hoje'],
  ['equipe', 'users', 'Equipe'],
  ['mes', 'chart-bar', 'Mês'],
  ['ranking', 'trophy', 'Ranking'],
  ['mapa', 'map', 'Mapa'],
  ['mapeamento', 'map-2', 'Mapeamento'], // v0.6 (14.11): portas do CTN da unidade
  ['leads', 'list-search', 'Leads'],
  ['atencao', 'alert-triangle', 'Atenção'],
  ['vendedores', 'user-cog', 'Vendedores'],
];
// 13.1: 'fechou' (servidor antigo) = 'venda' (venda lançada, aguardando o CTN). Só 'venda_confirmada' conta como venda.
const STATUS = {
  ativo: ['ativo', 't-g'], conflito: ['conflito', 't-q'], venda: ['venda lançada · aguarda CTN', 't-m'], venda_confirmada: ['venda confirmada', 't-g'],
  perdido: ['perdido', 't-n'], encerrado: ['encerrado', 't-n'], devolvido_gestao: ['devolvido à gestão', 't-n'], transferido_interna: ['transferido à equipe interna', 't-f'],
};
const TEMP = { quente: ['Quente', 't-q'], morno: ['Morno', 't-m'], frio: ['Frio', 't-f'] };
const CORES_AV = [['#E4F3E8', '#1D6B3C'], ['#E0EEFA', '#24578A'], ['#FDE3DF', '#A8301F'], ['#FFF0D2', '#8A5A00'], ['#EEE6FA', '#5B3A8A']];

function mesTxt(d = new Date()) { return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; }
function hojeTxt(d = new Date()) { return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }
const num = (v) => Number(v) || 0;
const fmt = (v, casas = 0) => Number(v).toLocaleString('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas });
const pct = (v) => (v == null ? '—' : `${fmt(v * 100)}%`);
const dataBR = (txt) => { const d = data(txt); return d ? `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}` : ''; };
const nomeVend = (chave, reserva = '') => (L.vendedores.find((v) => v.chave === chave) || {}).nome || reserva || chave || '';
function avVend(chave, nome) {
  const i = Math.max(0, L.vendedores.findIndex((v) => v.chave === chave));
  const [bg, cor] = CORES_AV[i % CORES_AV.length];
  return `<span class="av" style="background:${bg};color:${cor}" aria-hidden="true">${esc(iniciais(String(nome || chave).replace(/\s*\([^)]*\)/g, '')))}</span>`;
}
/** "6 + 5 + 3 = 14": as partes somam o total (regra do Igor, 09/12). */
function soma(lista, campo, total) {
  const partes = lista.map((v) => fmt(num(v[campo])));
  const t = total != null ? total : lista.reduce((s, v) => s + num(v[campo]), 0);
  return partes.length > 1 ? `${partes.join(' + ')} = ${fmt(t)}` : fmt(t);
}
function quandoL(v) {
  const d = data(v);
  if (!d) return 'nunca';
  const hoje = new Date();
  if (mesmoDia(d, hoje)) return `hoje ${hora(d)}`;
  const ontem = new Date(); ontem.setDate(ontem.getDate() - 1);
  if (mesmoDia(d, ontem)) return `ontem ${hora(d)}`;
  return `${diaCurto(d)}/${String(d.getMonth() + 1).padStart(2, '0')} ${hora(d)}`;
}
const CURTO = { venda: 'venda lançada', venda_confirmada: 'venda CTN', devolvido_gestao: 'devolvido', transferido_interna: 'equipe interna' };
const normSt = (s) => (s === 'fechou' ? 'venda' : s);
const tagStatus = (s0, curto = false) => { const s = normSt(s0); const [t, c] = STATUS[s] || [s || '?', 't-n']; return `<span class="tag ${c}">${esc(curto && CURTO[s] ? CURTO[s] : t)}</span>`; };
/** Vendas lançadas (aguardando o CTN): nome novo do servidor 0.5; o antigo 'fechou_declarado' é o mesmo número. */
const lancadas = (v) => num(v.vendas_lancadas ?? v.fechou_declarado);
const tagTemp = (t) => { const [x, c] = TEMP[t] || [t || '—', 't-n']; return `<span class="tag ${c}">${esc(x)}</span>`; };

// ---------- API ----------
async function api(acao, dados = {}) {
  const corpo = acao === 'lider_login' ? dados : { token: L.sessao && L.sessao.token, ...dados };
  const dono = chaveLider();
  let r;
  if (L.demo) {
    if (DEMO_LENTO && acao !== 'lider_login') await new Promise((ok) => setTimeout(ok, 1500)); // ?lento=1: ver o "Atualizando…"
    r = await (await import('./lider-demo.js')).responderDemo(acao, corpo);
  } else r = await chamar(acao, corpo, { timeoutMs: 45000 });
  if (!r.ok && codigoErro(r) === 'token_expirado') await sairLider('Sua sessão de líder expirou. Entre novamente.');
  // 17.2: a última resposta ok de cada leitura fica no aparelho (sem CPF completo); só se o líder ainda é o mesmo
  if (r.ok && dono && dono === chaveLider() && guardavel(acao, dados)) await G().gravar(dono, acao, dados, r);
  return r;
}
const DEMO_LENTO = typeof location !== 'undefined' && /[?&]lento=1\b/.test(location.search || '');
const chaveLider = () => String((L.sessao && L.sessao.lider && L.sessao.lider.chave) || '').toUpperCase();
let _guardado = null;
const G = () => (_guardado ||= criarGuardado(L.db));
/** 17.2: a resposta guardada desta leitura (ou null). */
async function lerGuardado(acao, dados = {}) { return G().ler(chaveLider(), acao, dados); }
/** Selo do topo de uma tela do líder (estado com atualizando / em / semRede). */
function selo(st) { return htmlSelo({ atualizando: st.atualizando, em: st.em, semRede: st.semRede }, 'data-l="atualizar"'); }
const textoErro = (r) => {
  const c = codigoErro(r);
  if (c === 'sem_rede') return 'Sem internet. O sistema do líder precisa de sinal.';
  if (c === 'ocupado') return 'O servidor está ocupado. Tente novamente em instantes.';
  return mensagemErro(r) || 'Não foi possível concluir agora. Tente novamente.';
};

// ---------- sessão ----------
export async function iniciarLider({ db, demo }) {
  L.db = db;
  L.demo = demo;
  _guardado = null;
  configurarMapeamento({ api, lerGuardado, janela, toast, textoErro, vendedores: () => L.vendedores, sessao: () => L.sessao, demo });
  configurarMapa({
    api,
    lerGuardado,
    // null = a sessão saiu (a tela já mudou); senão o texto do erro
    tratarErro: (r) => { const c = codigoErro(r); if (c === 'token_expirado') return null; if (c === 'negado') { sairLider(textoErro(r)); return null; } return textoErro(r); },
  });
  // A carteira do líder pode entrar de novo (sessão vencida) pela tela do vendedor: pega o token novo.
  window.addEventListener('cdt-sessao-lider', (e) => { if (e.detail && e.detail.token) { L.sessao = e.detail; } });
  // O Sair do vendedor apaga também a sessão de líder deste aparelho.
  window.addEventListener('cdt-sair', () => { if (!L.demo) { L.sessao = null; limparMapa(); limparMapeamento(); } });
  if (demo) {
    L.sessao = (await import('./lider-demo.js')).sessaoLiderDemo();
    // Só na demonstração: ?sel=<lead_id> abre a ficha (para conferir a tela).
    const sel = new URLSearchParams(location.search).get('sel');
    if (sel) L.leads.sel = sel;
    preselecionarMapa(new URLSearchParams(location.search).get('vsel'));
  }
  else L.sessao = (await db.get('sessao_lider')) || null;
  if (!demo) await G().apagarAntigo(); // 0.8.8 (23)
}

async function sairLider(motivo = '', { apagarGuardado = false } = {}) {
  // 17.2: o Sair apaga o guardado do líder; sessão vencida guarda (o mesmo líder entra de novo; outro líder apaga no login)
  if (apagarGuardado) await G().apagarTudo();
  L.sessao = null;
  L.erroEntrar = motivo;
  L.vendedores = [];
  L.hoje.r = L.equipe.r = L.vend.r = L.mes.r = null; L.leads.lista = L.atencao.lista = null; L.leads.sel = L.atencao.sel = null;
  for (const st of [L.hoje, L.equipe, L.leads, L.atencao, L.vend, L.mes]) Object.assign(st, { chaveDados: '', em: null, semRede: false, atualizando: false, pedido: (st.pedido || 0) + 1 });
  limparMapa(); limparMapeamento();
  if (L.db && !L.demo) await L.db.del('sessao_lider');
  if (location.hash !== '#lider') location.hash = '#lider'; else desenharLider(L.tela, '', true);
}

// ---------- casca (menu lateral) ----------
function casca(aba, corpo) {
  const ab = L.alertasAbertos;
  const s = L.sessao.lider || {};
  return `<div class="lid">
<nav class="side" aria-label="Menu do líder"><div class="logo-l"><b>CT</b><span>CDT Externos</span></div>
${s.vende ? `<button type="button" class="ni ni-mais" data-l="lancar">${ic('plus')}Adicionar lead · Registrar venda</button>` : ''}
${ABAS.map(([id, icone, txt]) => `<a class="ni ${aba === id ? 'on' : ''}" href="#lider/${id}" ${aba === id ? 'aria-current="page"' : ''}>${ic(icone)}${txt}${id === 'atencao' && ab ? `<em aria-label="${ab} abertos">${ab}</em>` : ''}${id === 'mapeamento' ? '<span class="novo">novo</span>' : ''}</a>`).join('')}
${s.vende ? `<button type="button" class="ni" data-l="minha-carteira">${ic('address-book')}Minha carteira</button>` : ''}
<div class="me"><div class="a" aria-hidden="true">${esc(iniciais(s.nome || s.chave))}</div><div class="txt"><div style="font-weight:700;font-size:14px">${esc(s.nome || s.chave || '')}</div><div style="font-size:12px;color:#B9D3C4">${esc(s.unidade || '')}${L.demo ? ' · demo' : ''}</div><div class="ver-l">versão ${esc(VERSAO)}</div></div><button type="button" data-l="sair" aria-label="Sair do sistema do líder">${ic('logout')}</button></div>
</nav>
<main class="main">${corpo}${L.demo ? '<div class="note" style="text-align:center;margin-top:16px">Demonstração · dados fictícios</div>' : ''}</main></div>`;
}

function estadoCarga(st, recarregar) {
  if (st.erro) return `<div class="banner" style="background:#FDE3DF;color:#7E2214"><b>${esc(st.erro)}</b><div style="margin-top:8px"><button type="button" class="btn b-dark" data-l="${recarregar}">${ic('refresh')} Tentar novamente</button></div></div>`;
  return '';
}
const carregando = '<div class="card vazio">Carregando…</div>';

// ---------- Entrar (líder) ----------
function telaEntrarLider() {
  return `<div class="lid-entrar"><form class="card" id="l-form-entrar" novalidate>
<div class="row" style="gap:12px"><div class="logo" style="width:52px;height:52px;border-radius:16px;font-size:20px" aria-hidden="true">CT</div><div><h1 style="font-size:24px;font-weight:700">Sistema do líder</h1><div class="sub">Equipe externa · Cartão de TODOS</div></div></div>
<label class="lbl" for="l-chave" style="display:block">Sua chave de líder</label>
<div class="inp"><input id="l-chave" type="text" autocomplete="username" autocapitalize="characters" spellcheck="false" placeholder="Ex.: L01" required></div>
<label class="lbl" for="l-senha" style="display:block">Senha</label>
<div class="inp"><input id="l-senha" type="password" autocapitalize="none" autocorrect="off" spellcheck="false" autocomplete="current-password" placeholder="Senha" required></div>
<div id="l-erro-entrar" role="alert">${L.erroEntrar ? `<div class="banner banner-ruim">${esc(L.erroEntrar)}</div>` : ''}</div>
<button class="btn b-lime" type="submit" style="margin-top:16px">${ic('key')} Entrar</button>
<a href="#entrar" class="sub" style="display:block;text-align:center;margin-top:16px;min-height:44px;line-height:44px">Sou vendedor</a>
${L.demo ? '<div class="sub" style="text-align:center">Demonstração · dados fictícios</div>' : ''}
</form></div>`;
}

// ---------- Hoje ----------
const ROTULO_PER = { dia: 'do dia', semana: 'da semana', mes: 'do mês' };
function telaHoje() {
  const st = L.hoje;
  const d = data(st.data) || new Date();
  const topo = `<div class="top"><div><h1>Hoje</h1><div class="sub">${esc(diaLongo(d))}${st.r ? ` · ${esc(periodoTxt(st.r.periodo))}` : ''}</div>${selo(st)}</div>
<div class="row"><div class="seg2" role="group" aria-label="Período">${[['dia', 'Dia'], ['semana', 'Semana'], ['mes', 'Mês']].map(([k, t]) => `<button type="button" data-l="periodo" data-v="${k}" aria-pressed="${st.periodo === k}">${t}</button>`).join('')}</div>
<label class="chip-l">${ic('calendar')}<span class="sr">Data</span><input type="date" id="l-data-hoje" value="${esc(st.data)}"></label></div></div>`;
  if (!st.r) return topo + (estadoCarga(st, 'recarregar') || carregando);
  const r = st.r; const e = r.equipe || {}; const vs = r.vendedores || [];
  // Carteira, retornos e vencimentos são o retrato de AGORA, qualquer que seja a data escolhida.
  const agora = st.data !== hojeTxt() ? ' (agora)' : '';
  const metaS = num(e.meta_semana); const vendS = num(e.vendas_semana);
  const cards = `<div class="grid g5">
<div class="card dark"><div class="k">Vendas confirmadas ${ROTULO_PER[st.periodo]}</div><div class="n">${fmt(e.vendas_confirmadas)}</div><div class="s">${esc(soma(vs, 'vendas_confirmadas', e.vendas_confirmadas))}</div></div>
<div class="card"><div class="k">Semana até aqui</div><div class="n">${fmt(vendS)} <small>de ${fmt(metaS)}</small></div><div class="bar" style="margin-top:9px"><i style="width:${metaS ? Math.min(100, Math.round((vendS / metaS) * 100)) : 0}%"></i></div></div>
<div class="card lime"><div class="k">Faltam na semana</div><div class="n">${fmt(e.faltam_semana)}</div><div class="s">${esc(soma(vs, 'faltam_semana', e.faltam_semana))}</div></div>
<div class="card"><div class="k">Leads novos ${ROTULO_PER[st.periodo]}</div><div class="n">${fmt(e.leads_novos)}</div><div class="s">${esc(soma(vs, 'leads_novos', e.leads_novos))}</div></div>
<div class="card"><div class="k">Retornos hoje${agora}</div><div class="n">${fmt(e.retornos_hoje)}</div><div class="s">${num(e.retornos_atrasados) ? `<b style="color:#A8301F">${fmt(e.retornos_atrasados)} atrasados</b> · ` : ''}${esc(soma(vs, 'retornos_hoje', e.retornos_hoje))}</div></div></div>`;

  const situacao = (v) => {
    const sync = data(v.ultimo_sync_em);
    if (!sync || !mesmoDia(sync, new Date())) return '<span class="tag t-n" title="Pode ser falta de internet no celular">nada recebido hoje</span>';
    if (num(v.retornos_atrasados)) return '<span class="tag t-m">retorno atrasado</span>';
    return '<span class="tag t-g">em dia</span>';
  };
  const cols = [['leads_novos', 'Leads novos'], ['contatos', 'Contatos'], ['contatos_com_conversa', 'Com conversa'], ['visitas_validadas', 'Visitas conferidas'], ['vendas_lancadas', 'Vendas lançadas'], ['vendas_confirmadas', 'Vendas CTN'], ['perdidos', 'Perdidos'], ['carteira_ativa', 'Carteira'], ['retornos_hoje', 'Retornos hoje']];
  const tabela = `<div class="card"><div class="lbl">Por vendedor · ${esc(ROTULO_PER[st.periodo].replace('do ', '').replace('da ', ''))}</div><div class="rola"><table>
<thead><tr><th>Vendedor</th>${cols.map(([c, t]) => `<th>${t}${agora && ['carteira_ativa', 'retornos_hoje'].includes(c) ? ' (agora)' : ''}</th>`).join('')}<th>Último envio</th><th></th></tr></thead><tbody>
${vs.map((v) => `<tr><td>${avVend(v.chave, v.nome)}<b>${esc(v.nome)}</b></td>${cols.map(([c]) => `<td>${c === 'vendas_confirmadas' ? `<b>${fmt(v[c])}</b>` : c === 'vendas_lancadas' ? fmt(lancadas(v)) : c === 'carteira_ativa' ? `${fmt(v[c])}/${fmt(v.teto || 30)}` : fmt(v[c])}</td>`).join('')}<td>${esc(quandoL(v.ultimo_sync_em))}</td><td>${situacao(v)}</td></tr>`).join('')}
<tr class="total"><td style="padding-left:12px">Equipe</td>${cols.map(([c]) => `<td>${c === 'carteira_ativa' ? `${fmt(e[c])}/${fmt(e.teto)}` : c === 'vendas_lancadas' ? fmt(lancadas(e)) : fmt(e[c])}</td>`).join('')}<td></td><td></td></tr></tbody></table></div>
<div class="note">${esc(soma(vs, 'leads_novos', e.leads_novos))} leads novos · ${esc(soma(vs, 'contatos', e.contatos))} contatos · ${esc(soma(vs, 'vendas_confirmadas', e.vendas_confirmadas))} vendas confirmadas · ${esc(soma(vs, 'perdidos', e.perdidos))} perdidos</div></div>`;

  const topoF = Math.max(1, num(e.leads_novos), num(e.contatos_com_conversa));
  const barra = (t, v, cor) => `<div class="row" style="gap:8px;margin-bottom:8px"><span style="width:128px;font-size:12.5px">${t}</span><div class="bar" style="flex:1"><i style="width:${Math.round((num(v) / topoF) * 100)}%;background:${cor}"></i></div><b style="width:34px;text-align:right">${fmt(v)}</b></div>`;
  const vc = num(e.vendas_confirmadas); const pd = num(e.perdidos);
  const funil = `<div class="card"><div class="lbl">Funil ${ROTULO_PER[st.periodo]}</div>
${barra('Leads novos', e.leads_novos, '#9CC9AE')}${barra('Contatos com conversa', e.contatos_com_conversa, '#6DB38C')}${barra('Vendas lançadas', lancadas(e), '#4FA678')}${barra('Vendas confirmadas', e.vendas_confirmadas, '#2E8B57')}
<div class="note">Conversão = vendas ÷ (vendas + perdidos) = ${fmt(vc)} ÷ (${fmt(vc)} + ${fmt(pd)}) = ${pct(e.conversao)} · encerrados ficam fora</div></div>`;
  const carteira = `<div class="card"><div class="lbl">Carteira agora${agora ? ' · retrato de hoje, não da data escolhida' : ''}</div>
<div class="row" style="justify-content:space-between"><b>${fmt(e.carteira_ativa)} de ${fmt(e.teto)}</b><span class="sub">${esc(soma(vs, 'carteira_ativa', e.carteira_ativa))}</span></div>
<div class="bar" style="margin:8px 0 12px"><i style="width:${num(e.teto) ? Math.min(100, Math.round((num(e.carteira_ativa) / num(e.teto)) * 100)) : 0}%"></i></div>
<table><tbody><tr><td>Vencem em 3 dias úteis</td><td><b>${fmt(e.vence_em_3_dias)}</b></td><td class="sub">${esc(soma(vs, 'vence_em_3_dias', e.vence_em_3_dias))}</td></tr>
<tr><td>Sem contato há 5 dias</td><td><b>${fmt(e.sem_contato_5_dias)}</b></td><td class="sub">${esc(soma(vs, 'sem_contato_5_dias', e.sem_contato_5_dias))}</td></tr>
<tr><td>Conflitos</td><td><b>${fmt(e.conflitos)}</b></td><td class="sub">${esc(soma(vs, 'conflitos', e.conflitos))}</td></tr></tbody></table></div>`;

  const abertos = (st.alertas || []).filter((a) => a.status === 'aberto');
  const atencao = `<div class="card"><div class="row" style="justify-content:space-between"><div class="lbl" style="margin:0">Atenção</div><span class="tag ${abertos.length ? 't-q' : 't-g'}">${abertos.length} ${abertos.length === 1 ? 'aberto' : 'abertos'}</span></div>
<div style="font-size:13px;margin-top:10px">${abertos.slice(0, 5).map((a) => `<a href="#lider/atencao" data-l="ver-alerta" data-id="${esc(a.alerta_id)}" class="row" style="gap:8px;margin-bottom:9px;align-items:flex-start"><span class="ponto" style="background:${a.gravidade === 'alta' ? '#E5533D' : '#F2A93B'}"></span><div><b>${esc(nomeAlerta(a.tipo))}</b><br><span class="sub">${esc(nomeVend(a.vendedor, a.vendedor_nome))} · ${esc(quandoL(a.criado_em))}</span></div></a>`).join('') || '<div class="sub">Nada aberto.</div>'}
${abertos.length > 5 ? `<a href="#lider/atencao" class="sub">e mais ${abertos.length - 5}…</a>` : ''}</div></div>`;
  const mes = r._mes || (st.periodo === 'mes' ? r.periodo : null);
  const proj = `<div class="card dark"><div class="k">Projeção do mês</div><div class="n">${e.projecao_mes == null ? '—' : fmt(e.projecao_mes)} <small>de ${fmt(e.meta_mes)}</small></div>
<div class="bar" style="margin-top:10px;background:rgba(255,255,255,.18)"><i style="width:${num(e.meta_mes) && e.projecao_mes != null ? Math.min(100, Math.round((e.projecao_mes / e.meta_mes) * 100)) : 0}%;background:#C8F04D"></i></div>
<div class="s" style="margin-top:9px;color:#DDEBE2">${mes && e.projecao_mes != null ? `${fmt(e.vendas_mes)} vendas ÷ ${fmt(mes.dias_uteis_passados)} dias úteis × ${fmt(mes.dias_uteis)} dias úteis = ${fmt(e.projecao_mes)}` : `${fmt(e.vendas_mes)} vendas confirmadas no mês até aqui`}</div>
<div class="s" style="color:#B9D3C4">${vs.some((v) => v.meta_mes != null) ? `Meta do mês = soma das metas mensais (${esc(soma(vs, 'meta_mes', e.meta_mes))}) · detalhe na aba Mês` : 'Meta do mês só informativa (meta da semana × semanas)'}</div></div>`;

  return topo + estadoCarga(st, 'recarregar') + cards + `<div class="grid g2a" style="margin-top:14px"><div class="grid">${tabela}<div class="grid g2b">${funil}${carteira}</div></div><div class="grid" style="align-content:start">${atencao}${proj}</div></div>`;
}
function periodoTxt(p) { return p ? (p.inicio === p.fim ? `dia ${dataBR(p.inicio)}` : `${dataBR(p.inicio)} a ${dataBR(p.fim)} · ${fmt(p.dias_uteis_passados)} de ${fmt(p.dias_uteis)} dias úteis`) : ''; }

// ---------- Equipe ----------
function telaEquipe() {
  const st = L.equipe;
  const topo = `<div class="top"><div><h1>Equipe</h1><div class="sub">${st.r ? `Semana ${esc(periodoTxt(st.r.periodo))}` : 'Semana'} · comparativo visível só para o líder e a gestão</div>${selo(st)}</div>
<label class="chip-l">${ic('calendar')}<span class="sr">Semana da data</span><input type="date" id="l-data-equipe" value="${esc(st.data)}"></label></div>`;
  if (!st.r) return topo + (estadoCarga(st, 'recarregar') || carregando);
  const e = st.r.equipe || {}; const vs = st.r.vendedores || [];
  const linha = (v, tot) => {
    const meta = num(v.meta_semana); const vend = num(v.vendas_semana);
    const p = meta ? Math.min(100, Math.round((vend / meta) * 100)) : 0;
    return `<td><div class="row" style="justify-content:flex-end;gap:8px"><div class="bar" style="width:70px"><i style="width:${p}%"></i></div><b>${fmt(vend)}</b> de ${fmt(meta)}</div></td>
<td>${num(v.faltam_semana) ? `<b style="color:${tot ? 'inherit' : '#A8301F'}">${fmt(v.faltam_semana)}</b>` : '<span class="tag t-g">meta atingida</span>'}</td>
<td>${fmt(lancadas(v))}</td><td>${fmt(v.carteira_ativa)}/${fmt(v.teto || 30)}</td>
<td>${num(v.vence_em_3_dias) && !tot ? `<span class="tag t-m">${fmt(v.vence_em_3_dias)}</span>` : fmt(v.vence_em_3_dias)}</td>
<td>${num(v.sem_contato_5_dias) >= 5 && !tot ? `<span class="tag t-q">${fmt(v.sem_contato_5_dias)}</span>` : fmt(v.sem_contato_5_dias)}</td>
<td>${fmt(v.conflitos)}</td><td>${fmt(v.retornos_atrasados)}</td>
<td>${v.vendas_doc_pendente == null ? '—' : num(v.vendas_doc_pendente) && !tot ? `<span class="tag t-m">${fmt(v.vendas_doc_pendente)}</span>` : fmt(v.vendas_doc_pendente)}</td><td>${tot ? '' : esc(quandoL(v.ultimo_sync_em))}</td>`;
  };
  const tabela = `<div class="card"><div class="rola"><table><thead><tr><th>Vendedor</th><th>Vendas × meta</th><th>Faltam</th><th>Vendas lançadas (aguardam CTN)</th><th>Carteira</th><th>Vence em 3 dias</th><th>Sem contato 5 dias</th><th>Conflitos</th><th>Retornos atrasados</th><th title="Vendas do mês com comprovante, documento, KYC ou formulário pendente">Doc. pendente</th><th>Último envio</th></tr></thead><tbody>
${vs.map((v) => `<tr><td>${avVend(v.chave, v.nome)}<b>${esc(v.nome)}</b></td>${linha(v)}</tr>`).join('')}
<tr class="total"><td style="padding-left:12px">Equipe</td>${linha(e, true)}</tr></tbody></table></div>
<div class="note">Carteira, vence em 3 dias, sem contato, conflitos e retornos atrasados: retrato de agora${st.data !== hojeTxt() ? ', não da semana escolhida' : ''}.</div><div class="note" style="margin-top:4px">${esc(soma(vs, 'vendas_semana', e.vendas_semana))} vendas de ${esc(soma(vs, 'meta_semana', e.meta_semana))} de meta · faltam ${esc(soma(vs, 'faltam_semana', e.faltam_semana))} · carteira ${esc(soma(vs, 'carteira_ativa', e.carteira_ativa))} · vencem em 3 dias ${esc(soma(vs, 'vence_em_3_dias', e.vence_em_3_dias))} · sem contato 5 dias ${esc(soma(vs, 'sem_contato_5_dias', e.sem_contato_5_dias))}${e.vendas_doc_pendente != null ? ` · vendas do mês com documentação pendente ${esc(soma(vs, 'vendas_doc_pendente', e.vendas_doc_pendente))}` : ''}</div></div>`;
  const cards = `<div class="grid g3" style="margin-top:14px">${vs.map((v) => {
    const alerta = num(v.retornos_atrasados) || num(v.sem_contato_5_dias) >= 5 || !mesmoDia(data(v.ultimo_sync_em) || new Date(0), new Date());
    const pontos = [];
    if (num(v.retornos_atrasados)) pontos.push(`${fmt(v.retornos_atrasados)} retornos atrasados`);
    if (num(v.sem_contato_5_dias)) pontos.push(`${fmt(v.sem_contato_5_dias)} leads sem contato há 5 dias`);
    if (num(v.vence_em_3_dias)) pontos.push(`${fmt(v.vence_em_3_dias)} vencem em 3 dias úteis`);
    if (num(v.conflitos)) pontos.push(`${fmt(v.conflitos)} em conflito`);
    if (!mesmoDia(data(v.ultimo_sync_em) || new Date(0), new Date())) pontos.push(`último envio ${quandoL(v.ultimo_sync_em)}`);
    const meta = num(v.meta_semana);
    return `<div class="card" ${alerta ? 'style="background:#FDE9E5"' : ''}><div class="row" style="margin-bottom:10px">${avVend(v.chave, v.nome).replace('margin-right:10px', '')}<div><b>${esc(v.nome)}</b><div class="sub">${fmt(v.vendas_semana)} de ${fmt(meta)} na semana · faltam ${fmt(v.faltam_semana)}</div></div></div>
<div class="bar"><i style="width:${meta ? Math.min(100, Math.round((num(v.vendas_semana) / meta) * 100)) : 0}%"></i></div>
<div style="font-size:13px;line-height:1.5;margin-top:10px">${pontos.length ? pontos.map(esc).join(' · ') : 'Tudo em dia.'}</div></div>`;
  }).join('')}</div>`;
  return topo + estadoCarga(st, 'recarregar') + tabela + cards;
}

// ---------- Leads ----------
function telaLeads() {
  const st = L.leads;
  const opV = [['', 'Todos os vendedores'], ...L.vendedores.map((v) => [v.chave, v.nome])];
  const opS = [['', 'Todos os status'], ...Object.entries(STATUS).map(([k, [t]]) => [k, t])];
  const filtros = `<form class="row" id="l-form-busca" style="flex-wrap:wrap;margin-bottom:12px" novalidate>
<label class="campo" style="flex:1;min-width:200px">${ic('search')}<span class="sr">Buscar</span><input id="l-busca" type="search" placeholder="Nome, telefone ou bairro" value="${esc(st.busca)}"></label>
<label class="campo"><span class="sr">Vendedor</span><select id="l-f-vend">${opV.map(([k, t]) => `<option value="${esc(k)}" ${st.vendedor === k ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></label>
<label class="campo"><span class="sr">Status</span><select id="l-f-status">${opS.map(([k, t]) => `<option value="${esc(k)}" ${st.status === k ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></label>
<button class="btn b-dark" type="submit">${ic('search')} Buscar</button></form>`;
  const topo = `<div class="top"><div><h1>Leads</h1><div class="sub">Ficha com CPF completo: só o líder vê</div>${selo(st)}</div></div>`;
  if (!st.lista) return topo + filtros + (estadoCarga(st, 'recarregar') || carregando);
  const lista = st.lista;
  const contagem = {};
  lista.forEach((l) => { const s = normSt(l.status); contagem[s] = (contagem[s] || 0) + 1; });
  const partes = Object.entries(contagem).map(([k, n]) => `${n} ${esc((STATUS[k] || [k])[0])}`); // status vem do servidor: escapar
  const tabela = `<div class="card">${filtros}<div class="rola"><table><thead><tr><th>Nome · bairro</th><th class="esq">Vendedor</th><th class="esq">Temperatura</th><th class="esq">Status</th><th>Vence em</th></tr></thead><tbody>
${lista.map((l) => `<tr class="clica ${st.sel === l.lead_id ? 'sel' : ''}" data-l="abrir-lead" data-id="${esc(l.lead_id)}" tabindex="0" aria-label="Abrir ${esc(l.nome)}"><td><b>${esc(l.nome)}</b><div class="sub" style="font-size:12px">${esc(l.bairro || '')}</div></td><td class="esq">${esc(nomeVend(l.vendedor, l.vendedor_nome))}</td><td class="esq">${tagTemp(l.temperatura)}</td><td class="esq">${tagStatus(l.status, true)}</td><td>${['ativo', 'conflito'].includes(l.status) ? `${fmt(l.dias_para_vencer)} ${num(l.dias_para_vencer) === 1 ? 'dia' : 'dias'}` : '—'}</td></tr>`).join('') || '<tr><td colspan="5" class="vazio">Nenhum lead com esse filtro.</td></tr>'}
</tbody></table></div>
<div class="note">${lista.length ? `${partes.join(' + ')} = ${lista.length} ${lista.length === 1 ? 'lead' : 'leads'}` : ''}${num(st.total) > lista.length ? ` · mostrando ${lista.length} de ${fmt(st.total)}; refine a busca` : ''}</div></div>`;
  const l = lista.find((x) => x.lead_id === st.sel);
  return topo + estadoCarga(st, 'recarregar') + `<div class="grid g2b" style="align-items:start">${tabela}${l ? fichaLead(l) : '<div class="card vazio ficha">Escolha um lead na lista para ver a ficha.</div>'}</div>`;
}

function fichaLead(l) {
  const vida = ['ativo', 'conflito'].includes(l.status) ? `dia ${fmt(Math.max(0, 10 - num(l.dias_para_vencer)))} de 10 úteis · vence ${dataBR(l.vence_em)}` : '—';
  const cpf = soDigitos(l.cpf);
  const cpfTxt = cpf.length === 11 ? `${cpf.slice(0, 3)}.${cpf.slice(3, 6)}.${cpf.slice(6, 9)}-${cpf.slice(9)}` : '';
  const st = normSt(l.status);
  const vendaEm = data(l.venda_em);
  const desf = st === 'perdido' ? `Perdido · ${l.motivo_perda === 'Outro (descrever)' ? l.motivo_texto : l.motivo_perda}` : st === 'venda_confirmada' ? `Venda CTN ${dataBR(l.venda_data_ctn)}${l.matricula ? ` · matrícula ${l.matricula}` : ''}` : st === 'venda' ? `Venda lançada${vendaEm ? ` ${dataBR(l.venda_em)} ${hora(vendaEm)}` : ''}${l.matricula ? ` · matrícula ${l.matricula}` : ''} · aguardando o CTN` : '—';
  const caixa = (k, v, extra = '') => `<div class="caixa"><div class="k">${k}</div><b ${extra}>${v}</b></div>`;
  const botoes = [];
  if (['venda', 'ativo'].includes(st)) botoes.push(`<button type="button" class="btn b-dark" data-l="confirmar-venda" data-id="${esc(l.lead_id)}">${ic('file-certificate')} Confirmar venda</button>`);
  // 14.7: venda lançada (ainda não confirmada no CTN) pode ser recusada com motivo; volta para ativo.
  if (st === 'venda') botoes.push(`<button type="button" class="btn b-out" data-l="recusar-venda" data-id="${esc(l.lead_id)}" style="color:#A8301F">${ic('ban')} Recusar venda</button>`);
  if (l.status === 'conflito') botoes.push(`<button type="button" class="btn b-dark" data-l="conflito" data-id="${esc(l.lead_id)}">${ic('arrows-exchange')} Resolver conflito</button>`);
  if (['ativo', 'venda', 'devolvido_gestao'].includes(st)) botoes.push(`<button type="button" class="btn b-out" data-l="transferir" data-id="${esc(l.lead_id)}">${ic('arrow-right')} Transferir</button>`);
  return `<div class="card ficha" aria-label="Ficha do lead">
<div class="row" style="justify-content:space-between;align-items:flex-start"><div class="row"><span class="av" style="width:48px;height:48px;border-radius:15px;font-size:16px;background:#FDE3DF;color:#A8301F">${esc(iniciais(l.nome))}</span><div><div style="font-size:20px;font-weight:700">${esc(l.nome)}</div><div class="sub">${esc([l.endereco, l.bairro, l.cep ? `CEP ${cepBonito(l.cep)}` : ''].filter(Boolean).join(' · '))}</div></div></div>
<button type="button" class="btn b-out" data-l="fechar-ficha" aria-label="Fechar ficha" style="padding:0 10px">${ic('x')}</button></div>
<div class="row" style="margin:10px 0 12px;gap:6px">${tagStatus(l.status)}${tagTemp(l.temperatura)}${l.tipo_venda === 'migracao' ? '<span class="tag t-f">migração</span>' : ''}${l.origem === 'porta' ? `<span class="tag t-m">residência do CTN${l.matricula_ctn ? ` · ${esc(l.matricula_ctn)}` : ''}</span>` : l.origem === 'indicacao' ? '<span class="tag t-f">indicação</span>' : ''}${l.autorizou_contato ? '<span class="tag t-g">autorizou contato</span>' : '<span class="tag t-n">não autorizou</span>'}</div>
<div class="grid" style="grid-template-columns:1fr 1fr;gap:8px">
${caixa('Telefone', esc(telefoneBonito(l.telefone)))}${caixa('CPF (só líder)', cpfTxt ? esc(cpfTxt) : `<span style="color:#5E6F65;font-weight:500">${l._cpf_pela_rede ? 'buscando no servidor…' : 'não registrado'}</span>`, cpfTxt ? 'class="cpf"' : '')}
${caixa('Vendedor', esc(`${nomeVend(l.vendedor, l.vendedor_nome)} · ${l.vendedor}`))}${caixa('Canal', esc(l.canal || '—'))}
${caixa('Vida útil', esc(vida))}${caixa('Retorno', esc(l.voltar_em ? `${quandoL(l.voltar_em)} · ${l.voltar_tipo || ''}` : '—'))}
${caixa('Registrado em', esc(quandoL(l.criado_em)))}${caixa('Último contato', esc(quandoL(l.ultimo_contato_em)))}
${caixa('Dependentes', esc(l.dependentes === '' || l.dependentes == null ? '—' : String(l.dependentes)))}${caixa('Necessidade', esc(l.necessidade || '—'))}
${l.email ? caixa('E-mail', esc(l.email)) : ''}${l.observacao ? caixa('Observação', esc(l.observacao)) : ''}
</div>
${caixa('Desfecho', esc(desf)).replace('class="caixa"', 'class="caixa" style="margin-top:8px"')}
${blocoDocs(l, st)}
${botoes.length ? `<div class="row" style="flex-wrap:wrap;margin-top:14px">${botoes.join('')}</div>` : ''}
<div class="lbl" style="margin-top:16px">Linha do tempo</div>
<div class="tl-l">${(l.historico || []).map((h) => `<div><b>${esc(quandoL(h.em))}</b> · ${esc(h.texto)}</div>`).join('') || '<div class="sub">Sem histórico.</div>'}</div></div>`;
}

/**
 * 18.2: documentação da venda na ficha (lead com venda lançada ou confirmada): os 4 marcadores, que o líder pode marcar
 * (lider_venda_docs). Servidor sem os campos doc_* (0.8.2): marcadores pendentes e travados até a atualização.
 */
function blocoDocs(l, st) {
  if (!(l.tem_venda || st === 'venda' || st === 'venda_confirmada')) return '';
  const temCampos = l.doc_em !== undefined;
  const v = { lead_id: l.lead_id, nome: l.nome, situacao: st === 'venda_confirmada' ? 'confirmada' : 'aguardando_ctn', docs: docsDoServidor(l) };
  const pend = docPendente(v.docs);
  return `<div class="lbl" style="margin-top:14px">Documentação da venda</div>
${htmlMarcadores(v, { atributo: 'data-l', acao: 'venda-doc', travado: !temCampos || L.docsSalvando === l.lead_id })}
<div class="note" style="margin-top:6px">${!temCampos ? 'Marcação disponível depois da atualização do servidor (0.8.3).' : L.docsSalvando === l.lead_id ? 'Salvando…' : pend ? `${DOCS.filter(([k]) => !v.docs[k]).map(([, t]) => t).join(', ')}: pendente` : 'Documentação completa'}</div>`;
}

// ---------- Atenção ----------
// 0.8.5: o tipo é a chave gravada na planilha e não muda; na tela, o nome pede conferência em vez de acusar.
const NOME_ALERTA = {
  'Visita marcada sem ir': 'Retorno marcado sem registro',
  'Visita registrada sem passar no endereço': 'Visita a confirmar: rota longe do endereço',
  'Check-in fora do endereço': 'Check-in a confirmar: longe do endereço',
  'Check-in fora do endereço (aparelho da gestão)': 'Check-in a confirmar: longe do endereço (aparelho da gestão)',
};
export const nomeAlerta = (t) => NOME_ALERTA[t] || String(t || '');
const ICONE_ALERTA = (t) => (/cpf/i.test(t) ? 'alert-circle' : /telefone/i.test(t) ? 'copy' : /aparelho|celular/i.test(t) ? 'device-mobile-off' : /visita/i.test(t) ? 'calendar-x' : /contato|vence|vida/i.test(t) ? 'hourglass-high' : /interna/i.test(t) ? 'arrows-exchange' : 'alert-triangle');
function telaAtencao() {
  const st = L.atencao;
  const lista = st.lista || [];
  const abertos = lista.filter((a) => a.status === 'aberto');
  const alta = abertos.filter((a) => a.gravidade === 'alta').length;
  const topo = `<div class="top"><div><h1>Atenção</h1><div class="sub">${esc(diaLongo(new Date()))} · só o líder vê; o vendedor nunca vê estes alertas</div>${selo(st)}</div>
<div class="row">${st.lista && st.status !== 'resolvido' ? `<span class="tag t-q" style="padding:7px 12px;font-size:12.5px">${alta} alta</span><span class="tag t-m" style="padding:7px 12px;font-size:12.5px">${abertos.length - alta} média</span>` : ''}
<div class="seg2" role="group" aria-label="Quais alertas">${[['aberto', 'Abertos'], ['resolvido', 'Resolvidos'], ['todos', 'Todos']].map(([k, t]) => `<button type="button" data-l="alertas-status" data-v="${k}" aria-pressed="${st.status === k}">${t}</button>`).join('')}</div></div></div>`;
  if (!st.lista) return topo + (estadoCarga(st, 'recarregar') || carregando);
  const porTipo = {};
  lista.forEach((a) => { const t = nomeAlerta(a.tipo); porTipo[t] = (porTipo[t] || 0) + 1; });
  const tipos = Object.entries(porTipo);
  const cartoes = lista.map((a) => `<button type="button" class="card" data-l="ver-alerta" data-id="${esc(a.alerta_id)}" style="display:block;width:100%;padding:0;overflow:hidden;margin-bottom:10px;text-align:left;${st.sel === a.alerta_id ? 'box-shadow:0 0 0 2px #0F3D2E,0 2px 12px rgba(15,61,46,.07)' : ''}">
<div style="height:5px;background:${a.status !== 'aberto' ? '#CBD6C8' : a.gravidade === 'alta' ? '#E5533D' : '#F2A93B'}"></div>
<div class="alerta-item"><span style="color:${a.gravidade === 'alta' ? '#A8301F' : '#8A5A00'}">${ic(ICONE_ALERTA(a.tipo))}</span><div style="flex:1;min-width:0"><b style="font-size:14.5px">${esc(nomeAlerta(a.tipo))}</b><div class="sub" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(nomeVend(a.vendedor, a.vendedor_nome))} · ${esc(quandoL(a.criado_em))}${a.status !== 'aberto' ? ' · resolvido' : ''}</div></div>${ic('chevron-right')}</div></button>`).join('') || '<div class="card vazio">Nenhum alerta aqui.</div>';
  const resumo = tipos.length ? `<div class="card" style="margin-top:4px"><div class="lbl">Por tipo</div><table><tbody>${tipos.map(([t, n]) => `<tr><td>${esc(t)}</td><td><b>${n}</b></td></tr>`).join('')}<tr class="total"><td>Total</td><td>${lista.length}</td></tr></tbody></table>${tipos.length > 1 ? `<div class="note">${tipos.map(([, n]) => n).join(' + ')} = ${lista.length}</div>` : ''}</div>` : '';
  const a = lista.find((x) => x.alerta_id === st.sel) || lista[0];
  return topo + estadoCarga(st, 'recarregar') + `<div class="grid g2c" style="align-items:start"><div>${cartoes}${resumo}</div>${a ? detalheAlerta(a) : '<div class="card vazio">Sem alerta selecionado.</div>'}</div>`;
}

function detalheAlerta(a) {
  const caixa = (k, v) => `<div class="caixa"><div class="k">${k}</div><b>${v}</b></div>`;
  return `<div class="card ficha" style="padding:20px 22px"><div class="row" style="justify-content:space-between"><div class="lbl" style="margin:0">Alerta selecionado</div><span class="tag ${a.status !== 'aberto' ? 't-g' : a.gravidade === 'alta' ? 't-q' : 't-m'}">${a.status !== 'aberto' ? 'resolvido' : esc(a.gravidade === 'media' ? 'média' : a.gravidade)}</span></div>
<div style="font-size:21px;font-weight:700;margin:8px 0 4px">${esc(nomeAlerta(a.tipo))}</div>
<div class="sub" style="font-size:14px">${esc(a.texto || '')}</div>
<div class="grid" style="grid-template-columns:1fr 1fr;margin-top:14px;gap:8px">${caixa('Vendedor', esc(`${nomeVend(a.vendedor, a.vendedor_nome) || '—'}${a.vendedor ? ` · ${a.vendedor}` : ''}`))}${caixa('Aberto em', esc(quandoL(a.criado_em)))}
${a.status !== 'aberto' ? caixa('Resolvido', esc(`${quandoL(a.resolvido_em)} · ${a.resolvido_por || ''}`)) + (a.nota ? caixa('Nota', esc(a.nota)) : '') : ''}</div>
${a.lead_id ? `<div class="row" style="margin-top:14px"><button type="button" class="btn b-out" data-l="ver-lead" data-id="${esc(a.lead_id)}">${ic('list-search')} Ver lead</button></div>` : ''}
${a.status === 'aberto' ? `<label class="lbl" for="l-nota" style="display:block;margin-top:16px">Nota (o que foi feito)</label><div class="campo claro"><textarea id="l-nota" rows="2" placeholder="Ex.: conversei com o vendedor; endereço corrigido"></textarea></div>
<div class="row" style="margin-top:12px"><button type="button" class="btn b-dark" data-l="resolver-alerta" data-id="${esc(a.alerta_id)}">${ic('circle-check')} Marcar como resolvido</button></div>` : ''}
<div class="note">O alerta é um pedido de conferência, não uma conclusão, e só o líder vê. Resolver não muda o lead: use "Ver lead" para agir nele.</div></div>`;
}

// ---------- Vendedores ----------
function telaVendedores() {
  const st = L.vend;
  const topo = `<div class="top"><div><h1>Vendedores</h1><div class="sub">Senha, aparelho e último envio · só vendedores da sua unidade</div>${selo(st)}</div></div>`;
  if (!st.r) return topo + (estadoCarga(st, 'recarregar') || carregando);
  const vs = st.r.vendedores || [];
  const ativos = vs.filter((v) => v.ativo !== false && v.ativo !== 'false').length;
  const linkTag = (v) => (v.link_cadastro === undefined ? '<span class="sub">—</span>' : v.link_cadastro ? `<span class="tag t-g" title="${esc(v.link_cadastro)}">cadastrado</span>` : '<span class="tag t-q">sem link</span>');
  return topo + estadoCarga(st, 'recarregar') + `<div class="card"><div class="rola"><table><thead><tr><th>Vendedor</th><th class="esq">Chave</th><th class="esq">Situação</th><th>Meta do mês</th><th class="esq">Link oficial</th><th>Carteira</th><th>Último envio</th><th></th></tr></thead><tbody>
${vs.map((v) => `<tr><td>${avVend(v.chave, v.nome)}<b>${esc(v.nome)}</b></td><td class="esq">${esc(v.chave)}</td><td class="esq">${v.ativo === false || v.ativo === 'false' ? '<span class="tag t-n">inativo</span>' : '<span class="tag t-g">ativo</span>'}</td><td>${v.meta_mes == null ? '—' : fmt(v.meta_mes)}</td><td class="esq">${linkTag(v)}</td><td>${fmt(v.carteira_ativa)}/${fmt(v.teto || 30)}</td><td>${esc(quandoL(v.ultimo_sync_em))}</td>
<td><div class="row" style="justify-content:flex-end"><button type="button" class="btn b-out" data-l="ajustar-vendedor" data-id="${esc(v.chave)}">${ic('settings')} Ajustar</button><button type="button" class="btn b-out" data-l="definir-senha" data-id="${esc(v.chave)}">${ic('key')} Definir senha</button><button type="button" class="btn b-out" data-l="liberar-aparelho" data-id="${esc(v.chave)}">${ic('device-mobile')} Liberar aparelho</button></div></td></tr>`).join('')}
</tbody></table></div><div class="note">${ativos} ativos de ${vs.length} · carteira ${esc(soma(vs, 'carteira_ativa'))}${vs.some((v) => v.meta_mes != null) ? ` · meta do mês ${esc(soma(vs, 'meta_mes'))}` : ''}</div></div>
<div class="grid g2b" style="margin-top:14px"><div class="card"><div class="lbl">Definir senha</div><div style="font-size:13.5px;line-height:1.5">4 letras ou números, ou mais. Passe a senha ao vendedor pessoalmente ou por ligação; não envie por grupo.</div></div>
<div class="card"><div class="lbl">Liberar aparelho</div><div style="font-size:13.5px;line-height:1.5">Use quando o vendedor trocar de celular. O próximo celular em que ele entrar fica vinculado; o antigo deixa de entrar.</div></div>
<div class="card"><div class="lbl">Ajustar</div><div style="font-size:13.5px;line-height:1.5">Meta do mês, ativo ou inativo e o link oficial de cadastro (o botão "Cadastrar agora" do vendedor abre este link). Sem link, o vendedor vê "Peça ao líder o seu link oficial".</div></div></div>`;
}

// ---------- Mês e Ranking (14.7) ----------
// v0.6.2 (Igor 16/12: "não copiar a forma que as informações aparecem… se atualize para entender como os dashboards
// modernos fazem"): cartão de progresso com o esperado até hoje, gráfico acumulado do mês (realizado, esperado e
// projeção), bullet por vendedor com o detalhe ao tocar, e a conta ("as partes somam o total") recolhida em
// "Como calculamos". Cores só da paleta do app (verde-escuro, verde, limão e cinzas); vendedor se distingue pelo nome.
const SITUACAO = { acima: ['Acima do esperado', 't-g'], no_ritmo: ['Dentro do esperado', 't-m'], abaixo: ['Abaixo do esperado', 't-q'] };
const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const nomeMes = (m) => { const [a, n] = String(m).split('-').map(Number); return `${MESES[(n || 1) - 1]} de ${a}`; };
const dec = (v) => (v == null || v === '' ? '—' : fmt(v, 1));
const tagSit = (s) => { const [t, c] = SITUACAO[s] || ['Sem meta individual', 't-n']; return `<span class="tag ${c}">${t}</span>`; };
const pl = (n, um, muitos) => `${fmt(n)} ${num(n) === 1 ? um : muitos}`;
// Cores do gráfico (as mesmas do app: app.css/lider.css). Texto nunca usa a cor da série.
const COR_G = { real: '#0F3D2E', area: '#2E8B57', proj: '#2E8B57', esperado: '#8A9A90', grade: '#EEF1EB', eixo: '#DDE5D9', texto: '#5E6F65', dia: '#9CC9AE' };
/** Data enviada ao servidor para o mês escolhido: hoje (mês atual) ou o último dia do mês (meses passados). */
function dataDoMes(m) {
  if (m === mesTxt()) return hojeTxt();
  const [a, n] = m.split('-').map(Number);
  return hojeTxt(new Date(a, n, 0));
}
/**
 * Completa no app o que o servidor ainda não mandar (mesmas fórmulas do 14.7). O atingimento é sempre
 * calculado aqui (vendas ÷ meta), para não depender de o servidor mandar fração ou porcentagem.
 */
function completarMes(v, per) {
  const o = { ...v };
  const rest = per && per.dias_uteis_restantes != null ? num(per.dias_uteis_restantes) : Math.max(0, num(per && per.dias_uteis) - num(per && per.dias_uteis_passados));
  o.vendas_mes = num(v.vendas_mes ?? v.vendas_confirmadas);
  const meta = v.meta_mes == null ? null : num(v.meta_mes);
  const du = num(per && per.dias_uteis); const dp = num(per && per.dias_uteis_passados);
  o._ating = meta ? o.vendas_mes / meta : null;
  if (meta != null) {
    if (o.referencia_ate_hoje == null && du && meta) o.referencia_ate_hoje = Math.round(((meta * dp) / du) * 10) / 10;
    if (o.situacao == null && meta && o.referencia_ate_hoje != null) o.situacao = o.vendas_mes >= o.referencia_ate_hoje ? 'acima' : o.vendas_mes >= 0.85 * o.referencia_ate_hoje ? 'no_ritmo' : 'abaixo';
    if (o.faltam == null) o.faltam = Math.max(0, meta - o.vendas_mes);
    if (o.ritmo_necessario == null && meta) o.ritmo_necessario = !o.faltam ? 0 : rest > 0 ? Math.round((o.faltam / rest) * 10) / 10 : null;
  }
  if (o.media_dia == null && num(o.dias_trabalhados)) o.media_dia = Math.round((o.vendas_mes / num(o.dias_trabalhados)) * 10) / 10;
  return o;
}
function topoMes(titulo, sub) {
  const st = L.mes;
  return `<div class="top"><div><h1>${titulo}</h1><div class="sub">${esc(nomeMes(st.mes))}${st.r && st.r.periodo ? ` · ${fmt(st.r.periodo.dias_uteis_passados)} de ${fmt(st.r.periodo.dias_uteis)} dias úteis` : ''} · ${sub}</div>${selo(st)}</div>
<label class="chip-l">${ic('calendar')}<span class="sr">Mês</span><input type="month" id="l-mes" value="${esc(st.mes)}" max="${mesTxt()}"></label></div>`;
}

/** Os dados do mês já completados: equipe, vendedores (na ordem das vendas), período e dias úteis. */
function dadosMes(r) {
  const per = { ...(r.periodo || {}), ...(r.mes || {}) }; // r.mes = bloco do mês do servidor (14.11), com os dias úteis restantes
  const vs = (r.vendedores || []).map((v, i) => ({ ...completarMes(v, per), _i: i }));
  const eq = r.equipe || {};
  const e = completarMes({ ...eq, meta_mes: eq.meta_mes != null ? eq.meta_mes : vs.reduce((s, v) => s + num(v.meta_mes), 0) }, per);
  if (eq.vendas_mes == null) e.vendas_mes = vs.reduce((s, v) => s + num(v.vendas_mes), 0);
  const ordem = vs.slice().sort((a, b) => b.vendas_mes - a.vendas_mes || a._i - b._i);
  const du = num(per.dias_uteis); const dp = num(per.dias_uteis_passados);
  return { per, vs, e, ordem, du, dp, rest: per.dias_uteis_restantes != null ? num(per.dias_uteis_restantes) : Math.max(0, du - dp) };
}

// Feriados nacionais de data fixa (FERIADOS do servidor só tem os nacionais, 14.8): servem só para pôr cada dia no eixo.
const FERIADOS_FIXOS = ['01-01', '04-21', '05-01', '09-07', '10-12', '11-02', '11-15', '11-20', '12-25'];
function diasUteisLista(per) {
  const ini = data(per.inicio); const fim = data(per.fim);
  if (!ini || !fim) return [];
  const out = [];
  for (const d = new Date(ini); d <= fim; d.setDate(d.getDate() + 1)) {
    const t = hojeTxt(d);
    if (d.getDay() !== 0 && d.getDay() !== 6 && !FERIADOS_FIXOS.includes(t.slice(5))) out.push(t);
  }
  return out;
}
/** Largura do gráfico em px, igual à do cartão (o SVG desenha 1:1 e o texto fica sempre do mesmo tamanho). */
function larguraGrafico() {
  const vw = (typeof window !== 'undefined' && window.innerWidth) || 1280; // mesma régua do @media (900 px)
  const de = typeof document !== 'undefined' && document.documentElement;
  const w = (de && de.clientWidth) || vw; // sem a barra de rolagem
  if (vw < 900) return Math.max(280, w - 28 - 36);
  return Math.max(420, Math.floor(((w - 224 - 52 - 14) * 1.55) / 2.55 - 36));
}
function passoEixo(max) {
  for (const p of [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000]) if (max / p <= 5) return p;
  return Math.ceil(max / 5);
}
const ddmm = (t) => (t ? `${t.slice(8, 10)}/${t.slice(5, 7)}` : '');

/** Gráfico acumulado do mês: realizado (linha cheia), esperado pela meta (tracejado cinza), projeção (tracejado verde)
 *  e, embaixo, as vendas de cada dia (mesmo eixo dos dias). Toque/passe o mouse num dia: o número do dia. */
function graficoEvolucao(D, producao) {
  const { e, vs, du, dp } = D;
  const meta = num(e.meta_mes);
  const lista = Array.isArray(producao) ? producao : [];
  const dias = diasUteisLista(D.per);
  const usaCal = dias.length === du && du > 0;
  const porDia = new Array(du + 1).fill(null).map(() => ({ total: 0, por: {} }));
  lista.forEach((d, i) => {
    let k = usaCal ? dias.indexOf(String(d.data).slice(0, 10)) + 1 : i + 1;
    if (k < 1) k = Math.min(dp, i + 1);
    if (k < 1 || k > du) return;
    porDia[k].total += num(d.total);
    for (const [c, n] of Object.entries(d.por_vendedor || {})) porDia[k].por[c] = (porDia[k].por[c] || 0) + num(n);
  });
  const acum = [0]; for (let k = 1; k <= dp; k++) acum.push(acum[k - 1] + porDia[k].total);
  const vendas = num(e.vendas_mes);
  const proj = e.projecao == null ? null : num(e.projecao);
  const W = larguraGrafico(); const estreito = W < 520;
  const H = estreito ? 200 : 230; const HD = 54; const GAP = 30;
  const pl0 = 30; const pr0 = estreito ? 74 : 92; const pt = 18; const base = H - 6;
  const yMax0 = Math.max(1, meta, vendas, proj || 0, acum[dp] || 0);
  const passo = passoEixo(yMax0); const yMax = Math.ceil((yMax0 * 1.04) / passo) * passo;
  const X = (k) => pl0 + (du ? (k / du) * (W - pl0 - pr0) : 0);
  const Y = (v) => base - (v / yMax) * (base - pt);
  const grade = []; for (let v = 0; v <= yMax; v += passo) grade.push(`<line x1="${pl0}" x2="${W - pr0}" y1="${Y(v).toFixed(1)}" y2="${Y(v).toFixed(1)}" stroke="${v ? COR_G.grade : COR_G.eixo}" stroke-width="1"/><text x="${pl0 - 6}" y="${(Y(v) + 3.5).toFixed(1)}" text-anchor="end" class="g-t">${fmt(v)}</text>`);
  const pts = acum.map((v, k) => `${X(k).toFixed(1)},${Y(v).toFixed(1)}`);
  const area = dp ? `<path d="M${X(0).toFixed(1)},${Y(0).toFixed(1)} L${pts.join(' L')} L${X(dp).toFixed(1)},${Y(0).toFixed(1)} Z" fill="${COR_G.area}" opacity=".10"/>` : '';
  const esperado = meta ? `<line x1="${X(0)}" y1="${Y(0)}" x2="${X(du).toFixed(1)}" y2="${Y(meta).toFixed(1)}" stroke="${COR_G.esperado}" stroke-width="1.5" stroke-dasharray="6 4"/>` : '';
  const real = dp ? `<polyline points="${pts.join(' ')}" fill="none" stroke="${COR_G.real}" stroke-width="2.25" stroke-linejoin="round" stroke-linecap="round"/>` : '';
  const temProj = proj != null && dp > 0 && dp < du;
  const projecao = temProj ? `<line x1="${X(dp).toFixed(1)}" y1="${Y(acum[dp]).toFixed(1)}" x2="${X(du).toFixed(1)}" y2="${Y(proj).toFixed(1)}" stroke="${COR_G.proj}" stroke-width="2" stroke-dasharray="5 4" stroke-linecap="round"/><circle cx="${X(du).toFixed(1)}" cy="${Y(proj).toFixed(1)}" r="4.5" fill="#fff" stroke="${COR_G.proj}" stroke-width="2"/>` : '';
  // rótulos no fim das linhas (nome e número); se ficarem perto, a meta sobe e a projeção desce
  let yMeta = Y(meta) + 4; let yProj = temProj ? Y(proj) + 4 : null;
  if (temProj && Math.abs(yMeta - yProj) < 34) { const m = (yMeta + yProj) / 2; if (proj <= meta) { yMeta = m - 17; yProj = m + 17; } else { yMeta = m + 17; yProj = m - 17; } }
  if (temProj) { // o de cima não sai do gráfico e o de baixo fica sempre a 34 px
    if (proj <= meta) { yMeta = Math.max(pt + 4, yMeta); yProj = Math.max(yProj, yMeta + 34); } else { yProj = Math.max(pt + 4, yProj); yMeta = Math.max(yMeta, yProj + 34); }
  } else yMeta = Math.max(pt + 4, yMeta);
  const xr = X(du) + 9;
  const rotulos = `${meta ? `<text x="${xr.toFixed(1)}" y="${(yMeta - 6).toFixed(1)}" class="g-t">Meta</text><text x="${xr.toFixed(1)}" y="${(yMeta + 7).toFixed(1)}" class="g-v">${fmt(meta)}</text>` : ''}
${temProj ? `<text x="${xr.toFixed(1)}" y="${(yProj - 6).toFixed(1)}" class="g-t">Projeção</text><text x="${xr.toFixed(1)}" y="${(yProj + 7).toFixed(1)}" class="g-v">${fmt(proj)}</text>` : ''}`;
  const ponto = dp ? `<circle cx="${X(dp).toFixed(1)}" cy="${Y(acum[dp]).toFixed(1)}" r="5" fill="${COR_G.real}" stroke="#fff" stroke-width="2"/><text x="${(X(dp) - 8).toFixed(1)}" y="${(Y(acum[dp]) - 10).toFixed(1)}" text-anchor="end" class="g-v">${fmt(acum[dp])}</text>` : '';
  const hoje = dp && dp < du ? `<line x1="${X(dp).toFixed(1)}" x2="${X(dp).toFixed(1)}" y1="${pt - 6}" y2="${base}" stroke="${COR_G.eixo}" stroke-width="1"/>` : '';
  // vendas por dia (mesmo eixo x, escala própria: é outro gráfico, não um 2º eixo)
  const yd0 = H + GAP; const ydBase = yd0 + HD;
  const maxDia = Math.max(1, ...porDia.slice(1, dp + 1).map((d) => d.total));
  const passoX = du ? (W - pl0 - pr0) / du : 0; const larg = Math.max(3, Math.min(14, passoX * 0.62));
  let kMax = 0; for (let k = 1; k <= dp; k++) if (porDia[k].total > (kMax ? porDia[kMax].total : 0)) kMax = k;
  const barras = [];
  for (let k = 1; k <= dp; k++) {
    const t = porDia[k].total; if (!t) continue;
    const h = Math.max(2, (t / maxDia) * (HD - 12)); const x = X(k) - larg / 2;
    barras.push(`<path class="g-barra" d="M${x.toFixed(1)},${ydBase} V${(ydBase - h + 3).toFixed(1)} Q${x.toFixed(1)},${(ydBase - h).toFixed(1)} ${(x + 3).toFixed(1)},${(ydBase - h).toFixed(1)} H${(x + larg - 3).toFixed(1)} Q${(x + larg).toFixed(1)},${(ydBase - h).toFixed(1)} ${(x + larg).toFixed(1)},${(ydBase - h + 3).toFixed(1)} V${ydBase} Z" fill="${COR_G.dia}"/>`);
    if (k === kMax) barras.push(`<text x="${(x + larg / 2).toFixed(1)}" y="${(ydBase - h - 4).toFixed(1)}" text-anchor="middle" class="g-v g-pq">${fmt(t)}</text>`);
  }
  const rotX = (k, txt, anc = 'middle') => `<text x="${X(k).toFixed(1)}" y="${ydBase + 15}" text-anchor="${anc}" class="g-t">${txt}</text>`;
  const marcasX = [];
  if (du) marcasX.push(rotX(1, usaCal ? ddmm(dias[0]) : '1º dia útil'));
  if (dp && dp < du && dp > 2 && du - dp > 2) marcasX.push(rotX(dp, `hoje${usaCal ? ` ${ddmm(dias[dp - 1])}` : ''}`));
  if (du) marcasX.push(rotX(du, usaCal ? ddmm(dias[du - 1]) : `${du}º dia útil`));
  // camada de toque: uma faixa por dia útil, com a linha-guia e o texto do dia
  const nomes = Object.fromEntries(vs.map((v) => [v.chave, v.nome]));
  const hits = [];
  for (let k = 1; k <= du; k++) {
    const dia = usaCal ? ddmm(dias[k - 1]) : '';
    const esp = meta ? (meta * k) / du : null;
    const linhas = [`${dia ? `${dia} · ` : ''}${k}º de ${du} dias úteis`];
    if (k <= dp) {
      const pd = porDia[k];
      const quem = Object.entries(pd.por).filter(([, n]) => n).sort((a, b) => b[1] - a[1]).map(([c, n]) => `${nomes[c] || c} ${fmt(n)}`).join(' · ');
      linhas.push(`Vendas no dia: ${fmt(pd.total)}${quem ? ` (${quem})` : ''}`, `Acumulado: ${fmt(acum[k])}`);
    } else if (temProj) linhas.push(`Projeção: ${dec(acum[dp] + ((proj - acum[dp]) * (k - dp)) / (du - dp))}`);
    if (esp != null) linhas.push(`Esperado pela meta: ${dec(esp)}`);
    const x0 = X(k) - passoX / 2; const xc = X(k);
    hits.push(`<g class="g-hit" tabindex="0" data-dica="${esc(linhas.join('|'))}" aria-label="${esc(linhas.join('. '))}"><rect x="${x0.toFixed(1)}" y="${pt - 8}" width="${passoX.toFixed(1)}" height="${(ydBase - pt + 8).toFixed(1)}" fill="transparent"/><line class="g-ch" x1="${xc.toFixed(1)}" x2="${xc.toFixed(1)}" y1="${pt - 6}" y2="${ydBase}" stroke="${COR_G.texto}" stroke-width="1"/></g>`);
  }
  const svg = `<svg class="g-mes" viewBox="0 0 ${W} ${ydBase + 22}" width="${W}" height="${ydBase + 22}" role="img" aria-label="Vendas confirmadas acumuladas no mês: ${fmt(vendas)}; meta ${fmt(meta)}${temProj ? `; projeção ${fmt(proj)}` : ''}">
${grade.join('')}${hoje}${area}${esperado}${projecao}${real}${ponto}${rotulos}
<text x="${pl0}" y="${yd0 - 8}" class="g-t g-tit">Vendas por dia</text><line x1="${pl0}" x2="${W - pr0}" y1="${ydBase}" y2="${ydBase}" stroke="${COR_G.eixo}" stroke-width="1"/>${barras.join('')}${marcasX.join('')}
${hits.join('')}</svg>`;
  const leg = `<div class="g-leg"><span><i class="lk lk-real"></i>Realizado</span><span><i class="lk lk-esp"></i>Esperado pela meta</span>${temProj ? '<span><i class="lk lk-proj"></i>Projeção</span>' : ''}<span><i class="lk lk-dia"></i>Vendas por dia</span></div>`;
  // tabela (o mesmo gráfico em números, para quem não quer ler no desenho)
  const tab = `<details class="mes-mais"><summary>${ic('list')} Ver os números por dia</summary><div class="rola"><table class="tab-dias"><thead><tr><th class="esq">Dia útil</th><th>Vendas no dia</th><th>Acumulado</th><th>Esperado pela meta</th></tr></thead><tbody>
${Array.from({ length: dp }, (_, i) => i + 1).map((k) => `<tr><td class="esq">${usaCal ? `${ddmm(dias[k - 1])} · ` : ''}${k}º</td><td>${fmt(porDia[k].total)}</td><td><b>${fmt(acum[k])}</b></td><td>${meta ? dec((meta * k) / du) : '—'}</td></tr>`).join('')}</tbody></table></div></details>`;
  return `<div class="card mes-graf"><div class="row" style="justify-content:space-between;align-items:flex-start;flex-wrap:wrap;gap:6px"><div><div class="lbl" style="margin:0">Evolução do mês</div><div class="sub">Vendas confirmadas no CTN, acumuladas por dia útil</div></div>${leg}</div>
${lista.length || dp ? `<div class="g-caixa">${svg}</div>` : '<div class="vazio">Sem vendas confirmadas neste mês.</div>'}${dp ? tab : ''}</div>`;
}

/** Barra de progresso com a marca do esperado até hoje (cartão principal). */
function medidorHero(e) {
  const meta = num(e.meta_mes); const v = num(e.vendas_mes);
  const p = meta ? Math.min(100, (v / meta) * 100) : 0;
  const ref = e.referencia_ate_hoje == null || !meta ? null : Math.min(100, (num(e.referencia_ate_hoje) / meta) * 100);
  return `<div class="hero-med" role="img" aria-label="${esc(`${fmt(v)} de ${fmt(meta)} vendas${ref != null ? `; esperado até hoje ${dec(e.referencia_ate_hoje)}` : ''}`)}">
<div class="hm-trilha"><i style="width:${p.toFixed(1)}%"></i></div>${ref != null ? `<span class="hm-ref" style="left:${ref.toFixed(1)}%"></span>` : ''}</div>
<div class="hm-esc"><span>0</span>${ref != null ? `<span class="hm-ref-t" style="left:${ref.toFixed(1)}%">Esperado até hoje: <b>${dec(e.referencia_ate_hoje)}</b></span>` : ''}<span>${fmt(meta)}</span></div>`;
}

/** Bullet de um vendedor: faixa até a meta, projeção clara, vendas escuras e a marca do esperado até hoje. */
function bulletVend(v, escala) {
  const pc = (x) => Math.max(0, Math.min(100, (num(x) / escala) * 100)).toFixed(1);
  const meta = num(v.meta_mes);
  const proj = v.projecao == null ? null : num(v.projecao);
  return `<div class="bl" aria-hidden="true">${meta ? `<span class="bl-meta" style="width:${pc(meta)}%"></span>` : ''}${proj != null && proj > num(v.vendas_mes) ? `<span class="bl-proj" style="width:${pc(proj)}%"></span>` : ''}<span class="bl-real" style="width:${pc(v.vendas_mes)}%"></span>${meta && v.referencia_ate_hoje != null ? `<span class="bl-ref" style="left:${pc(v.referencia_ate_hoje)}%"></span>` : ''}</div>`;
}
function cartaoVendedores(D) {
  const { ordem } = D;
  const escala = Math.max(1, ...ordem.map((v) => Math.max(num(v.meta_mes), num(v.vendas_mes), num(v.projecao))));
  const abertos = L.mes.abertos || (L.mes.abertos = new Set());
  const det = (k, v) => `<div><dt>${k}</dt><dd>${v}</dd></div>`;
  const linhas = ordem.map((v, i) => {
    const temMeta = num(v.meta_mes) > 0;
    const resumo = temMeta
      ? `${tagSit(v.situacao)}<span>Projeção <b>${v.projecao == null ? '—' : fmt(v.projecao)}</b></span><span>Faltam <b>${fmt(v.faltam)}</b></span>`
      : `${tagSit(null)}<span>Projeção <b>${v.projecao == null ? '—' : fmt(v.projecao)}</b></span>`;
    return `<details class="vb" data-chave="${esc(v.chave)}" ${abertos.has(v.chave) ? 'open' : ''}><summary>
<div class="vb-l1"><span class="vb-pos">${i + 1}º</span>${avVend(v.chave, v.nome)}<b class="vb-nome">${esc(v.nome)}</b><span class="vb-num"><b>${fmt(v.vendas_mes)}</b>${temMeta ? ` de ${fmt(v.meta_mes)}` : ''}</span>${ic('chevron-down')}</div>
${bulletVend(v, escala)}<div class="vb-l3">${resumo}</div></summary>
<dl class="vb-det">
${temMeta ? det('Atingimento da meta', v._ating == null ? '—' : pct(v._ating)) : det('Meta do mês', 'sem meta individual')}
${temMeta ? det('Esperado até hoje', dec(v.referencia_ate_hoje)) : ''}
${temMeta ? det('Ritmo necessário', !num(v.faltam) ? 'meta atingida' : v.ritmo_necessario == null ? 'mês encerrado' : `${dec(v.ritmo_necessario)} por dia útil`) : ''}
${det('Média por dia trabalhado', dec(v.media_dia))}
${det('Dias trabalhados', v.dias_trabalhados == null ? '—' : fmt(v.dias_trabalhados))}
${det('Faltas no mês', fmt(v.faltas))}
${det('Migrações (incluídas nas vendas)', fmt(v.migracoes))}
${det('Vendas lançadas aguardando confirmação no CTN', fmt(v.lancadas_aguardando_ctn))}
${v.vendas_doc_pendente != null ? det('Vendas com documentação pendente', fmt(v.vendas_doc_pendente)) : ''}
${det('Indicações', v.indicacoes == null ? '—' : `${fmt(v.indicacoes)}${v.vendas_de_indicacao != null ? ` · ${pl(v.vendas_de_indicacao, 'convertida em venda', 'convertidas em venda')}` : ''}`)}
${v.consultas_pedidas != null ? det('Consultas pedidas', `${fmt(v.consultas_pedidas)}${v.consultas_marcadas != null ? ` · ${pl(v.consultas_marcadas, 'marcada', 'marcadas')}` : ''}`) : ''}
</dl>
<div class="vb-acoes"><button type="button" class="btn b-out btn-mini" data-l="falta" data-id="${esc(v.chave)}" aria-label="Lançar falta de ${esc(v.nome)}">${ic('calendar-off')} Lançar falta</button></div></details>`;
  }).join('');
  return `<div class="card mes-vend"><div class="row" style="justify-content:space-between;align-items:flex-start;gap:6px;flex-wrap:wrap"><div><div class="lbl" style="margin:0">Por vendedor</div><div class="sub">Ordem por vendas confirmadas · toque para ver o detalhe</div></div></div>
<div class="bl-leg"><span><i class="bk bk-real"></i>Vendas</span><span><i class="bk bk-proj"></i>Projeção</span><span><i class="bk bk-ref"></i>Esperado até hoje</span><span><i class="bk bk-meta"></i>Meta</span></div>
${linhas || '<div class="vazio">Nenhum vendedor no mês.</div>'}</div>`;
}

/** Cartão pequeno de indicador (v0.6.4): tom pastel, ícone em círculo tintado com o número ao lado (números alinhados na linha), mini-visual opcional. */
function miniK(tom, icone, rotulo, valor, sub, visual = '') {
  return `<div class="mini-k ${tom}"><div class="mk-top"><span class="mk-ic">${ic(icone)}</span><b>${valor}</b>${visual}</div><div class="k">${rotulo}</div>${sub ? `<div class="s">${sub}</div>` : ''}</div>`;
}
/** Anel pequeno: indicações convertidas em venda ÷ indicações. Sem número de indicações, sem anel. */
function anelConversao(conv, total) {
  if (conv == null || !num(total)) return '';
  const p = Math.max(0, Math.min(1, num(conv) / num(total)));
  const R = 17; const C = 2 * Math.PI * R;
  const txt = `${fmt(conv)} de ${fmt(total)} indicações convertidas em venda (${pct(p)})`;
  return `<svg class="anel" viewBox="0 0 46 46" width="46" height="46" role="img" aria-label="${txt}"><title>${txt}</title>
<circle cx="23" cy="23" r="${R}" fill="none" stroke="#BFDCCB" stroke-width="5"/>${p > 0 ? `<circle cx="23" cy="23" r="${R}" fill="none" stroke="#2E8B57" stroke-width="5" stroke-linecap="round" stroke-dasharray="${(p * C).toFixed(1)} ${C.toFixed(1)}" transform="rotate(-90 23 23)"/>` : ''}
<text x="23" y="27" text-anchor="middle" class="anel-t">${pct(p)}</text></svg>`;
}
function subK(icone, rotulo, valor, chave) {
  return `<div class="mk-sub"><div class="mk-top"><span class="mk-ic">${ic(icone)}</span><b>${valor}</b></div><div class="k"><i class="bk ${chave}" aria-hidden="true"></i>${rotulo}</div></div>`;
}
/** Ruas em andamento × concluídas no mês: as duas somam as ruas trabalhadas (barra empilhada com a conta escrita). */
function parRuas(ru) {
  const a = num(ru.em_andamento); const c = num(ru.concluidas_mes); const t = a + c;
  const txtA = `${fmt(a)} em andamento`; const txtC = pl(c, 'concluída no mês', 'concluídas no mês');
  const barra = t ? `<div class="pb" role="img" aria-label="Ruas: ${txtA} e ${txtC}">${a ? `<span class="pb-and" style="flex:${a}" title="${txtA}"></span>` : ''}${c ? `<span class="pb-conc" style="flex:${c}" title="${txtC}"></span>` : ''}</div>
<div class="s">${txtA} + ${txtC} = <b>${pl(t, 'rua', 'ruas')}</b></div>` : '<div class="s">Nenhuma rua em andamento ou concluída no mês</div>';
  return `<div class="mk-par t-azul"><div class="mk-par-g">${subK('road', 'Ruas em andamento', fmt(a), 'bk-and')}${subK('flag', 'Ruas concluídas no mês', fmt(c), 'bk-conc')}</div>${barra}</div>`;
}
/** Visitas do mês e, dentro delas, as feitas em ex-filiados elegíveis (barra de proporção). */
function parVisitas(ru) {
  const v = num(ru.portas_batidas_mes); const g = Math.min(num(ru.alvos_batidos_mes), v || num(ru.alvos_batidos_mes));
  const p = v ? g / v : 0;
  const txt = `${fmt(g)} de ${fmt(v)} visitas em ex-filiados elegíveis (${pct(p)})`;
  const barra = v ? `<div class="pb pb-trilha" role="img" aria-label="${txt}"><span class="pb-eleg" style="width:${Math.round(p * 1000) / 10}%" title="${txt}"></span></div>
<div class="s"><b>${fmt(g)} de ${fmt(v)}</b> visitas em ex-filiados elegíveis (${pct(p)})</div>` : '<div class="s">Nenhuma visita registrada no mês</div>';
  return `<div class="mk-par t-menta"><div class="mk-par-g">${subK('door', 'Visitas registradas no mês', fmt(v), 'bk-vis')}${subK('user-check', 'Ex-filiados elegíveis visitados', fmt(ru.alvos_batidos_mes), 'bk-eleg')}</div>${barra}</div>`;
}

// ---------- 15.8: Regularizações no Mês (partes por resultado que somam o total; BI e ZTALK separados) ----------
const ORDEM_RES_LIDER = ['pagou_pix', 'pagou_site', 'chamou_adimplencia', 'vai_regularizar', 'titular_ausente', 'recusou', 'ja_em_dia', 'regularizou_na_hora'];
const CURTO_RES = { pagou_pix: 'pelo PIX', pagou_site: 'no site oficial', chamou_adimplencia: 'chamaram a Adimplência', vai_regularizar: 'vão regularizar depois', titular_ausente: 'titular ausente', recusou: 'recusaram', ja_em_dia: 'já em dia', regularizou_na_hora: 'regularizaram na hora (registro antigo)' };
const COR_RES = { pagou_pix: '#7FB89A', pagou_site: '#9CC3D8', chamou_adimplencia: '#B9D98A', vai_regularizar: '#E6CF8F', titular_ausente: '#C9C3D9', recusou: '#E3B2A8', ja_em_dia: '#BFCBC3', regularizou_na_hora: '#A9C7B4' };
function partesReg(e) {
  const pr = e.regularizacoes_por_resultado || {};
  // 15.9: as 8 chaves conhecidas na ordem; resultado antigo fora da lista entra com o próprio nome, no fim
  const ks = [...ORDEM_RES_LIDER, ...Object.keys(pr).filter((k) => !ORDEM_RES_LIDER.includes(k)).sort()];
  return ks.filter((k) => num(pr[k]) > 0).map((k) => [k, num(pr[k])]);
}
/** "2 pelo PIX + 1 no site oficial + … = 9" (a soma das partes; o total do servidor aparece se não bater). */
function contaPorResultado(e) {
  const ps = partesReg(e);
  const t = ps.reduce((a, [, n]) => a + n, 0);
  const tot = e.regularizacoes != null ? num(e.regularizacoes) : t;
  const txt = ps.length ? `${ps.map(([k, n]) => `${fmt(n)} ${CURTO_RES[k] || k.replace(/_/g, ' ')}`).join(' + ')} = ${fmt(t)}` : '0';
  return t === tot ? txt : `${txt} (o servidor informou ${fmt(tot)})`;
}
const sim = (v) => v === true || /^(sim|s|true|1)$/i.test(String(v == null ? '' : v));
function cartaoRegularizacoes(e, vs, lista) {
  if (!e.regularizacoes_por_resultado) return '';
  const ps = partesReg(e); const t = ps.reduce((a, [, n]) => a + n, 0);
  const barra = t ? `<div class="reg-barra" role="img" aria-label="Regularizações por resultado">${ps.map(([k, n]) => `<i style="flex:${n};background:${COR_RES[k] || '#D6DDD3'}"></i>`).join('')}</div>` : '';
  const leg = ps.map(([k, n]) => `<li><i style="background:${COR_RES[k] || '#D6DDD3'}"></i><span class="flex1">${esc(RESULTADOS_REG[k] || k)}</span><b>${fmt(n)}</b></li>`).join('');
  const chamadas = num((e.regularizacoes_por_resultado || {}).chamou_adimplencia);
  const sep = `<div class="reg-sep">
<div>${ic('building-bank')}<span class="flex1">Pagamentos confirmados no BI</span><b>${e.pagamentos_confirmados == null ? '—' : fmt(e.pagamentos_confirmados)}</b></div>
<div>${ic('brand-whatsapp')}<span class="flex1">Chamadas confirmadas na ZTALK</span><b>${e.ztalk_confirmados == null ? '—' : `${fmt(e.ztalk_confirmados)} <small>de ${fmt(chamadas)}</small>`}</b></div>
<p>Conferidos pelo Mac na leitura do BI e da ZTALK. Separados: nunca somados às vendas.</p></div>`;
  return `<div class="card mes-reg"><div class="row" style="justify-content:space-between;align-items:baseline;gap:8px;flex-wrap:wrap"><div class="lbl" style="margin:0">Regularizações</div><span class="sub" style="margin:0">filiados em atraso · não são vendas</span></div>
<div class="mes-reg-g"><div><div class="n">${fmt(t)}</div><div class="s">${esc(contaPorResultado(e))}</div>${barra}<ul class="reg-leg">${leg}</ul></div>${sep}</div>
${listaRegularizacoes(lista)}</div>`;
}
function listaRegularizacoes(lista) {
  if (!Array.isArray(lista)) return '';
  if (!lista.length) return '<div class="sub" style="margin-top:12px">Nenhuma regularização registrada neste mês.</div>';
  const ok = (v, txt) => (v == null || v === '' ? '<span class="tag-c">a conferir</span>' : sim(v) ? `<span class="tag-c ok">${ic('check')} ${txt}</span>` : '<span class="tag-c nao">não</span>');
  const linhas = lista.slice().sort((a, b) => String(b.em || '').localeCompare(String(a.em || ''))).map((x) => `<tr>
<td>${esc(ddmm(x.em))}</td><td>${esc(x.vendedor_nome || x.vendedor || '')}</td>
<td><b>${esc(x.matricula || '')}</b>${x.nome ? `<div class="s">${esc(x.nome)}</div>` : ''}</td>
<td>${esc(x.resultado_nome || RESULTADOS_REG[x.resultado] || x.resultado || '')}${x.canal ? `<div class="s">${esc(CANAIS_REG[x.canal] || x.canal)}</div>` : ''}</td>
<td>${x.comprovante_id ? (x.comprovante_completo === false ? '<span class="tag-c">chegando</span>' : `<button type="button" class="link-mini" data-l="ver-comprovante" data-v="${esc(x.comprovante_id)}" data-t="${esc(`${x.matricula || ''} · ${x.resultado_nome || RESULTADOS_REG[x.resultado] || ''}`)}">${ic('photo')} Ver</button>`) : '<span class="s">—</span>'}</td>
<td>${x.resultado === 'chamou_adimplencia' ? ok(x.ztalk_confirmado, 'ZTALK') : '<span class="s">—</span>'}</td>
<td>${ok(x.pagamento_confirmado, x.pagamento_em ? ddmm(x.pagamento_em) : 'BI')}</td></tr>`).join('');
  return `<details class="reg-lista"${lista.length <= 12 ? ' open' : ''}><summary>${ic('list-details')} Regularizações do mês · ${fmt(lista.length)}</summary>
<div class="rola"><table class="reg-tab"><thead><tr><th>Dia</th><th>Vendedor</th><th>Matrícula</th><th>Resultado</th><th>Comprovante</th><th>ZTALK</th><th>Pagamento no BI</th></tr></thead><tbody>${linhas}</tbody></table></div></details>`;
}
/** 15.8: comprovante aberto pelo lider_comprovante (imagem em base64; nunca guardada no aparelho do líder). */
async function verComprovante(id, titulo) {
  fecharJanela();
  const fundo = document.createElement('div');
  fundo.className = 'lid-modal'; fundo.id = 'lid-modal';
  fundo.innerHTML = `<div class="caixa-modal lid" style="display:block;min-height:0;max-width:560px" role="dialog" aria-modal="true" aria-label="Comprovante"><h2>Comprovante</h2><div class="sub" style="margin-top:0">${esc(titulo || '')}</div><div id="lm-corpo" class="comp-corpo"><div class="sub">Carregando…</div></div>
<div class="row" style="margin-top:16px;justify-content:flex-end"><button type="button" class="btn b-out" data-lm="cancelar">Fechar</button></div></div>`;
  document.body.appendChild(fundo);
  fundo.addEventListener('click', (e) => { if (e.target === fundo || e.target.closest('[data-lm="cancelar"]')) fecharJanela(); });
  const r = await api('lider_comprovante', { comprovante_id: id });
  const corpo = fundo.querySelector('#lm-corpo'); if (!corpo) return;
  const src = imagemDoComprovante(r);
  const rg = r && r.regularizacao; // 15.9: {dia, matricula, resultado, resultado_nome, canal}
  const info = rg ? `<div class="sub" style="margin:0 0 10px">${esc([ddmm(rg.dia), rg.matricula, rg.resultado_nome || RESULTADOS_REG[rg.resultado], CANAIS_REG[rg.canal]].filter(Boolean).join(' · '))}${r.vendedor ? ` · ${esc(r.vendedor)}` : ''}</div>` : '';
  const falta = r && r.ok && r.completo === false ? `O comprovante ainda não chegou inteiro (${fmt(num(r.recebidas))} de ${fmt(num(r.total))} partes). O aparelho do vendedor envia o restante quando houver internet.` : '';
  corpo.innerHTML = src ? `${info}<img class="comp-img" src="${esc(src)}" alt="Comprovante enviado pelo vendedor">` : `${info}<div class="banner" style="background:#FDE3DF;color:#7E2214">${esc(falta || (r && r.ok ? 'O comprovante ainda não chegou inteiro.' : textoErro(r)))}</div>`;
}
/** 15.9: {ok, completo, mime, dados} (base64 inteiro, só quando completo). Reserva: {data_url} ou {partes:[…]}. */
export function imagemDoComprovante(r) {
  if (!r || !r.ok || r.completo === false) return '';
  if (typeof r.data_url === 'string' && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(r.data_url)) return r.data_url;
  const dados = typeof r.dados === 'string' ? r.dados : Array.isArray(r.partes) ? r.partes.join('') : '';
  const mime = /^image\/(jpeg|png|webp)$/.test(r.mime || '') ? r.mime : 'image/jpeg';
  return /^[A-Za-z0-9+/=]+$/.test(dados) ? `data:${mime};base64,${dados}` : '';
}
/** Só para os testes. */
export const _regLider = { contaPorResultado, cartaoRegularizacoes, listaRegularizacoes };

function corpoMes(st) {
  const D = dadosMes(st.r);
  const { e, vs, du, dp } = D;
  const metaE = num(e.meta_mes);
  const resta = D.rest;
  const r = st.r;
  const hero = `<div class="card dark mes-hero"><div class="row" style="justify-content:space-between;align-items:flex-start;gap:8px;flex-wrap:wrap"><div class="k">Vendas confirmadas no mês</div>${tagSit(e.situacao)}</div>
<div class="n mes-n">${fmt(e.vendas_mes)} <small>de ${fmt(metaE)}</small></div>
${medidorHero(e)}
<div class="s mes-hs">${e._ating == null ? '' : `${pct(e._ating)} da meta · `}inclui ${pl(e.migracoes, 'migração', 'migrações')}</div></div>`;
  const faltam = `<div class="card"><div class="k">Faltam para a meta</div><div class="n">${fmt(e.faltam)}</div>
<div class="s">${!num(e.faltam) && metaE ? 'Meta atingida' : e.ritmo_necessario == null ? 'Mês encerrado' : `<b class="s-forte">${dec(e.ritmo_necessario)} por dia útil</b> · ${pl(resta, 'dia útil restante', 'dias úteis restantes')}`}</div></div>`;
  const projPct = e.projecao != null && metaE ? e.projecao / metaE : null;
  const proj = `<div class="card"><div class="k">Projeção do mês</div><div class="n">${e.projecao == null ? '—' : fmt(e.projecao)} <small>de ${fmt(metaE)}</small></div>
<div class="s">${projPct == null ? 'Sem dias trabalhados no mês' : `${pct(projPct)} da meta${e.projecao < metaE ? ` · ${pl(metaE - e.projecao, 'venda abaixo', 'vendas abaixo')}` : ''}`}</div></div>`;
  // v0.6.4 (Igor 16/12: "mais vida ... cores que combinem, sem ser chamativa"): um tom pastel por cartão, ícone em
  // círculo tintado e mini-visual onde ajuda. Vendas lançadas continuam num cartão próprio, nunca somadas às vendas.
  const lanc = miniK('t-areia', 'hourglass-high', 'Vendas lançadas aguardando confirmação no CTN', fmt(e.lancadas_aguardando_ctn), 'Separadas das vendas confirmadas: não somadas às vendas nem à meta até a confirmação');
  const ind = miniK('t-menta', 'user-share', 'Indicações', e.indicacoes == null ? '—' : fmt(e.indicacoes),
    e.vendas_de_indicacao == null ? 'Conversão ainda não informada pelo servidor' : pl(e.vendas_de_indicacao, 'convertida em venda', 'convertidas em venda'),
    anelConversao(e.vendas_de_indicacao, e.indicacoes));
  // v0.8 (16.1): relacionamento com o filiado. Marcadas são parte das pedidas (nunca somadas às pedidas nem às vendas).
  const temCons = e.consultas_pedidas != null;
  const consP = temCons ? miniK('t-azul', 'stethoscope', 'Consultas pedidas', fmt(e.consultas_pedidas), 'Pedidos de consulta para filiados e dependentes') : '';
  const consM = temCons ? miniK('t-menta', 'calendar-check', 'Consultas marcadas', e.consultas_marcadas == null ? '—' : fmt(e.consultas_marcadas),
    e.consultas_marcadas == null ? 'Ainda não informado pelo servidor' : `de ${pl(e.consultas_pedidas, 'pedida', 'pedidas')} · não somadas às vendas`, anelConversao(e.consultas_marcadas, e.consultas_pedidas)) : '';
  const med = miniK('t-limao', 'calendar-event', 'Média por dia trabalhado', dec(e.media_dia), `${pl(e.dias_trabalhados, 'dia trabalhado', 'dias trabalhados')} (soma da equipe)`);
  const fal = miniK('t-lilas', 'calendar-x', 'Faltas no mês', fmt(e.faltas), 'Lançamento no detalhe de cada vendedor');
  // v0.7 (15.2): visitas de relacionamento a filiados em atraso. Só aparece quando o servidor manda; não é venda.
  const temReg = e.regularizacoes != null;
  const regNa = num(e.regularizacoes_na_hora); const regT = num(e.regularizacoes);
  const reg = temReg ? miniK('t-azul', 'heart-handshake', 'Regularizações registradas', fmt(regT),
    `${pl(regNa, 'na hora', 'na hora')} + ${fmt(Math.max(0, regT - regNa))} com outro resultado = ${fmt(regT)} · não somadas às vendas`) : '';
  const regNovo = cartaoRegularizacoes(e, vs, st.regs);
  // 18.2: vendas do mês (lançadas ou confirmadas) com algum dos 4 itens da documentação pendente
  const docP = e.vendas_doc_pendente != null ? miniK('t-areia', 'file-certificate', 'Doc. pendente', fmt(e.vendas_doc_pendente), 'Vendas do mês com comprovante, documento, KYC ou formulário pendente') : '';
  const outros = `<div class="card mes-ind"><div class="lbl">Outros indicadores do mês</div><div class="mini-g">${ind}${consP}${consM}${lanc}${docP}${med}${fal}${regNovo ? '' : reg}</div></div>`;
  const ru = r.ruas;
  const ruas = ru ? `<div class="card mes-ruas"><div class="lbl">Ruas e visitas</div>${ru.indisponivel ? '<div class="sub">Dados das ruas indisponíveis no momento.</div>' : `${parRuas(ru)}${parVisitas(ru)}`}</div>` : '';
  // "As partes somam o total" (Igor 09/12): a conta inteira, recolhida
  const semMeta = vs.some((v) => !num(v.meta_mes) && num(v.vendas_mes));
  const conta = (rot, txt) => `<div><dt>${rot}</dt><dd>${txt}</dd></div>`;
  const como = `<details class="card mes-como"><summary>${ic('info-circle')} Como calculamos</summary><dl>
${conta('Vendas confirmadas', `${esc(soma(vs, 'vendas_mes', e.vendas_mes))} (só vendas confirmadas no CTN; dia = data do CTN)`)}
${conta('Migrações (dentro das vendas)', esc(soma(vs, 'migracoes', e.migracoes)))}
${conta('Meta da equipe', `${esc(soma(vs, 'meta_mes', metaE))}${semMeta ? ' (venda de quem não tem meta, como o líder que vende, conta para a equipe)' : ''}`)}
${conta('Faltam', `${fmt(metaE)} − ${fmt(e.vendas_mes)} = ${fmt(e.faltam)}`)}
${conta('Esperado até hoje', `meta × dias úteis passados ÷ dias úteis do mês = ${fmt(metaE)} × ${fmt(dp)} ÷ ${fmt(du)} = ${dec(e.referencia_ate_hoje)}`)}
${conta('Situação', 'Acima do esperado: vendas ≥ esperado · Dentro do esperado: ≥ 85% do esperado · Abaixo do esperado: menos de 85%')}
${conta('Ritmo necessário', e.ritmo_necessario == null ? 'mês encerrado' : `faltam ÷ dias úteis restantes, hoje incluído = ${fmt(e.faltam)} ÷ ${fmt(resta)} = ${dec(e.ritmo_necessario)}`)}
${conta('Projeção', `média por dia trabalhado × dias úteis do mês, menos faltas, por vendedor; equipe = ${esc(soma(vs, 'projecao', e.projecao))}`)}
${conta('Média por dia trabalhado', `${fmt(e.vendas_mes)} ÷ ${fmt(e.dias_trabalhados)} = ${dec(e.media_dia)}`)}
${conta('Vendas lançadas aguardando confirmação no CTN', `${esc(soma(vs, 'lancadas_aguardando_ctn', e.lancadas_aguardando_ctn))} (separadas: nunca somadas às vendas)`)}
${conta('Faltas', esc(soma(vs, 'faltas', e.faltas)))}
${e.vendas_doc_pendente != null ? conta('Doc. pendente', `${esc(soma(vs, 'vendas_doc_pendente', e.vendas_doc_pendente))} (vendas lançadas ou confirmadas do mês com algum dos 4 itens pendente; não muda a contagem de vendas)`) : ''}
${temCons ? conta('Consultas', `pedidas: ${esc(soma(vs, 'consultas_pedidas', e.consultas_pedidas))}; marcadas: ${esc(soma(vs, 'consultas_marcadas', e.consultas_marcadas))} (as marcadas fazem parte das pedidas; nenhuma conta como venda)`) : ''}
${regNovo ? conta('Regularizações', `${esc(contaPorResultado(e))} · por vendedor: ${esc(soma(vs, 'regularizacoes', e.regularizacoes))}; pagamentos confirmados no BI e chamadas confirmadas na ZTALK ficam separados e nunca são somados às vendas`) : ''}
${temReg && !regNovo ? conta('Regularizações registradas', `${esc(soma(vs, 'regularizacoes', e.regularizacoes))}; na hora: ${esc(soma(vs, 'regularizacoes_na_hora', e.regularizacoes_na_hora))} (visitas de relacionamento a filiados em atraso; não contam como venda)`) : ''}
${ru && !ru.indisponivel ? conta('Ruas', `${fmt(ru.em_andamento)} em andamento + ${fmt(ru.concluidas_mes)} concluídas no mês = ${fmt(num(ru.em_andamento) + num(ru.concluidas_mes))}`) : ''}
${ru && !ru.indisponivel ? conta('Visitas', `${fmt(ru.alvos_batidos_mes)} em ex-filiados elegíveis + ${fmt(Math.max(0, num(ru.portas_batidas_mes) - num(ru.alvos_batidos_mes)))} nas demais residências = ${fmt(ru.portas_batidas_mes)}`) : ''}
${Array.isArray(r.producao_diaria) ? conta('Vendas por dia', `soma dos dias = ${fmt(r.producao_diaria.reduce((s, d) => s + num(d.total), 0))} · vendas confirmadas do mês = ${fmt(e.vendas_mes)}`) : ''}
</dl></details>`;
  return `<div class="grid mes-a">${hero}${faltam}${proj}</div>
<div class="grid mes-b">${graficoEvolucao(D, r.producao_diaria)}${cartaoVendedores(D)}</div>
<div class="grid mes-c">${outros}${ruas}</div>${regNovo}${como}`;
}

function telaMes() {
  const st = L.mes;
  const topo = topoMes('Mês', 'visível só para o líder e a gestão');
  if (!st.r) return topo + (estadoCarga(st, 'recarregar') || carregando);
  return topo + estadoCarga(st, 'recarregar') + corpoMes(st);
}
/** Só para os testes: o miolo da aba Mês a partir de uma resposta do lider_painel (período mês). */
export function htmlMesParaTeste(r, mes = mesTxt(), regs = null) { return corpoMes({ mes, r, abertos: new Set(), regs }); }

function telaRanking() {
  const st = L.mes;
  const topo = topoMes('Ranking', 'visível só para o líder e a gestão; nunca aparece na tela do vendedor');
  if (!st.r) return topo + (estadoCarga(st, 'recarregar') || carregando);
  const per = st.r.periodo || {};
  const vs = (st.r.vendedores || []).map((v) => completarMes(v, per));
  let rk = Array.isArray(st.r.ranking) ? st.r.ranking : null;
  // servidor sem ranking: ordena aqui por vendas confirmadas (empate = ordem da lista)
  if (!rk) rk = vs.map((v, i) => ({ chave: v.chave, nome: v.nome, vendas: v.vendas_mes, migracoes: num(v.migracoes), i })).sort((a, b) => b.vendas - a.vendas || a.i - b.i).map((x, k) => ({ ...x, pos: k + 1 }));
  const total = rk.reduce((s, x) => s + num(x.vendas), 0);
  const ICONE = ['crown', 'medal', 'award'];
  const vendTxt = (x) => `${fmt(x.vendas)} ${num(x.vendas) === 1 ? 'venda' : 'vendas'}${num(x.migracoes) ? ` · ${fmt(x.migracoes)} ${num(x.migracoes) === 1 ? 'migração' : 'migrações'}` : ''}`;
  const podio = rk.slice(0, 3);
  const ordemVisual = podio.length === 3 ? [podio[1], podio[0], podio[2]] : podio;
  const htmlPodio = `<div class="podio">${ordemVisual.map((x) => `<div class="degrau d${x.pos}"><div class="pd-ic">${ic(ICONE[x.pos - 1] || 'award')}</div>${avVend(x.chave, x.nome)}<b>${esc(x.nome)}</b><div class="pd-v">${vendTxt(x)}</div><div class="pd-base">${x.pos}º</div></div>`).join('')}</div>`;
  const lista = `<div class="card"><div class="lbl">Classificação do mês</div><table><thead><tr><th class="esq">Posição</th><th class="esq">Vendedor</th><th>Vendas confirmadas</th><th>Migrações (dentro das vendas)</th></tr></thead><tbody>
${rk.map((x) => `<tr><td class="esq"><b>${x.pos}º</b></td><td class="esq">${avVend(x.chave, x.nome)}<b>${esc(x.nome)}</b></td><td><b>${fmt(x.vendas)}</b></td><td>${fmt(x.migracoes)}</td></tr>`).join('')}
<tr class="total"><td class="esq" style="padding-left:12px">Equipe</td><td></td><td>${fmt(total)}</td><td>${fmt(rk.reduce((s, x) => s + num(x.migracoes), 0))}</td></tr></tbody></table>
<div class="note">${esc(soma(rk, 'vendas', total))} vendas confirmadas. Ordem por vendas confirmadas no CTN; empate: quem atingiu o número primeiro. Vendas lançadas aguardando confirmação no CTN não entram na classificação.</div></div>`;
  return topo + estadoCarga(st, 'recarregar') + `<div class="grid g2b" style="align-items:start">${`<div class="card">${htmlPodio}</div>`}${lista}</div>`;
}

// ---------- carregar dados ----------
/**
 * 17.2: carrega uma tela. pedidos = [[acao, dados], ...] (o 1º é o principal); aplicar(respostas) põe na tela.
 * 1) a resposta guardada no aparelho aparece na hora (se a tela não está mostrando esta mesma pergunta);
 * 2) a nova chega por trás e redesenha sem perder rolagem, filtro ou ficha aberta.
 * Sem sinal com dado na tela: selo "Sem internet · dados de 14h32" no lugar do aviso de erro.
 */
async function carregar(st, pedidos, aplicar, { fresco = false, antes = null } = {}) {
  const pedido = (st.pedido = (st.pedido || 0) + 1); // só a resposta do último pedido vale
  const chave = JSON.stringify(pedidos);
  st.erro = ''; st.atualizando = true; st.carregando = true;
  if (st.chaveDados !== chave) {
    const gs = await Promise.all(pedidos.map(([a, d]) => lerGuardado(a, d)));
    if (pedido !== st.pedido) return null;
    if (gs[0]) { aplicar(gs.map((g) => (g ? g.resp : { ok: false }))); st.chaveDados = chave; st.em = gs[0].em; st.semRede = false; }
  }
  redesenhar();
  if (antes) await antes();
  if (pedido !== st.pedido) return null;
  const rs = await Promise.all(pedidos.map(([a, d]) => api(a, fresco ? { ...d, fresco: true } : d)));
  if (pedido !== st.pedido) return null;
  st.atualizando = false; st.carregando = false;
  const r = rs[0];
  if (r.ok) {
    aplicar(rs); st.chaveDados = chave; st.em = horaDoDado(r); st.semRede = false;
  } else {
    const c = codigoErro(r);
    if (c === 'negado') { await sairLider(textoErro(r)); return null; }
    if (c === 'token_expirado') return null;
    if (c === 'sem_rede' && st.chaveDados === chave) st.semRede = true; // dado guardado na tela: só o selo avisa
    else st.erro = textoErro(r);
  }
  redesenhar();
  return r.ok ? r : null;
}
/** Lista da equipe (filtros, transferir, conflito): do guardado na hora; da rede só se não houver nada. */
async function garantirVendedores() {
  if (L.vendedores.length) return;
  const g = (await lerGuardado('lider_painel', { periodo: 'dia' })) || (await lerGuardado('lider_painel', { periodo: 'dia', data: hojeTxt() }));
  if (g && g.resp.ok) { L.vendedores = g.resp.vendedores || []; if (L.alertasAbertos == null) L.alertasAbertos = g.resp.alertas_abertos; redesenhar(); return; }
  const r = await api('lider_painel', { periodo: 'dia' });
  if (r.ok) { L.vendedores = r.vendedores || []; L.alertasAbertos = r.alertas_abertos; }
}
const doPainel = (st) => (r) => { if (r.ok) { st.r = r; L.vendedores = r.vendedores || []; L.alertasAbertos = r.alertas_abertos; } };

const CARGAS = {
  async hoje(op = {}) {
    const st = L.hoje;
    await carregar(st, [['lider_painel', { periodo: st.periodo, data: st.data }], ['lider_alertas', { status: 'aberto' }]], ([r, a]) => {
      doPainel(st)(r);
      if (a && a.ok) st.alertas = a.alertas || [];
    }, op);
  },
  async equipe(op = {}) {
    const st = L.equipe;
    await carregar(st, [['lider_painel', { periodo: 'semana', data: st.data }]], ([r]) => doPainel(st)(r), op);
  },
  async leads(op = {}) {
    const st = L.leads;
    const dados = { limite: 200 };
    if (st.busca.trim()) dados.busca = st.busca.trim();
    if (st.vendedor) dados.vendedor = st.vendedor;
    if (st.status) dados.status = st.status;
    await carregar(st, [['lider_leads', dados]], ([r]) => {
      if (r.ok) { st.lista = r.leads || []; st.total = r.total != null ? Number(r.total) : st.lista.length; }
    }, { ...op, antes: garantirVendedores });
  },
  async atencao(op = {}) {
    const st = L.atencao;
    await carregar(st, [['lider_alertas', { status: st.status }]], ([r]) => {
      if (r.ok) {
        st.lista = r.alertas || [];
        if (st.status === 'aberto') L.alertasAbertos = st.lista.length;
        if (!st.lista.some((a) => a.alerta_id === st.sel)) st.sel = st.lista[0] ? st.lista[0].alerta_id : null;
      }
    }, { ...op, antes: garantirVendedores });
  },
  async mapa() { await garantirVendedores(); }, // os dados do mapa: montarMapa() / carregarMapa()
  async mapeamento() { await garantirVendedores(); }, // os dados: mapeamento.js (lider_portas_*)
  async mes(op = {}) {
    const st = L.mes;
    // 15.8: a lista das regularizações vem no painel (regularizacoes_lista) ou pelo lider_regularizacoes
    await carregar(st, [['lider_painel', { periodo: 'mes', data: dataDoMes(st.mes) }], ['lider_regularizacoes', { mes: st.mes }]], ([r, rl]) => {
      doPainel(st)(r);
      if (r.ok) st.regs = Array.isArray(r.regularizacoes_lista) ? r.regularizacoes_lista : rl && rl.ok && Array.isArray(rl.regularizacoes) ? rl.regularizacoes : null;
    }, op);
  },
  async ranking(op = {}) { await CARGAS.mes(op); },
  async vendedores(op = {}) {
    const st = L.vend;
    await carregar(st, [['lider_painel', { periodo: 'dia' }]], ([r]) => doPainel(st)(r), op);
  },
};
/** Depois de uma escrita ok: a tela recarrega com fresco (17.2). */
const FRESCO = { fresco: true };
/** Só para os testes (17.2): estado, cargas e o Sair do líder. */
export const _testeLider = { L, CARGAS, sair: () => sairLider('', { apagarGuardado: true }), selo };

// ---------- desenhar ----------
function redesenhar() {
  const t = L.tela;
  if (!t || t.dataset.tela !== 'lider') return;
  const ativo = document.activeElement;
  const foco = ativo && ativo.id;
  // 17.2: a resposta nova redesenha por trás; o que está sendo digitado (busca) continua no campo
  const digitando = foco && ativo.tagName === 'INPUT' && /^(text|search)$/.test(ativo.type) ? { v: ativo.value, p: ativo.selectionStart } : null;
  const rol = window.scrollY;
  if (!L.sessao) { t.innerHTML = telaEntrarLider(); return; }
  // Mapa: não recria a tela (perderia o zoom e o Leaflet); só atualiza o painel e as camadas.
  if (L.aba === 'mapa' && document.getElementById('mapa-l')) { atualizarMapa(); return; }
  if (L.aba === 'mapeamento' && document.getElementById('mapa-mp')) { atualizarMapeamento(); return; }
  const corpo = { hoje: telaHoje, equipe: telaEquipe, mes: telaMes, ranking: telaRanking, mapa: htmlMapa, mapeamento: htmlMapeamento, leads: telaLeads, atencao: telaAtencao, vendedores: telaVendedores }[L.aba] || telaHoje;
  t.innerHTML = casca(L.aba, corpo());
  if (L.aba === 'mapa') montarMapa();
  if (L.aba === 'mapeamento') {
    montarMapeamento().then(() => {
      // Só na demonstração: ?mp=<bairro | r:N | busca:texto | m:matrícula> abre um nível (para conferir as telas)
      const alvo = L.demo && !L.demoMpAberto ? new URLSearchParams(location.search).get('mp') : null;
      if (alvo) { L.demoMpAberto = true; abrirDemoMapeamento(alvo); }
    });
  }
  window.scrollTo(0, rol);
  if (foco) {
    const el = document.getElementById(foco);
    if (el) {
      if (digitando && el.tagName === 'INPUT') { el.value = digitando.v; try { if (digitando.p != null) el.setSelectionRange(digitando.p, digitando.p); } catch (_) { /* type=search */ } }
      el.focus({ preventScroll: true });
    }
  }
}

/** Chamado pelo app.js quando a rota é #lider ou #lider/<aba>. */
export function desenharLider(tela, aba, trocouTela) {
  L.tela = tela;
  tela.dataset.tela = 'lider';
  L.aba = ABAS.some(([id]) => id === aba) ? aba : 'hoje';
  if (L.aba !== 'mapa' || trocouTela) pararMapa(); // saiu do mapa (ou vai montar de novo)
  if (L.aba !== 'mapeamento' || trocouTela) pararMapeamento();
  if (!L.sessao) { tela.innerHTML = telaEntrarLider(); return; }
  if (!aba && location.hash !== '#lider/hoje') { location.hash = '#lider/hoje'; return; }
  if (trocouTela) tela.innerHTML = ''; // tela nova: o mapa (se for o caso) é montado do zero
  redesenhar();
  if (trocouTela) { fecharJanela(); window.scrollTo(0, 0); CARGAS[L.aba](); }
}

// ---------- toast e janela de confirmação ----------
function toast(texto) {
  document.querySelector('.toast')?.remove();
  const el = document.createElement('div');
  el.className = 'toast'; el.setAttribute('role', 'status');
  el.style.bottom = '28px';
  el.innerHTML = `${ic('circle-check')}<span>${esc(texto)}</span>`;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 2800);
}

/**
 * Janela em 2 passos: (1) formulário; (2) "Confirma?" com o resumo; só então chama o servidor.
 * validar(raiz) devolve {erro} ou {dados, resumo}. executar(dados) devolve a resposta do servidor.
 */
function janela({ titulo, html, botao, validar, executar, sucesso, perigo = false, semConfirmacao = false }) {
  fecharJanela();
  const fundo = document.createElement('div');
  fundo.className = 'lid-modal'; fundo.id = 'lid-modal';
  fundo.innerHTML = `<div class="caixa-modal lid" style="display:block;min-height:0" role="dialog" aria-modal="true" aria-label="${esc(titulo)}"><h2>${esc(titulo)}</h2><div id="lm-corpo">${html}</div><div id="lm-erro" role="alert"></div>
<div class="row" style="margin-top:16px;justify-content:flex-end"><button type="button" class="btn b-out" data-lm="cancelar">Cancelar</button><button type="button" class="btn ${perigo ? 'b-perigo' : 'b-dark'}" data-lm="ok">${esc(botao)}</button></div></div>`;
  document.body.appendChild(fundo);
  const raiz = fundo.firstElementChild;
  let etapa = 1; let dados = null;
  const erro = (m) => { raiz.querySelector('#lm-erro').innerHTML = m ? `<div class="banner" style="background:#FDE3DF;color:#7E2214;margin:12px 0 0">${esc(m)}</div>` : ''; };
  let trocouEm = 0; let enviando = false;
  fundo.addEventListener('click', async (e) => {
    if (e.target === fundo) return fecharJanela();
    const b = e.target.closest('[data-lm]'); if (!b) return;
    // Toque duplo: o 2º toque não pode confirmar sozinho a pergunta "Confirma?" nem enviar duas vezes.
    if (b.dataset.lm !== 'cancelar' && (enviando || Date.now() - trocouEm < 400)) return;
    if (b.dataset.lm === 'cancelar') return fecharJanela();
    if (etapa === 1) {
      const v = validar ? validar(raiz) : { dados: {} };
      if (v.erro) return erro(v.erro);
      dados = v.dados; erro('');
      if (!semConfirmacao) {
        etapa = 2;
        raiz.querySelector('#lm-corpo').innerHTML = `<div class="banner" style="background:#FFF0D2;color:#5A3D00;margin:8px 0 0">${v.resumo}</div>`;
        b.textContent = 'Sim, confirmar';
        trocouEm = Date.now();
        return;
      }
    }
    b.disabled = true; enviando = true;
    const r = await executar(dados);
    b.disabled = false; enviando = false;
    if (!r.ok) return erro(textoErro(r));
    fecharJanela();
    toast(typeof sucesso === 'function' ? sucesso(r) : sucesso);
  });
  const primeiro = raiz.querySelector('input,select,textarea');
  if (primeiro) primeiro.focus();
}
function fecharJanela() { document.getElementById('lid-modal')?.remove(); }

// ---------- ações ----------
function leadSel(id) { return (L.leads.lista || []).find((l) => l.lead_id === id); }
const opcoesVend = (excluir) => L.vendedores.filter((v) => v.chave !== excluir && v.ativo !== false).map((v) => `<option value="${esc(v.chave)}">${esc(v.nome)} · ${esc(v.chave)}</option>`).join('');

const ACOES = {
  async sair() {
    // Líder que vende: a carteira dele usa a fila do aparelho; só sai com tudo enviado.
    if (ehLider() && EV.fila.length) { toast(`Ainda há ${EV.fila.length} ${EV.fila.length === 1 ? 'item' : 'itens'} da sua carteira para enviar. Envie antes de sair.`); return; }
    if (!confirm('Sair do sistema do líder neste aparelho?')) return;
    if (ehLider()) await sairCarteira();
    await sairLider('', { apagarGuardado: true });
    window.dispatchEvent(new CustomEvent('cdt-lider-saiu')); // 21: desliga a rota do líder neste celular
  },
  async 'minha-carteira'() { await abrirCarteira('#carteira'); },
  async lancar() { await abrirCarteira('#mais'); },
  'mapa-sel'(b) { selecionarMapa(b.dataset.id); },
  'mapa-recarregar'() { carregarMapa(false, FRESCO); },
  recarregar() { CARGAS[L.aba](); },
  atualizar() { CARGAS[L.aba](FRESCO); }, // 17.2: botão Atualizar do topo (ignora o cache do servidor)
  'ver-comprovante'(b) { verComprovante(b.dataset.v, b.dataset.t); },
  periodo(b) { L.hoje.periodo = b.dataset.v; CARGAS.hoje(); },
  'alertas-status'(b) { L.atencao.status = b.dataset.v; L.atencao.sel = null; CARGAS.atencao(); },
  'abrir-lead'(b) { L.leads.sel = b.dataset.id; redesenhar(); },
  async 'venda-doc'(b) { // 18.2: o líder marca a documentação na ficha (estado completo dos 4)
    const l = leadSel(b.dataset.id); if (!l || L.docsSalvando) return;
    const antes = docsDoServidor(l);
    const novo = { ...antes, [b.dataset.doc]: !antes[b.dataset.doc] };
    const pintar = (d) => { for (const [k] of DOCS) l[`doc_${k}`] = d[k]; };
    pintar(novo); L.docsSalvando = l.lead_id; redesenhar();
    const r = await api('lider_venda_docs', { lead_id: l.lead_id, ...novo, em: isoLocal(), evento_id: uuid() });
    L.docsSalvando = null;
    if (!r.ok) { pintar(antes); redesenhar(); toast(textoErro(r)); return; }
    if (r.lead && typeof r.lead === 'object') Object.assign(l, r.lead);
    redesenhar(); toast('Documentação atualizada');
    CARGAS.leads(FRESCO);
  },
  'fechar-ficha'() { L.leads.sel = null; redesenhar(); },
  'ver-alerta'(b, e) {
    L.atencao.sel = b.dataset.id;
    if (L.aba !== 'atencao') { e.preventDefault(); location.hash = '#lider/atencao'; } else redesenhar();
  },
  'ver-lead'(b) {
    Object.assign(L.leads, { busca: '', vendedor: '', status: '', sel: b.dataset.id });
    location.hash = '#lider/leads';
  },
  async 'resolver-alerta'(b) {
    const nota = (document.getElementById('l-nota') || {}).value || '';
    b.disabled = true;
    const r = await api('lider_resolver_alerta', { alerta_id: b.dataset.id, nota: nota.trim() });
    b.disabled = false;
    if (!r.ok) { L.atencao.erro = textoErro(r); redesenhar(); return; }
    toast(r.ja_resolvido ? 'Este alerta já estava resolvido' : 'Alerta resolvido');
    CARGAS.atencao(FRESCO);
  },
  'confirmar-venda'(b) {
    const l = leadSel(b.dataset.id); if (!l) return;
    janela({
      titulo: 'Confirmar venda no CTN',
      html: `<div class="sub" style="margin-bottom:10px">${esc(l.nome)} · ${esc(nomeVend(l.vendedor))}. Só confirme depois de achar o CPF no CTN.</div>
<label class="lbl" for="lm-mat" style="display:block">Matrícula no CTN</label><div class="campo"><input id="lm-mat" inputmode="numeric" autocomplete="off"></div>
<label class="lbl" for="lm-data" style="display:block;margin-top:10px">Data da venda no CTN</label><div class="campo"><input id="lm-data" type="date" value="${hojeTxt()}" max="${hojeTxt()}"></div>`,
      botao: 'Continuar',
      validar: (r) => {
        const mat = soDigitos(r.querySelector('#lm-mat').value);
        const dt = r.querySelector('#lm-data').value;
        if (!mat) return { erro: 'Digite a matrícula (só números).' };
        if (!/^\d{4}-\d\d-\d\d$/.test(dt)) return { erro: 'Escolha a data do CTN.' };
        return { dados: { lead_id: l.lead_id, matricula: mat, data_ctn: dt }, resumo: `Confirmar a venda de <b>${esc(l.nome)}</b> (${esc(nomeVend(l.vendedor))}) com matrícula <b>${esc(mat)}</b> e data do CTN <b>${esc(dataBR(dt))}</b>? Ela passa a contar como venda.` };
      },
      executar: (d) => api('lider_confirmar_venda', d).then((r) => { if (r.ok) CARGAS.leads(FRESCO); return r; }),
      sucesso: (r) => (r.ja_confirmada ? 'Esta venda já estava confirmada' : 'Venda confirmada'),
    });
  },
  transferir(b) {
    const l = leadSel(b.dataset.id); if (!l) return;
    janela({
      titulo: 'Transferir lead',
      html: `<div class="sub" style="margin-bottom:10px">${esc(l.nome)} está com ${esc(nomeVend(l.vendedor))}. A vida útil recomeça com o novo vendedor.</div>
<label class="lbl" for="lm-para" style="display:block">Passar para</label><div class="campo"><select id="lm-para"><option value="">Escolha o vendedor</option>${opcoesVend(l.vendedor)}</select></div>`,
      botao: 'Continuar',
      validar: (r) => {
        const para = r.querySelector('#lm-para').value;
        if (!para) return { erro: 'Escolha o vendedor.' };
        return { dados: { lead_id: l.lead_id, para }, resumo: `Transferir <b>${esc(l.nome)}</b> de ${esc(nomeVend(l.vendedor))} para <b>${esc(nomeVend(para))}</b>?` };
      },
      executar: (d) => api('lider_transferir', d).then((r) => { if (r.ok) CARGAS.leads(FRESCO); return r; }),
      sucesso: 'Lead transferido',
    });
  },
  conflito(b) {
    const l = leadSel(b.dataset.id); if (!l) return;
    janela({
      titulo: 'Resolver conflito',
      html: `<div class="sub" style="margin-bottom:10px">${esc(l.nome)}: o mesmo telefone foi registrado por mais de um vendedor. Escolha quem fica com o lead ou encerre.</div>
<label class="lbl" for="lm-fica" style="display:block">Decisão</label><div class="campo"><select id="lm-fica"><option value="">Escolha</option>${L.vendedores.filter((v) => v.ativo !== false).map((v) => `<option value="${esc(v.chave)}">Fica com ${esc(v.nome)} · ${esc(v.chave)}</option>`).join('')}<option value="__encerrar">Encerrar o lead</option></select></div>`,
      botao: 'Continuar',
      validar: (r) => {
        const v = r.querySelector('#lm-fica').value;
        if (!v) return { erro: 'Escolha quem fica com o lead ou encerre.' };
        if (v === '__encerrar') return { dados: { lead_id: l.lead_id, encerrar: true }, resumo: `<b>Encerrar</b> o lead ${esc(l.nome)}? Ele sai da carteira dos vendedores.` };
        return { dados: { lead_id: l.lead_id, fica_com: v }, resumo: `O lead ${esc(l.nome)} fica com <b>${esc(nomeVend(v))}</b> e a vida útil recomeça. Confirma?` };
      },
      executar: (d) => api('lider_resolver_conflito', d).then((r) => { if (r.ok) CARGAS.leads(FRESCO); return r; }),
      sucesso: (r) => (r.ja_resolvido ? 'Este conflito já estava resolvido' : 'Conflito resolvido'),
    });
  },
  'recusar-venda'(b) {
    const l = leadSel(b.dataset.id); if (!l) return;
    janela({
      titulo: 'Recusar venda lançada',
      html: `<div class="sub" style="margin-bottom:10px">${esc(l.nome)} · ${esc(nomeVend(l.vendedor))}. O lead volta para ativo na carteira do vendedor, que recebe o aviso com o motivo. Venda já confirmada no CTN não se recusa.</div>
<label class="lbl" for="lm-motivo" style="display:block">Motivo</label><div class="campo"><textarea id="lm-motivo" rows="3" placeholder="Ex.: CPF não encontrado no CTN; cliente desistiu na hora do cadastro"></textarea></div>`,
      botao: 'Continuar',
      perigo: true,
      validar: (r) => {
        const motivo = r.querySelector('#lm-motivo').value.trim();
        if (motivo.length < 5) return { erro: 'Escreva o motivo (o vendedor vai ler).' };
        return { dados: { lead_id: l.lead_id, motivo }, resumo: `Recusar a venda lançada de <b>${esc(l.nome)}</b> (${esc(nomeVend(l.vendedor))})? O lead volta para ativo. Motivo: ${esc(motivo)}` };
      },
      executar: (d) => api('lider_recusar_venda', d).then((r) => { if (r.ok) CARGAS.leads(FRESCO); return r; }),
      sucesso: 'Venda recusada · o lead voltou para ativo',
    });
  },
  falta(b) {
    const chave = b.dataset.id;
    const hoje = hojeTxt();
    janela({
      titulo: `Falta de ${nomeVend(chave)}`,
      html: `<label class="lbl" for="lm-fdata" style="display:block">Dia</label><div class="campo"><input id="lm-fdata" type="date" value="${hoje}"></div>
<label class="lbl" for="lm-ftipo" style="display:block;margin-top:10px">O que lançar</label><div class="campo"><select id="lm-ftipo"><option value="1">Faltou neste dia</option><option value="0">Tirar a falta deste dia</option></select></div>
<label class="lbl" for="lm-fobs" style="display:block;margin-top:10px">Observação (opcional)</label><div class="campo"><input id="lm-fobs" autocomplete="off" placeholder="Ex.: atestado"></div>
<div class="sub" style="margin-top:8px">Dia com falta sai dos dias trabalhados e da projeção. Sábado, domingo e feriado não têm expediente.</div>`,
      botao: 'Continuar',
      validar: (r) => {
        const dt = r.querySelector('#lm-fdata').value;
        const falta = r.querySelector('#lm-ftipo').value === '1';
        const obs = r.querySelector('#lm-fobs').value.trim();
        if (!/^\d{4}-\d\d-\d\d$/.test(dt)) return { erro: 'Escolha o dia.' };
        const d = data(dt); const sem = d && (d.getDay() === 0 || d.getDay() === 6);
        if (sem) return { erro: 'Sábado e domingo não têm expediente.' };
        return { dados: { vendedor: chave, data: dt, falta, ...(obs ? { obs } : {}) }, resumo: `${falta ? 'Lançar falta' : 'Tirar a falta'} de <b>${esc(nomeVend(chave))}</b> em <b>${esc(dataBR(dt))}</b>?` };
      },
      executar: (d) => api('lider_falta', d).then((r) => { if (r.ok) CARGAS.mes(FRESCO); return r; }),
      sucesso: (r) => (r.recusado ? 'Dia sem expediente: falta não lançada' : 'Falta registrada'),
    });
  },
  'ajustar-vendedor'(b) {
    const chave = b.dataset.id;
    const v = (L.vend.r && L.vend.r.vendedores || []).find((x) => x.chave === chave) || {};
    const ativo = !(v.ativo === false || v.ativo === 'false');
    janela({
      titulo: `Ajustar ${nomeVend(chave)}`,
      html: `<label class="lbl" for="lm-meta" style="display:block">Meta do mês (vendas confirmadas)</label><div class="campo"><input id="lm-meta" type="number" inputmode="numeric" min="0" max="500" value="${v.meta_mes == null ? '' : esc(v.meta_mes)}"></div>
<label class="lbl" for="lm-ativo" style="display:block;margin-top:10px">Situação</label><div class="campo"><select id="lm-ativo"><option value="1" ${ativo ? 'selected' : ''}>Ativo</option><option value="0" ${ativo ? '' : 'selected'}>Inativo (não entra mais no app)</option></select></div>
<label class="lbl" for="lm-link" style="display:block;margin-top:10px">Link oficial de cadastro</label><div class="campo"><input id="lm-link" type="url" autocomplete="off" spellcheck="false" placeholder="https://…" value="${esc(v.link_cadastro || '')}"></div>
<div class="sub" style="margin-top:8px">Cole o link idpv oficial do vendedor. Deixe vazio para tirar o botão "Cadastrar agora".</div>`,
      botao: 'Continuar',
      validar: (r) => {
        const metaTxt = r.querySelector('#lm-meta').value.trim();
        const novoAtivo = r.querySelector('#lm-ativo').value === '1';
        const link = r.querySelector('#lm-link').value.trim();
        const dados = { vendedor: chave };
        const mud = [];
        if (metaTxt !== '' && Number(metaTxt) !== num(v.meta_mes)) {
          const m = Number(metaTxt);
          if (!Number.isInteger(m) || m < 0 || m > 500) return { erro: 'Meta do mês: número inteiro de 0 a 500.' };
          dados.meta_mes = m; mud.push(`meta do mês <b>${fmt(m)}</b>`);
        }
        if (novoAtivo !== ativo) { dados.ativo = novoAtivo; mud.push(novoAtivo ? '<b>ativar</b>' : '<b>inativar</b>'); }
        if (link !== String(v.link_cadastro || '')) {
          if (link && !/^https:\/\/[^\s]+$/i.test(link)) return { erro: 'O link precisa começar com https:// e não ter espaços.' };
          dados.link_cadastro = link; mud.push(link ? 'trocar o link oficial' : '<b>tirar</b> o link oficial');
        }
        if (!mud.length) return { erro: 'Nada mudou.' };
        return { dados, resumo: `${esc(nomeVend(chave))}: ${mud.join(', ')}?` };
      },
      executar: (d) => api('lider_vendedor_ajustar', d).then((r) => { if (r.ok) CARGAS.vendedores(FRESCO); return r; }),
      sucesso: 'Vendedor ajustado',
    });
  },
  'definir-senha'(b) {
    const chave = b.dataset.id;
    janela({
      titulo: `Senha de ${nomeVend(chave)}`,
      html: `<label class="lbl" for="lm-s1" style="display:block">Nova senha (4 letras ou números, ou mais)</label><div class="campo"><input id="lm-s1" type="password" autocapitalize="none" autocorrect="off" spellcheck="false" autocomplete="new-password"></div>
<label class="lbl" for="lm-s2" style="display:block;margin-top:10px">Repita a senha</label><div class="campo"><input id="lm-s2" type="password" autocapitalize="none" autocorrect="off" spellcheck="false" autocomplete="new-password"></div>`,
      botao: 'Salvar senha',
      semConfirmacao: true,
      validar: (r) => {
        const s1 = r.querySelector('#lm-s1').value; const s2 = r.querySelector('#lm-s2').value;
        if (s1.length < 4) return { erro: 'A senha precisa de 4 letras ou números, ou mais.' };
        if (s1 !== s2) return { erro: 'As duas senhas não são iguais.' };
        return { dados: { vendedor: chave, senha: s1 } };
      },
      executar: (d) => api('lider_definir_senha', d),
      sucesso: 'Senha definida',
    });
  },
  'liberar-aparelho'(b) {
    const chave = b.dataset.id;
    janela({
      titulo: 'Liberar aparelho',
      html: `<div class="sub">${esc(nomeVend(chave))} (${esc(chave)}) poderá entrar por um celular novo. O aparelho antigo deixa de entrar.</div>`,
      botao: 'Liberar',
      validar: () => ({ dados: { vendedor: chave }, resumo: `Liberar o aparelho de <b>${esc(nomeVend(chave))}</b>?` }),
      executar: (d) => api('lider_liberar_aparelho', d).then((r) => { if (r.ok) CARGAS.vendedores(FRESCO); return r; }),
      sucesso: 'Aparelho liberado',
    });
  },
};

/** 13.3: líder que vende abre a própria carteira (mesmas telas e fila do vendedor, com o token de líder). */
async function abrirCarteira(destino) {
  const r = await usarSessaoLider(L.sessao);
  if (!r.ok) { toast(r.mensagem || 'Não foi possível abrir a sua carteira.'); return; }
  location.hash = destino;
}

document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-l]');
  if (!b || !b.closest('.lid')) return;
  const fn = ACOES[b.dataset.l];
  if (!fn) return;
  if (b.tagName === 'BUTTON' || b.tagName === 'TR') e.preventDefault();
  // Trava de toque duplo: a mesma ação no mesmo botão não roda de novo enquanto a primeira não terminar.
  if (b.dataset.lOcupado) return;
  const r = fn(b, e);
  if (r && typeof r.then === 'function') {
    b.dataset.lOcupado = '1';
    r.finally(() => { delete b.dataset.lOcupado; });
  }
});
// v0.6.2: dica do gráfico do Mês (passar o mouse, tocar ou chegar pelo teclado num dia). Texto por textContent.
function mostrarDica(alvo) {
  const caixa = alvo.closest('.g-caixa'); if (!caixa) return;
  let d = caixa.querySelector('.g-dica');
  if (!d) { d = document.createElement('div'); d.className = 'g-dica'; d.setAttribute('role', 'status'); caixa.appendChild(d); }
  d.textContent = '';
  String(alvo.getAttribute('data-dica') || '').split('|').forEach((t, i) => { const el = document.createElement(i ? 'div' : 'b'); el.textContent = t; d.appendChild(el); });
  const rc = caixa.getBoundingClientRect(); const ra = alvo.getBoundingClientRect();
  const x = ra.left - rc.left + ra.width / 2;
  d.style.top = '4px';
  d.style.left = `${Math.max(0, Math.min(rc.width - d.offsetWidth, x + 14 + d.offsetWidth > rc.width ? x - 14 - d.offsetWidth : x + 14))}px`;
  d.hidden = false;
}
function esconderDica(alvo) { const d = alvo.closest('.g-caixa') && alvo.closest('.g-caixa').querySelector('.g-dica'); if (d) d.hidden = true; }
for (const [ev, fn] of [['pointerover', mostrarDica], ['focusin', mostrarDica], ['pointerout', esconderDica], ['focusout', esconderDica]]) {
  document.addEventListener(ev, (e) => { const g = e.target.closest && e.target.closest('.g-hit[data-dica]'); if (g) fn(g); });
}
// v0.6.2: detalhe aberto de cada vendedor no Mês continua aberto quando a tela redesenha (falta lançada, troca de aba)
document.addEventListener('toggle', (e) => {
  const d = e.target; if (!d.classList || !d.classList.contains('vb') || !d.dataset.chave) return;
  const ab = L.mes.abertos || (L.mes.abertos = new Set());
  if (d.open) ab.add(d.dataset.chave); else ab.delete(d.dataset.chave);
}, true);
// v0.6.2: o gráfico do Mês é desenhado na largura do cartão; ao girar o celular ou mudar a janela, redesenha
let _redim = 0;
window.addEventListener('resize', () => { clearTimeout(_redim); _redim = setTimeout(() => { if (L.aba === 'mes' && L.mes.r && document.querySelector('.g-mes')) redesenhar(); }, 200); });
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter') return;
  const tr = e.target.closest && e.target.closest('tr[data-l="abrir-lead"]');
  if (tr) ACOES['abrir-lead'](tr);
});
document.addEventListener('change', (e) => {
  const id = e.target.id;
  if (id === 'l-data-hoje' && e.target.value) { L.hoje.data = e.target.value; CARGAS.hoje(); }
  if (id === 'l-data-equipe' && e.target.value) { L.equipe.data = e.target.value; CARGAS.equipe(); }
  if (id === 'l-data-mapa' && e.target.value) trocarDataMapa(e.target.value);
  if (id === 'l-mes' && /^\d{4}-\d\d$/.test(e.target.value)) { L.mes.mes = e.target.value; L.mes.r = null; CARGAS[L.aba](); }
  if (id === 'l-f-vend') { L.leads.vendedor = e.target.value; CARGAS.leads(); }
  if (id === 'l-f-status') { L.leads.status = e.target.value; CARGAS.leads(); }
});
document.addEventListener('submit', async (e) => {
  if (e.target.id === 'l-form-busca') {
    e.preventDefault();
    L.leads.busca = document.getElementById('l-busca').value;
    CARGAS.leads();
  }
  if (e.target.id === 'l-form-entrar') {
    e.preventDefault();
    const chave = document.getElementById('l-chave').value.trim().toUpperCase();
    const senha = document.getElementById('l-senha').value;
    const caixa = document.getElementById('l-erro-entrar');
    const mostrar = (m) => { caixa.innerHTML = `<div class="banner banner-ruim">${esc(m)}</div>`; };
    if (!chave) return mostrar('Digite sua chave de líder (ex.: L01).');
    if (!senha) return mostrar('Digite a senha.');
    const botao = e.target.querySelector('button[type=submit]');
    botao.disabled = true;
    const r = await api('lider_login', { lider: chave, senha });
    botao.disabled = false;
    if (!r.ok) return mostrar(textoErro(r));
    await G().apagarTudo(chave); // 17.2: troca de líder no aparelho: o guardado de outro líder sai
    L.sessao = { token: r.token, expira_em: r.expira_em, lider: { chave, ...(r.lider || {}), vende: !!(r.lider && r.lider.vende) } };
    L.erroEntrar = '';
    // I13: celular com conta ou fila de VENDEDOR = líder entrou para ajudar: a sessão não fica guardada no aparelho
    // (some ao fechar o app). No celular do próprio líder continua guardada.
    const celularDeVendedor = (EV.sessao && !ehLider()) || (EV.fila.length && !ehLider());
    if (!L.demo && !celularDeVendedor) {
      await L.db.set('sessao_lider', L.sessao);
      window.dispatchEvent(new CustomEvent('cdt-lider-entrou')); // 21: no APK, liga a rota do líder que vende
    }
    location.hash = '#lider/hoje';
  }
});
