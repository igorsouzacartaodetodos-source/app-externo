// Mapeamento do líder (v0.6, contrato 14.9 a 14.11; telas aprovadas em mapeamento-lider-v1, Igor 16/12).
// Cidade (mancha de calor e círculo por bairro) → bairro (ruas pela densidade e andamento da equipe) → rua (casas, par e
// ímpar, onde parou) → busca com a relação e a lista de nomes → ficha do CTN (Ver CPF, batidas, Mandar para…, Excel).
//
// Regras: o líder vê só a unidade dele; a gestão (TODAS) escolhe a unidade. Passar o dedo/mouse mostra só números; o nome
// da casa só aparece com toque. O CPF completo só com "Ver CPF" (fica na memória desta tela e some ao sair). O Excel sai
// sem CPF e sem telefone. Nada daqui vai para o armazenamento do aparelho: tudo é memória da sessão do líder.
import { ic } from './icones.js';
import { esc, iniciais, data } from './util.js';
import { carregarRuas, cepBonito, normalizar } from './ruas.js';
import { carregarLeaflet } from './mapa.js';
import { gerarXlsx, baixarArquivo } from './xlsx.js';
import { RESULTADOS_PORTA } from './portas.js';
import { VERSAO } from './config.js';
import { horaDoDado, htmlSelo } from './guardado.js';
import { desenharRegiao, limitesDaRegiao } from './regiao.js';

// ---------- cores das telas aprovadas (14.11 item 1) ----------
const VERDE = '#2E8B57'; const EX = '#E8743B'; const OURO = '#E3A512'; const CINZA = '#A3AFA8'; const ESCURO = '#0F3D2E'; const LIMAO = '#C8F04D';
const ATRASO = '#6B4FA0'; // camada própria dos filiados em atraso (nem vermelho, que é "Quente", nem as cores das portas)
const ESCALA = {
  ex: ['#F7D9C4', '#F2AE83', '#E8743B', '#B5451B'], todos: ['#F7D9C4', '#F2AE83', '#E8743B', '#B5451B'],
  filiado: ['#D3EBDC', '#8FCBA6', '#2E8B57', '#1B5E3A'], alvo: ['#F8EBC0', '#F0D27A', '#E3A512', '#A87400'],
};
const FILTROS = [['todos', 'Todos'], ['ex', 'Ex-filiados'], ['filiado', 'Filiados'], ['alvo', 'Elegíveis']];
const ROTULO_NUM = { todos: 'residências mapeadas', ex: 'ex-filiados', filiado: 'filiados', alvo: 'ex-filiados elegíveis' };
const SIT = {
  concluida: ['concluída', 't-g'], em_andamento: ['em andamento', 't-m'], nao_iniciada: ['não iniciada', 't-n'], reabrir: ['revisita recomendada', 't-o'],
};
// Códigos iguais aos do servidor (14.10, filtros do lider_portas_lista/resumo/excel)
const FAIXA_DES = [['', 'Todas'], ['ate_3m', 'Até 3 meses'], ['3a6m', '3 a 6 meses'], ['6a12m', '6 a 12 meses'], ['1a2a', '1 a 2 anos'], ['mais_2a', 'Mais de 2 anos'], ['periodo', 'De / até…']];
const FAIXA_MESES = [['', 'Todos'], ['ate_3', 'Até 3 meses'], ['3a6', '3 a 6 meses'], ['6a12', '6 a 12 meses'], ['12a24', '1 a 2 anos'], ['mais_24', 'Mais de 2 anos']];
const FAIXA_DEP = [['', 'Todos'], ['sem', 'Sem dependentes'], ['com', 'Com dependentes']];
const MOTIVOS_COMUNS = ['Pediu cancelamento', 'Inadimplência', 'Não usava os serviços', 'Insatisfação', 'Questões financeiras'];
const PAGAMENTOS_COMUNS = ['Boleto', 'Cartão de crédito', 'Débito automático', 'Pix'];
const SITUACOES_CASA = [['', 'Todas'], ['nao_batida', 'Não visitada'], ['batida', 'Visitada'], ['retorno', 'Com retorno']];
const CORES_AV = [['#FDE7DB', '#8A3B12'], ['#E4F3E8', '#1D6B3C'], ['#FFF0D2', '#8A5A00'], ['#E0EEFA', '#24578A']];

// ---------- contexto (lider.js passa as funções dele) ----------
let CTX = { api: null, janela: null, toast: null, textoErro: (r) => (r && r.erro && r.erro.mensagem) || 'Não foi possível concluir agora.', vendedores: () => [], sessao: () => null, demo: false };
export function configurarMapeamento(ctx) { CTX = { ...CTX, ...ctx }; }

// ---------- estado da tela (memória da sessão do líder) ----------
const FILTROS_VAZIOS = () => ({ motivo: '', des: '', des_de: '', des_ate: '', meses: '', dep: '', pag: '', sit: '' });
const MP = {
  unidade: '', filtro: 'todos', calor: true, circulos: true, atraso: false, comNomes: false, regiao: true,
  modo: 'cidade', bairro: null, r: null, m: null, listaDe: null,
  busca: '', sug: null, sugAberta: false, sugPedido: 0,
  filtros: FILTROS_VAZIOS(), filtrosAbertos: false, ordem: 'numero', listaAberta: true, listaQ: '', listaBairro: '', listaLimite: 40,
  verTodosBairros: false,
  resumoB: new Map(), ruasR: new Map(), listas: new Map(), fichas: new Map(), cpfs: new Map(),
  carregando: new Set(), erro: '',
  selo: new Map(), // 17.2: unidade -> {em, semRede} do resumo por bairro
};
const MV = { mapa: null, el: null, idx: null, ren: null, renCalor: null, camadas: {}, baseOk: false, ultimoBbox: '', timerMove: null, osm: null };
// v0.7 (15.3): ruas sugeridas pela análise noturna (memória da sessão do líder)
const SR = { dia: '', chaveU: '', resp: null, carregando: false, erro: '', ajustar: new Set(), marcadas: new Map(), voltar: 'cidade' };

/** Sair do líder: esquece tudo (nomes e CPFs ficam só na memória). */
export function limparMapeamento() {
  pararMapeamento();
  Object.assign(MP, { modo: 'cidade', bairro: null, r: null, m: null, listaDe: null, busca: '', sug: null, sugAberta: false, erro: '', filtros: FILTROS_VAZIOS(), listaQ: '', listaBairro: '' });
  MP.resumoB.clear(); MP.selo.clear(); MP.ruasR.clear(); MP.listas.clear(); MP.fichas.clear(); MP.cpfs.clear(); MP.carregando.clear();
  Object.assign(SR, { dia: '', chaveU: '', resp: null, carregando: false, erro: '' }); SR.ajustar.clear(); SR.marcadas.clear();
}

