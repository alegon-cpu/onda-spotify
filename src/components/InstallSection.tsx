import { useState } from 'react';
import { useInstall } from '../hooks/useInstall';
import { ShareIcon } from './Icons';

export function InstallButton({ compact = false }: { compact?: boolean }) {
  const { installed, canPrompt, needsIosInstructions, install } = useInstall();
  const [showIos, setShowIos] = useState(false);

  if (installed) return compact ? null : <p className="muted">✔ La app ya está instalada en este dispositivo.</p>;
  if (!canPrompt && !needsIosInstructions)
    return compact ? null : (
      <p className="muted">
        Para instalarla usa Chrome o Edge en PC/Android (icono de instalar en la barra de direcciones) o Safari
        en iPhone.
      </p>
    );

  return (
    <>
      <button
        className={compact ? 'btn btn-ghost btn-sm' : 'btn btn-primary'}
        onClick={() => (canPrompt ? void install() : setShowIos(true))}
      >
        Instalar app
      </button>
      {showIos && (
        <div className="sheet-backdrop" onClick={() => setShowIos(false)}>
          <div className="sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Instalar en iPhone">
            <h3>Instalar en iPhone / iPad</h3>
            <ol className="steps">
              <li>
                Abre esta página en <b>Safari</b>.
              </li>
              <li>
                Pulsa <b>Compartir</b> <ShareIcon size={18} /> (abajo en iPhone, arriba en iPad).
              </li>
              <li>
                Elige <b>Añadir a pantalla de inicio</b> y pulsa <b>Añadir</b>.
              </li>
            </ol>
            <button className="btn btn-primary" onClick={() => setShowIos(false)}>
              Entendido
            </button>
          </div>
        </div>
      )}
    </>
  );
}
