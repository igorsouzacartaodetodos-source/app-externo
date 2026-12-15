// Telas (HTML em texto). Visual igual aos modelos a1 (Meu dia), a2 (Anotar), a3 (Carteira), a4 (Ficha) e a7 (Eu).
// Os cliques são tratados no app.js pelos atributos data-acao.
import { ic } from './icones.js';
import { E, carteira, ativos, teto, metaSemana, pendentes, recusados, textoRecusa, MEIOS, TEMPS } from './estado.js';
import { VERSAO, VIDA_UTIL_DIAS, AVISO_VENDEDOR_DIA } from './config.js';
import { esc, iniciais, data, mesmoDia, hora, diaLongo, diaCurto, amanhaDe, quandoCurto, quandoHistorico, telefoneBonito, plural, nomeDia } from './util.js';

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

function tabbar(aba) {
  const item = (id, icone, txt) => `<a href="#${id}" class="${aba === id ? 'on' : ''}" ${aba === id ? 'aria-current="page"' : ''}>${ic(icone)}${txt}</a>`;
  return `<nav class="tab" aria-label="Abas">${item('dia', 'calendar-event', 'Meu dia')}${item('carteira', 'address-book', 'Carteira')}<a href="#anotar" class="fab" aria-label="Anotar lead">${ic('plus')}</a>${item('eu', 'user', 'Eu')}</nav>`;
}

function cardVendas({ comFaltam = true } = {}) {
  const mes = Number(E.resumo.vendas_confirmadas_mes) || 0;
  const sem = Number(E.resumo.vendas_confirmadas_semana) || 0;
  const meta = metaSemana();
  const faltam = Math.max(0, meta - sem);
  const pct = Math.min(100, Math.round((sem / meta) * 100));
  const aguard = Number(E.resumo.fechou_aguardando_ctn) || 0;
  return `<div class="card" style="background:#0F3D2E;color:#fff;margin-top:14px;padding:16px 18px">
<div class="row entre" style="align-items:flex-end"><div><div style="font-size:12.5px;color:#B9D3C4">Vendas no mês</div><div style="font-size:40px;font-weight:700;line-height:1.05">${mes}</div></div>
<div style="text-align:right"><div style="font-size:12.5px;color:#B9D3C4">Esta semana</div><div style="font-size:22px;font-weight:700">${sem} <span style="font-size:14px;font-weight:500;color:#B9D3C4">de ${meta}</span></div></div></div>
<div class="bar" style="background:rgba(255,255,255,.18);margin-top:12px" role="progressbar" aria-label="Vendas da semana" aria-valuenow="${sem}" aria-valuemax="${meta}"><i style="width:${pct}%;background:#C8F04D"></i></div>
${comFaltam ? `<div style="font-size:13px;color:#DDEBE2;margin-top:8px">${faltam ? `Faltam <b style="color:#C8F04D">${plural(faltam, 'venda', 'vendas')}</b> na semana` : '<b style="color:#C8F04D">Meta da semana batida</b>'}</div>` : ''}
${aguard ? `<div style="font-size:12.5px;color:#B9D3C4;margin-top:4px">${plural(aguard, 'fechou e aguarda', 'fecharam e aguardam')} CPF no CTN</div>` : ''}
</div>`;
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
  return h;
}

