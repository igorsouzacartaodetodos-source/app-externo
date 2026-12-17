// Telas das portas perto (v0.6, contrato 14.2 a 14.5): "Ruas perto" (mapa + lista por rua com o contador) e a ficha do CTN.
// Só HTML e o mapa (Leaflet). Os cliques são tratados no app.js (atributos data-acao). As portas vêm da memória (portas.js).
import { ic } from './icones.js';
import { esc, data, hora, mesmoDia, telefoneBonito, quandoHistorico, soDigitos } from './util.js';
import { E, linkCadastro, ruasDoDia, regularizacaoAtiva, RESULTADOS_REG, consultasAtivas, consultasDoVendedor } from './estado.js';
import { htmlCartaoConsultasFicha } from './consultas.js';
import { SITUACAO, textoSituacao } from './comprovante.js';
import { textoDistancia } from './ordem.js';
import {
  memoriaPortas, temPortas, portaPorMatricula, ruaDaMemoria, categoria, motivoNaoVisitar, batida, resumoPortas,
  textoContadorRua, textoProvaSocial, RESULTADOS_PORTA, textoSituacaoRua, cpfVisto, memoriaRuasDia, ruaCarregada, portaDasRuasDia,
} from './portas.js';
import { carregarLeaflet } from './mapa.js';
import { cepBonito, carregarRuas } from './ruas.js';
import { tabbar } from './telas.js';

/** Estado da tela (não guarda porta nenhuma: só o que está aberto e se está carregando). */
export const UIP = { etapa: '', erro: '', abertas: new Set(), abriuPrimeira: false };
/** Estado da tela Ruas do dia (14.11 item 6): o mesmo jeito, outra memória. */
export const UIR = { etapa: '', erro: '', abertas: new Set(), abriuPrimeira: false, pedidas: new Set(), ordem: null };
/** 15.2: regularizações registradas nesta sessão (matrícula → resultado), para a ficha mostrar o que já foi feito hoje. */
export const REG = new Map();

const zap = (tel) => `https://wa.me/55${encodeURIComponent(tel || '')}`;
const rodapeDemo = () => (E.demo ? '<div class="sub" style="text-align:center;margin-top:18px">Demonstração · dados fictícios</div>' : '');
const CAT = {
  alvo: ['Ex-filiado elegível', 'tag-ouro'],
  filiado: ['Filiado', 't-g'],
  nao_visitar: ['Não elegível', 't-n'],
};
const ST_CTN = { filiado: 'Filiado ativo', ex: 'Ex-filiado', migrado: 'Migrado' };
const dataBR = (txt) => { const d = data(txt); return d ? `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}` : ''; };
function idade(txt) {
  const d = data(txt); if (!d) return null;
  const h = new Date(); let a = h.getFullYear() - d.getFullYear();
  if (h.getMonth() < d.getMonth() || (h.getMonth() === d.getMonth() && h.getDate() < d.getDate())) a--;
  return a >= 0 && a < 130 ? a : null;
}
function quandoBatida(b) {
  const d = data(b && b.em); if (!d) return '';
  return mesmoDia(d, new Date()) ? `hoje ${hora(d)}` : quandoHistorico(b.em).replace(' · ', ' ');
}
export const textoBatida = (b) => (b && b.resultado ? `${(RESULTADOS_PORTA[b.resultado] || [b.resultado])[0]} · ${quandoBatida(b)}${b.vendedor_nome ? ` · ${b.vendedor_nome}` : ''}` : '');
const tagCat = (p) => { const [t, c] = CAT[categoria(p)]; return `<span class="tag ${c}">${esc(t)}</span>`; };
const numOrdem = (p) => parseInt(String(p.num || '').replace(/\D/g, ''), 10) || 0;

// ---------- 1. Ruas perto ----------
const ORDEM_SIT = { em_andamento: 0, reabrir: 1, nao_iniciada: 2, concluida: 3 };
function ruasOrdenadas(mem) {
  return mem.ruas.slice().sort((a, b) => {
    const pa = a.progresso || {}; const pb = b.progresso || {};
    return (ORDEM_SIT[pa.situacao] ?? 2) - (ORDEM_SIT[pb.situacao] ?? 2) || Number(pb.alvos_faltam ?? b.alvos ?? 0) - Number(pa.alvos_faltam ?? a.alvos ?? 0) || String(a.rua).localeCompare(String(b.rua), 'pt-BR');
  });
}

function linhaPorta(p) {
  const c = categoria(p);
  const b = batida(p);
  let detalhe;
  if (c === 'nao_visitar') detalhe = `Não elegível · ${motivoNaoVisitar(p)}`;
  else if (b) detalhe = `Visitada · ${textoBatida(p.ultima_batida)}`;
  else detalhe = c === 'alvo' ? 'Ex-filiado elegível' : 'Filiado';
  return `<a href="#porta/${encodeURIComponent(p.m)}" class="porta-linha">
<span class="pp pp-${c}${b ? ' pp-batida' : ''}" aria-hidden="true">${b ? ic('check') : ''}</span>
<span class="flex1"><b>Nº ${esc(p.num || 's/n')}${p.comp ? ` · ${esc(p.comp)}` : ''} · ${esc(p.n || '')}</b><span class="sub linha1">${esc(p.m)} · ${esc(detalhe)}</span></span>${ic('chevron-right')}</a>`;
}

