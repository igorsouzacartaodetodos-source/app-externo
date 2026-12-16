// Sistema do líder (v0.2, contrato seção 9): rota #lider/..., tela larga com menu lateral.
// O líder trabalha ONLINE (sem fila): erro de rede mostra aviso e botão "Tentar de novo".
// CPF completo só aparece na ficha do lead; nunca em lista, log ou console.
import { ic } from './icones.js';
import { chamar, codigoErro, mensagemErro } from './api.js';
import { cepBonito } from './ruas.js';
import { esc, iniciais, data, mesmoDia, hora, diaLongo, diaCurto, telefoneBonito, soDigitos } from './util.js';
import { E as EV, usarSessaoLider, sair as sairCarteira, ehLider } from './estado.js';
import {
  configurarMapa, htmlMapa, montarMapa, pararMapa, atualizarMapa, carregar as carregarMapa, selecionarMapa, trocarDataMapa,
  preselecionarMapa, limparMapa,
} from './mapa.js';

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
};

const ABAS = [
  ['hoje', 'layout-dashboard', 'Hoje'],
  ['equipe', 'users', 'Equipe'],
  ['mapa', 'map', 'Mapa'],
  ['leads', 'list-search', 'Leads'],
  ['atencao', 'alert-triangle', 'Atenção'],
  ['vendedores', 'user-cog', 'Vendedores'],
];
// 13.1: 'fechou' (servidor antigo) = 'venda' (venda lançada, aguardando o CTN). Só 'venda_confirmada' conta como venda.
const STATUS = {
  ativo: ['ativo', 't-g'], conflito: ['conflito', 't-q'], venda: ['venda lançada · aguarda CTN', 't-m'], venda_confirmada: ['venda confirmada', 't-g'],
  perdido: ['perdido', 't-n'], encerrado: ['encerrado', 't-n'], devolvido_gestao: ['devolvido à gestão', 't-n'], transferido_interna: ['com a interna', 't-f'],
};
const TEMP = { quente: ['Quente', 't-q'], morno: ['Morno', 't-m'], frio: ['Frio', 't-f'] };
const CORES_AV = [['#E4F3E8', '#1D6B3C'], ['#E0EEFA', '#24578A'], ['#FDE3DF', '#A8301F'], ['#FFF0D2', '#8A5A00'], ['#EEE6FA', '#5B3A8A']];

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
const CURTO = { venda: 'venda lançada', venda_confirmada: 'venda CTN', devolvido_gestao: 'devolvido', transferido_interna: 'interna' };
const normSt = (s) => (s === 'fechou' ? 'venda' : s);
const tagStatus = (s0, curto = false) => { const s = normSt(s0); const [t, c] = STATUS[s] || [s || '?', 't-n']; return `<span class="tag ${c}">${esc(curto && CURTO[s] ? CURTO[s] : t)}</span>`; };
/** Vendas lançadas (aguardando o CTN): nome novo do servidor 0.5; o antigo 'fechou_declarado' é o mesmo número. */
const lancadas = (v) => num(v.vendas_lancadas ?? v.fechou_declarado);
const tagTemp = (t) => { const [x, c] = TEMP[t] || [t || '—', 't-n']; return `<span class="tag ${c}">${esc(x)}</span>`; };

// ---------- API ----------
async function api(acao, dados = {}) {
  const corpo = acao === 'lider_login' ? dados : { token: L.sessao && L.sessao.token, ...dados };
  const r = L.demo ? await (await import('./lider-demo.js')).responderDemo(acao, corpo) : await chamar(acao, corpo, { timeoutMs: 45000 });
  if (!r.ok && codigoErro(r) === 'token_expirado') await sairLider('Sua sessão de líder venceu. Entre de novo.');
  return r;
}
const textoErro = (r) => {
  const c = codigoErro(r);
  if (c === 'sem_rede') return 'Sem internet. O sistema do líder precisa de sinal.';
  if (c === 'ocupado') return 'O servidor está ocupado. Tente de novo em instantes.';
  return mensagemErro(r) || 'Não deu certo agora. Tente de novo.';
};

