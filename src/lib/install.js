import { useSyncExternalStore } from 'react';

// Instalação do app na tela inicial (PWA).
// O Android/Chrome avisa uma única vez, logo no início, que o app pode ser
// instalado; por isso este arquivo é carregado no main.jsx.
let promptEvent = null;
const listeners = new Set();
const setPrompt = (event) => {
  promptEvent = event;
  listeners.forEach((notify) => notify());
};

window.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault();
  setPrompt(event);
});
window.addEventListener('appinstalled', () => setPrompt(null));

const isInstalled = () =>
  window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;

// O iPad moderno se identifica como Mac, mas tem tela de toque.
const isIos = () =>
  /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

/** mode: 'prompt' (Android/desktop), 'ios' (instrução manual) ou null. */
export function useInstall() {
  const event = useSyncExternalStore(
    (notify) => { listeners.add(notify); return () => listeners.delete(notify); },
    () => promptEvent,
  );
  const mode = isInstalled() ? null : event ? 'prompt' : isIos() ? 'ios' : null;
  const install = async () => {
    if (!event) return;
    setPrompt(null); // o evento só pode ser usado uma vez
    await event.prompt();
  };
  return { mode, install };
}
