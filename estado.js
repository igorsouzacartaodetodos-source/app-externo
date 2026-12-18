// Estado do app: sessão, carteira, fila de eventos e sincronização (contrato, seções 2, 3 e 7).
//
// Regra central "sem sinal primeiro": toda ação do vendedor vira um EVENTO gravado na fila do aparelho
// (IndexedDB) na hora. A carteira que a tela mostra = carteira recebida do servidor + eventos ainda na fila
// aplicados por cima. Assim nada se perde sem sinal e o que está na fila aparece marcado "na fila".
import { chamar as chamarRede, codigoErro, mensagemErro } from './api.js';
import { criarBancoIDB, criarBancoMemoria } from './db.js';
import { LOTE_MAX, TETO_ATIVOS, VIDA_UTIL_DIAS, META_SEMANA_PADRAO } from './config.js';
import { uuid, isoLocal, somarDiasUteis, quandoCurto, cpfMascarado, normalizarTelefone, telefoneValido } from './util.js';
import { montarVendas, DOCS, docsFeitos } from './vendas.js';

export const E = {
  db: null,
  demo: false,
  aparelhoId: '',
  sessao: null,          // {token, expira_em, vendedor:{chave,nome,unidade,meta_semana}}
  carteiraServidor: [],
  resumo: {},
  avisos: [],
  avisosLocais: [],       // avisos que o próprio app gera a partir do motivo do servidor (ex.: CPF não gravado)
  fila: [],
  ultimoSync: null,      // ISO do último sync bem-sucedido
  ultimoErro: '',        // texto do último erro de envio (para a tela Eu)
  sincronizando: false,
  precisaSenha: false,   // token_expirado: pede a senha de novo SEM apagar a fila
  bairros: [],           // últimos bairros usados (mais recente primeiro)
  subs: [],              // siglas das subprefeituras das últimas ruas escolhidas (prioridade na busca de rua)
  canal: 'Externo (rua)',
  ultimaChave: '',
  plataforma: '',        // 'apk' dentro do APK (o servidor separa APK de navegador no login/sync)
  trocas: {},            // lead_id do aparelho -> lead_id final do servidor (mesclado/duplicado)
  persistido: null,      // navigator.storage.persist(): true = o Chrome não apaga a fila; false = pode apagar
  ruasDoDia: null,       // v0.6 (14.11 item 6): {data:'AAAA-MM-DD', lista:[{r, rua, bairro, progresso}]} que o líder mandou para hoje
  confirmacoes: [],      // v0.7 (15.1): vendas confirmadas no CTN ainda não dispensadas pelo vendedor [{lead_id, nome, matricula, confirmada_em}]
  retornosHoje: [],      // v0.7 (15.7): retornos_hoje do sync [{lead_id, nome, voltar_em, voltar_tipo, endereco, lat, lng, confirmado_em}]
  consultasDesde: '',    // v0.8 (16.6): servidor_em da última lista de consultas (vai no sync como consultas_desde)
  consultas: [],         // v0.8 (16.4): pedidos de consulta do vendedor (sem CPF completo: cpf_m)
  confVistasAte: '',     // v0.7 (15.1): maior confirmada_em já mostrado (vai no sync como confirmacoes_vistas_ate)
  cfg: {},               // v0.7: configuração do app vinda do servidor (regularização, retorno). Ver configDaResposta.
  vendasServidor: null,  // v0.8.3 (18.2): lista `vendas` do sync ("Minhas vendas"); null = servidor sem a lista (0.8.2)
  chamar: null,          // só nos testes: troca a chamada de rede
};

/** Chamada ao servidor (nos testes, E.chamar substitui a rede). */
const chamar = (...a) => (E.chamar || chamarRede)(...a);
/** Com sinal? (fora do navegador, nos testes, conta como com sinal) */
export const online = () => typeof navigator === 'undefined' || navigator.onLine !== false;

const VISIVEIS = new Set(['ativo', 'conflito', 'venda', 'venda_confirmada']);
/** 13.1: 'fechou' (servidor/app antigo) é o mesmo que 'venda' (venda lançada, aguardando o CTN). */
export const normStatus = (s) => (s === 'fechou' ? 'venda' : s);
/** Vendas lançadas aguardando o CTN (nome novo do resumo; o antigo vale até o servidor novo). */
export const vendasAguardando = () => Number(E.resumo.vendas_aguardando_ctn ?? E.resumo.fechou_aguardando_ctn) || 0;
/** Sessão de líder que vende usando a carteira própria (13.3). */
export const ehLider = () => E.sessao?.papel === 'lider';
export const MEIOS = { visita: 'Visita', whatsapp: 'WhatsApp', ligacao: 'Ligação' };
export const TEMPS = { quente: 'Quente', morno: 'Morno', frio: 'Frio' };
export const MOTIVOS_PERDA = [
  'Não tenho dinheiro agora', 'No momento não quer', 'Vai pensar', 'Vai ver com o cônjuge/terceiro',
  'Está muito caro', 'Insegurança em passar os dados', 'Teve experiência ruim com o produto',
  'Não oferecemos o serviço que quer', 'Não retornou', 'Fora da região', 'Já tem o cadastro',
  'Já tem convênio', 'Outro (descrever)',
];
export const MOTIVO_OUTRO = 'Outro (descrever)';
/** 14.7: tipo da venda (evento venda.tipo_venda). Migração conta como venda e aparece separada. */
export const TIPOS_VENDA = { nova: 'Nova', migracao: 'Migração' };
export const normTipoVenda = (t) => (t === 'migracao' ? 'migracao' : 'nova');
/** 14.6: relação de quem indicou com a pessoa indicada. */
export const RELACOES = ['Vizinho', 'Parente', 'Amigo', 'Colega de trabalho', 'Outro'];
/** 14.3: resultado da batida de porta, para o histórico. */
const TEXTO_PORTA = { ninguem: 'Sem atendimento', sem_interesse: 'Sem interesse', conversou: 'Atendimento realizado', ja_filiado: 'Já filiado', nao_existe: 'Endereço inexistente' };
/** 15.2: resultado da oferta de regularização (evento regularizacao.resultado). */
export const RESULTADOS_REG = {
  pagou_pix: 'Pagou na hora pelo PIX', pagou_site: 'Pagou no site oficial', chamou_adimplencia: 'Chamou a Adimplência no WhatsApp', // 15.8
  vai_regularizar: 'Vai regularizar depois', titular_ausente: 'Titular ausente', recusou: 'Recusou', ja_em_dia: 'Informou que já está em dia',
  regularizou_na_hora: 'Regularizou na hora', // 15.2 (antigo, ainda aceito pelo servidor; o app não oferece mais)
};
/** 16.4: especialidades padrão (com médico no Amei M'Boi em 09/11) e clínicas por unidade (CONFIG CONSULTAS_*). */
export const ESPECIALIDADES_PADRAO = ['Clínica médica', 'Cardiologia', 'Dermatologia', 'Endocrinologia', 'Gastroenterologia', 'Geriatria', 'Ginecologia',
  'Ginecologia e obstetrícia', 'Mastologia', 'Neurologia', 'Neurologia pediátrica', 'Ortopedia e traumatologia', 'Otorrinolaringologia', 'Pediatria',
  'Reumatologia', 'Urologia', 'Angiologia', 'Cirurgia vascular', 'Psicologia', 'Nutrição', 'Fisioterapia', 'Fonoaudiologia', 'Exames de imagem'];