// ---------- sessão ----------
export async function iniciarLider({ db, demo }) {
  L.db = db;
  L.demo = demo;
  configurarMapa({
    api,
    // null = a sessão saiu (a tela já mudou); senão o texto do erro
    tratarErro: (r) => { const c = codigoErro(r); if (c === 'token_expirado') return null; if (c === 'negado') { sairLider(textoErro(r)); return null; } return textoErro(r); },
  });
  // A carteira do líder pode entrar de novo (sessão vencida) pela tela do vendedor: pega o token novo.
  window.addEventListener('cdt-sessao-lider', (e) => { if (e.detail && e.detail.token) { L.sessao = e.detail; } });
  // O Sair do vendedor apaga também a sessão de líder deste aparelho.
  window.addEventListener('cdt-sair', () => { if (!L.demo) { L.sessao = null; limparMapa(); } });
  if (demo) {
    L.sessao = (await import('./lider-demo.js')).sessaoLiderDemo();
    // Só na demonstração: ?sel=<lead_id> abre a ficha (para conferir a tela).
    const sel = new URLSearchParams(location.search).get('sel');
    if (sel) L.leads.sel = sel;
    preselecionarMapa(new URLSearchParams(location.search).get('vsel'));
  }
  else L.sessao = (await db.get('sessao_lider')) || null;
}

async function sairLider(motivo = '') {
  L.sessao = null;
  L.erroEntrar = motivo;
  L.vendedores = [];
  L.hoje.r = L.equipe.r = L.vend.r = null; L.leads.lista = L.atencao.lista = null; L.leads.sel = L.atencao.sel = null;
  limparMapa();
  if (L.db && !L.demo) await L.db.del('sessao_lider');
  if (location.hash !== '#lider') location.hash = '#lider'; else desenharLider(L.tela, '', true);
}

// ---------- casca (menu lateral) ----------
function casca(aba, corpo) {
  const ab = L.alertasAbertos;
  const s = L.sessao.lider || {};
  return `<div class="lid">
<nav class="side" aria-label="Menu do líder"><div class="logo-l"><b>CT</b><span>CDT Externos</span></div>
${s.vende ? `<button type="button" class="ni ni-mais" data-l="lancar">${ic('plus')}Anotar · Venda</button>` : ''}
${ABAS.map(([id, icone, txt]) => `<a class="ni ${aba === id ? 'on' : ''}" href="#lider/${id}" ${aba === id ? 'aria-current="page"' : ''}>${ic(icone)}${txt}${id === 'atencao' && ab ? `<em aria-label="${ab} abertos">${ab}</em>` : ''}</a>`).join('')}
${s.vende ? `<button type="button" class="ni" data-l="minha-carteira">${ic('address-book')}Minha carteira</button>` : ''}
<div class="me"><div class="a" aria-hidden="true">${esc(iniciais(s.nome || s.chave))}</div><div class="txt"><div style="font-weight:700;font-size:14px">${esc(s.nome || s.chave || '')}</div><div style="font-size:12px;color:#B9D3C4">${esc(s.unidade || '')}${L.demo ? ' · demo' : ''}</div></div><button type="button" data-l="sair" aria-label="Sair do sistema do líder">${ic('logout')}</button></div>
</nav>
<main class="main">${corpo}${L.demo ? '<div class="note" style="text-align:center;margin-top:16px">Demonstração · dados fictícios</div>' : ''}</main></div>`;
}

