// Prueba: abre un vídeo incrustado de YouTube con y sin bloqueo y comprueba si salen anuncios.
// Uso: npx electron selftest.cjs [on|off]
const { app, BrowserWindow, session, ipcMain, net } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const http = require('node:http');
const { ElectronBlocker } = require('@ghostery/adblocker-electron');
const mode = process.argv.includes('off') ? 'off' : 'on';
const VIDEOS = (process.env.VIDS || 'kJQP7kiw5Fk,JGwWNGJdvx8,RgKAFK5djSk').split(',');

const ytScript = fs.readFileSync(path.join(__dirname, 'yt-adblock.js'), 'utf8');
ipcMain.on('onda:yt-adblock', (e) => (e.returnValue = ytScript));

const page = (id) => `<!doctype html><body style="margin:0"><div id=p></div><script src="https://www.youtube.com/iframe_api"></script>
<script>function onYouTubeIframeAPIReady(){window.pl=new YT.Player('p',{host:'https://www.youtube-nocookie.com',width:640,height:360,videoId:'${id}',
playerVars:{playsinline:1,rel:0,controls:0,iv_load_policy:3,origin:location.origin},events:{onReady:e=>{e.target.mute();e.target.playVideo()}}})}</script>`;

const ev = (f, code) => Promise.race([f.executeJavaScript(code), new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 3000))]);
app.on('window-all-closed', () => {});
app.whenReady().then(async () => {
  const ses = session.fromPartition('test-' + mode);
  let blocked = 0;
  if (mode === 'on') {
    ses.registerPreloadScript({ type: 'frame', filePath: path.join(__dirname, 'yt-preload.cjs') });
    const b = await ElectronBlocker.fromPrebuiltFull(fetch);
    b.enableBlockingInSession(ses);
    b.on('request-blocked', () => blocked++);
  }
  for (const id of VIDEOS) {
    const win = new BrowserWindow({ width: 700, height: 420, show: false, focusable: false, skipTaskbar: true, webPreferences: { session: ses, sandbox: true, contextIsolation: true, nodeIntegrationInSubFrames: true, autoplayPolicy: 'no-user-gesture-required' } });
    await win.loadURL('https://onda-spotify.vercel.app/').catch((e) => console.log('load', e.message));
    // Reproductor de prueba metido en la propia página de la app (mismo origen y referer que la app real).
    await win.webContents.executeJavaScript(`(() => {
      const d = document.createElement('div'); d.id = 'p'; d.style.cssText = 'position:fixed;left:0;top:0;width:640px;height:360px;z-index:99999';
      document.body.appendChild(d);
      const make = () => { window.pl = new YT.Player('p', { host: 'https://www.youtube-nocookie.com', width: 640, height: 360, videoId: '${id}',
        playerVars: { playsinline: 1, rel: 0, controls: 0, iv_load_policy: 3, origin: location.origin },
        events: { onReady: (e) => { e.target.mute(); e.target.playVideo(); } } }); };
      const w = setInterval(() => { if (window.YT && YT.Player) { clearInterval(w); make(); } }, 200);
    })()`);
    let adSeen = false, injected = false, playing = false;
    for (let t = 0; t < 15; t++) {
      await new Promise((r) => setTimeout(r, 1000));
      for (const f of win.webContents.mainFrame.framesInSubtree) {
        if (!f.url.includes(id)) continue;
        try {
          const r = await ev(f, `({inj:!!window.__ondaAdblock, ad:!!document.querySelector('.ad-showing'), t:(document.querySelector('video')||{}).currentTime||0})`);
          injected ||= r.inj; adSeen ||= r.ad; playing ||= r.t > 1;
        } catch {}
      }
    }
    const st = await ev(win.webContents, `(window.pl&&pl.getPlayerState&&pl.getPlayerState())`).catch(e=>String(e)); const txt = [];for (const f of win.webContents.mainFrame.framesInSubtree){ if(/youtube/.test(f.url)) txt.push(f.url.slice(0,80)+" :: "+(await ev(f, "document.body.innerText.slice(0,120)").catch(()=>"?")).replace(/\n/g," ")); } console.log(st, txt);
    console.log(`[${mode}] ${id}: script=${injected} anuncio_visto=${adSeen} reproduce=${playing}`);
    win.destroy();
  }
  console.log(`[${mode}] peticiones bloqueadas: ${blocked}`);
  app.quit();
});
