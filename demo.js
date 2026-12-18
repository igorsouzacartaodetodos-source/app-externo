// Modo demonstração (?demo=1): carteira FICTÍCIA em memória, sem rede e sem gravar no aparelho.
// Serve só para conferir as telas. Nomes inventados, telefones (11) 90000-00NN, nenhum dado real.
// Números que fecham: ativos 24 = 6 quentes + 11 mornos + 7 frios (23 do "servidor" + 1 na fila);
// vendas da semana 4 de 10 (faltam 6); 2 vendas lançadas aguardando o CTN, fora dos ativos.
import { isoLocal, somarDiasUteis } from './util.js';
import { carregarRuas, montarIndice, ruasPerto, posicaoCasa } from './ruas.js';
import { configDaResposta, CFG_PADRAO } from './estado.js';
import { ROTEIRO_PADRAO } from './regularizacao.js';

function em(diasAtras, h, m = 0) {
  const d = new Date();
  d.setDate(d.getDate() - diasAtras);
  d.setHours(h, m, 0, 0);
  return isoLocal(d);
}
// Retornos de hoje relativos à hora atual (a demonstração sempre tem um "próximo" retorno).
// Manhã/tarde seguem a hora em que a demo é aberta.
function hojeAs(h, m = 0) {
  const d = new Date();
  const base = Math.max(d.getHours() + 1, 8);
  const alvo = Math.min(base + (h - 10), 21);
  d.setHours(Math.max(alvo, 7), m, 0, 0);
  return isoLocal(d);
}
function proximaSexta(h) {
  const d = new Date();
  let soma = (5 - d.getDay() + 7) % 7;
  if (soma === 0) soma = 7;
  d.setDate(d.getDate() + soma);
  d.setHours(h, 0, 0, 0);
  return isoLocal(d);
}

