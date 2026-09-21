import React, { createContext, useContext, useEffect, useState } from 'react';

const MobileAppContext = createContext(null);
export function MobileAppProvider({ children }) {
  const [online, setOnline] = useState(() => navigator.onLine);
  const [installPrompt, setInstallPrompt] = useState(null);
  const [installed, setInstalled] = useState(() => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true);
  const [installMessage, setInstallMessage] = useState('');
  const [installing, setInstalling] = useState(false);
  useEffect(() => {
    const updateNetwork = () => setOnline(navigator.onLine);
    const offerInstall = event => { event.preventDefault(); setInstallPrompt(event); };
    const onInstalled = () => { setInstalled(true); setInstallPrompt(null); setInstallMessage('HEATSAFE was added to this device.'); };
    window.addEventListener('online', updateNetwork);
    window.addEventListener('offline', updateNetwork);
    window.addEventListener('beforeinstallprompt', offerInstall);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('online', updateNetwork);
      window.removeEventListener('offline', updateNetwork);
      window.removeEventListener('beforeinstallprompt', offerInstall);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);
  async function install() {
    if (!installPrompt || installing) return;
    const prompt = installPrompt;
    setInstallPrompt(null);
    setInstalling(true);
    try {
      await prompt.prompt();
      const choice = await prompt.userChoice;
      setInstallMessage(choice.outcome === 'accepted' ? 'Installation requested. Follow your browser’s instructions.' : 'Installation cancelled. You can continue using HEATSAFE in this browser.');
    } catch { setInstallMessage('Installation is unavailable. Use your browser’s Add to Home Screen option if supported.'); }
    finally { setInstalling(false); }
  }
  return <MobileAppContext.Provider value={{ online, installed, installAvailable: Boolean(installPrompt), installing, installMessage, install }}>
    {!online && <p className="network-notice" role="status">Device offline. Live readings and changes require a server connection; actions are not queued.</p>}
    {children}
  </MobileAppContext.Provider>;
}
export const useMobileApp = () => useContext(MobileAppContext);
