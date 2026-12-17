import { useMemo, useRef, useState } from 'react';
import { askText } from '../components/AskText';
import { favoritesStore, library, playlistsStore, playsStore, savedAlbumsStore, savedArtistsStore, useStore } from '../lib/store';
import { art, trackKey, type Play, type Track } from '../lib/types';
import { Art } from '../components/Art';
import { usePlayerCtx } from '../hooks/usePlayerContext';
import { FilteredRows } from './CollectionViews';
import { sizedArt } from '../lib/artwork';
import { useRouter, type Route } from '../hooks/useRouter';
import { HeartIcon, ImportIcon, PlusIcon, SearchIcon } from '../components/Icons';
import { openImport } from '../components/ImportDialog';
import { hueOf } from '../lib/recs';
import { getAccount } from '../lib/cloud';

type Filter = 'all' | 'lists' | 'artists' | 'albums' | 'songs' | 'history';
type Sort = 'recent' | 'oldest' | 'alpha' | 'artist' | 'custom';

interface Item {
  key: string;
  title: string;
  sub: string;
  img?: string;
  round?: boolean;
  liked?: boolean;
  hue?: number;
  route: Route;
  type: 'lists' | 'artists' | 'albums' | 'folder';
  order: number;
  /** listas: en qué carpeta está; carpetas: su nombre */
  folder?: string;
  /** listas: su sitio en «Tu orden» */
  pos?: number;
  shared?: boolean;
  /** para ordenar por artista */
  by?: string;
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
  const [folder, setFolder] = useState<string | null>(null);

  const items = useMemo(() => {
    const all: Item[] = [
      { key: 'liked', title: 'Tus favoritos', sub: `Lista · ${favs.length} canciones`, liked: true, route: { name: 'liked' }, type: 'lists', order: Infinity },
      ...lists.map((p, i) => ({
        key: p.id,
        title: p.name,
        sub: `${p.pub && p.pub.owner !== myUid() ? `De ${p.pub.ownerName || 'otra persona'}` : p.pub?.collab ? 'Compartida' : 'Lista'} · ${p.tracks.length} canciones`,
        img: p.cover || (p.tracks[0] ? art(p.tracks[0]) : undefined),
        hue: hueOf(p.name),
        route: { name: 'playlist', id: p.id } as Route,
        type: 'lists' as const,
        order: p.createdAt || -i,
        folder: p.folder || undefined,
        pos: i,
        shared: !!p.pub,
      })),
      ...artists.map((a, i) => ({ key: `a${a.id}`, title: a.name, sub: 'Artista', img: a.image, round: true, route: { name: 'artist', id: a.id } as Route, type: 'artists' as const, order: -i, by: a.name })),
      ...albums.map((a, i) => ({ key: `al${a.id}`, title: a.title, sub: `Álbum · ${a.artist}`, img: a.cover, route: { name: 'album', id: a.id } as Route, type: 'albums' as const, order: -i, by: a.artist })),
    ];
    let out = filter === 'lists' || filter === 'artists' || filter === 'albums' ? all.filter((x) => x.type === filter) : all;
    const q = fold(find.trim());
    if (q) out = out.filter((x) => fold(`${x.title} ${x.sub}`).includes(q));
    else if (folder != null) out = out.filter((x) => x.type === 'lists' && x.folder === folder);
    else if (filter === 'all' || filter === 'lists') {
      // las listas de una carpeta van dentro de la carpeta
      const folders = new Map<string, Item[]>();
      for (const x of out) if (x.type === 'lists' && x.folder) folders.set(x.folder, [...(folders.get(x.folder) ?? []), x]);
      out = out.filter((x) => !(x.type === 'lists' && x.folder));
      for (const [name, inside] of folders)
        out.push({
          key: `f:${name}`,
          title: name,
          sub: `Carpeta · ${inside.length} ${inside.length === 1 ? 'lista' : 'listas'}`,
          img: inside.find((x) => x.img)?.img,
          hue: hueOf(name),
          route: { name: 'library' },
          type: 'folder',
          order: Math.max(...inside.map((x) => x.order)),
          folder: name,
          pos: Math.min(...inside.map((x) => x.pos ?? 0)),
        });
    }
    const az = (a = '', b = '') => a.localeCompare(b, 'es', { sensitivity: 'base', numeric: true });
    const by: Record<Sort, (a: Item, b: Item) => number> = {
      recent: (a, b) => b.order - a.order,
      oldest: (a, b) => a.order - b.order,
      alpha: (a, b) => az(a.title, b.title),
      // las listas (sin artista) van al final, por nombre
      artist: (a, b) => (a.by ? 0 : 1) - (b.by ? 0 : 1) || az(a.by, b.by) || az(a.title, b.title),
      // «Tu orden»: carpetas y listas como las colocas tú; artistas y álbumes después
      custom: (a, b) => (a.pos ?? 1e9) - (b.pos ?? 1e9) || b.order - a.order,
    };
    return [...out].sort((a, b) => (a.liked ? -1 : b.liked ? 1 : (by[sort] ?? by.recent)(a, b)));
  }, [favs.length, lists, artists, albums, filter, sort, find, folder]);
  const folderNames = useMemo(() => [...new Set(lists.map((p) => p.folder).filter(Boolean) as string[])], [lists]);
  const canDrag = sort === 'custom' && !find.trim();

