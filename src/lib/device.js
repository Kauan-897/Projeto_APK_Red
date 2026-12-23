// Reconhece o navegador para avisar quando a conta entra em um aparelho novo.
// O id é aleatório e fica só neste navegador; não identifica o aparelho em outros sites.
import { supabase } from './supabase';

const KEY = 'aparelho_id';

export function deviceLabel(ua = navigator.userAgent) {
  const browser = [[/Edg/, 'Edge'], [/OPR|Opera/, 'Opera'], [/SamsungBrowser/, 'Samsung Internet'], [/Firefox|FxiOS/, 'Firefox'], [/Chrome|CriOS/, 'Chrome'], [/Safari/, 'Safari']]
    .find(([re]) => re.test(ua))?.[1] ?? 'Navegador';
  const system = [[/iPhone/, 'iPhone'], [/iPad/, 'iPad'], [/Android/, 'Android'], [/Windows/, 'Windows'], [/Mac/, 'Mac'], [/Linux/, 'Linux']]
    .find(([re]) => re.test(ua))?.[1];
  return system ? `${browser} no ${system}` : browser;
}

export async function registerDevice() {
  let id;
  try {
    id = localStorage.getItem(KEY);
    if (!id) {
      id = crypto.randomUUID();
      localStorage.setItem(KEY, id);
    }
  } catch {
    return; // navegador sem armazenamento: avisaria "aparelho novo" toda vez
  }
  await supabase.rpc('register_device', { p_device: id, p_label: deviceLabel() });
}
