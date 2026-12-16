// Portas perto (v0.6, contrato 14.1 a 14.4): portas do CTN em volta do vendedor, evento `porta`, contador da rua.
//
// Regra de guarda (14.2): as portas ficam SÓ na memória desta aba. Nada de portas vai para o IndexedDB nem para o
// localStorage. Somem ao sair da conta, ao trocar de vendedor e à meia-noite. O que vai para a fila do aparelho são só os
// eventos do próprio vendedor (porta batida, rua concluída), como qualquer outra ação.
// Sem DOM aqui: as telas ficam em portas-tela.js (assim os testes rodam no Node).
import { E, registrar, chamarServidor } from './estado.js';
import { isoLocal, soDigitos, normalizarTelefone, telefoneValido, uuid } from './util.js';

// ---------- valores oficiais ----------
/** Resultado da batida (14.3): chave do evento → [texto da tela, ícone, explicação]. */
export const RESULTADOS_PORTA = {
  ninguem: ['Sem atendimento', 'door', 'Morador ausente ou não atendeu'],
  sem_interesse: ['Sem interesse', 'ban', 'O morador atendeu e não demonstrou interesse'],
  conversou: ['Atendimento realizado', 'message-circle', 'Gera um lead e abre o registro da visita'],
  ja_filiado: ['Já filiado', 'id', 'A residência já possui o Cartão de TODOS'],
  nao_existe: ['Endereço inexistente', 'home-x', 'Terreno, comércio fechado ou numeração incorreta'],
};
export const ORDEM_RESULTADOS = ['ninguem', 'sem_interesse', 'conversou', 'ja_filiado', 'nao_existe'];
const SITUACOES = { nao_iniciada: 'Não iniciada', em_andamento: 'Em andamento', concluida: 'Concluída', reabrir: 'Reabrir' };
export const textoSituacaoRua = (s) => SITUACOES[s] || SITUACOES.nao_iniciada;

// ---------- memória da sessão ----------
const P = { dono: '', dia: '', centro: null, raio_m: 0, portas: [], ruas: [], em: null, cpfs: new Map(), locais: new Set() };

const diaDe = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const donoAtual = () => String(E.sessao?.vendedor?.chave || '').toUpperCase();

/** Apaga tudo (sair, trocar de vendedor, meia-noite). */
export function limparPortas() {
  Object.assign(P, { dono: '', dia: '', centro: null, raio_m: 0, portas: [], ruas: [], em: null });
  P.cpfs = new Map(); P.locais = new Set();
}

/**
 * A memória das portas, conferida: se o vendedor mudou ou virou o dia, começa vazia.
 * `agora` e `dono` só nos testes.
 */
export function memoriaPortas({ agora = new Date(), dono = donoAtual() } = {}) {
  if (P.em && (P.dono !== dono || P.dia !== diaDe(agora))) limparPortas();
  return P;
}

/** Guarda a resposta do `portas_perto` (14.2) na memória. */
export function guardarPortas(resp, { agora = new Date(), dono = donoAtual() } = {}) {
  limparPortas();
  Object.assign(P, {
    dono, dia: diaDe(agora), em: isoLocal(agora),
    centro: resp.centro || null, raio_m: Number(resp.raio_m) || 0,
    portas: Array.isArray(resp.portas) ? resp.portas.map((p) => ({ ...p })) : [],
    ruas: Array.isArray(resp.ruas) ? resp.ruas.map((r) => ({ ...r, progresso: { ...(r.progresso || {}) } })) : [],
  });
  return P;
}

export const temPortas = (o) => !!memoriaPortas(o).em;