function cartaoRua(rua, mem, ui = UIP) {
  const pr = rua.progresso || {};
  const total = Number(pr.alvos_total ?? rua.alvos ?? 0);
  const feitos = Number(pr.alvos_batidos || 0);
  const pctRua = total ? Math.min(100, Math.round((feitos / total) * 100)) : 0;
  // a situação já vai na etiqueta ao lado: o contador não repete "concluída" / "revisita recomendada"
  const [nome, ...resto] = textoContadorRua(rua).split(' · ').filter((x) => x !== 'concluída' && x !== 'revisita recomendada');
  const aberta = ui.abertas.has(Number(rua.r));
  const doDia = ui === UIR;
  const portas = mem.portas.filter((p) => Number(p.r) === Number(rua.r))
    .sort((a, b) => (categoria(a) === 'nao_visitar') - (categoria(b) === 'nao_visitar') || numOrdem(a) - numOrdem(b));
  const prova = textoProvaSocial(rua);
  const sit = pr.situacao || 'nao_iniciada';
  const ord = doDia && UIR.ordem ? UIR.ordem.lista.find((o) => Number(o.r) === Number(rua.r)) : null;
  const tagSit = sit === 'concluida' ? '<span class="tag t-g">Concluída</span>' : sit === 'em_andamento' ? '<span class="tag t-m">Em andamento</span>' : sit === 'reabrir' ? '<span class="tag t-q">Revisita recomendada</span>' : '<span class="tag t-n">Não iniciada</span>';
  return `<div class="card rua-card" id="rua-${esc(rua.r)}">
<button type="button" class="rua-topo" data-acao="${doDia ? 'rd-abrir' : 'rua-abrir'}" data-r="${esc(rua.r)}" aria-expanded="${aberta}">
${ord ? `<span class="ord-n" aria-label="${ord.ordem}ª na ordem de visita">${ord.ordem}</span>` : ''}<span class="flex1"><b class="rua-nome">${esc(nome)}</b><span class="rua-cont">${esc([ord && ord.dist_m != null ? textoDistancia(ord.dist_m) : '', ...resto].filter(Boolean).join(' · '))}</span></span>${tagSit}${ic(aberta ? 'chevron-up' : 'chevron-down')}</button>
<div class="bar" style="margin:0 16px" role="progressbar" aria-label="Ex-filiados elegíveis visitados" aria-valuenow="${feitos}" aria-valuemax="${total}"><i style="width:${pctRua}%;background:#B9D63A"></i></div>
${prova ? `<div class="prova">${ic('users')} ${esc(prova)}</div>` : '<div style="height:12px"></div>'}
${aberta ? `<div class="portas-da-rua">${portas.map(linhaPorta).join('') || (doDia && !ruaCarregada(rua.r) ? `<div class="vazio">${UIR.erro ? esc(UIR.erro) : 'Carregando as residências da rua…'}</div>` : `<div class="vazio">${doDia ? 'Nenhuma residência do CTN nesta rua.' : 'Nenhuma residência do CTN no raio nesta rua.'}</div>`)}</div>
<div class="row" style="gap:8px;padding:10px 16px 14px">${sit === 'concluida'
    ? `<span class="sub flex1" style="margin:0">${ic('circle-check')} Rua concluída</span><button type="button" class="btn btn-p b-out" style="width:auto" data-acao="rua-reabrir" data-r="${esc(rua.r)}">Reabrir rua</button>`
    : `<button type="button" class="btn btn-p b-dark" data-acao="rua-concluir" data-r="${esc(rua.r)}">${ic('flag')} Concluir rua</button>`}</div>` : ''}
</div>`;
}

/** Resumo e lista (a parte que muda sem recriar o mapa). */
export function htmlListaPortas() {
  const mem = memoriaPortas();
  const r = resumoPortas(mem.portas);
  const resumo = `<div class="card resumo-portas">
<div class="rp-item rp-ouro"><b>${r.alvo}</b><span>ex-filiados elegíveis</span></div>
<div class="rp-item"><b>${r.filiado}</b><span>filiadas</span></div>
<div class="rp-item"><b>${r.nao_visitar}</b><span>não elegíveis</span></div>
<div class="rp-conta">${r.alvo} + ${r.filiado} + ${r.nao_visitar} = ${r.total} residências no raio · ${r.alvo_batidas} de ${r.alvo} ex-filiados elegíveis visitados</div></div>`;
  if (!UIP.abriuPrimeira) {
    UIP.abriuPrimeira = true;
    const primeira = ruasOrdenadas(mem)[0];
    if (primeira) UIP.abertas.add(Number(primeira.r));
  }
  const ruas = ruasOrdenadas(mem).map((x) => cartaoRua(x, mem)).join('') || '<div class="card vazio">Nenhuma rua com residência do CTN neste raio.</div>';
  return `${resumo}<div class="lbl">Ruas no raio · ${mem.ruas.length}</div>${ruas}`;
}