function estadoCarga(st, recarregar) {
  if (st.erro) return `<div class="banner" style="background:#FDE3DF;color:#7E2214"><b>${esc(st.erro)}</b><div style="margin-top:8px"><button type="button" class="btn b-dark" data-l="${recarregar}">${ic('refresh')} Tentar de novo</button></div></div>`;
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
  const topo = `<div class="top"><div><h1>Hoje</h1><div class="sub">${esc(diaLongo(d))}${st.r ? ` · ${esc(periodoTxt(st.r.periodo))}` : ''}</div></div>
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
    if (!sync || !mesmoDia(sync, new Date())) return '<span class="tag t-q">sem envio hoje</span>';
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
<div style="font-size:13px;margin-top:10px">${abertos.slice(0, 5).map((a) => `<a href="#lider/atencao" data-l="ver-alerta" data-id="${esc(a.alerta_id)}" class="row" style="gap:8px;margin-bottom:9px;align-items:flex-start"><span class="ponto" style="background:${a.gravidade === 'alta' ? '#E5533D' : '#F2A93B'}"></span><div><b>${esc(a.tipo)}</b><br><span class="sub">${esc(nomeVend(a.vendedor, a.vendedor_nome))} · ${esc(quandoL(a.criado_em))}</span></div></a>`).join('') || '<div class="sub">Nada aberto.</div>'}
${abertos.length > 5 ? `<a href="#lider/atencao" class="sub">e mais ${abertos.length - 5}…</a>` : ''}</div></div>`;
  const mes = r._mes || (st.periodo === 'mes' ? r.periodo : null);
  const proj = `<div class="card dark"><div class="k">Projeção do mês</div><div class="n">${e.projecao_mes == null ? '—' : fmt(e.projecao_mes)} <small>de ${fmt(e.meta_mes)}</small></div>
<div class="bar" style="margin-top:10px;background:rgba(255,255,255,.18)"><i style="width:${num(e.meta_mes) && e.projecao_mes != null ? Math.min(100, Math.round((e.projecao_mes / e.meta_mes) * 100)) : 0}%;background:#C8F04D"></i></div>
<div class="s" style="margin-top:9px;color:#DDEBE2">${mes && e.projecao_mes != null ? `${fmt(e.vendas_mes)} vendas ÷ ${fmt(mes.dias_uteis_passados)} dias úteis × ${fmt(mes.dias_uteis)} dias úteis = ${fmt(e.projecao_mes)}` : `${fmt(e.vendas_mes)} vendas confirmadas no mês até aqui`}</div>
<div class="s" style="color:#B9D3C4">Meta do mês só informativa (meta da semana × semanas)</div></div>`;

  return topo + estadoCarga(st, 'recarregar') + cards + `<div class="grid g2a" style="margin-top:14px"><div class="grid">${tabela}<div class="grid g2b">${funil}${carteira}</div></div><div class="grid" style="align-content:start">${atencao}${proj}</div></div>`;
}
function periodoTxt(p) { return p ? (p.inicio === p.fim ? `dia ${dataBR(p.inicio)}` : `${dataBR(p.inicio)} a ${dataBR(p.fim)} · ${fmt(p.dias_uteis_passados)} de ${fmt(p.dias_uteis)} dias úteis`) : ''; }

