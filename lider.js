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
  perdido: ['perdido', 't-n'], encerrado: ['encerrado', 't-n'], devolvido_gestao: ['devolvido à gestão', 't-n'], transferido_interna: ['com a interna', 't-f'],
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
  configurarMapeamento({ api, janela, toast, textoErro, vendedores: () => L.vendedores, sessao: () => L.sessao, demo });
  configurarMapa({
    api,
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
}

async function sairLider(motivo = '') {
  L.sessao = null;
  L.erroEntrar = motivo;
  L.vendedores = [];
  L.hoje.r = L.equipe.r = L.vend.r = L.mes.r = null; L.leads.lista = L.atencao.lista = null; L.leads.sel = L.atencao.sel = null;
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
${s.vende ? `<button type="button" class="ni ni-mais" data-l="lancar">${ic('plus')}Anotar · Venda</button>` : ''}
${ABAS.map(([id, icone, txt]) => `<a class="ni ${aba === id ? 'on' : ''}" href="#lider/${id}" ${aba === id ? 'aria-current="page"' : ''}>${ic(icone)}${txt}${id === 'atencao' && ab ? `<em aria-label="${ab} abertos">${ab}</em>` : ''}${id === 'mapeamento' ? '<span class="novo">novo</span>' : ''}</a>`).join('')}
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
<div class="s" style="color:#B9D3C4">${vs.some((v) => v.meta_mes != null) ? `Meta do mês = soma das metas mensais (${esc(soma(vs, 'meta_mes', e.meta_mes))}) · detalhe na aba Mês` : 'Meta do mês só informativa (meta da semana × semanas)'}</div></div>`;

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
  // 14.7: venda lançada (ainda não confirmada no CTN) pode ser recusada com motivo; volta para ativo.
  if (st === 'venda') botoes.push(`<button type="button" class="btn b-out" data-l="recusar-venda" data-id="${esc(l.lead_id)}" style="color:#A8301F">${ic('ban')} Recusar venda</button>`);
  if (l.status === 'conflito') botoes.push(`<button type="button" class="btn b-dark" data-l="conflito" data-id="${esc(l.lead_id)}">${ic('arrows-exchange')} Resolver conflito</button>`);
  if (['ativo', 'venda', 'devolvido_gestao'].includes(st)) botoes.push(`<button type="button" class="btn b-out" data-l="transferir" data-id="${esc(l.lead_id)}">${ic('arrow-right')} Transferir</button>`);
  return `<div class="card ficha" aria-label="Ficha do lead">
<div class="row" style="justify-content:space-between;align-items:flex-start"><div class="row"><span class="av" style="width:48px;height:48px;border-radius:15px;font-size:16px;background:#FDE3DF;color:#A8301F">${esc(iniciais(l.nome))}</span><div><div style="font-size:20px;font-weight:700">${esc(l.nome)}</div><div class="sub">${esc([l.endereco, l.bairro, l.cep ? `CEP ${cepBonito(l.cep)}` : ''].filter(Boolean).join(' · '))}</div></div></div>
<button type="button" class="btn b-out" data-l="fechar-ficha" aria-label="Fechar ficha" style="padding:0 10px">${ic('x')}</button></div>
<div class="row" style="margin:10px 0 12px;gap:6px">${tagStatus(l.status)}${tagTemp(l.temperatura)}${l.tipo_venda === 'migracao' ? '<span class="tag t-f">migração</span>' : ''}${l.origem === 'porta' ? `<span class="tag t-m">porta do CTN${l.matricula_ctn ? ` · ${esc(l.matricula_ctn)}` : ''}</span>` : l.origem === 'indicacao' ? '<span class="tag t-f">indicação</span>' : ''}${l.autorizou_contato ? '<span class="tag t-g">autorizou contato</span>' : '<span class="tag t-n">não autorizou</span>'}</div>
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
  const linkTag = (v) => (v.link_cadastro === undefined ? '<span class="sub">—</span>' : v.link_cadastro ? `<span class="tag t-g" title="${esc(v.link_cadastro)}">cadastrado</span>` : '<span class="tag t-q">sem link</span>');
  return topo + estadoCarga(st, 'recarregar') + `<div class="card"><div class="rola"><table><thead><tr><th>Vendedor</th><th class="esq">Chave</th><th class="esq">Situação</th><th>Meta do mês</th><th class="esq">Link oficial</th><th>Carteira</th><th>Último envio</th><th></th></tr></thead><tbody>
${vs.map((v) => `<tr><td>${avVend(v.chave, v.nome)}<b>${esc(v.nome)}</b></td><td class="esq">${esc(v.chave)}</td><td class="esq">${v.ativo === false || v.ativo === 'false' ? '<span class="tag t-n">inativo</span>' : '<span class="tag t-g">ativo</span>'}</td><td>${v.meta_mes == null ? '—' : fmt(v.meta_mes)}</td><td class="esq">${linkTag(v)}</td><td>${fmt(v.carteira_ativa)}/${fmt(v.teto || 30)}</td><td>${esc(quandoL(v.ultimo_sync_em))}</td>
<td><div class="row" style="justify-content:flex-end"><button type="button" class="btn b-out" data-l="ajustar-vendedor" data-id="${esc(v.chave)}">${ic('settings')} Ajustar</button><button type="button" class="btn b-out" data-l="definir-senha" data-id="${esc(v.chave)}">${ic('key')} Definir senha</button><button type="button" class="btn b-out" data-l="liberar-aparelho" data-id="${esc(v.chave)}">${ic('device-mobile')} Liberar aparelho</button></div></td></tr>`).join('')}
</tbody></table></div><div class="note">${ativos} ativos de ${vs.length} · carteira ${esc(soma(vs, 'carteira_ativa'))}${vs.some((v) => v.meta_mes != null) ? ` · meta do mês ${esc(soma(vs, 'meta_mes'))}` : ''}</div></div>
<div class="grid g2b" style="margin-top:14px"><div class="card"><div class="lbl">Definir senha</div><div style="font-size:13.5px;line-height:1.5">4 letras ou números, ou mais. Passe a senha ao vendedor pessoalmente ou por ligação; não mande por grupo.</div></div>
<div class="card"><div class="lbl">Liberar aparelho</div><div style="font-size:13.5px;line-height:1.5">Use quando o vendedor trocar de celular. O próximo celular em que ele entrar fica vinculado; o antigo deixa de entrar.</div></div>
<div class="card"><div class="lbl">Ajustar</div><div style="font-size:13.5px;line-height:1.5">Meta do mês, ativo ou inativo e o link oficial de cadastro (o botão "Cadastrar agora" do vendedor abre este link). Sem link, o vendedor vê "Peça ao líder o seu link oficial".</div></div></div>`;
}

// ---------- Mês e Ranking (14.7) ----------
const SITUACAO = { acima: ['Acima', 't-g'], no_ritmo: ['No ritmo', 't-m'], abaixo: ['Abaixo', 't-q'] };
const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const nomeMes = (m) => { const [a, n] = String(m).split('-').map(Number); return `${MESES[(n || 1) - 1]} de ${a}`; };
const dec = (v) => (v == null || v === '' ? '—' : fmt(v, 1));
const tagSit = (s) => { const [t, c] = SITUACAO[s] || ['sem meta', 't-n']; return `<span class="tag ${c}">${t}</span>`; };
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
  o.vendas_mes = num(v.vendas_mes ?? v.vendas_confirmadas);
  const meta = v.meta_mes == null ? null : num(v.meta_mes);
  const du = num(per && per.dias_uteis); const dp = num(per && per.dias_uteis_passados);
  o._ating = meta ? o.vendas_mes / meta : null;
  if (meta != null) {
    if (o.referencia_ate_hoje == null && du && meta) o.referencia_ate_hoje = Math.round(((meta * dp) / du) * 10) / 10;
    if (o.situacao == null && meta && o.referencia_ate_hoje != null) o.situacao = o.vendas_mes >= o.referencia_ate_hoje ? 'acima' : o.vendas_mes >= 0.85 * o.referencia_ate_hoje ? 'no_ritmo' : 'abaixo';
    if (o.faltam == null) o.faltam = Math.max(0, meta - o.vendas_mes);
    if (o.ritmo_necessario == null && meta) o.ritmo_necessario = du - dp > 0 ? Math.round((o.faltam / (du - dp)) * 10) / 10 : null;
  }
  if (o.media_dia == null && num(o.dias_trabalhados)) o.media_dia = Math.round((o.vendas_mes / num(o.dias_trabalhados)) * 10) / 10;
  return o;
}
function topoMes(titulo, sub) {
  const st = L.mes;
  return `<div class="top"><div><h1>${titulo}</h1><div class="sub">${esc(nomeMes(st.mes))}${st.r && st.r.periodo ? ` · ${fmt(st.r.periodo.dias_uteis_passados)} de ${fmt(st.r.periodo.dias_uteis)} dias úteis` : ''} · ${sub}</div></div>
<label class="chip-l">${ic('calendar')}<span class="sr">Mês</span><input type="month" id="l-mes" value="${esc(st.mes)}" max="${mesTxt()}"></label></div>`;
}

