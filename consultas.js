// v0.8 (contrato 16.2 a 16.4): pedido de consulta para o filiado ou dependente, e o acompanhamento no app do vendedor.
// Só HTML, validação e contas puras: os cliques ficam no app.js (folhaConsulta, folhaConsultas) e a fila em estado.js.
import { ic } from './icones.js';
import { esc, soDigitos, cpfValido, mascararCpfDigitando, cpfMascarado, telefoneBonito, chaveNome, data } from './util.js';
import { ESPECIALIDADES_PADRAO, CLINICAS_PADRAO } from './estado.js';

const dataBR = (t) => { const d = data(t); return d ? `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}` : ''; };
export const TURNOS = { manha: 'Manhã', tarde: 'Tarde', qualquer: 'Qualquer horário' };
export const OUTRA = 'Outra';
export const OBS_MAX = 300;
export const OUTRA_MAX = 80;
/** 16.3: situações do pedido (nome mostrado ao vendedor) e o tom pastel da etiqueta. */
export const SITUACOES_CONSULTA = {
  pedido: 'Pedido enviado', enviado_clinica: 'Aguardando a clínica', opcoes: 'Horários recebidos', cliente_escolheu: 'Paciente escolheu',
  marcacao_pedida: 'Marcação pedida à clínica', marcada: 'Consulta marcada', lembrete_enviado: 'Lembrete enviado',
  presenca_confirmada: 'Presença confirmada', remarcar: 'Remarcar', cancelada: 'Cancelada', sem_resposta: 'Sem resposta',
};
const TOM = {
  pedido: 'cs-t-areia', enviado_clinica: 'cs-t-areia', opcoes: 'cs-t-azul', cliente_escolheu: 'cs-t-azul', marcacao_pedida: 'cs-t-azul',
  marcada: 'cs-t-verde', lembrete_enviado: 'cs-t-verde', presenca_confirmada: 'cs-t-verde', remarcar: 'cs-t-lilas', cancelada: 'cs-t-cinza', sem_resposta: 'cs-t-cinza',
};
const MARCADAS = new Set(['marcada', 'lembrete_enviado', 'presenca_confirmada']);

/** `c_` + 12 letras/números (16.4), gerado no app: o servidor usa para não gravar duas vezes. */
export function novoConsultaId() {
  const abc = 'abcdefghijklmnopqrstuvwxyz0123456789';
  const b = new Uint8Array(12);
  (globalThis.crypto && globalThis.crypto.getRandomValues ? globalThis.crypto.getRandomValues(b) : b.forEach((_, i) => { b[i] = Math.floor(Math.random() * 256); }));
  return `c_${[...b].map((x) => abc[x % abc.length]).join('')}`;
}

/** Data AAAA-MM-DD ou DD/MM/AAAA → Date local (meio-dia) ou null. */
function dataNasc(t) {
  const s = String(t || '').trim();
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  let a, me, d;
  if (m) [a, me, d] = [+m[1], +m[2], +m[3]];
  else if ((m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(s))) [d, me, a] = [+m[1], +m[2], +m[3]];
  else return null;
  const x = new Date(a, me - 1, d, 12);
  return x.getFullYear() === a && x.getMonth() === me - 1 && x.getDate() === d ? x : null;
}
/** Idade em anos completos (só para mostrar ao lado da data; quem grava a idade é o servidor). */
export function idadeDe(nasc, hoje = new Date()) {
  const n = dataNasc(nasc); if (!n) return null;
  let i = hoje.getFullYear() - n.getFullYear();
  if (hoje.getMonth() < n.getMonth() || (hoje.getMonth() === n.getMonth() && hoje.getDate() < n.getDate())) i--;
  return i;
}
export const nascISO = (t) => { const n = dataNasc(t); return n ? `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-${String(n.getDate()).padStart(2, '0')}` : ''; };

/** Especialidades da CONFIG (sem "Outra", que o app acrescenta no fim). */
export const especialidadesDe = (cfg = {}) => (Array.isArray(cfg.consultas_especialidades) && cfg.consultas_especialidades.length ? cfg.consultas_especialidades : ESPECIALIDADES_PADRAO);
/**
 * 16.2: clínicas da unidade da residência (`u`), senão a do vendedor; o nome é comparado sem acento e sem maiúscula.
 * Devolve {unidade, lista:[{id, nome, descricao}]} (lista vazia = unidade sem clínica configurada).
 */