// ---------- Equipe ----------
function telaEquipe() {
  const st = L.equipe;
  const topo = `<div class="top"><div><h1>Equipe</h1><div class="sub">${st.r ? `Semana ${esc(periodoTxt(st.r.periodo))}` : 'Semana'} · comparativo visível só para o líder e a gestão</div></div>
<label class="chip-l">${ic('calendar')}<span class="sr">Semana da data</span><input type="date" id="l-data-equipe" value="${esc(st.data)}"></label></div>`;
  if (!st.r) return topo + (estadoCarga(st, 'recarregar') || carregando);
  const e = st.r.equipe || {}; const vs = st.r.vendedores || [];
  const linha = (v, tot) => {
    const meta = num(v.meta_semana); const vend = num(v.vendas_semana);
    const p = meta ? Math.min(100, Math.round((vend / meta) * 100)) : 0;
    return `<td><div class="row" style="justify-content:flex-end;gap:8px"><div class="bar" style="width:70px"><i style="width:${p}%"></i></div><b>${fmt(vend)}</b> de ${fmt(meta)}</div></td>
<td>${num(v.faltam_semana) ? `<b style="color:${tot ? 'inherit' : '#A8301F'}">${fmt(v.faltam_semana)}</b>` : '<span class="tag t-g">meta batida</span>'}</td>
<td>${fmt(lancadas(v))}</td><td>${fmt(v.carteira_ativa)}/${fmt(v.teto || 30)}</td>
<td>${num(v.vence_em_3_dias) && !tot ? `<span class="tag t-m">${fmt(v.vence_em_3_dias)}</span>` : fmt(v.vence_em_3_dias)}</td>
<td>${num(v.sem_contato_5_dias) >= 5 && !tot ? `<span class="tag t-q">${fmt(v.sem_contato_5_dias)}</span>` : fmt(v.sem_contato_5_dias)}</td>
<td>${fmt(v.conflitos)}</td><td>${fmt(v.retornos_atrasados)}</td><td>${tot ? '' : esc(quandoL(v.ultimo_sync_em))}</td>`;
  };
  const tabela = `<div class="card"><div class="rola"><table><thead><tr><th>Vendedor</th><th>Vendas × meta</th><th>Faltam</th><th>Vendas lançadas (aguardam CTN)</th><th>Carteira</th><th>Vence em 3 dias</th><th>Sem contato 5 dias</th><th>Conflitos</th><th>Retornos atrasados</th><th>Último envio</th></tr></thead><tbody>
${vs.map((v) => `<tr><td>${avVend(v.chave, v.nome)}<b>${esc(v.nome)}</b></td>${linha(v)}</tr>`).join('')}
<tr class="total"><td style="padding-left:12px">Equipe</td>${linha(e, true)}</tr></tbody></table></div>
<div class="note">Carteira, vence em 3 dias, sem contato, conflitos e retornos atrasados: retrato de agora${st.data !== hojeTxt() ? ', não da semana escolhida' : ''}.</div><div class="note" style="margin-top:4px">${esc(soma(vs, 'vendas_semana', e.vendas_semana))} vendas de ${esc(soma(vs, 'meta_semana', e.meta_semana))} de meta · faltam ${esc(soma(vs, 'faltam_semana', e.faltam_semana))} · carteira ${esc(soma(vs, 'carteira_ativa', e.carteira_ativa))} · vencem em 3 dias ${esc(soma(vs, 'vence_em_3_dias', e.vence_em_3_dias))} · sem contato 5 dias ${esc(soma(vs, 'sem_contato_5_dias', e.sem_contato_5_dias))}</div></div>`;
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
  const topo = `<div class="top"><div><h1>Leads</h1><div class="sub">Ficha com CPF completo: só o líder vê</div></div></div>`;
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
  if (l.status === 'conflito') botoes.push(`<button type="button" class="btn b-dark" data-l="conflito" data-id="${esc(l.lead_id)}">${ic('arrows-exchange')} Resolver conflito</button>`);
  if (['ativo', 'venda', 'devolvido_gestao'].includes(st)) botoes.push(`<button type="button" class="btn b-out" data-l="transferir" data-id="${esc(l.lead_id)}">${ic('arrow-right')} Transferir</button>`);
  return `<div class="card ficha" aria-label="Ficha do lead">
<div class="row" style="justify-content:space-between;align-items:flex-start"><div class="row"><span class="av" style="width:48px;height:48px;border-radius:15px;font-size:16px;background:#FDE3DF;color:#A8301F">${esc(iniciais(l.nome))}</span><div><div style="font-size:20px;font-weight:700">${esc(l.nome)}</div><div class="sub">${esc([l.endereco, l.bairro, l.cep ? `CEP ${cepBonito(l.cep)}` : ''].filter(Boolean).join(' · '))}</div></div></div>
<button type="button" class="btn b-out" data-l="fechar-ficha" aria-label="Fechar ficha" style="padding:0 10px">${ic('x')}</button></div>
<div class="row" style="margin:10px 0 12px;gap:6px">${tagStatus(l.status)}${tagTemp(l.temperatura)}${l.autorizou_contato ? '<span class="tag t-g">autorizou contato</span>' : '<span class="tag t-n">não autorizou</span>'}</div>
<div class="grid" style="grid-template-columns:1fr 1fr;gap:8px">
${caixa('Telefone', esc(telefoneBonito(l.telefone)))}${caixa('CPF (só líder)', cpfTxt ? esc(cpfTxt) : '<span style="color:#5E6F65;font-weight:500">não anotado</span>', cpfTxt ? 'class="cpf"' : '')}
${caixa('Vendedor', esc(`${nomeVend(l.vendedor, l.vendedor_nome)} · ${l.vendedor}`))}${caixa('Canal', esc(l.canal || '—'))}
${caixa('Vida útil', esc(vida))}${caixa('Retorno', esc(l.voltar_em ? `${quandoL(l.voltar_em)} · ${l.voltar_tipo || ''}` : '—'))}
${caixa('Anotado', esc(quandoL(l.criado_em)))}${caixa('Último contato', esc(quandoL(l.ultimo_contato_em)))}
${caixa('Dependentes', esc(l.dependentes === '' || l.dependentes == null ? '—' : String(l.dependentes)))}${caixa('Necessidade', esc(l.necessidade || '—'))}
${l.email ? caixa('E-mail', esc(l.email)) : ''}${l.observacao ? caixa('Observação', esc(l.observacao)) : ''}
</div>
${caixa('Desfecho', esc(desf)).replace('class="caixa"', 'class="caixa" style="margin-top:8px"')}
${botoes.length ? `<div class="row" style="flex-wrap:wrap;margin-top:14px">${botoes.join('')}</div>` : ''}
<div class="lbl" style="margin-top:16px">Linha do tempo</div>
<div class="tl-l">${(l.historico || []).map((h) => `<div><b>${esc(quandoL(h.em))}</b> · ${esc(h.texto)}</div>`).join('') || '<div class="sub">Sem histórico.</div>'}</div></div>`;
}