export const CLINICAS_PADRAO = {
  "M'Boi Mirim": [{ id: 'angela', nome: 'Angela', descricao: "AmorSaúde M'Boi Mirim, próxima à Base da Polícia do Angela" }, { id: 'piraporinha', nome: 'Piraporinha', descricao: 'AmorSaúde Piraporinha' }],
  Parelheiros: [{ id: 'parelheiros', nome: 'Parelheiros', descricao: 'AmorSaúde Parelheiros' }],
};
/** 15.8: canal de pagamento (o QR que estava aberto). */
export const CANAIS_REG = { site: 'Site oficial', whatsapp: 'WhatsApp da Adimplência', pix: 'PIX da unidade' };
const TEXTO_REG = RESULTADOS_REG;
const TEXTO_RECUSA = {
  telefone_invalido: 'Telefone inválido',
  sem_lead_id: 'Venda sem identificação do cliente',
  data_venda_invalida: 'Data da venda inválida',
  hora_venda_invalida: 'Hora da venda inválida',
  venda_no_futuro: 'A data e a hora da venda estão no futuro',
  nome_obrigatorio: 'Falta o nome do cliente',
  cpf_ou_matricula_obrigatorio: 'Precisa do CPF ou da matrícula',
  lead_ja_encerrado: 'Este cliente já foi encerrado ou confirmado',
  lead_de_outro: 'Este lead é de outro vendedor',
  lead_nao_existe: 'Este lead não existe no servidor',
  resultado_invalido: 'Resultado da visita inválido',
  rua_invalida: 'Rua inválida',
  // v0.7 (15.7): o servidor manda a mensagem formal (ev._mensagem); estes são a reserva
  regularizacao_inativa: 'A regularização ainda não está liberada. Fale com o líder.',
  matricula_obrigatoria: 'Falta a matrícula da residência',
  agenda_incompleta: 'Este lead não tem retorno agendado para confirmar.',
  comprovante_obrigatorio: 'Anexe a foto do comprovante para registrar o pagamento.', // 15.9 (o servidor manda o texto exato)
};
export const textoRecusa = (m) => TEXTO_RECUSA[m] || (m ? String(m).replace(/_/g, ' ') : 'Recusado pelo servidor');

// ---------- ouvintes (a tela se redesenha quando o estado muda) ----------
const ouvintes = new Set();
export const aoMudar = (fn) => ouvintes.add(fn);
let cache = null;
function mudou() { cache = null; ouvintes.forEach((fn) => { try { fn(); } catch (e) { console.error(e); } }); }

// ---------- início ----------
export async function iniciar({ demo = false, dadosDemo = null, db = null, chamar: chamarTeste = null } = {}) {
  E.demo = demo;
  E.db = db || (demo ? criarBancoMemoria(dadosDemo?.kv || {}, dadosDemo?.fila || []) : criarBancoIDB());
  if (chamarTeste) E.chamar = chamarTeste;
  cache = null; recentes.clear();
  let aparelho = await E.db.get('aparelho_id');
  if (!aparelho) { aparelho = uuid(); await E.db.set('aparelho_id', aparelho); }
  E.aparelhoId = aparelho;
  E.sessao = (await E.db.get('sessao')) || null;
  E.carteiraServidor = (await E.db.get('carteira')) || [];
  E.resumo = (await E.db.get('resumo')) || {};
  E.avisos = (await E.db.get('avisos')) || [];
  E.avisosLocais = (await E.db.get('avisos_locais')) || [];
  E.ultimoSync = (await E.db.get('ultimo_sync')) || null;
  E.bairros = (await E.db.get('bairros')) || [];
  E.subs = (await E.db.get('subs')) || [];
  E.canal = (await E.db.get('canal')) || 'Externo (rua)';
  E.ultimaChave = (await E.db.get('ultima_chave')) || '';
  E.precisaSenha = !!(await E.db.get('precisa_senha'));
  E.trocas = (await E.db.get('trocas_lead')) || {};
  E.ruasDoDia = ruasDeHoje(await E.db.get('ruas_do_dia'));
  E.confirmacoes = (await E.db.get('confirmacoes')) || [];
  E.confVistasAte = (await E.db.get('confirmacoes_vistas_ate')) || '';
  E.retornosHoje = (await E.db.get('retornos_hoje')) || [];
  E.consultas = (await E.db.get('consultas')) || [];
  E.consultasDesde = (await E.db.get('consultas_desde')) || '';
  { const v = await E.db.get('vendas'); E.vendasServidor = Array.isArray(v) ? v : null; } // 18.2
  E.cfg = { ...CFG_PADRAO, ...((await E.db.get('config_app')) || {}) };
  E.fila = await E.db.filaTodos();
  mudou();
}

// ---------- v0.7: configuração do app (contrato 15.2 e 15.4) ----------
/** Padrões do contrato: regularização desligada até o Igor aprovar o roteiro; lembrete 60 min; raio 2 km. */
export const CFG_PADRAO = {
  regularizacao_ativa: false, regularizacao_roteiro: '', regularizacao_link: 'https://negociacao.cartaodetodos.com.br', retorno_lembrete_min: 60, retorno_raio_km: 2,
  // 15.8: padrões do contrato (a CONFIG do servidor manda os valores em uso)
  adimplencia_whatsapp: '551151044859', adimplencia_texto: 'Olá! Quero regularizar a mensalidade do Cartão de TODOS. Matrícula <matrícula>.',
  pix_nome: 'CARTAO DE TODOS', pix_cidade: 'SAO PAULO', pix_chaves: { "M'Boi Mirim": '24579399000175', Parelheiros: '47863648000155' },
  consultas_ativa: true, consultas_especialidades: ESPECIALIDADES_PADRAO, consultas_clinicas: CLINICAS_PADRAO, // 16.4
};
const simNao = (v) => (typeof v === 'boolean' ? v : /^(sim|s|true|1)$/i.test(String(v == null ? '' : v).trim()));
/**
 * Lê a configuração do app numa resposta do login/sync. Aceita os nomes da CONFIG (REGULARIZACAO_ATIVA…) ou em
 * minúsculas, no topo, em resp.config_app, resp.config ou resp.resumo, e o bloco resp.regularizacao {ativa, roteiro, link}.
 * Devolve só o que veio (objeto vazio = nada mudou).
 */
