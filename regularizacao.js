// Visita de relacionamento (v0.7, contrato 15.2 + 15.2a, Igor 17/12): só para filiado em atraso. Não é cobrança:
// o vendedor faz uma sondagem de cuidado em 3 passos (um por tela) e, no fim, "descobre" a mensalidade em aberto
// como quem acabou de ver no sistema. Depois: QR do link oficial (o titular abre no PRÓPRIO celular; o vendedor nunca
// digita dado de pagamento) e os 5 resultados. O resultado vira o evento `regularizacao` na fila (como os outros).
// Texto a falar em letra grande; conduta (o que fazer) em letra pequena.
import { ic } from './icones.js';
import { esc } from './util.js';
import { qrSvg } from './qr.js';
import { RESULTADOS_REG } from './estado.js';

export const ORDEM_REG = ['regularizou_na_hora', 'vai_regularizar', 'titular_ausente', 'recusou', 'ja_em_dia'];
const ICONE_REG = { regularizou_na_hora: 'circle-check', vai_regularizar: 'calendar', titular_ausente: 'user', recusou: 'circle-x', ja_em_dia: 'shield-check' };

/** 15.2a: roteiro padrão (o oficial vem da CONFIG REGULARIZACAO_ROTEIRO, JSON com os mesmos campos). */
export const ROTEIRO_PADRAO = {
  abertura: 'Boa tarde, [nome]! Sou o [vendedor], do Cartão de TODOS. Estou visitando os nossos filiados aqui da rua para saber como vocês estão.',
  perguntas: [
    'A senhora tem conseguido passar em consulta?',
    'E a saúde da família, como está? Alguém precisando de exame ou de especialista?',
    'Está precisando de alguma coisa em que a gente possa ajudar?',
  ],
  descoberta: '[Nome], olhando aqui no sistema, consta que a mensalidade do mês passado não foi debitada. Para a senhora continuar usando tudo isso, precisamos acertar. Podemos resolver rapidinho? É só apontar a câmera do celular para este código, que abre o site oficial.',
  conduta: 'Fale só com o titular e em particular. Se o cliente paga por boleto, diga: "não consta o pagamento da mensalidade do mês passado".',
};

/** 15.2a: tipos de necessidade (código → texto da tela). */
export const TIPOS_NECESSIDADE = { consulta: 'Consulta', exame: 'Exame', especialista: 'Especialista', dentista: 'Dentista', outro: 'Outro' };

/**
 * Roteiro em uso: o JSON da CONFIG (texto ou objeto) completado com o padrão campo a campo.
 * Texto que não é JSON (roteiro antigo, em linhas) fica de fora: vale o padrão.
 */
export function roteiroDe(cfg = {}) {
  let r = cfg.regularizacao_roteiro;
  if (typeof r === 'string') { try { r = JSON.parse(r); } catch (_) { r = null; } }
  if (!r || typeof r !== 'object') r = {};
  const txt = (v, pad) => (typeof v === 'string' && v.trim() ? v.trim() : pad);
  const perg = Array.isArray(r.perguntas) ? r.perguntas.filter((x) => typeof x === 'string' && x.trim()).map((x) => x.trim()) : [];
  return {
    abertura: txt(r.abertura, ROTEIRO_PADRAO.abertura),
    perguntas: perg.length ? perg.slice(0, 5) : ROTEIRO_PADRAO.perguntas.slice(),
    descoberta: txt(r.descoberta, ROTEIRO_PADRAO.descoberta),
    conduta: txt(r.conduta, ROTEIRO_PADRAO.conduta),
  };
}

const primeiroNome = (n) => {
  const p = String(n || '').trim().split(/\s+/)[0] || '';
  return p ? p.charAt(0).toUpperCase() + p.slice(1).toLowerCase() : '';
};
/** Saudação pela hora (o texto padrão diz "Boa tarde"). */
export const saudacao = (d = new Date()) => (d.getHours() < 12 ? 'Bom dia' : d.getHours() < 18 ? 'Boa tarde' : 'Boa noite');

/** Troca [nome]/[Nome]/[vendedor], a saudação pela hora e "a senhora" por "o senhor" quando o titular é homem. */
export function personalizar(texto, { nome = '', vendedor = '', sexo = '', agora = new Date() } = {}) {
  const n = primeiroNome(nome) || 'cliente';
  let t = String(texto || '')
    .replace(/\[nome\]/gi, n)
    .replace(/\[vendedor\]/gi, primeiroNome(vendedor) || 'vendedor')
    .replace(/^(Bom dia|Boa tarde|Boa noite)\b/, saudacao(agora));
  if (String(sexo).toUpperCase() === 'M') t = t.replace(/\bA senhora\b/g, 'O senhor').replace(/\ba senhora\b/g, 'o senhor');
  return t;
}