// ---------- Atenção ----------
const ICONE_ALERTA = (t) => (/cpf/i.test(t) ? 'alert-circle' : /telefone/i.test(t) ? 'copy' : /aparelho|celular/i.test(t) ? 'device-mobile-off' : /visita/i.test(t) ? 'calendar-x' : /contato|vence|vida/i.test(t) ? 'hourglass-high' : /interna/i.test(t) ? 'arrows-exchange' : 'alert-triangle');
function telaAtencao() {
  const st = L.atencao;
  const lista = st.lista || [];
  const abertos = lista.filter((a) => a.status === 'aberto');
  const alta = abertos.filter((a) => a.gravidade === 'alta').length;
  const topo = `<div class="top"><div><h1>Atenção</h1><div class="sub">${esc(diaLongo(new Date()))} · só o líder vê; o vendedor nunca vê estes alertas</div></div>
<div class="row">${st.lista && st.status !== 'resolvido' ? `<span class="tag t-q" style="padding:7px 12px;font-size:12.5px">${alta} alta</span><span class="tag t-m" style="padding:7px 12px;font-size:12.5px">${abertos.length - alta} média</span>` : ''}
<div class="seg2" role="group" aria-label="Quais alertas">${[['aberto', 'Abertos'], ['resolvido', 'Resolvidos'], ['todos', 'Todos']].map(([k, t]) => `<button type="button" data-l="alertas-status" data-v="${k}" aria-pressed="${st.status === k}">${t}</button>`).join('')}</div></div></div>`;
  if (!st.lista) return topo + (estadoCarga(st, 'recarregar') || carregando);
  const porTipo = {};
  lista.forEach((a) => { porTipo[a.tipo] = (porTipo[a.tipo] || 0) + 1; });
  const tipos = Object.entries(porTipo);
  const cartoes = lista.map((a) => `<button type="button" class="card" data-l="ver-alerta" data-id="${esc(a.alerta_id)}" style="display:block;width:100%;padding:0;overflow:hidden;margin-bottom:10px;text-align:left;${st.sel === a.alerta_id ? 'box-shadow:0 0 0 2px #0F3D2E,0 2px 12px rgba(15,61,46,.07)' : ''}">
<div style="height:5px;background:${a.status !== 'aberto' ? '#CBD6C8' : a.gravidade === 'alta' ? '#E5533D' : '#F2A93B'}"></div>
<div class="alerta-item"><span style="color:${a.gravidade === 'alta' ? '#A8301F' : '#8A5A00'}">${ic(ICONE_ALERTA(a.tipo))}</span><div style="flex:1;min-width:0"><b style="font-size:14.5px">${esc(a.tipo)}</b><div class="sub" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(nomeVend(a.vendedor, a.vendedor_nome))} · ${esc(quandoL(a.criado_em))}${a.status !== 'aberto' ? ' · resolvido' : ''}</div></div>${ic('chevron-right')}</div></button>`).join('') || '<div class="card vazio">Nenhum alerta aqui.</div>';
  const resumo = tipos.length ? `<div class="card" style="margin-top:4px"><div class="lbl">Por tipo</div><table><tbody>${tipos.map(([t, n]) => `<tr><td>${esc(t)}</td><td><b>${n}</b></td></tr>`).join('')}<tr class="total"><td>Total</td><td>${lista.length}</td></tr></tbody></table>${tipos.length > 1 ? `<div class="note">${tipos.map(([, n]) => n).join(' + ')} = ${lista.length}</div>` : ''}</div>` : '';
  const a = lista.find((x) => x.alerta_id === st.sel) || lista[0];
  return topo + estadoCarga(st, 'recarregar') + `<div class="grid g2c" style="align-items:start"><div>${cartoes}${resumo}</div>${a ? detalheAlerta(a) : '<div class="card vazio">Sem alerta selecionado.</div>'}</div>`;
}