export function clinicasDe(cfg = {}, u = '', unidadeVendedor = '') {
  const tab = cfg.consultas_clinicas && typeof cfg.consultas_clinicas === 'object' ? cfg.consultas_clinicas : CLINICAS_PADRAO;
  const apelido = { mb: "M'Boi Mirim", pa: 'Parelheiros' };
  const achar = (x) => { const k = chaveNome(apelido[chaveNome(x)] || x); if (!k) return null; const nome = Object.keys(tab).find((n) => chaveNome(n) === k); return nome ? { unidade: nome, lista: tab[nome] } : null; };
  return achar(u) || achar(unidadeVendedor) || { unidade: '', lista: [] };
}
export const nomeClinica = (cfg, id) => {
  const tab = cfg && cfg.consultas_clinicas && typeof cfg.consultas_clinicas === 'object' ? cfg.consultas_clinicas : CLINICAS_PADRAO;
  for (const l of Object.values(tab)) { const c = (l || []).find((x) => x.id === id); if (c) return c.nome; }
  return id || '';
};

/** Estado inicial da folha: titular = dados do CTN (podem ser corrigidos); dependente = em branco. */
export function novaConsulta(p = {}, { cpfCompleto = '', clinicas = [] } = {}) {
  return {
    paciente_tipo: 'titular', ...dadosPaciente('titular', p, cpfCompleto),
    especialidade: '', especialidade_outra: '', clinica: clinicas.length === 1 ? clinicas[0].id : '', turno: '', autorizou: false, observacao: '',
  };
}
export function dadosPaciente(tipo, p = {}, cpfCompleto = '') {
  if (tipo !== 'titular') return { nome: '', telefone: '', email: '', sem_email: false, cpf: '', nascimento: '' };
  return { nome: p.n || '', telefone: telefoneBonito(soDigitos(p.tel)), email: p.email || '', sem_email: false, cpf: cpfCompleto ? mascararCpfDigitando(cpfCompleto) : '', nascimento: nascISO(p.nasc) };
}

/**
 * Valida como o servidor (16.4) e monta o evento `consulta_pedido`. Erro → {erro, foco}. O vendedor nunca digita a idade.
 */
