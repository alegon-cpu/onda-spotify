import { appHidden, onVisibility } from '../lib/visibility';
import { useEffect, useState, type FormEvent } from 'react';
import { cloudEnabled, findByUsername, follow, markFollowersSeen, unfollow, useAccount, useFollowers, watchFriends, type Friend } from '../lib/cloud';
import { sizedArt } from '../lib/artwork';
import { Avatar } from '../components/Account';
import { usePlayerCtx } from '../hooks/usePlayerContext';
import { useRouter } from '../hooks/useRouter';
import { PlayIcon } from '../components/Icons';
import { TogetherCard } from '../components/Together';
import { SITE, shareLink, PENDING_ROOM, PENDING_USER, profileLink } from '../lib/deepLink';

/** Invitar a alguien a Onda (con tu @usuario, para que te añada) */
function InviteButton({ username }: { username?: string }) {
  const [msg, setMsg] = useState('');
  return (
    <>
      <button
        className="btn btn-outline btn-sm"
        onClick={async () => {
          const r = await shareLink(username ? `Vente a Onda y sígueme: soy @${username}` : 'Prueba Onda, música gratis con letras, listas y escuchar juntos', username ? profileLink(username) : SITE);
          if (r === 'copied') setMsg('Enlace copiado.');
        }}
      >
        Invitar amigos
      </button>
      {msg && <span className="muted small"> {msg}</span>}
    </>
  );
}

const LIVE_MS = 12 * 60 * 1000;

function ago(at: number) {
  const m = Math.round((Date.now() - at) / 60000);
  if (m < 60) return `hace ${Math.max(1, m)} min`;
  const h = Math.round(m / 60);
  if (h < 24) return `hace ${h} h`;
  const d = Math.round(h / 24);
  return d === 1 ? 'ayer' : `hace ${d} días`;
}