// ---------- Ruas do dia (14.11 item 6): as casas da rua inteira que o líder mandou, também SÓ na memória ----------
const RD = { dono: '', dia: '', centro: null, raio_m: 0, portas: [], ruas: [], em: null, cpfs: new Map(), locais: new Set(), carregadas: new Set() };
export function limparRuasDia() {
  Object.assign(RD, { dono: '', dia: '', centro: null, raio_m: 0, portas: [], ruas: [], em: null });
  RD.cpfs = new Map(); RD.locais = new Set(); RD.carregadas = new Set();
}
/** A memória das Ruas do dia, conferida (vendedor ou dia mudou = começa vazia). */
export function memoriaRuasDia({ agora = new Date(), dono = donoAtual() } = {}) {
  if (RD.em && (RD.dono !== dono || RD.dia !== diaDe(agora))) limparRuasDia();
  return RD;
}
/** Junta a resposta do `ruas_do_dia_portas` (mesmo formato do portas_perto): troca as casas da(s) rua(s) que vieram. */
export function guardarPortasRua(resp, { agora = new Date(), dono = donoAtual() } = {}) {
  const mem = memoriaRuasDia({ agora, dono });
  if (!mem.em) Object.assign(mem, { dono, dia: diaDe(agora) });
  mem.em = isoLocal(agora);
  const ruas = Array.isArray(resp.ruas) ? resp.ruas : [];
  const rs = new Set(ruas.map((x) => Number(x.r)));
  for (const p of resp.portas || []) rs.add(Number(p.r));
  mem.portas = mem.portas.filter((p) => !rs.has(Number(p.r))).concat((resp.portas || []).map((p) => ({ ...p })));
  mem.ruas = mem.ruas.filter((x) => !rs.has(Number(x.r))).concat(ruas.map((x) => ({ ...x, progresso: { ...(x.progresso || {}) } })));
  for (const r of rs) mem.carregadas.add(r);
  return mem;
}
export const ruaCarregada = (r) => memoriaRuasDia().carregadas.has(Number(r));

/** Porta da memória: primeiro "Ruas perto", depois "Ruas do dia". */
export const portaPorMatricula = (m, o) => memoriaPortas(o).portas.find((p) => String(p.m) === String(m)) || memoriaRuasDia(o).portas.find((p) => String(p.m) === String(m)) || null;
/** A porta veio das Ruas do dia (a ficha volta para lá). */
export const portaDasRuasDia = (m, o) => !memoriaPortas(o).portas.some((p) => String(p.m) === String(m)) && memoriaRuasDia(o).portas.some((p) => String(p.m) === String(m));
export const ruaDaMemoria = (r, o) => memoriaPortas(o).ruas.find((x) => Number(x.r) === Number(r)) || memoriaRuasDia(o).ruas.find((x) => Number(x.r) === Number(r)) || null;
export const cpfVisto = (m) => P.cpfs.get(String(m)) || RD.cpfs.get(String(m)) || '';

// A conta do vendedor saiu (estado.js dispara 'cdt-sair'): esquece as portas.
if (typeof window !== 'undefined' && window.addEventListener) { window.addEventListener('cdt-sair', limparPortas); window.addEventListener('cdt-sair', limparRuasDia); }

// ---------- categorias (o que o mapa e a lista mostram) ----------
/** 'alvo' (porta de ouro) · 'filiado' · 'nao_visitar' (ex que não é alvo, migrado ou em negociação com a interna). */
export function categoria(p) {
  if (p.alvo) return 'alvo';
  if (p.st === 'filiado') return 'filiado';
  return 'nao_visitar';
}
export function motivoNaoVisitar(p) {
  if (categoria(p) !== 'nao_visitar') return '';
  if (p.fora) return String(p.fora);
  if (p.st === 'migrado') return 'Migrado para outra unidade';
  return 'Não elegível para refiliação';
}
/** Já batida (pelo servidor, últimos dias, ou agora pelo próprio vendedor). */
export const batida = (p) => !!(p && p.ultima_batida && p.ultima_batida.resultado);

/** Resumo das portas no raio: as partes somam o total (alvo + filiado + não visitar = total). */
export function resumoPortas(portas) {
  const r = { total: portas.length, alvo: 0, alvo_batidas: 0, filiado: 0, nao_visitar: 0 };
  for (const p of portas) {
    const c = categoria(p);
    r[c]++;
    if (c === 'alvo' && batida(p)) r.alvo_batidas++;
  }
  return r;
}

// ---------- contador da rua (14.4) ----------
const num = (v) => Number(v) || 0;
const pl = (n, um, muitos) => `${n} ${n === 1 ? um : muitos}`;

/** "Rua X · 6 de 9 ex-filiados elegíveis visitados · Última numeração visitada (par: 240 · ímpar: 187) · 2 retornos" (vocabulário 14.12) */
export function textoContadorRua(rua) {
  const pr = rua.progresso || {};
  const total = pr.alvos_total != null ? num(pr.alvos_total) : num(rua.alvos);
  const partes = [rua.rua || 'Rua sem nome'];
  partes.push(total ? `${num(pr.alvos_batidos)} de ${total} ex-filiados elegíveis visitados` : 'nenhum ex-filiado elegível');
  const ult = [pr.lado_par && pr.lado_par.ate && `par: ${pr.lado_par.ate}`, pr.lado_impar && pr.lado_impar.ate && `ímpar: ${pr.lado_impar.ate}`].filter(Boolean);
  if (ult.length) partes.push(`Última numeração visitada (${ult.join(' · ')})`);
  if (num(pr.retornos)) partes.push(pl(num(pr.retornos), 'retorno', 'retornos'));
  if (pr.situacao === 'concluida') partes.push('concluída');
  if (pr.situacao === 'reabrir') partes.push('revisita recomendada');
  return partes.join(' · ');
}

