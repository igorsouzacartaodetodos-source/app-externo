// Telas (HTML em texto). Visual igual aos modelos a1 (Meu dia), a2 (Anotar), a3 (Carteira), a4 (Ficha) e a7 (Eu).
// Os cliques são tratados no app.js pelos atributos data-acao.
import { ic } from './icones.js';
import { htmlEndereco } from './endereco.js';
import { cepBonito } from './ruas.js';
import { E, carteira, ativos, teto, metaSemana, pendentes, recusados, textoRecusa, vendasAguardando, ehLider, linkCadastro, MEIOS, TEMPS, TIPOS_VENDA, ruasDoDia, confirmacoesParaMostrar, diasAguardandoCtn, retornoDoServidor, retornoCompleto, minhasVendas } from './estado.js';
import { doMes, contar, mesDe } from './vendas.js';
import { retornosVisitaHoje, proximoRetornoVisita, situacaoRetorno, chaveRetorno, horaH, RET } from './retorno.js';
import { cartaoRuasPerto } from './portas-tela.js';
import { VERSAO, VIDA_UTIL_DIAS, AVISO_VENDEDOR_DIA } from './config.js';
import { esc, iniciais, data, mesmoDia, hora, diaLongo, diaCurto, amanhaDe, quandoCurto, quandoHistorico, telefoneBonito, plural, nomeDia, mascararTelefone } from './util.js';

const LETRA = { quente: 'q', morno: 'm', frio: 'f' };
const COR = { quente: '#E5533D', morno: '#F2A93B', frio: '#4A90C8' };
const letra = (t) => LETRA[t] || 'm';
export const tagTemp = (t) => `<span class="tag t-${letra(t)}">${esc(TEMPS[t] || t || '?')}</span>`;
const visivelAtivo = (l) => (l.status === 'ativo' || l.status === 'conflito') && !l._recusado;
const rodapeDemo = () => (E.demo ? '<div class="sub" style="text-align:center;margin-top:18px">Demonstração · dados fictícios</div>' : '');
const zap = (tel) => `https://wa.me/55${encodeURIComponent(tel || '')}`;

// ---------- pedaços comuns ----------
export function tagSync() {
  const p = pendentes().length;
  const r = recusados().length;
  let html;
  if (E.sincronizando) html = `<span class="tag t-n tag-topo">${ic('refresh')} enviando</span>`;
  else if (p) html = `<span class="tag t-m tag-topo">${ic('clock')} ${p} na fila</span>`;
  else if (r) html = `<span class="tag t-q tag-topo">${ic('alert-circle')} ${r} para corrigir</span>`;
  else if (!navigator.onLine) html = `<span class="tag t-n tag-topo">${ic('wifi-off')} sem sinal</span>`;
  else if (E.ultimoSync) html = `<span class="tag t-g tag-topo">${ic('cloud-check')} sincronizado</span>`;
  else html = `<span class="tag t-n tag-topo">${ic('cloud-upload')} não enviado</span>`;
  return `<a href="#eu" id="tag-sync" aria-label="Situação do envio">${html}</a>`;
}

/** 14.5: botão do link oficial (abre fora do app) ou o aviso para pedir o link ao líder. */
export function botaoCadastro(estilo = 'b-out') {
  return linkCadastro()
    ? `<button type="button" class="btn ${estilo} btn-p" data-acao="cadastrar">${ic('external-link')} Cadastrar agora</button>`
    : '<div class="aviso-link">Peça ao líder o seu link oficial</div>';
}

export function tabbar(aba) {
  const item = (id, icone, txt) => `<a href="#${id}" class="${aba === id ? 'on' : ''}" ${aba === id ? 'aria-current="page"' : ''}>${ic(icone)}${txt}</a>`;
  // + abre a escolha Anotar lead · Registrar venda (13.4). Líder que vende: a última aba volta ao sistema do líder.
  const fim = ehLider() ? `<a href="#lider/hoje">${ic('layout-dashboard')}Líder</a>` : item('eu', 'user', 'Eu');
  // v0.6: Ruas do dia (14.11 item 6, ao lado da carteira, com o número de ruas de hoje) e Ruas perto (portas perto, 14.2)
  const nRd = ruasDoDia().length;
  const rd = `<a href="#ruas-dia" class="${aba === 'ruas-dia' ? 'on' : ''}" ${aba === 'ruas-dia' ? 'aria-current="page"' : ''} aria-label="Ruas do dia${nRd ? `: ${nRd} ${nRd === 1 ? 'rua' : 'ruas'} hoje` : ''}"><span class="tab-ic">${ic('road')}${nRd ? `<em>${nRd}</em>` : ''}</span>Ruas do dia</a>`;
  return `<nav class="tab t6" aria-label="Abas">${item('dia', 'calendar-event', 'Meu dia')}${item('carteira', 'address-book', 'Carteira')}${rd}<button type="button" class="fab" data-acao="mais" aria-label="Adicionar lead ou registrar venda" aria-haspopup="dialog">${ic('plus')}</button>${item('portas', 'door', 'Ruas próximas')}${fim}</nav>`;
}

function cardVendas({ comFaltam = true } = {}) {
  const mes = Number(E.resumo.vendas_confirmadas_mes) || 0;
  const sem = Number(E.resumo.vendas_confirmadas_semana) || 0;
  // Líder que vende não tem meta semanal (meta_semana = 0): mostra só as contagens.
  const semMeta = ehLider();
  const meta = metaSemana();
  const faltam = Math.max(0, meta - sem);
  const pct = Math.min(100, Math.round((sem / meta) * 100));
  const aguard = vendasAguardando();
  // 18.2: o cartão abre "Minhas vendas"; mostra quantas vendas do mês estão com documentação pendente
  const pend = contar(doMes(minhasVendas(), mesDe())).pendentes;
  return `<a href="#vendas" class="card card-vendas" style="display:block;background:#0F3D2E;color:#fff;margin-top:14px;padding:16px 18px" aria-label="Abrir minhas vendas">
<div class="row entre" style="align-items:flex-end"><div><div style="font-size:12.5px;color:#B9D3C4">Vendas no mês</div><div style="font-size:40px;font-weight:700;line-height:1.05">${mes}</div></div>
<div style="text-align:right"><div style="font-size:12.5px;color:#B9D3C4">Esta semana</div><div style="font-size:22px;font-weight:700">${sem}${semMeta ? '' : ` <span style="font-size:14px;font-weight:500;color:#B9D3C4">de ${meta}</span>`}</div></div></div>
${semMeta ? '' : `<div class="bar" style="background:rgba(255,255,255,.18);margin-top:12px" role="progressbar" aria-label="Vendas da semana" aria-valuenow="${sem}" aria-valuemax="${meta}"><i style="width:${pct}%;background:#C8F04D"></i></div>`}
${comFaltam && !semMeta ? `<div style="font-size:13px;color:#DDEBE2;margin-top:8px">${faltam ? `Faltam <b style="color:#C8F04D">${plural(faltam, 'venda', 'vendas')}</b> na semana` : '<b style="color:#C8F04D">Meta da semana atingida</b>'}</div>` : ''}
${aguard ? `<div style="font-size:12.5px;color:#B9D3C4;margin-top:4px">${plural(aguard, 'venda lançada aguarda', 'vendas lançadas aguardam')} o CTN · só contam depois</div>` : ''}
<div class="cv-ver"><span class="flex1">${pend ? `<b style="color:#C8F04D">${plural(pend, 'venda', 'vendas')}</b> com documentação pendente` : 'Minhas vendas e documentação'}</span>${ic('chevron-right')}</div>
</a>`;
}

function corVence(dias) {
  if (dias <= 2) return { barra: '#E5533D', texto: '#A8301F' };
  if (dias <= AVISO_VENDEDOR_DIA) return { barra: '#F2A93B', texto: '#8A5A00' };
  return { barra: '#2E8B57', texto: '#1D6B3C' };
}