export function montarPedidoConsulta(st, { p = {}, cfg = {}, unidadeVendedor = '', hoje = new Date(), consulta_id = '' } = {}) {
  const tipo = st.paciente_tipo === 'dependente' ? 'dependente' : 'titular';
  const nome = String(st.nome || '').trim().replace(/\s+/g, ' ');
  if (nome.length < 3) return { erro: 'Informe o nome do paciente.', foco: '#cs-nome' };
  const tel = soDigitos(st.telefone).replace(/^55(?=\d{10,11}$)/, '');
  if (tel.length < 10 || tel.length > 11) return { erro: 'Telefone inválido: informe o DDD e o número.', foco: '#cs-tel' };
  const email = String(st.email || '').trim();
  if (!st.sem_email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { erro: 'Informe o e-mail do paciente ou toque em Não tem e-mail.', foco: '#cs-email' };
  const cpf = soDigitos(st.cpf);
  if (!cpfValido(cpf)) return { erro: 'CPF inválido: confira os 11 números.', foco: '#cs-cpf' };
  const nasc = nascISO(st.nascimento); const anos = idadeDe(nasc, hoje);
  if (!nasc || anos == null || anos < 0 || anos > 120) return { erro: 'Data de nascimento inválida.', foco: '#cs-nasc' };
  // 16.6: um item da lista, ou "Outra" + especialidade_outra (até 80; o servidor grava "Outra: <texto>")
  let esp = String(st.especialidade || '').trim();
  const outra = esp === OUTRA ? String(st.especialidade_outra || '').trim().replace(/\s+/g, ' ') : '';
  if (esp !== OUTRA && esp && !especialidadesDe(cfg).includes(esp)) esp = '';
  if (!esp || (esp === OUTRA && !outra)) return { erro: esp === OUTRA ? 'Escreva a especialidade.' : 'Escolha a especialidade.', foco: esp === OUTRA ? '#cs-esp-outra' : '#cs-esp' };
  if (outra.length > OUTRA_MAX) return { erro: `A especialidade tem mais de ${OUTRA_MAX} caracteres.`, foco: '#cs-esp-outra' };
  const { lista } = clinicasDe(cfg, p.u, unidadeVendedor);
  if (!lista.some((c) => c.id === st.clinica)) return { erro: 'Escolha a clínica.', foco: null };
  if (!TURNOS[st.turno]) return { erro: 'Escolha o turno.', foco: null };
  if (st.autorizou !== true) return { erro: 'Confirme a autorização do paciente para receber os horários pelo WhatsApp.', foco: null };
  const obs = String(st.observacao || '').trim();
  if (obs.length > OBS_MAX) return { erro: `A observação tem mais de ${OBS_MAX} caracteres.`, foco: '#cs-obs' };
  const campos = {
    consulta_id: consulta_id || novoConsultaId(), matricula: String(p.m || ''), paciente_tipo: tipo, paciente_nome: nome, telefone: tel,
    email: st.sem_email ? '' : email, sem_email: !!st.sem_email, cpf, nascimento: nasc, especialidade: esp, clinica: st.clinica,
    turno: st.turno, autorizou_whatsapp: true,
  };
  if (esp === OUTRA) campos.especialidade_outra = outra;
  if (obs) campos.observacao = obs;
  return { campos };
}

// ---------- folha "Marcar consulta" (16.2) ----------
/** Corpo da folha. `cpfCtn` = o CPF do CTN mascarado (titular sem o CPF completo carregado: botão Ver CPF). */
export function htmlFolhaConsulta(p, cfg, st, { unidadeVendedor = '', cpfCtn = '', hoje = new Date() } = {}) {
  const tit = st.paciente_tipo !== 'dependente';
  const { lista } = clinicasDe(cfg, p.u, unidadeVendedor);
  const anos = idadeDe(st.nascimento, hoje);
  const esps = especialidadesDe(cfg);
  const espSel = st.especialidade;
  const seg = (acao, val, ops) => `<div class="seg" role="group">${ops.map(([v, t]) => `<button type="button" data-acao="${acao}" data-v="${v}" aria-pressed="${val === v}">${t}</button>`).join('')}</div>`;
  const campo = (id, rot, inp, extra = '') => `<label class="lbl" for="${id}" style="display:block">${rot}</label><div class="inp">${inp}</div>${extra}`;
  return `<div class="rel-topo"><span class="rel-ic cs-ic" aria-hidden="true">${ic('stethoscope')}</span><div class="flex1"><b class="rel-tit">Marcar consulta</b><span class="rel-k">${esc(p.n || '')} · Matrícula ${esc(p.m || '')}</span></div></div>
<div class="lbl">Paciente</div>
${seg('cs-pac', tit ? 'titular' : 'dependente', [['titular', 'Titular'], ['dependente', 'Dependente']])}
<div class="sub cs-dica">${tit ? 'Dados do CTN. Corrija se algo mudou.' : 'Preencha os dados do dependente.'}</div>
${campo('cs-nome', 'Nome do paciente', `<input id="cs-nome" autocapitalize="words" autocomplete="off" value="${esc(st.nome)}" placeholder="Nome completo">`)}
${campo('cs-tel', 'Telefone com DDD', `<input id="cs-tel" type="tel" inputmode="numeric" value="${esc(st.telefone)}" placeholder="(11) 9____-____">`)}
<label class="lbl" for="cs-email" style="display:block">E-mail</label>
<div class="row cs-email" style="gap:8px"><div class="inp flex1"><input id="cs-email" type="email" inputmode="email" autocomplete="off" value="${esc(st.sem_email ? '' : st.email)}" placeholder="${st.sem_email ? 'Sem e-mail' : 'nome@exemplo.com'}" ${st.sem_email ? 'disabled' : ''}></div><button type="button" class="chip cs-semail" data-acao="cs-semail" aria-pressed="${!!st.sem_email}">Não tem e-mail</button></div>
${campo('cs-cpf', 'CPF', `<input id="cs-cpf" inputmode="numeric" autocomplete="off" value="${esc(st.cpf)}" placeholder="${tit && cpfCtn ? esc(cpfCtn) : '000.000.000-00'}">`,
    tit && cpfCtn && !soDigitos(st.cpf) ? `<button type="button" class="link-mini cs-vercpf" data-acao="cs-vercpf">${ic('eye')} Ver CPF do CTN</button>` : '')}
<label class="lbl" for="cs-nasc" style="display:block">Data de nascimento</label>
<div class="row" style="gap:10px;align-items:center"><div class="inp flex1"><input id="cs-nasc" type="date" value="${esc(nascISO(st.nascimento))}" max="${esc(nascISO(`${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, '0')}-${String(hoje.getDate()).padStart(2, '0')}`))}"></div><span class="cs-idade" id="cs-idade">${anos != null && anos >= 0 && anos <= 120 ? `· ${anos} ${anos === 1 ? 'ano' : 'anos'}` : ''}</span></div>
<label class="lbl" for="cs-esp" style="display:block">Especialidade</label>
<div class="inp"><select id="cs-esp"><option value="">Escolha a especialidade</option>${esps.map((e) => `<option${e === espSel ? ' selected' : ''}>${esc(e)}</option>`).join('')}<option${espSel === OUTRA ? ' selected' : ''}>${OUTRA}</option></select></div>
${espSel === OUTRA ? `<div class="inp" style="margin-top:8px"><input id="cs-esp-outra" maxlength="${OUTRA_MAX}" value="${esc(st.especialidade_outra)}" placeholder="Qual especialidade?"></div>` : ''}
<div class="lbl">Clínica</div>
${lista.length ? `<div class="cs-clinicas" role="radiogroup" aria-label="Clínica">${lista.map((c) => `<button type="button" role="radio" class="cs-cli" data-acao="cs-cli" data-v="${esc(c.id)}" aria-checked="${st.clinica === c.id}"><span class="cs-radio" aria-hidden="true"></span><span class="flex1"><b>${esc(c.nome)}</b><span>${esc(c.descricao || '')}</span></span></button>`).join('')}</div>`
    : '<div class="vazio">Nenhuma clínica configurada para esta unidade. Fale com o líder.</div>'}
<div class="sub cs-rodape">${ic('building-hospital')} O Cartão de TODOS também vale em qualquer unidade AmorSaúde do Brasil.</div>
<div class="lbl">Turno</div>
${seg('cs-turno', st.turno, Object.entries(TURNOS))}
<button type="button" class="linha-chave cs-aut" role="switch" aria-checked="${!!st.autorizou}" data-acao="cs-aut"><span style="font-size:14px;line-height:1.3">O paciente autorizou receber os horários e a confirmação pelo WhatsApp</span><span class="chave" aria-hidden="true"></span></button>
<label class="lbl" for="cs-obs" style="display:block">Observação <small>(opcional)</small></label>
<div class="inp"><textarea id="cs-obs" rows="2" maxlength="${OBS_MAX}" placeholder="Ex.: prefere depois das 10h">${esc(st.observacao)}</textarea></div>
<div class="cs-aviso">${ic('alert-triangle')} Não escreva sintomas nem diagnóstico</div>
<div id="f-erro" role="alert"></div>
<button type="button" class="btn b-lime" style="margin-top:12px" data-acao="cs-enviar">${ic('send')} Enviar pedido</button>`;
}

