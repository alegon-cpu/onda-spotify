import { useState } from 'react';
import { favoritesStore, library, playlistsStore, playsStore, useStore } from '../lib/store';
import type { Track } from '../lib/types';
import { TrackList } from '../components/TrackList';
import type { Player } from '../hooks/usePlayer';

type Section = 'favs' | 'lists' | 'history' | 'queue';

export function LibraryView({ player }: { player: Player }) {
  const [section, setSection] = useState<Section>('favs');
  const [openId, setOpenId] = useState<string | null>(null);
  const favs = useStore(favoritesStore);
  const lists = useStore(playlistsStore);
  const plays = useStore(playsStore);
  const cur = player.state.current?.id;

  const open = lists.find((p) => p.id === openId);
  if (open) {
    return (
      <section>
        <button className="btn btn-ghost btn-sm" onClick={() => setOpenId(null)}>
          ← Listas
        </button>
        <div className="list-head">
          <h2>{open.name}</h2>
          <button className="btn btn-primary btn-sm" disabled={!open.tracks.length} onClick={() => player.controls.playList(open.tracks)}>
            ▶ Reproducir
          </button>
          <button
            className="btn btn-ghost btn-sm"
            onClick={() => {
              if (window.confirm(`¿Borrar la lista "${open.name}"?`)) {
                library.deletePlaylist(open.id);
                setOpenId(null);
              }
            }}
          >
            Borrar lista
          </button>
        </div>
        {!open.tracks.length && <p className="muted">Lista vacía. Añade canciones con el botón ＋ desde Buscar.</p>}
        <TrackList
          tracks={open.tracks}
          currentId={cur}
          onPlay={(i) => player.controls.playList(open.tracks, i)}
          onRemove={(t) => library.removeFromPlaylist(open.id, t.id)}
          onQueue={player.controls.addToQueue}
        />
      </section>
    );
  }

  // Historial: últimas escuchas, sin repetir seguidas
  const history: Track[] = [];
  for (let i = plays.length - 1; i >= 0 && history.length < 100; i--) {
    const p = plays[i];
    if (!history.some((h) => h.id === p.id)) history.push({ id: p.id, title: p.title, artist: p.artist, thumb: p.thumb, durationMs: 0 });
  }

  return (
    <section>
      <div className="segmented chips">
        <button className={section === 'favs' ? 'on' : ''} onClick={() => setSection('favs')}>
          Favoritos
        </button>
        <button className={section === 'lists' ? 'on' : ''} onClick={() => setSection('lists')}>
          Listas
        </button>
        <button className={section === 'history' ? 'on' : ''} onClick={() => setSection('history')}>
          Historial
        </button>
        <button className={section === 'queue' ? 'on' : ''} onClick={() => setSection('queue')}>
          Cola
        </button>
      </div>

      {section === 'favs' && (
        <>
          <div className="list-head">
            <h2>Favoritos</h2>
            <button className="btn btn-primary btn-sm" disabled={!favs.length} onClick={() => player.controls.playList(favs)}>
              ▶ Reproducir
            </button>
          </div>
          {!favs.length && <p className="muted">Pulsa ♥ en cualquier canción para guardarla aquí.</p>}
          <TrackList tracks={favs} currentId={cur} onPlay={(i) => player.controls.playList(favs, i)} onQueue={player.controls.addToQueue} />
        </>
      )}

      {section === 'lists' && (
        <>
          <div className="list-head">
            <h2>Tus listas</h2>
            <button
              className="btn btn-ghost btn-sm"
              onClick={() => {
                const name = window.prompt('Nombre de la nueva lista');
                if (name?.trim()) library.createPlaylist(name.trim());
              }}
            >
              ＋ Nueva lista
            </button>
          </div>
          {!lists.length && <p className="muted">Aún no tienes listas.</p>}
          <ul className="grid">
            {lists.map((p) => (
              <li key={p.id}>
                <button className="card" onClick={() => setOpenId(p.id)}>
                  <div className="card-img mosaic">
                    {p.tracks.slice(0, 4).map((t) => (
                      <img key={t.id} src={t.thumb} alt="" loading="lazy" />
                    ))}
                  </div>
                  <span className="track-name">{p.name}</span>
                  <span className="track-artist">{p.tracks.length} canciones</span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}

      {section === 'history' && (
        <>
          <h2>Escuchado recientemente</h2>
          {!history.length && <p className="muted">Lo que escuches más de 30 segundos aparecerá aquí.</p>}
          <TrackList tracks={history} currentId={cur} onPlay={(i) => player.controls.playList(history, i)} onQueue={player.controls.addToQueue} />
        </>
      )}

      {section === 'queue' && (
        <>
          <h2>Cola</h2>
          {!player.state.queue.length && <p className="muted">No hay nada en cola.</p>}
          <TrackList tracks={player.state.queue} currentId={cur} onPlay={(i) => player.controls.jumpTo(i)} />
        </>
      )}
    </section>
  );
}