function linhaContato(l) {
  const d = Number(l.dias_sem_contato || 0);
  if (l._pend && l.historico?.length === 1 && l.historico[0].tipo === 'lead_novo') return 'anotado agora';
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
function cardRetorno(l, aberto) {
  const d = data(l.voltar_em);
  const passou = d && d < new Date();
  const tipo = (MEIOS[l.voltar_tipo] || '').toLowerCase();
  const local = l.endereco ? `${l.endereco} · ${l.bairro}` : `${l.bairro}${tipo && tipo !== 'visita' ? ` · ${tipo === 'whatsapp' ? 'chamar no WhatsApp' : 'ligar'}` : tipo ? ` · ${tipo}` : ''}`;
  const topo = `<a href="#lead/${encodeURIComponent(l.lead_id)}" class="row" style="padding:${aberto ? '13px 16px 0' : '12px 16px'}">${avatar(l)}<div class="flex1"><div class="nome">${esc(l.nome)}</div><div class="sub linha1" style="margin:0">${esc(local)}</div></div><div style="text-align:right"><div style="font-weight:700;font-size:17px;${passou ? 'color:#8A9A90;text-decoration:line-through' : ''}">${d ? hora(d) : ''}</div>${aberto && tipo ? `<div class="sub" style="margin:0;font-size:12px">${esc(tipo)}</div>` : ''}</div></a>`;
  if (!aberto) return `<div class="card" style="margin-bottom:10px"><div class="faixa" style="background:${COR[l.temperatura] || '#CBD6C8'}"></div>${topo}</div>`;
  return `<div class="card" style="margin-bottom:10px"><div class="faixa" style="background:${COR[l.temperatura] || '#CBD6C8'}"></div>${topo}
<div style="padding:9px 16px 13px">${tagTemp(l.temperatura)}<span class="tag t-n">vence em ${plural(Number(l.dias_para_vencer ?? 0), 'dia útil', 'dias úteis')}</span>${marcas(l)}</div>
<div class="act"><a href="tel:${esc(l.telefone)}" aria-label="Ligar para ${esc(l.nome)}">${ic('phone')} Ligar</a><a href="${zap(l.telefone)}" target="_blank" rel="noopener" aria-label="Abrir WhatsApp de ${esc(l.nome)}">${ic('brand-whatsapp')} WhatsApp</a><button type="button" data-acao="cheguei" data-id="${esc(l.lead_id)}">${ic('current-location')} Cheguei</button></div></div>`;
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
${cardVendas()}
<a href="#anotar" class="btn b-lime" style="margin-top:12px">${ic('plus')} Anotar lead</a>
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
  // Hoje, Amanhã e o próximo dia útil depois de amanhã (como "Sex 18" no modelo).
  const hoje = new Date();
  const am = amanhaDe(hoje);
  const terceiro = amanhaDe(am);
  while (terceiro.getDay() === 0 || terceiro.getDay() === 6) terceiro.setDate(terceiro.getDate() + 1);
  return [{ id: 'hoje', txt: 'Hoje', d: hoje }, { id: 'amanha', txt: 'Amanhã', d: am }, { id: 'dia3', txt: diaCurto(terceiro), d: terceiro }];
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
<div class="row entre"><div class="row" style="gap:6px"><a href="#dia" class="ico-btn" aria-label="Fechar sem salvar" style="margin-left:-12px">${ic('x')}</a><h1 style="font-size:23px">${corrigindo ? 'Corrigir lead' : 'Anotar lead'}</h1></div>
<span id="tag-fila">${fila ? `<span class="tag t-m tag-topo">${ic('clock')} ${fila} na fila</span>` : (!navigator.onLine ? `<span class="tag t-n tag-topo">${ic('wifi-off')} sem sinal</span>` : '')}</span></div>
${corrigindo && f.motivoRecusa ? `<div class="banner banner-ruim">Recusado: ${esc(textoRecusa(f.motivoRecusa))}. Corrija e salve de novo.</div>` : ''}
<form id="form-lead" novalidate autocomplete="off">
<label class="lbl" for="f-tel" style="display:block">Telefone</label>
<div class="inp grande" id="caixa-tel"><input id="f-tel" type="tel" inputmode="numeric" placeholder="(11) 9____-____" value="${esc(f.telefoneMascara || '')}" aria-describedby="tel-ajuda"><span id="tel-ico"></span></div>
<div id="tel-ajuda" class="ajuda" role="status"></div>
<label class="lbl" for="f-nome" style="display:block">Nome</label>
<div class="inp" id="caixa-nome"><input id="f-nome" type="text" autocapitalize="words" autocomplete="off" placeholder="Nome do cliente" value="${esc(f.nome || '')}"></div>
<label class="lbl" for="f-bairro" style="display:block">Bairro</label>
<div class="inp" id="caixa-bairro"><input id="f-bairro" type="text" autocapitalize="words" placeholder="Digite ou escolha" value="${esc(f.bairro || '')}"><span id="gps-status" style="font-size:13px;font-weight:700;color:#0F6B45;white-space:nowrap"></span></div>
${E.bairros.length ? `<div class="chips rola" style="margin-top:8px" role="group" aria-label="Bairros usados por último">${E.bairros.map((b) => `<button type="button" class="chip" data-acao="bairro" data-bairro="${esc(b)}">${esc(b)}</button>`).join('')}</div>` : ''}
<div class="lbl">Temperatura</div>
<div class="seg" role="group" aria-label="Temperatura" id="grupo-temp">${temp('quente', 'sq', 'flame')}${temp('morno', 'sm')}${temp('frio', 'sf')}</div>
<div class="lbl">Voltar quando</div>
${blocoQuando('vq', { dia: f.dia, hora: f.hora, minuto: f.minuto, tipo: f.tipo, dataOutro: f.dataOutro })}
<button type="button" class="linha-chave" role="switch" aria-checked="${!!f.autorizou}" aria-label="Autorizou contato por WhatsApp e ligação" data-acao="autorizou"><span style="font-size:14px;line-height:1.3">Autorizou contato por WhatsApp e ligação</span><span class="chave" aria-hidden="true"></span></button>
<div class="lbl">Onde</div>
<div class="seg" role="group" aria-label="Canal">${['Externo (rua)', 'Externo (ponto fixo)'].map((c) => `<button type="button" data-acao="canal" data-canal="${esc(c)}" aria-pressed="${f.canal === c}">${ic(c.includes('rua') ? 'walk' : 'building-store')} ${c.includes('rua') ? 'Rua' : 'Ponto fixo'}</button>`).join('')}</div>
<button type="button" class="inp" data-acao="opcionais" aria-expanded="${!!opc}" aria-controls="opcionais" style="margin-top:12px;width:100%;color:#5E6F65;font-size:14px;font-weight:600"><span>${ic('plus')} Endereço, CPF, dependentes, necessidade</span>${ic(opc ? 'chevron-up' : 'chevron-down')}</button>
<div id="opcionais" ${opc ? '' : 'hidden'}>
<label class="lbl" for="f-end" style="display:block">Endereço</label><div class="inp"><input id="f-end" type="text" placeholder="Rua e número" value="${esc(f.endereco || '')}"></div>
<label class="lbl" for="f-cpf" style="display:block">CPF</label><div class="inp" id="caixa-cpf"><input id="f-cpf" type="text" inputmode="numeric" placeholder="000.000.000-00" value="${esc(f.cpf || '')}" aria-describedby="cpf-ajuda"></div><div id="cpf-ajuda" class="ajuda"></div>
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

function cardCarteira(l, estilo) {
  const href = `href="#lead/${encodeURIComponent(l.lead_id)}"`;
  if (estilo === 'retorno') {
    return `<a class="card lead-card" ${href}><div class="row">${avatar(l)}<div class="flex1"><div class="nome">${esc(l.nome)}</div><div class="sub linha1" style="margin:0">${esc(l.bairro)}</div>${marcas(l) ? `<div style="margin-top:6px">${marcas(l)}</div>` : ''}</div><div style="text-align:right"><div style="font-weight:700;white-space:nowrap">${esc(quandoCurto(l.voltar_em))}</div>${tagTemp(l.temperatura).replace('class="tag', 'style="margin:4px 0 0" class="tag')}</div></div></a>`;
  }
  const sub = l.status === 'fechou' ? 'aguardando CPF no CTN' : l.status === 'venda_confirmada' ? 'venda confirmada' : linhaContato(l);
  return `<a class="card lead-card" ${href}><div class="row">${avatar(l)}<div class="flex1"><div class="nome">${esc(l.nome)}</div><div class="sub linha1" style="margin:0">${esc(l.bairro)} · ${esc(sub)}</div></div>${tagTemp(l.temperatura).replace('class="tag', 'style="margin:0" class="tag')}</div>
${marcas(l) ? `<div style="margin-top:8px">${marcas(l)}</div>` : ''}${visivelAtivo(l) ? barraVida(l) : ''}</a>`;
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
    const fech = todos.filter((l) => l.status === 'fechou' || l.status === 'venda_confirmada');
    if (rec.length) corpo += `<div class="lbl" style="color:#A8301F">Para corrigir</div>${rec.map((l) => cardCarteira(l)).join('')}`;
    if (vence.length) corpo += `<div class="lbl" style="margin-top:6px">Vencem logo</div>${vence.map((l) => cardCarteira(l)).join('')}`;
    if (ret.length) corpo += `<div class="lbl">Retorno marcado</div>${ret.map((l) => cardCarteira(l, 'retorno')).join('')}`;
    if (resto.length) corpo += `<div class="lbl">Demais</div>${resto.map((l) => cardCarteira(l)).join('')}`;
    if (fech.length) corpo += `<div class="lbl">Fechou · aguardando CTN</div>${fech.map((l) => cardCarteira(l)).join('')}`;
    if (!todos.length) corpo = `<div class="card vazio" style="margin-top:14px">Carteira vazia. Toque em <b>+</b> para anotar o primeiro lead.</div>`;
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
  const local = [l.endereco, l.bairro].filter(Boolean).join(' · ');
  const hist = (l.historico || []).map((h, i) => `<div><div class="ponto" style="${i === 0 ? '' : 'background:#C9D4C6'}"></div><div><div class="t">${esc(h.texto)}</div><div class="sub" style="margin:0;font-size:12.5px">${esc(quandoHistorico(h.em))}${h._fila ? ' · na fila' : ''}</div></div></div>`).join('');

  return `<main class="wrap"${aberto ? ' style="padding-bottom:140px"' : ''}>
<div class="topo-volta"><button type="button" class="ico-btn" data-acao="voltar" aria-label="Voltar" style="margin-left:-12px">${ic('chevron-left')}</button><div style="font-weight:700;font-size:16px">Lead</div><button type="button" class="ico-btn" data-acao="editar" data-id="${esc(l.lead_id)}" aria-label="Corrigir dados do lead" style="margin-right:-12px">${ic('dots')}</button></div>
${l._recusado ? `<div class="banner banner-ruim"><b>Recusado:</b> ${esc(textoRecusa(l._recusado))}.<div class="row" style="margin-top:10px;gap:8px"><button type="button" class="btn btn-p b-dark" data-acao="corrigir" data-seq="${l._seqNovo}">${ic('pencil')} Corrigir</button><button type="button" class="btn btn-p b-perigo" data-acao="descartar" data-seq="${l._seqNovo}">${ic('trash')} Descartar</button></div></div>` : ''}
${l.status === 'conflito' ? '<div class="banner banner-alerta">Este telefone também foi anotado por outro vendedor. <b>Aguardando o líder.</b></div>' : ''}
<div class="card" style="margin-top:12px;padding:18px;text-align:center">
${avatar(l, 'style="width:64px;height:64px;border-radius:20px;font-size:22px;margin:0 auto"')}
<div style="font-size:22px;font-weight:700;margin-top:10px">${esc(l.nome)}</div>
<div class="sub">${esc(local)}</div>
<div class="sub" style="margin-top:2px">${esc(telefoneBonito(l.telefone))}${l.cpf_mascarado ? ` · CPF ${esc(l.cpf_mascarado)}` : ''}</div>
<div style="margin-top:8px">${tagTemp(l.temperatura)}${l.autorizou_contato ? '<span class="tag t-g">autorizou contato</span>' : '<span class="tag t-n">não autorizou contato</span>'}${l._pend ? `<span class="tag t-n">${ic('clock')} ${l._pend} na fila</span>` : ''}</div>
<div class="row" style="margin-top:14px;gap:10px"><a class="btn b-out btn-p flex1" href="tel:${esc(l.telefone)}">${ic('phone')} Ligar</a><a class="btn b-out btn-p flex1" href="${zap(l.telefone)}" target="_blank" rel="noopener">${ic('brand-whatsapp')} WhatsApp</a></div></div>
${l.status === 'fechou' ? `<div class="card" style="margin-top:12px;padding:14px 16px;background:#F3FBD9"><div class="row" style="gap:10px"><span style="font-size:24px;color:#4E6B00">${ic('trophy')}</span><div><b style="font-size:15px">Fechou · aguardando CPF no CTN</b><div class="sub" style="margin:2px 0 0">A venda só conta quando o CPF aparecer no CTN.</div></div></div></div>` : ''}
${l.status === 'venda_confirmada' ? `<div class="card" style="margin-top:12px;padding:14px 16px;background:#E4F3E8"><b style="font-size:15px;color:#14532D">${ic('circle-check')} Venda confirmada no CTN</b></div>` : ''}
${aberto ? `<div class="card" style="margin-top:12px;padding:14px 16px">
<div class="row entre"><b style="font-size:14px">Vida útil</b><span style="font-size:13px;color:#5E6F65">dia ${diaN} de ${VIDA_UTIL_DIAS} úteis</span></div>
<div class="bar" style="margin-top:9px"><i style="width:${Math.max(4, diaN * 10)}%;background:${c.barra}"></i></div>
<div class="sub" style="margin-top:7px;font-size:12.5px">Cada contato válido renova.${vence ? ` Vence ${mesmoDia(vence, new Date()) ? 'hoje' : `${nomeDia(vence)}, ${vence.getDate()}`}.` : ''}</div></div>
<div class="card" style="margin-top:10px;padding:12px 16px"><div class="row entre"><div><b style="font-size:14px">Retorno</b><div class="sub" style="margin:2px 0 0">${ret ? `${esc(quandoCurto(l.voltar_em))} · ${esc((MEIOS[l.voltar_tipo] || '').toLowerCase())}` : 'Nenhum marcado'}</div></div><button type="button" class="btn btn-p b-out" style="width:auto" data-acao="agendar" data-id="${esc(l.lead_id)}">${ic('calendar')} ${ret ? 'Mudar' : 'Marcar'}</button></div></div>
<div class="lbl">Temperatura</div>
<div class="seg" role="group" aria-label="Trocar temperatura">${['quente', 'morno', 'frio'].map((k) => `<button type="button" class="s${letra(k)}" data-acao="trocar-temp" data-id="${esc(l.lead_id)}" data-temp="${k}" aria-pressed="${l.temperatura === k}">${k === 'quente' ? ic('flame') : ''} ${TEMPS[k]}</button>`).join('')}</div>` : ''}
<div class="lbl">Histórico</div>
<div class="tl">${hist || '<div class="sub">Sem histórico ainda.</div>'}</div>
${aberto ? `<div class="lbl">Como terminou a visita?</div>
<div class="chips"><button type="button" class="chip" data-acao="fechou" data-id="${esc(l.lead_id)}">Fechou</button><button type="button" class="chip" data-acao="agendar" data-id="${esc(l.lead_id)}">Volto outro dia</button><button type="button" class="chip" data-acao="perdido" data-id="${esc(l.lead_id)}">Perdido</button><button type="button" class="chip" data-acao="nao-achei" data-id="${esc(l.lead_id)}">Não achei</button></div>` : ''}
${rodapeDemo()}
</main>
${aberto ? `<div class="tab acoes"><button type="button" class="btn b-dark" data-acao="cheguei" data-id="${esc(l.lead_id)}">${ic('current-location')} Cheguei</button><button type="button" class="btn b-lime" data-acao="registrar" data-id="${esc(l.lead_id)}">${ic('circle-check')} Registrar</button></div>` : tabbar('carteira')}`;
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
<div class="row entre"><div><h1>Eu</h1><div class="sub">Só você vê estes números</div></div><div class="av" style="width:52px;height:52px;border-radius:18px;background:#0F3D2E;color:#C8F04D;font-size:18px" aria-hidden="true">${esc(iniciais(v.nome || v.chave))}</div></div>
${cardVendas({ comFaltam: true })}
<div class="card" style="margin-top:10px;padding:13px 16px"><div class="row entre"><b style="font-size:14px">Carteira ativa</b><span style="font-size:13px;color:#5E6F65">${atv} de ${t}</span></div><div class="bar" style="margin-top:8px"><i style="width:${Math.min(100, Math.round((atv / t) * 100))}%;${atv > t ? 'background:#E5533D' : ''}"></i></div></div>

<div class="lbl">Envio para o sistema</div>
<div class="card lista-conta">
<div>${ic(navigator.onLine ? 'wifi' : 'wifi-off')}<span class="flex1" style="font-weight:600">Situação</span><span class="val">${esc(situacao)}</span></div>
<div>${ic('cloud-upload')}<span class="flex1" style="font-weight:600">Último envio</span><span class="val">${E.ultimoSync ? esc(quandoHistorico(E.ultimoSync)) : 'ainda não'}</span></div>
<div>${ic('clock')}<span class="flex1" style="font-weight:600">Itens na fila</span><span class="val" style="${p ? 'color:#8A5A00;font-weight:700' : ''}">${p}</span></div>
${r.length ? `<div>${ic('alert-circle')}<span class="flex1" style="font-weight:600">Para corrigir</span><span class="val" style="color:#A8301F;font-weight:700">${r.length}</span></div>` : ''}
</div>
${E.ultimoErro && !E.demo ? `<div class="banner banner-alerta">${esc(E.ultimoErro)}</div>` : ''}
<button type="button" class="btn b-dark" style="margin-top:10px" data-acao="enviar" ${E.sincronizando ? 'disabled' : ''}>${ic('send')} Enviar agora</button>

${r.length ? `<div class="lbl" style="color:#A8301F">Precisam de você</div>${r.map((ev) => `<div class="card" style="padding:12px 16px;margin-bottom:8px"><div style="font-weight:700">${esc(ev.tipo === 'lead_novo' ? `Lead novo: ${ev.nome || ''}` : rotuloEvento(ev))}</div><div class="sub" style="margin:2px 0 8px">${esc(textoRecusa(ev._motivo))}</div><div class="row" style="gap:8px">${ev.tipo === 'lead_novo' ? `<button type="button" class="btn btn-p b-dark" data-acao="corrigir" data-seq="${ev.seq}">${ic('pencil')} Corrigir</button>` : ''}<button type="button" class="btn btn-p b-perigo" data-acao="descartar" data-seq="${ev.seq}">${ic('trash')} Descartar</button></div></div>`).join('')}` : ''}

<div class="lbl">Minha conta</div>
<div class="card lista-conta">
<div>${ic('user')}<span class="flex1" style="font-weight:600">${esc(v.nome || '')}</span><span class="val">${esc(v.chave || '')}</span></div>
<div>${ic('map-pin')}<span class="flex1" style="font-weight:600">Unidade</span><span class="val">${esc(v.unidade || '')}</span></div>
<button type="button" data-acao="lembretes">${ic('bell')}<span class="flex1" style="font-weight:600">Lembretes</span><span class="val">${esc(lemb)}</span></button>
<div>${ic('device-mobile')}<span class="flex1" style="font-weight:600">Versão do app</span><span class="val">${esc(VERSAO)}</span></div>
<button type="button" data-acao="sair">${ic('logout', 'ic-ruim')}<span class="flex1" style="font-weight:600;color:#A8301F">Sair</span></button>
</div>
${rodapeDemo()}
</main>${tabbar('eu')}`;
}

function rotuloEvento(ev) {
  const l = carteira().find((x) => x.lead_id === ev.lead_id);
  const nome = l ? l.nome : 'lead';
  const t = { contato: 'Contato', cheguei: 'Cheguei', agendar: 'Retorno', temperatura: 'Temperatura', desfecho: 'Desfecho', editar: 'Correção' }[ev.tipo] || ev.tipo;
  return `${t} · ${nome}`;
}