export function configDaResposta(resp) {
  if (!resp || typeof resp !== 'object') return {};
  const fontes = [resp.resumo, resp.config, resp.config_app, resp].filter((x) => x && typeof x === 'object');
  const pega = (...nomes) => { let v; for (const f of fontes) for (const n of nomes) if (f[n] !== undefined && f[n] !== null) v = f[n]; return v; };
  const o = {};
  const ca = resp.config_app && typeof resp.config_app === 'object' ? resp.config_app : {};
  const rg = ca.regularizacao && typeof ca.regularizacao === 'object' ? ca.regularizacao : resp.regularizacao && typeof resp.regularizacao === 'object' ? resp.regularizacao : {};
  const rt = ca.retorno && typeof ca.retorno === 'object' ? ca.retorno : {};
  const at = rg.ativa !== undefined ? rg.ativa : pega('REGULARIZACAO_ATIVA', 'regularizacao_ativa');
  if (at !== undefined) o.regularizacao_ativa = simNao(at);
  const ro = rg.roteiro !== undefined ? rg.roteiro : pega('REGULARIZACAO_ROTEIRO', 'regularizacao_roteiro');
  // 15.2a: o roteiro é JSON {abertura, perguntas:[3], descoberta, conduta} (texto ou objeto); guardado como texto
  if (ro !== undefined) o.regularizacao_roteiro = (ro && typeof ro === 'object' ? JSON.stringify(ro) : String(ro || '')).slice(0, 4000);
  const li = rg.link !== undefined ? rg.link : pega('REGULARIZACAO_LINK', 'regularizacao_link');
  if (li !== undefined && /^https:\/\/[^\s]+$/i.test(String(li).trim())) o.regularizacao_link = String(li).trim();
  // 15.8: WhatsApp da Adimplência e chaves PIX das unidades (só números; aninhado em config_app.regularizacao ou CONFIG)
  const digitos = (v, min, max) => { const d = String(v == null ? '' : v).replace(/\D/g, ''); return d.length >= min && d.length <= max ? d : undefined; };
  const ad = digitos(rg.adimplencia_whatsapp ?? rg.whatsapp ?? pega('ADIMPLENCIA_WHATSAPP', 'adimplencia_whatsapp'), 12, 13);
  if (ad) o.adimplencia_whatsapp = ad;
  const tx = rg.adimplencia_texto ?? pega('ADIMPLENCIA_TEXTO', 'adimplencia_texto');
  if (typeof tx === 'string' && tx.trim() && /<matr[ií]cula>/i.test(tx)) o.adimplencia_texto = tx.trim().slice(0, 300);
  // 15.9: pix = {nome, cidade, chaves:{"M'Boi Mirim": cnpj, "Parelheiros": cnpj}}; reserva: as chaves soltas da CONFIG
  const pix = rg.pix && typeof rg.pix === 'object' ? rg.pix : {};
  const cnpj = (v) => { const d = String(v == null ? '' : v).replace(/\D/g, ''); return d.length >= 12 && d.length <= 14 ? d.padStart(14, '0') : undefined; };
  const chaves = {};
  if (pix.chaves && typeof pix.chaves === 'object') for (const [u, v] of Object.entries(pix.chaves)) { const c = cnpj(v); if (c && String(u).trim()) chaves[String(u).trim()] = c; }
  const pm = cnpj(pega('PIX_CHAVE_MBOI', 'pix_chave_mboi')); if (pm && !Object.keys(chaves).some((u) => /boi/i.test(u))) chaves["M'Boi Mirim"] = pm;
  const pp = cnpj(pega('PIX_CHAVE_PARELHEIROS', 'pix_chave_parelheiros')); if (pp && !Object.keys(chaves).some((u) => /parelheiros/i.test(u))) chaves.Parelheiros = pp;
  if (Object.keys(chaves).length) o.pix_chaves = chaves;
  if (typeof pix.nome === 'string' && pix.nome.trim()) o.pix_nome = pix.nome.trim().slice(0, 25);
  if (typeof pix.cidade === 'string' && pix.cidade.trim()) o.pix_cidade = pix.cidade.trim().slice(0, 15);
  // 16.4: consultas {ativa, especialidades, clinicas}, aninhado em config_app.consultas ou na CONFIG (CONSULTAS_*)
  const cs = ca.consultas && typeof ca.consultas === 'object' ? ca.consultas : {};
  const cat = cs.ativa !== undefined ? cs.ativa : pega('CONSULTAS_ATIVA', 'consultas_ativa');
  if (cat !== undefined && cat !== '') o.consultas_ativa = simNao(cat);
  let esp = cs.especialidades !== undefined ? cs.especialidades : pega('CONSULTAS_ESPECIALIDADES', 'consultas_especialidades');
  if (typeof esp === 'string') esp = esp.split(';');
  if (Array.isArray(esp)) { const l = [...new Set(esp.map((x) => String(x == null ? '' : x).trim()).filter((x) => x && x.length <= 60 && !/^outra$/i.test(x)))].slice(0, 60); if (l.length) o.consultas_especialidades = l; }
  let cli = cs.clinicas !== undefined ? cs.clinicas : pega('CONSULTAS_CLINICAS', 'consultas_clinicas');
  if (typeof cli === 'string') { try { cli = JSON.parse(cli); } catch (_) { cli = null; } }
  if (cli && typeof cli === 'object' && !Array.isArray(cli)) {
    const c2 = {};
    for (const [u, lista] of Object.entries(cli)) {
      if (!Array.isArray(lista) || !String(u).trim()) continue;
      const l = lista.filter((x) => x && typeof x === 'object' && /^[a-z0-9_-]{1,40}$/i.test(String(x.id || '')) && String(x.nome || '').trim())
        .map((x) => ({ id: String(x.id), nome: String(x.nome).trim().slice(0, 40), descricao: String(x.descricao || '').trim().slice(0, 120) }));
      if (l.length) c2[String(u).trim()] = l;
    }
    if (Object.keys(c2).length) o.consultas_clinicas = c2;
  }
  const lm = Number(rt.lembrete_min ?? pega('RETORNO_LEMBRETE_MIN', 'retorno_lembrete_min'));
  if (Number.isFinite(lm) && lm > 0 && lm <= 600) o.retorno_lembrete_min = lm;
  const rk = Number(String(rt.raio_km ?? pega('RETORNO_RAIO_KM', 'retorno_raio_km') ?? '').replace(',', '.'));
  if (Number.isFinite(rk) && rk > 0 && rk <= 50) o.retorno_raio_km = rk;
  return o;
}
async function guardarConfig(o) {
  if (!o || !Object.keys(o).length) return;
  const novo = { ...E.cfg, ...o };
  if (JSON.stringify(novo) === JSON.stringify(E.cfg)) return;
  E.cfg = novo;
  if (E.db) await E.db.set('config_app', Object.fromEntries(Object.entries(novo).filter(([k, v]) => JSON.stringify(CFG_PADRAO[k]) !== JSON.stringify(v))));
}
/** 15.2a: a "Visita de relacionamento" só aparece com REGULARIZACAO_ATIVA = sim (roteiro vazio = o texto padrão da 15.2a). */
export const regularizacaoAtiva = () => !!E.cfg.regularizacao_ativa;
/** 16.4: CONSULTAS_ATIVA (padrão sim). */
export const consultasAtivas = () => E.cfg.consultas_ativa !== false;

// ---------- v0.8: pedidos de consulta (16.3/16.4) ----------
const DIAS_CONSULTAS = 60;
/** 16.6: o servidor_em da última lista recebida vai no próximo sync como consultas_desde (só o que mudou depois). */
async function marcarConsultasDesde(t) { if (!t) return; E.consultasDesde = String(t); if (E.db) await E.db.set('consultas_desde', E.consultasDesde); }
/** Junta a lista do servidor (sync `consultas` = só as que mudaram; `consultas_minhas` = todas, tudo=true). Nunca guarda CPF completo. */
export async function receberConsultas(lista, { tudo = false } = {}) {
  if (!Array.isArray(lista)) return;
  const mapa = new Map(tudo ? [] : (E.consultas || []).map((c) => [c.consulta_id, c]));
  for (const c of lista) {
    if (!c || !c.consulta_id) continue;
    const x = { ...(mapa.get(c.consulta_id) || {}), ...c };
    delete x.cpf; // 16.4: só cpf_m
    mapa.set(c.consulta_id, x);
  }
  const limite = Date.now() - DIAS_CONSULTAS * 86400000;
  E.consultas = [...mapa.values()].filter((c) => { const t = Date.parse(String(c.pedido_em || '').replace(' ', 'T')); return !t || t >= limite; })
    .sort((a, b) => String(b.pedido_em || '').localeCompare(String(a.pedido_em || ''))).slice(0, 300);
  if (E.db) await E.db.set('consultas', E.consultas);
  mudou();
}
/** Pedidos do vendedor: os do servidor + os que ainda estão na fila deste celular (situação "pedido"), mais novo primeiro. */
export function consultasDoVendedor() {
  const doServidor = E.consultas || [];
  const ids = new Set(doServidor.map((c) => c.consulta_id));
  const daFila = E.fila.filter((ev) => ev.tipo === 'consulta_pedido' && !ids.has(ev.consulta_id)).map((ev) => ({
    consulta_id: ev.consulta_id, pedido_em: ev.em, matricula: ev.matricula, paciente_tipo: ev.paciente_tipo, paciente_nome: ev.paciente_nome,
    especialidade: ev.especialidade, especialidade_outra: ev.especialidade_outra, clinica: ev.clinica, turno: ev.turno, situacao: 'pedido', situacao_em: ev.em, cpf_m: cpfMascarado(ev.cpf),
    _fila: true, _recusado: ev._status === 'recusado', _mensagem: ev._status === 'recusado' ? (ev._mensagem || textoRecusa(ev._motivo)) : '',
  }));
  return [...daFila, ...doServidor].sort((a, b) => String(b.pedido_em || '').localeCompare(String(a.pedido_em || '')));
}
/** 16.4 consultas_minhas: a lista inteira (últimos 60 dias). Precisa de sinal; sem sinal, fica a lista guardada. */
export async function atualizarConsultas() {
  if (E.demo || !E.sessao || !online()) return null;
  const r = await chamarServidor('consultas_minhas', {});
  if (r && r.ok && Array.isArray(r.consultas)) { await receberConsultas(r.consultas, { tudo: true }); await marcarConsultasDesde(r.servidor_em); }
  return r;
}

