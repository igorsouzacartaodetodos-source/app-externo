// Demonstração do sistema do líder (?demo=1#lider/...): servidor FICTÍCIO em memória, sem rede.
// Nomes inventados, telefones (11) 90000-01NN, CPFs fictícios gerados com dígito verificador válido.
// As somas fecham: equipe = soma dos vendedores (contrato 9.4).
import { isoLocal, somarDiasUteis } from './util.js';

const FERIADOS = ['2026-12-25', '2027-01-01'];
const p2 = (n) => String(n).padStart(2, '0');
const dataTxt = (d) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
const util = (d) => d.getDay() !== 0 && d.getDay() !== 6 && !FERIADOS.includes(dataTxt(d));

function cpfFicticio(base9) {
  const c = String(base9).padStart(9, '0').split('').map(Number);
  for (const t of [9, 10]) {
    let s = 0;
    for (let i = 0; i < t; i++) s += c[i] * (t + 1 - i);
    c.push(((s * 10) % 11) % 10);
  }
  return c.join('');
}

function periodoDe(periodo, dataStr) {
  const [a, m, d] = (dataStr || dataTxt(new Date())).split('-').map(Number);
  const ref = new Date(a, m - 1, d);
  let ini; let fim;
  if (periodo === 'dia') { ini = new Date(ref); fim = new Date(ref); }
  else if (periodo === 'semana') { ini = new Date(ref); ini.setDate(ref.getDate() - ((ref.getDay() + 6) % 7)); fim = new Date(ini); fim.setDate(ini.getDate() + 6); }
  else { ini = new Date(a, m - 1, 1); fim = new Date(a, m, 0); }
  let du = 0; let dp = 0;
  for (const x = new Date(ini); x <= fim; x.setDate(x.getDate() + 1)) { if (util(x)) { du++; if (x <= ref) dp++; } }
  return { inicio: dataTxt(ini), fim: dataTxt(fim), dias_uteis: du, dias_uteis_passados: dp, ref };
}

const VEND = [
  { chave: 'TG81', nome: 'Bruno', ativo: true },
  { chave: 'TG82', nome: 'Tânia', ativo: true },
  { chave: 'TG83', nome: 'Léo', ativo: true },
];
// leads_novos, contatos, com conversa, visitas validadas, fechou declarado, vendas confirmadas, perdidos, encerrados
const POR_PERIODO = {
  dia: [[3, 6, 4, 2, 1, 1, 1, 0], [2, 5, 3, 1, 1, 1, 0, 1], [1, 3, 1, 0, 0, 0, 1, 0]],
  semana: [[12, 30, 20, 9, 5, 6, 3, 1], [10, 26, 17, 7, 4, 5, 2, 1], [7, 18, 9, 4, 2, 3, 4, 2]],
  mes: [[38, 95, 61, 27, 17, 19, 9, 3], [33, 84, 55, 22, 14, 15, 8, 4], [25, 60, 31, 14, 9, 11, 12, 5]],
};
const CAMPOS = ['leads_novos', 'contatos', 'contatos_com_conversa', 'visitas_validadas', 'fechou_declarado', 'vendas_confirmadas', 'perdidos', 'encerrados'];
const FIXOS = [
  { carteira_ativa: 24, vence_em_3_dias: 1, sem_contato_5_dias: 2, conflitos: 0, retornos_hoje: 4, retornos_atrasados: 0, vendas_semana: 6, min_sync: 5 },
  { carteira_ativa: 21, vence_em_3_dias: 1, sem_contato_5_dias: 3, conflitos: 0, retornos_hoje: 3, retornos_atrasados: 0, vendas_semana: 5, min_sync: 22 },
  { carteira_ativa: 28, vence_em_3_dias: 2, sem_contato_5_dias: 5, conflitos: 1, retornos_hoje: 2, retornos_atrasados: 2, vendas_semana: 3, min_sync: 60 * 20 },
];
const VENDAS_MES = [19, 15, 11];

let estado = null;

