import { useCallback, useEffect, useState } from 'react';
import { usePlayer } from './hooks/usePlayer';
import { useMediaSession } from './hooks/useMediaSession';
import { RouterContext, useRouterState, type Tab } from './hooks/useRouter';
import { PlayerContext } from './hooks/usePlayerContext';
import { library, playlistsStore, favoritesStore, savedArtistsStore, settingsStore, useStore } from './lib/store';
import { isMobile } from './lib/device';
import { art } from './lib/types';
import { PlayerBar } from './components/PlayerBar';
import { NowPlayingPanel, NowPlayingScreen } from './components/NowPlaying';
import { VideoDock, VideoSlot } from './components/VideoDock';
import { UpdatePrompt } from './components/UpdatePrompt';
import { InstallButton } from './components/InstallSection';
import { BackIcon, GearIcon, HeartIcon, HomeFillIcon, HomeIcon, LibraryIcon, PlusIcon, SearchIcon, SparkIcon } from './components/Icons';
import { HomeView } from './views/HomeView';
import { SearchView } from './views/SearchView';
import { LibraryView } from './views/LibraryView';
import { WrappedView } from './views/WrappedView';
import { SettingsView } from './views/SettingsView';
import { ArtistView } from './views/ArtistView';
import { AlbumView } from './views/AlbumView';
import { LikedView, MixView, PlaylistView } from './views/CollectionViews';

const TABS: { id: Tab; label: string; icon: typeof SearchIcon; active?: typeof SearchIcon }[] = [
  { id: 'home', label: 'Inicio', icon: HomeIcon, active: HomeFillIcon },
  { id: 'search', label: 'Buscar', icon: SearchIcon },
  { id: 'library', label: 'Biblioteca', icon: LibraryIcon },
  { id: 'wrapped', label: 'Tu Onda', icon: SparkIcon },
  { id: 'settings', label: 'Ajustes', icon: GearIcon },
];

const ACCENT: Record<string, [string, string]> = {
  violeta: ['#8b5cf6', '#22d3ee'],
  oceano: ['#0ea5e9', '#34d399'],
  atardecer: ['#f97316', '#ec4899'],
  bosque: ['#22c55e', '#a3e635'],
  rosa: ['#ec4899', '#a78bfa'],
  oro: ['#f59e0b', '#fde047'],
};