// ---------- v0.7: venda confirmada no CTN (15.1) ----------
let aoConfirmar = null;
/** O app avisa a tela/APK quando chegam confirmações novas (lista das novas). */
export const quandoConfirmar = (fn) => { aoConfirmar = fn; };
/** Junta as confirmacoes_novas do sync (sem repetir lead) e guarda o maior confirmada_em como "visto". Devolve as novas. */
export async function receberConfirmacoes(lista) {
  if (!Array.isArray(lista) || !lista.length) return [];
  const ja = new Set(E.confirmacoes.map((c) => c.lead_id));
  const novas = lista.filter((c) => c && c.lead_id && !ja.has(c.lead_id))
    .map((c) => ({ lead_id: String(c.lead_id), nome: String(c.nome || ''), matricula: String(c.matricula || ''), confirmada_em: String(c.confirmada_em || ''), data_ctn: String(c.data_ctn || '') }));
  const maior = lista.map((c) => String((c && c.confirmada_em) || '')).filter(Boolean).sort().pop() || '';
  if (maior && maior > E.confVistasAte) { E.confVistasAte = maior; if (E.db) await E.db.set('confirmacoes_vistas_ate', maior); }
  if (!novas.length) return [];
  E.confirmacoes = [...E.confirmacoes, ...novas].slice(-20);
  if (E.db) await E.db.set('confirmacoes', E.confirmacoes);
  mudou();
  if (aoConfirmar) try { aoConfirmar(novas); } catch (e) { console.error(e); }
  return novas;
}
/** O vendedor tocou em "Entendi": o cartão some (o "visto" já foi guardado ao receber). */
export async function dispensarConfirmacoes() {
  E.confirmacoes = [];
  if (E.db) await E.db.set('confirmacoes', []);
  mudou();
}
/** Confirmações a mostrar (as de mais de 3 dias saem sozinhas). */
export function confirmacoesParaMostrar(agora = new Date()) {
  return E.confirmacoes.filter((c) => { const d = new Date(c.confirmada_em); return !Number.isFinite(d.getTime()) || agora - d < 3 * 86400000; });
}
/** 15.7: o item de retornos_hoje do servidor para este lead e este horário (null se não houver). */
export function retornoDoServidor(l) {
  if (!l) return null;
  const t = new Date(String(l.voltar_em || '').length === 16 ? `${l.voltar_em}:00` : l.voltar_em).getTime();
  return (E.retornosHoje || []).find((x) => x && x.lead_id === l.lead_id && new Date(String(x.voltar_em || '').length === 16 ? `${x.voltar_em}:00` : x.voltar_em).getTime() === t) || null;
}
/** O lead do retorno completado com o que o servidor mandou (endereço e posição da casa). */
export function retornoCompleto(l) {
  const x = retornoDoServidor(l);
  if (!x) return l;
  const semPos = l.lat == null || l.lat === '';
  return { ...l, endereco: l.endereco || x.endereco || '', lat: semPos ? x.lat ?? null : l.lat, lng: semPos ? x.lng ?? null : l.lng };
}
/** 15.1: venda lançada há mais de 24 h sem confirmação → dias inteiros desde o lançamento (null = ainda não). */
export function diasAguardandoCtn(l, agora = new Date()) {
  if (!l || normStatus(l.status) !== 'venda') return null;
  if (!l.venda_em && l.dias_aguardando_ctn != null && Number.isFinite(Number(l.dias_aguardando_ctn))) { const n = Math.floor(Number(l.dias_aguardando_ctn)); return n >= 1 ? n : null; }
  const d = new Date(String(l.venda_em || '').length === 16 ? `${l.venda_em}:00` : l.venda_em);
  if (!Number.isFinite(d.getTime())) return null;
  const h = (agora - d) / 3600000;
  return h > 24 ? Math.floor(h / 24) : null;
}

// ---------- Ruas do dia (14.11 item 6) ----------
const hojeTxt = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
/** Só vale no dia em que chegou: de ontem não aparece. (Guarda só a lista das ruas, nunca as portas.) */
function ruasDeHoje(x, agora = new Date()) { return x && x.data === hojeTxt(agora) && Array.isArray(x.lista) ? x : null; }
/** Ruas do dia que o líder mandou (lista vazia = nenhuma hoje). */
export const ruasDoDia = (agora = new Date()) => (ruasDeHoje(E.ruasDoDia, agora) || { lista: [] }).lista;
/** Guarda o `ruas_do_dia` que veio no login/sync (ou da tela). undefined = o servidor não mandou: fica como está. */
export async function guardarRuasDoDia(lista, agora = new Date()) {
  if (!Array.isArray(lista)) return;
  const limpa = lista.filter((x) => x && Number.isInteger(Number(x.r))).map((x) => ({ r: Number(x.r), rua: String(x.rua || ''), bairro: String(x.bairro || ''), progresso: { ...(x.progresso || {}) } }));
  E.ruasDoDia = { data: hojeTxt(agora), lista: limpa };
  if (E.db) await E.db.set('ruas_do_dia', E.ruasDoDia);
  mudou();
}

/** I3: pede ao navegador para não apagar o banco do app quando faltar espaço. Devolve true/false (null = sem suporte). */
export async function pedirArmazenamentoPersistente() {
  try {
    if (!navigator.storage || !navigator.storage.persist) { E.persistido = null; return null; }
    E.persistido = (await navigator.storage.persisted()) || (await navigator.storage.persist());
  } catch (_) { E.persistido = null; }
  mudou();
  return E.persistido;
}

/** Dentro do APK o app manda plataforma:'apk' no login e no sync. */
export function definirPlataforma(p) { E.plataforma = p || ''; }

/** Lead que mudou de id no servidor (lead anotado de novo = mesclado/duplicado): devolve o id final. */
export function idFinal(id) {
  let x = id;
  for (let i = 0; i < 5 && E.trocas[x]; i++) x = E.trocas[x];
  return x;
}

async function recarregarFila() { E.fila = await E.db.filaTodos(); }

export const pendentes = () => E.fila.filter((e) => e._status !== 'recusado');
export const recusados = () => E.fila.filter((e) => e._status === 'recusado');

// ---------- carteira = servidor + fila ----------
export function textoEvento(ev) {
  switch (ev.tipo) {
    case 'lead_novo': return 'Lead registrado';
    case 'contato': return `${MEIOS[ev.meio] || 'Contato'} · ${ev.falou ? 'com contato' : 'sem contato'}${ev.obs ? ` · ${ev.obs}` : ''}`;
    case 'cheguei': return 'Chegada no endereço';
    case 'agendar': return ev.confirmado ? (ev.voltar_em ? `Retorno reagendado e confirmado: ${quandoCurto(ev.voltar_em)}` : 'Retorno confirmado pelo vendedor') : `Retorno marcado: ${quandoCurto(ev.voltar_em)} · ${(MEIOS[ev.voltar_tipo] || '').toLowerCase()}`;
    case 'temperatura': return `Temperatura: ${TEMPS[ev.temperatura] || ev.temperatura}`;
    case 'venda': return `Venda lançada${ev.tipo_venda === 'migracao' ? ' (migração)' : ''} · aguardando CTN${ev.matricula ? ` · matrícula ${ev.matricula}` : ''}`;
    case 'porta': return `Visita registrada · ${TEXTO_PORTA[ev.resultado] || ev.resultado}${ev.numero ? ` · nº ${ev.numero}` : ''}`;
    case 'rua_concluida': return 'Rua concluída';
    case 'rua_reaberta': return 'Rua reaberta';
    case 'regularizacao': return `Regularização registrada · ${TEXTO_REG[ev.resultado] || ev.resultado}`;
    case 'consulta_pedido': return 'Pedido de consulta enviado';
    case 'venda_docs': return `Documentação da venda: ${docsFeitos(ev)} de ${DOCS.length}`; // 18.2
    case 'desfecho':
      if (ev.desfecho === 'fechou' || ev.desfecho === 'venda') return 'Venda lançada · aguardando CTN';
      if (ev.desfecho === 'perdido') return `Perdido · ${ev.motivo_perda === MOTIVO_OUTRO ? ev.motivo_texto : ev.motivo_perda}`;
      return 'Endereço não localizado · lead encerrado';
    case 'editar': return 'Dados corrigidos';
    default: return ev.tipo;
  }
}

