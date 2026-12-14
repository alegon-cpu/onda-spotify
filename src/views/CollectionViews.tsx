// Páginas de listas: mixes, favoritos y listas propias.
import { appHidden } from '../lib/visibility';
import { useEffect, useState } from 'react';
import { askText } from '../components/AskText';
import { ago, linkPlaylist, linkState, refreshIfStale, refreshPlaylist, sourceName } from '../lib/linked';
import { buildMix, cachedHome, hueOf, recommendForList } from '../lib/recs';
import { Art } from '../components/Art';
import type { Playlist } from '../lib/types';
import { favoritesStore, library, playlistsStore, useStore } from '../lib/store';
import { art, trackKey, type Track } from '../lib/types';
import { Hero, Loading } from '../components/Hero';
import { TrackRows } from '../components/TrackRow';
import { MixCover } from '../components/Media';
import { usePlayerCtx } from '../hooks/usePlayerContext';
import { useRouter } from '../hooks/useRouter';
import { HeartIcon, PlayIcon, ShuffleIcon } from '../components/Icons';
import { fmtTime } from '../lib/format';

function Actions({ tracks, source, children }: { tracks: Track[]; source: string; children?: React.ReactNode }) {
  const { controls } = usePlayerCtx();
  return (
    <>
      <button className="big-play" onClick={() => controls.playList(tracks, 0, source)} disabled={!tracks.length} aria-label="Reproducir">
        <PlayIcon size={28} />
      </button>
      <button className="round-btn" onClick={() => controls.playList([...tracks].sort(() => Math.random() - 0.5), 0, source)} disabled={!tracks.length} aria-label="Aleatorio">
        <ShuffleIcon size={20} />
      </button>
      {children}
    </>
  );
}

const fold = (x: string) => x.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

type SortMode = 'custom' | 'recent' | 'oldest' | 'title' | 'artist' | 'album' | 'duration';
const SORTS: [SortMode, string][] = [
  ['custom', 'Orden de la lista'],
  ['recent', 'Añadidas recientemente'],
  ['oldest', 'Añadidas hace más tiempo'],
  ['title', 'Título (A-Z)'],
  ['artist', 'Artista (A-Z)'],
  ['album', 'Álbum (A-Z)'],
  ['duration', 'Duración'],
];
const SORT_KEY = 'onda.listSort';
function readSorts(): Record<string, SortMode> {
  try {
    return JSON.parse(localStorage.getItem(SORT_KEY) || '{}');
  } catch {
    return {};
  }
}
const cmp = (a = '', b = '') => a.localeCompare(b, 'es', { sensitivity: 'base', numeric: true });

/** Orden en que se ven las canciones (índices de la lista original). */
function sortedOrder(tracks: Track[], mode: SortMode, newestLast: boolean) {
  const order = tracks.map((_, i) => i);
  // canciones guardadas antes de que se apuntara la fecha: cuenta su posición en la lista
  const added = (i: number) => tracks[i].addedAt ?? (newestLast ? i : tracks.length - i);
  const by: Record<SortMode, ((a: number, b: number) => number) | null> = {
    custom: null,
    recent: (a, b) => added(b) - added(a),
    oldest: (a, b) => added(a) - added(b),
    title: (a, b) => cmp(tracks[a].title, tracks[b].title),
    artist: (a, b) => cmp(tracks[a].artist, tracks[b].artist) || cmp(tracks[a].album, tracks[b].album) || cmp(tracks[a].title, tracks[b].title),
    album: (a, b) => cmp(tracks[a].album, tracks[b].album) || cmp(tracks[a].title, tracks[b].title),
    duration: (a, b) => tracks[a].durationMs - tracks[b].durationMs,
  };
  const f = by[mode];
  return f ? order.sort(f) : order;
}

