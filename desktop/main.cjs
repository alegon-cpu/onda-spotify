// Onda para PC: abre la app web en su propia ventana y bloquea los anuncios.
const { app, BrowserWindow, Menu, Tray, globalShortcut, ipcMain, nativeImage, screen, session, shell } = require('electron');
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

// Actualizar la app: baja el instalador nuevo (solo de GitHub, donde se publican las versiones de
// Onda), lo ejecuta en silencio y Onda se vuelve a abrir sola ya actualizada.
const UPDATE_PREFIX = 'https://github.com/alegon-cpu/onda-spotify/';
let updating = false;
ipcMain.handle('onda:install-update', async (e, url) => {
  if (new URL(e.senderFrame?.url || 'about:blank').origin !== APP_ORIGIN) throw new Error('No permitido');
  if (typeof url !== 'string' || !url.startsWith(UPDATE_PREFIX)) throw new Error('Dirección de descarga no válida.');
  if (updating) return;
  updating = true;
  try {
    const res = await fetch(url, { redirect: 'follow' });
    if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
    const total = Number(res.headers.get('content-length')) || 0;
    const file = path.join(app.getPath('temp'), 'Onda-Setup-update.exe');
    const out = fs.createWriteStream(file);
    let got = 0;
    let last = -1;
    for await (const chunk of res.body) {
      got += chunk.length;
      if (!out.write(chunk)) await new Promise((r) => out.once('drain', r));
      const pct = total ? Math.floor((got * 100) / total) : -1;
      if (pct !== last && !e.sender.isDestroyed()) {
        last = pct;
        e.sender.send('onda:update-progress', pct);
      }
    }
    await new Promise((r, j) => out.end((err) => (err ? j(err) : r())));
    if (total && got !== total) throw new Error('La descarga llegó incompleta.');
    // Primero se cierra Onda del todo y luego se instala: un ayudante oculto espera a que este
    // proceso termine, ejecuta el instalador en silencio (/S) y este vuelve a abrir Onda (--force-run).
    // Así nunca hay que cerrarla a mano.
    const q = (x) => `'${String(x).replace(/'/g, "''")}'`;
    const ps = [
      `try { Wait-Process -Id ${process.pid} -Timeout 15 -ErrorAction Stop } catch {}`,
      // y a que se cierren también sus procesos de ayuda (pantalla, sonido…)
      `try { Get-Process -Name 'Onda' -ErrorAction Stop | Wait-Process -Timeout 10 -ErrorAction Stop } catch {}`,
      `Start-Process -FilePath ${q(file)} -ArgumentList '/S','--force-run' -Wait`,
      // por si el instalador no la abriera: se abre aquí (si ya está abierta, no pasa nada)
      `Start-Sleep -Seconds 2`,
      `if (-not (Get-Process -Name 'Onda' -ErrorAction SilentlyContinue)) { Start-Process -FilePath ${q(process.execPath)} }`,
    ].join('; ');
    require('node:child_process')
      .spawn(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'), ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-ExecutionPolicy', 'Bypass', '-Command', ps], {
        detached: true,
        stdio: 'ignore',
        windowsHide: true,
      })
      .unref();
    // cerrar ya y del todo (sin esperas de la página ni de la bandeja)
    quitting = true;
    saveWinState(true);
    discord.stop();
    tray?.destroy();
    setTimeout(() => app.exit(0), 300);
  } catch (err) {
    updating = false;
    throw new Error('No se pudo descargar la app nueva: ' + (err?.message || err));
  }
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

// La ventana se abre exactamente como se dejó: mismo sitio y tamaño, maximizada o a pantalla completa
const STATE_FILE = () => path.join(app.getPath('userData'), 'window.json');
function loadWinState() {
  try {
    const s = JSON.parse(fs.readFileSync(STATE_FILE(), 'utf8'));
    const b = s.bounds;
    // solo si sigue cabiendo en alguna pantalla (por si se quitó un monitor)
    const fits = b && screen.getAllDisplays().some((d) => {
      const a = d.workArea;
      return b.x < a.x + a.width - 80 && b.x + b.width > a.x + 80 && b.y >= a.y - 20 && b.y < a.y + a.height - 60;
    });
    return { bounds: fits ? b : null, maximized: !!s.maximized, fullscreen: !!s.fullscreen };
  } catch {
    return { bounds: null, maximized: false, fullscreen: false };
  }
}
let saveTimer = 0;
function saveWinState(now) {
  clearTimeout(saveTimer);
  const write = () => {
    if (!win || win.isDestroyed() || mini) return; // el mini reproductor no cuenta como «cómo la dejé»
    const s = {
      // el tamaño «normal» (el de antes de maximizar), para volver a él al desmaximizar
      bounds: win.isMaximized() || win.isFullScreen() || win.isMinimized() ? win.getNormalBounds() : win.getBounds(),
      maximized: win.isMaximized(),
      fullscreen: win.isFullScreen(),
    };
    try {
      fs.writeFileSync(STATE_FILE(), JSON.stringify(s));
    } catch {}
  };
  if (now) write();
  else saveTimer = setTimeout(write, 800);
}

let win;
function createWindow() {
  const saved = loadWinState();
  win = new BrowserWindow({
    width: saved.bounds?.width ?? 1280,
    height: saved.bounds?.height ?? 820,
    ...(saved.bounds ? { x: saved.bounds.x, y: saved.bounds.y } : {}),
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
  win.once('ready-to-show', () => {
    if (saved.fullscreen) win.setFullScreen(true);
    else if (saved.maximized) win.maximize();
    win.show();
  });
  for (const ev of ['resize', 'move', 'maximize', 'unmaximize', 'enter-full-screen', 'leave-full-screen']) win.on(ev, () => saveWinState(false));
  win.on('close', (e) => {
    saveWinState(true);
    // «Al cerrar, seguir en la bandeja»: la música sigue y la ventana se esconde
    if (closeToTray && !quitting && tray) {
      e.preventDefault();
      if (mini) setMini(false);
      win.hide();
    }
  });
  // Avisar a Onda cuando la ventana no se ve, para que no gaste dibujando (la música sigue sonando)
  const tellHidden = (hidden) => () => {
    if (!win.isDestroyed()) win.webContents.send('onda:hidden', hidden);
  };
  win.on('minimize', tellHidden(true));
  win.on('hide', tellHidden(true));
  win.on('restore', tellHidden(false));
  win.on('show', tellHidden(false));
  // Ventana en segundo plano (p. ej. jugando con Onda detrás): Onda quita los adornos animados
  const tellFocus = (f) => () => {
    if (!win.isDestroyed()) win.webContents.send('onda:focused', f);
  };
  win.on('blur', tellFocus(false));
  win.on('focus', tellFocus(true));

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

app.on('second-instance', showWin);

// ---------- Bandeja del sistema, atajos y mini reproductor ----------
let tray = null;
let quitting = false;
let closeToTray = false;
let mini = false;
let miniBack = null; // cómo estaba la ventana antes del mini reproductor
let now = null; // { playing, title, artist }

function showWin() {
  if (!win || win.isDestroyed()) return;
  if (win.isMinimized()) win.restore();
  if (!win.isVisible()) win.show();
  win.focus();
}
/** Manda una orden al reproductor de Onda: toggle, next o previous */
function media(cmd) {
  if (win && !win.isDestroyed()) win.webContents.send('onda:media', cmd);
}
function setMini(on) {
  if (!win || win.isDestroyed() || on === mini) return;
  if (on) {
    miniBack = { bounds: win.getBounds(), maximized: win.isMaximized(), fullscreen: win.isFullScreen() };
    if (win.isFullScreen()) win.setFullScreen(false);
    if (win.isMaximized()) win.unmaximize();
    mini = true;
    win.setMinimumSize(300, 96);
    // abajo a la derecha de la pantalla donde está la ventana
    const a = screen.getDisplayMatching(win.getBounds()).workArea;
    win.setBounds({ width: 380, height: 112, x: a.x + a.width - 396, y: a.y + a.height - 128 });
    win.setAlwaysOnTop(true, 'floating');
  } else {
    mini = false;
    win.setAlwaysOnTop(false);
    win.setMinimumSize(380, 560);
    if (miniBack) {
      win.setBounds(miniBack.bounds);
      if (miniBack.fullscreen) win.setFullScreen(true);
      else if (miniBack.maximized) win.maximize();
    }
    miniBack = null;
  }
  win.webContents.send('onda:mini', mini);
  updateTray();
}
function updateTray() {
  if (!tray) return;
  tray.setToolTip(now?.title ? `Onda: ${now.title} · ${now.artist}`.slice(0, 127) : 'Onda');
  tray.setContextMenu(
    Menu.buildFromTemplate([
      ...(now?.title ? [{ label: `${now.title} · ${now.artist}`.slice(0, 60), enabled: false }, { type: 'separator' }] : []),
      { label: now?.playing ? 'Pausar' : 'Reproducir', click: () => media('toggle') },
      { label: 'Siguiente', click: () => media('next') },
      { label: 'Anterior', click: () => media('previous') },
      { type: 'separator' },
      { label: mini ? 'Salir del mini reproductor' : 'Mini reproductor', click: () => (showWin(), setMini(!mini)) },
      { label: 'Abrir Onda', click: showWin },
      { type: 'separator' },
      { label: 'Cerrar Onda', click: () => ((quitting = true), app.quit()) },
    ]),
  );
}
function createTray() {
  try {
    const img = nativeImage.createFromPath(path.join(__dirname, 'build', 'icon.png')).resize({ width: 32, height: 32 });
    tray = new Tray(img);
    tray.on('click', () => (win?.isVisible() && !win.isMinimized() ? win.focus() : showWin()));
    tray.on('double-click', showWin);
    updateTray();
  } catch {
    tray = null;
  }
}
// Atajos que funcionan aunque Onda esté detrás (jugando, por ejemplo). Las teclas multimedia del
// teclado ya funcionan solas; estos son para teclados sin ellas.
function registerShortcuts() {
  const keys = { 'CommandOrControl+Alt+Space': 'toggle', 'CommandOrControl+Alt+Right': 'next', 'CommandOrControl+Alt+Left': 'previous' };
  for (const [k, cmd] of Object.entries(keys)) {
    try {
      globalShortcut.register(k, () => media(cmd));
    } catch {}
  }
}
const fromOnda = (e) => new URL(e.senderFrame?.url || 'about:blank').origin === APP_ORIGIN;
ipcMain.on('onda:now', (e, a) => {
  if (!fromOnda(e)) return;
  const next = a && a.title ? { playing: !!a.playing, title: String(a.title), artist: String(a.artist || '') } : null;
  if (JSON.stringify(next) === JSON.stringify(now)) return;
  now = next;
  updateTray();
});
ipcMain.on('onda:mini', (e, on) => fromOnda(e) && setMini(!!on));
ipcMain.on('onda:close-to-tray', (e, on) => {
  if (fromOnda(e)) closeToTray = !!on;
});

app.whenReady().then(async () => {
  Menu.setApplicationMenu(null);
  await enableAdblock(session.defaultSession);
  createWindow();
  createTray();
  registerShortcuts();
});

app.on('window-all-closed', () => app.quit());
app.on('before-quit', () => {
  quitting = true;
  discord.stop();
});
app.on('will-quit', () => globalShortcut.unregisterAll());
