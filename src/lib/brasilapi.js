// Cliente da BrasilAPI (https://brasilapi.com.br) — dados públicos, sem chave.
// Privacidade: enviamos SOMENTE CEP, CNPJ ou o ano. Nunca dados de membros.
import { onlyDigits } from './documentos';

const BASE = 'https://brasilapi.com.br/api';
const TIMEOUT_MS = 8000;

// Resultado: { data } | { notFound: true } | { unavailable: true }
async function request(path) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(`${BASE}${path}`, { signal: ctrl.signal });
    if (res.status === 404 || res.status === 400) return { notFound: true };
    if (!res.ok) return { unavailable: true };
    return { data: await res.json() };
  } catch {
    // Falha de rede, tempo esgotado ou erro do serviço sem cabeçalho CORS
    return { unavailable: true };
  } finally {
    clearTimeout(timer);
  }
}

// Uma nova tentativa quando o serviço falha (a consulta de CNPJ depende da Receita e oscila).
async function get(path) {
  const first = await request(path);
  if (!first.unavailable) return first;
  await new Promise((r) => setTimeout(r, 1200));
  return request(path);
}

/** Endereço pelo CEP. null = não encontrado; { unavailable } = serviço fora do ar. */
export async function lookupCep(cep) {
  const d = onlyDigits(cep);
  if (d.length !== 8) return null;
  const { data, unavailable } = await get(`/cep/v2/${d}`);
  if (unavailable) return { unavailable: true };
  if (!data?.city) return null;
  return {
    cep: data.cep,
    street: data.street ?? '',
    neighborhood: data.neighborhood ?? '',
    city: data.city,
    state: data.state,
  };
}

/** Dados públicos do CNPJ (Receita). null = não encontrado; { unavailable } = serviço fora do ar. */
export async function lookupCnpj(cnpj) {
  const d = onlyDigits(cnpj);
  if (d.length !== 14) return null;
  const { data, unavailable } = await get(`/cnpj/v1/${d}`);
  if (unavailable) return { unavailable: true };
  if (!data?.razao_social) return null;
  return {
    razaoSocial: data.razao_social,
    nomeFantasia: data.nome_fantasia || null,
    situacao: data.descricao_situacao_cadastral ?? null,
    cidade: data.municipio ? `${data.municipio}/${data.uf}` : null,
  };
}

const HOLIDAY_CACHE_KEY = (year) => `feriados_${year}`;

/** Feriados nacionais do ano, em cache no navegador (mudam uma vez por ano). */
export async function nationalHolidays(year) {
  const cached = localStorage.getItem(HOLIDAY_CACHE_KEY(year));
  if (cached) {
    try { return JSON.parse(cached); } catch { /* cache corrompido: busca de novo */ }
  }
  const { data } = await get(`/feriados/v1/${year}`);
  if (!Array.isArray(data)) return []; // sem feriados se o serviço falhar; não guarda em cache
  const list = data.map((h) => ({ date: h.date, name: h.name }));
  localStorage.setItem(HOLIDAY_CACHE_KEY(year), JSON.stringify(list));
  return list;
}