function telaMes() {
  const st = L.mes;
  const topo = topoMes('Mês', 'meta mensal, ritmo e projeção · só o líder e a gestão veem');
  if (!st.r) return topo + (estadoCarga(st, 'recarregar') || carregando);
  const per = st.r.periodo || {};
  const vs = (st.r.vendedores || []).map((v) => completarMes(v, per));
  const e = completarMes({ ...(st.r.equipe || {}), meta_mes: st.r.equipe && st.r.equipe.meta_mes != null ? st.r.equipe.meta_mes : vs.reduce((s, v) => s + num(v.meta_mes), 0) }, per);
  if (e.vendas_mes == null || st.r.equipe.vendas_mes == null) e.vendas_mes = vs.reduce((s, v) => s + num(v.vendas_mes), 0);
  const du = num(per.dias_uteis); const dp = num(per.dias_uteis_passados); const resta = Math.max(0, du - dp);
  const novas = e.vendas_mes - num(e.migracoes);
  const metaE = num(e.meta_mes);
  const cards = `<div class="grid g4">
<div class="card dark"><div class="k">Vendas confirmadas no mês</div><div class="n">${fmt(e.vendas_mes)} <small>de ${fmt(metaE)}</small></div>
<div class="bar" style="margin-top:9px;background:rgba(255,255,255,.18)"><i style="width:${metaE ? Math.min(100, Math.round((e.vendas_mes / metaE) * 100)) : 0}%;background:#C8F04D"></i></div>
<div class="s" style="color:#DDEBE2;margin-top:8px">${fmt(novas)} ${novas === 1 ? 'nova' : 'novas'} + ${fmt(e.migracoes)} ${num(e.migracoes) === 1 ? 'migração' : 'migrações'} = ${fmt(e.vendas_mes)} · atingimento ${e._ating == null ? '—' : pct(e._ating)}</div></div>
<div class="card"><div class="k">Referência até hoje</div><div class="n">${dec(e.referencia_ate_hoje)} ${tagSit(e.situacao)}</div><div class="s">${fmt(metaE)} × ${fmt(dp)} ÷ ${fmt(du)} dias úteis = ${dec(e.referencia_ate_hoje)} · vendas: ${fmt(e.vendas_mes)}</div></div>
<div class="card lime"><div class="k">Faltam para a meta</div><div class="n">${fmt(e.faltam)}</div><div class="s">${e.ritmo_necessario == null ? 'mês encerrado' : `${dec(e.ritmo_necessario)} por dia útil nos ${fmt(resta)} que restam`}</div></div>
<div class="card"><div class="k">Projeção do mês</div><div class="n">${e.projecao == null ? '—' : fmt(e.projecao)} <small>de ${fmt(metaE)}</small></div><div class="s">${st.r.equipe && st.r.equipe.projecao != null ? `soma das projeções: ${esc(soma(vs, 'projecao', e.projecao))}` : 'o servidor ainda não manda'}</div></div>
<div class="card"><div class="k">Média por dia trabalhado</div><div class="n">${dec(e.media_dia)}</div><div class="s">${fmt(e.vendas_mes)} vendas ÷ ${fmt(e.dias_trabalhados)} dias trabalhados (somando o time)</div></div>
<div class="card"><div class="k">Lançadas aguardando o CTN</div><div class="n">${fmt(e.lancadas_aguardando_ctn)}</div><div class="s">Separadas: não entram nas vendas nem na meta até o CTN confirmar</div></div>
<div class="card"><div class="k">Faltas no mês</div><div class="n">${fmt(e.faltas)}</div><div class="s">${esc(soma(vs, 'faltas', e.faltas))} · lance pelo botão Falta na tabela</div></div>
<div class="card"><div class="k">Indicações</div><div class="n">${fmt(e.indicacoes)}</div><div class="s">${e.vendas_de_indicacao == null ? 'o servidor ainda não manda' : `${fmt(e.vendas_de_indicacao)} ${num(e.vendas_de_indicacao) === 1 ? 'virou venda' : 'viraram venda'}`}</div></div></div>`;

  const cols = `<th>Vendas</th><th>Migrações</th><th>Meta</th><th>Atingi­mento</th><th>Refe­rência</th><th>Situação</th><th>Faltam</th><th>Ritmo por dia</th><th>Média por dia trab.</th><th>Dias trab.</th><th>Faltas</th><th>Projeção</th><th>Aguardando CTN</th><th>Indica­ções</th>`;
  const linha = (v, tot) => `<td><b>${fmt(v.vendas_mes)}</b></td><td>${fmt(v.migracoes)}</td><td>${v.meta_mes == null ? '—' : fmt(v.meta_mes)}</td><td>${v._ating == null ? '—' : pct(v._ating)}</td><td>${dec(v.referencia_ate_hoje)}</td><td>${tagSit(v.situacao)}</td>
<td>${v.faltam == null ? '—' : fmt(v.faltam)}</td><td>${dec(v.ritmo_necessario)}</td><td>${dec(v.media_dia)}</td><td>${v.dias_trabalhados == null ? '—' : fmt(v.dias_trabalhados)}</td><td>${fmt(v.faltas)}</td><td>${v.projecao == null ? '—' : fmt(v.projecao)}</td><td>${fmt(v.lancadas_aguardando_ctn)}</td><td>${v.indicacoes == null ? '—' : fmt(v.indicacoes)}</td>
<td>${tot ? '' : `<button type="button" class="btn b-out btn-mini" data-l="falta" data-id="${esc(v.chave)}" aria-label="Lançar falta de ${esc(v.nome)}">${ic('calendar-off')} Falta</button>`}</td>`;
  const tabela = `<div class="card" style="margin-top:14px"><div class="lbl">Por vendedor</div><div class="rola"><table class="tab-mes"><thead><tr><th>Vendedor</th>${cols}<th></th></tr></thead><tbody>
${vs.map((v) => `<tr><td>${avVend(v.chave, v.nome)}<b>${esc(v.nome)}</b></td>${linha(v)}</tr>`).join('')}
<tr class="total"><td style="padding-left:12px">Equipe</td>${linha(e, true)}</tr></tbody></table></div>
<div class="note">Vendas ${esc(soma(vs, 'vendas_mes', e.vendas_mes))} · migrações (dentro das vendas) ${esc(soma(vs, 'migracoes', e.migracoes))} · meta ${esc(soma(vs, 'meta_mes', metaE))} · aguardando CTN ${esc(soma(vs, 'lancadas_aguardando_ctn', e.lancadas_aguardando_ctn))}</div>
<div class="note" style="margin-top:4px">Faltam da equipe = meta ${fmt(metaE)} − vendas ${fmt(e.vendas_mes)} = ${fmt(e.faltam)}${vs.some((v) => !num(v.meta_mes) && num(v.vendas_mes)) ? ' (venda de quem não tem meta, como o líder que vende, conta para a equipe)' : ''}. Referência = meta × dias úteis passados ÷ dias úteis do mês. Situação: Acima (vendas ≥ referência), No ritmo (≥ 85% da referência), Abaixo.</div></div>`;

  const r = st.r.ruas;
  const ruas = r ? `<div class="card"><div class="lbl">Ruas (portas do CTN)</div><div class="grid g4" style="gap:8px">
<div class="caixa"><div class="k">Em andamento</div><b>${fmt(r.em_andamento)}</b></div><div class="caixa"><div class="k">Concluídas no mês</div><b>${fmt(r.concluidas_mes)}</b></div>
<div class="caixa"><div class="k">Ex-filiados batidos no mês</div><b>${fmt(r.alvos_batidos_mes)}</b></div><div class="caixa"><div class="k">Portas batidas no mês</div><b>${fmt(r.portas_batidas_mes)}</b></div></div>
<div class="note">Portas batidas inclui as de ex-filiados (${fmt(r.alvos_batidos_mes)} de ${fmt(r.portas_batidas_mes)}).</div></div>` : '';
  return topo + estadoCarga(st, 'recarregar') + cards + tabela + `<div class="grid g2b" style="margin-top:14px">${graficoProducao(st.r.producao_diaria, vs, e.vendas_mes)}${ruas}</div>`;
}