  // Todas las canciones guardadas (favoritos y listas), sin repetir
  const songs: Track[] = useMemo(() => {
    if (filter !== 'songs') return [];
    const seen = new Set<string>();
    const out: Track[] = [];
    for (const t of [...favs, ...lists.flatMap((p) => p.tracks)]) {
      const k = trackKey(t);
      if (seen.has(k)) continue;
      seen.add(k);
      out.push(t);
    }
    return out;
  }, [filter, favs, lists]);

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
            void askText({ title: 'Nueva lista', value: `Mi lista ${lists.length + 1}`, ok: 'Crear' }).then((name) => name && go({ name: 'playlist', id: library.createPlaylist(name).id }));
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
            ['songs', 'Canciones'],
            ['history', 'Historial'],
          ] as const
        ).map(([k, l]) => (
          <button key={k} className={`chip ${filter === k ? 'on' : ''}`} onClick={() => setFilter(k)}>
            {l}
          </button>
        ))}
      </div>

      {filter === 'songs' ? (
        <section className="block">
          {!songs.length && <p className="muted">Las canciones que guardes en favoritos o en tus listas aparecerán aquí.</p>}
          <FilteredRows listId="library-songs" tracks={songs} source="Tu biblioteca" />
        </section>
      ) : filter !== 'history' ? (
        <>
          <div className="lib-tools">
            <label className="mini-search">
              <SearchIcon size={16} />
              <input placeholder="Buscar en tu biblioteca" aria-label="Buscar en tu biblioteca" value={find} onChange={(e) => setFind(e.target.value)} />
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
              <option value="oldest">Más antiguos</option>
              <option value="alpha">Nombre (A-Z)</option>
              <option value="artist">Artista (A-Z)</option>
              <option value="custom">Tu orden</option>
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

          {folder != null && (
            <div className="folder-head">
              <button className="btn btn-ghost btn-sm" onClick={() => setFolder(null)} aria-label="Salir de la carpeta">
                ← Tu biblioteca
              </button>
              <h2 className="ellipsis">📁 {folder}</h2>
              <button
                className="btn btn-ghost btn-sm"
                onClick={() => {
                  void askText({ title: 'Renombrar carpeta', value: folder, ok: 'Guardar' }).then((n) => {
                    if (!n || n === folder) return;
                    playlistsStore.set((ps) => ps.map((p) => (p.folder === folder ? { ...p, folder: n.slice(0, 40) } : p)));
                    setFolder(n.slice(0, 40));
                  });
                }}
              >
                Renombrar
              </button>
              <button
                className="btn btn-ghost btn-sm"
                onClick={() => {
                  if (!window.confirm(`¿Quitar la carpeta «${folder}»? Las listas no se borran: vuelven a Tu biblioteca.`)) return;
                  playlistsStore.set((ps) => ps.map((p) => (p.folder === folder ? { ...p, folder: undefined } : p)));
                  setFolder(null);
                }}
              >
                Quitar carpeta
              </button>
            </div>
          )}
          {canDrag && view === 'grid' && <p className="muted small">Para cambiar el orden, pasa a la vista de lista (☰) y arrastra con ≡.</p>}
          <ul className={view === 'grid' ? 'lib-grid' : 'lib-list'}>
            {items.map((it, idx) => (
              <LibRow
                key={it.key}
                drag={canDrag && view === 'list' && !it.liked && (it.type === 'lists' || it.type === 'folder')}
                onMove={(steps) => moveItem(items, idx, steps)}
              >
                <button className="lib-item" onClick={() => (it.type === 'folder' ? setFolder(it.folder!) : go(it.route))}>
                  {it.liked ? (
                    <div className="lib-art liked-cover">
                      <HeartIcon size={view === 'grid' ? 48 : 20} />
                    </div>
                  ) : it.type === 'folder' && !it.img ? (
                    <div className="lib-art placeholder folder-art" style={{ ['--h' as string]: it.hue ?? 260 }}>
                      📁
                    </div>
                  ) : it.img ? (
                    <img className={`lib-art ${it.round ? 'round' : ''}`} src={sizedArt(it.img, view === 'grid' ? 320 : 144)} alt="" loading="lazy" decoding="async" />
                  ) : (
                    <div className="lib-art placeholder" style={{ ['--h' as string]: it.hue ?? 260 }}>
                      ♪
                    </div>
                  )}
                  <span className="lib-text">
                    <span className="card-title">
                      {it.type === 'folder' && view === 'grid' ? '📁 ' : ''}
                      {it.title}
                    </span>
                    <span className="card-sub">{it.sub}</span>
                  </span>
                </button>
              </LibRow>
            ))}
          </ul>
          {folderNames.length > 0 && folder == null && filter === 'lists' && !find && <p className="muted small">Mueve una lista a una carpeta desde la lista: botón «Carpeta».</p>}
          {items.length <= 1 && folder == null && (
            <div className="welcome-card">
              <h2>Llena tu biblioteca</h2>
              <p>Sigue artistas, guarda álbumes con ♥ y crea listas con el botón ＋.</p>
            </div>
          )}
        </>
      ) : (
        <HistoryList plays={plays} />
      )}
    </div>
  );
}