function detalheAlerta(a) {
  const caixa = (k, v) => `<div class="caixa"><div class="k">${k}</div><b>${v}</b></div>`;
  return `<div class="card ficha" style="padding:20px 22px"><div class="row" style="justify-content:space-between"><div class="lbl" style="margin:0">Alerta selecionado</div><span class="tag ${a.status !== 'aberto' ? 't-g' : a.gravidade === 'alta' ? 't-q' : 't-m'}">${a.status !== 'aberto' ? 'resolvido' : esc(a.gravidade === 'media' ? 'média' : a.gravidade)}</span></div>
<div style="font-size:21px;font-weight:700;margin:8px 0 4px">${esc(a.tipo)}</div>
<div class="sub" style="font-size:14px">${esc(a.texto || '')}</div>
<div class="grid" style="grid-template-columns:1fr 1fr;margin-top:14px;gap:8px">${caixa('Vendedor', esc(`${nomeVend(a.vendedor, a.vendedor_nome) || '—'}${a.vendedor ? ` · ${a.vendedor}` : ''}`))}${caixa('Aberto em', esc(quandoL(a.criado_em)))}
${a.status !== 'aberto' ? caixa('Resolvido', esc(`${quandoL(a.resolvido_em)} · ${a.resolvido_por || ''}`)) + (a.nota ? caixa('Nota', esc(a.nota)) : '') : ''}</div>
${a.lead_id ? `<div class="row" style="margin-top:14px"><button type="button" class="btn b-out" data-l="ver-lead" data-id="${esc(a.lead_id)}">${ic('list-search')} Ver lead</button></div>` : ''}
${a.status === 'aberto' ? `<label class="lbl" for="l-nota" style="display:block;margin-top:16px">Nota (o que foi feito)</label><div class="campo claro"><textarea id="l-nota" rows="2" placeholder="Ex.: conversei com o vendedor; endereço corrigido"></textarea></div>
<div class="row" style="margin-top:12px"><button type="button" class="btn b-dark" data-l="resolver-alerta" data-id="${esc(a.alerta_id)}">${ic('circle-check')} Marcar como resolvido</button></div>` : ''}
<div class="note">Alerta de fraude e de conflito vai só para o líder. Resolver não muda o lead: use "Ver lead" para agir nele.</div></div>`;
}

// ---------- Vendedores ----------
function telaVendedores() {
  const st = L.vend;
  const topo = `<div class="top"><div><h1>Vendedores</h1><div class="sub">Senha, aparelho e último envio · só vendedores da sua unidade</div></div></div>`;
  if (!st.r) return topo + (estadoCarga(st, 'recarregar') || carregando);
  const vs = st.r.vendedores || [];
  const ativos = vs.filter((v) => v.ativo !== false && v.ativo !== 'false').length;
  return topo + estadoCarga(st, 'recarregar') + `<div class="card"><div class="rola"><table><thead><tr><th>Vendedor</th><th class="esq">Chave</th><th class="esq">Situação</th><th>Carteira</th><th>Último envio</th><th></th></tr></thead><tbody>
${vs.map((v) => `<tr><td>${avVend(v.chave, v.nome)}<b>${esc(v.nome)}</b></td><td class="esq">${esc(v.chave)}</td><td class="esq">${v.ativo === false || v.ativo === 'false' ? '<span class="tag t-n">inativo</span>' : '<span class="tag t-g">ativo</span>'}</td><td>${fmt(v.carteira_ativa)}/${fmt(v.teto || 30)}</td><td>${esc(quandoL(v.ultimo_sync_em))}</td>
<td><div class="row" style="justify-content:flex-end"><button type="button" class="btn b-out" data-l="definir-senha" data-id="${esc(v.chave)}">${ic('key')} Definir senha</button><button type="button" class="btn b-out" data-l="liberar-aparelho" data-id="${esc(v.chave)}">${ic('device-mobile')} Liberar aparelho</button></div></td></tr>`).join('')}
</tbody></table></div><div class="note">${ativos} ativos de ${vs.length} · carteira ${esc(soma(vs, 'carteira_ativa'))}</div></div>
<div class="grid g2b" style="margin-top:14px"><div class="card"><div class="lbl">Definir senha</div><div style="font-size:13.5px;line-height:1.5">4 letras ou números, ou mais. Passe a senha ao vendedor pessoalmente ou por ligação; não mande por grupo.</div></div>
<div class="card"><div class="lbl">Liberar aparelho</div><div style="font-size:13.5px;line-height:1.5">Use quando o vendedor trocar de celular. O próximo celular em que ele entrar fica vinculado; o antigo deixa de entrar.</div></div></div>`;
}