/** Estado da folha: passo 1 (abertura), 2 (sondagem, uma pergunta por vez), 3 (descoberta), 4 (código e resultado). */
export function novoFluxo() {
  return { passo: 1, pergunta: 0, ouviu: [], necessidade_tipo: '', necessidade: '' };
}
/** Alguma pergunta teve "Precisa de ajuda"? */
export const precisouAjuda = (st) => st.ouviu.includes('precisa');

/** Avança ou volta um passo (as perguntas contam como telas do passo 2). Devolve o mesmo objeto. */
export function moverFluxo(st, dir, nPerg = 3) {
  if (dir > 0) {
    if (st.passo === 2 && st.pergunta < nPerg - 1) st.pergunta++;
    else if (st.passo < 4) st.passo++;
  } else if (st.passo === 2 && st.pergunta > 0) st.pergunta--;
  else if (st.passo > 1) { st.passo--; if (st.passo === 2) st.pergunta = nPerg - 1; }
  return st;
}

const NOME_PASSO = { 1: 'Abertura', 2: 'Sondagem', 3: 'Descoberta', 4: 'Código e resultado' };

/**
 * HTML do passo atual. p = residência do CTN (filiado em atraso); cfg = E.cfg; quem = {vendedor, agora}.
 * Os botões usam data-acao: rel-avancar, rel-voltar, rel-ouviu (data-v bem|precisa), rel-tipo (data-v), reg-res (data-v).
 */
