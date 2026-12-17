import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { incoming, parseLink, PENDING_ROOM, PENDING_USER } from './lib/deepLink';
import { ErrorBoundary } from './components/ErrorBoundary';
import { OfflineBar } from './components/OfflineBar';
import { MoveBanner } from './components/MoveBanner';
import { MiniPlayer } from './components/MiniPlayer';
import { AskTextHost, askText } from './components/AskText';
import { ConnectBar } from './components/Connect';
import { TogetherBar, TogetherSync } from './components/Together';
import { position, usePlayer } from './hooks/usePlayer';
import { useConnected } from './hooks/useConnected';
import { startLinkedRefresh } from './lib/linked';
import { useMediaSession } from './hooks/useMediaSession';
import { RouterContext, useRouterState, type Tab } from './hooks/useRouter';
import { PlayerContext } from './hooks/usePlayerContext';
import { library, playlistsStore, favoritesStore, savedArtistsStore, settingsStore, updateSettings, useStore } from './lib/store';
import { desktop, isDesktopApp, isMobile } from './lib/device';
import { WinButtons } from './components/WinButtons';
import { Ambient } from './components/Ambient';
import { NO_ART } from './lib/types';
import { accentOf } from './lib/theme';
import { PlayerBar } from './components/PlayerBar';
import { NowPlayingPanel, NowPlayingScreen } from './components/NowPlaying';
import { VideoDock, VideoSlot } from './components/VideoDock';
import { UpdatePrompt } from './components/UpdatePrompt';
import { InstallButton } from './components/InstallSection';
import { ImportDialog, openImport } from './components/ImportDialog';
import { BackIcon, GearIcon, HeartIcon, FriendsIcon, HomeFillIcon, HomeIcon, ImportIcon, LibraryIcon, PlusIcon, SearchIcon, SparkIcon } from './components/Icons';
import { HomeView } from './views/HomeView';
// El resto de pantallas se cargan al abrirlas (o en un rato libre tras arrancar): Onda abre antes
/**
 * Si justo se ha publicado una versión nueva con la app abierta, los archivos de las pantallas
 * antiguas ya no están en el servidor: en vez de fallar, Onda se recarga (una vez) con la nueva.
 */
function safe<T>(load: () => Promise<T>) {
  return () =>
    load().catch((e) => {
      if (!sessionStorage.getItem('onda.chunkReload')) {
        sessionStorage.setItem('onda.chunkReload', '1');
        // guarda la canción y el segundo, y si sonaba, que siga sonando tras recargar
        if (!document.documentElement.classList.contains('idle')) localStorage.setItem('onda.resumeAfterUpdate', '1');
        window.dispatchEvent(new Event('pagehide'));
        location.reload();
        return new Promise<T>(() => {});
      }
      throw e;
    });
}
const raw = {
  search: () => import('./views/SearchView'),
  library: () => import('./views/LibraryView'),
  wrapped: () => import('./views/WrappedView'),
  settings: () => import('./views/SettingsView'),
  artist: () => import('./views/ArtistView'),
  album: () => import('./views/AlbumView'),
  collections: () => import('./views/CollectionViews'),
  friends: () => import('./views/FriendsView'),
  profile: () => import('./views/ProfileView'),
};
// al abrir una pantalla, con recarga si hace falta; la precarga de fondo nunca recarga
const views = Object.fromEntries(Object.entries(raw).map(([k, f]) => [k, safe(f as () => Promise<unknown>)])) as unknown as typeof raw;
// si se ha cargado bien, la próxima vez se puede volver a recargar
window.setTimeout(() => sessionStorage.removeItem('onda.chunkReload'), 30_000);
const SearchView = lazy(() => views.search().then((m) => ({ default: m.SearchView })));
const LibraryView = lazy(() => views.library().then((m) => ({ default: m.LibraryView })));
const WrappedView = lazy(() => views.wrapped().then((m) => ({ default: m.WrappedView })));
const SettingsView = lazy(() => views.settings().then((m) => ({ default: m.SettingsView })));
const ArtistView = lazy(() => views.artist().then((m) => ({ default: m.ArtistView })));
const AlbumView = lazy(() => views.album().then((m) => ({ default: m.AlbumView })));
const LikedView = lazy(() => views.collections().then((m) => ({ default: m.LikedView })));
const MixView = lazy(() => views.collections().then((m) => ({ default: m.MixView })));
const PlaylistView = lazy(() => views.collections().then((m) => ({ default: m.PlaylistView })));
const FriendsView = lazy(() => views.friends().then((m) => ({ default: m.FriendsView })));
const UserView = lazy(() => views.profile().then((m) => ({ default: m.UserView })));
const PublicListView = lazy(() => views.profile().then((m) => ({ default: m.PublicListView })));
// Precarga en segundo plano cuando la app ya se ve, para que luego cambiar de pantalla sea inmediato
const idle = (fn: () => void) => (typeof requestIdleCallback === 'function' ? requestIdleCallback(fn, { timeout: 8000 }) : setTimeout(fn, 4000));
idle(() => Object.values(raw).forEach((v) => void v().catch(() => {})));

