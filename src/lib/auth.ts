// Login con Spotify usando Authorization Code + PKCE (sin backend).
const AUTH_URL = 'https://accounts.spotify.com/authorize';
const TOKEN_URL = 'https://accounts.spotify.com/api/token';

const SCOPES = [
  'streaming',
  'user-read-email',
  'user-read-private',
  'user-read-playback-state',
  'user-modify-playback-state',
  'user-read-currently-playing',
  'playlist-read-private',
  'playlist-read-collaborative',
  'user-library-read',
].join(' ');

const K = {
  clientId: 'onda.clientId',
  verifier: 'onda.pkceVerifier',
  state: 'onda.pkceState',
  token: 'onda.token',
};

interface StoredToken {
  access_token: string;
  refresh_token: string;
  expires_at: number; // ms epoch
}

/** Redirect URI dinámica: sirve igual en local y en producción. */
export const redirectUri = () => window.location.origin + '/callback';

export function getClientId(): string {
  return (import.meta.env.VITE_SPOTIFY_CLIENT_ID || localStorage.getItem(K.clientId) || '').trim();
}

export function setClientId(id: string) {
  localStorage.setItem(K.clientId, id.trim());
}

export const clientIdFromEnv = () => Boolean(import.meta.env.VITE_SPOTIFY_CLIENT_ID);

function randomString(len = 64) {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~';
  const bytes = crypto.getRandomValues(new Uint8Array(len));
  return Array.from(bytes, (b) => chars[b % chars.length]).join('');
}

async function sha256base64url(input: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  return btoa(String.fromCharCode(...new Uint8Array(digest)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

export async function login() {
  const clientId = getClientId();
  if (!clientId) throw new Error('Falta el Client ID de Spotify');
  const verifier = randomString(64);
  const state = randomString(16);
  localStorage.setItem(K.verifier, verifier);
  localStorage.setItem(K.state, state);
  const params = new URLSearchParams({
    response_type: 'code',
    client_id: clientId,
    scope: SCOPES,
    redirect_uri: redirectUri(),
    code_challenge_method: 'S256',
    code_challenge: await sha256base64url(verifier),
    state,
  });
  window.location.assign(`${AUTH_URL}?${params}`);
}

function saveToken(json: { access_token: string; refresh_token?: string; expires_in: number }) {
  const prev = readToken();
  const token: StoredToken = {
    access_token: json.access_token,
    refresh_token: json.refresh_token ?? prev?.refresh_token ?? '',
    expires_at: Date.now() + (json.expires_in - 60) * 1000,
  };
  localStorage.setItem(K.token, JSON.stringify(token));
  return token;
}

function readToken(): StoredToken | null {
  try {
    return JSON.parse(localStorage.getItem(K.token) || 'null');
  } catch {
    return null;
  }
}

/** Procesa /callback. Devuelve true si el login terminó bien. */
export async function handleCallback(): Promise<boolean> {
  const params = new URLSearchParams(window.location.search);
  const code = params.get('code');
  const state = params.get('state');
  const error = params.get('error');
  const verifier = localStorage.getItem(K.verifier);
  const expected = localStorage.getItem(K.state);
  window.history.replaceState({}, '', '/');
  if (error) throw new Error(`Spotify rechazó el acceso: ${error}`);
  if (!code || !verifier || state !== expected) throw new Error('Respuesta de login no válida, prueba otra vez.');

  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: redirectUri(),
      client_id: getClientId(),
      code_verifier: verifier,
    }),
  });
  localStorage.removeItem(K.verifier);
  localStorage.removeItem(K.state);
  if (!res.ok) throw new Error('No se pudo completar el login con Spotify.');
  saveToken(await res.json());
  return true;
}

let refreshing: Promise<StoredToken | null> | null = null;

async function refresh(): Promise<StoredToken | null> {
  const t = readToken();
  if (!t?.refresh_token) return null;
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: t.refresh_token,
      client_id: getClientId(),
    }),
  });
  if (!res.ok) {
    logout();
    return null;
  }
  return saveToken(await res.json());
}

export async function getAccessToken(force = false): Promise<string | null> {
  const t = readToken();
  if (!t) return null;
  if (!force && Date.now() < t.expires_at) return t.access_token;
  refreshing ??= refresh().finally(() => (refreshing = null));
  return (await refreshing)?.access_token ?? null;
}

export const isLoggedIn = () => Boolean(readToken());

export function logout() {
  localStorage.removeItem(K.token);
}
