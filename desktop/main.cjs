// Onda para PC: abre la app web en su propia ventana y bloquea los anuncios.
const { app, BrowserWindow, Menu, ipcMain, session, shell } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { ElectronBlocker } = require('@ghostery/adblocker-electron');
const discord = require('./discord.cjs');

const APP_URL = process.env.ONDA_URL || 'https://onda-spotify.vercel.app/';
const APP_ORIGIN = new URL(APP_URL).origin;
const LIST_MAX_AGE = 3 * 24 * 60 * 60 * 1000; // listas de bloqueo: se renuevan cada 3 días

app.setAppUserModelId('app.onda.desktop');
app.userAgentFallback = `${app.userAgentFallback} OndaApp/${app.getVersion()}`;
if (!app.requestSingleInstanceLock()) app.quit();

const ytScript =
  fs.readFileSync(path.join(__dirname, 'yt-adblock.js'), 'utf8') +
  '\n;\n' +
  fs.readFileSync(path.join(__dirname, 'yt-spectrum.js'), 'utf8');
ipcMain.on('onda:yt-adblock', (e) => {
  e.returnValue = ytScript;
});
// La ventana de Onda pregunta si es la app (para activar el puente con el escritorio).
ipcMain.on('onda:origin', (e) => {
  e.returnValue = APP_ORIGIN;
});
// Estado del reproductor → Discord Rich Presence.
ipcMain.on('onda:activity', (e, a) => {
  if (new URL(e.senderFrame?.url || 'about:blank').origin === APP_ORIGIN) discord.update(a);
});
ipcMain.on('onda:discord-enabled', (e) => {
  e.returnValue = discord.enabled();
});

async function enableAdblock(ses) {
  ses.registerPreloadScript({ type: 'frame', filePath: path.join(__dirname, 'yt-preload.cjs') });

  // (adblock-engine.bin era la caché de las listas completas: se borra)
  fs.rm(path.join(app.getPath('userData'), 'adblock-engine.bin'), { force: true }, () => {});
  const cache = path.join(app.getPath('userData'), 'adblock-ads.bin');
  try {
    if (Date.now() - fs.statSync(cache).mtimeMs > LIST_MAX_AGE) fs.rmSync(cache);
  } catch {}
  try {
    // Solo las listas de anuncios: las "completas" (rastreadores, cookies, molestias…) ocupaban
    // bastante más memoria y Onda solo abre YouTube, Deezer y Firebase.
    const blocker = await ElectronBlocker.fromPrebuiltAdsOnly(fetch, {
      path: cache,
      read: fs.promises.readFile,
      write: fs.promises.writeFile,
    });
    blocker.enableBlockingInSession(ses);
  } catch (err) {
    console.error('No se pudieron cargar las listas de bloqueo:', err);
  }
}

let win;
function createWindow() {
  win = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 380,
    minHeight: 560,
    title: 'Onda',
    backgroundColor: '#0e0d1a',
    icon: path.join(__dirname, 'build', 'icon.png'),
    autoHideMenuBar: true,
    // Barra de título propia (la dibuja la app, con "Onda"); los botones de Windows quedan encima.
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#00000000', symbolColor: '#d9d3ea', height: 40 },
    show: false,
    webPreferences: {
      contextIsolation: true,
      sandbox: true,
      nodeIntegrationInSubFrames: true, // para que el preload llegue al iframe de YouTube
      backgroundThrottling: false, // que la música no se corte al minimizar
      autoplayPolicy: 'no-user-gesture-required',
      spellcheck: false, // no hay donde escribir textos largos: el corrector solo gastaba memoria
    },
  });
  win.once('ready-to-show', () => win.show());
  // Avisar a Onda cuando la ventana no se ve, para que no gaste dibujando (la música sigue sonando)
  const tellHidden = (hidden) => () => {
    if (!win.isDestroyed()) win.webContents.send('onda:hidden', hidden);
  };
  win.on('minimize', tellHidden(true));
  win.on('hide', tellHidden(true));
  win.on('restore', tellHidden(false));
  win.on('show', tellHidden(false));

  // Enlaces externos: al navegador del sistema.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('http')) void shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (new URL(url).origin !== APP_ORIGIN) {
      e.preventDefault();
      void shell.openExternal(url);
    }
  });
  win.webContents.on('did-fail-load', (_e, code, _desc, url, isMainFrame) => {
    if (isMainFrame && code !== -3) {
      void win.loadURL(
        'data:text/html;charset=utf-8,' +
          encodeURIComponent(
            `<body style="background:#0b0915;color:#ddd;font-family:system-ui;display:grid;place-items:center;height:100vh;margin:0">
             <div style="text-align:center"><h2>Sin conexión</h2><p>Onda necesita internet.</p>
             <button onclick="location.href='${APP_URL}'" style="padding:10px 18px;border-radius:20px;border:0;cursor:pointer">Reintentar</button></div></body>`,
          ),
      );
    }
  });

  void win.loadURL(APP_URL);
}

app.on('second-instance', () => {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.focus();
});

app.whenReady().then(async () => {
  Menu.setApplicationMenu(null);
  await enableAdblock(session.defaultSession);
  createWindow();
});

app.on('window-all-closed', () => app.quit());
app.on('before-quit', () => discord.stop());
