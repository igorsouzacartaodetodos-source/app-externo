// Regularizar mensalidade (v0.7.2, contrato 15.2 + 15.2a + 15.8; Igor 17/12): só para filiado em atraso. A folha
// abre direto nas 3 abas de canal (site oficial, WhatsApp da Adimplência, PIX da unidade), cada uma com QR grande (o
// titular usa o PRÓPRIO celular; o vendedor nunca digita dado de pagamento), e nos 7 resultados; pagou_pix e
// pagou_site pedem foto do comprovante. O roteiro da 15.2a virou "Ideia de roteiro": botão opcional, só leitura.
// O resultado vira o evento `regularizacao` na fila (como os outros); nomes do servidor sem mudança.
import { ic } from './icones.js';
import { esc } from './util.js';
import { qrSvg } from './qr.js';
import { RESULTADOS_REG, CANAIS_REG } from './estado.js';
import { brCodePix, txidDe } from './pix.js';

/** 15.8: resultados oferecidos, nesta ordem. pagou_pix e pagou_site pedem foto. */
export const ORDEM_REG = ['pagou_pix', 'pagou_site', 'chamou_adimplencia', 'vai_regularizar', 'titular_ausente', 'recusou', 'ja_em_dia'];
export const PEDE_FOTO = { pagou_pix: 'pix', pagou_site: 'site' };
const ICONE_REG = { pagou_pix: 'qrcode', pagou_site: 'world', chamou_adimplencia: 'brand-whatsapp', vai_regularizar: 'calendar', titular_ausente: 'user', recusou: 'circle-x', ja_em_dia: 'shield-check' };
/** Resultado que combina com o canal aberto (fica em destaque). */
const DO_CANAL = { pix: 'pagou_pix', site: 'pagou_site', whatsapp: 'chamou_adimplencia' };
export const ORDEM_CANAIS = ['site', 'whatsapp', 'pix'];
/** 15.9: canal gravado pelo resultado (os demais resultados gravam a aba que estava aberta). */
export const CANAL_DO_RESULTADO = { pagou_pix: 'pix', pagou_site: 'site', chamou_adimplencia: 'whatsapp' };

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

/** 15.8: forma de pagamento da matrícula (campo forma_pag das portas, do BI) → 'cartao' | 'boleto' | ''. */
export function formaPagamento(f) {
  const t = String(f || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  if (/boleto|carne|carn/.test(t)) return 'boleto';
  if (/cartao|credito|debito|recorrente/.test(t)) return 'cartao';
  return '';
}
/** 15.8: na descoberta, boleto diz "não consta o pagamento"; cartão (e desconhecido) fica com "não foi debitada". */
export function descobertaPorForma(texto, forma) {
  if (formaPagamento(forma) !== 'boleto') return texto;
  return String(texto).replace(/consta que a mensalidade (do mês passado|de [^ ,.]+) não foi debitada/i, (_, q) => `não consta o pagamento da mensalidade ${q}`);
}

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

/** Estado da folha Regularizar mensalidade (v0.7.2): canal aberto, necessidade opcional, observação e a foto. */
export function novaRegularizacao() {
  return { canal: 'site', nec_aberto: false, necessidade_tipo: '', necessidade: '', obs: '', pedindoFoto: '', foto: null };
}

const conduta = (t) => `<div class="rel-conduta">${ic('info-circle')}<span>${esc(t)}</span></div>`;
/** 15.9: roteiro null/vazio na CONFIG = o botão Ideia de roteiro some. */
export function temRoteiro(cfg = {}) {
  let r = cfg.regularizacao_roteiro;
  if (typeof r === 'string') { try { r = JSON.parse(r); } catch (_) { r = null; } }
  return !!(r && typeof r === 'object' && ['abertura', 'descoberta', 'conduta'].some((k) => typeof r[k] === 'string' && r[k].trim()) || (r && Array.isArray(r.perguntas) && r.perguntas.length));
}
/** Botão secundário e discreto que abre a Ideia de roteiro (ficha e folha). */
export const botaoRoteiro = (m) => `<button type="button" class="link-mini rot-btn" data-acao="rel-roteiro"${m ? ` data-m="${esc(m)}"` : ''}>${ic('message-circle')} Ideia de roteiro</button>`;

/** 15.8: link do WhatsApp da Adimplência com o texto pronto e a matrícula. */
export const TEXTO_ADIMPLENCIA_PADRAO = 'Olá! Quero regularizar a mensalidade do Cartão de TODOS. Matrícula <matrícula>.';
export function linkWhatsAdimplencia(cfg = {}, matricula = '') {
  const n = String(cfg.adimplencia_whatsapp || '551151044859').replace(/\D/g, '');
  const modelo = typeof cfg.adimplencia_texto === 'string' && /<matr[ií]cula>/i.test(cfg.adimplencia_texto) ? cfg.adimplencia_texto : TEXTO_ADIMPLENCIA_PADRAO;
  const t = modelo.replace(/<matr[ií]cula>/gi, String(matricula)); // 15.9: o servidor manda o texto com o marcador
  return `https://wa.me/${n}?text=${encodeURIComponent(t)}`;
}
const semAcento = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/gi, '').toLowerCase();
const APELIDO = { mb: "M'Boi Mirim", pa: 'Parelheiros' };
/**
 * 15.9: chave PIX (CNPJ) pelo nome da unidade da residência (`u`), comparado sem acento, sem maiúscula e sem sinais;
 * sem `u` (ou sem chave para ela), a unidade do vendedor. Nome e cidade do recebedor vêm de config_app.regularizacao.pix.
 */