function barraVida(l) {
  const dias = Number(l.dias_para_vencer ?? VIDA_UTIL_DIAS);
  const usado = Math.min(100, Math.max(4, Math.round(((VIDA_UTIL_DIAS - dias) / VIDA_UTIL_DIAS) * 100)));
  const c = corVence(dias);
  const txt = dias <= 0 ? 'vence hoje' : `vence em ${plural(dias, 'dia', 'dias')}`;
  return `<div class="row" style="margin-top:10px;gap:10px"><div class="bar flex1"><i style="width:${usado}%;background:${c.barra}"></i></div><span style="font-size:12px;font-weight:700;color:${c.texto}">${txt}</span></div>`;
}

function marcas(l) {
  let h = '';
  if (l._recusado) h += `<span class="tag t-q">${ic('alert-circle')} recusado</span>`;
  else if (l._pend) h += `<span class="tag t-n">${ic('clock')} na fila</span>`;
  if (l.status === 'conflito') h += '<span class="tag t-m">aguardando o líder</span>';
  if (l._vendaRecusada) h += `<span class="tag t-q">${ic('alert-circle')} venda recusada</span>`;
  return h;
}

function linhaContato(l) {
  const d = Number(l.dias_sem_contato || 0);
  if (l._pend && l.historico?.length === 1 && l.historico[0].tipo === 'lead_novo') return 'registrado agora';
  return d === 0 ? 'contato hoje' : `último contato há ${plural(d, 'dia', 'dias')}`;
}

function avatar(l, extra = '') {
  return `<div class="av av-${letra(l.temperatura)}" ${extra} aria-hidden="true">${esc(iniciais(l.nome))}</div>`;
}

// ---------- 1. Entrar ----------
export function telaEntrar(erro = '') {
  return `<main class="wrap sem-tab" style="padding-top:calc(56px + env(safe-area-inset-top))">
<div class="logo" aria-hidden="true">CT</div>
<h1 style="margin-top:18px">Entrar</h1>
<div class="sub">App do vendedor externo · Cartão de TODOS</div>
<form id="form-entrar" novalidate>
<label class="lbl" for="f-chave" style="display:block">Sua chave</label>
<div class="inp grande"><input id="f-chave" name="chave" type="text" autocomplete="username" autocapitalize="characters" spellcheck="false" placeholder="Ex.: TG11" value="${esc(E.ultimaChave)}" required></div>
<label class="lbl" for="f-senha" style="display:block">Senha</label>
<div class="inp grande"><input id="f-senha" name="senha" type="password" autocomplete="current-password" autocapitalize="none" autocorrect="off" spellcheck="false" placeholder="4 letras ou números, ou mais" minlength="4" required></div>
<div id="erro-entrar" role="alert">${erro ? `<div class="banner banner-ruim">${esc(erro)}</div>` : ''}</div>
<button class="btn b-lime" type="submit" style="margin-top:18px">${ic('key')} Entrar</button>
</form>
<div class="sub" style="margin-top:16px;line-height:1.4">Primeira vez neste celular? O líder cria sua senha e libera o aparelho.</div>
<a href="#lider" class="sub" style="display:block;text-align:center;margin-top:18px;min-height:44px;line-height:44px">Sou líder</a>
${rodapeDemo()}
</main>`;
}

// ---------- 2. Meu dia ----------
/** 15.1: "Venda confirmada no CTN: <nome>" (cartão de destaque até o vendedor tocar em Entendi). */
export function cartaoConfirmadas() {
  const lista = confirmacoesParaMostrar();
  if (!lista.length) return '';
  const linha = (c) => {
    const d = data(c.confirmada_em);
    const quando = d ? (mesmoDia(d, new Date()) ? `hoje ${hora(d)}` : quandoHistorico(c.confirmada_em)) : '';
    return `<div class="cc-linha"><b>Venda confirmada no CTN: ${esc(c.nome || 'cliente')}</b><span>${esc([c.matricula ? `Matrícula ${c.matricula}` : '', quando].filter(Boolean).join(' · '))}</span></div>`;
  };
  return `<div class="card conf-ctn" role="status"><span class="cc-ic" aria-hidden="true">${ic('circle-check')}</span><div class="flex1">${lista.map(linha).join('')}</div><button type="button" class="link-mini" data-acao="conf-ok">Entendi</button></div>`;
}

/** 15.4: cartão fixo do retorno de visita de hoje: endereço, "Permaneça na região", lembrete com Confirmar/Reagendar. */
export function cartaoRetornoFixo(agora = new Date()) {
  const lista = carteira();
  const l0 = proximoRetornoVisita(lista, agora);
  if (!l0) return '';
  const l = retornoCompleto(l0);
  const srv = retornoDoServidor(l0);
  const d = data(l.voltar_em);
  const sit = situacaoRetorno(l, agora, Number(E.cfg.retorno_lembrete_min) || 60);
  const ch = chaveRetorno(l);
  const confirmado = !!(RET.confirmados[ch] || (srv && srv.confirmado_em)); // 15.7: confirmado_em do servidor (reagendar zera)
  const aviso = RET.avisos[ch];
  const local = [l.endereco, l.bairro].filter(Boolean).join(' · ') || 'Endereço não informado';
  const outros = retornosVisitaHoje(lista, agora).filter((x) => x !== l0 && data(x.voltar_em) > agora);
  const id = esc(l.lead_id);
  let acao = '';
  if (confirmado) acao = `<div class="rf-ok">${ic('circle-check')}<span class="flex1">Ida confirmada</span><button type="button" class="btn btn-p b-out" style="width:auto" data-acao="ret-rota" data-id="${id}">${ic('route')} Abrir rota</button></div>`;
  else if (sit === 'lembrete') {
    acao = `<div class="rf-lembrete"><b>Retorno às ${esc(horaH(d))} com ${esc(String(l.nome || '').replace(/\.+$/, ''))}. Confirmar ida?</b>
<div class="row" style="gap:8px;margin-top:9px"><button type="button" class="btn btn-p b-lime flex1" data-acao="ret-confirmar" data-id="${id}">${ic('check')} Confirmar</button><button type="button" class="btn btn-p b-out flex1" data-acao="ret-reagendar" data-id="${id}">${ic('calendar')} Reagendar</button></div></div>`;
  }
  return `<div class="card ret-fixo" id="ret-fixo">
<a class="row" href="#lead/${encodeURIComponent(l.lead_id)}" style="gap:12px"><span class="rf-ic" aria-hidden="true">${ic('calendar-event')}</span><span class="flex1"><b class="rf-t">Retorno agendado às ${esc(horaH(d))}</b><span class="sub linha1" style="margin:0;display:block">${esc(local)}</span></span>${ic('chevron-right')}</a>
<div class="rf-regiao">${ic('map-pin')} Permaneça na região durante o dia</div>
${aviso ? `<div class="rf-aviso">${ic('alert-triangle')} ${esc(aviso)}</div>` : ''}${acao}
${outros.length ? `<div class="rf-mais">${outros.length === 1 ? 'Mais 1 retorno de visita hoje' : `Mais ${outros.length} retornos de visita hoje`} · ${outros.map((x) => esc(horaH(data(x.voltar_em)))).join(', ')}</div>` : ''}
</div>`;
}

