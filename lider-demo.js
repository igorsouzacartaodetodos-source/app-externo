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

// v0.6 (14.5, 14.7): meta mensal e link oficial fictício (exemplo.com.br); o Léo ainda sem link (mostra o aviso).
const VEND = [
  { chave: 'TG81', nome: 'Bruno', ativo: true, meta_mes: 30, link_cadastro: 'https://exemplo.com.br/cadastro?idpv=000081' },
  { chave: 'TG82', nome: 'Tânia', ativo: true, meta_mes: 30, link_cadastro: 'https://exemplo.com.br/cadastro?idpv=000082' },
  { chave: 'TG83', nome: 'Léo', ativo: true, meta_mes: 30, link_cadastro: '' },
  { chave: 'L90', nome: 'Líder Demonstração (líder)', ativo: true, e_lider: true, meta_mes: 0, link_cadastro: 'https://exemplo.com.br/cadastro?idpv=000090' }, // 13.3: líder que vende, sem meta
];
// leads_novos, contatos, com conversa, visitas conferidas, vendas lançadas, vendas confirmadas, perdidos, encerrados
const POR_PERIODO = {
  dia: [[3, 6, 4, 2, 1, 1, 1, 0], [2, 5, 3, 1, 1, 1, 0, 1], [1, 3, 1, 0, 0, 0, 1, 0], [0, 1, 1, 0, 1, 0, 0, 0]],
  semana: [[12, 30, 20, 9, 5, 6, 3, 1], [10, 26, 17, 7, 4, 5, 2, 1], [7, 18, 9, 4, 2, 3, 4, 2], [1, 3, 2, 1, 1, 1, 0, 0]],
  mes: [[38, 95, 61, 27, 17, 19, 9, 3], [33, 84, 55, 22, 14, 15, 8, 4], [25, 60, 31, 14, 9, 11, 12, 5], [3, 8, 5, 2, 2, 2, 1, 0]],
};
const CAMPOS = ['leads_novos', 'contatos', 'contatos_com_conversa', 'visitas_validadas', 'vendas_lancadas', 'vendas_confirmadas', 'perdidos', 'encerrados'];
const FIXOS = [
  { carteira_ativa: 24, vence_em_3_dias: 1, sem_contato_5_dias: 2, conflitos: 0, retornos_hoje: 4, retornos_atrasados: 0, vendas_semana: 6, min_sync: 5, meta: 10 },
  { carteira_ativa: 21, vence_em_3_dias: 1, sem_contato_5_dias: 3, conflitos: 0, retornos_hoje: 3, retornos_atrasados: 0, vendas_semana: 5, min_sync: 22, meta: 10 },
  { carteira_ativa: 28, vence_em_3_dias: 2, sem_contato_5_dias: 5, conflitos: 1, retornos_hoje: 2, retornos_atrasados: 2, vendas_semana: 3, min_sync: 60 * 20, meta: 10 },
  { carteira_ativa: 4, vence_em_3_dias: 0, sem_contato_5_dias: 0, conflitos: 0, retornos_hoje: 1, retornos_atrasados: 0, vendas_semana: 1, min_sync: 40, meta: 0 },
];
const VENDAS_MES = [19, 15, 11, 2];
// 18.2: vendas do mês com documentação pendente (por vendedor; equipe = soma)
const DOC_PENDENTE_MES = [3, 1, 2, 0];
const DOC_K = ['comprovante', 'documento', 'kyc', 'formulario'];
// 14.7: das vendas confirmadas do mês, quantas são migração (já estão dentro de VENDAS_MES); 14.6: indicações.
const MIGRACOES_MES = [2, 1, 1, 0];
const INDICACOES_MES = [4, 2, 1, 0];
// v0.8 (16.4): pedidos de consulta do mês e quantos viraram consulta marcada (marcadas ⊂ pedidas; nunca somadas às vendas)
const CONSULTAS_PEDIDAS_MES = [5, 3, 2, 0];
const CONSULTAS_MARCADAS_MES = [3, 1, 1, 0];
const VENDAS_INDICACAO_MES = [1, 1, 0, 0];
// v0.7 (15.2): visitas de relacionamento a filiados em atraso no mês (e, dentro delas, as regularizadas na hora)
// 15.8: por resultado (as partes somam o total de cada um: 5, 3, 1, 0 = 9); BI e ZTALK separados
const REG_RES_MES = [
  { pagou_pix: 2, pagou_site: 1, chamou_adimplencia: 1, vai_regularizar: 1 },
  { pagou_pix: 1, chamou_adimplencia: 1, titular_ausente: 1 },
  { recusou: 1 },
  {},
];
const REG_BI_MES = [2, 1, 0, 0]; // pagamentos confirmados na leitura do BI (nunca somados às vendas)
const REG_ZTALK_MES = [1, 0, 0, 0]; // chamadas à Adimplência confirmadas na ZTALK
/** 15.9: as 8 chaves sempre presentes (zero quando não houve). */
const CHAVES_REG = ['regularizou_na_hora', 'vai_regularizar', 'titular_ausente', 'recusou', 'ja_em_dia', 'pagou_pix', 'pagou_site', 'chamou_adimplencia'];
const porResultado = (o) => Object.fromEntries(CHAVES_REG.map((k) => [k, o[k] || 0]));
const NOME_RES = { regularizou_na_hora: 'Regularizou na hora', vai_regularizar: 'Vai regularizar depois', titular_ausente: 'Titular ausente', recusou: 'Recusou', ja_em_dia: 'Informou que já está em dia', pagou_pix: 'Pagou na hora pelo PIX', pagou_site: 'Pagou no site oficial', chamou_adimplencia: 'Chamou a Adimplência no WhatsApp' };
const somaObj = (o) => Object.values(o).reduce((a, b) => a + b, 0);
const REGULARIZACOES_MES = REG_RES_MES.map(somaObj);
const REGULARIZACOES_NA_HORA_MES = REG_RES_MES.map((o) => (o.pagou_pix || 0) + (o.pagou_site || 0));
/** 15.8: lista do mês (uma linha por regularização), coerente com as contagens acima. */
function listaRegDemo(mesTxt) {
  const nomes = ['Maria S. Santos', 'Jorge N. Moreira', 'Ana P. Lima', 'Carlos R. Souza', 'Rita M. Alves', 'Paulo T. Rocha', 'Sônia L. Prado', 'Edson F. Dias', 'Vera C. Nunes'];
  const lista = []; let k = 0;
  REG_RES_MES.forEach((o, i) => {
    let bi = REG_BI_MES[i]; let zt = REG_ZTALK_MES[i];
    for (const [res, n] of Object.entries(o)) for (let j = 0; j < n; j++, k++) {
      const dia = String(Math.min(16, 2 + k * 2)).padStart(2, '0');
      const pago = (res === 'pagou_pix' || res === 'pagou_site') && bi > 0 ? (bi--, true) : res === 'pagou_pix' || res === 'pagou_site' ? null : false;
      lista.push({
        evento_id: `demo-reg-${k}`, em: `${mesTxt}-${dia}T${String(9 + (k % 7)).padStart(2, '0')}:20:00`, vendedor: VEND[i].chave, vendedor_nome: VEND[i].nome,
        matricula: `SP${String(900 + k * 37).padStart(9, '0')}`, nome: nomes[k % nomes.length], resultado: res, resultado_nome: NOME_RES[res],
        canal: { pagou_pix: 'pix', pagou_site: 'site', chamou_adimplencia: 'whatsapp' }[res] || (res === 'vai_regularizar' ? 'site' : ''),
        comprovante_id: res === 'pagou_pix' || res === 'pagou_site' ? `demo-comp-${k}` : '', comprovante_completo: true,
        ztalk_confirmado: res === 'chamou_adimplencia' ? (zt > 0 ? (zt--, true) : false) : null,
        pagamento_confirmado: pago, pagamento_em: pago ? `${mesTxt}-${String(Math.min(17, Number(dia) + 1)).padStart(2, '0')}` : '',
      });
    }
  });
  return lista;
}
/** Imagem neutra no lugar do comprovante (não imita comprovante de banco). */
function comprovanteDemo() {
  if (typeof document !== 'undefined' && document.createElement) {
    const cv = document.createElement('canvas'); cv.width = 480; cv.height = 640;
    const c = cv.getContext && cv.getContext('2d');
    if (c) {
      c.fillStyle = '#E9EEE6'; c.fillRect(0, 0, 480, 640); c.fillStyle = '#9FB3A6'; c.textAlign = 'center';
      c.font = '600 28px system-ui, sans-serif'; c.fillText('Imagem de demonstração', 240, 310); c.font = '22px system-ui, sans-serif'; c.fillText('(foto do comprovante)', 240, 350);
      const u = cv.toDataURL('image/png'); return { mime: 'image/png', dados: u.slice(u.indexOf(',') + 1) };
    }
  }
  return { mime: 'image/png', dados: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=' };
}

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
  // status por lead (14): 9 ativos + 1 conflito + 2 venda lançada + 1 venda confirmada + 1 perdido
  const status = ['ativo', 'ativo', 'ativo', 'ativo', 'conflito', 'ativo', 'venda', 'ativo', 'ativo', 'venda', 'venda_confirmada', 'ativo', 'perdido', 'ativo'];
  const leads = nomes.map((nome, i) => {
    const v = VEND[i % 3].chave;
    const dias = [2, 6, 9, 3, 8, 5, 10, 7, 4, 10, 10, 9, 0, 1][i];
    const st = status[i];
    const l = {
      lead_id: `demo-lider-${i + 1}`, vendedor: st === 'conflito' ? 'TG83' : v, nome, telefone: `119000001${p2(i + 1)}`,
      bairro: bairros[i % bairros.length], endereco: i % 2 ? `Rua das Flores, ${100 + i * 7}` : '',
      canal: i === 3 ? 'Externo (ponto fixo)' : 'Externo (rua)', temperatura: temps[i % 3], status: st,
      desfecho: st === 'perdido' ? 'perdido' : st === 'venda' || st === 'venda_confirmada' ? 'venda' : '',
      motivo_perda: st === 'perdido' ? 'Vai ver com o cônjuge/terceiro' : '', motivo_texto: '',
      autorizou_contato: i % 4 !== 3, voltar_em: i < 3 ? diasAtras(-1, 10 + i) : null, voltar_tipo: i < 3 ? 'visita' : null,
      criado_em: diasAtras(12 - (i % 6), 9, 30), ultimo_contato_em: diasAtras(10 - dias, 15, 20),
      vence_em: dataTxt(somarDiasUteis(new Date(), dias)), dias_para_vencer: dias, dias_sem_contato: 10 - dias,
      dependentes: i % 3, necessidade: i % 2 ? 'dentista para os filhos' : '',
      cpf: i % 3 === 0 || st === 'venda' || st === 'venda_confirmada' ? cpfFicticio(100200300 + i * 1111) : '',
      venda_data_ctn: st === 'venda_confirmada' ? diasAtras(1).slice(0, 10) : '', matricula: st === 'venda_confirmada' ? '900123' : st === 'venda' ? `9004${p2(i)}` : '',
      venda_em: st === 'venda' ? diasAtras(0, 9 + (i % 5), 40) : '',
      historico: [
        { em: diasAtras(10 - dias, 15, 20), tipo: 'contato', texto: 'Visita: falou com o cliente' },
        { em: diasAtras(12 - (i % 6), 9, 30), tipo: 'lead_novo', texto: 'Lead registrado na visita' },
      ],
    };
    // 18.2: documentação da venda (4 marcadores); Joana com 2 de 4, Diego com nada, Edna completa
    const docs = { 6: [true, true, false, false], 9: [false, false, false, false], 10: [true, true, true, true] }[i] || [false, false, false, false];
    DOC_K.forEach((k, j) => { l[`doc_${k}`] = docs[j]; });
    l.doc_em = docs.some(Boolean) ? diasAtras(0, 9, 15) : '';
    l.tem_venda = st === 'venda' || st === 'venda_confirmada';
    l.doc_pendente = l.tem_venda && docs.some((x) => !x);
    if (i === 9) l.tipo_venda = 'migracao';
    if (i === 6) l.origem = 'porta';
    if (st === 'conflito') l.historico.unshift({ em: diasAtras(1, 11, 5), tipo: 'conflito', texto: 'Mesmo telefone registrado por Tânia (TG82)' });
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
  // 14.7: uma falta já lançada (Tânia, 4 dias úteis atrás)
  const faltas = [{ vendedor: 'TG82', data: diasAtras(4).slice(0, 10), obs: 'Consulta médica', lider: 'L90', em: diasAtras(4, 8, 5) }];
  return { leads, alertas, faltas };
}

// ---------- 14.7 Painel do mês ----------
const r1 = (x) => Math.round(x * 10) / 10;
function diasUteisDoMes(mes) {
  const [a, m] = mes.inicio.split('-').map(Number);
  const out = [];
  for (const x = new Date(a, m - 1, 1); x.getMonth() === m - 1; x.setDate(x.getDate() + 1)) if (util(x)) out.push(dataTxt(x));
  return out;
}
/** Campos do mês por vendedor (contrato 14.7). As somas da equipe fecham com os vendedores. */
function camposMes(vendedores, data) {
  const mes = periodoDe('mes', data);
  const du = mes.dias_uteis; const dp = mes.dias_uteis_passados;
  // como o servidor: os dias úteis que ainda dá para vender contam hoje (se a consulta é de hoje e hoje é dia útil)
  const hojeConta = data === dataTxt(new Date()) && util(mes.ref) && dp > 0 ? 1 : 0;
  const rest = Math.max(0, du - dp + hojeConta);
  mes.dias_uteis_restantes = rest;
  const dias = diasUteisDoMes(mes);
  const passados = dias.slice(0, dp);
  const producao = dias.slice(0, dp).map((d) => ({ data: d, total: 0, por_vendedor: {} }));
  vendedores.forEach((o, i) => {
    const v = VEND[i];
    const faltasV = estado.faltas.filter((f) => f.vendedor === v.chave && f.data >= mes.inicio && f.data <= mes.fim);
    const diasFalta = new Set(faltasV.map((f) => f.data));
    const vendas = VENDAS_MES[i];
    const meta = num0(v.meta_mes);
    const trab = Math.max(0, passados.filter((d) => !diasFalta.has(d)).length);
    const ref = du ? r1((meta * dp) / du) : 0;
    const faltam = Math.max(0, meta - vendas);
    const media = trab ? vendas / trab : 0;
    Object.assign(o, {
      meta_mes: meta, vendas_mes: vendas, atingimento: meta ? r1((vendas / meta) * 100) : null, referencia_ate_hoje: meta ? ref : null,
      situacao: meta ? (vendas >= ref ? 'acima' : vendas >= 0.85 * ref ? 'no_ritmo' : 'abaixo') : null,
      faltam, ritmo_necessario: !meta ? null : !faltam ? 0 : rest > 0 ? r1(faltam / rest) : null, media_dia: r1(media), dias_trabalhados: trab,
      faltas: faltasV.length, projecao: Math.round(media * Math.max(0, du - faltasV.length)),
      lancadas_aguardando_ctn: estado.leads.filter((l) => l.status === 'venda' && l.vendedor === v.chave).length,
      migracoes: MIGRACOES_MES[i], indicacoes: INDICACOES_MES[i], vendas_de_indicacao: VENDAS_INDICACAO_MES[i],
      regularizacoes: REGULARIZACOES_MES[i], regularizacoes_na_hora: REGULARIZACOES_NA_HORA_MES[i],
      regularizacoes_por_resultado: porResultado(REG_RES_MES[i]), pagamentos_confirmados: REG_BI_MES[i], ztalk_confirmados: REG_ZTALK_MES[i],
      consultas_pedidas: CONSULTAS_PEDIDAS_MES[i], consultas_marcadas: CONSULTAS_MARCADAS_MES[i],
    });
    // produção diária: as vendas do vendedor espalhadas nos dias trabalhados (soma = vendas do mês)
    const diasV = producao.filter((p) => !diasFalta.has(p.data));
    for (let k = 0; k < vendas && diasV.length; k++) {
      const p = diasV[(k * 7 + i * 3) % diasV.length];
      p.por_vendedor[v.chave] = (p.por_vendedor[v.chave] || 0) + 1; p.total++;
    }
  });
  const ranking = vendedores.map((o, i) => ({ chave: o.chave, nome: o.nome, vendas: o.vendas_mes, migracoes: o.migracoes, i }))
    .sort((a, b) => b.vendas - a.vendas || a.i - b.i).map(({ i, ...x }, k) => ({ pos: k + 1, ...x }));
  return { mes, producao, ranking };
}
const num0 = (v) => Number(v) || 0;

function painel(periodo = 'dia', data) {
  const per = periodoDe(periodo, data);
  const linhas = POR_PERIODO[periodo] || POR_PERIODO.dia;
  const vendedores = VEND.map((v, i) => {
    const o = { chave: v.chave, nome: v.nome, ativo: v.ativo, e_lider: !!v.e_lider };
    CAMPOS.forEach((c, j) => { o[c] = linhas[i][j]; });
    const f = FIXOS[i];
    Object.assign(o, {
      carteira_ativa: f.carteira_ativa, teto: 30, vence_em_3_dias: f.vence_em_3_dias, sem_contato_5_dias: f.sem_contato_5_dias,
      conflitos: f.conflitos, retornos_hoje: f.retornos_hoje, retornos_atrasados: f.retornos_atrasados,
      ultimo_sync_em: minAtras(f.min_sync), meta_semana: f.meta, vendas_semana: f.vendas_semana, faltam_semana: Math.max(0, f.meta - f.vendas_semana),
    });
    o.fechou_declarado = o.vendas_lancadas; // nome antigo, mesmo número
    o.meta_mes = v.meta_mes; o.link_cadastro = v.link_cadastro;
    o.vendas_doc_pendente = DOC_PENDENTE_MES[i]; // 18.2: pelo mês da data, em qualquer período
    return o;
  });
  const m6 = periodo === 'mes' ? camposMes(vendedores, data) : null;
  const equipe = {};
  for (const c of [...CAMPOS, 'fechou_declarado', 'carteira_ativa', 'teto', 'vence_em_3_dias', 'sem_contato_5_dias', 'conflitos', 'retornos_hoje', 'retornos_atrasados', 'meta_semana', 'vendas_semana', 'faltam_semana']) {
    equipe[c] = vendedores.reduce((s, v) => s + v[c], 0);
  }
  const base = equipe.vendas_confirmadas + equipe.perdidos;
  equipe.conversao = base ? equipe.vendas_confirmadas / base : null;
  const mes = periodoDe('mes', data);
  equipe.vendas_mes = VENDAS_MES.reduce((a, b) => a + b, 0);
  equipe.projecao_mes = mes.dias_uteis_passados ? Math.round((equipe.vendas_mes / mes.dias_uteis_passados) * mes.dias_uteis) : null;
  equipe.meta_mes = VEND.reduce((s, v) => s + num0(v.meta_mes), 0); // 14.7: soma das metas mensais
  equipe.vendas_doc_pendente = vendedores.reduce((s, v) => s + num0(v.vendas_doc_pendente), 0); // 18.2
  if (m6) {
    for (const c of ['vendas_mes', 'faltam', 'dias_trabalhados', 'faltas', 'projecao', 'lancadas_aguardando_ctn', 'migracoes', 'indicacoes', 'vendas_de_indicacao', 'regularizacoes', 'regularizacoes_na_hora', 'pagamentos_confirmados', 'ztalk_confirmados', 'consultas_pedidas', 'consultas_marcadas']) equipe[c] = vendedores.reduce((s, v) => s + num0(v[c]), 0);
    equipe.regularizacoes_por_resultado = {};
    for (const v of vendedores) for (const [k, n] of Object.entries(v.regularizacoes_por_resultado || {})) equipe.regularizacoes_por_resultado[k] = (equipe.regularizacoes_por_resultado[k] || 0) + n;
    const du = mes.dias_uteis; const dp = mes.dias_uteis_passados;
    const ref = du ? r1((equipe.meta_mes * dp) / du) : 0;
    Object.assign(equipe, {
      atingimento: equipe.meta_mes ? r1((equipe.vendas_mes / equipe.meta_mes) * 100) : null, referencia_ate_hoje: ref,
      situacao: equipe.vendas_mes >= ref ? 'acima' : equipe.vendas_mes >= 0.85 * ref ? 'no_ritmo' : 'abaixo',
      faltam: Math.max(0, equipe.meta_mes - equipe.vendas_mes), media_dia: equipe.dias_trabalhados ? r1(equipe.vendas_mes / equipe.dias_trabalhados) : 0,
    });
    const rest = m6.mes.dias_uteis_restantes;
    equipe.ritmo_necessario = !equipe.faltam ? 0 : rest > 0 ? r1(equipe.faltam / rest) : null;
  }
  const { ref, ...periodoOut } = per;
  return {
    ok: true, periodo: periodoOut, equipe, vendedores,
    ...(m6 ? { ranking: m6.ranking, producao_diaria: m6.producao, mes: { inicio: m6.mes.inicio, fim: m6.mes.fim, dias_uteis: m6.mes.dias_uteis, dias_uteis_passados: m6.mes.dias_uteis_passados, dias_uteis_restantes: m6.mes.dias_uteis_restantes }, ruas: { em_andamento: 7, concluidas_mes: 3, alvos_batidos_mes: 48, portas_batidas_mes: 112 } } : {}),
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
      const stF = d.status === 'fechou' ? 'venda' : d.status;
      const lista = estado.leads.filter((l) => (!d.vendedor || l.vendedor === d.vendedor)
        && (!stF || l.status === stF)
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
    case 'lider_mapa': return mapaDemo(d.data);
    case 'gestao_config_parada': return configParadaDemo(d);
    case 'lider_confirmar_venda':
      if (!lead) return erro('lead_nao_existe', 'Lead não encontrado.');
      if (!['venda', 'ativo'].includes(lead.status)) return erro('status_invalido', 'Só é possível confirmar lead ativo ou com venda lançada.');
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
    case 'lider_venda_docs': { // 18.2
      if (!lead) return erro('lead_nao_existe', 'Lead não encontrado.');
      if (!['venda', 'venda_confirmada'].includes(lead.status)) return erro('sem_venda', 'Este cliente não tem venda lançada.');
      if (DOC_K.some((k) => typeof d[k] !== 'boolean')) return erro('dados_invalidos', 'Informe os 4 itens da documentação.');
      DOC_K.forEach((k) => { lead[`doc_${k}`] = d[k]; });
      lead.doc_em = d.em || isoLocal(); lead.doc_pendente = DOC_K.some((k) => !d[k]);
      lead.historico.unshift({ em: lead.doc_em, tipo: 'venda_docs', texto: `Documentação da venda: ${DOC_K.filter((k) => d[k]).length} de 4 (líder)` });
      const out = { lead_id: lead.lead_id, doc_em: lead.doc_em, tem_venda: true, doc_pendente: lead.doc_pendente };
      DOC_K.forEach((k) => { out[`doc_${k}`] = lead[`doc_${k}`]; });
      return { ok: true, resultado: { evento_id: d.evento_id, status: 'aceito', lead_id: lead.lead_id }, lead: out };
    }
    case 'lider_recusar_venda':
      if (!lead) return erro('lead_nao_existe', 'Lead não encontrado.');
      if (lead.status === 'venda_confirmada') return erro('status_invalido', 'Venda já confirmada no CTN não pode ser recusada.');
      if (lead.status !== 'venda') return erro('status_invalido', 'Só é possível recusar venda lançada.');
      if (!String(d.motivo || '').trim()) return erro('motivo_obrigatorio', 'Informe o motivo.');
      Object.assign(lead, { status: 'ativo', desfecho: '', venda_em: '', matricula: '' });
      lead.historico.unshift({ em: isoLocal(), tipo: 'venda_recusada', texto: `Venda recusada pelo líder: ${String(d.motivo).trim()}` });
      return { ok: true };
    case 'lider_falta': {
      if (!VEND.some((v) => v.chave === d.vendedor)) return erro('negado', 'Vendedor fora da sua unidade.');
      const [a, m, dd] = String(d.data || '').split('-').map(Number);
      const dia = new Date(a, (m || 1) - 1, dd || 1);
      if (!/^\d{4}-\d\d-\d\d$/.test(String(d.data || '')) || !util(dia)) return { ok: false, recusado: true, erro: { codigo: 'recusado', mensagem: 'Dia sem expediente (sábado, domingo ou feriado).' } };
      estado.faltas = estado.faltas.filter((f) => !(f.vendedor === d.vendedor && f.data === d.data));
      if (d.falta) estado.faltas.push({ vendedor: d.vendedor, data: d.data, obs: d.obs || '', lider: 'L90', em: isoLocal() });
      return { ok: true };
    }
    case 'lider_vendedor_ajustar': {
      const v = VEND.find((x) => x.chave === d.vendedor);
      if (!v) return erro('negado', 'Vendedor fora da sua unidade.');
      if (d.meta_mes != null) v.meta_mes = Number(d.meta_mes) || 0;
      if (d.ativo != null) v.ativo = !!d.ativo;
      if (d.link_cadastro != null) v.link_cadastro = String(d.link_cadastro);
      return { ok: true };
    }
    case 'lider_regularizacoes': { // 15.8
      const m = /^\d{4}-\d{2}$/.test(String(d.mes || '')) ? d.mes : dataTxt(new Date()).slice(0, 7);
      return { ok: true, mes: m, regularizacoes: listaRegDemo(m) };
    }
    case 'lider_comprovante': {
      // 15.9: {ok, comprovante_id, completo, mime, dados, total, recebidas, evento_id, vendedor, unidade, completo_em, regularizacao}
      const x = listaRegDemo(dataTxt(new Date()).slice(0, 7)).find((i) => i.comprovante_id === d.comprovante_id);
      if (!x) return erro('comprovante_nao_encontrado', 'Comprovante não encontrado.');
      const img = comprovanteDemo();
      return { ok: true, comprovante_id: x.comprovante_id, completo: true, mime: img.mime, dados: img.dados, total: 1, recebidas: 1, evento_id: x.evento_id, vendedor: x.vendedor, unidade: "M'Boi Mirim", completo_em: x.em,
        regularizacao: { dia: x.em.slice(0, 10), matricula: x.matricula, resultado: x.resultado, resultado_nome: x.resultado_nome, canal: x.canal } };
    }
    case 'lider_definir_senha':
    case 'lider_liberar_aparelho':
      return VEND.some((v) => v.chave === d.vendedor) ? { ok: true } : erro('negado', 'Vendedor fora da sua unidade.');
    default: {
      // v0.6 (14.9 a 14.11): Mapeamento e Ruas do dia (dados fictícios em ruas reais, mapeamento-demo.js)
      const r = await (await import('./mapeamento-demo.js')).responderLiderMapeamento(acao, d, { unidadeLider: unidadeDemoLider(), vendedores: VEND });
      return r || erro('acao_desconhecida', acao);
    }
  }
}

// Só na demonstração: ?gestao=1 entra como gestão (unidade TODAS, com o seletor de unidade no Mapeamento).
const unidadeDemoLider = () => (typeof location !== 'undefined' && new URLSearchParams(location.search).get('gestao') === '1' ? 'TODAS' : "M'Boi Mirim");
export const sessaoLiderDemo = () => ({ token: 'demo', expira_em: null, lider: { chave: 'L90', nome: 'Líder Demonstração', unidade: unidadeDemoLider(), vende: true } });

// ---------- Mapa (lider_mapa, contrato 12.6 e 19) ----------
// Rotas FICTÍCIAS de dia inteiro, parecidas com a simulação aprovada (19): 1 ponto por minuto como o APK manda,
// a pé de esquina em esquina, paradas com e sem registro (com o "tremor" do GPS), ônibus pela avenida, bicicleta e
// celular sem sinal. "Hora da demonstração" fixa às 15:40 do dia escolhido.
// As contas fecham: rota ativa + sem sinal = expediente decorrido (08:00 → 15:40 = 460 min); motivos somam o sem sinal;
// equipe = soma dos vendedores.
function aleatorio(semente) { let x = semente; return () => { x = (x * 16807) % 2147483647; return (x - 1) / 2147483646; }; }
function distM(a, b) {
  const R = 6371000; const r = Math.PI / 180;
  const dLat = (b.lat - a.lat) * r; const dLng = (b.lng - a.lng) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
// passos: ['a', min, kmh] anda · ['p', min, registro?, jitter?] parado · ['o', min, kmh] reto pela avenida (ônibus)
// · ['s', min, motivo] sem sinal (continua andando, o celular não manda ponto). registro = [tipo, nome, extra?]
const ROTAS = [
  { chave: 'TG81', centro: [-23.7085, -46.7712], ini: 8 * 60 + 10, semente: 11, passos: [
    ['a', 35, 4], ['p', 18, ['visita', 'Maria L.']], ['a', 25, 3.6], ['p', 6], ['a', 22, 4], ['p', 16, ['lead_novo', 'Paulo N.']], ['a', 12, 4],
    ['o', 6, 22], ['s', 21, 'gps_desligado'], ['a', 30, 4], ['p', 25], ['a', 40, 3.8], ['p', 17, ['venda', 'Gustavo S.']], ['a', 20, 4],
    ['a', 16, 13], ['a', 35, 3.6], ['p', 40, ['porta', '215', 'Atendimento realizado'], 26], ['a', 20, 4], ['p', 15, ['lead_novo', 'Cida V.']], ['a', 12, 4]] },
  { chave: 'TG82', centro: [-23.6585, -46.7445], ini: 8 * 60 + 20, semente: 29, passos: [
    ['a', 40, 4], ['p', 20, ['lead_novo', 'Vera N.']], ['a', 30, 3.8], ['p', 16, ['visita', 'Carlos P.']], ['a', 45, 4], ['p', 30],
    ['a', 25, 4], ['s', 30, 'economia_bateria'], ['a', 35, 3.8], ['o', 9, 25], ['a', 30, 4], ['p', 18, ['checkin', 'Rita M.']], ['a', 34, 4]] },
  { chave: 'TG83', centro: [-23.6805, -46.7560], ini: 8 * 60 + 10, semente: 47, parou: 'servico_parado', passos: [
    ['a', 30, 4], ['p', 15, ['lead_novo', 'Gil R.']], ['a', 50, 3.8], ['p', 20], ['a', 40, 4], ['p', 25, ['visita', 'Rita S.']], ['a', 40, 4], ['a', 20, 12], ['a', 30, 4]] },
];
const EXP_INI = 8 * 60; const EXP_FIM = 18 * 60 + 30; const AGORA_DEMO = 15 * 60 + 40; const BURACO_MIN = 5;
const QUADRA = 110; // m
const TEXTO_REG = { lead_novo: (n) => `Lead cadastrado: ${n}`, visita: (n) => `Visita: ${n}`, checkin: (n) => `Check-in na visita: ${n}`, venda: (n) => `Venda lançada: ${n}`, porta: (n, r) => `Porta nº ${n}: ${r}` };

/** Gera a rota de um vendedor: pontos {min, lat, lng}, registros, buracos do meio e o fim. */
function rotaDemo(cfg) {
  const rnd = aleatorio(cfg.semente);
  const k = Math.cos(cfg.centro[0] * Math.PI / 180);
  const ll = (x, y) => ({ lat: +(cfg.centro[0] + y / 110540).toFixed(6), lng: +(cfg.centro[1] + x / (111320 * k)).toFixed(6) });
  let x = 0; let y = 0; let dir = { x: 1, y: 0 }; let alvo = { x: QUADRA, y: 0 }; let t = cfg.ini;
  const LIM = 1300;
  const pts = []; const regs = []; const buracos = [];
  const esquina = () => {
    x = Math.round(x / QUADRA) * QUADRA; y = Math.round(y / QUADRA) * QUADRA;
    const todas = [{ x: 1, y: 0 }, { x: -1, y: 0 }, { x: 0, y: 1 }, { x: 0, y: -1 }];
    const dentro = (d) => Math.abs(x + d.x * QUADRA) <= LIM && Math.abs(y + d.y * QUADRA) <= LIM;
    let op = todas.filter((d) => !(d.x === -dir.x && d.y === -dir.y)).filter(dentro);
    if (!op.length) op = todas.filter(dentro);
    dir = rnd() < 0.55 && op.some((o) => o.x === dir.x && o.y === dir.y) ? dir : op[Math.floor(rnd() * op.length)];
    alvo = { x: x + dir.x * QUADRA, y: y + dir.y * QUADRA };
  };
  const ponto = (jit = 4) => pts.push({ min: t, ...ll(x + (rnd() - 0.5) * jit * 2, y + (rnd() - 0.5) * jit * 2) });
  const andar = (min, kmh, mandar = true) => {
    for (let n = 0; n < min; n++) {
      let falta = kmh * 1000 / 60;
      while (falta > 0) {
        const d = Math.hypot(alvo.x - x, alvo.y - y);
        if (d <= falta) { falta -= d; x = alvo.x; y = alvo.y; esquina(); } else { x += (alvo.x - x) / d * falta; y += (alvo.y - y) / d * falta; falta = 0; }
      }
      t += 1; if (mandar) ponto();
    }
  };
  for (const [tipo, min, a, b] of cfg.passos) {
    if (tipo === 'a') andar(min, a);
    else if (tipo === 'o') { // ônibus: reto, sem virar, para o lado com mais espaço
      dir = Math.abs(x) > Math.abs(y) ? { x: -Math.sign(x) || 1, y: 0 } : { x: 0, y: -Math.sign(y) || 1 };
      for (let n = 0; n < min; n++) { x += dir.x * a * 1000 / 60; y += dir.y * a * 1000 / 60; x = Math.max(-LIM, Math.min(LIM, x)); y = Math.max(-LIM, Math.min(LIM, y)); t += 1; ponto(6); }
      esquina();
    } else if (tipo === 's') { const de = t; andar(min, 4, false); buracos.push({ ini: de, fim: t, motivo: a }); }
    else if (tipo === 'p') {
      const reg = a; const jit = b || 0;
      if (reg) regs.push({ min: t + 5, tipo: reg[0], nome: reg[1], texto: TEXTO_REG[reg[0]](reg[1], reg[2]), ...ll(x, y) });
      for (let n = 0; n < min; n++) {
        t += 1;
        // o GPS treme 4–20 m; com jitter, no meio da parada um salto de ~jitter m (parte a parada em duas: o app junta)
        const salto = jit && n >= Math.floor(min / 2) && n < Math.floor(min / 2) + 2 ? jit : 0;
        const ang = rnd() * 6.28; const r = 4 + rnd() * 6;
        // parado, o celular manda menos: 1 ponto a cada 2 min
        if (n % 2 === 0 || salto || n === min - 1) pts.push({ min: t, ...ll(x + Math.cos(ang) * r + salto, y + Math.sin(ang) * r) });
      }
    }
  }
  return { pts, regs, buracos, fim: t };
}

function mapaDemo(dataStr) {
  const dia = dataStr || dataTxt(new Date());
  const [a, m, d] = dia.split('-').map(Number);
  const quando = (min) => isoLocal(new Date(a, m - 1, d, Math.floor(min / 60), Math.round(min % 60), 0));
  const ehHoje = dia === dataTxt(new Date());
  const agora = ehHoje ? AGORA_DEMO : EXP_FIM;
  const gestao = unidadeDemoLider() === 'TODAS';
  const vendedores = ROTAS.map((cfg) => {
    const v = VEND.find((x) => x.chave === cfg.chave);
    const g = rotaDemo(cfg);
    const pts = g.pts.filter((p) => p.min <= agora);
    let km = 0;
    for (let i = 1; i < pts.length; i++) { const dm = distM(pts[i - 1], pts[i]); if (dm >= 20) km += dm; }
    km = Math.round(km / 10) / 100;
    const ult = pts[pts.length - 1];
    const buracos = [];
    if (cfg.ini - EXP_INI > BURACO_MIN) buracos.push({ ini: EXP_INI, fim: cfg.ini, motivo: '', aberto: false });
    g.buracos.filter((b) => b.fim <= agora).forEach((b) => buracos.push({ ...b, aberto: false }));
    if (agora - ult.min > 15) buracos.push({ ini: ult.min, fim: agora, motivo: cfg.parou || '', aberto: ehHoje });
    const porMotivo = {};
    buracos.forEach((b) => { const k = b.motivo || 'sem_motivo'; porMotivo[k] = (porMotivo[k] || 0) + (b.fim - b.ini); });
    const semSinal = buracos.reduce((s, b) => s + (b.fim - b.ini), 0);
    const decorrido = agora - EXP_INI;
    const ponto = (p) => (p ? { em: quando(p.min), lat: p.lat, lng: p.lng, precisao_m: 12 } : null);
    const regs = g.regs.filter((r) => r.min <= agora);
    const leads = regs.filter((r) => r.tipo === 'lead_novo').map((r, k) => ({ lead_id: `demo-mapa-${cfg.chave}-${k}`, nome: r.nome, em: quando(r.min), lat: r.lat, lng: r.lng, precisao_m: 10, distancia_rota_m: 14, longe_da_rota: false }));
    const registros = regs.map((r) => ({ em: quando(r.min), tipo: r.tipo, texto: r.texto }));
    // 19.2: só a gestão recebe o 2º aparelho, com aparelho_ordem 2 (o app não usa para pintar a rota principal)
    if (gestao && cfg.chave === 'TG81') registros.push({ em: quando(11 * 60), tipo: 'lead_novo', texto: 'Lead cadastrado: Teste da gestão', aparelho_ordem: 2 });
    registros.sort((p, q) => p.em.localeCompare(q.em));
    const estados = buracos.filter((b) => b.motivo).map((b) => ({ em: quando(b.ini + 1), tipo: b.motivo, detalhe: '' }));
    return {
      chave: v.chave, nome: v.nome, ativo: true, unidade: "M'Boi Mirim",
      ultimo_ponto: ponto(ult), minutos_desde_ultimo_ponto: ehHoje ? agora - ult.min : Math.round((Date.now() - new Date(a, m - 1, d, 0, ult.min).getTime()) / 60000),
      primeiro_ponto: ponto(pts[0]), pontos_no_dia: pts.length,
      rota: pts.map((p) => ({ em: quando(p.min), lat: p.lat, lng: p.lng })), rota_tolerancia_m: 0, rota_fora_da_planilha: false,
      km, km_pontos_usados: pts.length,
      minutos_expediente_decorrido: decorrido, minutos_rota_ativa: decorrido - semSinal, minutos_sem_sinal: semSinal,
      sem_sinal_por_motivo: porMotivo,
      buracos: buracos.map((b) => ({ inicio: quando(b.ini), fim: quando(b.fim), minutos: b.fim - b.ini, aberto: b.aberto, motivo: b.motivo, detalhe: '', motivo_em: b.motivo ? quando(b.ini + 1) : '' })),
      estados, hora_mexida: 0, hora_mexida_detalhe: [],
      leads_anotados: leads, leads_longe_da_rota: 0,
      checkins: regs.filter((r) => r.tipo === 'checkin').map((r, k) => ({ lead_id: `demo-check-${cfg.chave}-${k}`, nome: r.nome, em: quando(r.min), lat: r.lat, lng: r.lng, precisao_m: 10, motivo: '', validado: true })),
      visitas: regs.filter((r) => r.tipo === 'visita').map((r, k) => ({ lead_id: `demo-visita-${cfg.chave}-${k}`, nome: r.nome, em: quando(r.min), conferencia: 'conferida' })),
      registros,
    };
  });
  const soma = (c) => vendedores.reduce((s, v) => s + Number(v[c] || 0), 0);
  const equipe = {
    vendedores: vendedores.length, km: Math.round(soma('km') * 100) / 100, minutos_expediente_decorrido: soma('minutos_expediente_decorrido'),
    minutos_rota_ativa: soma('minutos_rota_ativa'), minutos_sem_sinal: soma('minutos_sem_sinal'),
    leads_anotados: vendedores.reduce((s, v) => s + v.leads_anotados.length, 0), leads_longe_da_rota: soma('leads_longe_da_rota'), checkins: soma('checkins') || vendedores.reduce((s, v) => s + v.checkins.length, 0),
  };
  return {
    ok: true, data: dia, unidade: gestao ? 'TODAS' : "M'Boi Mirim",
    parada: { raio_m: PARADA_DEMO.raio_m, min: PARADA_DEMO.min, pode_editar: gestao }, // 19.1
    expediente: { dia_util: util(new Date(a, m - 1, d)), inicio: quando(EXP_INI), fim: quando(EXP_FIM), buraco_min: BURACO_MIN },
    vendedores, equipe, servidor_em: ehHoje ? quando(AGORA_DEMO) : isoLocal(),
  };
}
// 19.1/19.2: regra da parada da demonstração (a gestão muda pela ação gestao_config_parada)
const PARADA_DEMO = { raio_m: 20, min: 15 };
function configParadaDemo(d) {
  if (unidadeDemoLider() !== 'TODAS') return erro('sem_permissao', 'Só a gestão altera a regra da parada.');
  const inteiro = (v) => (typeof v === 'number' || (typeof v === 'string' && v.trim() !== '')) && Number.isInteger(Number(v));
  if (!inteiro(d.raio_m) || !inteiro(d.min) || Number(d.raio_m) < 10 || Number(d.raio_m) > 150 || Number(d.min) < 5 || Number(d.min) > 60) {
    return erro('dados_invalidos', 'Raio de 10 a 150 m e tempo de 5 a 60 min, em números inteiros.');
  }
  PARADA_DEMO.raio_m = Number(d.raio_m); PARADA_DEMO.min = Number(d.min);
  return { ok: true, versao: '0.8.6', parada: { ...PARADA_DEMO }, servidor_em: isoLocal() };
}