export function pixDaPorta(p, cfg = {}, unidadeVendedor = '') {
  const chaves = cfg.pix_chaves && typeof cfg.pix_chaves === 'object' ? cfg.pix_chaves : {};
  const achar = (u) => { const a = semAcento(APELIDO[semAcento(u)] || u); if (!a) return null; const k = Object.keys(chaves).find((x) => semAcento(x) === a); return k ? [k, chaves[k]] : null; };
  const par = achar(p && p.u) || achar(unidadeVendedor);
  if (!par) throw new Error('Chave PIX da unidade não configurada.');
  const chave = String(par[1]).replace(/\D/g, '');
  const txid = txidDe(p && p.m);
  const code = brCodePix({ chave, nome: cfg.pix_nome || 'CARTAO DE TODOS', cidade: cfg.pix_cidade || 'SAO PAULO', txid });
  return { nome_unidade: par[0], chave, code, txid };
}
export const cnpjFormatado = (c) => String(c).replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');
const telFormatado = (n) => String(n).replace(/^55(\d{2})(\d{4,5})(\d{4})$/, '($1) $2-$3');
const qrOuAviso = (txt, rotulo) => { try { return qrSvg(txt, { rotulo }); } catch (_) { return '<div class="vazio">Não foi possível gerar o QR Code.</div>'; } };