/** Dia útil daqui a `n` dias úteis, AAAA-MM-DD. */
function diaUtil(n) { const d = somarDiasUteis(new Date(), n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }
const ddmm = (iso) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
/**
 * v0.8 (16.3): 4 pedidos de consulta FICTÍCIOS em situações diferentes, de filiados da demonstração das portas
 * (SP000000013 Jorge, titular e dependente; SP000000010 Sônia; SP000000016 Teresa). Sem CPF completo (só cpf_m), como o servidor manda.
 */
export function consultasDemo() {
  const marc = diaUtil(3); const o1 = diaUtil(2); const o2 = diaUtil(4);
  return [
    { consulta_id: 'c_demo0000004a', pedido_em: em(0, 10, 40), matricula: 'SP000000013', paciente_tipo: 'titular', paciente_nome: 'Jorge Nascimento Moreira', cpf_m: '•••.•••.•••-51',
      especialidade: 'Ortopedia e traumatologia', clinica: 'angela', turno: 'manha', situacao: 'pedido', situacao_em: em(0, 10, 40) },
    { consulta_id: 'c_demo0000003b', pedido_em: em(1, 15, 5), matricula: 'SP000000016', paciente_tipo: 'titular', paciente_nome: 'Teresa Ferreira Rodrigues', cpf_m: '•••.•••.•••-27',
      especialidade: 'Ginecologia', clinica: 'angela', turno: 'qualquer', situacao: 'enviado_clinica', situacao_em: em(1, 16, 20) },
    { consulta_id: 'c_demo0000002c', pedido_em: em(2, 11, 15), matricula: 'SP000000010', paciente_tipo: 'titular', paciente_nome: 'Sônia Almeida Souza', cpf_m: '•••.•••.•••-08',
      especialidade: 'Cardiologia', clinica: 'piraporinha', turno: 'tarde', situacao: 'opcoes', situacao_em: em(1, 9, 30), opcoes: [`${ddmm(o1)} às 14h00`, `${ddmm(o2)} às 15h30`] },
    { consulta_id: 'c_demo0000001d', pedido_em: em(4, 9, 50), matricula: 'SP000000013', paciente_tipo: 'dependente', paciente_nome: 'Lívia Nascimento Moreira', cpf_m: '•••.•••.•••-34',
      especialidade: 'Pediatria', clinica: 'angela', turno: 'manha', situacao: 'marcada', situacao_em: em(2, 14, 10), data_consulta: marc, hora_consulta: '09:30' },
  ];
}

/**
 * v0.8.3 (18.2): lista `vendas` FICTÍCIA como o sync manda. Fecha com o resumo da demonstração: no mês, 11 confirmadas
 * (4 nesta semana, uma delas a Jussara P., confirmada hoje) + 2 aguardando o CTN (Edna K. e Wagner B., da carteira)
 * = 13 vendas registradas; 1 recusada pelo líder à parte. Mês anterior: 4 confirmadas + 1 recusada.
 */
function vendasDemo(carteira) {
  const hoje = new Date();
  const p2 = (x) => String(x).padStart(2, '0');
  const txt = (d) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
  // dia útil `k` dias para trás, sem sair do mês atual (no começo do mês, vários caem no dia 1º útil)
  const noMes = (k) => {
    const d = new Date(hoje); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() - k);
    while (d.getDay() === 0 || d.getDay() === 6) d.setDate(d.getDate() - 1);
    if (d.getMonth() !== hoje.getMonth() || d.getFullYear() !== hoje.getFullYear()) {
      d.setTime(new Date(hoje.getFullYear(), hoje.getMonth(), 1, 12).getTime());
      while (d.getDay() === 0 || d.getDay() === 6) d.setDate(d.getDate() + 1);
      if (d > hoje) d.setTime(hoje.getTime());
    }
    return d;
  };
  const mesAnt = (dia) => new Date(hoje.getFullYear(), hoje.getMonth() - 1, dia, 12);
  const seg = (hoje.getDay() + 6) % 7; // dias desde a segunda
  const docs = (c, d, k, f) => ({ doc_comprovante: c, doc_documento: d, doc_kyc: k, doc_formulario: f, doc_em: c || d || k || f ? em(0, 9, 5) : '', tem_venda: true, doc_pendente: !(c && d && k && f) });
  const tudo = docs(true, true, true, true);
  const conf = (id, nome, mat, dia, dd) => ({ lead_id: id, nome, tipo_venda: 'nova', origem: 'rua', situacao: 'confirmada', data_venda: txt(dia), venda_em: isoLocal(new Date(dia.getTime() - 86400000)), data_ctn: txt(dia), matricula: mat, ...dd });
  const deCart = (nome) => carteira.find((l) => l.nome === nome) || {};
  const edna = deCart('Edna K.'); const wagner = deCart('Wagner B.');
  const lista = [
    conf('demo-jussara', 'Jussara P.', '900311', noMes(0), docs(true, true, false, false)),
    conf('demo-v2', 'Cláudio M.', '900302', noMes(Math.min(1, seg)), tudo),
    conf('demo-v3', 'Fernanda S.', '900298', noMes(Math.min(2, seg)), tudo),
    conf('demo-v4', 'Rogério A.', '900287', noMes(Math.min(3, seg)), docs(true, false, true, true)),
    conf('demo-v5', 'Patrícia L.', '900270', noMes(seg + 3), tudo),
    conf('demo-v6', 'Otávio R.', '900266', noMes(seg + 4), tudo),
    { ...conf('demo-v7', 'Simone C.', '900251', noMes(seg + 6), tudo), tipo_venda: 'migracao' },
    conf('demo-v8', 'Gustavo T.', '900240', noMes(seg + 8), tudo),
    conf('demo-v9', 'Bianca F.', '900233', noMes(seg + 10), tudo),
    conf('demo-v10', 'Mauro V.', '900219', noMes(seg + 12), tudo),
    conf('demo-v11', 'Heloísa N.', '900205', noMes(seg + 14), tudo),
    { lead_id: edna.lead_id, nome: 'Edna K.', tipo_venda: 'nova', origem: 'rua', situacao: 'aguardando_ctn', data_venda: String(edna.venda_em).slice(0, 10), venda_em: edna.venda_em, data_ctn: '', matricula: '', ...docs(false, false, false, false) },
    { lead_id: wagner.lead_id, nome: 'Wagner B.', tipo_venda: 'nova', origem: 'rua', situacao: 'aguardando_ctn', data_venda: String(wagner.venda_em).slice(0, 10), venda_em: wagner.venda_em, data_ctn: '', matricula: '900456', ...docs(true, true, false, false) },
    { lead_id: 'demo-v14', nome: 'Renan D.', tipo_venda: 'nova', origem: 'rua', situacao: 'recusada', data_venda: txt(noMes(seg + 5)), venda_em: '', data_ctn: '', matricula: '900259', recusada_em: isoLocal(noMes(seg + 4)), motivo_recusa: 'CPF não encontrado no CTN', ...docs(false, false, false, false), doc_pendente: false },
    conf('demo-v15', 'Lourdes P.', '900190', mesAnt(26), tudo),
    conf('demo-v16', 'Antônio G.', '900184', mesAnt(20), tudo),
    conf('demo-v17', 'Viviane B.', '900171', mesAnt(13), docs(true, true, true, false)),
    conf('demo-v18', 'Edson K.', '900162', mesAnt(6), tudo),
    { lead_id: 'demo-v19', nome: 'Tiago S.', tipo_venda: 'nova', origem: 'rua', situacao: 'recusada', data_venda: txt(mesAnt(10)), venda_em: '', data_ctn: '', matricula: '', recusada_em: isoLocal(mesAnt(11)), motivo_recusa: 'Cliente desistiu na hora do cadastro', ...docs(false, false, false, false), doc_pendente: false },
  ];
  return lista.sort((a, b) => (a.data_venda === b.data_venda ? String(b.venda_em).localeCompare(String(a.venda_em)) : a.data_venda < b.data_venda ? 1 : -1));
}