export function telaPortas() {
  const tem = temPortas();
  const mem = memoriaPortas();
  const carregando = UIP.etapa === 'gps' ? 'Obtendo sua localização…' : UIP.etapa === 'portas' ? 'Buscando as residências próximas…' : '';
  const sub = carregando || (tem ? `Raio de ${mem.raio_m || 200} m · atualizado ${esc(hora(data(mem.em)))}` : 'Residências do CTN próximas de você');
  const topo = `<div class="row entre"><div><h1>Ruas próximas</h1><div class="sub">${sub}</div></div>
${tem ? `<button type="button" class="av" data-acao="portas-buscar" aria-label="Atualizar as residências" style="background:#fff;box-shadow:0 2px 12px rgba(15,61,46,.07);width:48px;height:48px" ${UIP.etapa ? 'disabled' : ''}><span style="font-size:22px">${ic('refresh')}</span></button>` : ''}</div>`;
  const erro = UIP.erro ? `<div class="banner banner-ruim">${esc(UIP.erro)}</div>` : '';
  if (!tem) {
    return `<main class="wrap">${topo}${erro}
<div class="card" style="margin-top:14px;padding:20px 18px;text-align:center">
<div class="og-ic og-lime" style="margin:0 auto;width:60px;height:60px;border-radius:20px"><span style="font-size:30px;display:flex">${ic('door')}</span></div>
<div style="font-size:18px;font-weight:700;margin-top:12px">Ex-filiados elegíveis próximos de você</div>
<div class="sub" style="margin-top:6px;line-height:1.4">Ex-filiados do CTN, residências filiadas e residências não elegíveis, num raio de aproximadamente duas ruas para cada lado. É necessário GPS ligado e conexão com a internet.</div>
<button type="button" class="btn b-lime" style="margin-top:16px" data-acao="portas-buscar" ${UIP.etapa ? 'disabled' : ''}>${ic('current-location')} ${carregando ? esc(carregando) : 'Buscar residências próximas'}</button></div>
<button type="button" class="btn b-out" style="margin-top:12px" data-acao="porta-fora">${ic('door-enter')} Registrar visita fora da lista</button>
<div class="sub" style="margin-top:12px;font-size:12.5px;line-height:1.4">As residências ficam só na memória do app: são apagadas ao sair, ao trocar de vendedor e à meia-noite.</div>
${rodapeDemo()}</main>${tabbar('portas')}`;
  }
  return `<main class="wrap">${topo}${erro}
<div class="card mapa-portas-card"><div id="mapa-portas" role="region" aria-label="Mapa das residências próximas"></div>
<div class="legenda-portas"><span><i class="pp pp-alvo"></i>ex-filiado elegível</span><span><i class="pp pp-filiado"></i>filiado</span><span><i class="pp pp-nao_visitar"></i>não elegível</span><span><i class="pp pp-alvo pp-batida">${ic('check')}</i>visitada</span></div></div>
<div id="portas-lista">${htmlListaPortas()}</div>
<button type="button" class="btn b-out" style="margin-top:12px" data-acao="porta-fora">${ic('door-enter')} Registrar visita fora da lista</button>
<div class="sub" style="margin-top:10px;font-size:12.5px;line-height:1.4">As residências ficam só na memória do app: são apagadas ao sair, ao trocar de vendedor e à meia-noite.</div>
${rodapeDemo()}</main>${tabbar('portas')}`;
}

// ---------- mapa (Leaflet) ----------
const MP = { mapa: null, el: null, camada: null, aoTocar: null };
const COR = { alvo: '#C8F04D', filiado: '#2E8B57', nao_visitar: '#9AA79F' };

/** Monta (ou remonta) o mapa no #mapa-portas. aoTocar(m) abre a ficha. */
export async function montarMapaPortas(aoTocar) {
  MP.aoTocar = aoTocar;
  const el = document.getElementById('mapa-portas');
  if (!el) return;
  try { await carregarLeaflet(); } catch (_) {
    el.innerHTML = '<div class="vazio">Não foi possível abrir o mapa agora (verifique a conexão). A lista abaixo continua válida.</div>';
    return;
  }
  const Lf = window.L;
  if (!Lf || !document.body.contains(el)) return;
  if (MP.mapa && MP.el !== el) { try { MP.mapa.remove(); } catch (_) { /* já saiu */ } MP.mapa = null; }
  if (!MP.mapa) {
    MP.el = el;
    MP.mapa = Lf.map(el, { zoomControl: true, attributionControl: true });
    Lf.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19, attribution: '&copy; colaboradores do <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    }).addTo(MP.mapa);
    MP.camada = Lf.layerGroup().addTo(MP.mapa);
    MP.enquadrado = false;
  }
  desenharPortasNoMapa();
}