/** Produção diária (dia = data do CTN): barras empilhadas por vendedor nos dias úteis. */
function graficoProducao(lista, vs, totalMes) {
  if (!Array.isArray(lista) || !lista.length) return '<div class="card"><div class="lbl">Produção diária</div><div class="sub">Sem vendas confirmadas neste mês (ou o servidor ainda não manda).</div></div>';
  const W = 640; const H = 210; const base = 180; const topo = 18;
  const max = Math.max(1, ...lista.map((d) => num(d.total)));
  const passo = W / lista.length; const larg = Math.max(6, Math.min(26, passo * 0.62));
  const cor = (chave) => { const i = Math.max(0, vs.findIndex((v) => v.chave === chave)); return CORES_AV[i % CORES_AV.length][1]; };
  const barras = lista.map((d, k) => {
    let y = base; const x = k * passo + (passo - larg) / 2;
    const partes = vs.map((v) => {
      const n = num((d.por_vendedor || {})[v.chave]); if (!n) return '';
      const h = (n / max) * (base - topo); y -= h;
      return `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${larg.toFixed(1)}" height="${h.toFixed(1)}" fill="${cor(v.chave)}" rx="2"><title>${esc(v.nome)}: ${n}</title></rect>`;
    }).join('');
    const dt = data(d.data);
    return `${partes}${num(d.total) ? `<text x="${(x + larg / 2).toFixed(1)}" y="${(y - 4).toFixed(1)}" text-anchor="middle" font-size="11" fill="#14231B" font-weight="700">${fmt(d.total)}</text>` : ''}<text x="${(x + larg / 2).toFixed(1)}" y="${base + 16}" text-anchor="middle" font-size="10.5" fill="#5E6F65">${dt ? dt.getDate() : ''}</text>`;
  }).join('');
  const soma0 = lista.reduce((s, d) => s + num(d.total), 0);
  const leg = vs.filter((v) => lista.some((d) => num((d.por_vendedor || {})[v.chave]))).map((v) => `<span><i style="background:${cor(v.chave)}"></i>${esc(v.nome)}</span>`).join('');
  return `<div class="card"><div class="lbl">Produção diária · vendas confirmadas por dia do CTN</div>
<svg viewBox="0 0 ${W} ${H}" class="graf-prod" role="img" aria-label="Vendas confirmadas por dia útil do mês"><line x1="0" y1="${base}" x2="${W}" y2="${base}" stroke="#DDE5D9"/>${barras}</svg>
<div class="leg-prod">${leg}</div>
<div class="note">Soma dos dias = ${fmt(soma0)}${totalMes != null ? ` · vendas confirmadas do mês = ${fmt(totalMes)}` : ''}</div></div>`;
}

