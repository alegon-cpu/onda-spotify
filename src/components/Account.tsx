import { useRef, useState, type FormEvent } from 'react';
import {
  cloudEnabled,
  deleteAccount,
  photoFromFile,
  refreshUser,
  resendVerification,
  resetPassword,
  signIn,
  signOutNow,
  signUp,
  updateProfile,
  useAccount,
  type Profile,
  newFollowersCount,
  useFollowers,
} from '../lib/cloud';
import { hashHue } from '../lib/color';
import { useRouter } from '../hooks/useRouter';

export function Avatar({ profile, size = 40 }: { profile: Pick<Profile, 'uid' | 'name' | 'username' | 'photo'> | null; size?: number }) {
  const label = (profile?.name || profile?.username || '?').trim();
  if (profile?.photo) return <img className="avatar" src={profile.photo} alt="" width={size} height={size} />;
  return (
    <span className="avatar" style={{ width: size, height: size, fontSize: size * 0.42, ['--h' as string]: hashHue(profile?.uid ?? label) }} aria-hidden="true">
      {label.charAt(0).toUpperCase()}
    </span>
  );
}

/** Tarjeta de cuenta en Ajustes: entrar / crear cuenta, o tu perfil. */
export function AccountCard() {
  const acc = useAccount();
  if (!cloudEnabled)
    return (
      <p className="muted small note">
        Las cuentas (perfil, correo y amigos) todavía no están activadas en esta instalación de Onda.
      </p>
    );
  if (acc.status === 'loading') return <p className="muted small note">Cargando tu cuenta…</p>;
  if (acc.status !== 'in') return <AuthForm />;
  return <ProfileEditor />;
}

function AuthForm() {
  const [mode, setMode] = useState<'in' | 'up'>('in');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    setInfo('');
    try {
      if (mode === 'in') await signIn(email, password);
      else await signUp(email, password, name, username);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const forgot = async () => {
    setError('');
    if (!email.trim()) return setError('Escribe tu correo y vuelve a pulsar "He olvidado la contraseña".');
    try {
      await resetPassword(email);
      setInfo(`Te hemos enviado un correo a ${email.trim()} para cambiar la contraseña.`);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <form className="auth" onSubmit={submit}>
      <p className="muted small">Con una cuenta tienes perfil, puedes añadir amigos y ver qué están escuchando.</p>
      <div className="segmented" role="tablist">
        <button type="button" role="tab" aria-selected={mode === 'in'} className={mode === 'in' ? 'on' : ''} onClick={() => setMode('in')}>
          Entrar
        </button>
        <button type="button" role="tab" aria-selected={mode === 'up'} className={mode === 'up' ? 'on' : ''} onClick={() => setMode('up')}>
          Crear cuenta
        </button>
      </div>
      {mode === 'up' && (
        <div className="auth-two">
          <label className="field">
            Nombre
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} autoComplete="name" required />
          </label>
          <label className="field">
            Usuario
            <input value={username} onChange={(e) => setUsername(e.target.value)} maxLength={21} placeholder="@tu_usuario" autoComplete="username" required />
          </label>
        </div>
      )}
      <label className="field">
        Correo
        <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required />
      </label>
      <label className="field">
        Contraseña
        <input
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete={mode === 'in' ? 'current-password' : 'new-password'}
          minLength={6}
          required
        />
      </label>
      {error && (
        <p className="error small" role="alert">
          {error}
        </p>
      )}
      {info && <p className="small ok-text">{info}</p>}
      <div className="btn-row">
        <button className="btn btn-primary" disabled={busy}>
          {busy ? 'Un momento…' : mode === 'in' ? 'Entrar' : 'Crear cuenta'}
        </button>
        {mode === 'in' && (
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => void forgot()}>
            He olvidado la contraseña
          </button>
        )}
      </div>
    </form>
  );
}