export function desenharPortasNoMapa() {
  const Lf = window.L;
  if (!Lf || !MP.mapa || !MP.camada) return;
  const mem = memoriaPortas();
  MP.camada.clearLayers();
  const c = mem.centro;
  if (c && c.lat != null) {
    Lf.circle([c.lat, c.lng], { radius: mem.raio_m || 200, color: '#0F3D2E', weight: 2, dashArray: '6 6', fillColor: '#0F3D2E', fillOpacity: 0.05 }).addTo(MP.camada);
    Lf.circleMarker([c.lat, c.lng], { radius: 8, color: '#fff', weight: 3, fillColor: '#2F7BD8', fillOpacity: 1 }).bindTooltip('Você está aqui', { direction: 'top' }).addTo(MP.camada);
    // enquadra o raio (o círculo só sabe os limites depois que o mapa tem vista: calcula pelo centro)
    if (!MP.enquadrado) { MP.mapa.fitBounds(Lf.latLng(c.lat, c.lng).toBounds(2 * (mem.raio_m || 200)), { padding: [10, 10] }); MP.enquadrado = true; }
  }
  // não elegíveis embaixo, filiados no meio, elegíveis por cima
  const ordem = { nao_visitar: 0, filiado: 1, alvo: 2 };
  mem.portas.filter((p) => p.lat != null && p.lng != null && p.lat !== '')
    .sort((a, b) => ordem[categoria(a)] - ordem[categoria(b)])
    .forEach((p) => {
      const cat = categoria(p); const b = batida(p);
      const icone = Lf.divIcon({ className: 'pp-leaflet', html: `<span class="pp pp-${cat}${b ? ' pp-batida' : ''}">${b ? ic('check') : ''}</span>`, iconSize: [22, 22], iconAnchor: [11, 11] });
      Lf.marker([Number(p.lat), Number(p.lng)], { icon: icone, title: `Nº ${p.num} · ${p.n}`, keyboard: true, zIndexOffset: ordem[cat] * 100 })
        .on('click', () => MP.aoTocar && MP.aoTocar(p.m)).addTo(MP.camada);
    });
}

/** Saiu da tela: solta o mapa (a próxima entrada monta de novo). */
export function soltarMapaPortas() {
  if (MP.mapa) { try { MP.mapa.remove(); } catch (_) { /* já saiu */ } }
  Object.assign(MP, { mapa: null, el: null, camada: null, enquadrado: false });
}