function minAtras(min) { return isoLocal(new Date(Date.now() - min * 60000)); }
// Volta d dias ÚTEIS (sem sábado/domingo: não há expediente); d negativo = dias úteis à frente.
function diasAtras(d, h = 10, m = 0) {
  const x = new Date(); const passo = d >= 0 ? -1 : 1; let falta = Math.abs(d);
  while (falta > 0) { x.setDate(x.getDate() + passo); if (util(x)) falta--; }
  x.setHours(h, m, 0, 0); return isoLocal(x);
}

function criar() {
  const nomes = ['Maria L.', 'Carlos P.', 'Ana R.', 'Marcos C.', 'Rita S.', 'Paulo N.', 'Joana F.', 'Sérgio T.', 'Vera N.', 'Diego M.', 'Edna K.', 'Wagner B.', 'Lúcia B.', 'Hélio G.'];
  const bairros = ['Jardim Ângela', 'Capão Redondo', 'Piraporinha', 'Jardim São Luís', 'Parque Santo Antônio', 'Jardim Herculano'];
  const temps = ['quente', 'morno', 'frio'];
  // status por lead (14): 9 ativos + 1 conflito + 2 fechou + 1 venda confirmada + 1 perdido
  const status = ['ativo', 'ativo', 'ativo', 'ativo', 'conflito', 'ativo', 'fechou', 'ativo', 'ativo', 'fechou', 'venda_confirmada', 'ativo', 'perdido', 'ativo'];
  const leads = nomes.map((nome, i) => {
    const v = VEND[i % 3].chave;
    const dias = [2, 6, 9, 3, 8, 5, 10, 7, 4, 10, 10, 9, 0, 1][i];
    const st = status[i];
    const l = {
      lead_id: `demo-lider-${i + 1}`, vendedor: st === 'conflito' ? 'TG83' : v, nome, telefone: `119000001${p2(i + 1)}`,
      bairro: bairros[i % bairros.length], endereco: i % 2 ? `Rua das Flores, ${100 + i * 7}` : '',
      canal: i === 3 ? 'Externo (ponto fixo)' : 'Externo (rua)', temperatura: temps[i % 3], status: st,
      desfecho: st === 'perdido' ? 'perdido' : st === 'fechou' || st === 'venda_confirmada' ? 'fechou' : '',
      motivo_perda: st === 'perdido' ? 'Vai ver com o cônjuge/terceiro' : '', motivo_texto: '',
      autorizou_contato: i % 4 !== 3, voltar_em: i < 3 ? diasAtras(-1, 10 + i) : null, voltar_tipo: i < 3 ? 'visita' : null,
      criado_em: diasAtras(12 - (i % 6), 9, 30), ultimo_contato_em: diasAtras(10 - dias, 15, 20),
      vence_em: dataTxt(somarDiasUteis(new Date(), dias)), dias_para_vencer: dias, dias_sem_contato: 10 - dias,
      dependentes: i % 3, necessidade: i % 2 ? 'dentista para os filhos' : '',
      cpf: i % 3 === 0 || st === 'fechou' || st === 'venda_confirmada' ? cpfFicticio(100200300 + i * 1111) : '',
      venda_data_ctn: st === 'venda_confirmada' ? diasAtras(1).slice(0, 10) : '', matricula: st === 'venda_confirmada' ? '900123' : '',
      historico: [
        { em: diasAtras(10 - dias, 15, 20), tipo: 'contato', texto: 'Visita: falou com o cliente' },
        { em: diasAtras(12 - (i % 6), 9, 30), tipo: 'lead_novo', texto: 'Lead anotado na porta' },
      ],
    };
    if (st === 'conflito') l.historico.unshift({ em: diasAtras(1, 11, 5), tipo: 'conflito', texto: 'Mesmo telefone anotado por Tânia (TG82)' });
    return l;
  });
  const alertas = [
    { alerta_id: 'demo-a1', criado_em: diasAtras(1, 11, 5), tipo: 'Mesmo telefone, 2 vendedores', gravidade: 'alta', vendedor: 'TG83', lead_id: 'demo-lider-5', texto: 'Rita S.: Léo e Tânia anotaram o mesmo telefone.', status: 'aberto' },
    { alerta_id: 'demo-a2', criado_em: diasAtras(0, 8, 12), tipo: 'Aparelho diferente', gravidade: 'alta', vendedor: 'TG81', lead_id: '', texto: 'Bruno tentou entrar por outro celular.', status: 'aberto' },
    { alerta_id: 'demo-a3', criado_em: diasAtras(0, 9, 0), tipo: 'Visita marcada sem ir', gravidade: 'media', vendedor: 'TG83', lead_id: 'demo-lider-9', texto: 'Léo: visita de ontem 15:00 sem chegada nem contato.', status: 'aberto' },
    { alerta_id: 'demo-a4', criado_em: diasAtras(0, 7, 0), tipo: 'Lead sem contato há 8 dias', gravidade: 'media', vendedor: 'TG82', lead_id: 'demo-lider-8', texto: 'Sérgio T. está há 8 dias úteis sem contato válido.', status: 'aberto' },
    { alerta_id: 'demo-a5', criado_em: diasAtras(3, 14, 40), tipo: 'Check-in fora do endereço', gravidade: 'media', vendedor: 'TG81', lead_id: 'demo-lider-4', texto: 'Cheguei a 420 m do endereço marcado.', status: 'resolvido', resolvido_em: diasAtras(2, 9, 10), resolvido_por: 'L90', nota: 'Endereço estava errado; corrigido.' },
    { alerta_id: 'demo-a6', criado_em: diasAtras(4, 7, 0), tipo: 'Carteira acima do teto', gravidade: 'media', vendedor: 'TG83', lead_id: '', texto: 'Léo passou de 30 leads ativos.', status: 'resolvido', resolvido_em: diasAtras(3, 16, 0), resolvido_por: 'L90', nota: 'Transferidos 3 leads para a Tânia.' },
  ];
  return { leads, alertas };
}