function leadDoEvento(ev) {
  const agora = new Date();
  return {
    lead_id: ev.lead_id, nome: ev.nome, telefone: ev.telefone, bairro: ev.bairro, endereco: ev.endereco || '',
    lat: ev.lat ?? null, lng: ev.lng ?? null, temperatura: ev.temperatura || 'quente', status: ev.tipo === 'venda' ? 'venda' : 'ativo',
    cep: ev.cep || '', numero: ev.numero || '', canal: ev.canal || '', email: ev.email || '', matricula: ev.matricula || '', observacao: ev.observacao || '',
    voltar_em: ev.voltar_em || null, voltar_tipo: ev.voltar_tipo || null, dias_sem_contato: 0,
    vence_em: isoLocal(somarDiasUteis(agora, VIDA_UTIL_DIAS)), dias_para_vencer: VIDA_UTIL_DIAS,
    cpf_mascarado: ev.cpf ? cpfMascarado(ev.cpf) : '', autorizou_contato: ev.tipo === 'venda' ? true : !!ev.autorizou_contato,
    criado_em: ev.em, dependentes: ev.dependentes ?? '', necessidade: ev.necessidade || '', historico: [],
    origem: ev.origem || 'rua', matricula_ctn: ev.matricula_ctn || '', indicado_por: ev.indicado_por || '',
    tipo_venda: ev.tipo === 'venda' ? normTipoVenda(ev.tipo_venda) : '',
  };
}

function aplicar(l, ev) {
  switch (ev.tipo) {
    case 'contato':
      if (ev.falou) { l.dias_sem_contato = 0; l.dias_para_vencer = VIDA_UTIL_DIAS; l.vence_em = isoLocal(somarDiasUteis(new Date(), VIDA_UTIL_DIAS)); }
      break;
    case 'agendar': if (ev.voltar_em) { l.voltar_em = ev.voltar_em; l.voltar_tipo = ev.voltar_tipo; } break; // 15.7: confirmado sem horário = só confirma
    case 'temperatura': l.temperatura = ev.temperatura; break;
    case 'venda': {
      // 13.5: lead da carteira vira 'venda' com os dados que vieram; o telefone fica o do lead.
      l.status = 'venda'; l.voltar_em = null; l.voltar_tipo = null; l.venda_em = `${ev.data_venda}T${ev.hora_venda}`;
      l.tipo_venda = normTipoVenda(ev.tipo_venda);
      for (const k of ['nome', 'email', 'matricula', 'observacao', 'endereco', 'bairro', 'cep', 'numero', 'lat', 'lng', 'local_origem']) {
        if (ev[k] !== undefined && ev[k] !== '') l[k] = ev[k];
      }
      if (ev.cpf) l.cpf_mascarado = cpfMascarado(ev.cpf);
      break;
    }
    case 'desfecho':
      if (ev.desfecho === 'fechou' || ev.desfecho === 'venda') l.status = 'venda';
      else if (ev.desfecho === 'perdido') l.status = ev.motivo_perda === 'Já tem o cadastro' ? 'encerrado' : 'perdido';
      else l.status = 'encerrado';
      break;
    case 'venda_docs': // 18.2: o estado completo dos 4 marcadores
      for (const [k] of DOCS) l[`doc_${k}`] = ev[k] === true;
      l.doc_em = ev.em;
      break;
    case 'editar': {
      const c = { ...(ev.campos || {}) };
      if (c.cpf) { l.cpf_mascarado = cpfMascarado(c.cpf); delete c.cpf; }
      Object.assign(l, c);
      break;
    }
    default: break;
  }
}

export function carteira() {
  if (cache) return cache;
  const mapa = new Map();
  for (const l of E.carteiraServidor) mapa.set(l.lead_id, { ...l, status: normStatus(l.status), historico: [...(l.historico || [])], _pend: 0 });
  for (const ev of E.fila) {
    const recusado = ev._status === 'recusado';
    let l = mapa.get(ev.lead_id);
    if (ev.tipo === 'lead_novo') {
      if (!l) { l = leadDoEvento(ev); mapa.set(ev.lead_id, l); l._pend = 0; }
      if (recusado) { l._recusado = ev._motivo || 'recusado'; l._seqNovo = ev.seq; }
      else l._pend++;
      l.historico.unshift({ em: ev.em, tipo: ev.tipo, texto: textoEvento(ev), _fila: true });
      continue;
    }
    if (ev.tipo === 'venda' && !l && !recusado) {
      // venda de cliente novo: o lead nasce já como venda lançada
      l = leadDoEvento(ev); mapa.set(ev.lead_id, l);
      l.historico.unshift({ em: ev.em, tipo: ev.tipo, texto: textoEvento(ev), _fila: true });
      l._pend = 1;
      continue;
    }
    if (!l) continue;
    if (recusado) { if (ev.tipo === 'venda') { l._vendaRecusada = ev._motivo || 'recusado'; l._seqVenda = ev.seq; } continue; }
    aplicar(l, ev);
    l._pend++;
    l.historico.unshift({ em: ev.em, tipo: ev.tipo, texto: textoEvento(ev), _fila: true });
  }
  const lista = [...mapa.values()].filter((l) => VISIVEIS.has(l.status) || l._recusado);
  for (const l of lista) l.historico.sort((a, b) => new Date(b.em) - new Date(a.em));
  cache = lista;
  return lista;
}

export const lead = (id) => { const c = carteira(); return c.find((l) => l.lead_id === id) || (E.trocas[id] ? c.find((l) => l.lead_id === idFinal(id)) : null) || null; };
export const ativos = () => carteira().filter((l) => (l.status === 'ativo' || l.status === 'conflito') && !l._recusado);
export const teto = () => Number(E.resumo.teto) || TETO_ATIVOS;
/** 14.5: link de cadastro OFICIAL do vendedor (vem no login/sync). Vazio = o app esconde o botão. Só https. */
export const linkCadastro = () => { const u = String(E.sessao?.link_cadastro || '').trim(); return /^https:\/\/[^\s]+$/i.test(u) ? u : ''; };
/** link_cadastro da resposta do servidor (no topo, no vendedor ou no líder). undefined = o servidor não mandou. */
export function linkDaResposta(resp) {
  if (!resp || typeof resp !== 'object') return undefined;
  for (const x of [resp, resp.vendedor, resp.lider]) if (x && typeof x === 'object' && x.link_cadastro !== undefined) return String(x.link_cadastro || '');
  return undefined;
}
export const metaSemana = () => Number(E.resumo.meta_semana) || Number(E.sessao?.vendedor?.meta_semana) || META_SEMANA_PADRAO;

