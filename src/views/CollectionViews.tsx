// Páginas de listas: mixes, favoritos y listas propias.
import { appHidden } from '../lib/visibility';
import { useEffect, useRef, useState } from 'react';
import { canEdit, detachCopy, isMine, leaveShared, refreshPubIfStale, setEditors, setPublic } from '../lib/publicLists';
import { listFollowing, photoFromFile, useAccount, type Profile } from '../lib/cloud';
import { listLink, shareLink } from '../lib/deepLink';
import { Avatar } from '../components/Account';
import { isNativeApp } from '../lib/device';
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
import { pressable } from '../lib/a11y';
import { FullListHelp } from '../components/FullListHelp';

export function Actions({ tracks, source, children }: { tracks: Track[]; source: string; children?: React.ReactNode }) {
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
  const { back, go } = useRouter();
  const acc = useAccount();
  const p = lists.find((x) => x.id === id);
  const linking = !!useStore(linkState)[id]?.busy;
  const [more, setMore] = useState(false);
  const [editors, setEditorsOpen] = useState(false);
  const [msg, setMsg] = useState('');
  useEffect(() => refreshIfStale(id), [id]);
  useEffect(() => refreshPubIfStale(id), [id]);
  if (!p) return <p className="muted">Esta lista ya no existe.</p>;
  const mine = isMine(p);
  const editable = canEdit(p);
  const signedIn = acc.status === 'in';
  const covers = p.tracks.slice(0, 4).map(art);
  const kicker = p.link
    ? `Lista enlazada con ${sourceName[p.link.source]}`
    : !mine
      ? `Lista de ${p.pub?.ownerName || 'otra persona'}${p.pub?.collab ? ' · compartida contigo' : ''}`
      : p.pub?.collab
        ? 'Lista compartida'
        : p.pub
          ? 'Lista pública'
          : 'Lista';

  const share = async () => {
    setMsg('');
    try {
      if (mine && !p.pub) {
        if (!signedIn) return setMsg('Para compartir una lista, entra en tu cuenta (Ajustes → Cuenta).');
        if (!window.confirm('Para compartirla, la lista se hace pública: la podrá ver cualquiera con el enlace y saldrá en tu perfil. ¿Seguir?')) return;
        await setPublic(p.id, true);
      }
      const r = await shareLink(`«${p.name}» en Onda`, listLink(p.pub?.id ?? p.id));
      if (r === 'copied') setMsg('Enlace copiado.');
    } catch (e) {
      setMsg((e as Error).message);
    }
  };

  return (
    <div className="page">
      <Hero
        image={p.cover || covers[0]}
        seed={p.name}
        imageNode={
          p.cover ? (
            <img src={p.cover} alt="" />
          ) : (
            <div className={`mosaic ${covers.length >= 4 ? 'four' : ''}`} style={{ ['--h' as string]: hueOf(p.name) }}>
              {(covers.length >= 4 ? covers : covers.slice(0, 1)).map((c, i) => (
                <img key={i} src={c} alt="" />
              ))}
              {!covers.length && <span className="mosaic-empty">♪</span>}
            </div>
          )
        }
        kicker={kicker}
        title={p.name}
        meta={
          <>
            {p.tracks.length} canciones{duration(p.tracks)} · {mine ? `creada el ${new Date(p.createdAt).toLocaleDateString('es-ES')}` : 'se mantiene al día con la original'}
            {p.folder && <> · 📁 {p.folder}</>}
          </>
        }
      >
        <Actions tracks={p.tracks} source={p.name}>
          {!p.link && (
            <button className="btn btn-outline" onClick={() => void share()}>
              Compartir
            </button>
          )}
          {!mine && p.pub && (
            <button className="btn btn-outline" onClick={() => go({ name: 'user', uid: p.pub!.owner })}>
              Ver perfil
            </button>
          )}
          <button className="btn btn-outline" onClick={() => setMore(true)} aria-haspopup="dialog">
            Más…
          </button>
        </Actions>
      </Hero>
      {msg && (
        <p className="small block muted" role="status">
          {msg}
        </p>
      )}
      {p.pub?.gone && !mine && <p className="block small error">La original ya no existe o su dueño la ha hecho privada. Esta copia se queda como está.</p>}
      {p.link && <LinkBar p={p} />}
      {!p.tracks.length && !p.link && <p className="muted block">Lista vacía. Añade canciones desde el menú ⋯ de cualquier canción.</p>}
      <section className="block">
        <FilteredRows listId={p.id} tracks={p.tracks} source={p.name} onRemove={editable ? (t) => library.removeFromPlaylist(p.id, trackKey(t)) : undefined} />
      </section>
      {editable && <ListRecs p={p} />}
      {more && (
        <ListMenu
          p={p}
          mine={mine}
          signedIn={signedIn}
          linking={linking}
          onClose={() => setMore(false)}
          onEditors={() => {
            setMore(false);
            setEditorsOpen(true);
          }}
          onDeleted={back}
          onMsg={setMsg}
        />
      )}
      {editors && <EditorsSheet p={p} onClose={() => setEditorsOpen(false)} onMsg={setMsg} />}
    </div>
  );
}