export default function App() {
  const settings = useStore(settingsStore);
  const player = usePlayer('yt-host');
  const router = useRouterState();
  const { route, tab, go, back } = router;
  useMediaSession(player, settings.lockScreenControls);
  const [full, setFull] = useState(false);
  const [panel, setPanel] = useState(() => localStorage.getItem('onda.panel') !== '0');
  const lists = useStore(playlistsStore);
  const favs = useStore(favoritesStore);
  const artists = useStore(savedArtistsStore);
  const current = player.state.current;

  // Tema
  useEffect(() => {
    const [a, b] = ACCENT[settings.accent] ?? ACCENT.violeta;
    const r = document.documentElement;
    r.style.setProperty('--accent', a);
    r.style.setProperty('--accent-2', b);
    r.classList.toggle('compact', settings.compact);
    r.classList.toggle('calm', settings.reduceMotion);
  }, [settings.accent, settings.compact, settings.reduceMotion]);

  // En el móvil, al empezar algo nuevo se abre la pantalla Reproduciendo (como las apps de música)
  const playList = player.controls.playList;
  const ctrl = {
    ...player.controls,
    playList: (...args: Parameters<typeof playList>) => {
      playList(...args);
      if (isMobile && !full) setFull(true);
    },
  };
  const value = { state: player.state, controls: ctrl };

  const togglePanel = useCallback(() => {
    setPanel((p) => {
      localStorage.setItem('onda.panel', p ? '0' : '1');
      return !p;
    });
  }, []);

  // Atajos de teclado (ordenador)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (el.closest('input, textarea, select, [contenteditable]')) return;
      const c = player.controls;
      if ((e.key === 'k' && (e.ctrlKey || e.metaKey)) || e.key === '/') {
        e.preventDefault();
        go({ name: 'search' });
      } else if (e.code === 'Space') {
        e.preventDefault();
        c.togglePlay();
      } else if (e.key === 'ArrowRight' && e.shiftKey) void c.next();
      else if (e.key === 'ArrowLeft' && e.shiftKey) c.previous();
      else if (e.key === 'ArrowRight') c.skip(10000);
      else if (e.key === 'ArrowLeft') c.skip(-10000);
      else if (e.key === 'ArrowUp') {
        e.preventDefault();
        c.setVolume(Math.min(100, player.state.volume + 5));
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        c.setVolume(Math.max(0, player.state.volume - 5));
      } else if (e.key.toLowerCase() === 'l' && player.state.current) library.toggleFav(player.state.current);
      else if (e.key.toLowerCase() === 'f' && player.state.current) setFull((f) => !f);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [go, player.controls, player.state.volume, player.state.current]);

  const isTab = ['home', 'search', 'library', 'wrapped', 'settings'].includes(route.name);
  const showPanel = !!current && panel && !full;

  return (
    <RouterContext.Provider value={router}>
      <PlayerContext.Provider value={value}>
        <div className={`app ${current ? 'has-player' : ''} ${showPanel ? 'with-panel' : ''}`}>
          {/* Barra lateral (ordenador) */}
          <aside className="sidebar">
            <div className="brand" onClick={() => go({ name: 'home' })}>
              <img src="/icon.svg" alt="" width={30} height={30} />
              <strong>Onda</strong>
            </div>
            <nav className="side-nav">
              {TABS.map(({ id, label, icon: Icon, active: Active }) => (
                <button key={id} className={tab === id ? 'on' : ''} onClick={() => go({ name: id })}>
                  {tab === id && Active ? <Active size={22} /> : <Icon size={22} />} <span>{label}</span>
                </button>
              ))}
            </nav>
            <div className="side-lib">
              <div className="side-lib-head">
                <span>Tu biblioteca</span>
                <button
                  className="icon-btn sm"
                  title="Crear lista"
                  aria-label="Crear lista"
                  onClick={() => {
                    const name = window.prompt('Nombre de la nueva lista', `Mi lista ${lists.length + 1}`);
                    if (name?.trim()) go({ name: 'playlist', id: library.createPlaylist(name.trim()).id });
                  }}
                >
                  <PlusIcon size={18} />
                </button>
              </div>
              <div className="side-lib-list">
                <button className={`side-item ${route.name === 'liked' ? 'on' : ''}`} onClick={() => go({ name: 'liked' })}>
                  <span className="side-art liked-cover">
                    <HeartIcon size={16} />
                  </span>
                  <span className="side-text">
                    <span>Tus favoritos</span>
                    <small>{favs.length} canciones</small>
                  </span>
                </button>
                {lists.map((p) => (
                  <button key={p.id} className={`side-item ${route.name === 'playlist' && route.id === p.id ? 'on' : ''}`} onClick={() => go({ name: 'playlist', id: p.id })}>
                    {p.tracks[0] ? <img className="side-art" src={art(p.tracks[0])} alt="" /> : <span className="side-art placeholder">♪</span>}
                    <span className="side-text">
                      <span>{p.name}</span>
                      <small>Lista · {p.tracks.length}</small>
                    </span>
                  </button>
                ))}
                {artists.map((a) => (
                  <button key={a.id} className={`side-item ${route.name === 'artist' && route.id === a.id ? 'on' : ''}`} onClick={() => go({ name: 'artist', id: a.id })}>
                    <img className="side-art round" src={a.image} alt="" />
                    <span className="side-text">
                      <span>{a.name}</span>
                      <small>Artista</small>
                    </span>
                  </button>
                ))}
              </div>
            </div>
            {current && !showPanel && !full && <VideoSlot className="side-video" />}
            <InstallButton compact />
          </aside>

          <main className="content">
            <div className="content-top">
              {!isTab && (
                <button className="round-btn" onClick={back} aria-label="Atrás">
                  <BackIcon size={20} />
                </button>
              )}
              <span className="spacer" />
            </div>
            {player.state.error && (
              <p className="error inline" role="alert">
                {player.state.error}
              </p>
            )}
            <div className="view" key={JSON.stringify(route)}>
              {route.name === 'home' && <HomeView />}
              {route.name === 'search' && <SearchView />}
              {route.name === 'library' && <LibraryView />}
              {route.name === 'wrapped' && <WrappedView />}
              {route.name === 'settings' && <SettingsView />}
              {route.name === 'artist' && <ArtistView id={route.id} />}
              {route.name === 'album' && <AlbumView id={route.id} />}
              {route.name === 'mix' && <MixView mixKey={route.key} title={route.title} />}
              {route.name === 'playlist' && <PlaylistView id={route.id} />}
              {route.name === 'liked' && <LikedView />}
            </div>
          </main>

          {showPanel && <NowPlayingPanel onClose={togglePanel} />}

          {current && !full && (
            <div className="mobile-video">
              <VideoSlot />
            </div>
          )}

          <PlayerBar onOpen={() => setFull(true)} panelOpen={showPanel} onTogglePanel={togglePanel} />

          {/* Menú inferior (móvil) */}
          <nav className="tabs">
            {TABS.map(({ id, label, icon: Icon, active: Active }) => (
              <button key={id} className={tab === id ? 'on' : ''} onClick={() => go({ name: id })}>
                {tab === id && Active ? <Active size={24} /> : <Icon size={24} />}
                <span>{label}</span>
              </button>
            ))}
          </nav>

          {full && <NowPlayingScreen onClose={() => setFull(false)} />}
          <VideoDock active={!!current} hostId="yt-host" />
          <UpdatePrompt />
        </div>
      </PlayerContext.Provider>
    </RouterContext.Provider>
  );
}