let n = 0;
function L(nome, bairro, temperatura, diasParaVencer, extra = {}) {
  n++;
  const venc = Math.max(0, diasParaVencer);
  return {
    lead_id: extra.lead_id || `demo-${n}`,
    nome, bairro, temperatura,
    telefone: `119000000${String(n).padStart(2, '0')}`,
    endereco: extra.endereco || '',
    lat: extra.lat ?? null, lng: extra.lng ?? null, matricula: extra.matricula || '',
    ...(extra.venda_em ? { venda_em: extra.venda_em } : {}),
    dias_aguardando_ctn: extra.dias_aguardando_ctn ?? null, // 15.7 (só status venda)
    status: extra.status || 'ativo',
    voltar_em: extra.voltar_em || null,
    voltar_tipo: extra.voltar_tipo || null,
    dias_sem_contato: 10 - venc,
    vence_em: isoLocal(somarDiasUteis(new Date(), venc)),
    dias_para_vencer: venc,
    cpf_mascarado: extra.cpf_mascarado || '',
    autorizou_contato: extra.autorizou_contato ?? true,
    criado_em: em(12 - Math.min(venc, 10), 10),
    historico: extra.historico || [{ em: em(10 - venc, 10, 5), tipo: 'lead_novo', texto: 'Abordagem na residência' }],
  };
}

// v0.7 (15.6) clínica FICTÍCIA para o teste de argumentos (só ?demo=1).
export const CLINICA_DEMO = {
  nome: 'Clínica de demonstração', distancia: '1,2 km', proxima_vaga: 'amanhã', proxima_vaga_longa: 'Amanhã, às 9h30',
  especialidades: ['Clínico geral', 'Pediatria', 'Ginecologia', 'Odontologia', 'Exames laboratoriais'],
};