/** Canciones de una lista con buscador (título, artista o álbum) y varias formas de ordenarlas. */
export function FilteredRows({ listId, tracks, source, onRemove, removeLabel, newestLast = true }: { listId: string; tracks: Track[]; source: string; onRemove?: (t: Track) => void; removeLabel?: string; newestLast?: boolean }) {
  const { controls } = usePlayerCtx();
  const [q, setQ] = useState('');
  const [mode, setModeState] = useState<SortMode>(() => readSorts()[listId] ?? 'custom');
  useEffect(() => setModeState(readSorts()[listId] ?? 'custom'), [listId]);
  const setMode = (m: SortMode) => {
    setModeState(m);
    const all = readSorts();
    if (m === 'custom') delete all[listId];
    else all[listId] = m;
    localStorage.setItem(SORT_KEY, JSON.stringify(all));
    window.dispatchEvent(new Event('onda:prefs')); // se guarda en tu cuenta
  };
  const order = sortedOrder(tracks, mode, newestLast);
  const words = fold(q).split(/\s+/).filter(Boolean);
  const idx = order.filter((i) => {
    if (!words.length) return true;
    const t = tracks[i];
    const hay = fold(`${t.title} ${t.artist} ${t.album ?? ''}`);
    return words.every((w) => hay.includes(w));
  });
  const shown = idx.map((i) => tracks[i]);
  return (
    <>
      {tracks.length > 1 && (
        <div className="list-search">
          <label className="list-sort">
            <span className="sr-only">Ordenar por</span>
            <select value={mode} onChange={(e) => setMode(e.target.value as SortMode)} aria-label="Ordenar por">
              {SORTS.map(([m, label]) => (
                <option key={m} value={m}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          {tracks.length > 5 && <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={`Buscar en ${tracks.length} canciones`}
            aria-label="Buscar en la lista"
          />}
          {q && <span className="muted small">{idx.length ? `${idx.length} de ${tracks.length}` : 'Ninguna coincide'}</span>}
        </div>
      )}
      <TrackRows
        tracks={shown}
        numbered
        source={source}
        // al tocar una canción suena la lista entera, en el orden elegido, desde ella
        onPlay={(i) => controls.playList(order.map((k) => tracks[k]), order.indexOf(idx[i]), source)}
        onRemove={onRemove}
        removeLabel={removeLabel}
      />
    </>
  );
}

const duration = (ts: Track[]) => {
  const ms = ts.reduce((s, t) => s + t.durationMs, 0);
  return ms ? `, ${fmtTime(ms)}` : '';
};

export function MixView({ mixKey, title }: { mixKey: string; title?: string }) {
  const [tracks, setTracks] = useState<Track[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const home = cachedHome();
  const meta = home?.flatMap((s) => (s.kind === 'mixes' ? s.items : [])).find((m) => m.key === mixKey);
  const name = title ?? meta?.title ?? 'Mix';

  useEffect(() => {
    setTracks(null);
    buildMix(mixKey).then(setTracks).catch((e: Error) => setError(e.message));
  }, [mixKey]);

  const isGenre = mixKey.startsWith('genre:') || mixKey === 'chart';
  return (
    <div className="page">
      <Hero
        imageNode={<MixCover mix={{ title: name, image: meta?.image, hue: meta?.hue ?? hueOf(name) }} size="lg" />}
        image={meta?.image}
        seed={name}
        kicker={isGenre ? 'Selección' : 'Mix personalizado'}
        title={name}
        meta={meta?.subtitle ?? (tracks ? `${tracks.length} canciones${duration(tracks)}` : '')}
      >
        <Actions tracks={tracks ?? []} source={name} />
      </Hero>
      {error && <p className="error">{error}</p>}
      {!tracks && !error && <Loading label="Preparando tu mix…" />}
      {tracks && (
        <section className="block">
          <TrackRows tracks={tracks} numbered source={name} />
        </section>
      )}
    </div>
  );
}

export function LikedView() {
  const favs = useStore(favoritesStore);
  return (
    <div className="page">
      <Hero
        imageNode={
          <div className="liked-cover">
            <HeartIcon size={64} />
          </div>
        }
        seed="favoritos"
        kicker="Lista"
        title="Tus favoritos"
        meta={`${favs.length} canciones${duration(favs)}`}
      >
        <Actions tracks={favs} source="Tus favoritos" />
      </Hero>
      {!favs.length && <p className="muted block">Pulsa ♥ en cualquier canción para guardarla aquí.</p>}
      <section className="block">
        <FilteredRows listId="liked" newestLast={false} tracks={favs} source="Tus favoritos" onRemove={(t) => library.toggleFav(t)} removeLabel="Quitar de favoritos" />
      </section>
    </div>
  );
}

export function PlaylistView({ id }: { id: string }) {
  const lists = useStore(playlistsStore);
  const { back } = useRouter();
  const p = lists.find((x) => x.id === id);
  const linking = !!useStore(linkState)[id]?.busy;
  useEffect(() => refreshIfStale(id), [id]);
  if (!p) return <p className="muted">Esta lista ya no existe.</p>;
  const covers = p.tracks.slice(0, 4).map(art);
  return (
    <div className="page">
      <Hero
        image={covers[0]}
        seed={p.name}
        imageNode={
          <div className={`mosaic ${covers.length >= 4 ? 'four' : ''}`} style={{ ['--h' as string]: hueOf(p.name) }}>
            {(covers.length >= 4 ? covers : covers.slice(0, 1)).map((c, i) => (
              <img key={i} src={c} alt="" />
            ))}
            {!covers.length && <span className="mosaic-empty">♪</span>}
          </div>
        }
        kicker={p.link ? `Lista enlazada con ${sourceName[p.link.source]}` : 'Lista'}
        title={p.name}
        meta={`${p.tracks.length} canciones${duration(p.tracks)} · creada el ${new Date(p.createdAt).toLocaleDateString('es-ES')}`}
      >
        <Actions tracks={p.tracks} source={p.name}>
          <button
            className="btn btn-outline"
            onClick={() => {
              void askText({ title: 'Renombrar lista', value: p.name, ok: 'Guardar' }).then((n) => n && library.renamePlaylist(p.id, n));
            }}
          >
            Renombrar
          </button>
          {!p.link && (
            <button
              className="btn btn-outline"
              disabled={linking}
              title="Mantenerla al día con una lista de Spotify, Deezer o YouTube"
              onClick={() => {
                void askText({
                  title: 'Enlazar con otra lista',
                  message: 'Pega el enlace de una lista pública de Spotify, Deezer o YouTube. Las canciones que ya tienes se quedan, entran las que falten y a partir de ahí se mantiene al día sola.',
                  placeholder: 'https://open.spotify.com/playlist/…',
                  ok: 'Enlazar',
                  multiline: true,
                }).then((url) => {
                  if (url) linkPlaylist(p.id, url).catch((e) => window.alert((e as Error).message));
                });
              }}
            >
              {linking ? 'Enlazando…' : 'Enlazar'}
            </button>
          )}
          <button
            className="btn btn-outline"
            onClick={() => {
              if (window.confirm(`¿Borrar la lista "${p.name}"?`)) {
                library.deletePlaylist(p.id);
                back();
              }
            }}
          >
            Borrar
          </button>
        </Actions>
      </Hero>
      {p.link && <LinkBar p={p} />}
      {!p.tracks.length && !p.link && <p className="muted block">Lista vacía. Añade canciones desde el menú ⋯ de cualquier canción.</p>}
      <section className="block">
        <FilteredRows listId={p.id} tracks={p.tracks} source={p.name} onRemove={(t) => library.removeFromPlaylist(p.id, trackKey(t))} />
      </section>
      <ListRecs p={p} />
    </div>
  );
}

/** Lista enlazada: cuándo se actualizó, qué cambió, y botones para actualizar o desenlazar. */
function LinkBar({ p }: { p: Playlist }) {
  const st = useStore(linkState)[p.id] ?? {};
  const link = p.link!;
  const [, tick] = useState(0);
  useEffect(() => {
    const iv = window.setInterval(() => !appHidden() && tick((n) => n + 1), 30_000);
    return () => window.clearInterval(iv);
  }, []);
  const last = link.last && Date.now() - link.last.at < 7 * 86400_000 ? link.last : null;
  const changes = last
    ? [last.added && `${last.added} nueva${last.added > 1 ? 's' : ''}`, last.removed && `${last.removed} quitada${last.removed > 1 ? 's' : ''}`].filter(Boolean).join(' y ')
    : '';
  return (
    <div className="link-bar block" role="status">
      <span className="link-text">
        {st.busy ? (
          <>Mirando la lista de {sourceName[link.source]}…</>
        ) : st.error ? (
          <span className="error">No se pudo actualizar: {st.error}</span>
        ) : (
          <>
            Se actualiza sola con la original · comprobada {ago(link.syncedAt)}
            {changes && <> · {changes} ({ago(last!.at)})</>}
          </>
        )}
      </span>
      <span className="link-actions">
        <button className="btn btn-sm btn-outline" disabled={st.busy} onClick={() => void refreshPlaylist(p.id)}>
          Actualizar ahora
        </button>
        <a className="btn btn-sm btn-ghost" href={link.url} target="_blank" rel="noreferrer">
          Ver original
        </a>
        <button
          className="btn btn-sm btn-ghost"
          onClick={() => {
            if (window.confirm('¿Dejar de mantenerla al día? Se queda como una lista normal con las canciones que tiene ahora.')) library.unlinkPlaylist(p.id);
          }}
        >
          Desenlazar
        </button>
      </span>
    </div>
  );
}

/** "Recomendadas": canciones que pegan con la lista, para añadirlas con un toque. */
function ListRecs({ p }: { p: Playlist }) {
  const { controls } = usePlayerCtx();
  const [round, setRound] = useState(0);
  const [recs, setRecs] = useState<Track[] | null>(null);
  const [added, setAdded] = useState<Set<string>>(new Set());
  const base = p.tracks.length ? `${p.id}:${Math.floor(p.tracks.length / 10)}` : '';

  useEffect(() => {
    if (!base) return;
    let alive = true;
    setRecs(null);
    recommendForList(p.tracks, p.id, round)
      .then((r) => alive && setRecs(r))
      .catch(() => alive && setRecs([]));
    return () => {
      alive = false;
    };
  }, [base, round]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!base) return null;
  const shown = (recs ?? []).filter((t) => !added.has(trackKey(t))).slice(0, 10);
  const source = `Recomendadas para ${p.name}`;
  return (
    <section className="block list-recs">
      <div className="list-recs-head">
        <div>
          <h2>Recomendadas</h2>
          <p className="muted small">Según lo que hay en esta lista</p>
        </div>
        <button className="btn btn-outline" onClick={() => setRound((r) => r + 1)} disabled={!recs}>
          Actualizar
        </button>
      </div>
      {!recs && <Loading label="Buscando canciones que peguen…" />}
      {recs && !shown.length && <p className="muted small">No hay más recomendaciones ahora mismo. Prueba con Actualizar.</p>}
      <ol className="rows">
        {shown.map((t, i) => (
          <li key={trackKey(t)} className="row" onClick={() => controls.playList(shown, i, source)}>
            <span className="row-n" />
            <Art t={t} className="row-art" px={144} />
            <span className="row-text">
              <span className="row-title">{t.title}</span>
              <span className="row-artist">{t.artist}</span>
            </span>
            <span className="row-album">{t.album}</span>
            <button
              className="btn btn-outline btn-add"
              onClick={(e) => {
                e.stopPropagation();
                library.addToPlaylist(p.id, t);
                setAdded((s) => new Set(s).add(trackKey(t)));
              }}
            >
              Añadir
            </button>
          </li>
        ))}
      </ol>
    </section>
  );
}