function painel(periodo = 'dia', data) {
  const per = periodoDe(periodo, data);
  const linhas = POR_PERIODO[periodo] || POR_PERIODO.dia;
  const vendedores = VEND.map((v, i) => {
    const o = { chave: v.chave, nome: v.nome, ativo: v.ativo };
    CAMPOS.forEach((c, j) => { o[c] = linhas[i][j]; });
    const f = FIXOS[i];
    Object.assign(o, {
      carteira_ativa: f.carteira_ativa, teto: 30, vence_em_3_dias: f.vence_em_3_dias, sem_contato_5_dias: f.sem_contato_5_dias,
      conflitos: f.conflitos, retornos_hoje: f.retornos_hoje, retornos_atrasados: f.retornos_atrasados,
      ultimo_sync_em: minAtras(f.min_sync), meta_semana: 10, vendas_semana: f.vendas_semana, faltam_semana: Math.max(0, 10 - f.vendas_semana),
    });
    return o;
  });
  const equipe = {};
  for (const c of [...CAMPOS, 'carteira_ativa', 'teto', 'vence_em_3_dias', 'sem_contato_5_dias', 'conflitos', 'retornos_hoje', 'retornos_atrasados', 'meta_semana', 'vendas_semana', 'faltam_semana']) {
    equipe[c] = vendedores.reduce((s, v) => s + v[c], 0);
  }
  const base = equipe.vendas_confirmadas + equipe.perdidos;
  equipe.conversao = base ? equipe.vendas_confirmadas / base : null;
  const mes = periodoDe('mes', data);
  equipe.vendas_mes = VENDAS_MES.reduce((a, b) => a + b, 0);
  equipe.projecao_mes = mes.dias_uteis_passados ? Math.round((equipe.vendas_mes / mes.dias_uteis_passados) * mes.dias_uteis) : null;
  equipe.meta_mes = Math.round(equipe.meta_semana * (mes.dias_uteis / 5));
  const { ref, ...periodoOut } = per;
  return {
    ok: true, periodo: periodoOut, equipe, vendedores,
    alertas_abertos: estado.alertas.filter((a) => a.status === 'aberto').length, servidor_em: isoLocal(),
    _mes: { dias_uteis: mes.dias_uteis, dias_uteis_passados: mes.dias_uteis_passados },
  };
}