// ---------- registrar ações (sempre na fila primeiro) ----------
let syncLogo = null;
// I1: toque duplo. O mesmo registro (mesmo tipo, mesmo lead e mesmos dados; lead novo = mesmo telefone)
// dentro de 5 s é ignorado e devolve o primeiro. A trava fica antes de qualquer await (duas chamadas juntas).
const recentes = new Map();
const JANELA_DUPLO_MS = 5000;
function chaveRegistro(tipo, campos) {
  if (tipo === 'lead_novo') return `lead_novo|${campos.telefone || campos.lead_id}`;
  const c = { ...campos }; delete c.em;
  return `${tipo}|${JSON.stringify(c)}`;
}
export async function registrar(tipo, campos, { gps = null, travaDupla = true } = {}) {
  const chave = chaveRegistro(tipo, campos);
  const agora = Date.now();
  for (const [k, v] of recentes) if (agora - v.t > JANELA_DUPLO_MS) recentes.delete(k);
  const repetido = travaDupla ? recentes.get(chave) : null;
  if (repetido) return repetido.ev;
  const ev = { evento_id: uuid(), tipo, em: isoLocal(), ...campos };
  if (travaDupla) recentes.set(chave, { t: agora, ev });
  if (gps) ev.gps = gps;
  await E.db.filaAdd(ev);
  await recarregarFila();
  mudou();
  // Tenta enviar logo depois (sem travar a tela); se não houver sinal, fica para o próximo ciclo.
  clearTimeout(syncLogo);
  if (E.syncAutomatico !== false) syncLogo = setTimeout(() => sincronizar('acao'), 1500); // nos testes: desligado
  return ev;
}

export async function lembrarBairro(b) {
  const nome = String(b || '').trim();
  if (!nome) return;
  E.bairros = [nome, ...E.bairros.filter((x) => x.toLowerCase() !== nome.toLowerCase())].slice(0, 8);
  await E.db.set('bairros', E.bairros);
}

export async function lembrarSub(s) {
  if (!s) return;
  E.subs = [s, ...E.subs.filter((x) => x !== s)].slice(0, 5);
  await E.db.set('subs', E.subs);
}

export async function lembrarCanal(c) { E.canal = c; await E.db.set('canal', c); }

/** Descartar um item recusado. Se for um lead novo, leva junto os eventos dele. */
export async function descartar(seq) {
  const ev = E.fila.find((e) => e.seq === seq);
  if (!ev) return;
  const levar = ev.tipo === 'lead_novo' ? E.fila.filter((e) => e.lead_id === ev.lead_id) : [ev];
  for (const e of levar) await E.db.filaDel(e.seq);
  await recarregarFila();
  mudou();
}

/** Corrigir um lead novo recusado: o mesmo item ganha novo evento_id e volta para a fila (mantém a ordem). */
export async function corrigirLeadNovo(seq, campos, remover = []) {
  const ev = E.fila.find((e) => e.seq === seq);
  if (!ev) return;
  const novo = { ...ev, ...campos, evento_id: uuid(), _status: undefined, _motivo: undefined };
  delete novo._status; delete novo._motivo; delete novo._mensagem;
  remover.forEach((k) => { if (!(k in campos)) delete novo[k]; }); // ex.: trocou a rua da lista por 'usar o que digitei'
  await E.db.filaPut(novo);
  // Eventos do mesmo lead recusados porque o lead não existia voltam para a fila.
  for (const e of E.fila) {
    if (e.seq !== seq && e.lead_id === ev.lead_id && e._status === 'recusado' && e._motivo === 'lead_nao_existe') {
      const r = { ...e, evento_id: uuid() }; delete r._status; delete r._motivo;
      await E.db.filaPut(r);
    }
  }
  await recarregarFila();
  mudou();
  sincronizar('corrigir');
}

// ---------- login / sessão ----------
const MSG_LOGIN = {
  senha_errada: 'Senha incorreta. Confira e tente novamente.',
  sem_senha: 'Seu líder ainda não criou sua senha. Peça a ele.',
  vendedor_inativo: 'Esta chave não está ativa. Fale com seu líder.',
  aparelho_diferente: 'Este celular não está liberado. Peça ao seu líder.',
  token_expirado: 'Sua sessão expirou. Digite a senha novamente.',
  sem_rede: 'Sem internet. Para entrar precisa de sinal.',
  ocupado: 'O servidor está ocupado. Tente novamente em instantes.',
};
// Vale a mensagem do servidor quando houver (ex.: 5 senhas erradas = esperar 15 min); aparelho diferente usa sempre o texto combinado.
export const mensagemLogin = (resp) => {
  const cod = codigoErro(resp);
  if (cod === 'aparelho_diferente' || cod === 'sem_rede') return MSG_LOGIN[cod];
  return mensagemErro(resp) || MSG_LOGIN[cod] || 'Não foi possível entrar. Tente novamente.';
};

export async function entrar(chave, senha) {
  const vendedor = String(chave || '').trim().toUpperCase();
  if (ehLider()) return entrarLiderDeNovo(vendedor, senha);
  // Fila de outra pessoa neste celular? Não mistura: primeiro envia a dela.
  const dono = await E.db.get('dono_fila');
  if (E.fila.length && dono && dono !== vendedor) {
    return { ok: false, erro: { codigo: 'fila_de_outro', mensagem: `Este celular ainda tem itens de ${dono} para enviar. Entre com ${dono} primeiro.` } };
  }
  if (E.demo) return { ok: false, erro: { codigo: 'demo', mensagem: 'Modo demonstração: não entra no servidor.' } };
  const pedido = { vendedor, senha: String(senha || ''), aparelho_id: E.aparelhoId };
  if (E.plataforma) pedido.plataforma = E.plataforma;
  const resp = await chamar('login', pedido);
  if (!resp.ok) return resp;
  E.sessao = { token: resp.token, expira_em: resp.expira_em, vendedor: resp.vendedor || { chave: vendedor }, ...horarioRota(resp), link_cadastro: linkDaResposta(resp) || '' };
  E.precisaSenha = false;
  E.ultimaChave = vendedor;
  await E.db.set('sessao', E.sessao);
  await E.db.set('precisa_senha', false);
  await E.db.set('ultima_chave', vendedor);
  await E.db.set('dono_fila', vendedor);
  if (Array.isArray(resp.ruas_do_dia)) await guardarRuasDoDia(resp.ruas_do_dia);
  await guardarConfig(configDaResposta(resp));
  mudou();
  sincronizar('login');
  return resp;
}

/**
 * Rota do servidor no login/sync: rota:{inicio, fim, dias_sem_rota} (feriado, folga, férias).
 * Vai para a sessão como inicio/fim/dias_sem_rota (é o que o nativo.js lê); sem isso o nativo usa 08:00–18:30.
 */
export function horarioRota(resp) {
  const r = (resp && typeof resp.rota === 'object' && resp.rota) || resp.expediente || resp.config || {};
  const v = resp.vendedor || {};
  const inicio = r.inicio || resp.rota_inicio || v.rota_inicio || r.ROTA_INICIO || '';
  const fim = r.fim || resp.rota_fim || v.rota_fim || r.ROTA_FIM || '';
  const hm = (x) => (/^\d{1,2}:\d{2}$/.test(String(x)) ? String(x).padStart(5, '0') : '');
  const o = {};
  if (hm(inicio)) { o.inicio = hm(inicio); o.rota_inicio = o.inicio; }
  if (hm(fim)) { o.fim = hm(fim); o.rota_fim = o.fim; }
  if (Array.isArray(r.dias_sem_rota)) o.dias_sem_rota = r.dias_sem_rota.filter((d) => /^\d{4}-\d\d-\d\d$/.test(String(d))).map(String);
  return o;
}
let aoMudarRota = null;
/** O app avisa o serviço nativo quando o horário ou os dias sem rota mudam no sync. */
export const quandoMudarRota = (fn) => { aoMudarRota = fn; };

/**
 * 13.3 Líder que vende: a carteira dele usa a MESMA fila e as mesmas telas do vendedor, com o token de líder.
 * sl = sessão do sistema do líder ({token, expira_em, lider:{chave,nome,unidade,vende}}).
 * Não mistura com um vendedor já logado neste aparelho nem com fila de outra pessoa.
 */
