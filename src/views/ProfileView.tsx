// Perfil de otra persona (o el tuyo como lo ven los demás) y sus listas públicas.
import { useEffect, useState } from 'react';
import { follow, getProfile, isFollowing, unfollow, useAccount, type Profile } from '../lib/cloud';
import { getList, listsOf, saveRemote, type RemoteList } from '../lib/publicLists';
import { listLink, profileLink, shareLink } from '../lib/deepLink';
import { Avatar } from '../components/Account';
import { QrSheet } from '../components/QrCode';
import { Hero, Loading } from '../components/Hero';
import { Actions, FilteredRows } from './CollectionViews';
import { useRouter } from '../hooks/useRouter';
import { usePlayerCtx } from '../hooks/usePlayerContext';
import { sizedArt } from '../lib/artwork';
import { art } from '../lib/types';
import { hueOf } from '../lib/recs';
import { playlistsStore, useStore } from '../lib/store';
import { PlayIcon } from '../components/Icons';

const LIVE_MS = 12 * 60 * 1000;

/** Portada de una lista: la suya propia, o un mosaico con las primeras canciones. */
export function ListCover({ cover, tracks, name, size = 'md' }: { cover?: string; tracks: { cover?: string; thumb: string }[]; name: string; size?: 'md' | 'lg' }) {
  if (cover) return <img className={`list-cover ${size}`} src={cover} alt="" />;
  const covers = tracks.slice(0, 4).map((t) => art(t as never));
  return (
    <div className={`mosaic list-cover ${size} ${covers.length >= 4 ? 'four' : ''}`} style={{ ['--h' as string]: hueOf(name) }}>
      {(covers.length >= 4 ? covers : covers.slice(0, 1)).map((c, i) => (
        <img key={i} src={size === 'md' ? sizedArt(c, 160) : c} alt="" loading="lazy" />
      ))}
      {!covers.length && <span className="mosaic-empty">♪</span>}
    </div>
  );
}

