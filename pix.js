// PIX da unidade (v0.7.2, contrato 15.8): BR Code estático no padrão EMV do Banco Central, gerado no aparelho.
// Sem valor fixo; txid = matrícula (só letras e números, até 25) para a conciliação; CRC16-CCITT (polinômio 0x1021,
// início 0xFFFF) no campo 63. Nada é enviado a serviço externo.

/** CRC16-CCITT-FALSE do texto (bytes UTF-8), em 4 dígitos hexadecimais maiúsculos. */
export function crc16(texto) {
  const bytes = new TextEncoder().encode(texto);
  let crc = 0xffff;
  for (const b of bytes) {
    crc ^= b << 8;
    for (let i = 0; i < 8; i++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

/** Campo EMV: id (2) + tamanho (2) + valor. */
const campo = (id, valor) => {
  const v = String(valor);
  if (v.length > 99) throw new Error(`Campo ${id} longo demais`);
  return `${id}${String(v.length).padStart(2, '0')}${v}`;
};
/** Sem acento, só os caracteres aceitos no nome e na cidade do recebedor. */
const ascii = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9 .-]/g, '').trim();

/** txid: só letras e números, até 25; vazio = "***" (o padrão para "sem identificador"). */
export const txidDe = (m) => String(m || '').replace(/[^A-Za-z0-9]/g, '').slice(0, 25) || '***';

/**
 * BR Code estático (copia e cola). chave = chave PIX (CNPJ só com números); nome até 25; cidade até 15.
 * valor opcional (o app não usa: sem valor fixo).
 */
export function brCodePix({ chave, nome, cidade, txid = '***', valor = null }) {
  const k = String(chave || '').trim();
  if (!k) throw new Error('Chave PIX vazia');
  const conta = campo('00', 'br.gov.bcb.pix') + campo('01', k);
  let s = campo('00', '01') + campo('26', conta) + campo('52', '0000') + campo('53', '986');
  if (valor != null && Number(valor) > 0) s += campo('54', Number(valor).toFixed(2));
  s += campo('58', 'BR') + campo('59', ascii(nome).slice(0, 25)) + campo('60', ascii(cidade).slice(0, 15));
  s += campo('62', campo('05', txidDe(txid)));
  s += '6304';
  return s + crc16(s);
}

/** Confere um BR Code: CRC certo e campos obrigatórios presentes. */
export function brCodeValido(code) {
  const s = String(code || '');
  if (!/6304[0-9A-F]{4}$/.test(s)) return false;
  return crc16(s.slice(0, -4)) === s.slice(-4) && s.startsWith('000201') && s.includes('br.gov.bcb.pix');
}

/** 15.8: a unidade da residência (`u` da porta; MB/PA ou o nome) escolhe a chave; sem unidade, a do vendedor. */
export function unidadeDaPorta(p, unidadeVendedor = '') {
  const u = String((p && p.u) || unidadeVendedor || '').toUpperCase();
  if (/^PA$|PARELHEIROS/.test(u)) return 'PA';
  if (/^MB$|M.?BOI/.test(u)) return 'MB';
  return '';
}
export const NOME_UNIDADE = { MB: "M'Boi Mirim", PA: 'Parelheiros' };
