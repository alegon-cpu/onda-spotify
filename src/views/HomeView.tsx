import { Welcome } from '../components/Welcome';
import { useEffect, useState } from 'react';
import { appHidden, onVisibility } from '../lib/visibility';
import { useAccount } from '../lib/cloud';
import { buildHome, cachedHome, type Shelf as ShelfT } from '../lib/recs';
import { favoritesStore, playlistsStore, playsStore, settingsStore, useStore } from '../lib/store';
import { Shelf, TrackCard, ArtistCard, AlbumCard, MixCard } from '../components/Media';
import { Skeleton } from '../components/Hero';
import { useRouter } from '../hooks/useRouter';
import { usePlayerCtx } from '../hooks/usePlayerContext';
import { art } from '../lib/types';
import { HeartIcon, SearchIcon } from '../components/Icons';

function greeting() {
  const h = new Date().getHours();
  if (h < 6) return 'Buenas noches';
  if (h < 13) return 'Buenos días';
  if (h < 21) return 'Buenas tardes';
  return 'Buenas noches';
}

export function HomeView() {
  const [shelves, setShelves] = useState<ShelfT[] | null>(cachedHome());
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<'all' | 'music' | 'artists'>('all');
  const plays = useStore(playsStore);
  const favs = useStore(favoritesStore);
  const lists = useStore(playlistsStore);
  const { greetingName: localName } = useStore(settingsStore);
  const { profile } = useAccount();
  const greetingName = localName || profile?.name?.split(' ')[0] || '';
  const { go } = useRouter();
  const { controls } = usePlayerCtx();

  // Inicio se recalcula al escuchar algo nuevo, pero no con el móvil bloqueado o Onda escondida
  // (nadie lo ve y gasta batería y datos): se hace una vez al volver a mirarla.
  const [shown, setShown] = useState(!appHidden());
  useEffect(() => onVisibility(() => setShown(!appHidden())), []);
  const [builtFor, setBuiltFor] = useState(-1);
  useEffect(() => {
    const n = plays.length;
    if (!shown || builtFor === n) return;
    let alive = true;
    buildHome()
      .then((s) => alive && (setShelves(s), setError(null), setBuiltFor(n)))
      .catch((e: Error) => alive && setError(e.message));
    return () => {
      alive = false;
    };
  }, [plays.length, shown]); // eslint-disable-line react-hooks/exhaustive-deps

  // Accesos rápidos: favoritos + listas + mixes
  const mixes = shelves?.find((s) => s.kind === 'mixes');
  const quick: { key: string; label: string; img?: string; node?: React.ReactNode; onClick: () => void }[] = [
    { key: 'liked', label: 'Tus favoritos', node: <div className="quick-liked"><HeartIcon size={22} /></div>, onClick: () => go({ name: 'liked' }) },
    ...lists.slice(0, 3).map((p) => ({ key: p.id, label: p.name, img: p.tracks[0] ? art(p.tracks[0]) : undefined, onClick: () => go({ name: 'playlist', id: p.id }) })),
    ...(mixes?.kind === 'mixes' ? mixes.items.slice(0, 5).map((m) => ({ key: m.key, label: m.title, img: m.image, onClick: () => go({ name: 'mix', key: m.key, title: m.title }) })) : []),
  ].slice(0, 8);

  const visible = (shelves ?? []).filter((s) => filter === 'all' || (filter === 'artists' ? s.kind === 'artists' : s.kind !== 'artists'));

  return (
    <div className="home">
      <header className="home-head">
        <h1>
          {greeting()}
          {greetingName ? `, ${greetingName}` : ''}
        </h1>
        <button className="round-btn mobile-only" onClick={() => go({ name: 'search' })} aria-label="Buscar">
          <SearchIcon size={20} />
        </button>
      </header>

      <div className="chips">
        {(
          [
            ['all', 'Todo'],
            ['music', 'Música'],
            ['artists', 'Artistas'],
          ] as const
        ).map(([k, l]) => (
          <button key={k} className={`chip ${filter === k ? 'on' : ''}`} onClick={() => setFilter(k)}>
            {l}
          </button>
        ))}
      </div>

      <div className="quick-grid">
        {quick.map((q) => (
          <button key={q.key} className="quick" onClick={q.onClick}>
            {q.node ?? (q.img ? <img src={q.img} alt="" /> : <div className="quick-ph grad">✦</div>)}
            <span>{q.label}</span>
          </button>
        ))}
        {favs.length > 0 && (
          <button className="quick shuffle" onClick={() => controls.playList([...favs].sort(() => Math.random() - 0.5), 0, 'Tus favoritos')}>
            <div className="quick-ph">🔀</div>
            <span>Aleatorio de favoritos</span>
          </button>
        )}
      </div>

      {!plays.length && <Welcome onStart={() => go({ name: 'search' })} />}

      {!shelves && !error && (
        <>
          <Skeleton />
          <Skeleton />
        </>
      )}
      {error && !shelves && <p className="error">No se pudo cargar el inicio: {error}</p>}

      {visible.map((s) => (
        <Shelf key={s.id} title={s.title} subtitle={s.subtitle}>
          {s.kind === 'tracks' && s.items.map((t, i) => <TrackCard key={i} t={t} list={s.items} index={i} source={s.title} />)}
          {s.kind === 'artists' && s.items.map((a) => <ArtistCard key={a.id} a={a} />)}
          {s.kind === 'albums' && s.items.map((a) => <AlbumCard key={a.id} a={a} />)}
          {s.kind === 'mixes' && s.items.map((m) => <MixCard key={m.key} mix={m} />)}
        </Shelf>
      ))}
    </div>
  );
}
