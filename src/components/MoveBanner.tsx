import { moveLater, moveNow, useMoveState } from '../lib/move';

/** Aviso en la dirección de antes: Onda se ha mudado y se lleva tus datos. */
export function MoveBanner() {
  const s = useMoveState();
  if (s === 'none') return null;
  return (
    <div className="move-banner" role="dialog" aria-label="Onda tiene dirección nueva">
      <div>
        <b>Onda tiene dirección nueva: onda-app.vercel.app</b>
        <p>
          {s === 'blocked'
            ? 'No se ha podido preparar la mudanza. Inténtalo otra vez o usa Ajustes → Copia de seguridad → Exportar.'
            : s === 'moving'
              ? 'Pasando tus favoritos, listas e historial…'
              : 'Pulsa para llevarte tus favoritos, listas e historial. Si tenías cuenta, tendrás que volver a entrar.'}
        </p>
      </div>
      <div className="btn-row">
        <button className="btn btn-primary" onClick={() => void moveNow()} disabled={s === 'moving'}>
          Llevar mis datos
        </button>
        {s !== 'moving' && (
          <button className="btn btn-ghost" onClick={moveLater}>
            Ahora no
          </button>
        )}
      </div>
    </div>
  );
}