// ---------- 2. Ficha do CTN ----------
export function telaPorta(m) {
  const p = portaPorMatricula(m);
  const doDia = p ? portaDasRuasDia(m) : false;
  const aba = doDia ? 'ruas-dia' : 'portas';
  const voltar = `<div class="topo-volta"><a href="#${aba}" class="ico-btn" aria-label="${doDia ? 'Voltar para as ruas do dia' : 'Voltar para as ruas'}" style="margin-left:-12px">${ic('chevron-left')}</a><div style="font-weight:700;font-size:16px">Ficha do CTN</div><span style="width:48px"></span></div>`;
  if (!p) {
    return `<main class="wrap">${voltar}<div class="card vazio">Esta residência não está mais na memória do app (as residências são apagadas ao sair, ao trocar de vendedor e à meia-noite).<button type="button" class="btn b-lime" style="margin-top:14px" data-acao="portas-buscar">${ic('current-location')} Buscar residências próximas</button>${ruasDoDia().length ? `<a class="btn b-out" style="margin-top:10px" href="#ruas-dia">${ic('road')} Ruas do dia</a>` : ''}</div></main>${tabbar('portas')}`;
  }
  const cat = categoria(p);
  const rua = ruaDaMemoria(p.r);
  const nomeRua = p.rua || (rua && rua.rua) || '';
  const linhaEnd = [nomeRua && `${nomeRua}, ${p.num || 's/n'}`, p.comp].filter(Boolean).join(' · ');
  const linhaBai = [p.bai, p.cep ? `CEP ${cepBonito(p.cep)}` : ''].filter(Boolean).join(' · ');
  const tel = soDigitos(p.tel);
  const podeBater = cat !== 'nao_visitar';
  const link = linkCadastro();
  const id = esc(p.m);
  const cadastro = cat === 'alvo' ? (link
    ? `<button type="button" class="btn b-dark btn-p" style="margin-top:10px" data-acao="cadastrar">${ic('external-link')} Cadastrar agora</button>`
    : '<div class="aviso-link">Peça ao líder o seu link oficial</div>') : '';
  const batidaTxt = p.ultima_batida && p.ultima_batida.resultado ? `<div class="ultima-batida">${ic('door')} Última visita: <b>${esc(textoBatida(p.ultima_batida))}</b></div>` : '';
  const cpf = cpfVisto(p.m);
  const cpfTxt = cpf.length === 11 ? `${cpf.slice(0, 3)}.${cpf.slice(3, 6)}.${cpf.slice(6, 9)}-${cpf.slice(9)}` : '';
  const anos = idade(p.nasc);
  const dado = (k, v, extra = '') => `<div class="dado"><span>${k}</span><b ${extra}>${v === '' || v == null ? '<i>não informado</i>' : v}</b></div>`;
  const avCor = cat === 'alvo' ? 'av-ouro' : cat === 'filiado' ? 'av-fil' : 'av-nao';
  return `<main class="wrap">${voltar}
${cat === 'nao_visitar' ? `<div class="banner banner-alerta" style="display:flex;gap:8px;align-items:flex-start">${ic('ban')}<span><b>Não elegível</b> · ${esc(motivoNaoVisitar(p))}${p.interna ? '. A negociação é da equipe interna.' : ''}</span></div>` : ''}
<div class="card" style="margin-top:10px;padding:18px;text-align:center">
<div class="av ${avCor}" style="width:64px;height:64px;border-radius:20px;font-size:28px;margin:0 auto" aria-hidden="true">${ic(cat === 'alvo' ? 'star' : cat === 'filiado' ? 'home-check' : 'ban')}</div>
<div style="font-size:21px;font-weight:700;margin-top:10px">${esc(p.n || '')}</div>
<div class="sub">${esc(linhaEnd)}</div>${linhaBai ? `<div class="sub">${esc(linhaBai)}</div>` : ''}
<div style="margin-top:8px">${tagCat(p)}${p.st === 'filiado' && p.atraso ? '<span class="tag t-at">Mensalidade em atraso</span>' : ''}<span class="tag t-n">${esc(p.m)}</span></div>
${batidaTxt}
${podeBater ? `<button type="button" class="btn b-lime" style="margin-top:14px" data-acao="bater" data-m="${id}">${ic('door-enter')} Registrar visita</button>
${htmlRelacionamento(p)}
${tel ? `<div class="row" style="margin-top:10px;gap:10px"><a class="btn b-out btn-p flex1" href="tel:${esc(tel)}">${ic('phone')} Ligar</a><a class="btn b-out btn-p flex1" href="${zap(tel)}" target="_blank" rel="noopener">${ic('brand-whatsapp')} WhatsApp</a></div>` : '<div class="sub" style="margin-top:8px">Sem telefone no CTN.</div>'}
${cadastro}` : ''}
${htmlRegularizacao(p)}</div>
${p.st === 'filiado' ? htmlCartaoConsultasFicha(p.m, consultasDoVendedor(), E.cfg) : ''}
${cat !== 'nao_visitar' ? htmlArgumentos() : ''}
<div class="lbl">Dados do CTN</div>
<div class="card dados-ctn">
${dado('Matrícula', esc(p.m))}
${dado('Nome', esc(p.n || ''))}
${dado('Situação', esc(ST_CTN[p.st] || p.st || ''))}
${dado('Rua e número', esc(nomeRua ? `${nomeRua}, ${p.num || 's/n'}` : ''))}
${dado('Complemento', esc(p.comp || ''))}
${dado('Bairro', esc(p.bai || ''))}
${dado('CEP', esc(cepBonito(p.cep)))}
${dado('Telefone', esc(telefoneBonito(tel)))}
${dado('E-mail', esc(p.email || ''))}
${dado('Nascimento', esc(p.nasc ? `${dataBR(p.nasc)}${anos != null ? ` · ${anos} anos` : ''}` : ''))}
${dado('Sexo', esc({ F: 'Feminino', M: 'Masculino' }[p.sexo] || p.sexo || ''))}
${dado('Filiação', esc(dataBR(p.fil)))}
${dado('Desfiliação', esc(dataBR(p.des)))}
${dado('Motivo da desfiliação', esc(p.mot || ''))}
${dado('Meses ativo', esc(p.meses != null && p.meses !== '' ? `${p.meses} ${Number(p.meses) === 1 ? 'mês' : 'meses'}` : ''))}
${dado('Dependentes', esc(p.dep != null && p.dep !== '' ? String(p.dep) : ''))}
${dado('Forma de pagamento', esc(p.pag || ''))}
${dado('Status financeiro', esc(p.fin || ''))}
${p.st === 'filiado' && p.atraso ? dado('Mensalidade', `Em atraso${dataMes(p.atraso_desde) ? ` desde ${esc(dataMes(p.atraso_desde))}` : ''}`) : ''}
<div class="dado"><span>CPF</span><b class="cpf-linha">${cpfTxt ? `<span class="cpf">${esc(cpfTxt)}</span>` : `${esc(p.cpf_m || '')} <button type="button" class="link-mini" data-acao="ver-cpf" data-m="${id}">${ic('eye')} Ver CPF</button>`}</b></div>
</div>
<div class="sub" style="margin-top:10px;font-size:12.5px;line-height:1.4">Os mesmos dados do CTN. O CPF completo só aparece ao tocar em Ver CPF e some ao sair do app.</div>
${rodapeDemo()}</main>${tabbar(aba)}`;
}
/** v0.8 (16.1): com o filiado o foco é relacionamento. Marcar consulta (destaque) e Pedir indicação, lado a lado. */
function htmlRelacionamento(p) {
  if (p.st !== 'filiado') return '';
  const id = esc(p.m);
  const cons = consultasAtivas() ? `<button type="button" class="btn b-dark btn-p flex1" data-acao="consulta" data-m="${id}">${ic('stethoscope')} Marcar consulta</button>` : '';
  return `<div class="row rel-botoes" style="margin-top:10px;gap:10px">${cons}<button type="button" class="btn b-out btn-p flex1" data-acao="indicar-filiado" data-m="${id}">${ic('user-share')} Pedir indicação</button></div>`;
}
/** v0.8 (16.1): a regularização (15.8) virou secundária: uma linha de texto discreta, só para filiado em atraso com a função ativa.
 * A folha "Regularizar mensalidade" continua igual (com a Ideia de roteiro dentro dela). */