// ---------- carregar dados ----------
async function carregar(st, fn) {
  st.carregando = true; st.erro = '';
  redesenhar();
  const r = await fn();
  st.carregando = false;
  if (!r.ok) {
    if (codigoErro(r) === 'negado') { await sairLider(textoErro(r)); return null; }
    if (codigoErro(r) !== 'token_expirado') st.erro = textoErro(r);
  }
  redesenhar();
  return r.ok ? r : null;
}
async function garantirVendedores() {
  if (L.vendedores.length) return;
  const r = await api('lider_painel', { periodo: 'dia' });
  if (r.ok) { L.vendedores = r.vendedores || []; L.alertasAbertos = r.alertas_abertos; }
}

const CARGAS = {
  async hoje() {
    const st = L.hoje;
    await carregar(st, async () => {
      const [r, a] = await Promise.all([api('lider_painel', { periodo: st.periodo, data: st.data }), api('lider_alertas', { status: 'aberto' })]);
      if (r.ok) { st.r = r; L.vendedores = r.vendedores || []; L.alertasAbertos = r.alertas_abertos; }
      if (a.ok) st.alertas = a.alertas || [];
      return r.ok ? r : r;
    });
  },
  async equipe() {
    const st = L.equipe;
    await carregar(st, async () => {
      const r = await api('lider_painel', { periodo: 'semana', data: st.data });
      if (r.ok) { st.r = r; L.vendedores = r.vendedores || []; L.alertasAbertos = r.alertas_abertos; }
      return r;
    });
  },
  async leads() {
    const st = L.leads;
    const pedido = (st.pedido = (st.pedido || 0) + 1); // M5: só a resposta do último filtro vale
    await carregar(st, async () => {
      await garantirVendedores();
      const dados = { limite: 200 };
      if (st.busca.trim()) dados.busca = st.busca.trim();
      if (st.vendedor) dados.vendedor = st.vendedor;
      if (st.status) dados.status = st.status;
      const r = await api('lider_leads', dados);
      if (pedido !== st.pedido) return { ok: true, velha: true };
      if (r.ok) { st.lista = r.leads || []; st.total = r.total != null ? Number(r.total) : st.lista.length; }
      return r;
    });
  },
  async atencao() {
    const st = L.atencao;
    await carregar(st, async () => {
      await garantirVendedores();
      const r = await api('lider_alertas', { status: st.status });
      if (r.ok) {
        st.lista = r.alertas || [];
        if (st.status === 'aberto') L.alertasAbertos = st.lista.length;
        if (!st.lista.some((a) => a.alerta_id === st.sel)) st.sel = st.lista[0] ? st.lista[0].alerta_id : null;
      }
      return r;
    });
  },
  async mapa() { await garantirVendedores(); }, // os dados do mapa: montarMapa() / carregarMapa()
  async vendedores() {
    const st = L.vend;
    await carregar(st, async () => {
      const r = await api('lider_painel', { periodo: 'dia' });
      if (r.ok) { st.r = r; L.vendedores = r.vendedores || []; L.alertasAbertos = r.alertas_abertos; }
      return r;
    });
  },
};

// ---------- desenhar ----------
function redesenhar() {
  const t = L.tela;
  if (!t || t.dataset.tela !== 'lider') return;
  const foco = document.activeElement && document.activeElement.id;
  const rol = window.scrollY;
  if (!L.sessao) { t.innerHTML = telaEntrarLider(); return; }
  // Mapa: não recria a tela (perderia o zoom e o Leaflet); só atualiza o painel e as camadas.
  if (L.aba === 'mapa' && document.getElementById('mapa-l')) { atualizarMapa(); return; }
  const corpo = { hoje: telaHoje, equipe: telaEquipe, mapa: htmlMapa, leads: telaLeads, atencao: telaAtencao, vendedores: telaVendedores }[L.aba] || telaHoje;
  t.innerHTML = casca(L.aba, corpo());
  if (L.aba === 'mapa') montarMapa();
  window.scrollTo(0, rol);
  if (foco) { const el = document.getElementById(foco); if (el) el.focus({ preventScroll: true }); }
}

