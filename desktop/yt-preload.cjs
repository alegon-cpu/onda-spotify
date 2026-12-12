// Se ejecuta en cada marco (también en el iframe del reproductor de YouTube).
const { ipcRenderer, webFrame } = require('electron');

if (/(^|\.)(youtube\.com|youtube-nocookie\.com)$/.test(location.hostname)) {
  const code = ipcRenderer.sendSync('onda:yt-adblock');
  if (code) webFrame.executeJavaScript(code).catch(() => {});
}