// ---------- acompanhamento (16.3) ----------
export const textoSituacaoConsulta = (c) => (c && c._recusado ? 'Pedido recusado' : SITUACOES_CONSULTA[c && c.situacao] || (c && c.situacao_nome) || 'Pedido enviado');
const clinicaDe = (c, cfg) => c.clinica_nome || nomeClinica(cfg, c.clinica);
const turnoDe = (c) => TURNOS[c.turno] || c.turno_nome || '';
/** Fila: "Outra" + texto; servidor: "Outra: <texto>". Na tela, só o texto. */
const especialidadeDe = (c) => (c.especialidade === OUTRA && c.especialidade_outra ? c.especialidade_outra : String(c.especialidade || '').replace(/^Outra:\s*/, ''));
export const consultaMarcada = (c) => MARCADAS.has(c && c.situacao);
const diaHora = (t) => { const s = String(t || ''); const m = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}))?/.exec(s); return m ? `${m[3]}/${m[2]}${m[4] ? ` às ${m[4]}h${m[5]}` : ''}` : ''; };
/** Opções de horário que a clínica mandou (texto ou lista). */
function opcoesTexto(o) {
  if (Array.isArray(o)) return o.map((x) => (typeof x === 'string' ? x : [x.data && dataBR(x.data), x.hora].filter(Boolean).join(' às '))).filter(Boolean);
  return String(o || '').split(/\s*[;\n]\s*/).filter(Boolean);
}
/** Um pedido: paciente, especialidade, clínica e turno; a situação com a data; consulta marcada mostra dia, hora e clínica. */
export function htmlItemConsulta(c, cfg = {}) {
  const tom = c._recusado ? 'cs-t-rosa' : TOM[c.situacao] || 'cs-t-areia';
  const marcada = consultaMarcada(c);
  const ops = c.situacao === 'opcoes' ? opcoesTexto(c.opcoes) : [];
  const det = marcada
    ? `<div class="cs-marcada">${ic('calendar-check')} <b>${esc(dataBR(c.data_consulta) || '')}${c.hora_consulta ? ` às ${esc(c.hora_consulta)}` : ''}</b> · ${esc(clinicaDe(c, cfg))} · ${esc(especialidadeDe(c))}</div>`
    : ops.length ? `<ul class="cs-ops">${ops.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>`
      : c.situacao === 'cliente_escolheu' && c.escolhida ? `<div class="cs-marcada">${ic('clock')} Escolhido: ${esc(Array.isArray(c.escolhida) ? c.escolhida.join(' ') : c.escolhida)}</div>` : '';
  return `<li class="cs-item"><div class="row" style="justify-content:space-between;gap:8px;align-items:flex-start"><div class="flex1"><b class="cs-nome">${esc(c.paciente_nome || '')}</b>${c.paciente_tipo === 'dependente' ? ' <span class="tag t-n">dependente</span>' : ''}
<div class="sub">${esc([especialidadeDe(c), clinicaDe(c, cfg), turnoDe(c)].filter(Boolean).join(' · '))}</div></div>
<span class="cs-sit ${tom}">${esc(textoSituacaoConsulta(c))}</span></div>
${det}
<div class="cs-quando">${c._fila ? `${ic('cloud-upload')} ${c._recusado ? esc(c._mensagem || 'Confira os dados e envie novamente.') : 'Na fila do celular: sai quando houver sinal'}` : `Pedido em ${esc(diaHora(c.pedido_em))}${c.situacao_em && c.situacao_em !== c.pedido_em ? ` · atualizado em ${esc(diaHora(c.situacao_em))}` : ''}`}</div></li>`;
}
/** Folha "Consultas" (Mais): todos os pedidos dos últimos 60 dias. */
export function htmlListaConsultas(lista, cfg = {}, { carregando = false, erro = '' } = {}) {
  const marc = lista.filter(consultaMarcada).length;
  return `<div class="rel-topo"><span class="rel-ic cs-ic" aria-hidden="true">${ic('stethoscope')}</span><div class="flex1"><b class="rel-tit">Consultas</b><span class="rel-k">Pedidos dos últimos 60 dias${lista.length ? ` · ${lista.length} ${lista.length === 1 ? 'pedido' : 'pedidos'}, ${marc} ${marc === 1 ? 'marcada' : 'marcadas'}` : ''}</span></div></div>
${erro ? `<div class="ajuda">${esc(erro)}</div>` : ''}${carregando ? '<div class="sub">Atualizando…</div>' : ''}
${lista.length ? `<ul class="cs-lista">${lista.map((c) => htmlItemConsulta(c, cfg)).join('')}</ul>` : '<div class="vazio">Nenhum pedido de consulta ainda. Na ficha do filiado, toque em Marcar consulta.</div>'}
<div class="sub cs-rodape">A situação é atualizada pela gestão. Você recebe os horários aqui no app.</div>
<button type="button" class="btn b-out" style="margin-top:12px" data-acao="cs-fechar">Fechar</button>`;
}
/** Cartão na ficha do filiado: os pedidos desta matrícula (titular e dependentes). */
export function htmlCartaoConsultasFicha(m, lista, cfg = {}) {
  const daqui = lista.filter((c) => String(c.matricula) === String(m));
  if (!daqui.length) return '';
  return `<div class="lbl">Consultas desta matrícula</div><div class="card cs-ficha"><ul class="cs-lista">${daqui.slice(0, 4).map((c) => htmlItemConsulta(c, cfg)).join('')}</ul>${daqui.length > 4 ? `<button type="button" class="link-mini" data-acao="consultas">Ver todas (${daqui.length})</button>` : ''}</div>`;
}