export function dadosDemo() {
  n = 0;
  const carteira = [
    // Quentes (5 aqui + 1 na fila = 6)
    L('Maria L.', 'Jardim Ângela', 'quente', 3, {
      lead_id: 'demo-maria', endereco: 'Rua das Flores, 120', voltar_em: hojeAs(10), voltar_tipo: 'visita',
      lat: -23.7105, lng: -46.7650, // v0.7: casa a ~4,3 km do centro da demonstração (aviso de região depois das 12h)
      historico: [
        { em: em(1, 17, 40), tipo: 'agendar', texto: 'Visita marcada para hoje, 10:00' },
        { em: em(3, 15, 20), tipo: 'contato', texto: 'Retorno realizado: morador ausente' },
        { em: em(7, 10, 5), tipo: 'lead_novo', texto: 'Abordagem na residência: interesse no plano · 3 dependentes' },
      ],
    }),
    L('Ana R.', 'Parque Santo Antônio', 'quente', 6, { endereco: 'Rua Sete, 45', voltar_em: hojeAs(14), voltar_tipo: 'visita' }),
    L('Marcos C.', 'Capão Redondo', 'quente', 2),
    L('Tânia M.', 'Jardim São Luís', 'quente', 9, { status: 'conflito' }),
    L('Léo S.', 'Jardim Herculano', 'quente', 9),
    // Mornos (11)
    L('Carlos P.', 'Piraporinha', 'morno', 5, { voltar_em: hojeAs(11, 30), voltar_tipo: 'whatsapp' }),
    L('Rita S.', 'Jardim Ângela', 'morno', 3),
    L('Joana F.', 'Capão Redondo', 'morno', 6),
    L('Sérgio T.', 'Jardim São Luís', 'morno', 7),
    L('Vera N.', 'Piraporinha', 'morno', 8),
    L('Diego M.', 'Jardim Ângela', 'morno', 8),
    L('Lúcia B.', 'Parque Santo Antônio', 'morno', 9),
    L('Fábio O.', 'Jardim Herculano', 'morno', 6),
    L('Sônia R.', 'Capão Redondo', 'morno', 7),
    L('Hélio G.', 'Jardim São Luís', 'morno', 10),
    L('Renata D.', 'Piraporinha', 'morno', 10),
    // Frios (7)
    L('Paulo N.', 'Piraporinha', 'frio', 8, { voltar_em: proximaSexta(15), voltar_tipo: 'visita' }),
    L('Cida V.', 'Jardim Ângela', 'frio', 6),
    L('Gil R.', 'Capão Redondo', 'frio', 7),
    L('Neusa P.', 'Jardim Herculano', 'frio', 9),
    L('Ivo L.', 'Parque Santo Antônio', 'frio', 10),
    L('Rosa E.', 'Jardim São Luís', 'frio', 5),
    L('Alan T.', 'Piraporinha', 'frio', 8, { autorizou_contato: false }),
    // Venda lançada, aguardando o CTN (2; não contam nos ativos)
    L('Edna K.', 'Jardim Ângela', 'quente', 10, { status: 'venda', cpf_mascarado: '•••.•••.•••-00', venda_em: em(0, 11, 40), dias_aguardando_ctn: 0 }),
    L('Wagner B.', 'Capão Redondo', 'morno', 10, { status: 'venda', matricula: '900456', venda_em: em(3, 16, 20), dias_aguardando_ctn: 3 }), // v0.7: há 3 dias sem confirmação
  ];
  const vendas = vendasDemo(carteira);
  const fila = [{
    evento_id: 'demo-evento-1', tipo: 'lead_novo', em: em(0, 9, 12), lead_id: 'demo-novo',
    telefone: '11900000099', nome: 'Bruno A.', bairro: 'Jardim Ângela', temperatura: 'quente',
    autorizou_contato: true, canal: 'Externo (rua)',
  }];
  return {
    kv: {
      sessao: { token: 'demo', expira_em: null, vendedor: { chave: 'TG99', nome: 'Vendedor Demonstração', unidade: "M'Boi Mirim", meta_semana: 10 }, link_cadastro: 'https://exemplo.com.br/cadastro?idpv=000000' },
      carteira,
      resumo: { vendas_confirmadas_mes: 11, vendas_confirmadas_semana: 4, vendas_aguardando_ctn: 2, fechou_aguardando_ctn: 2, meta_semana: 10, ativos: 24, teto: 30 },
      avisos: [
        { tipo: 'vence_logo', lead_id: 'demo-3', texto: 'Marcos C. vence em 2 dias úteis. Faça um contato.' },
        { tipo: 'conflito', lead_id: 'demo-4', texto: 'Tânia M.: telefone registrado por outro vendedor. Aguardando o líder.' },
      ],
      ultimo_sync: isoLocal(new Date(Date.now() - 3 * 60000)),
      bairros: ['Jardim Ângela', 'Capão Redondo', 'Piraporinha', 'Jardim São Luís'],
      ultima_chave: 'TG99',
      // v0.7 (15.1): 1 venda confirmada hoje (é uma das 4 confirmadas da semana; não está mais entre as 2 aguardando)
      confirmacoes: [{ lead_id: 'demo-jussara', nome: 'Jussara P.', matricula: '900311', confirmada_em: em(0, 10, 15), data_ctn: em(0, 10, 15).slice(0, 10) }],
      confirmacoes_vistas_ate: em(0, 10, 15),
      // v0.7 (15.7): config_app como o servidor manda (visita de relacionamento ligada só na demonstração, roteiro padrão da 15.2a),
      // guardada no formato interno do app (só o que difere do padrão)
      config_app: Object.fromEntries(Object.entries({ ...CFG_PADRAO, ...configDaResposta({ config_app: {
        regularizacao: { ativa: true, roteiro: ROTEIRO_PADRAO, link: 'https://negociacao.cartaodetodos.com.br', adimplencia_whatsapp: '551151044859', adimplencia_texto: 'Olá! Quero regularizar a mensalidade do Cartão de TODOS. Matrícula <matrícula>.',
          pix: { nome: 'CARTAO DE TODOS', cidade: 'SAO PAULO', chaves: { "M'Boi Mirim": '24579399000175', Parelheiros: '47863648000155' } }, comprovante: { parte_max: 45000, partes_max: 8 } },
        retorno: { lembrete_min: 60, raio_km: 2 },
      } }) }).filter(([k, v]) => JSON.stringify(CFG_PADRAO[k]) !== JSON.stringify(v))),
      consultas: consultasDemo(), // v0.8 (16.3)
      vendas, // v0.8.3 (18.2): lista "Minhas vendas" como o sync do servidor 0.8.3 manda
      // 15.7: retornos_hoje do sync (os retornos de visita de hoje da carteira, sem confirmação)
      retornos_hoje: carteira.filter((l) => l.voltar_tipo === 'visita' && l.voltar_em && l.voltar_em.slice(0, 10) === em(0, 0).slice(0, 10))
        .map((l) => ({ lead_id: l.lead_id, nome: l.nome, voltar_em: l.voltar_em, voltar_tipo: l.voltar_tipo, endereco: l.endereco, lat: l.lat, lng: l.lng, confirmado_em: '' })),
    },
    fila,
  };
}