const myUid = () => getAccount().user?.uid ?? '';

/** Mueve una lista (o una carpeta entera) «steps» puestos, en «Tu orden». */
function moveItem(items: Item[], idx: number, steps: number) {
  const movable = items.filter((x) => !x.liked && (x.type === 'lists' || x.type === 'folder'));
  const from = movable.indexOf(items[idx]);
  const to = Math.max(0, Math.min(movable.length - 1, from + steps));
  if (from < 0 || to === from) return;
  const order = [...movable];
  const [it] = order.splice(from, 1);
  order.splice(to, 0, it);
  // nuevo orden de las listas: cada carpeta arrastra sus listas con ella
  const ps = playlistsStore.get();
  const byId = new Map(ps.map((p) => [p.id, p] as const));
  const out: typeof ps = [];
  const seen = new Set<string>();
  for (const x of order) {
    const group = x.type === 'folder' ? ps.filter((p) => p.folder === x.folder) : [byId.get(x.key)!].filter(Boolean);
    for (const p of group) if (!seen.has(p.id)) (seen.add(p.id), out.push(p));
  }
  for (const p of ps) if (!seen.has(p.id)) out.push(p);
  playlistsStore.set(out);
}

/** Fila de la biblioteca; con «Tu orden», se puede arrastrar con ≡. */
function LibRow({ drag, onMove, children }: { drag: boolean; onMove: (steps: number) => void; children: React.ReactNode }) {
  const [dy, setDy] = useState(0);
  const g = useRef<{ y: number; h: number; id: number } | null>(null);
  return (
    <li className={dy ? 'dragging' : undefined} style={dy ? { transform: `translateY(${dy}px)`, position: 'relative', zIndex: 2 } : undefined}>
      {children}
      {drag && (
        <span
          className="q-handle lib-handle"
          role="button"
          tabIndex={0}
          aria-label="Arrastra para cambiar de sitio (o usa las flechas arriba y abajo)"
          title="Arrastra para cambiar de sitio"
          onKeyDown={(e) => {
            if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
              e.preventDefault();
              onMove(e.key === 'ArrowUp' ? -1 : 1);
            }
          }}
          onPointerDown={(e) => {
            const li = e.currentTarget.closest('li') as HTMLElement | null;
            g.current = { y: e.clientY, h: li?.offsetHeight || 64, id: e.pointerId };
            e.currentTarget.setPointerCapture(e.pointerId);
          }}
          onPointerMove={(e) => g.current?.id === e.pointerId && setDy(e.clientY - g.current.y)}
          onPointerUp={(e) => {
            const s = g.current;
            g.current = null;
            if (!s || s.id !== e.pointerId) return;
            const steps = Math.round(dy / s.h);
            setDy(0);
            if (steps) onMove(steps);
          }}
          onPointerCancel={() => {
            g.current = null;
            setDy(0);
          }}
        >
          ≡
        </span>
      )}
    </li>
  );
}

