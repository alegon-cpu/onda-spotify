// Discord Rich Presence: muestra en tu perfil de Discord la canción que suena en Onda
// ("Escuchando Onda", con portada, artista y barra de tiempo). Solo funciona si Discord está abierto.
const { Client } = require('@xhayper/discord-rpc');

// ID de la aplicación "Onda" creada en https://discord.com/developers/applications
const CLIENT_ID = process.env.ONDA_DISCORD_ID || '1581366469105549404';
const ICON = 'https://onda-spotify.vercel.app/pwa-512x512.png';

let client = null;
let ready = false;
let connecting = false;
let pending = null; // última actividad pedida
let retry = 0;
let retryMs = 30000; // con Discord cerrado se reintenta cada vez más espaciado (hasta 5 min)

function connect() {
  if (!CLIENT_ID || connecting || ready) return;
  connecting = true;
  client = new Client({ clientId: CLIENT_ID });
  client.on('ready', () => {
    ready = true;
    retryMs = 30000;
    connecting = false;
    void flush();
  });
  client.on('disconnected', () => {
    ready = false;
    scheduleRetry();
  });
  client.login().catch(() => {
    connecting = false;
    ready = false;
    scheduleRetry(); // Discord cerrado: se reintenta en un rato
  });
}

function scheduleRetry() {
  clearTimeout(retry);
  retry = setTimeout(connect, retryMs);
  retryMs = Math.min(retryMs * 2, 5 * 60 * 1000);
}

const cut = (s, n = 120) => (s && s.length > n ? s.slice(0, n - 1) + '…' : s || '');

async function flush() {
  if (!ready || !client || !client.user) return;
  const a = pending;
  try {
    if (!a || !a.playing) {
      await client.user.clearActivity();
      return;
    }
    const now = Date.now();
    const start = now - (a.positionMs || 0);
    await client.user.setActivity({
      type: 2, // "Escuchando"
      name: 'Onda',
      details: cut(a.title) || 'Música',
      state: cut(a.artist) || undefined,
      statusDisplayType: 2, // en la lista de miembros se ve el título de la canción
      startTimestamp: start,
      endTimestamp: a.durationMs ? start + a.durationMs : undefined,
      largeImageKey: a.cover && /^https:\/\//.test(a.cover) ? a.cover : ICON,
      largeImageText: cut(a.album || a.title),
      smallImageKey: ICON,
      smallImageText: 'Onda',
      buttons: a.url ? [{ label: 'Escuchar en Onda', url: a.url }] : undefined,
    });
  } catch {
    /* Discord ignoró la actividad: no pasa nada */
  }
}

let lastKey = '';
let lastStart = 0;
let debounce = 0;
/** Recibe el estado del reproductor desde la ventana (solo se reenvía si cambia algo o hay un salto). */
function update(a) {
  pending = a && typeof a === 'object' ? a : null;
  const key = pending ? `${!!pending.playing}|${pending.title}|${pending.artist}` : '';
  const start = pending ? Date.now() - (pending.positionMs || 0) : 0;
  if (key === lastKey && Math.abs(start - lastStart) < 4000) return;
  lastKey = key;
  lastStart = start;
  connect();
  clearTimeout(debounce);
  debounce = setTimeout(() => void flush(), 600);
}

function stop() {
  clearTimeout(retry);
  try {
    if (ready && client && client.user) void client.user.clearActivity();
    if (client) void client.destroy();
  } catch {}
}

module.exports = { update, stop, enabled: () => !!CLIENT_ID };
