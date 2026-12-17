// Retorno agendado (v0.7, contrato 15.4): cartão fixo em Meu dia, lembrete antes do horário com Confirmar/Reagendar,
// e um aviso único quando o vendedor está longe do endereço depois das 12h. Só lógica (sem tela), para os testes.
import { data, mesmoDia, hora } from './util.js';
import { distM } from './ordem.js';

const ativo = (l) => (l.status === 'ativo' || l.status === 'conflito') && !l._recusado;

/** Retornos de VISITA de hoje (os que pedem ficar na região), do mais cedo ao mais tarde. */
export function retornosVisitaHoje(lista, agora = new Date()) {
  return (lista || []).filter((l) => ativo(l) && l.voltar_tipo === 'visita' && mesmoDia(data(l.voltar_em), agora))
    .sort((a, b) => data(a.voltar_em) - data(b.voltar_em));
}

/** O próximo retorno de visita de hoje que ainda vale (até 30 min depois do horário); null se não houver. */
export function proximoRetornoVisita(lista, agora = new Date()) {
  return retornosVisitaHoje(lista, agora).find((l) => data(l.voltar_em) >= new Date(agora.getTime() - 30 * 60000)) || null;
}

/**
 * Situação do retorno para o cartão: 'lembrete' (faltam até `minLembrete` minutos, ou passou há até 30 min),
 * 'cedo' (ainda falta mais) ou 'passou'.
 */
export function situacaoRetorno(l, agora = new Date(), minLembrete = 60) {
  const d = data(l && l.voltar_em);
  if (!d) return 'passou';
  const falta = (d - agora) / 60000;
  if (falta < -30) return 'passou';
  return falta <= minLembrete ? 'lembrete' : 'cedo';
}

/** Chave de um retorno (o mesmo lead pode ter outro horário depois de reagendar). */
export const chaveRetorno = (l) => `${l.lead_id}|${l.voltar_em}`;

/**
 * 15.4: aviso de região. Só depois das 12h, só com a posição da casa e do vendedor, e só se a distância passar do raio.
 * Devolve {km, texto} ou null.
 */
export function avisoRegiao(l, pos, agora = new Date(), raioKm = 2) {
  if (!l || !pos || agora.getHours() < 12) return null;
  const lat = Number(l.lat); const lng = Number(l.lng);
  if (l.lat == null || l.lat === '' || !Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (!Number.isFinite(Number(pos.lat)) || !Number.isFinite(Number(pos.lng))) return null;
  const d = data(l.voltar_em);
  if (!d || d < agora) return null;
  const km = distM({ lat, lng }, { lat: Number(pos.lat), lng: Number(pos.lng) }) / 1000;
  if (km <= raioKm) return null;
  const kmTxt = km.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  return { km: Math.round(km * 10) / 10, texto: `Você tem retorno às ${horaH(d)} a ${kmTxt} km daqui` };
}

/** 15h00 (como no contrato). */
export const horaH = (d) => hora(d).replace(':', 'h');

/** Link de rota (Google Maps) para o endereço do retorno: pela posição da casa ou pelo texto do endereço. */
export function linkRota(l) {
  if (!l) return '';
  if (l.lat != null && l.lat !== '' && Number.isFinite(Number(l.lat)) && Number.isFinite(Number(l.lng))) {
    return `https://www.google.com/maps/dir/?api=1&destination=${Number(l.lat).toFixed(6)},${Number(l.lng).toFixed(6)}&travelmode=walking`;
  }
  const end = [l.endereco, l.bairro, 'São Paulo'].filter(Boolean).join(', ');
  return l.endereco ? `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(end)}&travelmode=walking` : '';
}

/** Memória do cartão (o app.js carrega e grava no aparelho): retornos com ida confirmada e avisos de região já dados. */
export const RET = { confirmados: {}, avisos: {} };
