// Armazenamento no aparelho (IndexedDB).
//  - kv:   chave -> valor (sessão, carteira do servidor, resumo, avisos, aparelho_id, bairros recentes...)
//  - fila: eventos ainda não aceitos pelo servidor, na ordem em que aconteceram (chave seq autoincremento).
// No modo demonstração (?demo=1) usa a versão em memória, que não grava nada no aparelho.

const NOME_BANCO = 'cdt-externo';
const VERSAO_BANCO = 1;

function abrir() {
  return new Promise((ok, falha) => {
    const req = indexedDB.open(NOME_BANCO, VERSAO_BANCO);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
      if (!db.objectStoreNames.contains('fila')) db.createObjectStore('fila', { keyPath: 'seq', autoIncrement: true });
    };
    req.onsuccess = () => ok(req.result);
    req.onerror = () => falha(req.error);
  });
}

function promessa(req) {
  return new Promise((ok, falha) => {
    req.onsuccess = () => ok(req.result);
    req.onerror = () => falha(req.error);
  });
}

export function criarBancoIDB() {
  let conexao = null;
  const db = async () => (conexao ||= await abrir());
  const loja = async (nome, modo = 'readonly') => (await db()).transaction(nome, modo).objectStore(nome);
  return {
    async get(chave) { return promessa((await loja('kv')).get(chave)); },
    async set(chave, valor) { return promessa((await loja('kv', 'readwrite')).put(valor, chave)); },
    async del(chave) { return promessa((await loja('kv', 'readwrite')).delete(chave)); },
    async chaves() { return promessa((await loja('kv')).getAllKeys()); }, // v0.8.1: apagar o guardado do líder
    async filaAdd(ev) { return promessa((await loja('fila', 'readwrite')).add(ev)); },
    async filaTodos() { return promessa((await loja('fila')).getAll()); },
    async filaPut(ev) { return promessa((await loja('fila', 'readwrite')).put(ev)); },
    async filaDel(seq) { return promessa((await loja('fila', 'readwrite')).delete(seq)); },
    async limparConta(manter) {
      // Apaga tudo da conta, menos as chaves de "manter" (ex.: aparelho_id). Só chamado com a fila vazia.
      const k = await loja('kv', 'readwrite');
      const chaves = await promessa(k.getAllKeys());
      for (const c of chaves) if (!manter.includes(c)) await promessa((await loja('kv', 'readwrite')).delete(c));
      await promessa((await loja('fila', 'readwrite')).clear());
    },
  };
}

export function criarBancoMemoria(inicial = {}, filaInicial = []) {
  const kv = new Map(Object.entries(inicial));
  const copia = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
  let seq = 1;
  let fila = filaInicial.map((e) => ({ ...copia(e), seq: seq++ }));
  return {
    async get(chave) { return copia(kv.get(chave)); },
    async set(chave, valor) { kv.set(chave, copia(valor)); },
    async del(chave) { kv.delete(chave); },
    async chaves() { return [...kv.keys()]; },
    async filaAdd(ev) { const e = { ...copia(ev), seq: seq++ }; fila.push(e); return e.seq; },
    async filaTodos() { return copia(fila); },
    async filaPut(ev) { fila = fila.map((e) => (e.seq === ev.seq ? copia(ev) : e)); },
    async filaDel(s) { fila = fila.filter((e) => e.seq !== s); },
    async limparConta(manter) { for (const c of [...kv.keys()]) if (!manter.includes(c)) kv.delete(c); fila = []; },
  };
}