const copia = (x) => JSON.parse(JSON.stringify(x));
const erro = (codigo, mensagem) => ({ ok: false, erro: { codigo, mensagem } });

/** Responde como o servidor responderia (contrato 9.3), só em memória. */
export async function responderDemo(acao, d = {}) {
  if (!estado) estado = criar();
  await new Promise((r) => setTimeout(r, 60));
  const lead = estado.leads.find((l) => l.lead_id === d.lead_id);
  switch (acao) {
    case 'lider_login': return erro('demo', 'Modo demonstração: não entra no servidor.');
    case 'lider_painel': return painel(d.periodo, d.data);
    case 'lider_leads': {
      const q = String(d.busca || '').toLowerCase().trim();
      const qd = q.replace(/\D/g, '');
      const lista = estado.leads.filter((l) => (!d.vendedor || l.vendedor === d.vendedor)
        && (!d.status || l.status === d.status)
        && (!q || l.nome.toLowerCase().includes(q) || l.bairro.toLowerCase().includes(q) || (qd.length >= 3 && l.telefone.includes(qd))));
      return { ok: true, leads: copia(lista), servidor_em: isoLocal() };
    }
    case 'lider_alertas': {
      const st = d.status || 'aberto';
      return { ok: true, alertas: copia(estado.alertas.filter((a) => st === 'todos' || a.status === st)) };
    }
    case 'lider_resolver_alerta': {
      const a = estado.alertas.find((x) => x.alerta_id === d.alerta_id);
      if (!a) return erro('nao_existe', 'Alerta não encontrado.');
      Object.assign(a, { status: 'resolvido', resolvido_em: isoLocal(), resolvido_por: 'L90', nota: d.nota || '' });
      return { ok: true };
    }
    case 'lider_confirmar_venda':
      if (!lead) return erro('lead_nao_existe', 'Lead não encontrado.');
      if (!['fechou', 'ativo'].includes(lead.status)) return erro('status_invalido', 'Só dá para confirmar lead ativo ou "fechou".');
      Object.assign(lead, { status: 'venda_confirmada', venda_data_ctn: d.data_ctn, matricula: d.matricula });
      lead.historico.unshift({ em: isoLocal(), tipo: 'venda_confirmada', texto: `Venda confirmada no CTN (${d.data_ctn}) por L90` });
      return { ok: true };
    case 'lider_transferir':
      if (!lead) return erro('lead_nao_existe', 'Lead não encontrado.');
      lead.historico.unshift({ em: isoLocal(), tipo: 'transferido', texto: `Transferido de ${lead.vendedor} para ${d.para} por L90` });
      Object.assign(lead, { vendedor: d.para, dias_para_vencer: 10, dias_sem_contato: 0 });
      return { ok: true };
    case 'lider_resolver_conflito':
      if (!lead || lead.status !== 'conflito') return erro('status_invalido', 'Este lead não está em conflito.');
      if (d.encerrar) { lead.status = 'encerrado'; lead.historico.unshift({ em: isoLocal(), tipo: 'conflito', texto: 'Conflito: lead encerrado por L90' }); }
      else { Object.assign(lead, { status: 'ativo', vendedor: d.fica_com, dias_para_vencer: 10 }); lead.historico.unshift({ em: isoLocal(), tipo: 'conflito', texto: `Conflito resolvido: fica com ${d.fica_com}` }); }
      estado.alertas.filter((a) => a.lead_id === lead.lead_id && a.status === 'aberto').forEach((a) => Object.assign(a, { status: 'resolvido', resolvido_em: isoLocal(), resolvido_por: 'L90' }));
      return { ok: true };
    case 'lider_definir_senha':
    case 'lider_liberar_aparelho':
      return VEND.some((v) => v.chave === d.vendedor) ? { ok: true } : erro('negado', 'Vendedor fora da sua unidade.');
    default: return erro('acao_desconhecida', acao);
  }
}

export const sessaoLiderDemo = () => ({ token: 'demo', expira_em: null, lider: { chave: 'L90', nome: 'Líder Demonstração', unidade: "M'Boi Mirim" } });