/** Prova social (só número): "14 residências filiadas nesta rua" (vocabulário 14.12). */
export function textoProvaSocial(rua) {
  const n = num(rua.filiados);
  if (!n) return '';
  return n === 1 ? '1 residência filiada nesta rua' : `${n} residências filiadas nesta rua`;
}

/**
 * Atualiza a memória na hora da batida (antes de o servidor responder): a porta ganha a marca de batida e o contador
 * da rua anda. Número novo conta 1 vez; ex-filiado alvo conta em "batidos" só na primeira batida.
 */
export function aplicarBatidaLocal(mem, { r, numero, m, resultado }, { agora = new Date(), quem = 'Você' } = {}) {
  const em = isoLocal(agora);
  const n = parseInt((String(numero || '').match(/\d+/) || [''])[0], 10);
  const p = m ? mem.portas.find((x) => String(x.m) === String(m)) : null;
  const mesmaCasa = mem.portas.filter((x) => Number(x.r) === Number(r) && String(x.num) === String(numero));
  const casaJaBatida = mesmaCasa.some(batida) || mem.locais.has(`${r}|${String(numero).trim()}`);
  const alvoJaBatido = p ? batida(p) : true;
  if (p) p.ultima_batida = { em, resultado, vendedor_nome: quem };
  mem.locais.add(`${r}|${String(numero).trim()}`);
  const rua = mem.ruas.find((x) => Number(x.r) === Number(r));
  if (!rua) return null;
  const pr = rua.progresso || (rua.progresso = {});
  if (pr.alvos_total == null) pr.alvos_total = num(rua.alvos);
  if (!casaJaBatida) pr.numeros_batidos = num(pr.numeros_batidos) + 1;
  if (Number.isFinite(n) && n > 0) {
    const lado = n % 2 === 0 ? 'lado_par' : 'lado_impar';
    const l = pr[lado] || {};
    pr[lado] = { de: l.de ? Math.min(l.de, n) : n, ate: l.ate ? Math.max(l.ate, n) : n };
  }
  if (p && p.alvo && !alvoJaBatido) pr.alvos_batidos = num(pr.alvos_batidos) + 1;
  pr.alvos_faltam = Math.max(0, num(pr.alvos_total) - num(pr.alvos_batidos));
  if (!pr.situacao || pr.situacao === 'nao_iniciada' || pr.situacao === 'reabrir') pr.situacao = 'em_andamento';
  pr.ultima_batida_em = em;
  return rua;
}

// ---------- eventos ----------
/** Monta os campos do evento `porta` (14.3). Devolve {campos} ou {erro}. */
export function montarEventoPorta({ r, cep = '', numero = '', m = '', resultado, lead_id = '' }) {
  if (!RESULTADOS_PORTA[resultado]) return { erro: 'Escolha o resultado da visita.' };
  if (r === null || r === undefined || r === '' || !Number.isInteger(Number(r)) || Number(r) < 0) return { erro: 'Escolha a rua na lista.' };
  const nro = String(numero ?? '').trim();
  if (!nro) return { erro: 'Informe o número da residência.' };
  if (nro.length > 8) return { erro: 'Número da residência muito longo.' };
  if (resultado === 'conversou' && !lead_id) return { erro: 'Atendimento realizado: o lead precisa ser criado antes.' };
  const c = soDigitos(cep);
  const campos = { r: Number(r), cep: c.length === 8 ? c : '', numero: nro, resultado };
  if (m) campos.m = String(m).trim();
  if (lead_id) campos.lead_id = lead_id;
  return { campos };
}

/** Registra a batida na fila (vai quando houver sinal) e atualiza a memória na hora. */
export async function registrarPorta(dados, { gps = null, quem = 'Você' } = {}) {
  const ev = montarEventoPorta(dados);
  if (ev.erro) return ev;
  await registrar('porta', ev.campos, { gps });
  // a mesma casa pode estar nas duas memórias (perto e na rua do dia): as duas andam
  aplicarBatidaLocal(memoriaPortas(), ev.campos, { quem });
  aplicarBatidaLocal(memoriaRuasDia(), ev.campos, { quem });
  return ev;
}

