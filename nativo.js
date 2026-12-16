// Ponte com a casca Android (APK "CDT Externo", contrato seção 12).
// Dentro do APK, o Capacitor injeta window.Capacitor e o plugin nativo "Rota" (serviço de rota em segundo plano).
// No navegador comum (PWA) nada disto existe: todas as funções devolvem { disponivel: false } e nunca lançam erro.
//
// Uso nas telas (outro passo liga isto):
//   import { rotaDisponivel, iniciarRota, pararRota, estadoRota, pedirPermissoes, pedirIgnorarBateria } from './nativo.js';
//   if (rotaDisponivel()) await iniciarRota(E.sessao);   // depois de cada login e a cada abertura do app
//   await pararRota();                                     // ao sair da conta
//
// estadoRota() → { disponivel, ativo, sessao, dentroExpediente, permissaoLocalizacao: 'nenhuma'|'em_uso'|'sempre',
//   localizacaoPrecisa, notificacoes, otimizacaoBateriaIgnorada, economiaBateria, gpsLigado, temRede,
//   pendentes, estadosPendentes, ultimoEnvio, ultimoErro, ultimoPonto:{em,lat,lng,precisao_m}|null,
//   proximoInicio, inicio, fim, vendedor, android, fabricante, versaoApk,
//   diasSemRota, sessaoEncerrada (código | null), alarmeExato, pendentesDoVendedor }   (os 4 últimos: APK 0.1.1+)
import { API_URL } from './config.js';

const INICIO_PADRAO = '08:00';
const FIM_PADRAO = '18:30';

function capacitor() {
  const C = typeof window !== 'undefined' ? window.Capacitor : null;
  try {
    return C && typeof C.isNativePlatform === 'function' && C.isNativePlatform() ? C : null;
  } catch (_) {
    return null;
  }
}

let _plugin = null;
function plugin() {
  if (_plugin) return _plugin;
  const C = capacitor();
  if (!C) return null;
  try {
    if (C.Plugins && C.Plugins.Rota) _plugin = C.Plugins.Rota;
    else if (typeof C.registerPlugin === 'function') _plugin = C.registerPlugin('Rota');
  } catch (_) {
    _plugin = null;
  }
  return _plugin;
}

/** true só dentro do APK com o plugin de rota. */
export function rotaDisponivel() {
  return !!plugin();
}

async function chamarNativo(metodo, dados) {
  const p = plugin();
  if (!p || typeof p[metodo] !== 'function') return { disponivel: false };
  try {
    const r = await p[metodo](dados || {});
    return { disponivel: true, ...(r || {}) };
  } catch (e) {
    return { disponivel: true, ok: false, erro: { codigo: (e && e.code) || 'erro_nativo', mensagem: (e && e.message) || String(e) } };
  }
}

/** Endereço completo da API (o config.js pode ter caminho relativo, como '/api' no teste local). */
function apiCompleta(url) {
  try { return new URL(url || API_URL, window.location.href).href; } catch (_) { return String(url || API_URL); }
}

/**
 * Liga a rota para a sessão do vendedor. Pode chamar sempre (login e cada abertura): só atualiza o token e o horário.
 * sessao = E.sessao ({token, vendedor:{chave,...}}); opcionais: inicio/fim ('HH:MM', CONFIG ROTA_INICIO/ROTA_FIM), apiUrl.
 * Fora do expediente o serviço não grava e fica agendado para o próximo início (resultado 'fora_do_expediente').
 * APK 0.1.1+: nos dias de diasSemRota/dias_sem_rota não grava nada. Se o servidor recusar a sessão (token_expirado, negado,
 * aparelho_diferente, vendedor_inativo), o serviço para sozinho, estadoRota().sessaoEncerrada traz o código e a rota
 * só volta com um iniciarRota novo (depois do login).
 */
export async function iniciarRota(sessao) {
  if (!rotaDisponivel()) return { disponivel: false };
  if (!sessao || !sessao.token) return { disponivel: true, ok: false, erro: { codigo: 'sem_sessao', mensagem: 'Entre na sua conta para ligar a rota.' } };
  const v = sessao.vendedor;
  return chamarNativo('iniciar', {
    token: String(sessao.token),
    apiUrl: apiCompleta(sessao.apiUrl),
    inicio: sessao.inicio || sessao.rota_inicio || INICIO_PADRAO,
    fim: sessao.fim || sessao.rota_fim || FIM_PADRAO,
    vendedor: v && typeof v === 'object' ? String(v.chave || '') : String(v || ''),
    // 0.5.1: dias sem rota (feriado, folga, férias) vindos do servidor em rota.dias_sem_rota (AAAA-MM-DD)
    diasSemRota: Array.isArray(sessao.dias_sem_rota) ? sessao.dias_sem_rota : [],
  });
}

/** Desliga a rota (sair da conta). O que ficou guardado ainda é enviado quando houver internet. */
export async function pararRota() {
  return chamarNativo('parar');
}

export async function estadoRota() {
  return chamarNativo('estado');
}

/** Localização precisa → "Permitir o tempo todo" (abre a tela do Android) → notificações. Devolve o estado. */
export async function pedirPermissoes() {
  return chamarNativo('pedirPermissoes');
}

/** Pede para o Android não "economizar bateria" com o app (senão a rota para com a tela apagada). */
export async function pedirIgnorarBateria() {
  return chamarNativo('pedirIgnorarBateria');
}

/** Abre a tela de configurações do app (permissões, bateria) para o vendedor ajustar à mão. */
export async function abrirConfigApp() {
  return chamarNativo('abrirConfigApp');
}

/** Manda já o que está guardado no celular, sem esperar os 5 minutos. */
export async function enviarRotaAgora() {
  return chamarNativo('enviarAgora');
}

/**
 * APK 0.1.1+: procura APK novo agora (o app já procura sozinho ao abrir, no máximo 1 vez por hora).
 * Devolve { status: 'em_dia'|'pronta'|'sem_info'|'falha_download', atual, disponivel? }. Se 'pronta', o app mostra "Atualizar".
 */
export async function verificarAtualizacao() {
  return chamarNativo('verificarAtualizacao');
}
