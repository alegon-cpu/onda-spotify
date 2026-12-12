import { isIOS } from '../lib/device';

interface Props {
  reason: 'sdk' | 'stalled';
  detail?: string | null;
  onUseRemote: () => void;
  onDismiss: () => void;
}

/** Sugerencia de pasar a "modo mando" cuando el audio en el navegador no va bien. */
export function RemoteHint({ reason, detail, onUseRemote, onDismiss }: Props) {
  return (
    <div className="banner" role="alert">
      <div>
        <b>{reason === 'stalled' ? 'La reproducción se ha cortado' : 'No se puede reproducir aquí'}</b>
        <p className="small">
          {isIOS
            ? 'En iPhone/iPad, Safari a veces corta el audio de las webs o no deja conectar el reproductor. '
            : detail
              ? `${detail.replace(/\.?$/, '.')} `
              : ''}
          Con el <b>modo mando</b> la música suena en la app oficial de Spotify y desde aquí la controlas
          (buscar, listas, pausa, saltar…).
        </p>
      </div>
      <div className="banner-actions">
        <button className="btn btn-primary btn-sm" onClick={onUseRemote}>
          Usar modo mando
        </button>
        <button className="btn btn-ghost btn-sm" onClick={onDismiss}>
          Ahora no
        </button>
      </div>
    </div>
  );
}