function telaRanking() {
  const st = L.mes;
  const topo = topoMes('Ranking', 'só o líder e a gestão veem; nunca aparece na tela do vendedor');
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
<div class="note">${esc(soma(rk, 'vendas', total))} vendas confirmadas. Ordem por vendas confirmadas no CTN; empate: quem chegou antes no número. Vendas lançadas aguardando o CTN não entram.</div></div>`;
  return topo + estadoCarga(st, 'recarregar') + `<div class="grid g2b" style="align-items:start">${`<div class="card">${htmlPodio}</div>`}${lista}</div>`;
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
  async mapeamento() { await garantirVendedores(); }, // os dados: mapeamento.js (lider_portas_*)
  async mes() {
    const st = L.mes;
    const pedido = (st.pedido = (st.pedido || 0) + 1);
    await carregar(st, async () => {
      const r = await api('lider_painel', { periodo: 'mes', data: dataDoMes(st.mes) });
      if (pedido !== st.pedido) return { ok: true, velha: true };
      if (r.ok) { st.r = r; L.vendedores = r.vendedores || []; L.alertasAbertos = r.alertas_abertos; }
      return r;
    });
  },
  async ranking() { await CARGAS.mes(); },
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
  if (foco) { const el = document.getElementById(foco); if (el) el.focus({ preventScroll: true }); }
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
      executar: (d) => api('lider_recusar_venda', d).then((r) => { if (r.ok) CARGAS.leads(); return r; }),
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
      executar: (d) => api('lider_falta', d).then((r) => { if (r.ok) CARGAS.mes(); return r; }),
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
      executar: (d) => api('lider_vendedor_ajustar', d).then((r) => { if (r.ok) CARGAS.vendedores(); return r; }),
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
    L.sessao = { token: r.token, expira_em: r.expira_em, lider: { chave, ...(r.lider || {}), vende: !!(r.lider && r.lider.vende) } };
    L.erroEntrar = '';
    // I13: celular com conta ou fila de VENDEDOR = líder entrou para ajudar: a sessão não fica guardada no aparelho
    // (some ao fechar o app). No celular do próprio líder continua guardada.
    const celularDeVendedor = (EV.sessao && !ehLider()) || (EV.fila.length && !ehLider());
    if (!L.demo && !celularDeVendedor) await L.db.set('sessao_lider', L.sessao);
    location.hash = '#lider/hoje';
  }
});