// ---------- utilitários ----------
const fmt = (v) => Number(v || 0).toLocaleString('pt-BR');
const num = (v) => Number(v) || 0;
const ehGestao = () => /^todas$/i.test(String(((CTX.sessao() || {}).lider || {}).unidade || ''));
const nomeUnidade = () => {
  if (ehGestao()) return MP.unidade === 'PA' ? 'Parelheiros' : MP.unidade === 'MB' ? "M'Boi Mirim" : "M'Boi Mirim e Parelheiros";
  return ((CTX.sessao() || {}).lider || {}).unidade || 'sua unidade';
};
const chaveU = () => (ehGestao() ? MP.unidade || 'TODAS' : 'propria');
// 0.8.7 (22): o servidor conhece a unidade pelo nome; com a sigla ('MB', 'PA') ele devolvia zero bairros e a tela não saía de "Abrindo o mapa…"
const comUnidade = (dados) => (ehGestao() && MP.unidade ? { ...dados, unidade: nomeUnidade() } : dados);
const unidadeDaRegiao = () => (ehGestao() && !MP.unidade ? 'TODAS' : nomeUnidade());
const valorF = (x, f = MP.filtro) => (f === 'ex' ? num(x.ex) : f === 'filiado' ? num(x.filiados) : f === 'alvo' ? num(x.alvos) : num(x.filiados) + num(x.ex));
const corF = (f = MP.filtro) => (f === 'filiado' ? VERDE : f === 'alvo' ? OURO : EX);
const dataCurta = (v) => { const d = data(v); return d ? `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}` : ''; };
const horaCurta = (v) => { const d = data(v); return d ? `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` : ''; };
const dataBR = (v) => { const d = data(v); return d ? `${dataCurta(v)}/${d.getFullYear()}` : ''; };
function mesesDesde(v) {
  const d = data(v); if (!d) return null;
  const h = new Date();
  return Math.max(0, (h.getFullYear() - d.getFullYear()) * 12 + (h.getMonth() - d.getMonth()) - (h.getDate() < d.getDate() ? 1 : 0));
}
function textoHa(m) {
  if (m == null) return '';
  if (m < 1) return 'menos de 1 mês';
  if (m < 12) return `${m} ${m === 1 ? 'mês' : 'meses'}`;
  const a = Math.floor(m / 12); const r = m % 12;
  return `${a} ${a === 1 ? 'ano' : 'anos'}${r ? ` e ${r} ${r === 1 ? 'mês' : 'meses'}` : ''}`;
}
function idade(v) { const d = data(v); if (!d) return null; const h = new Date(); let a = h.getFullYear() - d.getFullYear(); if (h.getMonth() < d.getMonth() || (h.getMonth() === d.getMonth() && h.getDate() < d.getDate())) a--; return a >= 0 && a < 130 ? a : null; }
const numCasa = (p) => parseInt(String(p.num || '').replace(/\D/g, ''), 10) || 0;
const nomeCurto = (rua) => String(rua || '').replace(/^Rua /, 'R. ').replace(/^Avenida /, 'Av. ').replace(/^Estrada /, 'Estr. ').replace(/^Travessa /, 'Tv. ');
const corta = (t, n) => (t.length <= n ? t : `${t.slice(0, n - 1)}…`);
const tagSit = (s) => { const [t, c] = SIT[s] || SIT.nao_iniciada; return `<span class="tag ${c}">${t}</span>`; };
const resultadoTxt = (r) => ((RESULTADOS_PORTA[r] || [r || ''])[0] || '').toLowerCase();
function avatar(nome, i = 0, extra = '') { const [bg, cor] = CORES_AV[i % CORES_AV.length]; return `<span class="av" style="background:${bg};color:${cor}${extra}" aria-hidden="true">${esc(iniciais(nome || '?'))}</span>`; }
function hoje() { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }
function proximoDiaUtil() {
  const d = new Date();
  while (d.getDay() === 0 || d.getDay() === 6) d.setDate(d.getDate() + 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
/** Categoria da casa: 'alvo' (porta de ouro) · 'filiado' · 'nv' (ex que não é alvo: refiliou, mudou, faleceu, com a interna). */
const cat = (p) => (p.alvo ? 'alvo' : p.st === 'filiado' ? 'filiado' : 'nv');
const passaTopo = (p, f = MP.filtro) => f === 'todos' || (f === 'alvo' ? !!p.alvo : f === 'filiado' ? p.st === 'filiado' : p.st !== 'filiado');

// ---------- filtros da lista (14.11 item 7): quem filtra é o servidor (14.10) ----------
/** Os filtros no formato do servidor. O "tipo" (Todos/Ex/Filiados/Ouro) fica no app: a lista vem inteira e as abas contam. */
export function filtrosServidor(F = MP.filtros) {
  const f = {};
  if (F.motivo) f.motivo = F.motivo;
  if (F.des === 'periodo') { if (F.des_de) f.des_de = F.des_de; if (F.des_ate) f.des_ate = F.des_ate; } else if (F.des) f.desfiliacao = F.des;
  if (F.meses) f.meses = F.meses;
  if (F.dep) f.dependentes = F.dep;
  if (F.pag) f.pagamento = F.pag;
  if (F.sit) f.situacao = F.sit;
  return f;
}
const temFiltros = () => Object.keys(filtrosServidor()).length > 0;

// ---------- dados (servidor) ----------
async function pedir(acao, dados, chave) {
  MP.carregando.add(chave); MP.erro = '';
  atualizarMapeamento();
  const r = await CTX.api(acao, comUnidade(dados));
  MP.carregando.delete(chave);
  if (!r || !r.ok) { MP.erro = CTX.textoErro(r); atualizarMapeamento(); return null; }
  return r;
}
const listaKey = (ld) => `${chaveU()}|${ld.tipo}|${ld.valor}|${JSON.stringify(filtrosServidor())}`;
/**
 * 17.2: o resumo por bairro (a leitura mais lenta da tela) vem do guardado na hora e a resposta nova chega por trás.
 * fresco = botão Atualizar (ignora o cache do servidor e troca o que está na tela).
 */
async function carregarBairros({ fresco = false } = {}) {
  const k = chaveU();
  if (MP.resumoB.has(k) && !fresco) return MP.resumoB.get(k);
  const dados = comUnidade({ nivel: 'bairro' });
  if (!MP.resumoB.has(k)) {
    const g = CTX.lerGuardado ? await CTX.lerGuardado('lider_portas_resumo', dados) : null;
    if (g && k === chaveU() && !MP.resumoB.has(k)) {
      MP.resumoB.set(k, g.resp); MP.selo.set(k, { em: g.em, semRede: false });
      buscarBairros(k, dados, false); // por trás
      return g.resp;
    }
  }
  return buscarBairros(k, dados, fresco);
}
async function buscarBairros(k, dados, fresco) {
  MP.carregando.add('bairros'); MP.erro = '';
  atualizarMapeamento();
  const r = await CTX.api('lider_portas_resumo', fresco ? { ...dados, fresco: true } : dados);
  MP.carregando.delete('bairros');
  if (r && r.ok) {
    MP.resumoB.set(k, r); MP.selo.set(k, { em: horaDoDado(r), semRede: false });
    if (k === chaveU()) desenharCidade();
    atualizarMapeamento();
    return r;
  }
  if (MP.resumoB.has(k) && r && r.erro && r.erro.codigo === 'sem_rede') MP.selo.set(k, { ...(MP.selo.get(k) || {}), semRede: true }); // dado na tela: só o selo avisa
  else MP.erro = CTX.textoErro(r);
  atualizarMapeamento();
  return MP.resumoB.get(k) || null;
}
function seloMp() {
  const e = MP.selo.get(chaveU()) || {};
  return htmlSelo({ atualizando: MP.carregando.has('bairros') || SR.carregando, em: e.em, semRede: e.semRede }, 'data-mp="atualizar"');
}
function guardarRuas(itens) { for (const x of itens || []) MP.ruasR.set(`${chaveU()}|${x.r}`, x); }
const ruaR = (r) => MP.ruasR.get(`${chaveU()}|${r}`) || null;
async function carregarRuasBbox(bbox, chave = 'ruas') {
  const k = chaveU();
  const r = await pedir('lider_portas_resumo', { nivel: 'rua', bbox }, chave);
  if (r && k === chaveU()) guardarRuas(r.itens); // trocou a unidade no meio: a resposta é da unidade anterior
  return r;
}
async function carregarLista(ld) {
  const k = listaKey(ld);
  if (MP.listas.has(k)) return MP.listas.get(k);
  const filtros = { tipo: 'todos', ...filtrosServidor() };
  const dados = ld.tipo === 'r' ? { r: Number(ld.valor), filtros } : { bairro: ld.valor, filtros };
  const r = await pedir('lider_portas_lista', dados, `lista|${k}`);
  if (r) {
    const val = { itens: r.itens || [], total: r.total != null ? num(r.total) : (r.itens || []).length, retornos: Array.isArray(r.retornos) ? r.retornos : null };
    for (const p of val.itens) { if (p.bai == null || p.bai === '') p.bai = p.bm || p.bairro || ''; posicionarCasa(p); }
    MP.listas.set(k, val);
  }
  return MP.listas.get(k) || null;
}
async function carregarFicha(m) {
  if (MP.fichas.has(m)) return MP.fichas.get(m);
  const r = await pedir('lider_porta', { m }, `ficha|${m}`);
  if (r) MP.fichas.set(m, { porta: r.porta || {}, batidas: r.batidas || [], leads: r.leads || [] });
  return MP.fichas.get(m) || null;
}
const listaAtual = () => (MP.listaDe ? MP.listas.get(listaKey(MP.listaDe)) || null : null);
const bairrosAtuais = () => ((MP.resumoB.get(chaveU()) || {}).itens || []);
function totaisUnidade() {
  const its = bairrosAtuais();
  return its.reduce((a, b) => { a.filiados += num(b.filiados); a.ex += num(b.ex); a.alvos += num(b.alvos); a.atraso += num(b.atraso ?? b.em_atraso); a.sem_posicao += num(b.sem_posicao); return a; }, { filiados: 0, ex: 0, alvos: 0, atraso: 0, sem_posicao: 0 });
}
const bairroItem = (nome) => bairrosAtuais().find((b) => normalizar(b.bairro) === normalizar(nome)) || null;
const ruasDoBairro = (nome) => [...MP.ruasR.values()].filter((x) => normalizar(x.bairro) === normalizar(nome) && MP.ruasR.get(`${chaveU()}|${x.r}`) === x);

// ---------- geometria das ruas (base pública ruas.json) ----------
const GEO = new Map();
function linhasDaRua(r) {
  if (GEO.has(r)) return GEO.get(r);
  const rua = MV.idx && MV.idx.ruas[r];
  if (!rua) return null;
  const vistos = new Set(); const linhas = []; let comp = 0;
  for (const s of rua.segs) {
    if (s.pts.length < 2) continue;
    const k = `${s.ini}|${s.fim}|${s.pts[0].lat.toFixed(5)}`;
    if (vistos.has(k)) continue; vistos.add(k);
    linhas.push(s.pts.map((p) => [p.lat, p.lng]));
    for (let i = 1; i < s.pts.length; i++) comp += distM(s.pts[i - 1], s.pts[i]);
  }
  const g = { linhas, comp: Math.max(30, comp) };
  GEO.set(r, g);
  return g;
}
function distM(a, b) { const dy = (a.lat - b.lat) * 110574; const dx = (a.lng - b.lng) * 111320 * Math.cos((a.lat * Math.PI) / 180); return Math.sqrt(dx * dx + dy * dy); }
/** Casa um pouco para fora do eixo da rua: par de um lado, ímpar do outro (como nas telas aprovadas). */
function posicionarCasa(p) {
  if (p.lat == null || p.lat === '' || p.lng == null) { p._ll = null; return; }
  const c = { lat: Number(p.lat), lng: Number(p.lng) };
  p._ll = [c.lat, c.lng];
  const g = MV.idx ? linhasDaRua(Number(p.r)) : null;
  if (!g) return;
  let melhor = null;
  for (const l of g.linhas) for (let i = 1; i < l.length; i++) {
    const a = { lat: l[i - 1][0], lng: l[i - 1][1] }; const b = { lat: l[i][0], lng: l[i][1] };
    const d = distM(c, a) + distM(c, b) - distM(a, b);
    if (!melhor || d < melhor.d) melhor = { d, a, b };
  }
  if (!melhor) return;
  const kx = 111320 * Math.cos((c.lat * Math.PI) / 180); const ky = 110574;
  const dx = (melhor.b.lng - melhor.a.lng) * kx; const dy = (melhor.b.lat - melhor.a.lat) * ky; const L = Math.hypot(dx, dy) || 1;
  const lado = numCasa(p) % 2 === 0 ? 1 : -1; const off = 9;
  p._ll = [c.lat + ((dx / L) * off * lado) / ky, c.lng + ((-dy / L) * off * lado) / kx];
  p._n = [(dx / L) * lado, (-dy / L) * lado]; // normal para fora (para as marcas "parou aqui")
}
function hull(pts) {
  const P = [...new Map(pts.map((p) => [`${p[0].toFixed(5)},${p[1].toFixed(5)}`, p])).values()].sort((a, b) => a[1] - b[1] || a[0] - b[0]);
  if (P.length < 3) return P;
  const cr = (o, a, b) => (a[1] - o[1]) * (b[0] - o[0]) - (a[0] - o[0]) * (b[1] - o[1]);
  const lo = []; const up = [];
  for (const p of P) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
  for (const p of P.slice().reverse()) { while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); }
  return lo.slice(0, -1).concat(up.slice(0, -1));
}

// ---------- casca da tela ----------
function nivelLadder() {
  const z = MV.mapa ? MV.mapa.getZoom() : 12;
  if (MP.r != null && (MP.modo === 'rua' || MP.modo === 'lista' || MP.modo === 'ficha')) return z >= 16 ? 'Residências' : 'Rua';
  if (MP.modo === 'lista' && MP.listaDe && MP.listaDe.tipo === 'bairro') return z >= 16 ? 'Residências' : 'Bairro';
  if (MP.bairro) return 'Bairro';
  return 'Cidade';
}
function htmlLadder() {
  const n = nivelLadder();
  const ordem = ['Cidade', 'Bairro', 'Rua', 'Residências'];
  const k = ordem.indexOf(n);
  const pode = { Cidade: true, Bairro: !!MP.bairro, Rua: MP.r != null, 'Residências': MP.r != null };
  return ordem.map((t, i) => `<button type="button" class="${t === n ? 'on' : i < k ? 'feito' : ''}" data-mp="nivel" data-v="${t}" ${pode[t] ? '' : 'disabled'} aria-pressed="${t === n}">${t}</button>`).join('');
}
function htmlTopo() {
  const sub = {
    cidade: `${esc(nomeUnidade())} · residências do CTN de ex-filiados e filiados`,
    bairro: `${esc(MP.bairro || '')} · cor = ${esc(ROTULO_NUM[MP.filtro === 'todos' ? 'ex' : MP.filtro])} · marcador = andamento da equipe`,
    rua: `${esc((ruaR(MP.r) || {}).rua || '')} · cada ponto é uma residência do CTN`,
    lista: 'Busca · relação e lista de nomes (a busca aceita sem acento)',
    ficha: 'Ficha do CTN · os mesmos dados que o líder confere no CTN',
    sugestoes: `${esc(nomeUnidade())} · ruas sugeridas para ${esc(SR.dia ? rotuloDia(SR.dia) : 'o próximo dia útil')}, por vendedor`,
  }[MP.modo] || '';
  const uni = ehGestao() ? `<label class="chip-l mp-uni">${ic('map-2')}<select id="mp-unidade" aria-label="Unidade"><option value="" ${!MP.unidade ? 'selected' : ''}>As duas unidades</option><option value="MB" ${MP.unidade === 'MB' ? 'selected' : ''}>M'Boi Mirim</option><option value="PA" ${MP.unidade === 'PA' ? 'selected' : ''}>Parelheiros</option></select></label>` : '';
  const buscando = MP.modo === 'lista' && MP.busca;
  return `<div class="top mp-top"><div><h1>Mapeamento</h1><div class="sub" id="mp-sub">${sub}</div>${seloMp()}</div>
<div class="mp-ctrl">${uni}
<form class="mp-busca ${buscando ? 'ativa' : ''}" id="mp-form-busca" role="search" autocomplete="off">${ic('search')}<input id="mp-q" type="search" placeholder="Buscar rua ou bairro" value="${esc(MP.busca)}" aria-label="Buscar rua ou bairro" aria-autocomplete="list" aria-controls="mp-sug" enterkeyhint="search">${MP.busca ? `<button type="button" class="mp-x" data-mp="limpar-busca" aria-label="Limpar a busca">${ic('x')}</button>` : ''}
<div id="mp-sug" class="mp-sug" ${MP.sugAberta ? '' : 'hidden'}>${htmlSugestoes()}</div></form>
${buscando ? '' : `<div class="seg2 mp-seg" role="group" aria-label="Mostrar">${FILTROS.map(([k, t]) => `<button type="button" data-mp="filtro" data-v="${k}" aria-pressed="${MP.filtro === k}">${k === 'alvo' ? ic('star', 'ic-cheio') : ''}${t}</button>`).join('')}</div>`}
</div></div>`;
}
function htmlSugestoes() {
  const s = MP.sug;
  if (!s) return '';
  if (s.carregando) return '<div class="si"><span class="sub">Buscando…</span></div>';
  if (s.erro) return `<div class="si"><span class="sub">${esc(s.erro)}</span></div>`;
  const ruas = (s.ruas || []).slice(0, 8).map((x, i) => `<button type="button" class="si ${i === 0 ? 'on' : ''}" data-mp="sug-rua" data-r="${esc(x.r)}">${ic('road')}<span><b>${esc(x.rua)}</b><span class="s">rua · ${esc(x.bairro || '')}${x.n_min ? ` · nº ${fmt(x.n_min)} a ${fmt(x.n_max)}` : ''} · ${fmt(x.alvos)} ${num(x.alvos) === 1 ? 'ex-filiado elegível' : 'ex-filiados elegíveis'}</span></span></button>`);
  const bairros = (s.bairros || []).slice(0, 5).map((b) => `<button type="button" class="si" data-mp="sug-bairro" data-b="${esc(b.bairro)}">${ic('map-2')}<span><b>${esc(b.bairro)}</b><span class="s">bairro · ${fmt(num(b.filiados) + num(b.ex))} residências · ${fmt(b.alvos)} ${num(b.alvos) === 1 ? 'ex-filiado elegível' : 'ex-filiados elegíveis'}</span></span></button>`);
  const tudo = [...ruas, ...bairros];
  return tudo.length ? tudo.join('') : '<div class="si"><span class="sub">Nenhuma rua ou bairro com esse nome na unidade.</span></div>';
}

function htmlLegenda() {
  const n = nivelLadder();
  if (n === 'Cidade') {
    return `<div class="lt">Cada bairro</div><div class="row" style="gap:12px"><span><i class="dot" style="background:${VERDE}"></i>Filiados</span><span><i class="dot" style="background:${EX}"></i>Ex-filiados</span></div>
<div class="row" style="gap:8px;margin-top:6px"><span class="heatbar" style="background:linear-gradient(90deg,${corF()}00,${corF()}B3)"></span><span>Intensidade da cor = concentração de ${esc(MP.filtro === 'todos' ? 'ex-filiados' : ROTULO_NUM[MP.filtro])}</span></div>
<div style="margin-top:4px;color:#6B7C72">Número = ${esc(ROTULO_NUM[MP.filtro])}</div>${MP.atraso ? `<div class="row" style="gap:6px;margin-top:4px"><i class="dot" style="background:${ATRASO}"></i>filiados em atraso</div>` : ''}`;
  }
  if (n === 'Residências' || (n === 'Rua' && listaAtual())) {
    return `<div class="lt">Residências</div>
<div class="row" style="gap:6px"><i class="dot" style="background:${VERDE};width:11px;height:11px"></i>filiado</div>
<div class="row" style="gap:6px;margin-top:3px">${svgCasa('alvo', false, 16)}ex-filiado elegível</div>
<div class="row" style="gap:6px;margin-top:3px">${svgCasa('alvo', true, 16)}ex-filiado elegível visitado</div>
<div class="row" style="gap:6px;margin-top:3px">${svgCasa('nv', false, 16)}ex-filiado não elegível</div>
${MP.atraso ? `<div class="row" style="gap:6px;margin-top:3px">${svgCasa('filiado', false, 16, true)}filiado em atraso</div>` : ''}
<div style="margin-top:6px;color:#6B7C72">numeração par de um lado, ímpar do outro</div>`;
  }
  const esc4 = ESCALA[MP.filtro];
  return `<div class="lt">${esc(ROTULO_NUM[MP.filtro === 'todos' ? 'ex' : MP.filtro])} a cada 100 m de rua</div><div class="row" style="gap:0">${esc4.map((e) => `<span style="width:34px;height:8px;background:${e};display:inline-block"></span>`).join('')}</div>
<div class="row" style="justify-content:space-between;width:136px;color:#6B7C72;font-size:11px;margin-top:2px"><span>menor concentração</span><span>maior</span></div>
<div class="lt" style="margin-top:8px">Equipe</div>
<div class="row" style="gap:6px">${svgMarca('concluida', 18)}concluída</div>
<div class="row" style="gap:6px;margin-top:3px">${svgMarca('em_andamento', 18)}em andamento</div>
<div class="row" style="gap:6px;margin-top:3px"><span style="width:18px;text-align:center;color:#93A398">—</span>não iniciada</div>`;
}
function svgMarca(sit, t = 20) {
  const r = t / 2;
  if (sit === 'concluida') return `<svg width="${t}" height="${t}" viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="8.5" fill="${ESCURO}" stroke="#fff" stroke-width="2"/><path d="M6 10 L9 13 L14 7" stroke="${LIMAO}" stroke-width="2.4" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  return `<svg width="${t}" height="${t}" viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="8" fill="#fff" stroke="${ESCURO}" stroke-width="2"/><path d="M10 3 A7 7 0 0 1 10 17 Z" fill="${ESCURO}"/></svg>${r ? '' : ''}`;
}
function svgCasa(c, batida, t = 18, atraso = false) {
  if (c === 'alvo' && batida) return `<svg width="${t}" height="${t}" viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="7.5" fill="${OURO}" stroke="${ESCURO}" stroke-width="3"/><path d="M6.5 10 L9 12.6 L13.6 7.4" stroke="${ESCURO}" stroke-width="2.2" fill="none" stroke-linecap="round"/></svg>`;
  if (c === 'alvo') return `<svg width="${t}" height="${t}" viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="8.5" fill="${OURO}" stroke="#fff" stroke-width="1.6"/><path d="M10 5.4 L11.35 8.6 L14.6 8.6 L12 10.7 L12.9 14.1 L10 12.2 L7.1 14.1 L8 10.7 L5.4 8.6 L8.65 8.6 Z" fill="#fff"/></svg>`;
  if (c === 'nv') return `<svg width="${t}" height="${t}" viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="6.5" fill="${CINZA}" stroke="#fff" stroke-width="2"/><path d="M7.4 7.4 L12.6 12.6" stroke="#fff" stroke-width="1.8"/></svg>`;
  return `<svg width="${t}" height="${t}" viewBox="0 0 20 20" aria-hidden="true">${atraso ? `<circle cx="10" cy="10" r="8.6" fill="none" stroke="${ATRASO}" stroke-width="2.6"/>` : ''}<circle cx="10" cy="10" r="6.5" fill="${VERDE}" stroke="#fff" stroke-width="2"/></svg>`;
}

/** HTML da aba (o lider.js põe dentro da casca). */
export function htmlMapeamento() {
  return `<div class="mp" id="mp">${htmlTopo()}
<div class="mp-corpo">
<div class="card map mp-mapa-card"><div id="mapa-mp" role="region" aria-label="Mapa das residências da unidade"></div>
<div class="ladder mp-ladder" id="mp-ladder" role="group" aria-label="Nível do mapa">${htmlLadder()}</div>
<div class="ladder mp-camadas" id="mp-camadas">${htmlCamadas()}</div>
<div class="zbtn mp-zbtn"><button type="button" data-mp="zoom-mais" aria-label="Aproximar">${ic('plus')}</button><button type="button" data-mp="zoom-menos" aria-label="Afastar">${ic('minus')}</button><button type="button" data-mp="enquadrar" aria-label="Ver a unidade inteira">${ic('current-location')}</button><button type="button" data-mp="com-nomes" aria-pressed="${MP.comNomes}" aria-label="Mapa com os nomes das ruas" title="Mapa com os nomes das ruas">${ic('stack-2')}</button></div>
<div class="leg mp-leg" id="mp-leg">${htmlLegenda()}</div>
<div class="mp-carregando" id="mp-carregando" ${MP.carregando.size ? '' : 'hidden'}>Carregando…</div>
</div>
<div class="mp-painel" id="mp-painel">${htmlPainel()}</div>
</div></div>`;
}
function htmlCamadas() {
  const cidade = nivelLadder() === 'Cidade';
  return `${cidade ? `<button type="button" data-mp="calor" aria-pressed="${MP.calor}" class="${MP.calor ? 'on' : ''}">Calor</button><button type="button" data-mp="circulos" aria-pressed="${MP.circulos}" class="${MP.circulos ? 'on' : ''}">Círculos</button>` : ''}<button type="button" data-mp="regiao" aria-pressed="${MP.regiao}" class="${MP.regiao ? 'on' : ''}" aria-label="Nossa região" title="Nossa região">Região</button><button type="button" data-mp="atraso" aria-pressed="${MP.atraso}" class="${MP.atraso ? 'on' : ''}"><i class="dot" style="background:${ATRASO}"></i>Em atraso</button>`;
}

// ---------- painéis ----------
function htmlPainel() {
  const erro = MP.erro ? `<div class="banner" style="background:#FDE3DF;color:#7E2214;margin:0"><b>${esc(MP.erro)}</b><div style="margin-top:8px"><button type="button" class="btn b-dark" data-mp="tentar">${ic('refresh')} Tentar novamente</button></div></div>` : '';
  const fn = { cidade: painelCidade, bairro: painelBairro, rua: painelRua, lista: painelLista, ficha: painelFicha, sugestoes: painelSugestoes }[MP.modo] || painelCidade;
  return `${erro}${fn()}`;
}
const carregandoCard = (t = 'Carregando…') => `<div class="card vazio">${esc(t)}</div>`;
function crumb() {
  const partes = [`<button type="button" data-mp="ir-cidade">${esc(ehGestao() && !MP.unidade ? 'Unidades' : nomeUnidade())}</button>`];
  const x = MP.r != null ? ruaR(MP.r) : null;
  const bairro = MP.bairro || (x && x.bairro);
  if (bairro) partes.push(MP.modo === 'bairro' ? `<b>${esc(bairro)}</b>` : `<button type="button" data-mp="ir-bairro" data-b="${esc(bairro)}">${esc(bairro)}</button>`);
  if (x && MP.modo !== 'bairro') partes.push(MP.modo === 'rua' ? `<b>${esc(nomeCurto(x.rua))}</b>` : `<button type="button" data-mp="ir-rua">${esc(nomeCurto(x.rua))}</button>`);
  if (MP.modo === 'ficha') partes.push('<b>Ficha</b>');
  return `<nav class="crumb" aria-label="Onde você está">${partes.join(ic('chevron-right'))}</nav>`;
}

function painelCidade() {
  const its = bairrosAtuais();
  if (!its.length && MP.erro) return ''; // o aviso com "Tentar novamente" já está no alto do painel
  if (!its.length && MP.resumoB.has(chaveU()) && !MP.carregando.has('bairros')) return `<div class="card"><b>Nenhum bairro encontrado em ${esc(nomeUnidade())}.</b><div style="margin-top:8px"><button type="button" class="btn b-dark" data-mp="tentar">${ic('refresh')} Tentar novamente</button></div></div>`;
  if (!its.length) return MP.carregando.has('bairros') ? carregandoCard('Carregando os bairros…') : carregandoCard('Abrindo o mapa…');
  const t = totaisUnidade();
  const casas = t.filiados + t.ex; const fora = t.ex - t.alvos;
  const tops = its.slice().sort((a, b) => num(b.alvos) - num(a.alvos));
  const lista = MP.verTodosBairros ? tops : tops.slice(0, 5);
  const mx = num(tops[0] && tops[0].alvos) || 1;
  const rank = lista.map((b, i) => `<button type="button" class="rk" data-mp="abrir-bairro" data-b="${esc(b.bairro)}"><span class="rkn">${i + 1}</span><span style="flex:1;min-width:0"><span class="row" style="justify-content:space-between"><b>${esc(b.bairro)}</b><b style="color:#8A6100">${fmt(b.alvos)}</b></span>
<span class="bar" style="margin-top:5px;display:block"><i style="width:${Math.round((100 * num(b.alvos)) / mx)}%;background:${OURO}"></i></span><span class="s" style="display:block">${fmt(b.ex)} ex-filiados · ${fmt(b.filiados)} filiados</span></span></button>`).join('');
  // gestão com as duas unidades: as partes por unidade somam o total
  let porUni = '';
  if (ehGestao() && !MP.unidade) {
    const u = {};
    for (const b of its) { const k = b.unidade || '?'; u[k] = (u[k] || 0) + num(b.filiados) + num(b.ex); }
    const ks = Object.keys(u);
    if (ks.length > 1) porUni = `<div class="s">${ks.map((k) => `${esc(k)} ${fmt(u[k])}`).join(' + ')} = ${fmt(casas)}</div>`;
  }
  return `<div class="grid mp-cards">${cartaoSugestoes()}
<div class="card dark"><div class="k">Residências mapeadas · ${esc(nomeUnidade())}</div><div class="n">${fmt(casas)}</div>
<div class="row" style="gap:18px;margin-top:10px"><div><div class="k"><i class="dot" style="background:#5BC48A"></i>Filiados</div><div class="n2">${fmt(t.filiados)}</div></div>
<div><div class="k"><i class="dot" style="background:${EX}"></i>Ex-filiados</div><div class="n2">${fmt(t.ex)}</div></div></div>
<div class="s" style="margin-top:8px">${fmt(t.filiados)} + ${fmt(t.ex)} = ${fmt(casas)} · ${fmt(its.length)} bairros</div>${porUni}</div>
<div class="card lime"><div class="row" style="justify-content:space-between"><div><div class="k">Elegíveis para refiliação</div><div class="n">${fmt(t.alvos)}</div></div><span class="mp-estrela">${ic('star', 'ic-cheio')}</span></div>
<div class="s">${fmt(t.ex)} ex-filiados = ${fmt(t.alvos)} elegíveis + ${fmt(fora)} não elegíveis (refiliado, mudança de endereço, falecimento ou em negociação com a equipe interna)</div></div>
${MP.atraso ? `<div class="card"><div class="row" style="justify-content:space-between"><div class="k"><i class="dot" style="background:${ATRASO}"></i>Filiados com mensalidade em atraso</div><b style="font-size:20px">${fmt(t.atraso)}</b></div><div class="s">de ${fmt(t.filiados)} filiados · camada exclusiva do líder, para abordagem (o valor nunca é exibido)</div></div>` : ''}
<div class="card" style="padding:14px 16px"><div class="lbl" style="display:flex;justify-content:space-between;align-items:center">Bairros com mais ex-filiados elegíveis<button type="button" class="mp-link" data-mp="ver-todos-bairros">${MP.verTodosBairros ? 'ver os 5 primeiros' : 'ver todos'}</button></div><div class="${MP.verTodosBairros ? 'mp-rola' : ''}">${rank}</div></div>
${t.sem_posicao ? `<div class="note" style="margin:0 4px">${ic('map-pin-off')} ${fmt(t.sem_posicao)} residências sem localização (CEP ou número não encontrado) não aparecem no mapa.</div>` : ''}
</div>`;
}

function progressoBairro(ruas) {
  const c = { concluida: 0, em_andamento: 0, nao_iniciada: 0, reabrir: 0 };
  let alvos = 0; let bat = 0; let ret = 0;
  for (const x of ruas) { c[x.situacao || 'nao_iniciada'] = (c[x.situacao || 'nao_iniciada'] || 0) + 1; alvos += num(x.alvos); bat += num(x.alvos_batidos); ret += num(x.retornos); }
  return { c, alvos, bat, ret, n: ruas.length };
}
function painelBairro() {
  const b = bairroItem(MP.bairro);
  if (!b) return `${crumb()}${carregandoCard()}`;
  const casas = num(b.filiados) + num(b.ex);
  const ruas = ruasDoBairro(MP.bairro);
  const pr = progressoBairro(ruas);
  const carregandoRuas = MP.carregando.has('ruas-bairro');
  const andamento = pr.c.em_andamento + pr.c.reabrir;
  const top = ruas.slice().sort((a, b2) => valorF(b2, MP.filtro === 'todos' ? 'ex' : MP.filtro) - valorF(a, MP.filtro === 'todos' ? 'ex' : MP.filtro)).slice(0, 6);
  const fRot = MP.filtro === 'todos' ? 'ex' : MP.filtro;
  const linhas = top.map((x) => `<tr class="clica ${x.r === MP.r ? 'sel' : ''}" data-mp="abrir-rua" data-r="${esc(x.r)}" tabindex="0"><td><b>${esc(corta(nomeCurto(x.rua), 24))}</b></td><td>${fmt(valorF(x, fRot))}</td><td>${fmt(x.alvos)}</td><td>${tagSit(x.situacao)}</td></tr>`).join('');
  const titCol = { ex: 'Ex-filiados', filiado: 'Filiados', alvo: 'Elegíveis' }[fRot];
  return `${crumb()}<div class="grid mp-cards">
<div class="card dark"><div class="k">Residências mapeadas · ${esc(b.bairro)}</div><div class="n">${fmt(casas)}</div>
<div class="row" style="gap:18px;margin-top:8px"><div><div class="k"><i class="dot" style="background:#5BC48A"></i>Filiados</div><div class="n2">${fmt(b.filiados)}</div></div><div><div class="k"><i class="dot" style="background:${EX}"></i>Ex-filiados</div><div class="n2">${fmt(b.ex)}</div></div><div><div class="k">${ic('star', 'ic-cheio ic-ouro')} Elegíveis</div><div class="n2">${fmt(b.alvos)}</div></div></div>
<div class="s" style="margin-top:6px">${fmt(b.filiados)} + ${fmt(b.ex)} = ${fmt(casas)} · ${fmt(b.ex)} ex-filiados = ${fmt(b.alvos)} elegíveis + ${fmt(num(b.ex) - num(b.alvos))} não elegíveis</div>
${MP.atraso ? `<div class="s"><i class="dot" style="background:${ATRASO}"></i>${fmt(b.atraso)} filiados em atraso</div>` : ''}</div>
<div class="card" style="padding:14px 16px"><div class="lbl">Progresso da equipe no bairro</div>
${carregandoRuas && !ruas.length ? '<div class="sub">Carregando as ruas…</div>' : `<div class="row" style="justify-content:space-between;font-size:13px"><span>Ex-filiados elegíveis visitados</span><b>${fmt(pr.bat)} de ${fmt(pr.alvos)}</b></div><div class="bar" style="margin:6px 0 10px"><i style="width:${pr.alvos ? Math.round((100 * pr.bat) / pr.alvos) : 0}%;background:${ESCURO}"></i></div>
<div class="row" style="gap:6px"><div class="mini"><b>${pr.c.concluida}</b>concluídas</div><div class="mini"><b>${andamento}</b>em andamento</div><div class="mini"><b>${pr.c.nao_iniciada}</b>não iniciadas</div></div>
<div class="s">${pr.c.concluida} + ${andamento} + ${pr.c.nao_iniciada} = ${pr.n} ruas · ${pr.ret} ${pr.ret === 1 ? 'retorno marcado' : 'retornos marcados'}</div>`}</div>
<div class="card" style="padding:12px 14px"><div class="lbl">Ruas com mais ${esc(ROTULO_NUM[fRot])}</div>${linhas ? `<div class="rola"><table class="tb"><tr><th>Rua</th><th>${titCol}</th><th>Elegíveis</th><th>Situação</th></tr>${linhas}</table></div>` : '<div class="sub">Carregando…</div>'}</div>
<div class="row" style="gap:8px"><button type="button" class="btn b-out" style="flex:1" data-mp="ver-nomes-bairro">${ic('list')} Ver nomes do bairro</button></div>
</div>`;
}

function ondeParouDe(x, lista) {
  // o servidor manda lado_par/lado_impar no progresso; se não mandar, sai das batidas da lista
  let par = x.lado_par || null; let imp = x.lado_impar || null;
  let maxPar = 0; let maxImp = 0;
  if (lista) {
    const b = lista.itens.filter((p) => p.ultima_batida && p.ultima_batida.resultado);
    const nums = (l) => (l.length ? { de: Math.min(...l), ate: Math.max(...l) } : null);
    if (!par) par = nums(b.map(numCasa).filter((n) => n && n % 2 === 0));
    if (!imp) imp = nums(b.map(numCasa).filter((n) => n % 2 === 1));
    for (const p of lista.itens) { const n = numCasa(p); if (n % 2 === 0) maxPar = Math.max(maxPar, n); else maxImp = Math.max(maxImp, n); }
  }
  if (!maxPar && x.n_max) maxPar = x.n_max % 2 === 0 ? x.n_max : x.n_max - 1;
  if (!maxImp && x.n_max) maxImp = x.n_max % 2 === 1 ? x.n_max : x.n_max - 1;
  return { par, imp, maxPar, maxImp };
}
function quemQuando(x) {
  const por = Array.isArray(x.por) ? x.por.filter(Boolean) : [];
  const q = por.length > 1 ? `${por.slice(0, -1).join(', ')} e ${por[por.length - 1]}` : por[0] || '';
  const u = x.ultima_batida_em ? `última visita em ${dataCurta(x.ultima_batida_em)} às ${horaCurta(x.ultima_batida_em)}` : '';
  return [q, u].filter(Boolean).join(' · ');
}
function painelRua() {
  const x = ruaR(MP.r);
  if (!x) return `${crumb()}${carregandoCard()}`;
  const lista = MP.listas.get(listaKey({ tipo: 'r', valor: MP.r }));
  const nv = num(x.ex) - num(x.alvos); const falta = num(x.alvos) - num(x.alvos_batidos);
  const op = ondeParouDe(x, lista);
  const lado = (rot, l, mx, ini) => `<div class="lado"><div class="k">${rot}</div><b>${l ? `${fmt(l.de)} → ${fmt(l.ate)}` : 'sem visitas'}</b><div class="s">${l ? (mx > l.ate ? `pendente: ${fmt(l.ate + 2)} → ${fmt(mx)}` : 'lado completo') : mx ? `${fmt(ini)} → ${fmt(mx)}` : ''}</div></div>`;
  const rets = lista && lista.retornos;
  const retHtml = rets && rets.length ? rets.map((t) => `<div class="ret"><b>nº ${esc(t.numero)}</b><span>${esc(t.vendedor_nome || '')} · ${dataCurta(t.quando)} às ${horaCurta(t.quando)}</span>${t.temperatura ? `<span class="tag ${{ quente: 't-q', morno: 't-m', frio: 't-f' }[t.temperatura] || 't-n'}">${esc(t.temperatura)}</span>` : ''}</div>`).join('')
    : `<div class="sub">${num(x.retornos) ? `${fmt(x.retornos)} ${num(x.retornos) === 1 ? 'retorno marcado' : 'retornos marcados'} nesta rua.` : 'Nenhum retorno marcado nesta rua.'}</div>`;
  return `${crumb()}<div class="grid mp-cards" style="gap:12px">
<div class="card" style="padding:14px 16px"><div class="row" style="justify-content:space-between;align-items:flex-start"><div><div class="mp-titulo">${esc(x.rua)}</div><div class="s">${x.n_min ? `nº ${fmt(x.n_min)} a ${fmt(x.n_max)} · ` : ''}${esc(x.bairro || '')}${x.cep ? ` · CEP ${esc(cepBonito(x.cep))}` : ''}</div></div>${tagSit(x.situacao)}</div>
<div class="row" style="gap:8px;margin-top:12px"><div class="cnt"><b style="color:${VERDE}">${fmt(x.filiados)}</b>filiados</div><div class="cnt"><b style="color:${EX}">${fmt(x.ex)}</b>ex-filiados</div><div class="cnt"><b>${fmt(num(x.filiados) + num(x.ex))}</b>residências</div></div>
<div class="s" style="margin-top:6px">${fmt(x.filiados)} + ${fmt(x.ex)} = ${fmt(num(x.filiados) + num(x.ex))} · ${fmt(x.ex)} ex-filiados = ${fmt(x.alvos)} elegíveis + ${fmt(nv)} não elegíveis</div>
${MP.atraso && num(x.atraso ?? x.em_atraso) ? `<div class="s"><i class="dot" style="background:${ATRASO}"></i>${fmt(x.atraso)} filiados em atraso</div>` : ''}</div>
<div class="card lime" style="padding:14px 16px"><div class="row" style="justify-content:space-between"><div class="k">Ex-filiados elegíveis visitados</div><b style="font-size:22px">${fmt(x.alvos_batidos)} de ${fmt(x.alvos)}</b></div>
<div class="bar" style="margin:8px 0 4px;background:rgba(15,61,46,.15)"><i style="width:${num(x.alvos) ? Math.round((100 * num(x.alvos_batidos)) / num(x.alvos)) : 0}%;background:${ESCURO}"></i></div><div class="s">${fmt(x.alvos_batidos)} visitados + ${fmt(falta)} pendentes = ${fmt(x.alvos)}</div></div>
<div class="card" style="padding:14px 16px"><div class="lbl">Última numeração visitada</div>
<div class="row" style="gap:8px">${lado('Lado par', op.par, op.maxPar, 2)}${lado('Lado ímpar', op.imp, op.maxImp, 1)}</div>
${quemQuando(x) ? `<div class="s" style="margin-top:8px">${ic('users')} ${esc(quemQuando(x))}</div>` : ''}</div>
<div class="card" style="padding:14px 16px"><div class="lbl">Retornos marcados${rets ? ` (${rets.length})` : ''}</div>${retHtml}</div>
<div class="row mp-botoes" style="gap:8px"><button type="button" class="btn b-dark" style="flex:1" data-mp="mandar" data-rs="${esc(x.r)}">${ic('send')} Atribuir a rua a…</button><button type="button" class="btn b-out" data-mp="ver-nomes">${ic('list')} Ver nomes</button></div>
</div>`;
}

/** A lista filtrada (topo + filtros + texto + bairro), na ordem escolhida. */
function listaFiltrada(lista) {
  const ret = new Set((lista.retornos || []).map((t) => String(t.numero)));
  const base = lista.itens; // os filtros do item 7 já vieram aplicados pelo servidor
  const q = normalizar(MP.listaQ);
  const vis = base.filter((p) => passaTopo(p) && (!MP.listaBairro || p.bai === MP.listaBairro) && (!q || normalizar(`${p.n} ${p.num} ${p.m}`).includes(q)));
  if (MP.ordem === 'recente') vis.sort((a, b) => String(b.des || '').localeCompare(String(a.des || '')) || numCasa(a) - numCasa(b));
  return { base, vis, ret };
}
function painelLista() {
  const ld = MP.listaDe;
  const lista = listaAtual();
  if (!ld) return carregandoCard();
  const x = ld.tipo === 'r' ? ruaR(ld.valor) : null;
  const b = ld.tipo === 'bairro' ? bairroItem(ld.valor) : null;
  const titulo = x ? x.rua : ld.valor;
  if (!lista) return `${crumb()}<div class="card" style="padding:14px 16px"><div class="mp-titulo">${esc(titulo)}</div><div class="sub" style="margin-top:6px">Carregando os nomes…</div></div>`;
  const { base, vis } = listaFiltrada(lista);
  // relação (sempre da lista inteira, sem os filtros: as partes somam o total)
  const fil = lista.itens.filter((p) => p.st === 'filiado').length; const exs = lista.itens.length - fil;
  const ouro = lista.itens.filter((p) => p.alvo).length; const bat = lista.itens.filter((p) => p.alvo && p.ultima_batida && p.ultima_batida.resultado).length;
  const bairrosL = [...new Set(lista.itens.map((p) => p.bai).filter(Boolean))];
  const sub = x ? `${bairrosL.length > 1 ? `passa por ${bairrosL.length} bairros` : esc(x.bairro || '')}${x.n_min ? ` · nº ${fmt(x.n_min)} a ${fmt(x.n_max)}` : ''}` : `bairro · ${fmt((b && b.ruas) || new Set(lista.itens.map((p) => p.r)).size)} ruas`;
  const cont = { todos: base.length, ex: base.filter((p) => p.st !== 'filiado').length, filiado: base.filter((p) => p.st === 'filiado').length, alvo: base.filter((p) => p.alvo).length };
  const rel = `<div class="card" style="padding:14px 16px"><div class="row" style="justify-content:space-between;align-items:flex-start"><div><div class="mp-titulo">${esc(titulo)}</div><div class="s">${sub}</div></div><button type="button" class="chipp" data-mp="fechar-lista" aria-label="Fechar a lista">${ic('x')}</button></div>
<div class="row" style="gap:8px;margin-top:12px"><div class="cnt"><b style="color:${VERDE}">${fmt(fil)}</b>filiados</div><div class="cnt"><b style="color:${EX}">${fmt(exs)}</b>ex-filiados</div><div class="cnt"><b style="color:#8A6100">${fmt(ouro)}</b>elegíveis</div><div class="cnt"><b>${fmt(bat)}</b>visitados</div></div>
<div class="s" style="margin-top:7px">${fmt(fil)} + ${fmt(exs)} = ${fmt(lista.itens.length)} residências · ${fmt(exs)} ex-filiados = ${fmt(ouro)} elegíveis + ${fmt(exs - ouro)} não elegíveis · ${fmt(bat)} de ${fmt(ouro)} elegíveis visitados</div>
${temFiltros() ? '<div class="s"><b>Com os filtros de "Mais filtros".</b></div>' : ''}
${lista.total > lista.itens.length ? `<div class="s">Mostrando ${fmt(lista.itens.length)} de ${fmt(lista.total)} (limite do servidor).</div>` : ''}</div>`;
  const tabs = `<div class="filtros" role="group" aria-label="Mostrar">${FILTROS.map(([k, t]) => `<button type="button" data-mp="filtro" data-v="${k}" class="${MP.filtro === k ? 'on' : ''}" aria-pressed="${MP.filtro === k}">${k === 'alvo' ? ic('star', 'ic-cheio') : ''}${t} <small>${fmt(cont[k])}</small></button>`).join('')}</div>`;
  const motivos = [...new Set([...MOTIVOS_COMUNS, ...lista.itens.map((p) => p.mot).filter(Boolean)])].sort();
  const pags = [...new Set([...PAGAMENTOS_COMUNS, ...lista.itens.map((p) => p.pag).filter(Boolean)])].sort();
  const txt = (id, v, rot, lista2, ph) => `<label class="mp-f"><span>${rot}</span><input id="${id}" type="search" value="${esc(v)}" list="${id}-l" placeholder="${esc(ph)}" enterkeyhint="done"><datalist id="${id}-l">${lista2.map((m) => `<option value="${esc(m)}">`).join('')}</datalist></label>`;
  const sel = (id, opts, v, rot) => `<label class="mp-f"><span>${rot}</span><select id="${id}">${opts.map(([k, t]) => `<option value="${esc(k)}" ${v === k ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></label>`;
  const F = MP.filtros;
  const nf = ['motivo', 'des', 'meses', 'dep', 'pag', 'sit'].filter((k) => F[k]).length;
  const filtrosHtml = `<div class="mp-filtros-bar"><button type="button" class="btn b-out btn-mini" data-mp="mais-filtros" aria-expanded="${MP.filtrosAbertos}">${ic('adjustments-horizontal')} Mais filtros${nf ? ` · ${nf}` : ''}</button>
${nf ? `<button type="button" class="mp-link" data-mp="limpar-filtros">limpar filtros</button>` : ''}<span style="flex:1"></span>
<label class="mp-ordem"><select id="mp-ordem" aria-label="Ordem da lista"><option value="numero" ${MP.ordem === 'numero' ? 'selected' : ''}>ordem da numeração</option><option value="recente" ${MP.ordem === 'recente' ? 'selected' : ''}>desfiliação mais recente primeiro</option></select></label></div>
${MP.filtrosAbertos ? `<div class="card mp-filtros">
${txt('mp-f-motivo', F.motivo, 'Motivo da desfiliação (contém)', motivos, 'Todos')}
${sel('mp-f-des', FAIXA_DES, F.des, 'Tempo desde a desfiliação')}
${F.des === 'periodo' ? `<div class="row" style="gap:6px"><label class="mp-f"><span>De</span><input type="date" id="mp-f-des_de" value="${esc(F.des_de)}"></label><label class="mp-f"><span>Até</span><input type="date" id="mp-f-des_ate" value="${esc(F.des_ate)}"></label></div>` : ''}
${sel('mp-f-meses', FAIXA_MESES, F.meses, 'Tempo de filiação')}
${sel('mp-f-dep', FAIXA_DEP, F.dep, 'Dependentes')}
${txt('mp-f-pag', F.pag, 'Forma de pagamento (contém)', pags, 'Todas')}
${sel('mp-f-sit', SITUACOES_CASA, F.sit, 'Situação')}
<div class="note" style="grid-column:1/-1;margin:0">Motivo e tempo desde a desfiliação valem só para ex-filiados. Os filtros valem para a lista, as residências no mapa, o Excel e o "Atribuir a…".</div></div>` : ''}`;
  const limite = MP.listaLimite;
  const linhas = vis.slice(0, limite).map((p, i) => linhaNome(p, i)).join('');
  const bairroSel = bairrosL.length > 1 ? `<label class="ordem"><select id="mp-lista-bairro" aria-label="Bairro"><option value="">Todos os bairros (${fmt(lista.itens.filter((p) => passaTopo(p)).length)})</option>${bairrosL.sort().map((bb) => `<option value="${esc(bb)}" ${MP.listaBairro === bb ? 'selected' : ''}>Bairro: ${esc(bb)} (${fmt(lista.itens.filter((p) => p.bai === bb && passaTopo(p)).length)})</option>`).join('')}</select></label>` : '';
  const rsDaLista = [...new Set(vis.map((p) => Number(p.r)))];
  const dd = `<div class="dd"><button type="button" class="ddh" data-mp="lista-abrir" aria-expanded="${MP.listaAberta}">${ic('users')}<b>Escolha um nome</b><span class="s" style="margin:0 0 0 auto">${fmt(vis.length)} ${esc(MP.filtro === 'todos' ? 'residências' : ROTULO_NUM[MP.filtro])} · ${MP.ordem === 'numero' ? 'ordem da numeração' : 'desfiliação mais recente'}</span>${ic(MP.listaAberta ? 'chevron-up' : 'chevron-down')}</button>
${MP.listaAberta ? `<div class="ddf">${ic('search')}<input id="mp-lista-q" type="search" placeholder="Filtrar por nome ou número" value="${esc(MP.listaQ)}" aria-label="Filtrar por nome ou número">${bairroSel}</div>
<div class="dd-lista" id="mp-dd-lista">${linhas || '<div class="ddm">Nenhum nome com esses filtros.</div>'}</div>
${vis.length > limite ? `<button type="button" class="ddm mp-mais" data-mp="lista-mais">${fmt(Math.min(limite, vis.length))} de ${fmt(vis.length)} · mostrar mais</button>` : ''}` : ''}
<div class="dd-rod"><span>${fmt(Math.min(limite, vis.length))} de ${fmt(vis.length)}</span><span class="row" style="gap:6px"><button type="button" class="btn b-out btn-mini" data-mp="excel" ${vis.length ? '' : 'disabled'}>${ic('file-spreadsheet')} Excel</button><button type="button" class="btn b-dark btn-mini" data-mp="mandar" data-rs="${esc(rsDaLista.join(','))}" ${vis.length ? '' : 'disabled'}>${ic('send')} Atribuir ${fmt(vis.length)} ${vis.length === 1 ? 'residência' : 'residências'} a…</button></span></div></div>`;
  return `${crumb()}<div class="grid mp-cards" style="gap:10px">${rel}${tabs}${filtrosHtml}${dd}</div>`;
}
function linhaNome(p, i) {
  const c = cat(p);
  const b = p.ultima_batida && p.ultima_batida.resultado;
  const pill = b ? `<span class="tag t-n">${esc(resultadoTxt(p.ultima_batida.resultado))} · ${dataCurta(p.ultima_batida.em)}</span>`
    : c === 'alvo' ? '<span class="tag t-o">não visitada</span>' : c === 'nv' ? '<span class="tag t-n">não elegível</span>' : '<span class="tag t-g">filiado</span>';
  const det = p.st === 'filiado' ? `filiado há ${esc(p.meses !== '' && p.meses != null ? textoHa(num(p.meses)) : textoHa(mesesDesde(p.fil)) || '?')}${MP.atraso && p.atraso ? ' · <span style="color:#6B4FA0;font-weight:700">em atraso</span>' : ''}`
    : `desfiliado há ${esc(textoHa(mesesDesde(p.des)) || '?')}${p.mot ? ` · ${esc(p.mot)}` : ''}${c === 'nv' && p.fora ? ` · ${esc(p.fora)}` : ''}`;
  return `<button type="button" class="li ${p.m === MP.m ? 'hov' : ''}" data-mp="ficha" data-m="${esc(p.m)}">${avatar(p.n, i)}
<span style="flex:1;min-width:0"><b class="li-nome">${esc(p.n || '')}</b><span class="s" style="display:block;margin-top:1px">${det}</span></span>
<span style="text-align:right;margin-right:6px;flex:none"><b style="font-size:12.5px">nº ${esc(p.num || 's/n')}</b>${MP.listaDe && MP.listaDe.tipo === 'bairro' ? `<span class="s" style="display:block">${esc(corta(nomeCurto(p.rua), 18))}</span>` : ''}<span style="display:block;margin-top:2px">${pill}</span></span>${ic('chevron-right')}</button>`;
}

function painelFicha() {
  const f = MP.fichas.get(MP.m);
  const lista = listaAtual();
  const vis = lista ? listaFiltrada(lista).vis : [];
  const pos = vis.findIndex((p) => p.m === MP.m);
  const seletor = `<div class="mp-seletor"><button type="button" class="chipp" data-mp="ficha-ant" ${pos > 0 ? '' : 'disabled'} aria-label="Nome anterior">${ic('chevron-left')}</button>
<button type="button" class="ddsel" data-mp="voltar-lista">${ic('users')}<span style="flex:1;text-align:left"><b>${esc((f && f.porta.n) || (vis[pos] && vis[pos].n) || '')}</b></span><span class="s" style="margin:0">${pos >= 0 ? `${fmt(pos + 1)} de ${fmt(vis.length)}` : ''}</span>${ic('list')}</button>
<button type="button" class="chipp" data-mp="ficha-prox" ${pos >= 0 && pos < vis.length - 1 ? '' : 'disabled'} aria-label="Próximo nome">${ic('chevron-right')}</button></div>`;
  if (!f) return `${crumb()}${seletor}${carregandoCard('Abrindo a ficha…')}`;
  const p = f.porta;
  const c = cat(p);
  const fem = p.sexo === 'F';
  const tags = [
    p.st === 'filiado' ? `<span class="tag t-g">${fem ? 'filiada' : 'filiado'}</span>` : `<span class="tag t-x">${p.st === 'migrado' ? 'migrado' : fem ? 'ex-filiada' : 'ex-filiado'}</span>`,
    c === 'alvo' ? `<span class="tag t-o">${ic('star', 'ic-cheio')} ex-filiado elegível</span>` : '',
    c === 'nv' ? '<span class="tag t-n">não elegível</span>' : '',
    p.st === 'filiado' && p.atraso ? '<span class="tag t-at">mensalidade em atraso</span>' : '',
  ].join('');
  const cpf = MP.cpfs.get(String(p.m));
  const cpfTxt = cpf && cpf.length === 11 ? `${cpf.slice(0, 3)}.${cpf.slice(3, 6)}.${cpf.slice(6, 9)}-${cpf.slice(9)}` : '';
  const campo = (k, v, cls = '') => `<div class="fc ${cls}"><div class="k">${k}</div><div class="v">${v === '' || v == null ? '<i class="vazio-i">não informado</i>' : v}</div></div>`;
  const end = [p.rua && `${p.rua}, ${p.num || 's/n'}`, p.comp].filter(Boolean).join(', ');
  const anos = idade(p.nasc);
  const des = p.des ? `${dataBR(p.des)} · há ${textoHa(mesesDesde(p.des))}` : '';
  const ok = c === 'alvo' ? `<div class="okbox">${ic('circle-check')}<span><b>Elegível para visita.</b> Ex-filiado sem negociação com a equipe interna${p.ultima_batida ? '' : ' e ainda sem visita da equipe'}.</span></div>`
    : c === 'nv' ? `<div class="okbox nao">${ic('ban')}<span><b>Não elegível.</b> ${esc(p.fora || 'Fora da lista de ex-filiados elegíveis')}${p.interna ? '. A negociação é da equipe interna.' : ''}</span></div>`
      : `<div class="okbox">${ic('home-check')}<span><b>Residência filiada.</b> Serve de referência na rua e para solicitar indicações.${p.atraso ? ' Mensalidade em atraso: é possível abordar, sem mencionar valores.' : ''}</span></div>`;
  const bat = f.batidas.length ? f.batidas.map((b) => `<div class="hi"><span class="hd">${dataCurta(b.em)} ${horaCurta(b.em)}</span><span style="flex:1">${esc((RESULTADOS_PORTA[b.resultado] || [b.resultado])[0])}</span><span class="s" style="margin:0">${esc(b.vendedor_nome || b.vendedor || '')}</span></div>`).join('')
    : '<div class="hi"><span>Nenhuma visita da equipe registrada nesta residência.</span></div>';
  const leads = f.leads.length ? `<div class="lbl" style="margin-top:12px">Leads ligados a esta matrícula</div>${f.leads.map((l) => `<div class="hi"><span style="flex:1">${esc((CTX.vendedores().find((v) => v.chave === l.vendedor) || {}).nome || l.vendedor || '')}</span><span class="tag t-n">${esc(l.status || '')}</span></div>`).join('')}` : '';
  return `${crumb()}${seletor}<div class="card mp-ficha">
<div class="row" style="gap:12px;align-items:center;flex-wrap:wrap">${avatar(p.n, 0, ';width:46px;height:46px;border-radius:15px;font-size:16px;margin:0')}
<div style="flex:1;min-width:160px"><div class="mp-titulo" style="font-size:19px">${esc(p.n || '')}</div><div class="s" style="margin:0">Matrícula ${esc(p.m)} · ficha do CTN</div></div><span class="row" style="gap:4px;flex-wrap:wrap">${tags}</span></div>
<div class="fg">
${campo('Endereço', esc(`${end}${p.cep ? ` · CEP ${cepBonito(p.cep)}` : ''}`), 'w2')}${campo('Bairro', esc(p.bai || ''))}
${campo('CPF', cpfTxt ? `<span class="cpf">${esc(cpfTxt)}</span>` : `${esc(p.cpf_m || '')} <button type="button" class="vercpf" data-mp="ver-cpf" data-m="${esc(p.m)}">${ic('eye')} Ver CPF</button>`)}${campo('Telefone', esc(fmtTel(p.tel)))}${campo('E-mail', esc(p.email || ''))}
${campo('Nascimento', esc(p.nasc ? `${dataBR(p.nasc)}${anos != null ? ` · ${anos} anos` : ''}` : ''))}${campo('Sexo', esc({ F: 'Feminino', M: 'Masculino' }[p.sexo] || p.sexo || ''))}${campo('Dependentes', esc(p.dep === '' || p.dep == null ? '' : String(p.dep)))}
${campo('Filiação', esc(dataBR(p.fil)))}${campo('Desfiliação', esc(p.st === 'filiado' ? '—' : des))}${campo(fem ? 'Meses ativa' : 'Meses ativo', esc(p.meses === '' || p.meses == null ? '' : String(p.meses)))}
${campo('Motivo da desfiliação', esc(p.st === 'filiado' ? '—' : p.mot || ''))}${campo('Pagamento', esc(p.pag || ''))}${campo('Situação financeira (BI)', esc(p.fin || ''))}
</div>${ok}
<div class="lbl" style="margin-top:12px">Visitas da equipe nesta residência</div><div class="hist">${bat}</div>${leads}
<div class="row mp-botoes" style="gap:8px;margin-top:12px;flex-wrap:wrap"><button type="button" class="btn b-out" data-mp="ver-no-mapa">${ic('map-pin')} Ver no mapa</button><button type="button" class="btn b-dark" style="flex:1" data-mp="mandar" data-rs="${esc(p.r)}" data-m="${esc(p.m)}">${ic('send')} Atribuir a rua a…</button><button type="button" class="btn b-out" data-mp="copiar-end">${ic('copy')} Copiar endereço</button></div>
</div>
<div class="note" style="margin:8px 4px 0">O CPF completo só aparece com "Ver CPF", fica registrado quem viu e some ao sair. Não vai para o Excel nem para cópias.</div>`;
}
function fmtTel(t) { const d = String(t || '').replace(/\D/g, ''); return d.length === 11 ? `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}` : d.length === 10 ? `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}` : d; }

// ---------- montar / atualizar ----------
/** Atualiza o que muda sem recriar o mapa: topo (parte), painel, ladder, camadas, legenda e as camadas do mapa. */
export function atualizarMapeamento() {
  const raiz = document.getElementById('mp');
  if (!raiz) return;
  const painel = document.getElementById('mp-painel');
  const rolDd = document.getElementById('mp-dd-lista');
  const rolDdTop = rolDd ? rolDd.scrollTop : 0;
  const rolPainel = painel ? painel.scrollTop : 0;
  const foco = document.activeElement && document.activeElement.id;
  const sel = foco && document.activeElement.selectionStart != null ? document.activeElement.selectionStart : null;
  const topo = raiz.querySelector('.mp-top');
  if (topo) { const novo = document.createElement('div'); novo.innerHTML = htmlTopo(); topo.replaceWith(novo.firstElementChild); }
  if (painel) { painel.innerHTML = htmlPainel(); painel.scrollTop = rolPainel; }
  const dd = document.getElementById('mp-dd-lista'); if (dd) dd.scrollTop = rolDdTop;
  const lad = document.getElementById('mp-ladder'); if (lad) lad.innerHTML = htmlLadder();
  const cam = document.getElementById('mp-camadas'); if (cam) cam.innerHTML = htmlCamadas();
  const leg = document.getElementById('mp-leg'); if (leg) leg.innerHTML = htmlLegenda();
  const car = document.getElementById('mp-carregando'); if (car) car.hidden = !MP.carregando.size;
  if (foco) { const el = document.getElementById(foco); if (el) { el.focus({ preventScroll: true }); if (sel != null && el.setSelectionRange) try { el.setSelectionRange(sel, sel); } catch (_) { /* type=search em alguns navegadores */ } } }
}

/** Monta o mapa (Leaflet) no #mapa-mp. Chamado pelo lider.js depois de pôr a casca. */
export async function montarMapeamento() {
  const el = document.getElementById('mapa-mp');
  if (!el) return;
  let Lf;
  try { [Lf] = await Promise.all([carregarLeaflet(), carregarRuas().then((i) => { MV.idx = i; })]); } catch (_) {
    el.innerHTML = '<div class="vazio">Não foi possível abrir o mapa agora (verifique a conexão). Tente novamente.</div>';
    return;
  }
  Lf = window.L;
  if (!Lf || !document.body.contains(el)) return;
  if (MV.mapa && MV.el !== el) pararMapeamento();
  if (!MV.mapa) {
    MV.el = el;
    // 14.11 item 2: pinça no celular (touchZoom), duplo toque e roda do mouse; botões grandes ficam no HTML.
    MV.mapa = Lf.map(el, { zoomControl: false, attributionControl: true, preferCanvas: true, touchZoom: true, doubleClickZoom: true, scrollWheelZoom: true, zoomSnap: 0.5, zoomDelta: 1, minZoom: 10, maxZoom: 19, tapTolerance: 15, bounceAtZoomLimits: false });
    MV.mapa.attributionControl.setPrefix('');
    const pane = (nome, z, eventos = true) => { const p = MV.mapa.createPane(nome); p.style.zIndex = z; if (!eventos) p.style.pointerEvents = 'none'; return p; };
    pane('mpBase', 250, false); pane('mpCalor', 360, false); pane('mpRuas', 420); pane('mpCasas', 470); pane('mpMarcas', 620);
    MV.ren = Lf.canvas({ padding: 0.4, pane: 'mpRuas', tolerance: 6 });
    MV.renBase = Lf.canvas({ padding: 0.4, pane: 'mpBase' });
    MV.renCalor = Lf.canvas({ padding: 0.4, pane: 'mpCalor' });
    MV.osm = Lf.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; colaboradores do <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>', opacity: 0.9 });
    for (const k of ['calor', 'circulos', 'ruas', 'marcas', 'contorno', 'casas', 'parou', 'sel', 'sugr']) MV.camadas[k] = Lf.layerGroup().addTo(MV.mapa);
    MV.mapa.setView([-23.69, -46.76], 12);
    // 22: quem já moveu o mapa não é puxado de volta quando os bairros terminam de chegar
    MV.mexeu = false;
    for (const ev of ['pointerdown', 'wheel']) el.addEventListener(ev, () => { MV.mexeu = true; }, { passive: true });
    atualizarRegiaoMp();
    desenharBase();
    MV.mapa.on('zoomend', aoZoom);
    MV.mapa.on('moveend', aoMover);
    if (MP.comNomes) MV.osm.addTo(MV.mapa);
  }
  await carregarBairros();
  carregarSugestoes(); // 15.3 (sem esperar)
  desenharTudo();
  if (MV.mexeu) return;
  if (MP.modo === 'cidade') enquadrarUnidade();
  else if (MP.modo === 'sugestoes') enquadrarSugestoes();
  else if (MP.r != null) enquadrarRua(MP.r);
  else if (MP.bairro) enquadrarBairro(MP.bairro);
}
export function pararMapeamento() {
  clearTimeout(MV.timerMove);
  if (MV.mapa) { try { MV.mapa.remove(); } catch (_) { /* já saiu */ } }
  Object.assign(MV, { mapa: null, el: null, camadas: {}, baseOk: false, ultimoBbox: '', osm: null, regiao: null, regiaoDe: '' });
}
/** 22: contorno tracejado da unidade (o mesmo do Mapa), conforme o filtro e o botão "Nossa região". */
function atualizarRegiaoMp() {
  const Lf = window.L; if (!Lf || !MV.mapa) return;
  const u = MP.regiao ? unidadeDaRegiao() : '';
  if (MV.regiao && MV.regiaoDe === u) return;
  if (MV.regiao) MV.regiao.remove();
  MV.regiao = u ? desenharRegiao(Lf, MV.mapa, u) : null; MV.regiaoDe = u;
}

// ---------- desenho ----------
const PESO_BASE = (z) => (z < 13 ? [0.9, 2.4] : z < 14 ? [1.4, 3.2] : z < 15 ? [2.4, 4.6] : z < 16 ? [4, 7] : z < 17 ? [7, 11] : z < 18 ? [12, 17] : [18, 24]);
function subsVisiveis() {
  if (!ehGestao()) return null; // o servidor só manda a unidade do líder; a base desenha as ruas que têm portas + as vizinhas
  return MP.unidade ? [MP.unidade] : ['MB', 'PA'];
}
function desenharBase() {
  const Lf = window.L; if (!Lf || !MV.mapa || !MV.idx) return;
  if (MV.base) { MV.base.forEach((l) => l.remove()); }
  const subs = subsVisiveis();
  const unidadeLider = String(((CTX.sessao() || {}).lider || {}).unidade || '');
  const sub = subs || [/parel/i.test(unidadeLider) ? 'PA' : 'MB'];
  const pequenas = []; const grandes = [];
  MV.idx.ruas.forEach((rua, r) => {
    if (!sub.includes(rua.sub)) return;
    const g = linhasDaRua(r); if (!g) return;
    (/^(Estrada|Avenida|Av\.|Rodovia)\b/i.test(rua.nome) ? grandes : pequenas).push(...g.linhas);
  });
  const z = MV.mapa.getZoom(); const [w1, w2] = PESO_BASE(z);
  MV.base = [
    Lf.polyline(pequenas, { renderer: MV.renBase, color: '#FFFFFF', weight: w1, opacity: 1, interactive: false, lineCap: 'round', lineJoin: 'round' }),
    Lf.polyline(grandes, { renderer: MV.renBase, color: '#DCD3B4', weight: w2 + 2, opacity: 1, interactive: false, lineCap: 'round', lineJoin: 'round' }),
    Lf.polyline(grandes, { renderer: MV.renBase, color: '#FBF6E6', weight: w2, opacity: 1, interactive: false, lineCap: 'round', lineJoin: 'round' }),
  ];
  if (!MP.comNomes) MV.base.forEach((l) => l.addTo(MV.mapa));
  MV.baseOk = true;
}
function aoZoom() {
  const z = MV.mapa.getZoom(); const [w1, w2] = PESO_BASE(z);
  if (MV.base) { MV.base[0].setStyle({ weight: w1 }); MV.base[1].setStyle({ weight: w2 + 2 }); MV.base[2].setStyle({ weight: w2 }); }
  // zoom muda o nível: perto entra no bairro do centro; longe volta para a cidade
  if (MP.modo === 'cidade' && z >= 14) {
    const c = MV.mapa.getCenter();
    const b = bairrosAtuais().filter((x) => x.lat != null).sort((a, b2) => distM(c, a) - distM(c, b2))[0];
    if (b && distM(c, b) < 2500) { abrirBairro(b.bairro, { enquadrar: false }); return; }
  }
  if (MP.modo === 'bairro' && z < 13) { MP.modo = 'cidade'; MP.bairro = null; atualizarMapeamento(); }
  desenharTudo();
  atualizarMapeamento();
}
function aoMover() {
  clearTimeout(MV.timerMove);
  MV.timerMove = setTimeout(() => {
    if (!MV.mapa) return;
    if (MV.mapa.getZoom() >= 14) carregarRuasDaVista();
  }, 350);
}
async function carregarRuasDaVista() {
  const b = MV.mapa.getBounds().pad(0.15);
  const bbox = [b.getSouth(), b.getWest(), b.getNorth(), b.getEast()].map((v) => +v.toFixed(4));
  const k = `${chaveU()}|${bbox.join(',')}`;
  if (k === MV.ultimoBbox) return;
  MV.ultimoBbox = k;
  const r = await carregarRuasBbox(bbox, 'ruas-vista');
  if (r) { desenharRuas(); desenharCasas(); desenharSelecao(); atualizarMapeamento(); }
}
function desenharTudo() {
  if (!MV.mapa) return;
  desenharCidade(); desenharRuas(); desenharCasas(); desenharSelecao(); desenharSugestoes();
}

function desenharCidade() {
  const Lf = window.L; if (!Lf || !MV.mapa || !MV.camadas.calor) return;
  MV.camadas.calor.clearLayers(); MV.camadas.circulos.clearLayers();
  const z = MV.mapa.getZoom();
  if (z >= 14) return;
  const its = bairrosAtuais().filter((b) => b.lat != null && b.lng != null);
  const cor = corF();
  if (MP.calor) {
    for (const b of its) {
      const v = valorF(b, MP.filtro === 'todos' ? 'ex' : MP.filtro);
      if (!v) continue;
      const R = 110 + 30 * Math.sqrt(v);
      [[1, 0.12], [0.66, 0.16], [0.36, 0.22]].forEach(([f, o]) => Lf.circle([b.lat, b.lng], { renderer: MV.renCalor, radius: R * f, stroke: false, fillColor: cor, fillOpacity: o, interactive: false }).addTo(MV.camadas.calor));
    }
  }
  if (!MP.circulos && !MP.atraso) return;
  // círculos: maiores primeiro; o que encostar num maior vira um ponto (o número aparece ao aproximar)
  const postos = []; const rotulos = [];
  const ordem = its.slice().sort((a, b) => valorF(b) - valorF(a));
  const topNomes = new Set(ordem.slice(0, z < 12.75 ? 14 : 28).map((b) => b.bairro));
  const maxNum = z < 12.75 ? 14 : z < 13.5 ? 30 : 999; let comNum = 0;
  for (const b of ordem) {
    const v = valorF(b); const tot = num(b.filiados) + num(b.ex);
    const r = 9 + Math.sqrt(Math.max(v, 1)) * (MP.filtro === 'todos' ? 0.25 : 0.32);
    const pt = MV.mapa.latLngToLayerPoint([b.lat, b.lng]);
    const bate = postos.some((q) => Math.hypot(q.x - pt.x, q.y - pt.y) < q.r + r + 16)
      || rotulos.some((q) => pt.x + r > q.x1 && pt.x - r < q.x2 && pt.y + r > q.y1 && pt.y - r < q.y2);
    const pequeno = bate || v < 40 || comNum >= maxNum;
    if (!pequeno) comNum++;
    let html; let tam;
    if (pequeno && z < 13 && !MP.atraso) continue; // longe: só os círculos com número (os pequenos entram na mancha)
    if (!MP.circulos) { html = ''; tam = 1; }
    else if (pequeno) { tam = 14; html = `<svg width="14" height="14" viewBox="0 0 14 14"><circle cx="7" cy="7" r="5.5" fill="#fff" stroke="${MP.filtro === 'todos' ? EX : cor}" stroke-width="3"/></svg>`; }
    else {
      tam = Math.ceil((r + 6) * 2);
      const C = 2 * Math.PI * r; const c0 = tam / 2;
      let aneis;
      if (MP.filtro === 'todos') {
        const fe = (C * num(b.filiados)) / (tot || 1);
        aneis = `<circle cx="${c0}" cy="${c0}" r="${r.toFixed(1)}" fill="none" stroke="${VERDE}" stroke-width="6" stroke-dasharray="${fe.toFixed(1)} ${C.toFixed(1)}" transform="rotate(-90 ${c0} ${c0})"/><circle cx="${c0}" cy="${c0}" r="${r.toFixed(1)}" fill="none" stroke="${EX}" stroke-width="6" stroke-dasharray="0 ${fe.toFixed(1)} ${(C - fe).toFixed(1)} ${C.toFixed(1)}" transform="rotate(-90 ${c0} ${c0})"/>`;
      } else aneis = `<circle cx="${c0}" cy="${c0}" r="${r.toFixed(1)}" fill="none" stroke="${cor}" stroke-width="6"/>`;
      html = `<svg width="${tam}" height="${tam}" viewBox="0 0 ${tam} ${tam}"><circle cx="${c0}" cy="${c0}" r="${(r + 5).toFixed(1)}" fill="#fff" fill-opacity=".96" stroke="rgba(15,61,46,.12)"/>${aneis}<text x="${c0}" y="${c0 + 4.5}" text-anchor="middle" font-size="${v < 1500 ? 11 : 12}" font-weight="700" fill="#14231B" font-family="-apple-system,Helvetica,Arial,sans-serif">${fmt(v)}</text></svg>`;
      postos.push({ x: pt.x, y: pt.y, r });
    }
    const atr = MP.atraso && num(b.atraso ?? b.em_atraso) ? `<span class="mp-atr">${fmt(b.atraso)}</span>` : '';
    // nome embaixo do círculo só se não encostar em outro círculo ou nome
    let nome = '';
    if (!pequeno && topNomes.has(b.bairro)) {
      const w = b.bairro.length * 6.4; const ry = pt.y + tam / 2 + 9;
      const caixa = { x1: pt.x - w / 2, x2: pt.x + w / 2, y1: ry - 7, y2: ry + 7 };
      const encosta = rotulos.some((q) => caixa.x1 < q.x2 && caixa.x2 > q.x1 && caixa.y1 < q.y2 && caixa.y2 > q.y1)
        || postos.some((q) => (q.x !== pt.x || q.y !== pt.y) && Math.max(caixa.x1, Math.min(q.x, caixa.x2)) - q.x <= q.r + 4 && Math.abs(Math.max(caixa.x1, Math.min(q.x, caixa.x2)) - q.x) < q.r + 4 && Math.abs(Math.max(caixa.y1, Math.min(q.y, caixa.y2)) - q.y) < q.r + 4);
      if (!encosta) { rotulos.push(caixa); nome = `<span class="mp-bnome" style="top:${tam + 1}px">${esc(b.bairro)}</span>`; }
    }
    const icone = Lf.divIcon({ className: 'mp-di', html: `<div class="mp-circ" style="width:${tam}px;height:${tam}px">${html}${atr}${nome}</div>`, iconSize: [tam, tam], iconAnchor: [tam / 2, tam / 2] });
    Lf.marker([b.lat, b.lng], { icon: icone, pane: 'mpMarcas', keyboard: true, riseOnHover: true, alt: b.bairro })
      .bindTooltip(tipBairro(b), { direction: 'top', className: 'mp-tip', opacity: 1, offset: [0, -tam / 2] })
      .on('click', () => abrirBairro(b.bairro))
      .addTo(MV.camadas.circulos);
  }
}
function tipBairro(b) {
  const tot = num(b.filiados) + num(b.ex);
  return `<div class="tt">${esc(b.bairro)}</div>
<div class="tl"><span><i class="dot" style="background:${VERDE}"></i>Filiados</span><b>${fmt(b.filiados)}</b></div>
<div class="tl"><span><i class="dot" style="background:${EX}"></i>Ex-filiados</span><b>${fmt(b.ex)}</b></div>
<div class="tl sep"><span>Residências mapeadas</span><b>${fmt(tot)}</b></div>
<div class="tl"><span>${ic('star', 'ic-cheio ic-ouro')} Ex-filiados elegíveis</span><b>${fmt(b.alvos)}</b></div>
${MP.atraso ? `<div class="tl"><span><i class="dot" style="background:${ATRASO}"></i>Filiados em atraso</span><b>${fmt(b.atraso)}</b></div>` : ''}
<div class="tnote">${fmt(b.filiados)} + ${fmt(b.ex)} = ${fmt(tot)} · toque para abrir o bairro</div>`;
}

function desenharRuas() {
  const Lf = window.L; if (!Lf || !MV.mapa || !MV.camadas.ruas) return;
  MV.camadas.ruas.clearLayers(); MV.camadas.marcas.clearLayers(); MV.camadas.contorno.clearLayers();
  const z = MV.mapa.getZoom();
  if (z < 14) return;
  const b = MV.mapa.getBounds().pad(0.2);
  let itens = [...MP.ruasR.entries()].filter(([k]) => k.startsWith(`${chaveU()}|`)).map(([, x]) => x)
    .filter((x) => x.lat != null && b.contains([x.lat, x.lng]));
  if (MP.bairro && MP.modo === 'bairro') {
    // contorno tracejado do bairro (envoltória das ruas dele)
    const doB = ruasDoBairro(MP.bairro);
    const pts = [];
    for (const x of doB) { const g = linhasDaRua(x.r); if (g) for (const l of g.linhas) for (const p of l) pts.push(p); }
    if (pts.length > 2) {
      const h = hull(pts);
      Lf.polygon(h, { renderer: MV.ren, color: ESCURO, opacity: 0.55, weight: 2, dashArray: '7 6', fillColor: '#FFFFFF', fillOpacity: 0.35, interactive: false }).addTo(MV.camadas.contorno);
      const topo = h.reduce((a, p) => (p[0] > a[0] ? p : a), h[0]);
      Lf.marker(topo, { pane: 'mpMarcas', interactive: false, icon: Lf.divIcon({ className: 'mp-di', html: `<span class="mp-brot">${esc(MP.bairro.toUpperCase())}</span>`, iconSize: [10, 10], iconAnchor: [5, 18] }) }).addTo(MV.camadas.contorno);
    }
  }
  const f = MP.filtro === 'todos' ? 'ex' : MP.filtro;
  const dens = new Map(itens.map((x) => { const g = linhasDaRua(x.r); return [x.r, g ? (valorF(x, f) / g.comp) * 100 : 0]; }));
  const qs = [...dens.values()].sort((a, b2) => a - b2);
  const q = [0.25, 0.5, 0.75].map((k) => qs[Math.floor(qs.length * k)] || 0);
  const esc4 = ESCALA[f];
  const cor = (v) => (v < q[0] ? esc4[0] : v < q[1] ? esc4[1] : v < q[2] ? esc4[2] : esc4[3]);
  const peso = z < 15 ? 5 : z < 16 ? 7 : z < 17 ? 10 : 14;
  for (const x of itens) {
    const g = linhasDaRua(x.r); if (!g) continue;
    const sel = x.r === MP.r;
    if (sel) Lf.polyline(g.linhas, { renderer: MV.ren, color: ESCURO, weight: peso + 6, opacity: 1, interactive: false, lineCap: 'round', lineJoin: 'round' }).addTo(MV.camadas.ruas);
    const linha = Lf.polyline(g.linhas, { renderer: MV.ren, color: cor(dens.get(x.r)), weight: sel ? peso + 1.5 : peso, opacity: MP.bairro && MP.modo === 'bairro' && normalizar(x.bairro) !== normalizar(MP.bairro) ? 0.45 : 1, lineCap: 'round', lineJoin: 'round', bubblingMouseEvents: false });
    linha.bindTooltip(() => tipRua(x), { sticky: true, direction: 'top', className: 'mp-tip', opacity: 1, offset: [0, -8] });
    linha.on('click', () => abrirRua(x.r));
    linha.addTo(MV.camadas.ruas);
    if ((x.situacao === 'concluida' || x.situacao === 'em_andamento' || x.situacao === 'reabrir') && !(sel && z >= 16)) {
      Lf.marker([x.lat, x.lng], { pane: 'mpMarcas', icon: Lf.divIcon({ className: 'mp-di', html: svgMarca(x.situacao === 'concluida' ? 'concluida' : 'em_andamento', 20), iconSize: [20, 20], iconAnchor: [10, 10] }), keyboard: false })
        .bindTooltip(() => tipRua(x), { direction: 'top', className: 'mp-tip', opacity: 1, offset: [0, -10] })
        .on('click', () => abrirRua(x.r)).addTo(MV.camadas.marcas);
    }
  }
}
function tipRua(x) {
  const op = ondeParouDe(x, MP.listas.get(listaKey({ tipo: 'r', valor: x.r })));
  const parou = [op.par && `par: ${fmt(op.par.ate)}`, op.imp && `ímpar: ${fmt(op.imp.ate)}`].filter(Boolean).join(' · ');
  const qq = quemQuando({ ...x, ultima_batida_em: null });
  const ult = x.ultima_batida_em ? `última visita em ${dataCurta(x.ultima_batida_em)}` : '';
  return `<div class="tt">${esc(x.rua)}</div><div class="ts">${esc(x.bairro || '')}${x.cep ? ` · CEP ${esc(cepBonito(x.cep))}` : ''}</div>
<div class="tl"><span><i class="dot" style="background:${VERDE}"></i>Filiados</span><b>${fmt(x.filiados)}</b></div>
<div class="tl"><span><i class="dot" style="background:${EX}"></i>Ex-filiados</span><b>${fmt(x.ex)}</b></div>
<div class="tl"><span>${ic('star', 'ic-cheio ic-ouro')} Ex-filiados elegíveis</span><b>${fmt(x.alvos)}</b></div>
${MP.atraso && num(x.atraso ?? x.em_atraso) ? `<div class="tl"><span><i class="dot" style="background:${ATRASO}"></i>Filiados em atraso</span><b>${fmt(x.atraso)}</b></div>` : ''}
<div class="tl sep"><span>${tagSit(x.situacao)}</span><b>${fmt(x.alvos_batidos)} de ${fmt(x.alvos)} visitados</b></div>
<div class="bar" style="margin:6px 0 4px"><i style="width:${num(x.alvos) ? Math.round((100 * num(x.alvos_batidos)) / num(x.alvos)) : 0}%;background:${ESCURO}"></i></div>
${parou || qq || ult ? `<div class="tnote">${[parou && `Última numeração visitada (${parou})`, qq, ult].filter(Boolean).map(esc).join(' · ')}</div>` : '<div class="tnote">toque para ver as residências</div>'}`;
}

function casasNoMapa() {
  // as casas da rua escolhida, ou da lista aberta (bairro), quando aproxima
  if (MP.r != null && MP.modo !== 'bairro' && MP.modo !== 'cidade') return MP.listas.get(listaKey({ tipo: 'r', valor: MP.r }));
  if (MP.modo === 'lista' || MP.modo === 'ficha') return listaAtual();
  return null;
}
function desenharCasas() {
  const Lf = window.L; if (!Lf || !MV.mapa || !MV.camadas.casas) return;
  MV.camadas.casas.clearLayers(); MV.camadas.parou.clearLayers();
  const lista = casasNoMapa();
  if (!lista) return;
  const z = MV.mapa.getZoom();
  if (z < 14.5) return;
  const ret = new Set((lista.retornos || []).map((t) => String(t.numero)));
  const icones = z >= 16.5 && lista.itens.length <= 700;
  const ordem = { nv: 0, filiado: 1, alvo: 2 };
  const itens = lista.itens.filter((p) => p._ll).sort((a, b) => ordem[cat(a)] - ordem[cat(b)]);
  for (const p of itens) {
    const c = cat(p); const bat = !!(p.ultima_batida && p.ultima_batida.resultado);
    const ok = passaTopo(p);
    const atr = MP.atraso && p.st === 'filiado' && p.atraso;
    let mk;
    if (icones) {
      const t = c === 'alvo' ? 20 : 16;
      mk = Lf.marker(p._ll, { pane: 'mpCasas', opacity: ok ? 1 : 0.22, keyboard: true, alt: `nº ${p.num}`, icon: Lf.divIcon({ className: 'mp-di', html: svgCasa(c, bat, t, atr), iconSize: [t, t], iconAnchor: [t / 2, t / 2] }), zIndexOffset: ordem[c] * 100 });
    } else {
      const fill = c === 'alvo' ? OURO : c === 'filiado' ? VERDE : CINZA;
      mk = Lf.circleMarker(p._ll, { renderer: MV.ren, radius: c === 'alvo' ? 5 : 4, color: atr ? ATRASO : c === 'alvo' && bat ? ESCURO : '#fff', weight: atr || (c === 'alvo' && bat) ? 2.5 : 1.3, fillColor: fill, fillOpacity: ok ? 1 : 0.2, opacity: ok ? 1 : 0.25 });
    }
    // 14.11 item 4: passar o dedo/mouse = só números; o nome só no toque (popup)
    const sit = bat ? `${resultadoTxt(p.ultima_batida.resultado)} · ${dataCurta(p.ultima_batida.em)}` : c === 'alvo' ? 'ainda não visitada' : '';
    mk.bindTooltip(`<b>nº ${esc(p.num || 's/n')}</b> · ${c === 'alvo' ? 'ex-filiado elegível' : c === 'filiado' ? `filiado${atr ? ' em atraso' : ''}` : 'não elegível'}${sit ? ` · ${esc(sit)}` : ''}`, { direction: 'top', className: 'mp-tip mp-tip-p', opacity: 1, offset: [0, -8] });
    mk.bindPopup(() => popCasa(p), { className: 'mp-pop', maxWidth: 280, minWidth: 230, autoPanPadding: [20, 20] });
    mk.on('popupopen', (e) => {
      const el = e.popup.getElement();
      el && el.querySelector('[data-pop-ficha]') && el.querySelector('[data-pop-ficha]').addEventListener('click', (ev) => { ev.preventDefault(); MV.mapa.closePopup(); abrirFicha(p.m); });
    });
    mk.addTo(MV.camadas.casas);
  }
  // onde parou: a última casa batida de cada lado (só na rua escolhida)
  if (MP.r != null && z >= 15.5) {
    for (const par of [true, false]) {
      const bat = lista.itens.filter((p) => p._ll && p.ultima_batida && p.ultima_batida.resultado && (numCasa(p) % 2 === 0) === par);
      if (!bat.length) continue;
      const p = bat.reduce((a, q) => (numCasa(q) > numCasa(a) ? q : a), bat[0]);
      const n = p._n || [0, 0]; const ky = 110574; const kx = 111320 * Math.cos((p._ll[0] * Math.PI) / 180);
      const d = z >= 17 ? 45 : 70;
      const fim = [p._ll[0] + (n[0] * d) / ky, p._ll[1] + (n[1] * d) / kx];
      Lf.polyline([p._ll, fim], { renderer: MV.ren, color: ESCURO, weight: 2, dashArray: '3 3', interactive: false }).addTo(MV.camadas.parou);
      Lf.marker(fim, { pane: 'mpMarcas', interactive: false, icon: Lf.divIcon({ className: 'mp-di', html: `<span class="mp-parou">última visitada: ${esc(fmt(numCasa(p)))} (${par ? 'par' : 'ímpar'})</span>`, iconSize: [10, 10], iconAnchor: [5, 5] }) }).addTo(MV.camadas.parou);
    }
  }
}
function popCasa(p) {
  const c = cat(p); const bat = p.ultima_batida && p.ultima_batida.resultado;
  const tag = c === 'alvo' ? `<span class="tag t-o">${ic('star', 'ic-cheio')} ex-filiado elegível</span>` : c === 'filiado' ? '<span class="tag t-g">filiado</span>' : '<span class="tag t-n">não elegível</span>';
  const linha2 = p.st === 'filiado' ? `${esc(p.m)} · filiado desde ${esc(dataCurta(p.fil))}/${esc(String(p.fil || '').slice(0, 4))}` : `${esc(p.m)} · ex-filiado desde ${esc(String(p.des || '').slice(5, 7))}/${esc(String(p.des || '').slice(0, 4))}`;
  const linha3 = p.st === 'filiado' ? `${p.meses ? `${fmt(p.meses)} meses filiado` : ''}${p.dep != null && p.dep !== '' ? ` · ${fmt(p.dep)} dependentes` : ''}${MP.atraso && p.atraso ? ' · mensalidade em atraso' : ''}`
    : `Motivo: ${esc(p.mot || '—')}${p.meses ? ` · ${fmt(p.meses)} meses ativo` : ''}${p.dep != null && p.dep !== '' ? ` · ${fmt(p.dep)} dependentes` : ''}`;
  return `<div class="mp-popc"><div class="row" style="justify-content:space-between"><div class="tt">nº ${esc(p.num || 's/n')}</div>${tag}</div>
<div style="font-weight:700;font-size:13.5px;margin-top:4px">${esc(p.n || '')}</div><div class="ts">${linha2}</div><div class="ts">${linha3}</div>
${c === 'nv' && p.fora ? `<div class="ts">Não elegível: ${esc(p.fora)}</div>` : ''}
<div class="tl sep"><span>${bat ? esc(`${(RESULTADOS_PORTA[p.ultima_batida.resultado] || [''])[0]} · ${dataCurta(p.ultima_batida.em)}`) : c === 'alvo' ? 'Ainda não visitada' : ''}</span><a href="#" data-pop-ficha style="color:#2E8B57;font-weight:700">Abrir ficha ›</a></div></div>`;
}
function desenharSelecao() {
  const Lf = window.L; if (!Lf || !MV.mapa || !MV.camadas.sel) return;
  MV.camadas.sel.clearLayers();
  if (MP.modo !== 'ficha' || !MP.m) return;
  const lista = listaAtual() || casasNoMapa();
  const p = (lista && lista.itens.find((q) => q.m === MP.m)) || (MP.fichas.get(MP.m) || {}).porta;
  if (!p) return;
  if (!p._ll) posicionarCasa(p);
  if (!p._ll) return;
  Lf.circleMarker(p._ll, { renderer: MV.ren, radius: 16, color: ESCURO, weight: 2.5, fill: true, fillColor: OURO, fillOpacity: 0.25, interactive: false }).addTo(MV.camadas.sel);
  const nome = String(p.n || '').split(' ')[0];
  Lf.marker(p._ll, { pane: 'mpMarcas', interactive: false, icon: Lf.divIcon({ className: 'mp-di', html: `<span class="mp-pin">nº ${esc(fmt(numCasa(p) || p.num))} · ${esc(nome)}</span>`, iconSize: [10, 10], iconAnchor: [5, 44] }) }).addTo(MV.camadas.sel);
}

// ---------- enquadrar ----------
function enquadrarUnidade() {
  if (!MV.mapa) return;
  const its = bairrosAtuais().filter((b) => b.lat != null);
  if (!its.length) { const lim = limitesDaRegiao(unidadeDaRegiao()); if (lim.length) MV.mapa.fitBounds(lim, { padding: [20, 20] }); return; }
  MV.mapa.fitBounds(its.map((b) => [b.lat, b.lng]), { padding: [30, 30], maxZoom: 13 });
}
function enquadrarBairro(nome) {
  if (!MV.mapa) return;
  const ruas = ruasDoBairro(nome);
  if (ruas.length) MV.mapa.fitBounds(ruas.map((x) => [x.lat, x.lng]), { padding: [40, 40], maxZoom: 16 });
  else { const b = bairroItem(nome); if (b && b.lat != null) MV.mapa.setView([b.lat, b.lng], 15); }
}
function enquadrarRua(r, { perto = false } = {}) {
  if (!MV.mapa) return;
  // com um zoom animado em curso o Leaflet ignora o pedido: enquadra quando ele terminar
  if (MV.mapa._animatingZoom) { MV.mapa.once('zoomend', () => { if (MP.r === Number(r)) enquadrarRua(r, { perto }); }); return; }
  const g = linhasDaRua(Number(r));
  const pts = g ? g.linhas.flat() : [];
  if (!pts.length) { const x = ruaR(r); if (x) MV.mapa.setView([x.lat, x.lng], 17); return; }
  if (perto) {
    const x = ruaR(r);
    const c = x && x.lat != null ? [x.lat, x.lng] : pts[Math.floor(pts.length / 2)];
    MV.mapa.setView(c, 17);
  } else MV.mapa.fitBounds(pts, { padding: [40, 40], maxZoom: 17 });
}

// ---------- navegação ----------
async function abrirBairro(nome, { enquadrar = true } = {}) {
  Object.assign(MP, { modo: 'bairro', bairro: nome, r: null, m: null, listaDe: null });
  atualizarMapeamento();
  const b = bairroItem(nome);
  if (b && b.lat != null) {
    const d = 0.025;
    await carregarRuasBbox([b.lat - d, b.lng - d, b.lat + d, b.lng + d].map((v) => +v.toFixed(4)), 'ruas-bairro');
  }
  if (enquadrar) enquadrarBairro(nome);
  desenharTudo(); atualizarMapeamento();
}
async function abrirRua(r, { modo = 'rua', enquadrar = true } = {}) {
  const x = ruaR(r);
  Object.assign(MP, { modo, r: Number(r), m: null, bairro: (x && x.bairro) || MP.bairro });
  if (modo === 'lista') { MP.listaDe = { tipo: 'r', valor: Number(r) }; MP.listaQ = ''; MP.listaBairro = ''; MP.listaLimite = 40; MP.listaAberta = true; }
  atualizarMapeamento();
  if (enquadrar) enquadrarRua(r);
  desenharTudo();
  await Promise.all([carregarLista({ tipo: 'r', valor: Number(r) }), enriquecerRua(Number(r))]);
  desenharTudo(); atualizarMapeamento();
}
/** Onde parou, quem bateu e retornos da rua (rua_progresso, 14.10). Falhou: fica o que já tem, sem aviso. */
async function enriquecerRua(r) {
  const resp = await CTX.api('rua_progresso', comUnidade({ r }));
  const p = resp && resp.ok && (resp.ruas || [])[0];
  const x = ruaR(r);
  if (!p || !x) return;
  for (const k of ['lado_par', 'lado_impar', 'por', 'retornos', 'situacao', 'alvos_batidos', 'ultima_batida_em']) if (p[k] !== undefined) x[k] = p[k];
}
async function abrirListaBairro(nome) {
  Object.assign(MP, { modo: 'lista', bairro: nome, r: null, m: null, listaDe: { tipo: 'bairro', valor: nome }, listaQ: '', listaBairro: '', listaLimite: 40, listaAberta: true });
  atualizarMapeamento();
  await carregarLista(MP.listaDe);
  desenharTudo(); atualizarMapeamento();
}
async function abrirFicha(m) {
  if (!MP.listaDe && MP.r != null) MP.listaDe = { tipo: 'r', valor: MP.r };
  Object.assign(MP, { modo: 'ficha', m });
  atualizarMapeamento();
  await carregarFicha(m);
  desenharSelecao(); atualizarMapeamento();
  const painel = document.getElementById('mp-painel'); if (painel && window.innerWidth <= 900) painel.scrollIntoView({ behavior: 'smooth', block: 'start' });
}
function verNoMapa() {
  const lista = listaAtual();
  const p = (lista && lista.itens.find((q) => q.m === MP.m)) || (MP.fichas.get(MP.m) || {}).porta;
  if (!p || !MV.mapa) return;
  if (!p._ll) posicionarCasa(p);
  if (p._ll) MV.mapa.setView(p._ll, 18);
  desenharTudo();
  if (window.innerWidth <= 900) MV.el.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

/** Filtro do item 7 mudou: pede a lista de novo ao servidor (cada combinação fica na memória). */
async function recarregarLista() {
  atualizarMapeamento();
  if (!MP.listaDe) return;
  await carregarLista(MP.listaDe);
  desenharCasas(); desenharSelecao(); atualizarMapeamento();
}

// ---------- busca ----------
let timerBusca = null;
function aoDigitarBusca(v) {
  MP.busca = v;
  clearTimeout(timerBusca);
  const t = normalizar(v);
  if (t.replace(/\s/g, '').length < 3) { MP.sug = null; MP.sugAberta = false; mostrarSug(); return; }
  MP.sug = { carregando: true }; MP.sugAberta = true; mostrarSug();
  timerBusca = setTimeout(async () => {
    const pedido = ++MP.sugPedido;
    const r = await CTX.api('lider_portas_busca', comUnidade({ texto: v }));
    if (pedido !== MP.sugPedido) return;
    if (!r || !r.ok) MP.sug = { erro: CTX.textoErro(r) };
    else { MP.sug = { ruas: r.ruas || [], bairros: r.bairros || [] }; guardarRuas(r.ruas); }
    mostrarSug();
  }, 300);
}
function mostrarSug() {
  const el = document.getElementById('mp-sug');
  if (!el) return;
  el.hidden = !MP.sugAberta; el.innerHTML = htmlSugestoes();
}
function fecharSug() { MP.sugAberta = false; mostrarSug(); }

// ---------- Mandar para… (14.11 item 6) e Excel (item 9) ----------
function mandarPara(rs, m = '') {
  const ruas = rs.map((r) => ruaR(r) || { r, rua: `Rua ${r}` });
  const jaBateu = new Set(m && MP.fichas.get(m) ? MP.fichas.get(m).batidas.map((b) => b.vendedor) : []);
  const vs = CTX.vendedores().filter((v) => v.ativo !== false);
  if (!vs.length) { CTX.toast('Abra o painel Hoje uma vez para carregar a equipe.'); return; }
  const dia = proximoDiaUtil();
  const listaRuas = ruas.slice(0, 6).map((x) => `${esc(x.rua)}${x.alvos != null ? ` · ${fmt(num(x.alvos) - num(x.alvos_batidos))} ex-filiados elegíveis pendentes de visita` : ''}`).join('<br>') + (ruas.length > 6 ? `<br>e mais ${ruas.length - 6} ruas` : '');
  const html = `<div class="sub" style="margin:4px 0 10px">A rua entra na aba <b>Ruas do dia</b> do vendedor, com o contador, o mapa e a lista das residências. Não ocupa a carteira: só gera lead o atendimento realizado.</div>
<div class="lbl">Para quem</div><div class="mp-vends">${vs.map((v, i) => `<label class="mv"><input type="radio" name="mp-v" value="${esc(v.chave)}">${avatar(String(v.nome).replace(/\s*\(.*\)\s*$/, ''), i, ';margin:0')}<span style="flex:1;min-width:0"><b>${esc(v.nome)}</b><span class="s" style="display:block">${v.carteira_ativa != null ? `${fmt(v.carteira_ativa)}/${fmt(v.teto || 30)} na carteira` : esc(v.chave)}${jaBateu.has(v.chave) ? ' · já visitou esta residência' : ''}</span></span></label>`).join('')}</div>
<label class="lbl" for="mp-dia" style="display:block;margin-top:12px">Dia</label><div class="campo claro"><input type="date" id="mp-dia" value="${dia}" min="${hoje()}"></div>
<div class="lbl" style="margin-top:12px">${ruas.length === 1 ? 'Rua' : `${ruas.length} ruas`}</div><div class="note" style="margin:0">${listaRuas}</div>`;
  CTX.janela({
    titulo: ruas.length === 1 ? 'Atribuir a rua a…' : `Atribuir ${ruas.length} ruas a…`, html, botao: 'Atribuir',
    validar(raiz) {
      const v = raiz.querySelector('input[name="mp-v"]:checked');
      if (!v) return { erro: 'Escolha o vendedor.' };
      const d = raiz.querySelector('#mp-dia').value;
      if (!/^\d{4}-\d\d-\d\d$/.test(d)) return { erro: 'Escolha o dia.' };
      if (d < hoje()) return { erro: 'O dia já passou.' };
      const dd = new Date(`${d}T12:00:00`);
      if (dd.getDay() === 0 || dd.getDay() === 6) return { erro: 'Sábado e domingo não têm expediente.' };
      const nome = (vs.find((x) => x.chave === v.value) || {}).nome || v.value;
      return { dados: { vendedor: v.value, data: d, rs: rs.map(Number) }, resumo: `Atribuir ${ruas.length === 1 ? `a ${esc(ruas[0].rua)}` : `${ruas.length} ruas`} a <b>${esc(nome)}</b> em ${d.slice(8, 10)}/${d.slice(5, 7)}? Entra nas Ruas do dia do vendedor, sem ocupar a carteira.` };
    },
    executar: (dados) => CTX.api('lider_ruas_do_dia', comUnidade(dados)),
    sucesso: (r) => { const n = (r.ruas || r.ruas_do_dia || []).length; const nome = (vs.find((x) => x.chave === r.vendedor) || {}).nome || r.vendedor || ''; return `Ruas do dia de ${nome}: ${n} ${n === 1 ? 'rua' : 'ruas'}`; },
  });
}
/** 14.10: o servidor manda colunas + linhas e o app monta o arquivo. Por garantia, coluna de CPF, telefone, e-mail ou
 *  nascimento nunca entra (14.11 item 9), mesmo que um dia venha. Exportado para o teste. */
export const COLUNA_PROIBIDA = /cpf|telefone|celular|e-?mail|nascimento/i;
export function planilhaExcel(resp) {
  const cols = Array.isArray(resp.colunas) ? resp.colunas.map(String) : [];
  const fica = cols.map((c, i) => (COLUNA_PROIBIDA.test(c) ? -1 : i)).filter((i) => i >= 0);
  return [fica.map((i) => cols[i]), ...(resp.linhas || []).map((l) => fica.map((i) => (l[i] == null ? '' : l[i])))];
}
function excel() {
  const lista = listaAtual(); if (!lista) return;
  const ld = MP.listaDe;
  const titulo = ld.tipo === 'r' ? (ruaR(ld.valor) || {}).rua || 'rua' : ld.valor;
  const qtd = lista.itens.filter((p) => passaTopo(p)).length;
  const filtrosTxt = [FILTROS.find(([k]) => k === MP.filtro)[1], temFiltros() ? 'com os filtros de "Mais filtros"' : ''].filter(Boolean).join(' · ');
  CTX.janela({
    titulo: 'Baixar a lista em Excel', botao: 'Baixar',
    html: `<div class="sub" style="margin-top:4px">${fmt(qtd)} nomes de <b>${esc(titulo)}</b> (${esc(filtrosTxt)}).</div><div class="note">Contém matrícula, nome, situação, endereço, desfiliação e última visita. <b>Sem CPF, sem telefone, sem e-mail e sem nascimento.</b> Fica registrado quem baixou.${MP.listaQ || MP.listaBairro ? '<br>A busca por nome e o bairro escolhido na lista não entram no Excel.' : ''}</div>`,
    validar: () => ({ dados: {}, resumo: `Baixar ${fmt(qtd)} nomes em Excel (sem CPF e sem telefone)? Fica registrado.` }),
    async executar() {
      const dados = { filtros: { tipo: MP.filtro, ...filtrosServidor() } };
      if (ld.tipo === 'r') dados.r = Number(ld.valor); else dados.bairro = ld.valor;
      const r = await CTX.api('lider_portas_excel', comUnidade(dados));
      if (!r || !r.ok) return r;
      const base = String(r.arquivo || `mapeamento-${normalizar(titulo).replace(/\s+/g, '-').slice(0, 40)}-${hoje()}.xlsx`).replace(/\.xlsx$/i, '');
      baixarArquivo(gerarXlsx(planilhaExcel(r), String(titulo).slice(0, 31)), `${base}-v${VERSAO}.xlsx`);
      return r;
    },
    sucesso: (r) => `Excel baixado: ${fmt(r.total != null ? r.total : (r.linhas || []).length)} nomes${r.cortado ? ' (cortado em 20.000)' : ''}`,
  });
}

// ---------- v0.7 (15.3): ruas sugeridas pela análise noturna ----------
const CORES_SUG = ['#5E8FB8', '#C08552', '#8C78B5', '#4F9B7A', '#B3797F'];
const diaIso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
/** Dia das sugestões: hoje (dia útil, antes das 19h); depois das 19h ou no fim de semana, o próximo dia útil. */
export function diaSugestoes(agora = new Date()) {
  const d = new Date(agora);
  if (d.getHours() >= 19) d.setDate(d.getDate() + 1);
  while (d.getDay() === 0 || d.getDay() === 6) d.setDate(d.getDate() + 1);
  return diaIso(d);
}
/** "hoje, 17/12" · "amanhã, 18/12" · "segunda-feira, 21/12" */
export function rotuloDia(dia, agora = new Date()) {
  const d = new Date(`${dia}T12:00:00`);
  const dm = `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`;
  const am = new Date(agora); am.setDate(am.getDate() + 1);
  if (dia === diaIso(agora)) return `hoje, ${dm}`;
  if (dia === diaIso(am)) return `amanhã, ${dm}`;
  return `${d.toLocaleDateString('pt-BR', { weekday: 'long' })}, ${dm}`;
}
const nomeV = (n) => String(n || '').replace(/\s*\(.*\)\s*$/, '');
const pendentesV = (v) => v.ruas.reduce((a, x) => a + num(x.alvos_faltam), 0);
async function carregarSugestoes(forcar = false) {
  if (ehGestao() && !MP.unidade) return null; // gestão escolhe a unidade antes
  const dia = diaSugestoes();
  if (!forcar && SR.resp && SR.dia === dia && SR.chaveU === chaveU()) return SR.resp;
  const ku = chaveU();
  const dados = comUnidade({ dia });
  SR.carregando = true; SR.erro = '';
  // 17.2: sem sugestões na tela, as guardadas aparecem na hora
  if (!(SR.resp && SR.dia === dia && SR.chaveU === ku) && CTX.lerGuardado) {
    const g = await CTX.lerGuardado('lider_sugestoes', dados);
    if (g && ku === chaveU()) { SR.resp = g.resp; SR.dia = dia; SR.chaveU = ku; atualizarMapeamento(); desenharSugestoes(); }
  }
  const r = await CTX.api('lider_sugestoes', forcar ? { ...dados, fresco: true } : dados);
  SR.carregando = false;
  if (ku !== chaveU()) { atualizarMapeamento(); return SR.resp; } // trocou a unidade no meio
  if (!r || !r.ok) {
    if (!(SR.resp && r && r.erro && r.erro.codigo === 'sem_rede')) { SR.erro = CTX.textoErro(r); SR.resp = null; }
  } else { SR.resp = r; SR.dia = dia; SR.chaveU = ku; }
  atualizarMapeamento(); desenharSugestoes();
  if (MP.modo === 'sugestoes') enquadrarSugestoes(); // as ruas chegaram depois do enquadramento da abertura
  return SR.resp;
}
const vendSug = () => ((SR.resp && SR.resp.vendedores) || []).filter((v) => Array.isArray(v.ruas) && v.ruas.length);
const seloOrigem = (o) => (o === 'regra' ? '<span class="sr-selo sr-regra">Sugestão automática por regra</span>' : '<span class="sr-selo sr-analise">Análise</span>');
/** Cartão de entrada no painel da unidade (compacto). */
export function cartaoSugestoes() {
  if (ehGestao() && !MP.unidade) return '';
  const vs = vendSug();
  if (SR.carregando && !SR.resp) return '<div class="card sr-entrada"><div class="k">Ruas sugeridas</div><div class="s">Carregando…</div></div>';
  if (!vs.length) return '';
  const nRuas = vs.reduce((a, v) => a + v.ruas.length, 0);
  const aceitas = vs.reduce((a, v) => a + v.ruas.filter((x) => x.aceita).length, 0);
  return `<button type="button" class="card sr-entrada" data-mp="sr-abrir"><span class="sr-ent-ic" aria-hidden="true">${ic('route')}</span><span style="flex:1;min-width:0;text-align:left"><span class="k" style="display:block">Ruas sugeridas para ${esc(rotuloDia(SR.dia))}</span>
<b class="sr-ent-n">${pl0(nRuas, 'rua', 'ruas')} · ${pl0(vs.length, 'vendedor', 'vendedores')}</b><span class="s" style="display:block">${aceitas ? `${fmt(aceitas)} ${aceitas === 1 ? 'aceita' : 'aceitas'} · ` : ''}${SR.resp.origem === 'regra' ? 'Sugestão automática por regra' : 'Análise'}</span></span>${ic('chevron-right')}</button>`;
}
const pl0 = (n, um, muitos) => `${fmt(n)} ${num(n) === 1 ? um : muitos}`;
/** HTML do painel de sugestões (exportado para o teste). */
export function htmlSugestoesRuas(resp, { ajustar = new Set(), marcadas = new Map(), dia = resp && resp.dia } = {}) {
  const vs = ((resp && resp.vendedores) || []).filter((v) => Array.isArray(v.ruas) && v.ruas.length);
  if (!vs.length) return '<div class="card vazio">Nenhuma rua sugerida para este dia.</div>';
  const nRuas = vs.reduce((a, v) => a + v.ruas.length, 0);
  const porV = vs.map(pendentesV); const tot = porV.reduce((a, b) => a + b, 0);
  const faltaAceitar = vs.some((v) => v.ruas.some((x) => !x.aceita));
  const obs = (resp.observacoes_lider || []).filter(Boolean);
  const topo = `<div class="card sr-topo"><div class="row" style="justify-content:space-between;align-items:flex-start;gap:8px"><div><div class="k">Ruas sugeridas para ${esc(rotuloDia(dia))}</div>
<div class="n2" style="margin-top:2px">${pl0(nRuas, 'rua', 'ruas')} · ${pl0(vs.length, 'vendedor', 'vendedores')}</div></div>${seloOrigem(resp.origem)}</div>
<div class="s" style="margin-top:6px">Ex-filiados elegíveis pendentes de visita: ${porV.map(fmt).join(' + ')} = <b>${fmt(tot)}</b></div>
${faltaAceitar ? `<button type="button" class="btn b-dark" style="margin-top:12px;width:100%" data-mp="sr-aceitar-todas">${ic('check')} Aceitar todas</button>` : `<div class="sr-ok">${ic('circle-check')} Todas aceitas · já estão nas Ruas do dia</div>`}</div>
${obs.length ? `<div class="sr-obs"><div class="lbl" style="margin:0 0 4px">Observações para o líder</div>${obs.map((o) => `<p>${esc(o)}</p>`).join('')}</div>` : ''}`;
  const cards = vs.map((v, i) => {
    const cor = CORES_SUG[i % CORES_SUG.length];
    const aj = ajustar.has(v.chave);
    const marc = marcadas.get(v.chave) || new Set();
    const todasAceitas = v.ruas.every((x) => x.aceita);
    const linhas = v.ruas.slice().sort((a, b) => num(a.ordem) - num(b.ordem)).map((x) => {
      const on = marc.has(Number(x.r));
      const chk = aj && !x.aceita ? `<button type="button" class="sr-chk${on ? ' on' : ''}" data-mp="sr-marcar" data-chave="${esc(v.chave)}" data-r="${esc(x.r)}" aria-pressed="${on}" aria-label="${on ? 'Desmarcar' : 'Marcar'} ${esc(x.rua)}">${on ? ic('check') : ''}</button>` : '';
      return `<li class="${x.aceita ? 'aceita' : ''}">${chk}<span class="sr-n" style="background:${cor}">${esc(x.ordem)}</span><span style="flex:1;min-width:0"><b>${esc(x.rua)}</b><span class="s" style="display:block">${esc(x.bairro || '')}${x.alvos_faltam != null ? ` · ${pl0(x.alvos_faltam, 'elegível pendente', 'elegíveis pendentes')}` : ''}</span>${x.aceita ? '<span class="sr-tag sr-tag-ok">Aceita</span>' : x.atribuida ? '<span class="sr-tag">Já atribuída</span>' : ''}<span class="sr-mot">${esc(x.motivo || '')}</span></span></li>`;
    }).join('');
    const acoes = todasAceitas ? `<div class="sr-ok">${ic('circle-check')} Aceitas · nas Ruas do dia de ${esc(nomeV(v.nome))}</div>`
      : aj ? `<div class="row" style="gap:8px;margin-top:10px"><button type="button" class="btn b-dark flex1" data-mp="sr-aceitar" data-chave="${esc(v.chave)}" ${marc.size ? '' : 'disabled'}>${ic('check')} Aceitar as marcadas (${fmt(marc.size)})</button><button type="button" class="btn b-out" data-mp="sr-ajustar" data-chave="${esc(v.chave)}">Cancelar</button></div>`
        : `<div class="row" style="gap:8px;margin-top:10px"><button type="button" class="btn b-out flex1" data-mp="sr-aceitar" data-chave="${esc(v.chave)}">${ic('check')} Aceitar deste vendedor</button><button type="button" class="btn b-out" data-mp="sr-ajustar" data-chave="${esc(v.chave)}">${ic('adjustments-horizontal')} Ajustar</button></div>`;
    return `<div class="card sr-v"><div class="row" style="gap:10px"><span class="sr-cor" style="background:${cor}" aria-hidden="true"></span>${avatar(nomeV(v.nome), i, ';margin:0')}<span style="flex:1;min-width:0"><b>${esc(nomeV(v.nome))}</b><span class="s" style="display:block">${pl0(v.ruas.length, 'rua', 'ruas')} · ${pl0(pendentesV(v), 'ex-filiado elegível pendente', 'ex-filiados elegíveis pendentes')}</span></span></div>
${aj ? '<div class="s" style="margin:8px 0 0">Marque as ruas que entram. As demais continuam disponíveis para atribuir pelo mapa.</div>' : ''}<ol class="sr-ruas">${linhas}</ol>${acoes}</div>`;
  }).join('');
  return `${topo}${cards}`;
}
function painelSugestoes() {
  const voltar = `<button type="button" class="mp-link sr-voltar" data-mp="sr-fechar">${ic('chevron-left')} Mapa da unidade</button>`;
  if (SR.carregando && !SR.resp) return voltar + carregandoCard('Carregando as sugestões…');
  if (SR.erro) return `${voltar}<div class="banner" style="background:#FDE3DF;color:#7E2214;margin:0"><b>${esc(SR.erro)}</b><div style="margin-top:8px"><button type="button" class="btn b-dark" data-mp="sr-recarregar">${ic('refresh')} Tentar novamente</button></div></div>`;
  return `${voltar}<div class="grid mp-cards">${htmlSugestoesRuas(SR.resp, { ajustar: SR.ajustar, marcadas: SR.marcadas, dia: SR.dia })}</div>`;
}
function desenharSugestoes() {
  const Lf = window.L; if (!Lf || !MV.mapa || !MV.camadas.sugr) return;
  MV.camadas.sugr.clearLayers();
  if (MP.modo !== 'sugestoes') return;
  vendSug().forEach((v, i) => {
    const cor = CORES_SUG[i % CORES_SUG.length];
    for (const x of v.ruas) {
      const g = linhasDaRua(Number(x.r)); if (!g || !g.linhas.length) continue;
      Lf.polyline(g.linhas, { renderer: MV.ren, color: '#FFFFFF', weight: 10, opacity: 0.9, interactive: false, lineCap: 'round' }).addTo(MV.camadas.sugr);
      Lf.polyline(g.linhas, { renderer: MV.ren, color: cor, weight: 6, opacity: x.aceita ? 0.55 : 0.95, lineCap: 'round' }).bindTooltip(`${nomeV(v.nome)} · ${x.ordem}. ${x.rua}`, { sticky: true, direction: 'top' }).addTo(MV.camadas.sugr);
      const p0 = g.linhas[0][Math.floor(g.linhas[0].length / 2)];
      Lf.marker(p0, { pane: 'mpMarcas', interactive: false, icon: Lf.divIcon({ className: 'mp-di', html: `<span class="sr-pino" style="background:${cor}">${esc(x.ordem)}</span>`, iconSize: [22, 22], iconAnchor: [11, 11] }) }).addTo(MV.camadas.sugr);
    }
  });
}
function enquadrarSugestoes() {
  if (!MV.mapa) return;
  const pts = vendSug().flatMap((v) => v.ruas.flatMap((x) => { const g = linhasDaRua(Number(x.r)); return g ? g.linhas.flat() : []; }));
  if (!pts.length) return;
  // um zoom animado da abertura (enquadrarUnidade) ainda em curso desfaria este enquadramento no fim da animação
  if (MV.mapa._animatingZoom) { MV.mapa.once('zoomend', () => { if (MP.modo === 'sugestoes') enquadrarSugestoes(); }); return; }
  MV.mapa.stop();
  MV.mapa.fitBounds(pts, { padding: [40, 40], maxZoom: 16, animate: false });
}
/** Aceita as ruas de uma lista [{chave, rs}] (uma chamada por vendedor), depois recarrega as sugestões. */
function aceitarSugestoes(itens, titulo, { todas = false } = {}) {
  const vs = vendSug();
  const linhas = itens.map((it) => { const v = vs.find((x) => x.chave === it.chave); return `${esc(nomeV(v ? v.nome : it.chave))}: ${pl0(it.rs.length, 'rua', 'ruas')}`; });
  const nRuas = itens.reduce((a, it) => a + it.rs.length, 0);
  CTX.janela({
    titulo, botao: 'Aceitar',
    html: `<div class="sub" style="margin:4px 0 10px">As ruas aceitas entram nas <b>Ruas do dia</b> de cada vendedor em ${esc(rotuloDia(SR.dia))}, na ordem sugerida. Não ocupam a carteira.</div><div class="note" style="margin:0">${linhas.join('<br>')}</div>`,
    validar: () => ({ dados: itens, resumo: `Aceitar ${pl0(nRuas, 'rua', 'ruas')} para ${esc(rotuloDia(SR.dia))}? ${linhas.join(' · ')}` }),
    async executar(lista) {
      let ultimo = null;
      if (todas) { // 15.7: sem chave = aceita todas as do dia de uma vez
        const r = await CTX.api('lider_sugestoes_aceitar', comUnidade({ dia: SR.dia }));
        if (!r || !r.ok) return r;
        SR.ajustar.clear(); SR.marcadas.clear();
        await carregarSugestoes(true);
        return r;
      }
      for (const it of lista) {
        const r = await CTX.api('lider_sugestoes_aceitar', comUnidade({ dia: SR.dia, chave: it.chave, rs: it.rs }));
        if (!r || !r.ok) return r;
        ultimo = r; SR.ajustar.delete(it.chave); SR.marcadas.delete(it.chave);
      }
      await carregarSugestoes(true);
      return { ...ultimo, ok: true };
    },
    sucesso: () => `${pl0(nRuas, 'rua aceita', 'ruas aceitas')} · Ruas do dia atualizadas`,
  });
}

// ---------- ações (cliques) ----------
const ACOES = {
  filtro(b) { MP.filtro = b.dataset.v; desenharTudo(); atualizarMapeamento(); },
  calor() { MP.calor = !MP.calor; desenharCidade(); atualizarMapeamento(); },
  circulos() { MP.circulos = !MP.circulos; desenharCidade(); atualizarMapeamento(); },
  atraso() { MP.atraso = !MP.atraso; desenharTudo(); atualizarMapeamento(); },
  'com-nomes'() {
    MP.comNomes = !MP.comNomes;
    if (MV.mapa) {
      if (MP.comNomes) { MV.osm.addTo(MV.mapa); (MV.base || []).forEach((l) => l.remove()); } else { MV.osm.remove(); (MV.base || []).forEach((l) => l.addTo(MV.mapa)); }
    }
    const b = document.querySelector('[data-mp="com-nomes"]'); if (b) b.setAttribute('aria-pressed', String(MP.comNomes));
  },
  regiao() { MP.regiao = !MP.regiao; atualizarRegiaoMp(); atualizarMapeamento(); },
  'zoom-mais'() { MV.mexeu = true; if (MV.mapa) MV.mapa.zoomIn(1); },
  'zoom-menos'() { MV.mexeu = true; if (MV.mapa) MV.mapa.zoomOut(1); },
  enquadrar() { ACOES['ir-cidade'](); },
  // 17.2: botão Atualizar do topo: resumo por bairro e sugestões com fresco (a lista aberta e a ficha ficam)
  atualizar() {
    if (MP.carregando.has('bairros')) return; // já está buscando
    carregarBairros({ fresco: true }).then(() => { desenharTudo(); atualizarMapeamento(); });
    carregarSugestoes(true);
  },
  tentar() { MP.erro = ''; if (!bairrosAtuais().length) carregarBairros({ fresco: true }).then(() => { desenharTudo(); if (MP.modo === 'cidade') enquadrarUnidade(); }); else if (MP.modo === 'ficha' && MP.m) abrirFicha(MP.m); else if (MP.listaDe) carregarLista(MP.listaDe).then(() => { desenharTudo(); atualizarMapeamento(); }); else atualizarMapeamento(); },
  nivel(b) {
    const v = b.dataset.v;
    if (v === 'Cidade') return ACOES['ir-cidade']();
    if (v === 'Bairro') { const x = MP.r != null ? ruaR(MP.r) : null; return abrirBairro((x && x.bairro) || MP.bairro); }
    if (v === 'Rua' && MP.r != null) { if (MP.modo === 'ficha') MP.modo = 'rua'; enquadrarRua(MP.r); return atualizarMapeamento(); }
    if (v === 'Residências' && MP.r != null) { enquadrarRua(MP.r, { perto: true }); return null; }
    return null;
  },
  'ir-cidade'() { Object.assign(MP, { modo: 'cidade', bairro: null, r: null, m: null, listaDe: null, busca: '' }); fecharSug(); enquadrarUnidade(); desenharTudo(); atualizarMapeamento(); },
  'ir-bairro'(b) { return abrirBairro(b.dataset.b); },
  'ir-rua'() { if (MP.r != null) { MP.modo = 'rua'; MP.m = null; enquadrarRua(MP.r); desenharTudo(); atualizarMapeamento(); } },
  'abrir-bairro'(b) { return abrirBairro(b.dataset.b); },
  'abrir-rua'(b) { return abrirRua(Number(b.dataset.r)); },
  'ver-todos-bairros'() { MP.verTodosBairros = !MP.verTodosBairros; atualizarMapeamento(); },
  'ver-nomes'() { if (MP.r != null) return abrirRua(MP.r, { modo: 'lista', enquadrar: false }); return null; },
  'ver-nomes-bairro'() { if (MP.bairro) return abrirListaBairro(MP.bairro); return null; },
  'fechar-lista'() { MP.busca = ''; if (MP.listaDe && MP.listaDe.tipo === 'r') { MP.modo = 'rua'; MP.listaDe = null; } else if (MP.bairro) { MP.modo = 'bairro'; MP.listaDe = null; } else ACOES['ir-cidade'](); desenharTudo(); atualizarMapeamento(); },
  'sug-rua'(b) { const r = Number(b.dataset.r); const x = ruaR(r); MP.busca = x ? x.rua : MP.busca; fecharSug(); return abrirRua(r, { modo: 'lista' }); },
  'sug-bairro'(b) { MP.busca = ''; fecharSug(); return abrirBairro(b.dataset.b); },
  'limpar-busca'() { MP.busca = ''; MP.sug = null; fecharSug(); if (MP.modo === 'lista' && MP.listaDe && MP.listaDe.tipo === 'r') { MP.modo = 'rua'; MP.listaDe = null; desenharTudo(); } atualizarMapeamento(); const q = document.getElementById('mp-q'); if (q) q.focus(); },
  'mais-filtros'() { MP.filtrosAbertos = !MP.filtrosAbertos; atualizarMapeamento(); },
  'limpar-filtros'() { MP.filtros = FILTROS_VAZIOS(); return recarregarLista(); },
  'lista-abrir'() { MP.listaAberta = !MP.listaAberta; atualizarMapeamento(); },
  'lista-mais'() { MP.listaLimite += 60; atualizarMapeamento(); },
  ficha(b) { return abrirFicha(b.dataset.m); },
  'ficha-ant'() { const l = listaAtual(); if (!l) return null; const v = listaFiltrada(l).vis; const i = v.findIndex((p) => p.m === MP.m); return i > 0 ? abrirFicha(v[i - 1].m) : null; },
  'ficha-prox'() { const l = listaAtual(); if (!l) return null; const v = listaFiltrada(l).vis; const i = v.findIndex((p) => p.m === MP.m); return i >= 0 && i < v.length - 1 ? abrirFicha(v[i + 1].m) : null; },
  'voltar-lista'() { MP.modo = MP.listaDe ? 'lista' : 'rua'; MP.listaAberta = true; desenharSelecao(); atualizarMapeamento(); },
  async 'ver-cpf'(b) {
    const m = b.dataset.m;
    const r = await CTX.api('portas_cpf', comUnidade({ m }));
    if (!r || !r.ok || !r.cpf) { CTX.toast(CTX.textoErro(r)); return; }
    MP.cpfs.set(String(m), String(r.cpf).replace(/\D/g, ''));
    atualizarMapeamento();
  },
  'ver-no-mapa'() { verNoMapa(); },
  mandar(b) { const rs = String(b.dataset.rs || '').split(',').filter((x) => x !== '').map(Number); if (rs.length) mandarPara(rs, b.dataset.m || ''); },
  excel() { excel(); },
  // v0.7 (15.3)
  'sr-abrir'() { SR.voltar = MP.modo; Object.assign(MP, { modo: 'sugestoes', m: null }); enquadrarSugestoes(); desenharTudo(); atualizarMapeamento(); },
  'sr-fechar'() { return ACOES['ir-cidade'](); },
  'sr-recarregar'() { return carregarSugestoes(true); },
  'sr-ajustar'(b) {
    const k = b.dataset.chave; const v = vendSug().find((x) => x.chave === k); if (!v) return;
    if (SR.ajustar.has(k)) { SR.ajustar.delete(k); SR.marcadas.delete(k); } else { SR.ajustar.add(k); SR.marcadas.set(k, new Set(v.ruas.filter((x) => !x.aceita).map((x) => Number(x.r)))); }
    atualizarMapeamento();
  },
  'sr-marcar'(b) {
    const set = SR.marcadas.get(b.dataset.chave) || new Set(); const r = Number(b.dataset.r);
    if (set.has(r)) set.delete(r); else set.add(r);
    SR.marcadas.set(b.dataset.chave, set); atualizarMapeamento();
  },
  'sr-aceitar'(b) {
    const k = b.dataset.chave; const v = vendSug().find((x) => x.chave === k); if (!v) return;
    const rs = SR.ajustar.has(k) ? [...(SR.marcadas.get(k) || [])] : v.ruas.filter((x) => !x.aceita).map((x) => Number(x.r));
    if (!rs.length) { CTX.toast('Marque pelo menos uma rua.'); return; }
    aceitarSugestoes([{ chave: k, rs }], `Aceitar as ruas de ${nomeV(v.nome)}`);
  },
  'sr-aceitar-todas'() {
    const itens = vendSug().map((v) => ({ chave: v.chave, rs: v.ruas.filter((x) => !x.aceita).map((x) => Number(x.r)) })).filter((it) => it.rs.length);
    if (itens.length) aceitarSugestoes(itens, 'Aceitar todas as ruas sugeridas', { todas: true });
  },
  async 'copiar-end'() {
    const f = MP.fichas.get(MP.m); if (!f) return;
    const p = f.porta;
    const txt = [`${p.rua || ''}, ${p.num || 's/n'}${p.comp ? `, ${p.comp}` : ''}`, p.bai, p.cep ? `CEP ${cepBonito(p.cep)}` : ''].filter(Boolean).join(' · ');
    try { await navigator.clipboard.writeText(txt); CTX.toast('Endereço copiado'); } catch (_) { CTX.toast(txt); }
  },
};

if (typeof document !== 'undefined') {
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-mp]');
    if (!b || !b.closest('.mp')) {
      if (MP.sugAberta && !e.target.closest('#mp-form-busca')) fecharSug();
      return;
    }
    const fn = ACOES[b.dataset.mp];
    if (!fn) return;
    e.preventDefault();
    if (b.dataset.mpOcupado) return;
    const r = fn(b, e);
    if (r && typeof r.then === 'function') { b.dataset.mpOcupado = '1'; r.finally(() => { delete b.dataset.mpOcupado; }); }
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target.closest && e.target.closest('tr[data-mp="abrir-rua"]')) { ACOES['abrir-rua'](e.target.closest('tr')); }
    if (e.target.id === 'mp-q') {
      if (e.key === 'Escape') fecharSug();
      if (e.key === 'Enter') {
        e.preventDefault();
        const prim = document.querySelector('#mp-sug .si[data-mp]');
        if (prim) prim.click();
      }
    }
  });
  document.addEventListener('input', (e) => {
    if (e.target.id === 'mp-q') aoDigitarBusca(e.target.value);
    if (e.target.id === 'mp-lista-q') { MP.listaQ = e.target.value; MP.listaLimite = 40; atualizarMapeamento(); }
  });
  document.addEventListener('focusin', (e) => { if (e.target.id === 'mp-q' && MP.sug) { MP.sugAberta = true; mostrarSug(); } });
  document.addEventListener('change', (e) => {
    const id = e.target.id || '';
    if (id === 'mp-unidade') {
      MP.unidade = e.target.value;
      Object.assign(MP, { modo: 'cidade', bairro: null, r: null, m: null, listaDe: null, busca: '' });
      MV.ultimoBbox = ''; MV.mexeu = false; MP.erro = '';
      fecharSug(); MP.sug = null;
      Object.assign(SR, { resp: null, chaveU: '', erro: '' }); // as sugestões são de uma unidade só
      const k = chaveU();
      desenharBase(); atualizarRegiaoMp(); desenharTudo(); atualizarMapeamento();
      carregarBairros().then(() => {
        if (k !== chaveU()) return; // já trocou de unidade
        if (MP.modo === 'cidade' && !MV.mexeu) enquadrarUnidade();
        desenharTudo(); atualizarMapeamento();
      });
      carregarSugestoes();
    }
    if (id.startsWith('mp-f-')) { MP.filtros[id.slice(5)] = e.target.value.trim(); MP.listaLimite = 40; recarregarLista(); }
    if (id === 'mp-ordem') { MP.ordem = e.target.value; atualizarMapeamento(); }
    if (id === 'mp-lista-bairro') { MP.listaBairro = e.target.value; MP.listaLimite = 40; atualizarMapeamento(); }
  });
  document.addEventListener('submit', (e) => { if (e.target.id === 'mp-form-busca') e.preventDefault(); });
}

