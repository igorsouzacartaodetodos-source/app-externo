// Configuração do app do vendedor externo (v0.1).
//
// API_URL: endereço que recebe as chamadas (contrato, seção 2).
//  - Teste local: '/api' (o scripts/externos/teste/servidor.js serve o app em / e a API em /api, porta 8790).
//  - Produção: trocar pela URL do app da Web do Apps Script da planilha EXTERNOS-BASE
//    (ex.: 'https://script.google.com/macros/s/<ID-DA-IMPLANTACAO>/exec').
//    Ao trocar, mudar também VERSAO aqui e CACHE no sw.js para o celular baixar o app novo.
export const API_URL = 'https://script.google.com/macros/s/AKfycbzZ8D5aewwbZzvU9u9p2ihAar6mCfXy51rX-68z4Cz7DLh4XJXGslPI5xQtFHHlsCdu/exec';

// Versão mostrada na tela Eu. Mudar junto com o nome do cache no sw.js.
export const VERSAO = '0.2.1';

// Valores padrão do contrato (seção 6, CONFIG). O servidor manda os reais no resumo do sync.
export const TETO_ATIVOS = 30;
export const VIDA_UTIL_DIAS = 10;
export const AVISO_VENDEDOR_DIA = 5; // dia 5 sem contato = faltam 5 dias úteis
export const META_SEMANA_PADRAO = 10;

// Sincronização e lembretes
export const SYNC_INTERVALO_MS = 60 * 1000; // a cada 60 s com o app aberto
export const LOTE_MAX = 200;                 // eventos por chamada de sync
export const GPS_TIMEOUT_MS = 8000;          // GPS em segundo plano, sem travar a tela
export const LEMBRETE_ANTES_MIN = 15;        // notificação local 15 min antes do retorno