function htmlRegularizacao(p) {
  if (!(p.st === 'filiado' && p.atraso && regularizacaoAtiva())) return '';
  const feito = REG.get(String(p.m));
  const comp = textoSituacao(SITUACAO.get(String(p.m)));
  return `<div class="reg-bloco reg-linha">${feito ? `<div class="reg-feito">${ic('circle-check')} Regularização registrada hoje: <b>${esc(RESULTADOS_REG[feito] || feito)}</b>${comp ? ` · <span class="reg-comp ${SITUACAO.get(String(p.m)) === 'fila' ? 'na-fila' : ''}">${esc(comp)}</span>` : ''}</div>` : ''}
<button type="button" class="link-mini reg-link" data-acao="regularizar" data-m="${esc(p.m)}">${ic('qrcode')} Mensalidade em atraso · Regularizar</button></div>`;
}
/** 15.6 (só na demonstração, para o Igor avaliar): uma linha recolhida com a clínica e o botão Mostrar ao cliente. */
function htmlArgumentos() {
  const c = E.demo && E.clinica;
  if (!c) return '';
  return `<details class="card arg-linha"><summary>${ic('building-hospital')}<span class="flex1">Clínica da unidade a ${esc(c.distancia)} · próxima vaga ${esc(c.proxima_vaga)}</span>${ic('chevron-down')}</summary>
<div class="arg-corpo"><div class="sub" style="margin:0">${esc(c.especialidades.join(' · '))}</div>
<button type="button" class="btn btn-p b-dark" style="margin-top:10px" data-acao="mostrar-cliente">${ic('device-mobile')} Mostrar ao cliente</button></div></details>`;
}
/** 15.6: tela cheia virada para o cliente (letra grande, sem preço enquanto não houver tabela oficial). */
export function htmlTelaCliente() {
  const c = E.clinica || {};
  return `<div class="tela-cliente" role="dialog" aria-modal="true" aria-label="Tela para o cliente">
<div class="tc-marca"><span class="logo" aria-hidden="true">CT</span><b>Cartão de TODOS</b></div>
<div class="tc-k">Clínica da unidade</div>
<div class="tc-n">${esc(c.nome || '')}</div>
<div class="tc-dist">${ic('map-pin')} a ${esc(c.distancia || '')} daqui</div>
<div class="tc-k">Próxima vaga</div>
<div class="tc-v">${esc(c.proxima_vaga_longa || c.proxima_vaga || '')}</div>
<div class="tc-k">Especialidades</div>
<ul class="tc-esp">${(c.especialidades || []).map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
<button type="button" class="tc-fechar" data-acao="fechar-cliente">${ic('x')} Fechar</button></div>`;
}
// 14.11 item 8: só "em atraso desde mês/ano", nunca o valor.
const dataMes = (txt) => { const d = data(txt); return d ? `${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}` : ''; };

