import { useEffect, useState } from 'react';
import { isIOS, isStandalone } from '../lib/device';

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

let deferred: BeforeInstallPromptEvent | null = null;
// Se captura lo antes posible (el evento puede llegar antes de montar React).
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferred = e as BeforeInstallPromptEvent;
  window.dispatchEvent(new Event('onda:installable'));
});

export function useInstall() {
  const [canPrompt, setCanPrompt] = useState(!!deferred);
  const [installed, setInstalled] = useState(isStandalone());

  useEffect(() => {
    const onAvail = () => setCanPrompt(true);
    const onInstalled = () => {
      deferred = null;
      setCanPrompt(false);
      setInstalled(true);
    };
    window.addEventListener('onda:installable', onAvail);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('onda:installable', onAvail);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  const install = async () => {
    if (!deferred) return false;
    await deferred.prompt();
    const { outcome } = await deferred.userChoice;
    deferred = null;
    setCanPrompt(false);
    return outcome === 'accepted';
  };

  return {
    installed,
    /** PC / Android: diálogo nativo disponible */
    canPrompt,
    /** iOS: hay que hacerlo a mano desde Compartir */
    needsIosInstructions: isIOS && !installed,
    install,
  };
}