// ---------- v0.6: portas perto (14.2) FICTÍCIAS em ruas de verdade ----------
// Ruas, números e posições vêm do ruas.json (só endereços, base oficial). Pessoas, matrículas (SP000000001…), telefones
// (11) 90000-2NNN, e-mails @exemplo.com e CPFs são INVENTADOS. Centro fixo no Jardim Vaz de Lima (M'Boi Mirim).
// As contas fecham: porta de ouro + filiado + não visitar = total; em cada rua, batidos + faltam = ex-filiados alvo.
export const CENTRO_DEMO = { lat: -23.6720, lng: -46.7620, precisao_m: 9 };
const RAIO_DEMO = 200;
const NOMES = ['Maria', 'José', 'Francisca', 'Antônio', 'Luiza', 'Paulo', 'Sandra', 'Carlos', 'Rosa', 'Marcos', 'Helena', 'Pedro',
  'Cláudia', 'Sebastião', 'Aparecida', 'Raimundo', 'Teresa', 'Benedito', 'Márcia', 'Jorge', 'Irene', 'Valter', 'Sônia', 'Osvaldo'];
const SOBRENOMES = ['Silva', 'Santos', 'Oliveira', 'Souza', 'Lima', 'Pereira', 'Costa', 'Rodrigues', 'Almeida', 'Nascimento', 'Ferreira', 'Barbosa', 'Moreira', 'Teixeira'];
const MOTIVOS_DES = ['Dificuldade financeira', 'Não usava os serviços', 'Inadimplência', 'Solicitação do filiado', 'Achou caro'];
const PAGAMENTOS = ['Boleto', 'Cartão de crédito', 'Débito em conta', 'Pix'];
const p3 = (n, t = 2) => String(n).padStart(t, '0');
function cpfDemo(base9) {
  const c = String(base9).padStart(9, '0').split('').map(Number);
  for (const t of [9, 10]) { let s = 0; for (let i = 0; i < t; i++) s += c[i] * (t + 1 - i); c.push(((s * 10) % 11) % 10); }
  return c.join('');
}
function sorteio(semente) { let x = semente; return () => { x = (x * 16807) % 2147483647; return (x - 1) / 2147483646; }; }
function distDemo(a, b) { const dy = (a.lat - b.lat) * 110574; const dx = (a.lng - b.lng) * 111320 * Math.cos((a.lat * Math.PI) / 180); return Math.sqrt(dx * dx + dy * dy); }
const diaTxt = (d) => `${d.getFullYear()}-${p3(d.getMonth() + 1)}-${p3(d.getDate())}`;