function cardRetorno(l, aberto) {
  const d = data(l.voltar_em);
  const passou = d && d < new Date();
  const tipo = (MEIOS[l.voltar_tipo] || '').toLowerCase();
  const local = l.endereco ? `${l.endereco} · ${l.bairro}` : `${l.bairro}${tipo && tipo !== 'visita' ? ` · ${tipo === 'whatsapp' ? 'chamar no WhatsApp' : 'ligar'}` : tipo ? ` · ${tipo}` : ''}`;
  const topo = `<a href="#lead/${encodeURIComponent(l.lead_id)}" class="row" style="padding:${aberto ? '13px 16px 0' : '12px 16px'}">${avatar(l)}<div class="flex1"><div class="nome">${esc(l.nome)}</div><div class="sub linha1" style="margin:0">${esc(local)}</div></div><div style="text-align:right"><div style="font-weight:700;font-size:17px;${passou ? 'color:#8A9A90;text-decoration:line-through' : ''}">${d ? hora(d) : ''}</div>${aberto && tipo ? `<div class="sub" style="margin:0;font-size:12px">${esc(tipo)}</div>` : ''}</div></a>`;
  if (!aberto) return `<div class="card" style="margin-bottom:10px"><div class="faixa" style="background:${COR[l.temperatura] || '#CBD6C8'}"></div>${topo}</div>`;
  return `<div class="card" style="margin-bottom:10px"><div class="faixa" style="background:${COR[l.temperatura] || '#CBD6C8'}"></div>${topo}
<div style="padding:9px 16px 13px">${tagTemp(l.temperatura)}<span class="tag t-n">vence em ${plural(Number(l.dias_para_vencer ?? 0), 'dia útil', 'dias úteis')}</span>${marcas(l)}</div>
<div class="act"><a href="tel:${esc(l.telefone)}" aria-label="Ligar para ${esc(l.nome)}">${ic('phone')} Ligar</a><a href="${zap(l.telefone)}" target="_blank" rel="noopener" aria-label="Abrir WhatsApp de ${esc(l.nome)}">${ic('brand-whatsapp')} WhatsApp</a><button type="button" data-acao="visita" data-id="${esc(l.lead_id)}">${ic('clipboard-check')} Visita</button></div></div>`;
}

export function telaDia() {
  const hoje = new Date();
  const doDia = carteira().filter((l) => visivelAtivo(l) && mesmoDia(data(l.voltar_em), hoje))
    .sort((a, b) => data(a.voltar_em) - data(b.voltar_em));
  const manha = doDia.filter((l) => data(l.voltar_em).getHours() < 12);
  const tarde = doDia.filter((l) => data(l.voltar_em).getHours() >= 12);
  const proximo = doDia.find((l) => data(l.voltar_em) >= new Date(Date.now() - 30 * 60000)) || null;
  const ids = new Set(carteira().map((l) => l.lead_id));
  const avisos = [...(E.avisosLocais || []), ...(E.avisos || [])].filter((a) => !a.lead_id || ids.has(a.lead_id));
  const iconeAviso = { vence_logo: ['alert-triangle', '#B07400'], visita_hoje: ['calendar-event', '#0F6B45'], conflito: ['alert-circle', '#A8301F'], cpf_nao_gravado: ['alert-circle', '#A8301F'] };

  let retornos = '';
  if (!doDia.length) retornos = `<div class="lbl">Retornos de hoje</div><div class="card vazio">Nenhum retorno marcado para hoje.</div>`;
  if (manha.length) retornos += `<div class="pillh p-m">${ic('sun')} Manhã · ${plural(manha.length, 'retorno', 'retornos')}</div>${manha.map((l) => cardRetorno(l, l === proximo)).join('')}`;
  if (tarde.length) retornos += `<div><div class="pillh p-t">${ic('sun-high')} Tarde · ${plural(tarde.length, 'retorno', 'retornos')}</div></div>${tarde.map((l) => cardRetorno(l, l === proximo)).join('')}`;

  return `<main class="wrap">
<div class="row entre"><div><h1>Meu dia</h1><div class="sub">${esc(diaLongo(hoje))}</div></div>${tagSync()}</div>
<div id="cartao-rota"></div>
${cartaoConfirmadas()}
${cartaoRetornoFixo()}
${cardVendas()}
<div class="row" style="gap:10px;margin-top:12px"><a href="#anotar" class="btn b-dark btn-p flex1">${ic('user-plus')} Adicionar lead</a><a href="#venda" class="btn b-lime btn-p flex1">${ic('trophy')} Registrar venda</a></div>
${cartaoRuasPerto()}
<div id="rascunhos"></div>
${avisos.length ? `<div class="lbl">Avisos</div><div class="card">${avisos.map((a) => {
    const [nome, cor] = iconeAviso[a.tipo] || ['bell', '#0F6B45'];
    const alvo = a.lead_id ? `href="#lead/${encodeURIComponent(a.lead_id)}"` : 'href="#carteira"';
    return `<a class="aviso" ${alvo}><span style="color:${cor}">${ic(nome)}</span><span class="flex1">${esc(a.texto)}</span>${ic('chevron-right')}</a>`;
  }).join('')}</div>` : ''}
${retornos}
${rodapeDemo()}
</main>${tabbar('dia')}`;
}

// ---------- 3. Anotar lead ----------
export function proximosDias() {
  // Hoje, o próximo dia útil ("Amanhã" se for amanhã; numa sexta vira "Seg 21") e o dia útil seguinte (como "Sex 18").
  // Não existe expediente no sábado, no domingo nem em feriado (dias_sem_rota, que o servidor manda no login e no sync).
  const sem = new Set((E.sessao && Array.isArray(E.sessao.dias_sem_rota) && E.sessao.dias_sem_rota) || []);
  const p2 = (n) => String(n).padStart(2, '0');
  const folga = (d) => d.getDay() === 0 || d.getDay() === 6 || sem.has(`${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`);
  const util = (d) => { for (let n = 0; n < 40 && folga(d); n++) d.setDate(d.getDate() + 1); return d; };
  const hoje = new Date();
  const am = util(amanhaDe(hoje));
  const ehAmanha = mesmoDia(am, amanhaDe(hoje));
  const terceiro = util(amanhaDe(am));
  return [{ id: 'hoje', txt: 'Hoje', d: hoje }, { id: 'amanha', txt: ehAmanha ? 'Amanhã' : diaCurto(am), d: am }, { id: 'dia3', txt: diaCurto(terceiro), d: terceiro }];
}

export function blocoQuando(prefixo, { dia = '', hora: h = 10, minuto = 0, tipo = 'visita', dataOutro = '' } = {}) {
  const horas = []; for (let i = 7; i <= 21; i++) horas.push(i);
  const mins = [0, 15, 30, 45];
  const p2 = (n) => String(n).padStart(2, '0');
  const dias = proximosDias().map((x) => `<button type="button" class="chip" data-acao="${prefixo}-dia" data-dia="${x.id}" aria-pressed="${dia === x.id}">${x.txt}</button>`).join('');
  const ativo = !!dia;
  return `<div class="chips" role="group" aria-label="Dia do retorno">${dias}<button type="button" class="chip" data-acao="${prefixo}-dia" data-dia="outro" aria-pressed="${dia === 'outro'}">Outro dia</button></div>
<div id="${prefixo}-outro" ${dia === 'outro' ? '' : 'hidden'}><div class="inp" style="margin-bottom:8px"><label class="sr" for="${prefixo}-data">Data do retorno</label><input id="${prefixo}-data" type="date" value="${esc(dataOutro)}"></div></div>
<div id="${prefixo}-det" style="${ativo ? '' : 'opacity:.45'}">
<div class="card" style="padding:10px 16px;margin-top:2px"><div class="row entre"><div class="row" style="gap:8px"><span style="color:#0F6B45;font-size:22px">${ic('clock')}</span><span style="font-size:15px;font-weight:600">Horário</span></div>
<div class="row" style="gap:6px"><label class="sr" for="${prefixo}-h">Hora</label><select id="${prefixo}-h" class="hora-box" style="width:64px">${horas.map((x) => `<option value="${x}" ${x === h ? 'selected' : ''}>${p2(x)}</option>`).join('')}</select><b style="font-size:22px" aria-hidden="true">:</b><label class="sr" for="${prefixo}-m">Minutos</label><select id="${prefixo}-m" class="hora-box" style="width:64px">${mins.map((x) => `<option value="${x}" ${x === minuto ? 'selected' : ''}>${p2(x)}</option>`).join('')}</select></div></div></div>
<div class="seg" role="group" aria-label="Como voltar" style="margin-top:8px">${Object.entries(MEIOS).map(([k, v]) => `<button type="button" data-acao="${prefixo}-tipo" data-tipo="${k}" aria-pressed="${tipo === k}">${ic(k === 'visita' ? 'home' : k === 'whatsapp' ? 'brand-whatsapp' : 'phone')} ${v}</button>`).join('')}</div>
</div>`;
}

