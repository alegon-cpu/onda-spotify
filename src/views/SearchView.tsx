import { useEffect, useMemo, useRef, useState } from 'react';
import { cachedSearch, localSuggestions, saveSearch } from '../lib/searchCache';
import { sizedArt } from '../lib/artwork';
import { catalog, dz, fromDz, type DzAlbum, type DzArtist } from '../lib/deezer';
import { searchTracks, getApiKey, videoIdFromUrl } from '../lib/youtube';
import type { Track } from '../lib/types';
import { TrackRows } from '../components/TrackRow';
import { Shelf, ArtistCard, AlbumCard } from '../components/Media';
import { Loading } from '../components/Hero';
import { useRouter } from '../hooks/useRouter';
import { usePlayerCtx } from '../hooks/usePlayerContext';
import { SearchIcon } from '../components/Icons';
import { hueOf } from '../lib/recs';
import { pressable } from '../lib/a11y';

interface Genre { id: number; name: string; picture_medium: string }
const RECENT_KEY = 'onda.recentSearches';

export function SearchView() {
  const [q, setQ] = useState('');
  const [query, setQuery] = useState('');
  const [mode, setMode] = useState<'catalog' | 'youtube'>('catalog');
  const [res, setRes] = useState<{ tracks: Track[]; artists: DzArtist[]; albums: DzAlbum[] } | null>(null);
  const [yt, setYt] = useState<Track[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [genres, setGenres] = useState<Genre[]>([]);
  const [recent, setRecent] = useState<string[]>(() => JSON.parse(localStorage.getItem(RECENT_KEY) || '[]'));
  const input = useRef<HTMLInputElement>(null);
  const { go } = useRouter();
  const { controls } = usePlayerCtx();

  useEffect(() => {
    dz<{ data: Genre[] }>('/genre', 7 * 24 * 3600 * 1000)
      .then((r) => setGenres((r.data ?? []).filter((g) => g.id !== 0)))
      .catch(() => {});
    input.current?.focus();
  }, []);

  // Búsqueda en el catálogo: gratis, así que se busca mientras escribes
  useEffect(() => {
    const term = q.trim();
    if (!term) {
      setRes(null);
      setQuery('');
      return;
    }
    const id = videoIdFromUrl(term);
    if (id) {
      setMode('youtube');
      setQuery(term);
      return;
    }
    const h = window.setTimeout(() => setQuery(term), 280);
    return () => window.clearTimeout(h);
  }, [q]);

  useEffect(() => {
    if (!query || mode !== 'catalog') return;
    // ya buscado hace poco en este aparato: al momento y sin gastar datos
    const hit = cachedSearch(query);
    if (hit) {
      setRes(hit);
      setError(null);
      setLoading(false);
      return;
    }
    let alive = true;
    setLoading(true);
    setError(null);
    Promise.all([catalog.searchTracks(query, 20), catalog.searchArtists(query, 10), catalog.searchAlbums(query, 12)])
      .then(([t, a, al]) => {
        const r = { tracks: t.map((x) => fromDz(x)), artists: a, albums: al };
        saveSearch(query, r);
        if (alive) setRes(r);
      })
      .catch((e: Error) => alive && setError(e.message))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [query, mode]);

  useEffect(() => {
    if (!query || mode !== 'youtube') return;
    if (!getApiKey()) return setError('Falta la API key de YouTube.');
    let alive = true;
    setLoading(true);
    setError(null);
    searchTracks(query)
      .then((r) => alive && setYt(r))
      .catch((e: Error) => alive && setError(e.message))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [query, mode]);

  const remember = (term: string) => {
    const next = [term, ...recent.filter((r) => r !== term)].slice(0, 10);
    setRecent(next);
    localStorage.setItem(RECENT_KEY, JSON.stringify(next));
  };

  const best = res?.artists[0];
  // sugerencias al momento, con lo que ya hay en el aparato
  const sugg = useMemo(() => localSuggestions(q, recent, 6), [q, recent]);

  return (
    <div className="search-page">
      <form
        className="search-bar"
        onSubmit={(e) => {
          e.preventDefault();
          if (q.trim()) remember(q.trim());
          input.current?.blur();
        }}
      >
        <SearchIcon size={20} />
        <input
          ref={input}
          type="search"
          placeholder="¿Qué te apetece escuchar?"
          aria-label="Buscar canciones, artistas o álbumes"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          enterKeyHint="search"
        />
      </form>

      {query && (
        <div className="chips">
          <button className={`chip ${mode === 'catalog' ? 'on' : ''}`} onClick={() => setMode('catalog')}>
            Canciones y artistas
          </button>
          <button className={`chip ${mode === 'youtube' ? 'on' : ''}`} onClick={() => setMode('youtube')}>
            Vídeos de YouTube
          </button>
        </div>
      )}

      {sugg.length > 0 && mode === 'catalog' && (
        <ul className="suggest" aria-label="Sugerencias">
          {sugg.map((g, i) => (
            <li key={i}>
              <button
                className="suggest-item"
                onClick={() => {
                  if (g.kind === 'recent') return setQ(g.label);
                  remember(q.trim());
                  if (g.kind === 'artist' && g.artistId) return go({ name: 'artist', id: g.artistId });
                  if (g.track) controls.playList([g.track], 0, `Búsqueda: ${q.trim()}`);
                }}
              >
                {g.kind === 'recent' ? (
                  <span className="suggest-ico" aria-hidden>↺</span>
                ) : g.img ? (
                  <img className={g.kind === 'artist' ? 'round' : ''} src={sizedArt(g.img, 96)} alt="" loading="lazy" />
                ) : (
                  <span className="suggest-ico" aria-hidden>♪</span>
                )}
                <span className="suggest-text">
                  <span className="ellipsis">{g.label}</span>
                  {g.sub && <span className="muted small ellipsis">{g.sub}</span>}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {loading && <Loading label="Buscando…" />}
      {error && <p className="error">{error}</p>}

      {!query && (
        <>
          {recent.length > 0 && (
            <section className="block">
              <div className="block-head">
                <h2>Búsquedas recientes</h2>
                <button className="link small" onClick={() => (setRecent([]), localStorage.removeItem(RECENT_KEY))}>
                  Borrar
                </button>
              </div>
              <div className="chips wrap">
                {recent.map((r) => (
                  <button key={r} className="chip" onClick={() => setQ(r)}>
                    {r}
                  </button>
                ))}
              </div>
            </section>
          )}
          <section className="block">
            <h2>Explorar todo</h2>
            <div className="genre-grid">
              <button className="genre" style={{ ['--h' as string]: 330 }} onClick={() => go({ name: 'mix', key: 'chart', title: 'Lo más escuchado' })}>
                <span>Lo más escuchado</span>
              </button>
              {genres.map((g) => (
                <button key={g.id} className="genre" style={{ ['--h' as string]: hueOf(g.name) }} onClick={() => go({ name: 'mix', key: `genre:${g.id}`, title: g.name })}>
                  <span>{g.name}</span>
                  <img src={g.picture_medium} alt="" loading="lazy" />
                </button>
              ))}
            </div>
          </section>
        </>
      )}

      {query && mode === 'catalog' && res && (
        <>
          <div className="search-top">
            {best && (
              <section className="block best">
                <h2>Mejor resultado</h2>
                <div className="best-card" {...pressable(best.name)} onClick={() => (remember(query), go({ name: 'artist', id: best.id }))}>
                  <img src={best.picture_big} alt="" className="round" />
                  <h3>{best.name}</h3>
                  <span className="pill">Artista</span>
                </div>
              </section>
            )}
            {res.tracks.length > 0 && (
              <section className="block grow">
                <h2>Canciones</h2>
                <TrackRows
                  tracks={res.tracks.slice(0, 5)}
                  showAlbum={false}
                  onPlay={(i) => (remember(query), controls.playList(res.tracks, i, `Búsqueda: ${query}`))}
                />
              </section>
            )}
          </div>
          {res.tracks.length > 5 && (
            <section className="block">
              <h2>Más canciones</h2>
              <TrackRows tracks={res.tracks.slice(5)} onPlay={(i) => controls.playList(res.tracks, i + 5, `Búsqueda: ${query}`)} />
            </section>
          )}
          {res.artists.length > 0 && (
            <Shelf title="Artistas">
              {res.artists.map((a) => (
                <ArtistCard key={a.id} a={a} />
              ))}
            </Shelf>
          )}
          {res.albums.length > 0 && (
            <Shelf title="Álbumes">
              {res.albums.map((a) => (
                <AlbumCard key={a.id} a={a} />
              ))}
            </Shelf>
          )}
          {!res.tracks.length && !res.artists.length && <p className="muted">Sin resultados. Prueba en "Vídeos de YouTube".</p>}
        </>
      )}

      {query && mode === 'youtube' && yt && (
        <section className="block">
          <p className="muted small">Directamente de YouTube (gasta cupo diario de búsquedas).</p>
          <TrackRows tracks={yt} showAlbum={false} />
        </section>
      )}
    </div>
  );
}