// ---------- 3. Ruas do dia (14.11 item 6) ----------
/** As ruas do dia na ordem em que o líder mandou, com o progresso mais novo (memória > sync). */
function ruasDoDiaAgora() {
  const mem = memoriaRuasDia();
  const lista = ruasDoDia().map((x) => mem.ruas.find((y) => Number(y.r) === Number(x.r)) || x);
  // 15.3: em ordem de visita (menor caminho a partir de onde o vendedor está), quando já calculada
  if (!UIR.ordem) return lista;
  const pos = new Map(UIR.ordem.lista.map((o) => [Number(o.r), o.ordem]));
  return lista.slice().sort((a, b) => (pos.get(Number(a.r)) ?? 999) - (pos.get(Number(b.r)) ?? 999));
}
/** Linha acima da lista: de onde veio a ordem. */
function linhaOrdem() {
  if (!UIR.ordem) return '';
  return `<div class="ordem-linha">${ic('route')}<span>${UIR.ordem.origem === 'posicao' ? 'Ordem de visita pelo menor caminho a partir da sua posição' : 'Ordem de atribuição do líder (localização indisponível)'}</span></div>`;
}
/** Contador das ruas do dia: as partes somam o total. */
export function resumoRuasDia() {
  const ruas = ruasDoDiaAgora();
  const r = { ruas: ruas.length, concluidas: 0, alvos: 0, batidos: 0 };
  for (const x of ruas) {
    const pr = x.progresso || {};
    if (pr.situacao === 'concluida') r.concluidas++;
    r.alvos += Number(pr.alvos_total ?? x.alvos ?? 0);
    r.batidos += Number(pr.alvos_batidos || 0);
  }
  return r;
}
export function htmlListaRuasDia() {
  const mem = memoriaRuasDia();
  const ruas = ruasDoDiaAgora();
  const r = resumoRuasDia();
  const faltam = Math.max(0, r.alvos - r.batidos);
  const pct = r.alvos ? Math.min(100, Math.round((r.batidos / r.alvos) * 100)) : 0;
  const resumo = `<div class="card rd-cont">
<div class="row entre" style="align-items:flex-end"><div><div class="rd-k">Ex-filiados elegíveis visitados hoje</div><div class="rd-n">${r.batidos} <span>de ${r.alvos}</span></div></div>
<div style="text-align:right"><div class="rd-k">Ruas</div><div class="rd-n2">${r.concluidas} de ${r.ruas}</div><div class="rd-k">concluídas</div></div></div>
<div class="bar" style="background:rgba(255,255,255,.18);margin-top:10px" role="progressbar" aria-label="Ex-filiados elegíveis visitados" aria-valuenow="${r.batidos}" aria-valuemax="${r.alvos}"><i style="width:${pct}%;background:#C8F04D"></i></div>
<div class="rd-conta">${r.batidos} visitados + ${faltam} pendentes = ${r.alvos} ex-filiados elegíveis</div></div>`;
  if (!UIR.abriuPrimeira && ruas.length) {
    UIR.abriuPrimeira = true;
    const primeira = ruas.find((x) => (x.progresso || {}).situacao !== 'concluida') || ruas[0];
    UIR.abertas.add(Number(primeira.r));
  }
  return `${resumo}<div class="lbl">Ruas de hoje · ${ruas.length}</div>${linhaOrdem()}${ruas.map((x) => cartaoRua(x, mem, UIR)).join('')}`;
}
export function telaRuasDia() {
  const ruas = ruasDoDia();
  const topo = `<div class="row entre"><div><h1>Ruas do dia</h1><div class="sub">${ruas.length ? `O líder atribuiu ${ruas.length === 1 ? '1 rua' : `${ruas.length} ruas`} para hoje · rua inteira` : 'Ruas atribuídas pelo líder para as suas visitas'}</div></div>
<button type="button" class="av" data-acao="rd-atualizar" aria-label="Atualizar as ruas do dia" style="background:#fff;box-shadow:0 2px 12px rgba(15,61,46,.07);width:48px;height:48px" ${UIR.etapa ? 'disabled' : ''}><span style="font-size:22px">${ic('refresh')}</span></button></div>`;
  const erro = UIR.erro ? `<div class="banner banner-ruim">${esc(UIR.erro)}</div>` : '';
  if (!ruas.length) {
    return `<main class="wrap">${topo}${erro}
<div class="card" style="margin-top:14px;padding:20px 18px;text-align:center">
<div class="og-ic og-lime" style="margin:0 auto;width:60px;height:60px;border-radius:20px"><span style="font-size:30px;display:flex">${ic('road')}</span></div>
<div style="font-size:18px;font-weight:700;margin-top:12px">Nenhuma rua para hoje</div>
<div class="sub" style="margin-top:6px;line-height:1.4">Quando o líder atribuir uma rua pelo Mapeamento, ela aparece aqui com o mapa, a lista das residências e o contador. Não ocupa a sua carteira: só gera lead o atendimento realizado.</div>
<a class="btn b-out" style="margin-top:16px" href="#portas">${ic('door')} Ver as ruas próximas de você</a></div>
${rodapeDemo()}</main>${tabbar('ruas-dia')}`;
  }
  return `<main class="wrap">${topo}${erro}
<div class="card mapa-portas-card"><div id="mapa-rdia" role="region" aria-label="Mapa das ruas do dia"></div>
<div class="legenda-portas"><span><i class="pp pp-alvo"></i>ex-filiado elegível</span><span><i class="pp pp-filiado"></i>filiado</span><span><i class="pp pp-nao_visitar"></i>não elegível</span><span><i class="pp pp-alvo pp-batida">${ic('check')}</i>visitada</span></div></div>
<div id="rdia-lista">${htmlListaRuasDia()}</div>
<div class="sub" style="margin-top:10px;font-size:12.5px;line-height:1.4">A lista das ruas fica no app até o fim do dia. As residências (nomes e dados do CTN) ficam só na memória: são apagadas ao sair, ao trocar de vendedor e à meia-noite.</div>
${rodapeDemo()}</main>${tabbar('ruas-dia')}`;
}