export function FriendsView() {
  const { status, profile } = useAccount();
  const { go } = useRouter();
  const { controls } = usePlayerCtx();
  const [friends, setFriends] = useState<Friend[] | null>(null);
  const [error, setError] = useState('');
  // enlace de perfil de alguien (?u=usuario): su @ listo para seguirle
  const [query, setQuery] = useState(() => {
    const u = sessionStorage.getItem(PENDING_USER);
    return u ? `@${u}` : '';
  });
  const [adding, setAdding] = useState(false);
  const [addMsg, setAddMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [, tick] = useState(0);

  // Lo que escuchan tus amigos, solo con Onda a la vista: con el móvil bloqueado en esta pantalla,
  // cada canción de cada amigo despertaba el móvil para nada.
  const [shown, setShown] = useState(!appHidden());
  useEffect(() => onVisibility(() => setShown(!appHidden())), []);
  useEffect(() => {
    if (status !== 'in' || !shown) return;
    return watchFriends(setFriends, (e) => setError(e.message));
  }, [status, shown]);
  // refresca los "hace X min"
  useEffect(() => {
    const t = setInterval(() => !appHidden() && tick((n) => n + 1), 60000);
    return () => clearInterval(t);
  }, []);

  if (!cloudEnabled || status === 'off' || status === 'out')
    return (
      <div className="friends">
        <h1>Amigos</h1>
        <div className="empty-state">
          <p>
            {sessionStorage.getItem(PENDING_ROOM)
              ? `Te han invitado a escuchar juntos (sala ${sessionStorage.getItem(PENDING_ROOM)}). Entra en tu cuenta para unirte.`
              : sessionStorage.getItem(PENDING_USER)
              ? `@${sessionStorage.getItem(PENDING_USER)} te ha invitado a Onda. Entra en tu cuenta (o créala) para seguirle.`
              : 'Entra en tu cuenta para añadir amigos y ver qué están escuchando.'}
          </p>
          {cloudEnabled && (
            <button className="btn btn-primary" onClick={() => go({ name: 'settings' })}>
              Entrar o crear cuenta
            </button>
          )}
        </div>
      </div>
    );

  const add = async (e: FormEvent) => {
    e.preventDefault();
    setAdding(true);
    setAddMsg(null);
    try {
      const p = await findByUsername(query);
      if (!p) setAddMsg({ ok: false, text: `No hay nadie con el usuario @${query.replace(/^@/, '')}.` });
      else {
        await follow(p.uid);
        sessionStorage.removeItem(PENDING_USER);
        setAddMsg({ ok: true, text: `Ahora sigues a ${p.name || '@' + p.username}.` });
        setQuery('');
      }
    } catch (err) {
      setAddMsg({ ok: false, text: (err as Error).message });
    } finally {
      setAdding(false);
    }
  };

  return (
    <div className="friends">
      <div className="friends-head">
        <h1>Amigos</h1>
        {profile && (
          <button className="btn btn-ghost btn-sm" onClick={() => go({ name: 'user', uid: profile.uid })}>
            Mi perfil
          </button>
        )}
        <InviteButton username={profile?.username} />
      </div>
      <TogetherCard />
      {profile?.username && (
        <p className="muted">
          Tu usuario es <b className="strong">@{profile.username}</b>. Pásaselo a tus amigos para que te añadan.
        </p>
      )}

      {query && query === `@${sessionStorage.getItem(PENDING_USER)}` && (
        <p className="small">Te han invitado: pulsa <b>Añadir</b> para seguir a {query}.</p>
      )}
      <form className="friend-add" onSubmit={add}>
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="@usuario de tu amigo" aria-label="Usuario de tu amigo" maxLength={21} />
        <button className="btn btn-primary btn-sm" disabled={adding || !query.trim()}>
          {adding ? 'Buscando…' : 'Añadir'}
        </button>
      </form>
      {addMsg && (
        <p className={`small ${addMsg.ok ? 'ok-text' : 'error'}`} role="status">
          {addMsg.text}
        </p>
      )}
      {error && (
        <p className="error small" role="alert">
          {error}
        </p>
      )}

      <FollowersSection friends={friends} />

      {friends === null ? (
        <p className="muted">Cargando…</p>
      ) : friends.length === 0 ? (
        <div className="empty-state">
          <p>Aún no sigues a nadie. Escribe el @usuario de un amigo arriba.</p>
        </div>
      ) : (
        <ul className="friend-list">
          {friends.map((f) => {
            const np = f.share ? f.nowPlaying : null;
            const live = np && Date.now() - np.at < LIVE_MS;
            return (
              <li key={f.uid} className="friend">
                <button className="friend-avatar" onClick={() => go({ name: 'user', uid: f.uid })} aria-label={`Ver el perfil de ${f.name || '@' + f.username}`}>
                  <Avatar profile={f} size={52} />
                  {live && <span className="live-dot" title="Escuchando ahora" />}
                </button>
                <div className="friend-text">
                  <div className="friend-name">
                    <button className="link-btn strong" onClick={() => go({ name: 'user', uid: f.uid })}>
                      {f.name || '@' + f.username}
                    </button>
                    <span className="muted small">@{f.username}</span>
                    {f.mutual && <span className="pill">Te sigue</span>}
                    <button
                      className="btn btn-ghost btn-sm friend-remove"
                      onClick={() => {
                        if (window.confirm(`¿Dejar de seguir a ${f.name || '@' + f.username}?`)) void unfollow(f.uid);
                      }}
                    >
                      Quitar
                    </button>
                  </div>
                  {np ? (
                    <button
                      className="friend-np"
                      onClick={() => controls.playList([{ id: '', title: np.title, artist: np.artist, thumb: np.cover, cover: np.cover, durationMs: 0 }], 0, `Lo que escucha ${f.name}`)}
                      title="Escuchar esta canción"
                    >
                      {np.cover && <img src={sizedArt(np.cover, 144)} alt="" />}
                      <span className="ellipsis">
                        {np.title} <span className="muted">de {np.artist}</span>
                      </span>
                      <span className="muted small friend-when">{live ? 'ahora' : ago(np.at)}</span>
                      <PlayIcon size={16} />
                    </button>
                  ) : (
                    <span className="muted small">{f.share ? 'Todavía no ha escuchado nada' : 'No comparte lo que escucha'}</span>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/** «Te siguen»: quién te ha añadido, con lo nuevo marcado y un botón para seguirle tú también. */
function FollowersSection({ friends }: { friends: Friend[] | null }) {
  const fol = useFollowers();
  const { go } = useRouter();
  // lo que era nuevo al abrir Amigos se sigue marcando mientras estás aquí
  const [seenAtOpen] = useState(fol.seen);
  const [busy, setBusy] = useState('');
  useEffect(() => {
    markFollowersSeen();
  }, [fol.list.length]);
  if (!fol.list.length) return null;
  const mine = new Set((friends ?? []).map((f) => f.uid));
  return (
    <section className="followers">
      <h2>
        Te siguen <span className="muted small">· {fol.list.length}</span>
      </h2>
      <ul className="follower-list">
        {fol.list.map((f) => (
          <li key={f.uid} className="follower">
            <button className="follower-open" onClick={() => go({ name: 'user', uid: f.uid })} aria-label={`Ver el perfil de ${f.name || '@' + f.username}`}>
              <Avatar profile={f} size={40} />
            </button>
            <span className="follower-text">
              <b>{f.name || '@' + f.username}</b>
              <span className="muted small">
                @{f.username} · {ago(f.since)}
              </span>
            </span>
            {f.since > seenAtOpen && <span className="pill new">Nuevo</span>}
            {mine.has(f.uid) ? (
              <span className="muted small">Os seguís</span>
            ) : (
              <button
                className="btn btn-primary btn-sm"
                disabled={busy === f.uid}
                onClick={() => {
                  setBusy(f.uid);
                  void follow(f.uid).finally(() => setBusy(''));
                }}
              >
                Seguir también
              </button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