export function telaAnotar(f) {
  const fila = pendentes().length;
  const corrigindo = !!f.corrigirSeq;
  const temp = (k, cls, icone) => `<button type="button" class="${cls}" data-acao="temp" data-temp="${k}" aria-pressed="${f.temperatura === k}">${icone ? ic(icone) : ''} ${TEMPS[k]}</button>`;
  const opc = f.opcionaisAbertos;
  return `<main class="wrap sem-tab">
<div class="row entre"><div class="row" style="gap:6px"><a href="#dia" class="ico-btn" aria-label="Fechar sem salvar" style="margin-left:-12px">${ic('x')}</a><h1 style="font-size:23px">${corrigindo ? 'Corrigir lead' : 'Adicionar lead'}</h1></div>
<span id="tag-fila">${fila ? `<span class="tag t-m tag-topo">${ic('clock')} ${fila} na fila</span>` : (!navigator.onLine ? `<span class="tag t-n tag-topo">${ic('wifi-off')} sem sinal</span>` : '')}</span></div>
${corrigindo && f.motivoRecusa ? `<div class="banner banner-ruim">Recusado: ${esc(textoRecusa(f.motivoRecusa))}. Corrija e salve novamente.</div>` : ''}
<div class="linha-gps" id="gps-status" role="status"></div>
<form id="form-lead" novalidate autocomplete="off">
<label class="lbl" for="f-tel" style="display:block">Telefone</label>
<div class="inp grande" id="caixa-tel"><input id="f-tel" type="tel" inputmode="numeric" placeholder="(11) 9____-____" value="${esc(f.telefoneMascara || '')}" aria-describedby="tel-ajuda"><span id="tel-ico"></span></div>
<div id="tel-ajuda" class="ajuda" role="status"></div>
<label class="lbl" for="f-nome" style="display:block">Nome</label>
<div class="inp" id="caixa-nome"><input id="f-nome" type="text" autocapitalize="words" autocomplete="off" placeholder="Nome do cliente" value="${esc(f.nome || '')}"></div>
<button type="button" class="mini-abre" data-acao="abre-cpf" aria-expanded="${!!f.cpfAberto}" aria-controls="bloco-cpf">${ic(f.cpfAberto ? 'chevron-up' : 'plus')} CPF</button>
<div id="bloco-cpf" ${f.cpfAberto ? '' : 'hidden'}><div class="inp" id="caixa-cpf" style="margin-top:6px"><label class="sr" for="f-cpf">CPF</label><input id="f-cpf" type="text" inputmode="numeric" placeholder="000.000.000-00" value="${esc(f.cpf || '')}" aria-describedby="cpf-ajuda"></div><div id="cpf-ajuda" class="ajuda"></div></div>
${htmlEndereco('f', f)}
<div class="lbl">Temperatura</div>
<div class="seg" role="group" aria-label="Temperatura" id="grupo-temp">${temp('quente', 'sq', 'flame')}${temp('morno', 'sm')}${temp('frio', 'sf')}</div>
<div class="lbl">Voltar quando</div>
${blocoQuando('vq', { dia: f.dia, hora: f.hora, minuto: f.minuto, tipo: f.tipo, dataOutro: f.dataOutro })}
<button type="button" class="linha-chave" role="switch" aria-checked="${!!f.autorizou}" aria-label="Autorizou contato por WhatsApp e ligação" data-acao="autorizou"><span style="font-size:14px;line-height:1.3">Autorizou contato por WhatsApp e ligação</span><span class="chave" aria-hidden="true"></span></button>
<div class="lbl">Onde</div>
<div class="seg" role="group" aria-label="Canal">${['Externo (rua)', 'Externo (ponto fixo)'].map((c) => `<button type="button" data-acao="canal" data-canal="${esc(c)}" aria-pressed="${f.canal === c}">${ic(c.includes('rua') ? 'walk' : 'building-store')} ${c.includes('rua') ? 'Rua' : 'Ponto fixo'}</button>`).join('')}</div>
<button type="button" class="inp" data-acao="opcionais" aria-expanded="${!!opc}" aria-controls="opcionais" style="margin-top:12px;width:100%;color:#5E6F65;font-size:14px;font-weight:600"><span>${ic('plus')} Dependentes e necessidade</span>${ic(opc ? 'chevron-up' : 'chevron-down')}</button>
<div id="opcionais" ${opc ? '' : 'hidden'}>
<label class="lbl" for="f-dep" style="display:block">Dependentes</label><div class="inp"><input id="f-dep" type="number" inputmode="numeric" min="0" max="20" placeholder="Quantos" value="${esc(f.dependentes ?? '')}"></div>
<label class="lbl" for="f-nec" style="display:block">Necessidade</label><div class="inp"><textarea id="f-nec" rows="2" placeholder="Ex.: dentista para os filhos">${esc(f.necessidade || '')}</textarea></div>
</div>
<div id="erro-lead" role="alert"></div>
${rodapeDemo()}
</form>
</main>
<div class="fixo-baixo"><button class="btn b-lime" type="submit" form="form-lead">${ic('check')} ${corrigindo ? 'Salvar correção' : 'Salvar'}</button></div>`;
}

// ---------- 4. Carteira ----------
export const FILTROS = [
  { id: 'todos', txt: 'Todos' },
  { id: 'quente', txt: 'Quente', pt: 'q' },
  { id: 'morno', txt: 'Morno', pt: 'm' },
  { id: 'frio', txt: 'Frio', pt: 'f' },
  { id: 'vence', txt: 'Vence logo' },
];
const venceLogo = (l) => visivelAtivo(l) && Number(l.dias_para_vencer ?? 99) <= AVISO_VENDEDOR_DIA;

// Cartão da carteira: o corpo abre a ficha; o botão rápido "Venda" (13.4) abre o formulário de venda já preenchido.
function cardCarteira(l, estilo) {
  const href = `href="#lead/${encodeURIComponent(l.lead_id)}"`;
  const botao = visivelAtivo(l) ? `<button type="button" class="lc-venda" data-acao="venda" data-id="${esc(l.lead_id)}" aria-label="Registrar venda de ${esc(l.nome)}">${ic('trophy')}<span>Venda</span></button>` : '';
  let corpo;
  if (estilo === 'retorno') {
    corpo = `<div class="row">${avatar(l)}<div class="flex1"><div class="nome">${esc(l.nome)}</div><div class="sub linha1" style="margin:0">${esc(l.bairro)}</div>${marcas(l) ? `<div style="margin-top:6px">${marcas(l)}</div>` : ''}</div><div style="text-align:right"><div style="font-weight:700;white-space:nowrap">${esc(quandoCurto(l.voltar_em))}</div>${tagTemp(l.temperatura).replace('class="tag', 'style="margin:4px 0 0" class="tag')}</div></div>`;
  } else {
    const dAg = diasAguardandoCtn(l);
    const sub = l.status === 'venda' ? (dAg ? `Aguardando confirmação no CTN há ${plural(dAg, 'dia', 'dias')}` : 'venda lançada · aguardando CTN') : l.status === 'venda_confirmada' ? 'venda confirmada no CTN' : linhaContato(l);
    corpo = `<div class="row">${avatar(l)}<div class="flex1"><div class="nome">${esc(l.nome)}</div><div class="sub linha1" style="margin:0">${esc([l.bairro, sub].filter(Boolean).join(' · '))}</div></div>${tagTemp(l.temperatura).replace('class="tag', 'style="margin:0" class="tag')}</div>
${marcas(l) ? `<div style="margin-top:8px">${marcas(l)}</div>` : ''}${visivelAtivo(l) ? barraVida(l) : ''}`;
  }
  return `<div class="card lead-card"><a class="lc-corpo" ${href}>${corpo}</a>${botao}</div>`;
}

