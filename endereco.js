// Campo "Endereço" com busca de rua (v0.3, contrato 11): usado no Anotar lead e no Corrigir dados.
// O campo aceita o nome da rua ou o CEP (8 números → ruas daquele CEP).
// Estado guardado em `st`: ruaTexto (o que está no campo), rua (trecho escolhido; viaCep = veio do CEP digitado, então o CEP
// não muda), livre (usar o que digitei), bairro (só no modo livre), numero.
import { ic } from './icones.js';
import { esc } from './util.js';
import { E } from './estado.js';
import { carregarRuas, ruasProntas, buscarRuas, buscarPorCep, trechoDoNumero, posicaoCasa, acharRua, cepBonito } from './ruas.js';

const linhaRua = (r) => [r.bairro, r.cep ? `CEP ${cepBonito(r.cep)}` : 'sem CEP'].filter(Boolean).join(' · ');
const linhaSug = (r) => linhaRua(r) + (r.outros ? ` · +${r.outros} CEP${r.outros > 1 ? 's' : ''} (o número escolhe)` : '');
/** O texto é um CEP (só números, ponto, traço e espaço, com 5+ números)? Devolve os números, ou null. */
const comoCep = (txt) => { const t = String(txt || '').trim(); const d = t.replace(/\D/g, ''); return /^[\d\s.-]+$/.test(t) && d.length >= 5 ? d : null; };

/** HTML do bloco Endereço + Número. p = prefixo dos ids ('f' no Anotar, 'e' no Corrigir). */
export function htmlEndereco(p, st) {
  const escolhida = st.rua ? `<div class="escolhida" id="${p}-escolhida"><span>${ic('circle-check')} ${esc(linhaRua(st.rua))}</span><button type="button" data-end="trocar" aria-label="Trocar a rua">trocar</button></div>` : '';
  const livre = st.livre ? `<label class="lbl" for="${p}-bairro" style="display:block">Bairro</label>
<div class="inp" id="${p}-caixa-bairro"><input id="${p}-bairro" type="text" autocapitalize="words" placeholder="Digite o bairro" value="${esc(st.bairro || '')}"></div>
${E.bairros.length ? `<div class="chips rola" style="margin-top:8px" role="group" aria-label="Bairros usados por último">${E.bairros.map((b) => `<button type="button" class="chip" data-end="bairro" data-bairro="${esc(b)}">${esc(b)}</button>`).join('')}</div>` : ''}` : '';
  const semRua = !st.rua && !st.livre ? `<button type="button" class="link-mini" data-end="livre">Não sei a rua</button>` : '';
  const voltarLista = st.livre ? `<button type="button" class="link-mini" data-end="lista">Procurar a rua na lista</button>` : '';
  return `<div class="bloco-end" data-prefixo="${p}">
<label class="lbl" for="${p}-rua" style="display:block">Endereço</label>
<div class="inp" id="${p}-caixa-rua"><span style="color:#8A9A90;font-size:20px" aria-hidden="true">${ic('map-pin')}</span><input id="${p}-rua" type="text" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="${p}-sug" autocapitalize="words" autocomplete="off" spellcheck="false" placeholder="Nome da rua ou CEP" value="${esc(st.ruaTexto || '')}"></div>
<div id="${p}-sug" class="sug" role="listbox" aria-label="Ruas encontradas" hidden></div>
<div id="${p}-sob-rua">${escolhida}${semRua}${voltarLista}</div>
<div id="${p}-livre">${livre}</div>
<label class="lbl" for="${p}-num" style="display:block">Número</label>
<div class="inp curto"><input id="${p}-num" type="text" inputmode="numeric" autocomplete="off" placeholder="Nº" maxlength="8" value="${esc(st.numero || '')}"></div>
</div>`;
}

/** Estado inicial a partir de um lead (Corrigir dados). */
export function estadoDoLead(l) {
  const numero = l.numero ? String(l.numero) : '';
  let nome = String(l.endereco || '');
  if (numero && nome.endsWith(`, ${numero}`)) nome = nome.slice(0, -(`, ${numero}`).length);
  if (l.cep) {
    const r = acharRua(nome, String(l.cep)) || { nome, cep: String(l.cep), bairro: l.bairro || '', sub: '' };
    return { ruaTexto: r.nome, rua: { ...r, lat: l.lat, lng: l.lng, viaCep: true }, livre: false, bairro: '', numero };
  }
  return { ruaTexto: nome, rua: null, livre: !!(nome || l.bairro), bairro: l.bairro || '', numero };
}