export async function usarSessaoLider(sl) {
  if (!sl || !sl.token || !sl.lider) return { ok: false, mensagem: 'Entre como líder primeiro.' };
  if (!sl.lider.vende) return { ok: false, mensagem: 'Seu acesso de líder não tem carteira própria. Fale com a gestão.' };
  const chave = String(sl.lider.chave || '').toUpperCase();
  if (E.sessao && !ehLider() && !E.demo) {
    return { ok: false, mensagem: `Este aparelho está com a conta do vendedor ${E.sessao.vendedor?.chave || ''}. Saia dela antes.` };
  }
  const dono = await E.db.get('dono_fila');
  if (E.fila.length && dono && dono !== chave && !E.demo) {
    return { ok: false, mensagem: `Este aparelho ainda tem itens de ${dono} para enviar. Entre com ${dono} primeiro.` };
  }
  const antes = E.sessao;
  E.sessao = {
    token: sl.token, expira_em: sl.expira_em, papel: 'lider',
    vendedor: { chave, nome: sl.lider.nome || chave, unidade: sl.lider.unidade || '', meta_semana: 0 },
    link_cadastro: String(sl.lider.link_cadastro || ''),
  };
  if (E.demo) {
    // demonstração: mantém a carteira fictícia
    return { ok: true };
  }
  if (!antes || antes.token !== sl.token) { E.precisaSenha = false; await E.db.set('precisa_senha', false); }
  await E.db.set('sessao', E.sessao);
  await E.db.set('dono_fila', chave);
  mudou();
  if (!antes || antes.token !== sl.token) sincronizar('lider');
  return { ok: true };
}

/** Sessão do líder venceu dentro da carteira: entra de novo pelo lider_login e avisa o sistema do líder do token novo. */
async function entrarLiderDeNovo(chave, senha) {
  if (E.demo) return { ok: false, erro: { codigo: 'demo', mensagem: 'Modo demonstração: não entra no servidor.' } };
  const resp = await chamar('lider_login', { lider: chave, senha: String(senha || '') });
  if (!resp.ok) return resp;
  if (!resp.lider || !resp.lider.vende) return { ok: false, erro: { codigo: 'negado', mensagem: 'Seu acesso de líder não tem carteira própria.' } };
  const sl = { token: resp.token, expira_em: resp.expira_em, lider: resp.lider };
  await E.db.set('sessao_lider', sl);
  E.sessao = null; // força a troca de token
  await usarSessaoLider(sl);
  try { window.dispatchEvent(new CustomEvent('cdt-sessao-lider', { detail: sl })); } catch (_) { /* sem janela (teste) */ }
  return resp;
}

/** Sair só com a fila vazia (nada pode ficar sem enviar). */
export async function sair() {
  if (E.fila.length) return false;
  if (((await E.db.get('comprovantes')) || []).length) return false; // 15.8: foto de comprovante ainda não enviada
  // I13: o Sair apaga também a sessão de líder guardada neste aparelho (líder que entrou para ajudar e esqueceu).
  await E.db.limparConta(['aparelho_id', 'ultima_chave']);
  recentes.clear();
  Object.assign(E, { sessao: null, carteiraServidor: [], resumo: {}, avisos: [], avisosLocais: [], fila: [], ultimoSync: null, ultimoErro: '', precisaSenha: false, bairros: [], subs: [], trocas: {}, ruasDoDia: null, confirmacoes: [], confVistasAte: '', retornosHoje: [], consultas: [], consultasDesde: '', vendasServidor: null, cfg: { ...CFG_PADRAO } });
  try { window.dispatchEvent(new CustomEvent('cdt-sair')); } catch (_) { /* sem janela (teste) */ }
  mudou();
  return true;
}

// ---------- checar telefone (antes de salvar) ----------
export async function checarTelefone(telefone) {
  if (E.demo || !E.sessao || E.precisaSenha || !online()) return null;
  const resp = await chamar('checar_telefone', { token: E.sessao.token, telefone }, { timeoutMs: 8000 });
  if (!resp.ok) {
    if (codigoErro(resp) === 'token_expirado') await pedirSenha();
    return null;
  }
  return resp; // {situacao, lead_id?}
}

/**
 * v0.6: chamada online com a sessão do vendedor (portas_perto, portas_cpf). Não passa pela fila: precisa de sinal.
 * Sessão vencida → pede a senha de novo (a fila continua guardada).
 */
export async function chamarServidor(acao, dados = {}, opcoes = {}) {
  if (!E.sessao) return { ok: false, erro: { codigo: 'sem_sessao', mensagem: 'Entre na sua conta primeiro.' } };
  if (E.precisaSenha) return { ok: false, erro: { codigo: 'token_expirado', mensagem: 'Sua sessão expirou. Digite a senha novamente.' } };
  if (!online()) return { ok: false, erro: { codigo: 'sem_rede', mensagem: 'Sem internet agora. Esta tela precisa de sinal.' } };
  const pedido = { token: E.sessao.token, ...dados };
  if (E.plataforma) pedido.plataforma = E.plataforma;
  const resp = await chamar(acao, pedido, opcoes);
  if (!resp.ok && codigoErro(resp) === 'token_expirado') await pedirSenha();
  return resp;
}

/**
 * 14.6 Indicação na hora: lead novo com origem 'indicacao', indicado_por = lead de quem indicou, temperatura morno,
 * na carteira do mesmo vendedor. Endereço opcional (campos de endereço já prontos). Devolve {campos} ou {erro, foco}.
 */
export function montarIndicacao({ nome = '', telefone = '', relacao = '', indicadoPor = '', matriculaCtn = '', canal = '', endereco = null } = {}) {
  const tel = normalizarTelefone(telefone);
  if (!String(nome).trim()) return { erro: 'Falta o nome de quem foi indicado.', foco: '#in-nome' };
  if (!telefoneValido(tel)) return { erro: 'Telefone inválido: precisa de DDD + 9 + 8 números (celular; fixo não é aceito).', foco: '#in-tel' };
  if (relacao && !RELACOES.includes(relacao)) return { erro: 'Escolha a relação.' };
  const campos = {
    lead_id: uuid(), telefone: tel, nome: String(nome).trim(), temperatura: 'morno', autorizou_contato: false,
    canal: canal || 'Externo (rua)', origem: 'indicacao',
  };
  if (indicadoPor) campos.indicado_por = indicadoPor;
  if (matriculaCtn) campos.matricula_ctn = String(matriculaCtn); // 16.1: filiado que indicou (Pedir indicação na ficha)
  if (relacao) campos.relacao = relacao;
  if (endereco) for (const [k, v] of Object.entries(endereco)) if (v !== '' && v != null) campos[k] = v;
  return { campos };
}

async function pedirSenha() {
  E.precisaSenha = true;
  await E.db.set('precisa_senha', true);
  mudou();
}

// ---------- sincronização ----------
const limpar = (ev) => { const o = {}; for (const [k, v] of Object.entries(ev)) if (k !== 'seq' && !k.startsWith('_')) o[k] = v; return o; };
let tentarDeNovo = null;