export function UserView({ uid }: { uid: string }) {
  const acc = useAccount();
  const { go } = useRouter();
  const { controls } = usePlayerCtx();
  const [profile, setProfile] = useState<Profile | null | undefined>(undefined);
  const [lists, setLists] = useState<RemoteList[] | null>(null);
  const [following, setFollowing] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [qr, setQr] = useState(false);
  const mine = acc.user?.uid === uid;

  useEffect(() => {
    if (acc.status !== 'in') return;
    let alive = true;
    setProfile(undefined);
    setLists(null);
    setError('');
    getProfile(uid)
      .then((p) => alive && setProfile(p))
      .catch((e) => alive && setError((e as Error).message));
    listsOf(uid)
      .then((l) => alive && setLists(l))
      .catch(() => alive && setLists([]));
    if (!mine) void isFollowing(uid).then((f) => alive && setFollowing(f)).catch(() => {});
    return () => {
      alive = false;
    };
  }, [uid, acc.status, mine]);

  if (acc.status === 'loading') return <Loading />;
  if (acc.status !== 'in')
    return (
      <div className="page">
        <div className="empty-state">
          <p>Entra en tu cuenta para ver perfiles y sus listas.</p>
          <button className="btn btn-primary" onClick={() => go({ name: 'settings' })}>
            Entrar o crear cuenta
          </button>
        </div>
      </div>
    );
  if (error) return <p className="error block">{error}</p>;
  if (profile === undefined) return <Loading />;
  if (!profile) return <p className="muted block">Este perfil ya no existe.</p>;

  const np = profile.share ? profile.nowPlaying : null;
  const live = np && Date.now() - np.at < LIVE_MS;
  const name = profile.name || '@' + profile.username;

  return (
    <div className="page profile-page">
      <Hero
        round
        seed={name}
        imageNode={<Avatar profile={profile} size={200} />}
        kicker={mine ? 'Tu perfil, como lo ven los demás' : 'Perfil'}
        title={name}
        meta={
          <>
            @{profile.username}
            {lists && lists.length > 0 && ` · ${lists.length} ${lists.length === 1 ? 'lista pública' : 'listas públicas'}`}
          </>
        }
      >
        {!mine &&
          (following === null ? null : following ? (
            <button
              className="btn btn-outline"
              disabled={busy}
              onClick={() => {
                if (!window.confirm(`¿Dejar de seguir a ${name}?`)) return;
                setBusy(true);
                void unfollow(uid)
                  .then(() => setFollowing(false))
                  .finally(() => setBusy(false));
              }}
            >
              Siguiendo
            </button>
          ) : (
            <button
              className="btn btn-primary"
              disabled={busy}
              onClick={() => {
                setBusy(true);
                void follow(uid)
                  .then(() => setFollowing(true))
                  .catch((e) => setMsg((e as Error).message))
                  .finally(() => setBusy(false));
              }}
            >
              Seguir
            </button>
          ))}
        <button
          className="btn btn-outline"
          onClick={async () => {
            const r = await shareLink(mine ? 'Sígueme en Onda' : `${name} en Onda`, profileLink(profile.username));
            if (r === 'copied') setMsg('Enlace copiado.');
          }}
        >
          Compartir perfil
        </button>
        <button className="btn btn-outline" onClick={() => setQr(true)}>
          Código QR
        </button>
      </Hero>
      {qr && (
        <QrSheet
          title={mine ? 'Tu código' : name}
          hint={mine ? 'Que lo escaneen con la cámara del móvil para seguirte en Onda.' : `Escanéalo para abrir el perfil de ${name}.`}
          url={profileLink(profile.username)}
          shareText={mine ? 'Sígueme en Onda' : `${name} en Onda`}
          onClose={() => setQr(false)}
        />
      )}
      {msg && (
        <p className="small block muted" role="status">
          {msg}
        </p>
      )}
      {profile.bio && <p className="profile-bio block">{profile.bio}</p>}

      {np && (
        <section className="block">
          <h2>{live ? 'Escuchando ahora' : 'Lo último que escuchó'}</h2>
          <button
            className="friend-np"
            onClick={() => controls.playList([{ id: '', title: np.title, artist: np.artist, thumb: np.cover, cover: np.cover, durationMs: 0 }], 0, `Lo que escucha ${name}`)}
          >
            {np.cover && <img src={sizedArt(np.cover, 144)} alt="" />}
            <span className="ellipsis">
              {np.title} <span className="muted">de {np.artist}</span>
            </span>
            <PlayIcon size={16} />
          </button>
        </section>
      )}

      {profile.top.length > 0 && (
        <section className="block">
          <h2>Lo que más escucha</h2>
          <div className="chip-row">
            {profile.top.map((a) => (
              <button key={a.id} className="chip" onClick={() => go({ name: 'artist', id: a.id })}>
                {a.name}
              </button>
            ))}
          </div>
        </section>
      )}

      <section className="block">
        <h2>Listas</h2>
        {lists === null ? (
          <p className="muted">Cargando…</p>
        ) : !lists.length ? (
          <p className="muted">
            {mine ? 'Aún no tienes listas públicas. Abre una lista tuya y pulsa «Hacer pública».' : `${name} aún no tiene listas públicas.`}
          </p>
        ) : (
          <div className="card-grid">
            {lists.map((l) => (
              <button key={l.id} className="card list-card" onClick={() => go({ name: 'publist', id: l.id })}>
                <ListCover cover={l.cover} tracks={l.tracks} name={l.name} />
                <span className="card-title ellipsis">{l.name}</span>
                <span className="card-sub muted small">
                  {l.n} canciones{l.collab ? ' · compartida' : ''}
                </span>
              </button>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

/** Lista pública de otra persona: escucharla, guardarla (se mantiene al día) o compartirla. */
export function PublicListView({ id }: { id: string }) {
  const acc = useAccount();
  const { go, replace } = useRouter();
  const all = useStore(playlistsStore);
  const [list, setList] = useState<RemoteList | null | undefined>(undefined);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const saved = all.find((p) => p.pub?.id === id) ?? null;
  const own = all.find((p) => p.id === id && (!p.pub || p.pub.owner === acc.user?.uid));

  useEffect(() => {
    // una lista tuya: se abre tu lista
    if (own) return replace({ name: 'playlist', id: own.id });
    if (acc.status === 'loading') return;
    let alive = true;
    getList(id)
      .then((l) => alive && setList(l))
      .catch((e) => alive && setError((e as Error).message));
    return () => {
      alive = false;
    };
  }, [id, acc.status, own, replace]);

  if (error) return <p className="error block">{error}</p>;
  if (list === undefined) return <Loading />;
  if (!list) return <p className="muted block">Esta lista ya no existe o su dueño la ha hecho privada.</p>;

  return (
    <div className="page">
      <Hero
        seed={list.name}
        image={list.cover || art(list.tracks[0] ?? ({ thumb: '' } as never))}
        imageNode={<ListCover cover={list.cover} tracks={list.tracks} name={list.name} size="lg" />}
        kicker={list.id.startsWith('fav_') ? 'Favoritos' : list.collab ? 'Lista compartida' : 'Lista pública'}
        title={list.name}
        meta={
          <>
            de{' '}
            <button className="link-btn" onClick={() => (acc.status === 'in' ? go({ name: 'user', uid: list.owner }) : go({ name: 'settings' }))}>
              {list.ownerName || 'alguien'}
            </button>{' '}
            · {list.n} canciones
          </>
        }
      >
        <Actions tracks={list.tracks} source={list.name}>
          {saved ? (
            <button className="btn btn-outline" onClick={() => go({ name: 'playlist', id: saved.id })}>
              En tu biblioteca ✓
            </button>
          ) : (
            <button
              className="btn btn-primary"
              onClick={() => {
                const p = saveRemote(list);
                setMsg(acc.status === 'in' ? 'Guardada. Se mantiene al día con la original.' : 'Guardada. Entra en tu cuenta para que se mantenga al día.');
                void p;
              }}
            >
              Guardar
            </button>
          )}
          <button
            className="btn btn-outline"
            onClick={async () => {
              const r = await shareLink(`«${list.name}» en Onda`, listLink(list.id));
              if (r === 'copied') setMsg('Enlace copiado.');
            }}
          >
            Compartir
          </button>
        </Actions>
      </Hero>
      {msg && (
        <p className="small block ok-text" role="status">
          {msg}
        </p>
      )}
      <section className="block">
        <FilteredRows listId={`pub:${list.id}`} tracks={list.tracks} source={list.name} />
      </section>
    </div>
  );
}
