import { useMemo, useState } from 'react';
import { favoritesStore, library, playlistsStore, playsStore, savedAlbumsStore, savedArtistsStore, useStore } from '../lib/store';
import { art, type Track } from '../lib/types';
import { useRouter, type Route } from '../hooks/useRouter';
import { TrackRows } from '../components/TrackRow';
import { HeartIcon, ImportIcon, PlusIcon, SearchIcon } from '../components/Icons';
import { openImport } from '../components/ImportDialog';
import { hueOf } from '../lib/recs';

type Filter = 'all' | 'lists' | 'artists' | 'albums' | 'history';
type Sort = 'recent' | 'alpha';

interface Item {
  key: string;
  title: string;
  sub: string;
  img?: string;
  round?: boolean;
  liked?: boolean;
  hue?: number;
  route: Route;
  type: 'lists' | 'artists' | 'albums';
  order: number;
}

export function LibraryView() {
  const favs = useStore(favoritesStore);
  const lists = useStore(playlistsStore);
  const artists = useStore(savedArtistsStore);
  const albums = useStore(savedAlbumsStore);
  const plays = useStore(playsStore);
  const { go } = useRouter();
  const [filter, setFilter] = useState<Filter>('all');
  const [sort, setSort] = useState<Sort>(() => (localStorage.getItem('onda.libSort') as Sort) || 'recent');
  const [view, setView] = useState<'grid' | 'list'>(() => (localStorage.getItem('onda.libView') as 'grid' | 'list') || 'grid');
  const [find, setFind] = useState('');

  const items = useMemo(() => {
    const all: Item[] = [
      { key: 'liked', title: 'Tus favoritos', sub: `Lista · ${favs.length} canciones`, liked: true, route: { name: 'liked' }, type: 'lists', order: Infinity },
      ...lists.map((p, i) => ({ key: p.id, title: p.name, sub: `Lista · ${p.tracks.length} canciones`, img: p.tracks[0] ? art(p.tracks[0]) : undefined, hue: hueOf(p.name), route: { name: 'playlist', id: p.id } as Route, type: 'lists' as const, order: p.createdAt || -i })),
      ...artists.map((a, i) => ({ key: `a${a.id}`, title: a.name, sub: 'Artista', img: a.image, round: true, route: { name: 'artist', id: a.id } as Route, type: 'artists' as const, order: -i })),
      ...albums.map((a, i) => ({ key: `al${a.id}`, title: a.title, sub: `Álbum · ${a.artist}`, img: a.cover, route: { name: 'album', id: a.id } as Route, type: 'albums' as const, order: -i })),
    ];
    let out = filter === 'all' || filter === 'history' ? all : all.filter((x) => x.type === filter);
    if (find.trim()) out = out.filter((x) => x.title.toLowerCase().includes(find.toLowerCase()));
    return [...out].sort((a, b) => (a.liked ? -1 : b.liked ? 1 : sort === 'alpha' ? a.title.localeCompare(b.title, 'es') : b.order - a.order));
  }, [favs.length, lists, artists, albums, filter, sort, find]);

  const history: Track[] = useMemo(() => {
    const out: Track[] = [];
    const seen = new Set<string>();
    for (let i = plays.length - 1; i >= 0 && out.length < 100; i--) {
      const p = plays[i];
      const k = `${p.artist}|${p.title}`;
      if (seen.has(k)) continue;
      seen.add(k);
      out.push({ id: p.id, title: p.title, artist: p.artist, thumb: p.thumb, cover: p.cover, artistId: p.artistId, durationMs: 0 });
    }
    return out;
  }, [plays]);

  return (
    <div className="library">
      <header className="lib-head">
        <h1>Tu biblioteca</h1>
        <button className="btn btn-ghost btn-sm" onClick={openImport}>
          <ImportIcon size={18} /> Importar lista
        </button>
        <button
          className="round-btn"
          onClick={() => {
            const name = window.prompt('Nombre de la nueva lista', `Mi lista ${lists.length + 1}`);
            if (name?.trim()) {
              const p = library.createPlaylist(name.trim());
              go({ name: 'playlist', id: p.id });
            }
          }}
          aria-label="Crear lista"
          title="Crear lista"
        >
          <PlusIcon size={20} />
        </button>
      </header>

      <div className="chips">
        {(
          [
            ['all', 'Todo'],
            ['lists', 'Listas'],
            ['artists', 'Artistas'],
            ['albums', 'Álbumes'],
            ['history', 'Historial'],
          ] as const
        ).map(([k, l]) => (
          <button key={k} className={`chip ${filter === k ? 'on' : ''}`} onClick={() => setFilter(k)}>
            {l}
          </button>
        ))}
      </div>

      {filter !== 'history' ? (
        <>
          <div className="lib-tools">
            <label className="mini-search">
              <SearchIcon size={16} />
              <input placeholder="Buscar en tu biblioteca" value={find} onChange={(e) => setFind(e.target.value)} />
            </label>
            <select
              value={sort}
              onChange={(e) => {
                setSort(e.target.value as Sort);
                localStorage.setItem('onda.libSort', e.target.value);
              }}
              aria-label="Ordenar"
            >
              <option value="recent">Recientes</option>
              <option value="alpha">Alfabético</option>
            </select>
            <button
              className="round-btn"
              onClick={() => {
                const v = view === 'grid' ? 'list' : 'grid';
                setView(v);
                localStorage.setItem('onda.libView', v);
              }}
              aria-label="Cambiar vista"
            >
              {view === 'grid' ? '☰' : '▦'}
            </button>
          </div>

          <ul className={view === 'grid' ? 'lib-grid' : 'lib-list'}>
            {items.map((it) => (
              <li key={it.key}>
                <button className="lib-item" onClick={() => go(it.route)}>
                  {it.liked ? (
                    <div className="lib-art liked-cover">
                      <HeartIcon size={view === 'grid' ? 48 : 20} />
                    </div>
                  ) : it.img ? (
                    <img className={`lib-art ${it.round ? 'round' : ''}`} src={it.img} alt="" loading="lazy" />
                  ) : (
                    <div className="lib-art placeholder" style={{ ['--h' as string]: it.hue ?? 260 }}>
                      ♪
                    </div>
                  )}
                  <span className="lib-text">
                    <span className="card-title">{it.title}</span>
                    <span className="card-sub">{it.sub}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {items.length <= 1 && (
            <div className="welcome-card">
              <h2>Llena tu biblioteca</h2>
              <p>Sigue artistas, guarda álbumes con ♥ y crea listas con el botón ＋.</p>
            </div>
          )}
        </>
      ) : (
        <section className="block">
          {!history.length && <p className="muted">Lo que escuches más de 30 segundos aparecerá aquí.</p>}
          <TrackRows tracks={history} />
        </section>
      )}
    </div>
  );
}