export function telaCarteira(filtro = 'todos', busca = '', buscaAberta = false) {
  const todos = carteira();
  const atv = ativos();
  const t = teto();
  const conta = {
    todos: atv.length,
    quente: atv.filter((l) => l.temperatura === 'quente').length,
    morno: atv.filter((l) => l.temperatura === 'morno').length,
    frio: atv.filter((l) => l.temperatura === 'frio').length,
    vence: atv.filter(venceLogo).length,
  };
  const pct = Math.min(100, Math.round((atv.length / t) * 100));
  const chips = FILTROS.map((x) => `<button type="button" class="chip" style="padding:0 12px" data-acao="filtro" data-filtro="${x.id}" aria-pressed="${filtro === x.id}">${x.pt ? `<span class="pt pt-${x.pt}" aria-hidden="true">●</span> ` : ''}${x.txt} ${conta[x.id]}</button>`).join('');

  const q = busca.trim().toLowerCase();
  const qDig = q.replace(/\D/g, '');
  const casa = (l) => !q || (l.nome || '').toLowerCase().includes(q) || (l.bairro || '').toLowerCase().includes(q) || (qDig.length >= 3 && (l.telefone || '').includes(qDig));
  const porVence = (a, b) => Number(a.dias_para_vencer ?? 99) - Number(b.dias_para_vencer ?? 99);

  let corpo = '';
  if (filtro === 'todos' && !q) {
    const usados = new Set();
    const pega = (lista) => lista.filter((l) => !usados.has(l.lead_id) && usados.add(l.lead_id));
    const rec = pega(todos.filter((l) => l._recusado));
    const vence = pega(atv.filter(venceLogo).sort(porVence));
    const agora = new Date(); agora.setHours(0, 0, 0, 0);
    const ret = pega(atv.filter((l) => data(l.voltar_em) && data(l.voltar_em) >= agora).sort((a, b) => data(a.voltar_em) - data(b.voltar_em)));
    const resto = pega(atv.slice().sort(porVence));
    const fech = todos.filter((l) => l.status === 'venda' || l.status === 'venda_confirmada');
    if (rec.length) corpo += `<div class="lbl" style="color:#A8301F">Para corrigir</div>${rec.map((l) => cardCarteira(l)).join('')}`;
    if (vence.length) corpo += `<div class="lbl" style="margin-top:6px">Vencem logo</div>${vence.map((l) => cardCarteira(l)).join('')}`;
    if (ret.length) corpo += `<div class="lbl">Retorno marcado</div>${ret.map((l) => cardCarteira(l, 'retorno')).join('')}`;
    if (resto.length) corpo += `<div class="lbl">Demais</div>${resto.map((l) => cardCarteira(l)).join('')}`;
    if (fech.length) corpo += `<div class="lbl">Venda lançada · aguardando CTN</div>${fech.map((l) => cardCarteira(l)).join('')}`;
    if (!todos.length) corpo = `<div class="card vazio" style="margin-top:14px">Carteira vazia. Toque em <b>+</b> para adicionar o primeiro lead.</div>`;
  } else {
    let lista = q ? todos : atv;
    if (filtro === 'vence') lista = lista.filter(venceLogo);
    else if (filtro !== 'todos') lista = lista.filter((l) => l.temperatura === filtro);
    lista = lista.filter(casa).sort(porVence);
    corpo = `<div class="lbl" style="margin-top:6px">${plural(lista.length, 'lead', 'leads')}</div>${lista.map((l) => cardCarteira(l)).join('') || '<div class="card vazio">Nada encontrado.</div>'}`;
  }

  return `<main class="wrap">
<div class="row entre"><div><h1>Carteira</h1><div class="sub">${atv.length} de ${t} leads ativos</div></div><button type="button" class="av" data-acao="abrir-busca" aria-label="Buscar" aria-expanded="${buscaAberta}" style="background:#fff;box-shadow:0 2px 12px rgba(15,61,46,.07);width:48px;height:48px"><span style="font-size:22px">${ic('search')}</span></button></div>
<div class="bar" style="margin-top:10px"><i style="width:${pct}%;${atv.length > t ? 'background:#E5533D' : ''}"></i></div>
${buscaAberta || q ? `<div class="inp busca"><label class="sr" for="f-busca">Buscar por nome, telefone ou bairro</label>${ic('search')}<input id="f-busca" type="search" placeholder="Nome, telefone ou bairro" value="${esc(busca)}" autocomplete="off"></div>` : ''}
<div class="chips rola" style="margin-top:14px" role="group" aria-label="Filtros">${chips}</div>
<div id="lista-carteira">${corpo}</div>
${rodapeDemo()}
</main>${tabbar('carteira')}`;
}