import { findByUsername, newFollowersCount, shareNowPlaying, useAccount, useFollowers, whenAccountKnown } from './lib/cloud';
import { Avatar } from './components/Account';
import { Art } from './components/Art';
import { knownArt, setArtSaver } from './lib/artwork';
import { closeSheetsOnEscape, pressable } from './lib/a11y';

const TABS: { id: Tab; label: string; icon: typeof SearchIcon; active?: typeof SearchIcon }[] = [
  { id: 'home', label: 'Inicio', icon: HomeIcon, active: HomeFillIcon },
  { id: 'search', label: 'Buscar', icon: SearchIcon },
  { id: 'library', label: 'Biblioteca', icon: LibraryIcon },
  { id: 'wrapped', label: 'Tu Onda', icon: SparkIcon },
  { id: 'settings', label: 'Ajustes', icon: GearIcon },
];

export default function App() {
  const settings = useStore(settingsStore);
  const player = usePlayer('yt-host');
  // Con tu cuenta, la barra puede estar controlando otro aparato (Onda Connect)
  const connected = useConnected(player);
  // Listas enlazadas con Spotify, Deezer o YouTube: se mantienen al día mientras la app está abierta
  useEffect(() => startLinkedRefresh(), []);
  const router = useRouterState();
  const { route, tab, go, back } = router;
  useMediaSession(player, settings.lockScreenControls);
  const [full, setFull] = useState(false);
  const [panel, setPanel] = useState(() => localStorage.getItem('onda.panel') !== '0');
  const lists = useStore(playlistsStore);
  const favs = useStore(favoritesStore);
  const artists = useStore(savedArtistsStore);
  /** lo que se ve en la app (si se controla otro aparato, lo que suena allí) */
  const current = connected.state.current;
  /** lo que suena en ESTE aparato */
  const here = player.state.current;
  const account = useAccount();
  const newFollowers = newFollowersCount(useFollowers());

  // Lo que suena se comparte con tus amigos (si tienes cuenta y lo permites)
  const sharing = account.status === 'in' && account.profile?.share !== false;
  useEffect(closeSheetsOnEscape, []);
  useEffect(() => {
    if (!sharing) return;
    shareNowPlaying(here && player.state.isPlaying ? { title: here.title, artist: here.artist, cover: here.cover || here.thumb || '' } : null);
  }, [sharing, here, player.state.isPlaying]);

  // App de PC: bandeja del sistema (qué suena), atajos y mini reproductor
  useEffect(() => {
    desktop?.setNowPlaying?.(here ? { playing: player.state.isPlaying, title: here.title, artist: here.artist } : null);
  }, [here, player.state.isPlaying]);
  const ctlRef = useRef(player.controls);
  ctlRef.current = player.controls;
  useEffect(() => {
    desktop?.onMedia?.((cmd) => {
      const c = ctlRef.current;
      if (cmd === 'toggle') c.togglePlay();
      else if (cmd === 'next') void c.next();
      else if (cmd === 'previous') c.previous();
    });
    desktop?.onMini?.((on) => document.documentElement.classList.toggle('mini', on));
  }, []);
  useEffect(() => desktop?.setCloseToTray?.(!!settings.closeToTray), [settings.closeToTray]);

  // Discord Rich Presence (solo app de PC)
  const discordOn = !!desktop?.discord && settings.discord !== false;
  useEffect(() => {
    if (!desktop) return;
    const current = here;
    if (!discordOn || !current) return desktop.setActivity(null);
    const send = () =>
      desktop!.setActivity({
        playing: player.state.isPlaying,
        title: current.title,
        artist: current.artist,
        album: current.album,
        cover: knownArt(current) === NO_ART ? '' : knownArt(current),
        positionMs: position.get(),
        durationMs: player.state.durationMs || current.durationMs,
        url: current.id ? `https://www.youtube.com/watch?v=${current.id}` : undefined,
      });
    send();
    // la app de PC solo reenvía a Discord si hay un salto en la canción
    return position.subscribe(send);
  }, [discordOn, here, player.state.isPlaying, player.state.durationMs]);

  // Ahorro: con poca batería (y sin cargar) se quitan los efectos más pesados
  const [lowBattery, setLowBattery] = useState(false);
  const [saver, setSaver] = useState(false);
  // En el móvil el visualizador viene apagado (es lo que más batería gasta con la pantalla
  // encendida). Una sola vez: si luego lo vuelves a encender, se queda como lo dejes.
  useEffect(() => {
    if (!isMobile || localStorage.getItem('onda.vizMobileOff')) return;
    localStorage.setItem('onda.vizMobileOff', '1');
    if (settingsStore.get().visualizer !== 'off') updateSettings({ visualizer: 'off' });
  }, []);
  useEffect(() => {
    type Battery = EventTarget & { level: number; charging: boolean };
    const nav = navigator as Navigator & { getBattery?: () => Promise<Battery> };
    if (!nav.getBattery) return;
    let bat: Battery | null = null;
    const check = () => {
      if (!bat) return;
      setLowBattery(!bat.charging && bat.level <= 0.3);
      setSaver(!bat.charging && bat.level <= 0.2);
    };
    void nav.getBattery().then((b) => {
      bat = b;
      check();
      b.addEventListener('levelchange', check);
      b.addEventListener('chargingchange', check);
    }).catch(() => {});
    return () => {
      bat?.removeEventListener('levelchange', check);
      bat?.removeEventListener('chargingchange', check);
    };
  }, []);

  // Tema
  useEffect(() => {
    const { a, b } = accentOf(settings.accent, settings.customAccent);
    const r = document.documentElement;
    r.style.setProperty('--accent', a);
    r.style.setProperty('--accent-2', b);
    r.classList.toggle('compact', settings.compact);
    r.classList.toggle('calm', settings.reduceMotion);
    r.classList.toggle('lite', isMobile || lowBattery);
    // modo ahorro (batería baja): sin visualizador, sin fondo animado y portadas más pequeñas
    r.classList.toggle('saver', saver);
    setArtSaver(saver);
    r.classList.toggle('desktop-app', isDesktopApp);
  }, [settings.accent, settings.customAccent, settings.compact, settings.reduceMotion, lowBattery, saver]);

  // Tema claro u oscuro (o el del sistema, y cambia solo si lo cambias en el sistema)
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: light)');
    const apply = () => {
      const light = settings.theme === 'light' || (settings.theme === 'system' && mq.matches);
      document.documentElement.classList.toggle('light', light);
      document.querySelector('meta[name=theme-color]')?.setAttribute('content', light ? '#f5f3fa' : '#120f22');
    };
    apply();
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [settings.theme]);

  // Sin música, el fondo se queda quieto: si no, la tarjeta gráfica redibuja sin parar sin que pase nada
  const playingNow = player.state.isPlaying;
  useEffect(() => {
    document.documentElement.classList.toggle('idle', !playingNow);
  }, [playingNow]);

  // Al elegir una canción solo empieza a sonar: la pantalla Reproduciendo se abre tocando la barra de abajo
  const value = connected;

  // Se ha abierto Onda con un enlace compartido: la canción se pone; la sala lleva a Amigos
  const ready = player.state.ready;
  const [linkSeq, setLinkSeq] = useState(0);
  useEffect(() => {
    // app de Android ya abierta: le llega el enlace sin recargar la página
    (window as unknown as { __ondaOpen?: (href: string) => void }).__ondaOpen = (href) => {
      Object.assign(incoming, parseLink(href));
      setLinkSeq((n) => n + 1);
    };
  }, []);
  useEffect(() => {
    if (!ready) return;
    if (incoming.song) {
      connected.controls.playList([incoming.song], 0, 'Compartida contigo');
      incoming.song = null;
    }
    if (incoming.room) {
      sessionStorage.setItem(PENDING_ROOM, incoming.room);
      incoming.room = null;
      go({ name: 'friends' });
    } else if (incoming.list) {
      const id = incoming.list;
      incoming.list = null;
      go({ name: 'publist', id });
    } else if (incoming.user) {
      const u = incoming.user;
      incoming.user = null;
      // con cuenta: se abre su perfil; sin cuenta, Amigos con su @ listo para cuando entres
      void whenAccountKnown()
        .then((acc) => (acc.status === 'in' ? findByUsername(u) : null))
        .then((p) => {
          if (p) return go({ name: 'user', uid: p.uid });
          sessionStorage.setItem(PENDING_USER, u);
          go({ name: 'friends' });
        })
        .catch(() => {
          sessionStorage.setItem(PENDING_USER, u);
          go({ name: 'friends' });
        });
    }
  }, [ready, linkSeq]); // eslint-disable-line react-hooks/exhaustive-deps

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
      const c = connected.controls;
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
        c.setVolume(connected.state.volume + 5); // el tope (100 % o 200 % en las apps) lo pone setVolume
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        c.setVolume(Math.max(0, connected.state.volume - 5));
      } else if (e.key.toLowerCase() === 'l' && connected.state.current) library.toggleFav(connected.state.current);
      else if (e.key.toLowerCase() === 'f' && connected.state.current) setFull((f) => !f);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [go, connected.controls, connected.state.volume, connected.state.current]);

  const isTab = ['home', 'search', 'library', 'wrapped', 'settings', 'friends'].includes(route.name);
  const showPanel = !!current && panel && !full;

  return (
    <RouterContext.Provider value={router}>
      <PlayerContext.Provider value={value}>
        <Ambient track={current} />
        <div className={`app ${current ? 'has-player' : ''} ${showPanel ? 'with-panel' : ''}`}>
          {isDesktopApp && (
            <header className="titlebar">
              <button className="titlebar-brand" onClick={() => go({ name: 'home' })} aria-label="Ir a Inicio">
                <img src="/icon.svg" alt="" width={18} height={18} />
                <span>Onda</span>
              </button>
              {current && (
                <span className="titlebar-now">
                  {current.title}
                  <span className="muted">{current.artist}</span>
                </span>
              )}
              <WinButtons />
            </header>
          )}
          {/* Barra lateral (ordenador) */}
          <aside className="sidebar">
            <div className="brand" {...pressable('Onda: ir a Inicio')} onClick={() => go({ name: 'home' })}>
              <img src="/icon.svg" alt="" width={30} height={30} />
              <strong>Onda</strong>
            </div>
            <nav className="side-nav">
              {TABS.map(({ id, label, icon: Icon, active: Active }) => (
                <button key={id} className={tab === id ? 'on' : ''} onClick={() => go({ name: id })}>
                  {tab === id && Active ? <Active size={22} /> : <Icon size={22} />} <span>{label}</span>
                </button>
              ))}
              <button className={tab === 'friends' ? 'on' : ''} onClick={() => go({ name: 'friends' })}>
                {account.profile ? <Avatar profile={account.profile} size={22} /> : <FriendsIcon size={22} />} <span>Amigos</span>
                {newFollowers > 0 && (
                  <span className="nav-badge" aria-label={`${newFollowers} te han añadido`}>
                    {newFollowers}
                  </span>
                )}
              </button>
            </nav>
            <div className="side-lib">
              <div className="side-lib-head">
                <span>Tu biblioteca</span>
                <button className="icon-btn sm" title="Importar lista" aria-label="Importar lista" onClick={openImport}>
                  <ImportIcon size={18} />
                </button>
                <button
                  className="icon-btn sm"
                  title="Crear lista"
                  aria-label="Crear lista"
                  onClick={() => {
                    void askText({ title: 'Nueva lista', value: `Mi lista ${lists.length + 1}`, ok: 'Crear' }).then((name) => name && go({ name: 'playlist', id: library.createPlaylist(name).id }));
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
                    {p.tracks[0] ? <Art t={p.tracks[0]} className="side-art" /> : <span className="side-art placeholder">♪</span>}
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
              <ErrorBoundary>
              <Suspense fallback={<div className="view-loading" aria-busy="true" />}>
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
              {route.name === 'friends' && <FriendsView />}
              {route.name === 'user' && <UserView uid={route.uid} />}
              {route.name === 'publist' && <PublicListView id={route.id} />}
              </Suspense>
              </ErrorBoundary>
            </div>
          </main>

          {showPanel && <NowPlayingPanel onClose={togglePanel} />}

          {current && !full && settings.showVideo && (
            <div className="mobile-video">
              <VideoSlot />
            </div>
          )}

          <ConnectBar />
          <TogetherSync />
          <TogetherBar />
          <OfflineBar />
          <MoveBanner />
          {desktop?.setMini && <MiniPlayer />}
          <PlayerBar onOpen={() => setFull(true)} panelOpen={showPanel} onTogglePanel={togglePanel} />

          {/* Menú inferior (móvil) */}
          <nav className="tabs">
            {TABS.map(({ id, label, icon: Icon, active: Active }) => (
              <button key={id} className={tab === id ? 'on' : ''} onClick={() => go({ name: id })}>
                {tab === id && Active ? <Active size={24} /> : <Icon size={24} />}
                <span>{label}</span>
                {/* en el móvil, Amigos está dentro de Ajustes */}
                {id === 'settings' && newFollowers > 0 && <span className="nav-badge">{newFollowers}</span>}
              </button>
            ))}
          </nav>

          {full && <NowPlayingScreen onClose={() => setFull(false)} />}
          <VideoDock active={!!current} hostId="yt-host" />
          <UpdatePrompt />
          <ImportDialog />
          <AskTextHost />
        </div>
      </PlayerContext.Provider>
    </RouterContext.Provider>
  );
}