/** «Más…» de una lista: portada, carpeta, pública, compartida, exportar, copia, borrar. */
function ListMenu({
  p,
  mine,
  signedIn,
  linking,
  onClose,
  onEditors,
  onDeleted,
  onMsg,
}: {
  p: Playlist;
  mine: boolean;
  signedIn: boolean;
  linking: boolean;
  onClose: () => void;
  onEditors: () => void;
  onDeleted: () => void;
  onMsg: (m: string) => void;
}) {
  const { go } = useRouter();
  const file = useRef<HTMLInputElement>(null);
  const act = (f: () => unknown) => () => {
    onClose();
    void Promise.resolve()
      .then(f)
      .catch((e) => onMsg((e as Error).message));
  };
  const withYt = p.tracks.filter((t) => t.id);
  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" role="dialog" aria-label={`Opciones de ${p.name}`} onClick={(e) => e.stopPropagation()}>
        <h3>{p.name}</h3>
        {mine && (
          <>
            <button
              className="menu-item"
              onClick={act(() => askText({ title: 'Renombrar lista', value: p.name, ok: 'Guardar' }).then((n) => n && library.renamePlaylist(p.id, n)))}
            >
              Renombrar
            </button>
            <button className="menu-item" onClick={() => file.current?.click()}>
              {p.cover ? 'Cambiar la portada' : 'Poner una portada (foto)'}
            </button>
            {p.cover && (
              <button className="menu-item" onClick={act(() => playlistsStore.set((ps) => ps.map((x) => (x.id === p.id ? { ...x, cover: undefined } : x))))}>
                Quitar la portada
              </button>
            )}
            <input
              ref={file}
              type="file"
              accept="image/*"
              hidden
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (!f) return;
                onClose();
                photoFromFile(f, 320)
                  .then((cover) => playlistsStore.set((ps) => ps.map((x) => (x.id === p.id ? { ...x, cover } : x))))
                  .catch((err) => onMsg((err as Error).message));
              }}
            />
          </>
        )}
        <button
          className="menu-item"
          onClick={act(() =>
            askText({ title: 'Carpeta', message: 'Escribe el nombre de la carpeta. Si no existe, se crea.', value: p.folder ?? '', ok: 'Guardar' }).then((n) => {
              if (!n) return;
              playlistsStore.set((ps) => ps.map((x) => (x.id === p.id ? { ...x, folder: n.slice(0, 40) } : x)));
            }),
          )}
        >
          {p.folder ? `Carpeta: ${p.folder}` : 'Meter en una carpeta'}
        </button>
        {p.folder && (
          <button className="menu-item" onClick={act(() => playlistsStore.set((ps) => ps.map((x) => (x.id === p.id ? { ...x, folder: undefined } : x))))}>
            Sacar de la carpeta
          </button>
        )}
        {mine && !p.link && signedIn && (
          <>
            <button
              className="menu-item"
              onClick={act(async () => {
                await setPublic(p.id, !p.pub);
                onMsg(p.pub ? 'Ahora es privada: solo la ves tú.' : 'Ahora es pública: sale en tu perfil y se puede compartir.');
              })}
            >
              {p.pub ? 'Hacerla privada' : 'Hacer pública (sale en tu perfil)'}
            </button>
            <button className="menu-item" onClick={onEditors}>
              {p.pub?.collab ? `Lista compartida · ${p.pub.editors?.length ?? 0} pueden editar` : 'Compartir para editar juntos'}
            </button>
          </>
        )}
        {mine && !p.pub && !p.link && (
          <button
            className="menu-item"
            disabled={linking}
            onClick={act(() =>
              askText({
                title: 'Enlazar con otra lista',
                message: 'Pega el enlace de una lista pública de Spotify, Deezer o YouTube. Las canciones que ya tienes se quedan, entran las que falten y a partir de ahí se mantiene al día sola.',
                placeholder: 'https://open.spotify.com/playlist/…',
                ok: 'Enlazar',
                multiline: true,
              }).then((url) => (url ? linkPlaylist(p.id, url) : undefined)),
            )}
          >
            {linking ? 'Enlazando…' : 'Enlazar con Spotify, Deezer o YouTube'}
          </button>
        )}
        <h4 className="muted small">Exportar</h4>
        <button
          className="menu-item"
          disabled={!withYt.length}
          onClick={act(() => {
            // YouTube crea una lista con hasta 50 vídeos; desde allí se guarda (también en YouTube Music)
            const ids = withYt.slice(0, 50).map((t) => t.id);
            window.open(`https://www.youtube.com/watch_videos?video_ids=${ids.join(',')}`, '_blank', 'noopener');
            if (p.tracks.length > 50) onMsg('YouTube solo deja abrir 50 de golpe: se han abierto las 50 primeras.');
          })}
        >
          Abrir en YouTube (para guardarla allí)
        </button>
        <button
          className="menu-item"
          onClick={act(async () => {
            await navigator.clipboard.writeText(p.tracks.map((t) => `${t.artist} - ${t.title}`).join('\n'));
            onMsg('Copiada como texto («Artista - Canción»). Para pasarla a Spotify, pégala en un conversor de listas como TuneMyMusic o Soundiiz.');
          })}
        >
          Copiar como texto (para Spotify y otras)
        </button>
        {!isNativeApp && (
          <button className="menu-item" onClick={act(() => downloadCsv(p))}>
            Descargar como archivo (.csv)
          </button>
        )}
        <h4 className="muted small">Lista</h4>
        <button
          className="menu-item"
          onClick={act(() => {
            const copy = detachCopy(p.id);
            if (copy) go({ name: 'playlist', id: copy.id });
          })}
        >
          {mine ? 'Duplicar' : 'Hacer una copia mía (para cambiarla)'}
        </button>
        {mine ? (
          <button
            className="menu-item danger"
            onClick={act(() => {
              if (!window.confirm(`¿Borrar la lista "${p.name}"?${p.pub ? ' También deja de ser pública.' : ''}`)) return;
              library.deletePlaylist(p.id);
              onDeleted();
            })}
          >
            Borrar
          </button>
        ) : (
          <button
            className="menu-item danger"
            onClick={act(async () => {
              if (!window.confirm(`¿Quitar «${p.name}» de tu biblioteca?`)) return;
              await leaveShared(p.id);
              onDeleted();
            })}
          >
            {p.pub?.collab && canEdit(p) ? 'Dejar de editarla y quitarla' : 'Quitar de mi biblioteca'}
          </button>
        )}
        <button className="btn btn-ghost" onClick={onClose}>
          Cerrar
        </button>
      </div>
    </div>
  );
}

