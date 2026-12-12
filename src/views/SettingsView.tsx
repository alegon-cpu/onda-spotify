import { useRef, useState } from 'react';
import { InstallButton } from '../components/InstallSection';
import { exportData, importData, settingsStore, useStore } from '../lib/store';
import { apiKeyFromEnv } from '../lib/youtube';
import { isIOS, isMobile } from '../lib/device';

export function SettingsView() {
  const settings = useStore(settingsStore);
  const update = (p: Partial<typeof settings>) => settingsStore.set((s) => ({ ...s, ...p }));
  const [msg, setMsg] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const download = () => {
    const blob = new Blob([exportData()], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `onda-copia-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  };

  return (
    <section className="settings">
      <h2>Ajustes</h2>

      <div className="card-box">
        <h4>Reproducción</h4>
        <label className="switch">
          <input type="checkbox" checked={settings.lockScreenControls} onChange={(e) => update({ lockScreenControls: e.target.checked })} />
          <span>Controles en pantalla de bloqueo y teclas multimedia</span>
        </label>
        <p className="muted small">
          La música se reproduce con el reproductor oficial de YouTube, que tiene que verse en pantalla.
          {isMobile && ' En el móvil se para al bloquear la pantalla o cambiar de app: es una limitación de YouTube para webs.'}
        </p>
      </div>

      <div className="card-box">
        <h4>YouTube</h4>
        {apiKeyFromEnv() ? (
          <p className="muted small">La API key viene configurada en el despliegue.</p>
        ) : (
          <label className="field">
            <span>API key (YouTube Data API v3)</span>
            <input value={settings.apiKey} onChange={(e) => update({ apiKey: e.target.value.trim() })} placeholder="AIza…" spellCheck={false} />
          </label>
        )}
        <p className="muted small">Las búsquedas se guardan 7 días para no gastar el cupo gratuito (unas 100 búsquedas nuevas al día).</p>
      </div>

      <div className="card-box">
        <h4>Tus datos</h4>
        <p className="muted small">Favoritos, listas y estadísticas se guardan en este dispositivo. Pásalos a otro con una copia.</p>
        <div className="row">
          <button className="btn btn-ghost btn-sm" onClick={download}>
            Exportar copia
          </button>
          <button className="btn btn-ghost btn-sm" onClick={() => fileRef.current?.click()}>
            Importar copia
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            hidden
            onChange={async (e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              try {
                importData(await f.text());
                setMsg('Copia importada ✔');
              } catch (err) {
                setMsg((err as Error).message);
              }
              e.target.value = '';
            }}
          />
        </div>
        {msg && <p className="small">{msg}</p>}
      </div>

      <div className="card-box">
        <h4>Instalar</h4>
        <InstallButton />
      </div>

      <div className="card-box">
        <h4>Acerca de</h4>
        <p>
          Versión <b>{__APP_VERSION__}</b>
        </p>
        <p className="muted small">Dispositivo: {isMobile ? (isIOS ? 'iPhone/iPad' : 'móvil') : 'ordenador'}</p>
      </div>
    </section>
  );
}
