import { useState } from 'react';
import { settingsStore } from '../lib/store';

/** Formulario para pegar la API key de YouTube cuando no viene en el despliegue. */
export function ApiKeySetup() {
  const [key, setKey] = useState('');
  return (
    <div className="card-box setup">
      <h3>Conecta la búsqueda de YouTube</h3>
      <p className="muted small">
        Para buscar canciones hace falta una API key gratuita de la <b>YouTube Data API v3</b> (Google Cloud).
        También puedes pegar directamente enlaces de YouTube o YouTube Music cuando la tengas.
      </p>
      <label className="field">
        <span>API key</span>
        <input value={key} onChange={(e) => setKey(e.target.value)} placeholder="AIza…" aria-label="API key de YouTube" spellCheck={false} />
      </label>
      <button className="btn btn-primary" disabled={!key.trim()} onClick={() => settingsStore.set((s) => ({ ...s, apiKey: key.trim() }))}>
        Guardar
      </button>
    </div>
  );
}
