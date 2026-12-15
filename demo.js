// Modo demonstração (?demo=1): carteira FICTÍCIA em memória, sem rede e sem gravar no aparelho.
// Serve só para conferir as telas. Nomes inventados, telefones (11) 90000-00NN, nenhum dado real.
// Números que fecham: ativos 24 = 6 quentes + 11 mornos + 7 frios (23 do "servidor" + 1 na fila);
// vendas da semana 4 de 10 (faltam 6); 2 vendas lançadas aguardando o CTN, fora dos ativos.
import { isoLocal, somarDiasUteis } from './util.js';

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

let n = 0;
function L(nome, bairro, temperatura, diasParaVencer, extra = {}) {
  n++;
  const venc = Math.max(0, diasParaVencer);
  return {
    lead_id: extra.lead_id || `demo-${n}`,
    nome, bairro, temperatura,
    telefone: `119000000${String(n).padStart(2, '0')}`,
    endereco: extra.endereco || '',
    lat: null, lng: null, matricula: extra.matricula || '',
    status: extra.status || 'ativo',
    voltar_em: extra.voltar_em || null,
    voltar_tipo: extra.voltar_tipo || null,
    dias_sem_contato: 10 - venc,
    vence_em: isoLocal(somarDiasUteis(new Date(), venc)),
    dias_para_vencer: venc,
    cpf_mascarado: extra.cpf_mascarado || '',
    autorizou_contato: extra.autorizou_contato ?? true,
    criado_em: em(12 - Math.min(venc, 10), 10),
    historico: extra.historico || [{ em: em(10 - venc, 10, 5), tipo: 'lead_novo', texto: 'Abordagem na porta' }],
  };
}

export function dadosDemo() {
  n = 0;
  const carteira = [
    // Quentes (5 aqui + 1 na fila = 6)
    L('Maria L.', 'Jardim Ângela', 'quente', 3, {
      lead_id: 'demo-maria', endereco: 'Rua das Flores, 120', voltar_em: hojeAs(10), voltar_tipo: 'visita',
      historico: [
        { em: em(1, 17, 40), tipo: 'agendar', texto: 'Visita marcada para hoje, 10:00' },
        { em: em(3, 15, 20), tipo: 'contato', texto: 'Voltei, ninguém em casa' },
        { em: em(7, 10, 5), tipo: 'lead_novo', texto: 'Abordagem na porta, gostou do plano · 3 dependentes' },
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
    L('Edna K.', 'Jardim Ângela', 'quente', 10, { status: 'venda', cpf_mascarado: '•••.•••.•••-00' }),
    L('Wagner B.', 'Capão Redondo', 'morno', 10, { status: 'venda', matricula: '900456' }),
  ];
  const fila = [{
    evento_id: 'demo-evento-1', tipo: 'lead_novo', em: em(0, 9, 12), lead_id: 'demo-novo',
    telefone: '11900000099', nome: 'Bruno A.', bairro: 'Jardim Ângela', temperatura: 'quente',
    autorizou_contato: true, canal: 'Externo (rua)',
  }];
  return {
    kv: {
      sessao: { token: 'demo', expira_em: null, vendedor: { chave: 'TG99', nome: 'Vendedor Demonstração', unidade: "M'Boi Mirim", meta_semana: 10 } },
      carteira,
      resumo: { vendas_confirmadas_mes: 11, vendas_confirmadas_semana: 4, vendas_aguardando_ctn: 2, fechou_aguardando_ctn: 2, meta_semana: 10, ativos: 24, teto: 30 },
      avisos: [
        { tipo: 'vence_logo', lead_id: 'demo-3', texto: 'Marcos C. vence em 2 dias úteis. Faça um contato.' },
        { tipo: 'conflito', lead_id: 'demo-4', texto: 'Tânia M.: telefone anotado por outro vendedor. Aguardando o líder.' },
      ],
      ultimo_sync: isoLocal(new Date(Date.now() - 3 * 60000)),
      bairros: ['Jardim Ângela', 'Capão Redondo', 'Piraporinha', 'Jardim São Luís'],
      ultima_chave: 'TG99',
    },
    fila,
  };
}
