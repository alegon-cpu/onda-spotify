import { InstallButton } from '../components/InstallSection';
import type { Me } from '../lib/api';
import { redirectUri } from '../lib/auth';
import { isIOS, isMobile } from '../lib/device';
import type { Settings } from '../lib/settings';

interface Props {
  me: Me | null;
  settings: Settings;
  update: (p: Partial<Settings>) => void;
  onLogout: () => void;
}

export function SettingsView({ me, settings, update, onLogout }: Props) {
  return (
    <section className="settings">
      <h2>Ajustes</h2>

      <div className="card-box">
        <h4>Cuenta</h4>
        <p>
          {me ? (
            <>
              {me.display_name} · <span className="muted">{me.product === 'premium' ? 'Premium' : me.product}</span>
            </>
          ) : (
            'Cargando…'
          )}
        </p>
        <button className="btn btn-ghost btn-sm" onClick={onLogout}>
          Cerrar sesión
        </button>
      </div>

      <div className="card-box">
        <h4>Reproducción</h4>
        <div className="segmented">
          <button className={settings.mode === 'browser' ? 'on' : ''} onClick={() => update({ mode: 'browser' })}>
            Sonar en este dispositivo
          </button>
          <button className={settings.mode === 'remote' ? 'on' : ''} onClick={() => update({ mode: 'remote' })}>
            Modo mando
          </button>
        </div>
        <p className="muted small">
          El modo mando controla la app oficial de Spotify.
          {isIOS && ' En iPhone suele ir mejor: Safari puede cortar el audio en segundo plano.'}
        </p>
        <label className="switch">
          <input
            type="checkbox"
            checked={settings.lockScreenControls}
            onChange={(e) => update({ lockScreenControls: e.target.checked })}
          />
          <span>Controles en pantalla de bloqueo y teclas multimedia</span>
        </label>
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
        <p className="muted small">
          Dispositivo: {isMobile ? (isIOS ? 'iPhone/iPad' : 'móvil') : 'ordenador'} · Redirect URI: {redirectUri()}
        </p>
      </div>
    </section>
  );
}