export function htmlPassoRelacionamento(st, p, cfg = {}, { vendedor = '', agora = new Date() } = {}) {
  const rot = roteiroDe(cfg);
  const fala = (t) => `<p class="rel-fala">${esc(personalizar(t, { nome: p.n, vendedor, sexo: p.sexo, agora }))}</p>`;
  const conduta = (t) => `<div class="rel-conduta">${ic('info-circle')}<span>${esc(t)}</span></div>`;
  const pontos = [1, 2, 3].map((i) => `<i class="${i < Math.min(st.passo, 4) ? 'feito' : i === st.passo ? 'agora' : ''}"></i>`).join('');
  const topo = `<div class="rel-topo">${st.passo > 1 ? `<button type="button" class="ico-btn" data-acao="rel-voltar" aria-label="Voltar um passo">${ic('arrow-left')}</button>` : `<span class="rel-ic" aria-hidden="true">${ic('heart-handshake')}</span>`}
<div class="flex1"><b class="rel-tit">Visita de relacionamento</b><span class="rel-k">${st.passo <= 3 ? `Passo ${st.passo} de 3 · ` : ''}${NOME_PASSO[st.passo]}</span></div><span class="rel-pontos" aria-hidden="true">${pontos}</span></div>`;
  let corpo = '';
  if (st.passo === 1) {
    corpo = `${fala(rot.abertura)}${conduta('Fale só com o titular e em particular. Tom leve: é uma visita de cuidado.')}
<button type="button" class="btn b-dark" style="margin-top:16px" data-acao="rel-avancar">Continuar ${ic('chevron-right')}</button>
<button type="button" class="link-mini rel-aus" data-acao="reg-res" data-v="titular_ausente">${ic('user')} Titular ausente: registrar e encerrar</button>`;
  } else if (st.passo === 2) {
    const k = Math.min(st.pergunta, rot.perguntas.length - 1);
    const ouviu = st.ouviu[k] || '';
    const ultima = k === rot.perguntas.length - 1;
    const nec = ouviu === 'precisa' ? `<div class="rel-nec">
<div class="lbl" style="margin-top:0">Do que o cliente precisa?</div>
<div class="chips">${Object.entries(TIPOS_NECESSIDADE).map(([v, t]) => `<button type="button" class="chip${st.necessidade_tipo === v ? ' on' : ''}" data-acao="rel-tipo" data-v="${v}" aria-pressed="${st.necessidade_tipo === v}">${esc(t)}</button>`).join('')}</div>
<div class="inp" style="margin-top:8px"><textarea id="rel-nec" rows="2" maxlength="200" placeholder="Detalhe em poucas palavras (opcional)">${esc(st.necessidade)}</textarea></div>
${conduta('Oriente o agendamento pela central da unidade. O vendedor não faz o agendamento.')}</div>` : '';
    corpo = `<div class="rel-perg">Pergunta ${k + 1} de ${rot.perguntas.length}</div>${fala(rot.perguntas[k])}
<div class="lbl">O que você ouviu?</div>
<div class="row" style="gap:8px"><button type="button" class="btn btn-p flex1 ${ouviu === 'bem' ? 'b-lime' : 'b-out'}" data-acao="rel-ouviu" data-v="bem" aria-pressed="${ouviu === 'bem'}">${ic('mood-smile')} Está tudo bem</button><button type="button" class="btn btn-p flex1 ${ouviu === 'precisa' ? 'b-lime' : 'b-out'}" data-acao="rel-ouviu" data-v="precisa" aria-pressed="${ouviu === 'precisa'}">${ic('stethoscope')} Precisa de ajuda</button></div>
${nec}
<button type="button" class="btn b-dark" style="margin-top:14px" data-acao="rel-avancar" ${ouviu ? '' : 'disabled'}>${ultima ? 'Continuar' : 'Próxima pergunta'} ${ic('chevron-right')}</button>`;
  } else if (st.passo === 3) {
    corpo = `${fala(rot.descoberta)}${conduta(rot.conduta)}
<button type="button" class="btn b-dark" style="margin-top:16px" data-acao="rel-avancar">${ic('qrcode')} Mostrar o código</button>`;
  } else {
    const link = cfg.regularizacao_link || 'https://negociacao.cartaodetodos.com.br';
    let qr;
    try { qr = qrSvg(link, { rotulo: 'QR Code do link oficial de negociação' }); } catch (_) { qr = '<div class="vazio">Não foi possível gerar o QR Code.</div>'; }
    const necTxt = precisouAjuda(st) && (st.necessidade_tipo || st.necessidade) ? `<div class="rel-nec-ok">${ic('stethoscope')}<span>Necessidade registrada: <b>${esc([TIPOS_NECESSIDADE[st.necessidade_tipo], st.necessidade].filter(Boolean).join(' · '))}</b></span></div>` : '';
    corpo = `<div class="reg-qr">${qr}<div class="reg-qr-t"><b>O titular aponta a câmera do próprio celular</b><span>Abre o site oficial de negociação. Nenhum dado de pagamento é digitado neste aparelho.</span><span class="reg-link">${esc(link.replace(/^https:\/\//, ''))}</span></div></div>
${necTxt}
<div class="lbl">Resultado</div>
<div class="reg-res">${ORDEM_REG.map((k) => `<button type="button" class="opcao-grande" data-acao="reg-res" data-v="${k}"><span class="og-ic ${k === 'regularizou_na_hora' ? 'og-lime' : ''}">${ic(ICONE_REG[k])}</span><span class="flex1"><b>${esc(RESULTADOS_REG[k])}</b></span>${ic('chevron-right')}</button>`).join('')}</div>
<label class="lbl" for="reg-obs" style="display:block">Observação (opcional)</label><div class="inp"><textarea id="reg-obs" rows="2" maxlength="300" placeholder="Opcional"></textarea></div>`;
  }
  return `${topo}<div class="sub rel-quem">${esc(p.n || '')} · Matrícula ${esc(p.m)}</div>${corpo}<div id="f-erro" role="alert"></div>`;
}

/** Campos do evento regularizacao (contrato 15.2 + 15.2a). Devolve {campos} ou {erro}. */
export function montarEventoRegularizacao(p, resultado, { obs = '', gps = null, necessidade_tipo = '', necessidade = '' } = {}) {
  if (!p || !p.m) return { erro: 'Residência sem matrícula.' };
  if (!ORDEM_REG.includes(resultado)) return { erro: 'Resultado inválido.' };
  const campos = { matricula: String(p.m), resultado };
  if (p.r != null && p.r !== '') campos.r = Number(p.r);
  if (p.num) campos.numero = String(p.num);
  const o = String(obs || '').trim();
  if (o) campos.obs = o.slice(0, 300);
  if (TIPOS_NECESSIDADE[necessidade_tipo]) campos.necessidade_tipo = necessidade_tipo;
  const n = String(necessidade || '').trim();
  if (n) { campos.necessidade = n.slice(0, 200); if (!campos.necessidade_tipo) campos.necessidade_tipo = 'outro'; }
  if (gps && gps.lat != null) { campos.lat = gps.lat; campos.lng = gps.lng; }
  return { campos };
}