function ProfileEditor() {
  const { user, profile } = useAccount();
  const { go } = useRouter();
  const [edit, setEdit] = useState(false);
  const [form, setForm] = useState({ name: '', username: '', bio: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const photoRef = useRef<HTMLInputElement>(null);
  const newFollowers = newFollowersCount(useFollowers());

  const act = async (fn: () => Promise<unknown>, done?: string) => {
    setBusy(true);
    setError('');
    setInfo('');
    try {
      await fn();
      if (done) setInfo(done);
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  };

  const startEdit = () => {
    setForm({ name: profile?.name ?? '', username: profile?.username ?? '', bio: profile?.bio ?? '' });
    setEdit(true);
  };

  return (
    <div className="profile">
      <div className="profile-head">
        <button className="profile-photo" onClick={() => photoRef.current?.click()} title="Cambiar foto" aria-label="Cambiar foto de perfil">
          <Avatar profile={profile && { ...profile }} size={76} />
          <span className="profile-photo-badge" aria-hidden="true">📷</span>
        </button>
        <input
          ref={photoRef}
          type="file"
          accept="image/*"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (f) void act(async () => updateProfile({ photo: await photoFromFile(f) }), 'Foto actualizada.');
          }}
        />
        <div className="profile-id">
          <h2>{profile?.name || 'Tu perfil'}</h2>
          {profile?.username && <span className="muted">@{profile.username}</span>}
          {profile?.bio && <p className="profile-bio">{profile.bio}</p>}
        </div>
      </div>

      {edit ? (
        <form
          className="auth"
          onSubmit={(e) => {
            e.preventDefault();
            void act(() => updateProfile(form), 'Perfil guardado.').then((ok) => ok && setEdit(false));
          }}
        >
          <div className="auth-two">
            <label className="field">
              Nombre
              <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} maxLength={40} required />
            </label>
            <label className="field">
              Usuario
              <input value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} maxLength={21} required />
            </label>
          </div>
          <label className="field">
            Sobre ti
            <input value={form.bio} onChange={(e) => setForm({ ...form, bio: e.target.value })} maxLength={120} placeholder="Opcional" />
          </label>
          <div className="btn-row">
            <button className="btn btn-primary btn-sm" disabled={busy}>
              Guardar
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEdit(false)}>
              Cancelar
            </button>
          </div>
        </form>
      ) : (
        <div className="btn-row">
          <button className="btn btn-primary btn-sm" onClick={() => go({ name: 'friends' })}>
            Amigos
            {newFollowers > 0 && <span className="nav-badge">{newFollowers}</span>}
          </button>
          <button className="btn btn-ghost btn-sm" onClick={startEdit}>
            Editar perfil
          </button>
          <button className="btn btn-ghost btn-sm" onClick={() => photoRef.current?.click()} disabled={busy}>
            Cambiar foto
          </button>
          {profile?.photo && (
            <button className="btn btn-ghost btn-sm" onClick={() => void act(() => updateProfile({ photo: '' }), 'Foto quitada.')} disabled={busy}>
              Quitar foto
            </button>
          )}
        </div>
      )}

      <div className="set-row">
        <div>
          <div className="set-title">Correo</div>
          <div className="muted small">
            {user?.email} · {user?.verified ? 'verificado' : 'sin verificar'}
          </div>
        </div>
        {!user?.verified && (
          <div className="btn-row">
            <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => void act(resendVerification, `Te hemos enviado el enlace a ${user?.email}.`)}>
              Enviar enlace
            </button>
            <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => void act(refreshUser)}>
              Ya lo he verificado
            </button>
          </div>
        )}
      </div>
      <div className="set-row">
        <div>
          <div className="set-title">Compartir lo que escucho</div>
          <div className="muted small">Tus amigos ven la canción que está sonando.</div>
        </div>
        <button
          role="switch"
          aria-checked={profile?.share !== false}
          aria-label="Compartir lo que escucho"
          className={`toggle ${profile?.share !== false ? 'on' : ''}`}
          onClick={() => void act(() => updateProfile({ share: !(profile?.share !== false) }))}
        >
          <span />
        </button>
      </div>
      <div className="set-row">
        <div>
          <div className="set-title">Contraseña</div>
          <div className="muted small">Te llega un correo para poner una nueva.</div>
        </div>
        <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => void act(() => resetPassword(user?.email ?? ''), `Correo enviado a ${user?.email}.`)}>
          Cambiar contraseña
        </button>
      </div>

      {error && (
        <p className="error small" role="alert">
          {error}
        </p>
      )}
      {info && <p className="small ok-text">{info}</p>}

      <div className="btn-row profile-foot">
        <button className="btn btn-ghost btn-sm" onClick={() => void act(signOutNow)}>
          Cerrar sesión
        </button>
        <button
          className="btn btn-danger btn-sm"
          onClick={() => {
            if (window.confirm('¿Borrar tu cuenta de Onda? Se borran tu perfil y tus amigos. Tu música guardada en este dispositivo no se toca.'))
              void act(deleteAccount);
          }}
        >
          Borrar cuenta
        </button>
      </div>
    </div>
  );
}