// ---------- 5. Ficha do lead ----------
// 13.4: Registrar visita e Venda ficam no topo, sem rolar. O "Cheguei" saiu (a rota do APK mostra a chegada).
export function telaLead(l) {
  if (!l) {
    return `<main class="wrap"><div class="topo-volta"><a href="#carteira" class="ico-btn" aria-label="Voltar" style="margin-left:-12px">${ic('chevron-left')}</a></div><div class="card vazio">Este lead não está mais na sua carteira.</div></main>${tabbar('carteira')}`;
  }
  const aberto = visivelAtivo(l);
  const dias = Number(l.dias_para_vencer ?? VIDA_UTIL_DIAS);
  const diaN = Math.max(0, VIDA_UTIL_DIAS - dias);
  const c = corVence(dias);
  const vence = data(l.vence_em);
  const ret = data(l.voltar_em);
  const local = [l.endereco, l.bairro, l.cep ? `CEP ${cepBonito(l.cep)}` : ''].filter(Boolean).join(' · ');
  const hist = (l.historico || []).map((h, i) => `<div><div class="ponto" style="${i === 0 ? '' : 'background:#C9D4C6'}"></div><div><div class="t">${esc(h.texto)}</div><div class="sub" style="margin:0;font-size:12.5px">${esc(quandoHistorico(h.em))}${h._fila ? ' · na fila' : ''}</div></div></div>`).join('');
  const id = esc(l.lead_id);
  const vendaEm = data(l.venda_em);

  return `<main class="wrap">
<div class="topo-volta"><button type="button" class="ico-btn" data-acao="voltar" aria-label="Voltar" style="margin-left:-12px">${ic('chevron-left')}</button><div style="font-weight:700;font-size:16px">Lead</div><button type="button" class="ico-btn" data-acao="editar" data-id="${id}" aria-label="Corrigir dados do lead" style="margin-right:-12px">${ic('dots')}</button></div>
${l._recusado ? `<div class="banner banner-ruim"><b>Recusado:</b> ${esc(textoRecusa(l._recusado))}.<div class="row" style="margin-top:10px;gap:8px"><button type="button" class="btn btn-p b-dark" data-acao="corrigir" data-seq="${l._seqNovo}">${ic('pencil')} Corrigir</button><button type="button" class="btn btn-p b-perigo" data-acao="descartar" data-seq="${l._seqNovo}">${ic('trash')} Descartar</button></div></div>` : ''}
${l._vendaRecusada ? `<div class="banner banner-ruim"><b>Venda recusada:</b> ${esc(textoRecusa(l._vendaRecusada))}.<div class="row" style="margin-top:10px;gap:8px"><button type="button" class="btn btn-p b-dark" data-acao="corrigir-venda" data-seq="${l._seqVenda}">${ic('pencil')} Corrigir</button><button type="button" class="btn btn-p b-perigo" data-acao="descartar" data-seq="${l._seqVenda}">${ic('trash')} Descartar</button></div></div>` : ''}
${l.status === 'conflito' ? '<div class="banner banner-alerta">Este telefone também foi registrado por outro vendedor. <b>Aguardando o líder.</b></div>' : ''}
<div class="card" style="margin-top:12px;padding:18px;text-align:center">
${avatar(l, 'style="width:64px;height:64px;border-radius:20px;font-size:22px;margin:0 auto"')}
<div style="font-size:22px;font-weight:700;margin-top:10px">${esc(l.nome)}</div>
<div class="sub">${esc(local)}</div>
<div class="sub" style="margin-top:2px">${esc(telefoneBonito(l.telefone))}${l.cpf_mascarado ? ` · CPF ${esc(l.cpf_mascarado)}` : ''}</div>
<div style="margin-top:8px">${tagTemp(l.temperatura)}${l.origem === 'porta' ? `<span class="tag tag-ouro">residência do CTN${l.matricula_ctn ? ` · ${esc(l.matricula_ctn)}` : ''}</span>` : l.origem === 'indicacao' ? '<span class="tag t-f">indicação</span>' : ''}${l.autorizou_contato ? '<span class="tag t-g">autorizou contato</span>' : '<span class="tag t-n">não autorizou contato</span>'}${l._pend ? `<span class="tag t-n">${ic('clock')} ${l._pend} na fila</span>` : ''}</div>
${aberto ? `<div class="row" style="margin-top:14px;gap:10px"><button type="button" class="btn b-dark btn-p flex1" data-acao="visita" data-id="${id}">${ic('clipboard-check')} Registrar visita</button><button type="button" class="btn b-lime btn-p flex1" data-acao="venda" data-id="${id}">${ic('trophy')} Venda</button></div>` : ''}
<div class="row" style="margin-top:10px;gap:10px"><a class="btn b-out btn-p flex1" href="tel:${esc(l.telefone)}">${ic('phone')} Ligar</a><a class="btn b-out btn-p flex1" href="${zap(l.telefone)}" target="_blank" rel="noopener">${ic('brand-whatsapp')} WhatsApp</a></div>
${aberto ? `<div style="margin-top:10px">${botaoCadastro()}</div>` : ''}</div>
${l.status === 'venda' ? `<div class="card" style="margin-top:12px;padding:14px 16px;background:#F3FBD9"><div class="row" style="gap:10px"><span style="font-size:24px;color:#4E6B00">${ic('trophy')}</span><div><b style="font-size:15px">Venda lançada${l.tipo_venda === 'migracao' ? ' (migração)' : ''} · aguardando CTN</b><div class="sub" style="margin:2px 0 0">${vendaEm ? `${esc(quandoHistorico(vendaEm))} · ` : ''}${l.matricula ? `matrícula ${esc(l.matricula)} · ` : ''}só conta quando aparecer no CTN.</div>${diasAguardandoCtn(l) ? `<div class="sub" style="margin:4px 0 0;color:#6B5114">${ic('hourglass-high')} Aguardando confirmação no CTN há ${plural(diasAguardandoCtn(l), 'dia', 'dias')}</div>` : ''}</div></div></div>` : ''}
${l.status === 'venda_confirmada' ? `<div class="card" style="margin-top:12px;padding:14px 16px;background:#E4F3E8"><b style="font-size:15px;color:#14532D">${ic('circle-check')} Venda confirmada no CTN</b></div>` : ''}
${aberto ? `<div class="card" style="margin-top:12px;padding:12px 16px"><div class="row entre"><div><b style="font-size:14px">Retorno</b><div class="sub" style="margin:2px 0 0">${ret ? `${esc(quandoCurto(l.voltar_em))} · ${esc((MEIOS[l.voltar_tipo] || '').toLowerCase())}` : 'Nenhum marcado'}</div></div><button type="button" class="btn btn-p b-out" style="width:auto" data-acao="agendar" data-id="${id}">${ic('calendar')} ${ret ? 'Mudar' : 'Marcar'}</button></div></div>
<div class="card" style="margin-top:10px;padding:14px 16px">
<div class="row entre"><b style="font-size:14px">Vida útil</b><span style="font-size:13px;color:#5E6F65">dia ${diaN} de ${VIDA_UTIL_DIAS} úteis</span></div>
<div class="bar" style="margin-top:9px"><i style="width:${Math.max(4, diaN * 10)}%;background:${c.barra}"></i></div>
<div class="sub" style="margin-top:7px;font-size:12.5px">Cada contato válido renova.${vence ? ` Vence ${mesmoDia(vence, new Date()) ? 'hoje' : `${nomeDia(vence)}, ${vence.getDate()}`}.` : ''}</div></div>
<div class="lbl">Temperatura</div>
<div class="seg" role="group" aria-label="Trocar temperatura">${['quente', 'morno', 'frio'].map((k) => `<button type="button" class="s${letra(k)}" data-acao="trocar-temp" data-id="${id}" data-temp="${k}" aria-pressed="${l.temperatura === k}">${k === 'quente' ? ic('flame') : ''} ${TEMPS[k]}</button>`).join('')}</div>` : ''}
<div class="lbl">Histórico</div>
<div class="tl">${hist || '<div class="sub">Sem histórico ainda.</div>'}</div>
${rodapeDemo()}
</main>${tabbar('carteira')}`;
}

// ---------- 5b. Registrar venda (13.4) ----------
const ORDEM_TEMP = { quente: 0, morno: 1, frio: 2 };
export function listaVendaCarteira(busca = '') {
  const q = busca.trim().toLowerCase();
  const qDig = q.replace(/\D/g, '');
  const lista = ativos()
    .filter((l) => !q || (l.nome || '').toLowerCase().includes(q) || (l.bairro || '').toLowerCase().includes(q) || (qDig.length >= 3 && (l.telefone || '').includes(qDig)))
    .sort((a, b) => (ORDEM_TEMP[a.temperatura] ?? 3) - (ORDEM_TEMP[b.temperatura] ?? 3) || String(a.nome).localeCompare(String(b.nome), 'pt-BR'));
  if (!lista.length) return `<div class="card vazio">${q ? 'Ninguém com esse nome, telefone ou bairro.' : 'Sua carteira está vazia.'}</div>`;
  return lista.map((l) => `<a class="card linha-cli" href="#venda/${encodeURIComponent(l.lead_id)}">${avatar(l)}<div class="flex1"><div class="nome">${esc(l.nome)}</div><div class="sub linha1" style="margin:0">${esc([l.bairro, telefoneBonito(l.telefone)].filter(Boolean).join(' · '))}</div></div>${ic('chevron-right')}</a>`).join('');
}

export function telaVendaEscolha(busca = '') {
  return `<main class="wrap sem-tab">
<div class="row entre"><div class="row" style="gap:6px"><button type="button" class="ico-btn" data-acao="fechar-venda" aria-label="Fechar" style="margin-left:-12px">${ic('x')}</button><h1 style="font-size:23px">Registrar venda</h1></div>${tagSync()}</div>
<div class="sub">De quem é a venda?</div>
<button type="button" class="opcao-grande" data-acao="venda-nova" style="margin-top:14px"><span class="og-ic og-lime">${ic('user-plus')}</span><span class="flex1"><b>Cliente novo</b><span>Não está na sua carteira</span></span>${ic('chevron-right')}</button>
<div class="lbl" style="margin-top:18px">Da minha carteira</div>
<div class="inp busca" style="margin-top:0"><label class="sr" for="v-busca">Buscar na carteira</label>${ic('search')}<input id="v-busca" type="search" placeholder="Nome, telefone ou bairro" value="${esc(busca)}" autocomplete="off"></div>
<div id="lista-venda" style="margin-top:10px">${listaVendaCarteira(busca)}</div>
${rodapeDemo()}
</main>`;
}