// ---------- "Quer aproveitar a visita?" (16.1) ----------
export function htmlAproveitarVisita(p, { regularizar = false } = {}) {
  return `<h2>Quer aproveitar a visita?</h2><div class="sub">${esc(p.n || 'Filiado')} · Matrícula ${esc(p.m || '')}</div>
<button type="button" class="opcao-grande" data-acao="av-consulta" style="margin-top:14px"><span class="og-ic og-lime">${ic('stethoscope')}</span><span class="flex1"><b>Marcar consulta</b><span>Para o titular ou um dependente</span></span>${ic('chevron-right')}</button>
<button type="button" class="opcao-grande" data-acao="av-indicacao"><span class="og-ic og-verde">${ic('user-share')}</span><span class="flex1"><b>Pedir indicação</b><span>Alguém que tenha interesse no Cartão de TODOS</span></span>${ic('chevron-right')}</button>
<button type="button" class="btn b-out" style="margin-top:6px" data-acao="av-nao">Agora não</button>
${regularizar ? `<button type="button" class="link-mini av-reg" data-acao="av-regularizar">${ic('qrcode')} Regularizar mensalidade</button>` : ''}`;
}

/** CPF que pode ir para a tela: só mascarado. */
export const cpfDaLista = (c) => c.cpf_m || cpfMascarado(c.cpf);