let portasDemoCache = null;
/** Monta as portas fictícias (uma vez). indice = ruas.json já montado (nos testes); no app, carrega o ruas.json. */
export async function montarPortasDemo(indice = null) {
  if (portasDemoCache) return portasDemoCache;
  const idx = indice || (await carregarRuas());
  if (!idx) return null;
  const rnd = sorteio(20261216);
  const ruas = ruasPerto(CENTRO_DEMO, RAIO_DEMO, idx).filter((r) => r.nMax > 0).slice(0, 6);
  const portas = []; const ruasOut = []; const geradas = []; let k = 0;
  const hoje = new Date();
  ruas.forEach((rua) => {
    const daRua = [];
    const passo = Math.max(4, Math.round((rua.nMax - rua.nMin) / 14));
    for (let n = Math.max(1, rua.nMin + 1 + Math.floor(rnd() * 6)); n <= rua.nMax && daRua.length < 13; n += passo + Math.floor(rnd() * 6)) {
      const pos = posicaoCasa(rua.i, String(n), idx);
      if (!pos || distDemo(CENTRO_DEMO, pos) > RAIO_DEMO) continue;
      k++;
      const sorte = rnd();
      const st = sorte < 0.44 ? 'filiado' : sorte < 0.93 ? 'ex' : 'migrado';
      const nasc = new Date(1950 + Math.floor(rnd() * 46), Math.floor(rnd() * 12), 1 + Math.floor(rnd() * 27));
      const fil = new Date(2016 + Math.floor(rnd() * 8), Math.floor(rnd() * 12), 1 + Math.floor(rnd() * 27));
      const meses = 6 + Math.floor(rnd() * 40);
      const des = new Date(fil); des.setMonth(des.getMonth() + meses);
      const cpf = cpfDemo(300100000 + k * 7919);
      const nome = `${NOMES[(k * 7) % NOMES.length]} ${SOBRENOMES[(k * 5) % SOBRENOMES.length]} ${SOBRENOMES[(k * 3 + 1) % SOBRENOMES.length]}`;
      const p = {
        m: `SP${p3(k, 9)}`, n: nome, st, r: rua.r, rua: rua.nome, num: String(n), comp: rnd() < 0.2 ? `Casa ${1 + Math.floor(rnd() * 3)}` : '',
        bai: rua.bairro, cep: rua.cep, lat: pos.lat, lng: pos.lng, tel: `11900002${p3(k, 3)}`, email: rnd() < 0.6 ? `cliente${p3(k, 3)}@exemplo.com` : '',
        nasc: diaTxt(nasc), sexo: ((k * 7) % NOMES.length) % 2 === 0 ? 'F' : 'M', // NOMES alterna feminino/masculino
        fil: diaTxt(fil), des: st === 'filiado' ? '' : diaTxt(des),
        mot: st === 'filiado' ? '' : st === 'migrado' ? 'Migração para outra unidade' : MOTIVOS_DES[k % MOTIVOS_DES.length],
        meses: st === 'filiado' ? Math.max(1, Math.round((hoje - fil) / (30.4 * 86400000))) : meses, dep: Math.floor(rnd() * 4),
        pag: PAGAMENTOS[k % PAGAMENTOS.length], fin: st === 'filiado' ? 'Em dia' : k % 3 ? 'Sem pendência' : 'Mensalidades em aberto',
        cpf_m: `•••.•••.•••-${cpf.slice(9)}`, alvo: false, fora: '', interna: '', ultima_batida: null, _cpf: cpf,
      };
      if (st === 'ex') {
        if (k % 9 === 4) { p.fora = 'Em negociação com a equipe interna (Sílvia)'; p.interna = 'Sílvia'; }
        else if (k % 13 === 6) p.fora = 'Refiliado (cadastro ativo com o mesmo CPF)';
        else p.alvo = true;
      } else if (st === 'migrado') p.fora = 'Migrado';
      // v0.7 (15.2): 1 em cada 4 filiados com mensalidade em atraso (mostra o Oferecer regularização)
      if (st === 'filiado' && k % 4 === 1) { p.atraso = true; p.fin = 'Mensalidade em atraso'; const d = new Date(hoje); d.setMonth(d.getMonth() - 1 - (k % 3)); d.setDate(10); p.atraso_desde = diaTxt(d); p.forma_pag = k % 8 === 1 ? 'Boleto' : 'Cartão de Crédito'; } // 15.8: forma_pag do BI
      p.u = "M'Boi Mirim"; // 15.8: a chave PIX sai da unidade da residência
      daRua.push(p);
    }
    geradas.push({ rua, daRua, alvos: daRua.filter((p) => p.alvo) });
  });
  // batidas: a rua com mais ex-filiados alvo está em andamento (faltam 3), a 2ª está concluída (todos batidos),
  // a 3ª começou (2 batidos); as outras ainda não foram batidas.
  const papel = new Map([...geradas].sort((a, b) => b.alvos.length - a.alvos.length).slice(0, 3).map((g, j) => [g, ['muitas', 'concluida', 'poucas'][j]]));
  geradas.forEach((g) => {
    const { rua, daRua, alvos } = g;
    const pp = papel.get(g) || '';
    const qtd = pp === 'concluida' ? alvos.length : pp === 'muitas' ? Math.max(0, alvos.length - 3) : pp === 'poucas' ? Math.min(2, alvos.length) : 0;
    const resultados = ['ninguem', 'sem_interesse', 'ninguem', 'conversou', 'ninguem', 'nao_existe'];
    alvos.slice(0, qtd).forEach((p, j) => {
      const d = new Date(); d.setDate(d.getDate() - (j % 3 === 0 ? 0 : 1 + (j % 2))); d.setHours(9 + (j % 7), (j * 13) % 60, 0, 0);
      p.ultima_batida = { em: isoLocal(d), resultado: resultados[j % resultados.length], vendedor_nome: j % 4 === 1 ? 'Tânia' : 'Vendedor Demonstração' };
    });
    const batidas = daRua.filter((p) => p.ultima_batida);
    const nums = batidas.map((p) => Number(p.num));
    const par = nums.filter((x) => x % 2 === 0); const impar = nums.filter((x) => x % 2 === 1);
    const lado = (l) => (l.length ? { de: Math.min(...l), ate: Math.max(...l) } : null);
    const filiados = daRua.filter((p) => p.st === 'filiado').length;
    const ex = daRua.filter((p) => p.st !== 'filiado').length;
    ruasOut.push({
      r: rua.r, rua: rua.nome, bairro: rua.bairro, filiados, ex, alvos: alvos.length,
      progresso: {
        numeros_batidos: new Set(nums).size, lado_par: lado(par), lado_impar: lado(impar),
        ultima_batida_em: batidas.length ? batidas.map((p) => p.ultima_batida.em).sort().pop() : null,
        por: [...new Set(batidas.map((p) => p.ultima_batida.vendedor_nome))],
        alvos_total: alvos.length, alvos_batidos: qtd, alvos_faltam: alvos.length - qtd,
        retornos: pp === 'muitas' ? 2 : pp === 'poucas' ? 1 : 0,
        situacao: pp === 'concluida' && alvos.length ? 'concluida' : batidas.length ? 'em_andamento' : 'nao_iniciada',
      },
    });
    portas.push(...daRua);
  });
  portasDemoCache = { portas, ruas: ruasOut };
  return portasDemoCache;
}