export function telaVenda(f) {
  const fila = pendentes().length;
  const corrigindo = !!f.corrigirSeq;
  const campo = (id, rot, val, extra = '', classe = '') => `<label class="lbl" for="${id}" style="display:block">${rot}</label><div class="inp ${classe}" id="caixa-${id}"><input id="${id}" value="${esc(val ?? '')}" ${extra}></div>`;
  const cli = f.daCarteira
    ? `<div class="card linha-cli" style="margin-top:12px">${avatar({ nome: f.nomeCarteira || f.nome, temperatura: f.temperatura })}<div class="flex1"><div class="nome">${esc(f.nomeCarteira || f.nome)}</div><div class="sub" style="margin:0">Da sua carteira</div></div>${corrigindo ? '' : '<a href="#venda" class="link-mini" style="margin:0">trocar</a>'}</div>`
    : `<div class="sub" style="margin-top:2px">${ic('user-plus')} Cliente novo</div>`;
  return `<main class="wrap sem-tab">
<div class="row entre"><div class="row" style="gap:6px"><button type="button" class="ico-btn" data-acao="fechar-venda" aria-label="Fechar sem salvar" style="margin-left:-12px">${ic('x')}</button><h1 style="font-size:23px">${corrigindo ? 'Corrigir venda' : 'Registrar venda'}</h1></div>
<span id="tag-fila">${fila ? `<span class="tag t-m tag-topo">${ic('clock')} ${fila} na fila</span>` : (!navigator.onLine ? `<span class="tag t-n tag-topo">${ic('wifi-off')} sem sinal</span>` : '')}</span></div>
${corrigindo && f.motivoRecusa ? `<div class="banner banner-ruim">Recusada: ${esc(textoRecusa(f.motivoRecusa))}. Corrija e salve novamente.</div>` : ''}
${cli}
<form id="form-venda" novalidate autocomplete="off">
<div class="lbl">Tipo</div>
<div class="seg" role="group" aria-label="Tipo da venda">${Object.entries(TIPOS_VENDA).map(([k, t]) => `<button type="button" data-acao="tipo-venda" data-v="${k}" aria-pressed="${(f.tipoVenda || 'nova') === k}">${ic(k === 'nova' ? 'user-plus' : 'arrows-exchange')} ${t}</button>`).join('')}</div>
<div class="card cadastro-venda"><span class="flex1">Cadastro do cliente no site oficial</span>${botaoCadastro('b-dark')}</div>
${campo('v-nome', 'Nome do cliente', f.nome, 'type="text" autocapitalize="words" placeholder="Nome completo"')}
${campo('v-tel', 'Telefone', f.telefoneMascara, 'type="tel" inputmode="numeric" placeholder="(11) 9____-____" aria-describedby="v-tel-ajuda"')}
<div id="v-tel-ajuda" class="ajuda" role="status"></div>
<div class="row" style="gap:10px;align-items:flex-end"><div class="flex1">${campo('v-cpf', 'CPF', f.cpf, `type="text" inputmode="numeric" placeholder="${f.cpfMascaradoAtual ? esc(f.cpfMascaradoAtual) : '000.000.000-00'}" aria-describedby="v-cpf-ajuda"`)}</div><div style="width:42%">${campo('v-mat', 'Matrícula', f.matricula, 'type="text" inputmode="numeric" placeholder="Só números" maxlength="20"')}</div></div>
<div id="v-cpf-ajuda" class="ajuda">${f.cpfMascaradoAtual ? `CPF já registrado (${esc(f.cpfMascaradoAtual)}): só preencha se for outro.` : 'Precisa do CPF ou da matrícula (um dos dois) para achar no CTN.'}</div>
<div class="row" style="gap:10px;align-items:flex-end"><div class="flex1">${campo('v-dia', 'Dia da venda', f.dataVenda, `type="date" max="${esc(f.hoje)}"`)}</div><div class="flex1">${campo('v-hora', 'Hora', f.horaVenda, 'type="time" step="60"')}</div></div>
<details class="recolhe" ${f.ruaTexto || f.rua || f.livre ? 'open' : ''}><summary class="lbl">Endereço (opcional) ${ic('chevron-down')}</summary>${htmlEndereco('v', f)}</details>
${campo('v-email', 'E-mail (opcional)', f.email, 'type="email" inputmode="email" autocapitalize="none" spellcheck="false" placeholder="nome@email.com"')}
<label class="lbl" for="v-obs" style="display:block">Observação (opcional)</label><div class="inp"><textarea id="v-obs" rows="2" placeholder="Ex.: pagou no Pix, 2 dependentes">${esc(f.obs || '')}</textarea></div>
<div class="banner banner-ok" style="font-size:13px">A venda só conta quando aparecer no CTN. Até lá fica <b>venda lançada · aguardando CTN</b>.</div>
<div id="erro-venda" role="alert"></div>
${rodapeDemo()}
</form>
</main>
<div class="fixo-baixo"><button class="btn b-lime" type="submit" form="form-venda">${ic('trophy')} ${corrigindo ? 'Salvar correção' : 'Lançar venda'}</button></div>`;
}

// ---------- Cartão da rota (só dentro do APK; nativo.js) ----------
export function cartaoRota(st) {
  if (!st || !st.disponivel) return '';
  const p = (cond, icone, texto, acao, botao) => (cond ? '' : `<div class="rota-item"><span class="ri-ic">${ic(icone)}</span><span class="flex1">${texto}</span>${acao ? `<button type="button" class="btn btn-p b-dark" data-acao="${acao}">${botao}</button>` : ''}</div>`);
  const problemas = [
    p(st.permissaoLocalizacao === 'sempre' && st.localizacaoPrecisa !== false, 'map-pin', 'Localização: escolha <b>Permitir o tempo todo</b> e <b>local exato</b>', 'rota-permissoes', 'Corrigir'),
    p(st.gpsLigado !== false, 'gps', 'O GPS do celular está desligado', 'rota-config', 'Abrir'),
    p(st.otimizacaoBateriaIgnorada !== false, 'battery-2', 'Bateria: libere o app para não parar a rota', 'rota-bateria', 'Liberar'),
    p(st.economiaBateria !== true, 'battery-2', 'Economia de bateria ligada: desligue no expediente', 'rota-config', 'Abrir'),
    p(st.notificacoes !== false, 'bell', 'Notificações do app desligadas', 'rota-permissoes', 'Corrigir'),
  ].filter(Boolean);
  const ultimo = st.ultimoPonto && data(st.ultimoPonto.em);
  let titulo; let cor;
  if (!st.ativo) { titulo = 'Rota desligada'; cor = 't-q'; }
  else if (st.dentroExpediente === false) { titulo = `Fora do expediente · liga ${esc(st.proximoInicio ? quandoCurto(st.proximoInicio) : `às ${st.inicio || '08:00'}`)}`; cor = 't-n'; }
  else if (problemas.length) { titulo = 'Rota com problema'; cor = 't-m'; }
  else { titulo = 'Rota ligada'; cor = 't-g'; }
  const fila = Number(st.pendentes || 0) + Number(st.estadosPendentes || 0);
  const linha = [ultimo ? `último ponto ${hora(ultimo)}` : 'sem ponto ainda', fila ? `${fila} na fila` : 'nada na fila', st.temRede === false ? 'sem internet (fica guardado e é enviado depois)' : ''].filter(Boolean).join(' · ');
  return `<div class="card rota-card" style="margin-top:12px"><div class="row entre" style="padding:12px 16px 4px"><span class="tag ${cor}" style="margin:0;padding:5px 10px;font-size:12.5px">${ic('route')} ${titulo}</span>${st.ativo ? `<button type="button" class="link-mini" data-acao="rota-enviar" style="margin:0">Enviar agora</button>` : `<button type="button" class="btn btn-p b-lime" style="width:auto;min-height:40px" data-acao="rota-ligar">Ligar</button>`}</div>
<div class="sub" style="padding:0 16px 10px;font-size:12.5px">${esc(linha)}${st.ultimoErro ? ` · ${esc(st.ultimoErro)}` : ''}</div>${problemas.join('')}</div>`;
}

