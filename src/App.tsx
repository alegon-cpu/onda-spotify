import { useEffect, useState } from 'react';
import { api, type Me } from './lib/api';
import { handleCallback, isLoggedIn, logout } from './lib/auth';
import { useSettings } from './lib/settings';
import { usePlayback } from './hooks/usePlayback';
import { useMediaSession } from './hooks/useMediaSession';
import { Login } from './components/Login';
import { PlayerBar } from './components/PlayerBar';
import { DeviceSheet } from './components/DeviceSheet';
import { RemoteHint } from './components/RemoteHint';
import { UpdatePrompt } from './components/UpdatePrompt';
import { GearIcon, LibraryIcon, SearchIcon } from './components/Icons';
import { SearchView } from './views/SearchView';
import { LibraryView } from './views/LibraryView';
import { SettingsView } from './views/SettingsView';

type Tab = 'search' | 'library' | 'settings';

export default function App() {
  const [authed, setAuthed] = useState(isLoggedIn());
  const [authError, setAuthError] = useState<string | null>(null);
  const [checking, setChecking] = useState(window.location.pathname === '/callback');

  useEffect(() => {
    const out = () => setAuthed(false);
    window.addEventListener('onda:logout', out);
    return () => window.removeEventListener('onda:logout', out);
  }, []);

  useEffect(() => {
    if (window.location.pathname !== '/callback') return;
    handleCallback()
      .then(() => setAuthed(true))
      .catch((e: Error) => setAuthError(e.message))
      .finally(() => setChecking(false));
  }, []);

  return (
    <>
      {checking ? (
        <main className="login">
          <p className="muted">Conectando con Spotify…</p>
        </main>
      ) : authed ? (
        <Main onLogout={() => (logout(), setAuthed(false))} />
      ) : (
        <Login error={authError} />
      )}
      <UpdatePrompt />
    </>
  );
}

function Main({ onLogout }: { onLogout: () => void }) {
  const [tab, setTab] = useState<Tab>('library');
  const [settings, update] = useSettings();
  const [me, setMe] = useState<Me | null>(null);
  const [devicesOpen, setDevicesOpen] = useState(false);
  const [hintDismissed, setHintDismissed] = useState(false);
  const pb = usePlayback(settings.mode, true);

  useMediaSession(pb.state, pb.controls, settings.lockScreenControls);

  useEffect(() => {
    api.me().then(setMe).catch(() => {});
  }, []);

  const useRemote = () => {
    update({ mode: 'remote' });
    pb.dismissStall();
    setDevicesOpen(true);
  };

  const hint =
    settings.mode === 'browser' && !hintDismissed
      ? pb.stalled
        ? 'stalled'
        : pb.sdkStatus === 'error'
          ? 'sdk'
          : null
      : null;

  return (
    <div className="app">
      <header className="topbar">
        <img src="/icon.svg" alt="" width={28} height={28} />
        <strong>Onda</strong>
        <span className="mode-pill" onClick={() => setDevicesOpen(true)}>
          {settings.mode === 'remote' ? 'Modo mando' : pb.sdkStatus === 'ready' ? 'Este dispositivo' : 'Conectando…'}
        </span>
      </header>

      {hint && (
        <RemoteHint
          reason={hint}
          detail={pb.sdkError}
          onUseRemote={useRemote}
          onDismiss={() => {
            setHintDismissed(true);
            pb.dismissStall();
          }}
        />
      )}
      {pb.error && <p className="error inline">{pb.error}</p>}

      <main className="content">
        {tab === 'search' && <SearchView pb={pb} />}
        {tab === 'library' && <LibraryView pb={pb} />}
        {tab === 'settings' && (
          <SettingsView
            me={me}
            settings={settings}
            update={(p) => {
              update(p);
              setHintDismissed(false);
            }}
            onLogout={onLogout}
          />
        )}
      </main>

      <PlayerBar pb={pb} onDevices={() => setDevicesOpen(true)} />

      <nav className="tabs">
        <button className={tab === 'search' ? 'on' : ''} onClick={() => setTab('search')}>
          <SearchIcon /> <span>Buscar</span>
        </button>
        <button className={tab === 'library' ? 'on' : ''} onClick={() => setTab('library')}>
          <LibraryIcon /> <span>Biblioteca</span>
        </button>
        <button className={tab === 'settings' ? 'on' : ''} onClick={() => setTab('settings')}>
          <GearIcon /> <span>Ajustes</span>
        </button>
      </nav>

      {devicesOpen && (
        <DeviceSheet
          pb={pb}
          mode={settings.mode}
          setMode={(m) => {
            update({ mode: m });
            setHintDismissed(false);
          }}
          onClose={() => setDevicesOpen(false)}
        />
      )}
    </div>
  );
}