/** Conteúdo da aba do canal: QR grande + uma linha do que acontece + o dado em texto. */
function htmlCanal(canal, p, cfg, unidadeVendedor) {
  if (canal === 'whatsapp') {
    const n = String(cfg.adimplencia_whatsapp || '551151044859').replace(/\D/g, '');
    return `<div class="reg-qr-g">${qrOuAviso(linkWhatsAdimplencia(cfg, p.m), 'QR Code do WhatsApp da Adimplência')}</div>
<div class="reg-qr-t"><b>Abre a conversa com a Adimplência no celular do titular</b><span>A mensagem já vai escrita com a matrícula ${esc(p.m)}. Ele só toca em enviar.</span><span class="reg-link">${ic('brand-whatsapp')} ${esc(telFormatado(n))} · Adimplência</span></div>`;
  }
  if (canal === 'pix') {
    let px;
    try { px = pixDaPorta(p, cfg, unidadeVendedor); } catch (_) { return '<div class="vazio">Chave PIX da unidade não configurada.</div>'; }
    return `<div class="reg-qr-g">${qrOuAviso(px.code, `QR Code do PIX da unidade ${px.nome_unidade}`)}</div>
<div class="reg-qr-t"><b>PIX da unidade ${esc(px.nome_unidade)}</b><span>O titular lê no aplicativo do banco e confere o valor lá. Identificador: ${esc(px.txid)}.</span>
<div class="reg-chave"><span class="flex1"><span class="rk">Chave PIX (CNPJ)</span><b>${esc(cnpjFormatado(px.chave))}</b></span><button type="button" class="btn btn-p b-out reg-copiar" data-acao="reg-copiar" data-v="${esc(px.chave)}">${ic('copy')} Copiar chave</button></div></div>`;
  }
  const link = cfg.regularizacao_link || 'https://negociacao.cartaodetodos.com.br';
  return `<div class="reg-qr-g">${qrOuAviso(link, 'QR Code do link oficial de negociação')}</div>
<div class="reg-qr-t"><b>O titular aponta a câmera do próprio celular</b><span>Abre o site oficial de negociação. Nenhum dado de pagamento é digitado neste aparelho.</span><span class="reg-link">${ic('world')} ${esc(link.replace(/^https:\/\//, ''))}</span></div>`;
}

/** Passo da foto (pagou_pix / pagou_site): obrigatória, câmera ou galeria. */
function htmlFoto(st) {
  const pix = st.pedindoFoto === 'pagou_pix';
  const tit = pix ? 'Foto do comprovante do PIX' : 'Foto ou print da tela de pagamento concluído';
  const prev = st.foto && st.foto.dataUrl
    ? `<div class="reg-foto-prev"><img src="${esc(st.foto.dataUrl)}" alt="Foto escolhida"><span>${ic('circle-check')} Foto pronta · ${esc(String(st.foto.w))} × ${esc(String(st.foto.h))} px</span></div>`
    : `<div class="reg-foto-vazia">${ic('camera')}<span>Nenhuma foto ainda</span></div>`;
  return `<div class="reg-foto">
<div class="reg-foto-res">${ic(ICONE_REG[st.pedindoFoto])}<b class="flex1">${esc(RESULTADOS_REG[st.pedindoFoto])}</b><button type="button" class="link-mini" data-acao="reg-foto-voltar">Trocar</button></div>
<div class="lbl" style="margin-top:14px">${esc(tit)} <span class="obrig">obrigatória</span></div>
${prev}
<div class="row" style="gap:8px;margin-top:10px">
<label class="btn btn-p b-out flex1">${ic('camera')} Tirar foto<input type="file" id="reg-foto-cam" accept="image/*" capture="environment" hidden></label>
<label class="btn btn-p b-out flex1">${ic('photo')} Galeria<input type="file" id="reg-foto-gal" accept="image/*" hidden></label></div>
${conduta('A foto fica guardada no celular e é enviada sozinha quando houver internet.')}
<button type="button" class="btn b-dark" style="margin-top:14px" data-acao="reg-confirmar"${st.foto ? '' : ' disabled'}>${ic('check')} Registrar</button></div>`;
}

/**
 * v0.7.2 (15.8): abas de canal (Site oficial, WhatsApp da Adimplência, PIX da unidade), cada uma com QR grande; os
 * 7 resultados; pagou_pix e pagou_site abrem o passo da foto. data-acao: reg-canal, reg-copiar, rel-roteiro, rel-tipo,
 * reg-res, reg-foto-voltar, reg-confirmar.
 */