/** Chamado pelo app.js quando a rota é #lider ou #lider/<aba>. */
export function desenharLider(tela, aba, trocouTela) {
  L.tela = tela;
  tela.dataset.tela = 'lider';
  L.aba = ABAS.some(([id]) => id === aba) ? aba : 'hoje';
  if (L.aba !== 'mapa' || trocouTela) pararMapa(); // saiu do mapa (ou vai montar de novo)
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
    await sairLider('');
  },
  async 'minha-carteira'() { await abrirCarteira('#carteira'); },
  async lancar() { await abrirCarteira('#mais'); },
  'mapa-sel'(b) { selecionarMapa(b.dataset.id); },
  'mapa-recarregar'() { carregarMapa(); },
  recarregar() { CARGAS[L.aba](); },
  periodo(b) { L.hoje.periodo = b.dataset.v; CARGAS.hoje(); },
  'alertas-status'(b) { L.atencao.status = b.dataset.v; L.atencao.sel = null; CARGAS.atencao(); },
  'abrir-lead'(b) { L.leads.sel = b.dataset.id; redesenhar(); },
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
    CARGAS.atencao();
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
      executar: (d) => api('lider_confirmar_venda', d).then((r) => { if (r.ok) CARGAS.leads(); return r; }),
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
      executar: (d) => api('lider_transferir', d).then((r) => { if (r.ok) CARGAS.leads(); return r; }),
      sucesso: 'Lead transferido',
    });
  },
  conflito(b) {
    const l = leadSel(b.dataset.id); if (!l) return;
    janela({
      titulo: 'Resolver conflito',
      html: `<div class="sub" style="margin-bottom:10px">${esc(l.nome)}: o mesmo telefone foi anotado por mais de um vendedor. Escolha quem fica com o lead ou encerre.</div>
<label class="lbl" for="lm-fica" style="display:block">Decisão</label><div class="campo"><select id="lm-fica"><option value="">Escolha</option>${L.vendedores.filter((v) => v.ativo !== false).map((v) => `<option value="${esc(v.chave)}">Fica com ${esc(v.nome)} · ${esc(v.chave)}</option>`).join('')}<option value="__encerrar">Encerrar o lead</option></select></div>`,
      botao: 'Continuar',
      validar: (r) => {
        const v = r.querySelector('#lm-fica').value;
        if (!v) return { erro: 'Escolha quem fica com o lead ou encerre.' };
        if (v === '__encerrar') return { dados: { lead_id: l.lead_id, encerrar: true }, resumo: `<b>Encerrar</b> o lead ${esc(l.nome)}? Ele sai da carteira dos vendedores.` };
        return { dados: { lead_id: l.lead_id, fica_com: v }, resumo: `O lead ${esc(l.nome)} fica com <b>${esc(nomeVend(v))}</b> e a vida útil recomeça. Confirma?` };
      },
      executar: (d) => api('lider_resolver_conflito', d).then((r) => { if (r.ok) CARGAS.leads(); return r; }),
      sucesso: (r) => (r.ja_resolvido ? 'Este conflito já estava resolvido' : 'Conflito resolvido'),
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
      executar: (d) => api('lider_liberar_aparelho', d).then((r) => { if (r.ok) CARGAS.vendedores(); return r; }),
      sucesso: 'Aparelho liberado',
    });
  },
};

/** 13.3: líder que vende abre a própria carteira (mesmas telas e fila do vendedor, com o token de líder). */
async function abrirCarteira(destino) {
  const r = await usarSessaoLider(L.sessao);
  if (!r.ok) { toast(r.mensagem || 'Não deu para abrir a sua carteira.'); return; }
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
    L.sessao = { token: r.token, expira_em: r.expira_em, lider: { chave, ...(r.lider || {}), vende: !!(r.lider && r.lider.vende) } };
    L.erroEntrar = '';
    // I13: celular com conta ou fila de VENDEDOR = líder entrou para ajudar: a sessão não fica guardada no aparelho
    // (some ao fechar o app). No celular do próprio líder continua guardada.
    const celularDeVendedor = (EV.sessao && !ehLider()) || (EV.fila.length && !ehLider());
    if (!L.demo && !celularDeVendedor) await L.db.set('sessao_lider', L.sessao);
    location.hash = '#lider/hoje';
  }
});