/**
 * Liga o comportamento. opts.gps() devolve o GPS atual do aparelho (ou null) para priorizar ruas perto.
 * opts.aoMudar() é chamado quando o bloco é redesenhado por dentro.
 */
export function ligarEndereco(raiz, p, st, { gps = () => null } = {}) {
  const bloco = raiz.querySelector(`.bloco-end[data-prefixo="${p}"]`);
  const campo = bloco.querySelector(`#${p}-rua`);
  const lista = bloco.querySelector(`#${p}-sug`);
  const num = bloco.querySelector(`#${p}-num`);
  let sugestoes = []; let marcada = -1; let fechar = null;
  carregarRuas(); // em segundo plano; a 1ª busca espera se ainda não chegou

  const redesenharSob = () => {
    const html = htmlEndereco(p, st);
    const tmp = document.createElement('div'); tmp.innerHTML = html;
    bloco.querySelector(`#${p}-sob-rua`).innerHTML = tmp.querySelector(`#${p}-sob-rua`).innerHTML;
    bloco.querySelector(`#${p}-livre`).innerHTML = tmp.querySelector(`#${p}-livre`).innerHTML;
    const b = bloco.querySelector(`#${p}-bairro`);
    if (b) b.addEventListener('input', () => { st.bairro = b.value; });
  };
  const esconder = () => { lista.hidden = true; lista.innerHTML = ''; campo.setAttribute('aria-expanded', 'false'); campo.removeAttribute('aria-activedescendant'); marcada = -1; };
  const mostrar = () => {
    const txt = campo.value.trim();
    if (st.rua || txt.replace(/\s/g, '').length < 3) return esconder();
    if (!ruasProntas()) {
      lista.innerHTML = `<div class="sug-msg">Carregando a lista de ruas…</div>`;
      lista.hidden = false;
      carregarRuas().then((ok) => { if (!ok) { lista.innerHTML = '<div class="sug-msg">Lista de ruas indisponível agora.</div>' + itemLivre(txt, 0); } else if (document.body.contains(campo)) mostrar(); });
      return;
    }
    const cep = comoCep(txt);
    if (cep && cep.length < 8) {
      sugestoes = [];
      lista.innerHTML = '<div class="sug-msg">Digite os 8 números do CEP.</div>';
      lista.hidden = false;
      return;
    }
    sugestoes = cep ? buscarPorCep(cep).map((r) => ({ ...r, viaCep: true })) : buscarRuas(txt, { subs: E.subs || [], gps: gps() });
    marcada = -1;
    lista.innerHTML = sugestoes.map((r, k) => `<button type="button" role="option" id="${p}-op-${k}" class="sug-item" data-end="escolher" data-k="${k}" aria-selected="false"><b>${esc(r.nome)}</b><span>${esc(r.viaCep ? linhaRua(r) : linhaSug(r))}</span></button>`).join('')
      + (sugestoes.length ? '' : `<div class="sug-msg">${cep ? `CEP ${esc(cepBonito(cep))} não está na lista da região.` : 'Nenhuma rua com esse nome por aqui.'}</div>`)
      + itemLivre(txt, sugestoes.length);
    lista.hidden = false;
    campo.setAttribute('aria-expanded', 'true');
  };
  const itemLivre = (txt, k) => `<button type="button" role="option" id="${p}-op-${k}" class="sug-item livre" data-end="livre" aria-selected="false"><b>${ic('pencil')} Usar o que digitei</b><span>“${esc(txt)}” · aí você digita o bairro</span></button>`;

  // Rua escolhida pelo nome: o número digitado escolhe o CEP/bairro certo da rua (trecho). Pelo CEP digitado: não mexe.
  const acertarTrecho = () => {
    if (!st.rua || st.rua.viaCep || st.rua.i == null || !String(st.numero || '').trim()) return false;
    const t = trechoDoNumero(st.rua.i, st.numero);
    if (!t || t.i === st.rua.i) return false;
    st.rua = { ...t }; return true;
  };

  const escolher = (r) => {
    st.rua = { ...r }; delete st.rua.outros; st.ruaTexto = r.nome; st.livre = false; st.bairro = '';
    acertarTrecho();
    campo.value = r.nome;
    esconder(); redesenharSob();
    num.focus();
  };
  const usarLivre = () => {
    st.livre = true; st.rua = null; st.ruaTexto = campo.value.trim();
    esconder(); redesenharSob();
    const b = bloco.querySelector(`#${p}-bairro`); if (b) b.focus();
  };

  campo.addEventListener('input', () => {
    st.ruaTexto = campo.value;
    if (st.rua && campo.value !== st.rua.nome) { st.rua = null; redesenharSob(); }
    mostrar();
  });
  campo.addEventListener('focus', () => { clearTimeout(fechar); mostrar(); });
  campo.addEventListener('blur', () => { fechar = setTimeout(esconder, 250); });
  campo.addEventListener('keydown', (e) => {
    const itens = [...lista.querySelectorAll('[role=option]')];
    if (lista.hidden || !itens.length) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      marcada = (marcada + (e.key === 'ArrowDown' ? 1 : -1) + itens.length) % itens.length;
      itens.forEach((el, k) => el.setAttribute('aria-selected', String(k === marcada)));
      campo.setAttribute('aria-activedescendant', itens[marcada].id);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      (itens[marcada >= 0 ? marcada : 0]).click();
    } else if (e.key === 'Escape') esconder();
  });
  lista.addEventListener('pointerdown', (e) => e.preventDefault()); // não perde o foco ao tocar
  bloco.addEventListener('click', (e) => {
    const b = e.target.closest('[data-end]'); if (!b) return;
    const a = b.dataset.end;
    if (a === 'escolher') escolher(sugestoes[Number(b.dataset.k)]);
    else if (a === 'livre') usarLivre();
    else if (a === 'lista') { st.livre = false; st.bairro = ''; redesenharSob(); campo.focus(); }
    else if (a === 'trocar') { st.rua = null; st.ruaTexto = ''; campo.value = ''; redesenharSob(); campo.focus(); }
    else if (a === 'bairro') { const i = bloco.querySelector(`#${p}-bairro`); i.value = b.dataset.bairro; st.bairro = i.value; }
  });
  num.addEventListener('input', () => { st.numero = num.value; if (acertarTrecho()) redesenharSob(); });
  const b = bloco.querySelector(`#${p}-bairro`);
  if (b) b.addEventListener('input', () => { st.bairro = b.value; });
}