/** Só na demonstração: ?mp=<bairro|r:N|m:SP...> abre direto um nível (para conferir as telas). */
export async function abrirDemoMapeamento(alvo) {
  if (!alvo) return;
  if (alvo === 'sugestoes') { await carregarSugestoes(); return ACOES['sr-abrir'](); }
  if (alvo.startsWith('r:')) { const r = Number(alvo.slice(2)); await carregarRuasBbox(null, 'ruas'); return abrirRua(r); }
  if (alvo.startsWith('busca:')) {
    const q = decodeURIComponent(alvo.slice(6));
    const r = await CTX.api('lider_portas_busca', comUnidade({ texto: q }));
    if (r && r.ok && r.ruas && r.ruas[0]) { guardarRuas(r.ruas); MP.busca = r.ruas[0].rua; MP.filtro = 'alvo'; await abrirRua(r.ruas[0].r, { modo: 'lista' }); }
    return null;
  }
  if (alvo.startsWith('m:')) {
    const m = alvo.slice(2);
    const seq = Number(m.replace(/\D/g, '')) - 100000000; const r = Math.floor(seq / 1000);
    await carregarRuasBbox(null, 'ruas');
    await abrirRua(r, { modo: 'lista' });
    return abrirFicha(m);
  }
  return abrirBairro(decodeURIComponent(alvo));
}
export const _MP = MP; // testes
export const _comUnidade = comUnidade; // testes