/** Responde portas_perto e portas_cpf como o servidor responderia (14.2, 14.3), só em memória. */
export async function responderPortasDemo(acao, d = {}) {
  const dados = await montarPortasDemo();
  if (!dados) return { ok: false, erro: { codigo: 'sem_ruas', mensagem: 'Lista de ruas indisponível agora.' } };
  if (acao === 'portas_perto') {
    return {
      ok: true, raio_m: RAIO_DEMO, centro: { lat: CENTRO_DEMO.lat, lng: CENTRO_DEMO.lng },
      portas: dados.portas.map(({ _cpf, ...p }) => JSON.parse(JSON.stringify(p))),
      ruas: JSON.parse(JSON.stringify(dados.ruas)), servidor_em: isoLocal(),
    };
  }
  if (acao === 'portas_cpf') {
    const p = dados.portas.find((x) => x.m === d.m);
    return p ? { ok: true, m: p.m, cpf: p._cpf } : { ok: false, erro: { codigo: 'fora_do_raio', mensagem: 'Esta residência não está no raio da sua última consulta.' } };
  }
  return { ok: false, erro: { codigo: 'acao_desconhecida', mensagem: acao } };
}
/** Só para os testes: zera o cache (outro índice). */
export function _zerarPortasDemo() { portasDemoCache = null; }
// montarIndice exportado de novo para quem já tem o JSON (testes).
export { montarIndice };