/**
 * Campos de endereço para o evento (11.2). canal = canal do lead; gps = GPS do aparelho agora (só no lead novo).
 * Devolve {campos} ou {erro, foco}.
 */
export function camposEndereco(p, st, { canal = 'Externo (rua)', gps = null } = {}) {
  const numero = String(st.numero || '').trim();
  const comNumero = (n) => (numero ? `${n}, ${numero}` : n);
  if (st.rua) {
    let pos = st.rua.i != null ? posicaoCasa(st.rua.i, numero) : null;
    if (!pos && st.rua.lat != null && st.rua.lat !== '') pos = { lat: Number(st.rua.lat), lng: Number(st.rua.lng) };
    const c = { endereco: comNumero(st.rua.nome), bairro: st.rua.bairro, cep: st.rua.cep, numero, local_origem: '' };
    if (pos) Object.assign(c, { lat: pos.lat, lng: pos.lng, local_origem: 'endereco' });
    else if (gps && canal !== 'Externo (ponto fixo)') Object.assign(c, { lat: gps.lat, lng: gps.lng, local_origem: 'gps' });
    return { campos: c, sub: st.rua.sub };
  }
  const texto = String(st.ruaTexto || '').trim();
  if (!st.livre) {
    if (texto) return { erro: 'Toque na rua certa na lista, ou em "Usar o que digitei".', foco: `#${p}-rua` };
    return { erro: 'Falta o endereço: digite a rua ou o CEP (ou toque em "Não sei a rua").', foco: `#${p}-rua` };
  }
  const bairro = String(st.bairro || '').trim();
  if (!bairro) return { erro: 'Falta o bairro.', foco: `#${p}-bairro` };
  // CEP digitado que não está na lista: vai como CEP, não como nome de rua.
  const cep = comoCep(texto);
  const c = cep && cep.length === 8
    ? { endereco: '', bairro, cep, numero, local_origem: '' }
    : { endereco: texto ? comNumero(texto) : '', bairro, cep: '', numero, local_origem: '' };
  // Sem rua da lista: na rua vale o GPS do aparelho; no ponto fixo, nada (o ponto não é a casa do cliente).
  if (gps && canal !== 'Externo (ponto fixo)') Object.assign(c, { lat: gps.lat, lng: gps.lng, local_origem: 'gps' });
  return { campos: c };
}
