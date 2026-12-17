// Regularizar mensalidade (v0.7.1, contrato 15.2 + 15.2a; Igor 17/12 reprovou o fluxo forçado de 3 passos): só para
// filiado em atraso. A folha abre direto no QR do link oficial (o titular abre no PRÓPRIO celular; o vendedor nunca
// digita dado de pagamento) e nos 5 resultados. O roteiro da 15.2a virou "Ideia de roteiro": botão opcional, só leitura.
// O resultado vira o evento `regularizacao` na fila (como os outros); nomes do servidor sem mudança.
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

/** Estado da folha Regularizar mensalidade (v0.7.1): só o bloco opcional da necessidade e a observação. */
export function novaRegularizacao() {
  return { nec_aberto: false, necessidade_tipo: '', necessidade: '', obs: '' };
}

const conduta = (t) => `<div class="rel-conduta">${ic('info-circle')}<span>${esc(t)}</span></div>`;
/** Botão secundário e discreto que abre a Ideia de roteiro (ficha e folha). */
export const botaoRoteiro = (m) => `<button type="button" class="link-mini rot-btn" data-acao="rel-roteiro"${m ? ` data-m="${esc(m)}"` : ''}>${ic('message-circle')} Ideia de roteiro</button>`;

/**
 * v0.7.1 (Igor 17/12: "um botão para o vendedor poder clicar ou não"): a folha abre direto no QR do link oficial e
 * nos 5 resultados. A necessidade do cliente é um bloco opcional e recolhido. data-acao: rel-roteiro, rel-tipo, reg-res.
 */
export function htmlFolhaRegularizar(p, cfg = {}, st = novaRegularizacao()) {
  const link = cfg.regularizacao_link || 'https://negociacao.cartaodetodos.com.br';
  let qr;
  try { qr = qrSvg(link, { rotulo: 'QR Code do link oficial de negociação' }); } catch (_) { qr = '<div class="vazio">Não foi possível gerar o QR Code.</div>'; }
  const chips = Object.entries(TIPOS_NECESSIDADE).map(([v, t]) => `<button type="button" class="chip${st.necessidade_tipo === v ? ' on' : ''}" data-acao="rel-tipo" data-v="${v}" aria-pressed="${st.necessidade_tipo === v}">${esc(t)}</button>`).join('');
  return `<div class="rel-topo"><span class="rel-ic" aria-hidden="true">${ic('qrcode')}</span><div class="flex1"><b class="rel-tit">Regularizar mensalidade</b><span class="rel-k">${esc(p.n || '')} · Matrícula ${esc(p.m)}</span></div></div>
<div class="reg-qr">${qr}<div class="reg-qr-t"><b>O titular aponta a câmera do próprio celular</b><span>Abre o site oficial de negociação. Nenhum dado de pagamento é digitado neste aparelho.</span><span class="reg-link">${esc(link.replace(/^https:\/\//, ''))}</span></div></div>
<div class="reg-apoio">${botaoRoteiro()}<span class="reg-aviso">${ic('lock')} Fale só com o titular e em particular</span></div>
<details class="rel-nec"${st.nec_aberto ? ' open' : ''}><summary>${ic('stethoscope')}<span class="flex1">O cliente precisa de algo? <i>(opcional)</i></span>${ic('chevron-down')}</summary>
<div class="chips" style="margin-top:10px">${chips}</div>
<div class="inp" style="margin-top:8px"><textarea id="rel-nec" rows="2" maxlength="200" placeholder="Detalhe em poucas palavras (opcional)">${esc(st.necessidade)}</textarea></div>
${conduta('Oriente o agendamento pela central da unidade. O vendedor não faz o agendamento.')}</details>
<div class="lbl">Resultado</div>
<div class="reg-res">${ORDEM_REG.map((k) => `<button type="button" class="opcao-grande" data-acao="reg-res" data-v="${k}"><span class="og-ic ${k === 'regularizou_na_hora' ? 'og-lime' : ''}">${ic(ICONE_REG[k])}</span><span class="flex1"><b>${esc(RESULTADOS_REG[k])}</b></span>${ic('chevron-right')}</button>`).join('')}</div>
<label class="lbl" for="reg-obs" style="display:block">Observação (opcional)</label><div class="inp"><textarea id="reg-obs" rows="2" maxlength="300" placeholder="Opcional">${esc(st.obs)}</textarea></div>
<div id="f-erro" role="alert"></div>`;
}

/**
 * v0.7.1: "Ideia de roteiro (opcional)": o roteiro inteiro numa tela só, que rola, personalizado. Só leitura de apoio:
 * nada a marcar. data-acao: rot-fechar.
 */
export function htmlIdeiaRoteiro(p, cfg = {}, { vendedor = '', agora = new Date() } = {}) {
  const rot = roteiroDe(cfg);
  const pz = (t) => esc(personalizar(t, { nome: p.n, vendedor, sexo: p.sexo, agora }));
  const sec = (n, tit, corpo) => `<div class="rot-sec"><div class="rot-k"><span>${n}</span>${tit}</div>${corpo}</div>`;
  return `<div class="rel-topo"><span class="rel-ic" aria-hidden="true">${ic('message-circle')}</span><div class="flex1"><b class="rel-tit">Ideia de roteiro <i class="rot-opc">(opcional)</i></b><span class="rel-k">Apoio para a conversa com ${esc(personalizar('[nome]', { nome: p.n }))} · use se quiser</span></div></div>
${sec(1, 'Abertura', `<p class="rot-fala">${pz(rot.abertura)}</p>`)}
${sec(2, 'Sondagem', `<ul class="rot-lista">${rot.perguntas.map((q) => `<li>${pz(q)}</li>`).join('')}</ul>`)}
${sec(3, 'Descoberta', `<p class="rot-fala">${pz(rot.descoberta)}</p>`)}
${conduta(rot.conduta)}
<button type="button" class="btn b-out" style="margin-top:16px" data-acao="rot-fechar">${ic('x')} Fechar</button>`;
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
