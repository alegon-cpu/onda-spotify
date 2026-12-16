import { useState } from 'react';
import { isAndroid, isIOS, isMobile, isNativeApp } from '../lib/device';
import { InstallButton } from './InstallSection';

const DL = 'https://github.com/alegon-cpu/onda-spotify/releases/latest/download/';
const KEY = 'onda.welcomeDone';

/**
 * Bienvenida para quien abre Onda por primera vez (en el navegador): qué es, y cómo tenerla en el
 * móvil o en el PC. Se va sola al empezar a escuchar o con «Entendido».
 */
export function Welcome({ onStart }: { onStart: () => void }) {
  const [done, setDone] = useState(() => localStorage.getItem(KEY) === '1');
  const close = () => {
    localStorage.setItem(KEY, '1');
    setDone(true);
  };
  if (isNativeApp) {
    return (
      <div className="welcome-card">
        <h2>Tu música, a tu manera</h2>
        <p>Escucha unas cuantas canciones y Onda aprenderá tus gustos: mixes, artistas parecidos y descubrimientos hechos para ti.</p>
        <button className="btn btn-primary" onClick={onStart}>
          Buscar música
        </button>
      </div>
    );
  }
  if (done) return null;
  const windows = !isMobile && /Windows/.test(navigator.userAgent);
  return (
    <section className="welcome" aria-labelledby="welcome-h">
      <h2 id="welcome-h">Toda la música, gratis</h2>
      <p className="welcome-lead">Busca cualquier canción, artista o disco y escúchalo al momento, sin cuenta y sin pagar. Las apps de Android y de Windows, además, quitan los anuncios.</p>
      <ul className="welcome-points">
        <li>
          <b>Lo tuyo, en todos lados.</b> Favoritos, listas e historial iguales en el móvil y en el PC si entras con tu cuenta.
        </li>
        <li>
          <b>Aprende de lo que escuchas.</b> Mixes, radios y descubrimientos hechos para ti.
        </li>
        <li>
          <b>Escucha con amigos.</b> Crea una sala y sonará lo mismo a la vez en todos.
        </li>
      </ul>
      <div className="btn-row">
        <button
          className="btn btn-primary"
          onClick={() => {
            close();
            onStart();
          }}
        >
          Empezar a escuchar
        </button>
        {isAndroid && (
          <a className="btn btn-outline" href={`${DL}Onda.apk`}>
            Descargar la app de Android
          </a>
        )}
        {windows && (
          <a className="btn btn-outline" href={`${DL}Onda-Setup.exe`}>
            Descargar para Windows
          </a>
        )}
        {(isIOS || (!isAndroid && !windows)) && <InstallButton compact />}
        <button className="btn btn-ghost" onClick={close}>
          Entendido
        </button>
      </div>
      {isAndroid && <p className="muted small">Al abrir el archivo, Android puede pedirte permitir instalar apps de esta fuente.</p>}
    </section>
  );
}