function downloadCsv(p: Playlist) {
  const q = (s: string) => `"${String(s ?? '').replace(/"/g, '""')}"`;
  const rows = [['Título', 'Artista', 'Álbum', 'Duración', 'YouTube'], ...p.tracks.map((t) => [t.title, t.artist, t.album ?? '', fmtTime(t.durationMs), t.id ? `https://youtu.be/${t.id}` : ''])];
  const blob = new Blob(['\ufeff' + rows.map((r) => r.map(q).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${p.name.replace(/[\\/:*?"<>|]+/g, '_')}.csv`;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}

/** Elegir quién puede añadir y quitar canciones (entre la gente que sigues). */
function EditorsSheet({ p, onClose, onMsg }: { p: Playlist; onClose: () => void; onMsg: (m: string) => void }) {
  const [people, setPeople] = useState<Profile[] | null>(null);
  const [pick, setPick] = useState<Set<string>>(() => new Set(p.pub?.editors ?? []));
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    listFollowing()
      .then(setPeople)
      .catch(() => setPeople([]));
  }, []);
  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" role="dialog" aria-label="Compartir para editar" onClick={(e) => e.stopPropagation()}>
        <h3>Editar juntos</h3>
        <p className="muted small">Quien elijas podrá añadir y quitar canciones, y la verá en su biblioteca. La lista se hace pública (cualquiera con el enlace la puede ver).</p>
        {people === null ? (
          <Loading />
        ) : !people.length ? (
          <p className="muted small">Sigue primero a tus amigos (en Amigos) para poder elegirlos aquí.</p>
        ) : (
          <ul className="editor-list">
            {people.map((f) => (
              <li key={f.uid}>
                <label className="menu-item">
                  <input
                    type="checkbox"
                    checked={pick.has(f.uid)}
                    onChange={(e) =>
                      setPick((s) => {
                        const n = new Set(s);
                        if (e.target.checked) n.add(f.uid);
                        else n.delete(f.uid);
                        return n;
                      })
                    }
                  />
                  <Avatar profile={f} size={32} />
                  <span>
                    {f.name || '@' + f.username} <span className="muted small">@{f.username}</span>
                  </span>
                </label>
              </li>
            ))}
          </ul>
        )}
        <button
          className="btn btn-primary"
          disabled={busy || people === null}
          onClick={() => {
            setBusy(true);
            setEditors(p.id, [...pick])
              .then(() => {
                onMsg(pick.size ? `Listo: ${pick.size} ${pick.size === 1 ? 'persona puede' : 'personas pueden'} editarla. Le aparecerá en su biblioteca.` : 'Ya solo la editas tú.');
                onClose();
              })
              .catch((e) => onMsg((e as Error).message))
              .finally(() => setBusy(false));
          }}
        >
          Guardar
        </button>
        <button className="btn btn-ghost" onClick={onClose}>
          Cancelar
        </button>
      </div>
    </div>
  );
}

/** Lista enlazada: cuándo se actualizó, qué cambió, y botones para actualizar o desenlazar. */
function LinkBar({ p }: { p: Playlist }) {
  const st = useStore(linkState)[p.id] ?? {};
  const link = p.link!;
  const [, tick] = useState(0);
  const [help, setHelp] = useState(false);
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
            {link.partial && (
              <>
                <br />
                {sourceName[link.source]} solo deja ver sus primeras 100 canciones: las demás no se tocan, pero
                lo que se añada allí después de la 100 no llega solo.{' '}
                <button className="link-btn" onClick={() => setHelp(true)}>
                  Traer la lista entera
                </button>
              </>
            )}
          </>
        )}
      </span>
      <span className="link-actions">
        {link.source === 'spotify' && (
          <button className="btn btn-sm btn-primary" disabled={st.busy} onClick={() => setHelp(true)}>
            Traer la lista entera
          </button>
        )}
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
      {help && <FullListHelp p={p} onClose={() => setHelp(false)} />}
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
          <li key={trackKey(t)} className="row" {...pressable(`${t.title}, de ${t.artist}`)} onClick={() => controls.playList(shown, i, source)}>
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
