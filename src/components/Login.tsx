import { useState } from 'react';
import { clientIdFromEnv, getClientId, login, redirectUri, setClientId } from '../lib/auth';
import { InstallButton } from './InstallSection';

export function Login({ error }: { error?: string | null }) {
  const [id, setId] = useState(getClientId());
  const [err, setErr] = useState(error ?? null);
  const fromEnv = clientIdFromEnv();

  const go = async () => {
    try {
      if (!fromEnv) setClientId(id);
      await login();
    } catch (e) {
      setErr((e as Error).message);
    }
  };

  return (
    <main className="login">
      <img src="/icon.svg" alt="" width={96} height={96} />
      <h1>Onda</h1>
      <p className="muted">Tu música de Spotify, en el PC y en el móvil.</p>

      {!fromEnv && (
        <label className="field">
          <span>Client ID de Spotify</span>
          <input value={id} onChange={(e) => setId(e.target.value)} placeholder="p. ej. 1a2b3c…" spellCheck={false} />
        </label>
      )}

      <button className="btn btn-primary btn-lg" onClick={go} disabled={!fromEnv && !id.trim()}>
        Entrar con Spotify
      </button>
      {err && <p className="error">{err}</p>}

      <details className="hint">
        <summary>¿Primera vez? Configuración del dashboard</summary>
        <p>
          En <b>developer.spotify.com/dashboard</b> → tu app → <i>Settings</i> → <i>Redirect URIs</i>, añade
          exactamente:
        </p>
        <code>{redirectUri()}</code>
        <p className="muted">Hace falta Spotify Premium y estar en la lista de usuarios de la app.</p>
      </details>
      <InstallButton compact />
    </main>
  );
}