const fold = (x: string) => x.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const DAY_FMT = new Intl.DateTimeFormat('es', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const TIME_FMT = new Intl.DateTimeFormat('es', { hour: '2-digit', minute: '2-digit' });
const DAYS_STEP = 7;

function dayLabel(ts: number) {
  const d = new Date(ts);
  const today = new Date();
  const start = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((start(today) - start(d)) / 86400_000);
  if (diff === 0) return 'Hoy';
  if (diff === 1) return 'Ayer';
  const s = DAY_FMT.format(d).replace(new RegExp(` de ${today.getFullYear()}$`), '');
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** Historial completo: todo lo que has escuchado, por días, con la hora y un buscador. */
function HistoryList({ plays }: { plays: Play[] }) {
  const { controls } = usePlayerCtx();
  const [q, setQ] = useState('');
  const [days, setDays] = useState(DAYS_STEP);
  const groups = useMemo(() => {
    const words = fold(q).split(/\s+/).filter(Boolean);
    const out: { label: string; items: { p: Play; t: Track }[] }[] = [];
    for (let i = plays.length - 1; i >= 0; i--) {
      const p = plays[i];
      if (words.length && !words.every((w) => fold(`${p.title} ${p.artist}`).includes(w))) continue;
      const label = dayLabel(p.ts);
      let g = out[out.length - 1];
      if (!g || g.label !== label) out.push((g = { label, items: [] }));
      g.items.push({ p, t: { id: p.id, title: p.title, artist: p.artist, thumb: p.thumb, cover: p.cover, artistId: p.artistId, durationMs: 0 } });
    }
    return out;
  }, [plays, q]);
  const total = groups.reduce((n, g) => n + g.items.length, 0);

  return (
    <section className="block history">
      {!plays.length ? (
        <p className="muted">Lo que escuches más de 30 segundos aparecerá aquí.</p>
      ) : (
        <>
          <div className="list-search">
            <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Buscar en ${plays.length} escuchas`} aria-label="Buscar en el historial" />
          </div>
          {!total && <p className="muted">Nada en tu historial con «{q}».</p>}
          {groups.slice(0, days).map((g) => (
            <div key={g.label} className="hist-day">
              <h3>
                {g.label} <span className="muted small">· {g.items.length} {g.items.length === 1 ? 'canción' : 'canciones'}</span>
              </h3>
              <ol className="hist-rows">
                {g.items.map(({ p, t }, i) => (
                  <li key={`${p.ts}-${i}`}>
                    <button className="hist-row" onClick={() => controls.playList(g.items.map((x) => x.t), i, 'Tu historial')}>
                      <Art t={t} className="row-art" px={144} />
                      <span className="row-text">
                        <span className="row-title">{t.title}</span>
                        <span className="row-artist">{t.artist}</span>
                      </span>
                      <span className="muted small hist-time">{TIME_FMT.format(p.ts)}</span>
                    </button>
                  </li>
                ))}
              </ol>
            </div>
          ))}
          {groups.length > days && (
            <button className="btn btn-ghost btn-sm" onClick={() => setDays((d) => d + DAYS_STEP)}>
              Ver días anteriores
            </button>
          )}
        </>
      )}
    </section>
  );
}