/** "Terminei esta rua" (rua_concluida) ou "Reabrir" (rua_reaberta). */
export async function registrarRua(r, concluir = true) {
  if (r == null || !Number.isInteger(Number(r))) return { erro: 'Rua inválida.' };
  await registrar(concluir ? 'rua_concluida' : 'rua_reaberta', { r: Number(r) });
  for (const mem of [memoriaPortas(), memoriaRuasDia()]) {
    const rua = mem.ruas.find((x) => Number(x.r) === Number(r));
    if (rua) { rua.progresso = rua.progresso || {}; rua.progresso.situacao = concluir ? 'concluida' : 'em_andamento'; }
  }
  return { ok: true };
}

/**
 * Lead novo a partir da porta do CTN (resultado "Conversou"): origem 'porta', matrícula do CTN e o endereço da ficha.
 * extra = o que o vendedor confirmou na hora (nome, telefone, temperatura, autorizou). Devolve {campos} ou {erro}.
 */
export function leadDaPorta(p, rua, extra = {}) {
  const telefone = normalizarTelefone(extra.telefone ?? p.tel ?? '');
  if (!telefoneValido(telefone)) return { erro: 'Telefone inválido: precisa de DDD + 9 + 8 números (celular).' };
  const nome = String(extra.nome ?? p.n ?? '').trim();
  if (!nome) return { erro: 'Falta o nome.' };
  const temperatura = extra.temperatura || '';
  if (!['quente', 'morno', 'frio'].includes(temperatura)) return { erro: 'Escolha Quente, Morno ou Frio.' };
  const nomeRua = p.rua || (rua && rua.rua) || '';
  const campos = {
    lead_id: extra.lead_id || uuid(), telefone, nome, temperatura, autorizou_contato: !!extra.autorizou,
    canal: 'Externo (rua)', origem: 'porta',
    endereco: p.num ? `${nomeRua}, ${p.num}` : nomeRua, bairro: p.bai || (rua && rua.bairro) || '',
    cep: soDigitos(p.cep).length === 8 ? soDigitos(p.cep) : '', numero: String(p.num || ''),
  };
  if (p.m) campos.matricula_ctn = String(p.m);
  if (p.lat != null && p.lng != null && p.lat !== '') Object.assign(campos, { lat: Number(p.lat), lng: Number(p.lng), local_origem: 'endereco' });
  if (Number.isFinite(Number(p.dep)) && p.dep !== '' && p.dep != null) campos.dependentes = Number(p.dep);
  return { campos };
}

// ---------- servidor ----------
async function pedir(acao, dados) {
  if (E.demo && acao === 'ruas_do_dia_portas') return (await import('./mapeamento-demo.js')).responderVendedorMapeamento(acao, dados, String(E.sessao?.vendedor?.chave || 'TG99'));
  if (E.demo) return (await import('./demo.js')).responderPortasDemo(acao, dados);
  return chamarServidor(acao, dados, { timeoutMs: 30000 });
}

/** Consulta as portas perto (14.2) e guarda na memória. gps = {lat, lng, precisao_m}. */
export async function buscarPortas(gps) {
  if (!gps || gps.lat == null || gps.lng == null) return { ok: false, erro: { codigo: 'sem_gps', mensagem: 'Localização indisponível. Ative a localização do celular e tente novamente.' } };
  const dados = { lat: Number(gps.lat), lng: Number(gps.lng) };
  if (gps.precisao_m != null) dados.precisao_m = Math.round(Number(gps.precisao_m));
  const r = await pedir('portas_perto', dados);
  if (r && r.ok) guardarPortas(r);
  return r;
}

/** "Ver CPF" (14.3 e 14.11 item 5): pede o CPF completo; fica só na memória desta aba (some com as portas). */
export async function buscarCpf(m) {
  const daRua = portaDasRuasDia(m);
  let r = await pedir('portas_cpf', { m: String(m) });
  // demonstração: a porta da rua do dia vem do servidor fictício do Mapeamento
  if (E.demo && daRua && !(r && r.ok)) r = await (await import('./mapeamento-demo.js')).responderVendedorMapeamento('portas_cpf', { m: String(m) });
  if (r && r.ok && r.cpf) (daRua ? RD : P).cpfs.set(String(m), soDigitos(r.cpf));
  return r;
}

/** As casas de uma rua do dia (rua inteira, mesmo fora do raio). */
export async function buscarPortasRua(r) {
  const resp = await pedir('ruas_do_dia_portas', { r: Number(r) });
  if (resp && resp.ok) guardarPortasRua(resp);
  return resp;
}
