// Se ejecuta en cada marco: en el iframe de YouTube mete el bloqueador y la gráfica de sonido;
// en la ventana de Onda expone un puente pequeño para Discord.
const { contextBridge, ipcRenderer, webFrame } = require('electron');

if (/(^|\.)(youtube\.com|youtube-nocookie\.com)$/.test(location.hostname)) {
  const code = ipcRenderer.sendSync('onda:yt-adblock');
  if (code) webFrame.executeJavaScript(code).catch(() => {});
} else if (window === window.top && location.origin === ipcRenderer.sendSync('onda:origin')) {
  contextBridge.exposeInMainWorld('ondaDesktop', {
    discord: ipcRenderer.sendSync('onda:discord-enabled'),
    setActivity: (a) => ipcRenderer.send('onda:activity', a),
    // Ventana minimizada u oculta: Onda deja de dibujar animaciones (la música sigue)
    onHidden: (cb) => {
      if (typeof cb !== 'function') return;
      ipcRenderer.on('onda:hidden', (_e, hidden) => cb(!!hidden));
    },
  });
}