export async function sincronizar(origem = '') {
  if (E.demo || !E.sessao || E.precisaSenha || E.sincronizando) return;
  if (!online()) { E.ultimoErro = 'Sem sinal. Os itens ficam guardados no celular.'; mudou(); return; }
  E.sincronizando = true;
  mudou();
  try {
    for (let volta = 0; volta < 20; volta++) {
      const lote = pendentes().slice(0, LOTE_MAX);
      const pedido = { token: E.sessao.token, eventos: lote.map(limpar) };
      if (E.plataforma) pedido.plataforma = E.plataforma;
      if (E.confVistasAte) pedido.confirmacoes_vistas_ate = E.confVistasAte; // 15.1
      if (E.consultasDesde) pedido.consultas_desde = E.consultasDesde; // 16.6
      const resp = await chamar('sync', pedido, { timeoutMs: 60000 });
      if (!resp.ok) {
        const cod = codigoErro(resp);
        if (cod === 'token_expirado') { await pedirSenha(); E.ultimoErro = 'Sessão expirada. Digite a senha novamente.'; return; }
        if (cod === 'ocupado') {
          E.ultimoErro = 'Servidor ocupado. Uma nova tentativa será feita.';
          clearTimeout(tentarDeNovo);
          tentarDeNovo = setTimeout(() => sincronizar('ocupado'), 15000);
          return;
        }
        // dados_invalidos, pedido_invalido, planilha_mudou, interno...: nada sai da fila; tenta no próximo ciclo.
        E.ultimoErro = mensagemErro(resp) || 'Não foi possível enviar agora. Uma nova tentativa será feita.';
        return;
      }
      const progresso = await aplicarResultados(lote, resp.resultados || []);
      if (Array.isArray(resp.carteira)) { E.carteiraServidor = resp.carteira; await E.db.set('carteira', resp.carteira); }
      if (resp.resumo) { E.resumo = resp.resumo; await E.db.set('resumo', resp.resumo); }
      if (Array.isArray(resp.avisos)) { E.avisos = resp.avisos; await E.db.set('avisos', resp.avisos); }
      if (Array.isArray(resp.ruas_do_dia)) await guardarRuasDoDia(resp.ruas_do_dia);
      await guardarConfig(configDaResposta(resp));
      if (Array.isArray(resp.confirmacoes_novas)) await receberConfirmacoes(resp.confirmacoes_novas);
      if (Array.isArray(resp.retornos_hoje)) { E.retornosHoje = resp.retornos_hoje; await E.db.set('retornos_hoje', resp.retornos_hoje); }
      if (Array.isArray(resp.vendas)) { E.vendasServidor = resp.vendas; await E.db.set('vendas', resp.vendas); } // 18.2
      if (Array.isArray(resp.consultas)) { await receberConsultas(resp.consultas, { tudo: !pedido.consultas_desde }); await marcarConsultasDesde(resp.servidor_em); } // 16.6: sem marca = a lista inteira
      const lk = linkDaResposta(resp);
      if (lk !== undefined && E.sessao && lk !== (E.sessao.link_cadastro || '')) { E.sessao.link_cadastro = lk; await E.db.set('sessao', E.sessao); }
      if (resp.rota && E.sessao) {
        const novo = horarioRota(resp);
        const chaves = ['inicio', 'fim', 'dias_sem_rota'];
        if (chaves.some((k) => JSON.stringify(novo[k]) !== JSON.stringify(E.sessao[k]))) {
          Object.assign(E.sessao, novo);
          await E.db.set('sessao', E.sessao);
          if (aoMudarRota) try { aoMudarRota(E.sessao); } catch (e) { console.error(e); }
        }
      }
      E.ultimoSync = isoLocal();
      E.ultimoErro = '';
      await E.db.set('ultimo_sync', E.ultimoSync);
      if (resp.servidor_em) await E.db.set('servidor_em', resp.servidor_em);
      cache = null;
      if (!pendentes().length || !progresso) break;
    }
  } finally {
    E.sincronizando = false;
    mudou();
  }
}

/**
 * O servidor aceita o evento mas avisa no `motivo` quando o CPF não entrou (cpf_nao_gravado / cpf_invalido_descartado).
 * O vendedor vê um aviso em Meu dia até mandar o CPF de novo e ele ser gravado. O CPF em si nunca entra no aviso.
 */
function avisoCpf(locais, leadId, motivo) {
  const resto = locais.filter((a) => a.lead_id !== leadId);
  const nome = (lead(leadId) || {}).nome || 'um lead';
  if (/cpf_nao_gravado/.test(motivo)) resto.push({ tipo: 'cpf_nao_gravado', lead_id: leadId, texto: `O CPF de ${nome} não foi gravado. Abra a ficha e registre novamente.` });
  else if (/cpf_invalido_descartado/.test(motivo)) resto.push({ tipo: 'cpf_nao_gravado', lead_id: leadId, texto: `O CPF de ${nome} veio inválido e foi descartado. Confira e registre novamente.` });
  return resto.slice(-20);
}

/** Aplica os resultados: aceito/mesclado/duplicado saem da fila; recusado fica marcado com o motivo. */
async function aplicarResultados(lote, resultados) {
  const porId = new Map(resultados.map((r) => [r.evento_id, r]));
  const trocaLead = new Map(); // lead_id do aparelho -> lead_id do servidor (mesclado em lead antigo)
  let progresso = false;
  let locais = [...E.avisosLocais];
  for (const ev of lote) {
    const r = porId.get(ev.evento_id);
    if (!r) continue; // sem resposta para este: fica na fila e vai de novo (o servidor é idempotente)
    if (r.status === 'aceito' || r.status === 'mesclado' || r.status === 'duplicado' || r.status === 'conflito') {
      // conflito = lead criado, aguardando o líder (a carteira do servidor mostra o status).
      progresso = true;
      await E.db.filaDel(ev.seq);
      // I2: mesclado ou duplicado (resposta perdida e reenvio) devolvem o lead_id final: os próximos eventos vão para ele.
      if ((ev.tipo === 'lead_novo' || ev.tipo === 'venda') && r.lead_id && r.lead_id !== ev.lead_id) trocaLead.set(ev.lead_id, r.lead_id);
      if (ev.cpf) locais = avisoCpf(locais, r.lead_id || ev.lead_id, String(r.motivo || ''));
    } else if (r.status === 'recusado' && ev.tipo === 'venda_docs' && r.motivo === 'tipo_desconhecido') {
      // 18.2: servidor ainda sem o venda_docs (0.8.2): o marcador fica guardado na fila e vai de novo depois
      continue;
    } else if (r.status === 'recusado') {
      progresso = true;
      await E.db.filaPut({ ...ev, _status: 'recusado', _motivo: r.motivo || 'recusado', _mensagem: r.mensagem || '' });
    }
    // 'erro' (falha interna do servidor) ou status desconhecido: fica na fila e vai de novo no próximo sync.
  }
  if (JSON.stringify(locais) !== JSON.stringify(E.avisosLocais)) { E.avisosLocais = locais; await E.db.set('avisos_locais', locais); }
  await recarregarFila();
  if (trocaLead.size) {
    for (const [de, para] of trocaLead) E.trocas[de] = para;
    const ids = Object.keys(E.trocas);
    if (ids.length > 200) for (const k of ids.slice(0, ids.length - 200)) delete E.trocas[k];
    await E.db.set('trocas_lead', E.trocas);
    try { window.dispatchEvent(new CustomEvent('cdt-lead-trocado', { detail: Object.fromEntries(trocaLead) })); } catch (_) { /* sem janela (teste) */ }
    // Lead anotado de novo sem sinal virou contato no lead antigo (R2): os próximos eventos passam para o lead antigo.
    for (const ev of E.fila) {
      const novo = trocaLead.get(ev.lead_id);
      if (!novo) continue;
      const r = { ...ev, lead_id: novo };
      if (ev._status === 'recusado' && ev._motivo === 'lead_nao_existe') { r.evento_id = uuid(); delete r._status; delete r._motivo; }
      await E.db.filaPut(r);
    }
    await recarregarFila();
  }
  return progresso;
}

// ---------- v0.8.3 (18.2): Minhas vendas ----------
/** Vendas do vendedor (lista do servidor + o que ainda está na fila), da mais nova para a mais antiga. */
export function minhasVendas() {
  return montarVendas({ vendasServidor: E.vendasServidor, carteira: carteira(), fila: E.fila, trocas: E.trocas });
}
/**
 * Marca/desmarca a documentação de uma venda: evento `venda_docs` com o estado completo dos 4 (vale o mais recente
 * por `em`). Sem a trava de toque duplo: ligar, desligar e ligar de novo em 5 s são 3 estados diferentes.
 */
export async function marcarDocs(leadId, docs) {
  const campos = { lead_id: leadId };
  for (const [k] of DOCS) campos[k] = docs[k] === true;
  return registrar('venda_docs', campos, { travaDupla: false });
}
