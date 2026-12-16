// Se ejecuta en cada marco: en el iframe de YouTube mete el bloqueador y la gráfica de sonido;
// en la ventana de Onda expone un puente pequeño para Discord.
const { contextBridge, ipcRenderer, webFrame } = require('electron');

if (/(^|\.)(youtube\.com|youtube-nocookie\.com)$/.test(location.hostname)) {
  const code = ipcRenderer.sendSync('onda:yt-adblock');
  if (code) webFrame.executeJavaScript(code).catch(() => {});
} else if (window === window.top && location.origin === ipcRenderer.sendSync('onda:origin')) {
  contextBridge.exposeInMainWorld('ondaDesktop', {
    discord: ipcRenderer.sendSync('onda:discord-enabled'),
    // Actualizar también la app: baja el instalador nuevo y Onda se reabre actualizada
    installUpdate: (url, onProgress) => {
      const h = (_e, pct) => typeof onProgress === 'function' && onProgress(pct);
      ipcRenderer.on('onda:update-progress', h);
      return ipcRenderer.invoke('onda:install-update', String(url)).finally(() => ipcRenderer.removeListener('onda:update-progress', h));
    },
    setActivity: (a) => ipcRenderer.send('onda:activity', a),
    // 2.2.0+: bandeja del sistema, atajos y mini reproductor
    setNowPlaying: (a) => ipcRenderer.send('onda:now', a),
    onMedia: (cb) => {
      if (typeof cb !== 'function') return;
      ipcRenderer.on('onda:media', (_e, cmd) => cb(String(cmd)));
    },
    setMini: (on) => ipcRenderer.send('onda:mini', !!on),
    onMini: (cb) => {
      if (typeof cb !== 'function') return;
      ipcRenderer.on('onda:mini', (_e, on) => cb(!!on));
    },
    setCloseToTray: (on) => ipcRenderer.send('onda:close-to-tray', !!on),
    // Ventana minimizada u oculta: Onda deja de dibujar animaciones (la música sigue)
    onHidden: (cb) => {
      if (typeof cb !== 'function') return;
      ipcRenderer.on('onda:hidden', (_e, hidden) => cb(!!hidden));
    },
    // Otra ventana delante (jugando, trabajando…): fuera animaciones de adorno
    onFocus: (cb) => {
      if (typeof cb !== 'function') return;
      ipcRenderer.on('onda:focused', (_e, f) => cb(!!f));
    },
  });
}
