import { useState } from 'react';
import { usePlayer } from './hooks/usePlayer';
import { useMediaSession } from './hooks/useMediaSession';
import { settingsStore, useStore } from './lib/store';
import { PlayerBar } from './components/PlayerBar';
import { UpdatePrompt } from './components/UpdatePrompt';
import { InstallButton } from './components/InstallSection';
import { GearIcon, LibraryIcon, SearchIcon, SparkIcon } from './components/Icons';
import { SearchView } from './views/SearchView';
import { LibraryView } from './views/LibraryView';
import { WrappedView } from './views/WrappedView';
import { SettingsView } from './views/SettingsView';

type Tab = 'search' | 'library' | 'wrapped' | 'settings';

const TABS: { id: Tab; label: string; icon: typeof SearchIcon }[] = [
  { id: 'search', label: 'Buscar', icon: SearchIcon },
  { id: 'library', label: 'Biblioteca', icon: LibraryIcon },
  { id: 'wrapped', label: 'Tu Onda', icon: SparkIcon },
  { id: 'settings', label: 'Ajustes', icon: GearIcon },
];

export default function App() {
  const [tab, setTab] = useState<Tab>('search');
  const settings = useStore(settingsStore);
  const player = usePlayer('yt-host');
  useMediaSession(player, settings.lockScreenControls);

  return (
    <div className="app">
      <header className="topbar">
        <img src="/icon.svg" alt="" width={28} height={28} />
        <strong>Onda</strong>
        <span className="spacer" />
        <InstallButton compact />
      </header>

      {/* Reproductor oficial de YouTube: debe estar visible mientras suena */}
      <div className={`dock ${player.state.current ? '' : 'empty'}`}>
        <div id="yt-host" />
      </div>

      {player.state.error && <p className="error inline">{player.state.error}</p>}

      <main className="content">
        {tab === 'search' && <SearchView player={player} />}
        {tab === 'library' && <LibraryView player={player} />}
        {tab === 'wrapped' && <WrappedView />}
        {tab === 'settings' && <SettingsView />}
      </main>

      <PlayerBar player={player} />

      <nav className="tabs">
        {TABS.map(({ id, label, icon: Icon }) => (
          <button key={id} className={tab === id ? 'on' : ''} onClick={() => setTab(id)}>
            <Icon /> <span>{label}</span>
          </button>
        ))}
      </nav>

      <UpdatePrompt />
    </div>
  );
}