// ---------- 6. Eu ----------
export function telaEu(permissaoLembrete) {
  const v = E.sessao?.vendedor || {};
  const atv = ativos().length;
  const t = teto();
  const p = pendentes().length;
  const r = recusados();
  const situacao = E.demo ? 'Demonstração (não envia)' : E.sincronizando ? 'Enviando…' : navigator.onLine ? 'Com sinal' : 'Sem sinal';
  const lemb = { granted: 'Ligados', denied: 'Bloqueados', default: 'Ligar', indisponivel: 'Não há' }[permissaoLembrete] || '';
  return `<main class="wrap">
<div class="row entre"><div><h1>${ehLider() ? 'Minha carteira' : 'Eu'}</h1><div class="sub">Só você vê estes números</div></div><div class="av" style="width:52px;height:52px;border-radius:18px;background:#0F3D2E;color:#C8F04D;font-size:18px" aria-hidden="true">${esc(iniciais(v.nome || v.chave))}</div></div>
<div id="cartao-rota"></div>
${cardVendas({ comFaltam: true })}
<div class="card" style="margin-top:10px;padding:13px 16px"><div class="row entre"><b style="font-size:14px">Carteira ativa</b><span style="font-size:13px;color:#5E6F65">${atv} de ${t}</span></div><div class="bar" style="margin-top:8px"><i style="width:${Math.min(100, Math.round((atv / t) * 100))}%;${atv > t ? 'background:#E5533D' : ''}"></i></div></div>

<div class="card lista-conta" style="margin-top:10px"><a href="#vendas" data-eu="vendas">${ic('trophy')}<span class="flex1" style="font-weight:600">Vendas</span><span class="val">${esc(resumoVendasEu())}</span>${ic('chevron-right')}</a></div>

<div class="lbl">Envio para o sistema</div>
<div class="card lista-conta">
<div>${ic(navigator.onLine ? 'wifi' : 'wifi-off')}<span class="flex1" style="font-weight:600">Situação</span><span class="val">${esc(situacao)}</span></div>
<div>${ic('cloud-upload')}<span class="flex1" style="font-weight:600">Último envio</span><span class="val">${E.ultimoSync ? esc(quandoHistorico(E.ultimoSync)) : 'ainda não'}</span></div>
<div>${ic('clock')}<span class="flex1" style="font-weight:600">Itens na fila</span><span class="val" style="${p ? 'color:#8A5A00;font-weight:700' : ''}">${p}</span></div>
${r.length ? `<div>${ic('alert-circle')}<span class="flex1" style="font-weight:600">Para corrigir</span><span class="val" style="color:#A8301F;font-weight:700">${r.length}</span></div>` : ''}
</div>
${E.ultimoErro && !E.demo ? `<div class="banner banner-alerta">${esc(E.ultimoErro)}</div>` : ''}
${E.precisaSenha && !E.demo ? `<div class="banner banner-alerta">Sessão expirada: o que você registrar fica guardado no celular. Com sinal, digite a senha para enviar. <button type="button" class="link-mini" data-acao="digitar-senha">Digitar senha</button></div>` : ''}
${E.persistido === false && !E.demo ? `<div class="banner banner-alerta">${ic('alert-triangle')} Este navegador pode apagar os dados do app se o celular ficar sem espaço. Envie a fila sempre que tiver sinal e instale o app na tela inicial.</div>` : ''}
<button type="button" class="btn b-dark" style="margin-top:10px" data-acao="enviar" ${E.sincronizando ? 'disabled' : ''}>${ic('send')} Enviar agora</button>

${r.length ? `<div class="lbl" style="color:#A8301F">Precisam de você</div>${r.map((ev) => `<div class="card" style="padding:12px 16px;margin-bottom:8px"><div style="font-weight:700">${esc(ev.tipo === 'lead_novo' ? `Lead novo: ${ev.nome || ''}` : rotuloEvento(ev))}</div><div class="sub" style="margin:2px 0 8px">${esc(ev._mensagem || textoRecusa(ev._motivo))}</div><div class="row" style="gap:8px">${ev.tipo === 'lead_novo' ? `<button type="button" class="btn btn-p b-dark" data-acao="corrigir" data-seq="${ev.seq}">${ic('pencil')} Corrigir</button>` : ev.tipo === 'venda' ? `<button type="button" class="btn btn-p b-dark" data-acao="corrigir-venda" data-seq="${ev.seq}">${ic('pencil')} Corrigir</button>` : ''}<button type="button" class="btn btn-p b-perigo" data-acao="descartar" data-seq="${ev.seq}">${ic('trash')} Descartar</button></div></div>`).join('')}` : ''}

<div class="lbl">Minha conta</div>
<div class="card lista-conta">
<div>${ic('user')}<span class="flex1" style="font-weight:600">${esc(v.nome || '')}</span><span class="val">${esc(v.chave || '')}</span></div>
<div>${ic('map-pin')}<span class="flex1" style="font-weight:600">Unidade</span><span class="val">${esc(v.unidade || '')}</span></div>
<button type="button" data-acao="lembretes">${ic('bell')}<span class="flex1" style="font-weight:600">Lembretes</span><span class="val">${esc(lemb)}</span></button>
<div>${ic('device-mobile')}<span class="flex1" style="font-weight:600">Versão do app</span><span class="val">${esc(VERSAO)}</span></div>
${E.persistido != null && !E.demo ? `<div>${ic(E.persistido ? 'shield-check' : 'alert-triangle')}<span class="flex1" style="font-weight:600">Dados no celular</span><span class="val">${E.persistido ? 'protegidos' : 'podem ser apagados'}</span></div>` : ''}
${ehLider() ? `<a href="#lider/hoje">${ic('layout-dashboard')}<span class="flex1" style="font-weight:600">Voltar ao sistema do líder</span></a>` : `<button type="button" data-acao="sair">${ic('logout', 'ic-ruim')}<span class="flex1" style="font-weight:600;color:#A8301F">Sair</span></button>`}
</div>
${rodapeDemo()}
</main>${tabbar('eu')}`;
}

/** 18.2: linha Vendas da tela Eu: quantas vendas do mês estão com documentação pendente. */
function resumoVendasEu() {
  const c = contar(doMes(minhasVendas(), mesDe()));
  // sem número de vendas aqui: o cartão acima já mostra as confirmadas (lançadas não se somam a elas)
  return c.pendentes ? `${c.pendentes} com documentação pendente` : 'documentação em dia';
}

function rotuloEvento(ev) {
  const l = carteira().find((x) => x.lead_id === ev.lead_id);
  const nome = l ? l.nome : (ev.nome || 'lead');
  const t = { contato: 'Contato', cheguei: 'Cheguei', agendar: 'Retorno', temperatura: 'Temperatura', desfecho: 'Desfecho', editar: 'Correção', venda: 'Venda', porta: 'Visita registrada', rua_concluida: 'Rua concluída', rua_reaberta: 'Rua reaberta' }[ev.tipo] || ev.tipo;
  if (ev.tipo === 'porta' && !l) return `${t} · nº ${ev.numero || ''}${ev.m ? ` · ${ev.m}` : ''}`;
  if (ev.tipo === 'rua_concluida' || ev.tipo === 'rua_reaberta') return t;
  if (ev.tipo === 'regularizacao') return `Regularização de mensalidade · ${ev.matricula || ''}`; // 15.2 (v0.7.1)
  if (ev.tipo === 'consulta_pedido') return `Pedido de consulta · ${ev.paciente_nome || ''}`; // 16.2 (v0.8)
  if (ev.tipo === 'venda_docs') return `Documentação da venda · ${nome}`; // 18.2 (v0.8.3)
  return `${t} · ${nome}`;
}