export function htmlFolhaRegularizar(p, cfg = {}, st = novaRegularizacao(), { unidadeVendedor = '' } = {}) {
  const topo = `<div class="rel-topo"><span class="rel-ic" aria-hidden="true">${ic('qrcode')}</span><div class="flex1"><b class="rel-tit">Regularizar mensalidade</b><span class="rel-k">${esc(p.n || '')} · Matrícula ${esc(p.m)}</span></div></div>`;
  if (st.pedindoFoto) return `${topo}${htmlFoto(st)}<div id="f-erro" role="alert"></div>`;
  const canal = ORDEM_CANAIS.includes(st.canal) ? st.canal : 'site';
  const abas = `<div class="reg-abas" role="tablist" aria-label="Canal de pagamento">${ORDEM_CANAIS.map((c) => `<button type="button" role="tab" class="reg-aba${c === canal ? ' on' : ''}" data-acao="reg-canal" data-v="${c}" aria-selected="${c === canal}">${ic({ site: 'world', whatsapp: 'brand-whatsapp', pix: 'qrcode' }[c])}<span>${esc(CANAIS_REG[c])}</span></button>`).join('')}</div>`;
  const chips = Object.entries(TIPOS_NECESSIDADE).map(([v, t]) => `<button type="button" class="chip${st.necessidade_tipo === v ? ' on' : ''}" data-acao="rel-tipo" data-v="${v}" aria-pressed="${st.necessidade_tipo === v}">${esc(t)}</button>`).join('');
  return `${topo}${abas}
<div class="reg-qr reg-qr-canal" role="tabpanel">${htmlCanal(canal, p, cfg, unidadeVendedor)}</div>
<div class="reg-apoio">${temRoteiro(cfg) ? botaoRoteiro() : ''}<span class="reg-aviso">${ic('lock')} Fale só com o titular e em particular</span></div>
<details class="rel-nec"${st.nec_aberto ? ' open' : ''}><summary>${ic('stethoscope')}<span class="flex1">O cliente precisa de algo? <i>(opcional)</i></span>${ic('chevron-down')}</summary>
<div class="chips" style="margin-top:10px">${chips}</div>
<div class="inp" style="margin-top:8px"><textarea id="rel-nec" rows="2" maxlength="200" placeholder="Detalhe em poucas palavras (opcional)">${esc(st.necessidade)}</textarea></div>
${conduta('Oriente o agendamento pela central da unidade. O vendedor não faz o agendamento.')}</details>
<div class="lbl">Resultado</div>
<div class="reg-res">${ORDEM_REG.map((k) => `<button type="button" class="opcao-grande${DO_CANAL[canal] === k ? ' og-destaque' : ''}" data-acao="reg-res" data-v="${k}"><span class="og-ic ${DO_CANAL[canal] === k ? 'og-lime' : ''}">${ic(ICONE_REG[k])}</span><span class="flex1"><b>${esc(RESULTADOS_REG[k])}</b>${PEDE_FOTO[k] ? '<small>com foto obrigatória</small>' : k === 'chamou_adimplencia' ? '<small>conferido depois pela ZTALK</small>' : ''}</span>${ic('chevron-right')}</button>`).join('')}</div>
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
${sec(3, 'Descoberta', `<p class="rot-fala">${pz(descobertaPorForma(rot.descoberta, p.forma_pag))}</p>`)}
${conduta(rot.conduta)}
<button type="button" class="btn b-out" style="margin-top:16px" data-acao="rot-fechar">${ic('x')} Fechar</button>`;
}

/** Campos do evento regularizacao (contrato 15.2 + 15.2a + 15.8). Devolve {campos} ou {erro}. */
export function montarEventoRegularizacao(p, resultado, { obs = '', gps = null, necessidade_tipo = '', necessidade = '', canal = '', comprovante_id = '' } = {}) {
  if (!p || !p.m) return { erro: 'Residência sem matrícula.' };
  if (!ORDEM_REG.includes(resultado)) return { erro: 'Resultado inválido.' };
  if (PEDE_FOTO[resultado] && !comprovante_id) return { erro: 'Falta a foto do comprovante.' };
  const campos = { matricula: String(p.m), resultado };
  const c = CANAL_DO_RESULTADO[resultado] || canal; // 15.9: pagamento/chamada gravam o próprio canal; os outros, a aba aberta
  if (CANAIS_REG[c]) campos.canal = c;
  if (comprovante_id) campos.comprovante_id = String(comprovante_id);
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