// mapa das ruas do dia: a linha de cada rua (base pública de ruas) + as casas
const MR = { mapa: null, el: null, camada: null, aoTocar: null, enquadrado: false, idx: null };
export async function montarMapaRuasDia(aoTocar) {
  MR.aoTocar = aoTocar;
  const el = document.getElementById('mapa-rdia');
  if (!el) return;
  try { const [, idx] = await Promise.all([carregarLeaflet(), carregarRuas().catch(() => null)]); MR.idx = idx; } catch (_) {
    el.innerHTML = '<div class="vazio">Não foi possível abrir o mapa agora (verifique a conexão). A lista abaixo continua válida.</div>';
    return;
  }
  const Lf = window.L;
  if (!Lf || !document.body.contains(el)) return;
  if (MR.mapa && MR.el !== el) soltarMapaRuasDia();
  if (!MR.mapa) {
    MR.el = el;
    MR.mapa = Lf.map(el, { zoomControl: true, attributionControl: true, touchZoom: true });
    Lf.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19, attribution: '&copy; colaboradores do <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    }).addTo(MR.mapa);
    MR.camada = Lf.layerGroup().addTo(MR.mapa);
    MR.enquadrado = false;
  }
  desenharRuasDiaNoMapa();
}
export function desenharRuasDiaNoMapa() {
  const Lf = window.L;
  if (!Lf || !MR.mapa || !MR.camada) return;
  MR.camada.clearLayers();
  const mem = memoriaRuasDia();
  const pts = [];
  for (const x of ruasDoDiaAgora()) {
    const rua = MR.idx && MR.idx.ruas[Number(x.r)];
    if (!rua) continue;
    const linhas = rua.segs.filter((s2) => s2.pts.length > 1).map((s2) => s2.pts.map((q) => [q.lat, q.lng]));
    const feita = (x.progresso || {}).situacao === 'concluida';
    Lf.polyline(linhas, { color: '#0F3D2E', weight: 11, opacity: 0.9, lineCap: 'round' }).addTo(MR.camada);
    Lf.polyline(linhas, { color: feita ? '#2E8B57' : '#C8F04D', weight: 6, opacity: 1, lineCap: 'round' })
      .bindTooltip(x.rua || '', { sticky: true, direction: 'top' }).addTo(MR.camada);
    for (const l of linhas) pts.push(...l);
  }
  const ordem = { nao_visitar: 0, filiado: 1, alvo: 2 };
  mem.portas.filter((p) => p.lat != null && p.lng != null && p.lat !== '')
    .sort((a, b) => ordem[categoria(a)] - ordem[categoria(b)])
    .forEach((p) => {
      const cat = categoria(p); const b = batida(p);
      const icone = Lf.divIcon({ className: 'pp-leaflet', html: `<span class="pp pp-${cat}${b ? ' pp-batida' : ''}">${b ? ic('check') : ''}</span>`, iconSize: [22, 22], iconAnchor: [11, 11] });
      Lf.marker([Number(p.lat), Number(p.lng)], { icon: icone, title: `Nº ${p.num}`, keyboard: true, zIndexOffset: ordem[cat] * 100 })
        .on('click', () => MR.aoTocar && MR.aoTocar(p.m)).addTo(MR.camada);
      pts.push([Number(p.lat), Number(p.lng)]);
    });
  // 15.3: número da ordem de visita na entrada de cada rua e a posição do vendedor
  if (UIR.ordem) {
    for (const o of UIR.ordem.lista) {
      if (!o.entrada) continue;
      Lf.marker([o.entrada.lat, o.entrada.lng], { icon: Lf.divIcon({ className: 'pp-leaflet', html: `<span class="ord-pino">${o.ordem}</span>`, iconSize: [26, 26], iconAnchor: [13, 13] }), interactive: false, zIndexOffset: 1000 }).addTo(MR.camada);
    }
    const c = UIR.ordem.centro;
    if (c && c.lat != null) { Lf.circleMarker([c.lat, c.lng], { radius: 8, color: '#fff', weight: 3, fillColor: '#2F7BD8', fillOpacity: 1 }).bindTooltip('Você está aqui', { direction: 'top' }).addTo(MR.camada); pts.push([c.lat, c.lng]); }
  }
  if (!MR.enquadrado && pts.length) { MR.mapa.fitBounds(pts, { padding: [24, 24], maxZoom: 17 }); MR.enquadrado = true; }
}
export function soltarMapaRuasDia() {
  if (MR.mapa) { try { MR.mapa.remove(); } catch (_) { /* já saiu */ } }
  Object.assign(MR, { mapa: null, el: null, camada: null, enquadrado: false });
}

// ---------- folhas (o app.js abre e trata os cliques) ----------
export function htmlFolhaBater(titulo, sub) {
  return `<h2>Registrar visita</h2><div class="sub">${esc(titulo)}${sub ? ` · ${esc(sub)}` : ''}</div>
<div style="margin-top:12px">${['ninguem', 'sem_interesse', 'conversou', 'ja_filiado', 'nao_existe'].map((k) => {
    const [t, icone, expl] = RESULTADOS_PORTA[k];
    return `<button type="button" class="opcao-grande" data-acao="pt-res" data-v="${k}"><span class="og-ic ${k === 'conversou' ? 'og-lime' : ''}">${ic(icone)}</span><span class="flex1"><b>${esc(t)}</b><span>${esc(expl)}</span></span>${ic('chevron-right')}</button>`;
  }).join('')}</div>`;
}

/** Linha do Meu dia: atalho para Ruas próximas (com o número de ex-filiados elegíveis, se já buscou). */
export function cartaoRuasPerto() {
  const tem = temPortas();
  const r = tem ? resumoPortas(memoriaPortas().portas) : null;
  const sub = r ? `${r.alvo - r.alvo_batidas} de ${r.alvo} ex-filiados elegíveis a visitar próximos de você` : 'Ex-filiados do CTN próximos de você';
  return `<a href="#portas" class="card opcao-grande" style="margin-top:10px">${'<span class="og-ic og-verde">'}${ic('door')}</span><span class="flex1"><b>Ruas próximas</b><span>${esc(sub)}</span></span>${ic('chevron-right')}</a>`;
}
