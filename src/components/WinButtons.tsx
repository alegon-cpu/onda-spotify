import { useEffect, useState } from 'react';
import { desktop } from '../lib/device';

/**
 * Botones de la ventana (minimizar, maximizar y cerrar) de la app de PC en Rust. En la de Electron
 * los ponía Windows encima de la barra de Onda; aquí los dibuja Onda con el mismo aspecto.
 */
export function WinButtons({ max = true }: { max?: boolean }) {
  const win = desktop?.win;
  const [maxed, setMaxed] = useState(false);
  useEffect(() => win?.onMaximized?.(setMaxed), [win]);
  if (!win) return null;
  return (
    <div className="win-buttons">
      <button onClick={win.minimize} aria-label="Minimizar" title="Minimizar">
        <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
          <path d="M0 5h10" stroke="currentColor" />
        </svg>
      </button>
      {max && (
        <button onClick={win.toggleMaximize} aria-label={maxed ? 'Restaurar' : 'Maximizar'} title={maxed ? 'Restaurar' : 'Maximizar'}>
          <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true" fill="none" stroke="currentColor">
            {maxed ? (
              <>
                <rect x="0.5" y="2.5" width="7" height="7" />
                <path d="M2.5 2.5V0.5h7v7h-2" />
              </>
            ) : (
              <rect x="0.5" y="0.5" width="9" height="9" />
            )}
          </svg>
        </button>
      )}
      <button className="close" onClick={win.close} aria-label="Cerrar" title="Cerrar">
        <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
          <path d="M0 0l10 10M10 0L0 10" stroke="currentColor" />
        </svg>
      </button>
    </div>
  );
}
