// Onda Connect: elegir en qué aparato de tu cuenta suena la música y controlarlo desde aquí.
import { useState } from 'react';
import { createPortal } from 'react-dom';
import { DEVICE_NAME, useConnect, type RemoteDevice } from '../lib/remote';
import { bringHere, chooseDevice } from '../hooks/useConnected';
import { usePlayerCtx } from '../hooks/usePlayerContext';
import { DevicesIcon } from './Icons';

const kindLabel = (d: Pick<RemoteDevice, 'kind'>) => (d.kind === 'pc' ? 'Ordenador' : 'Móvil');

/** Botón de aparatos: solo sale con cuenta y si hay otro aparato encendido (o se controla uno). */
export function DeviceButton({ className = '' }: { className?: string }) {
  const { on, devices, target } = useConnect();
  const [open, setOpen] = useState(false);
  if (!on || (!devices.length && !target)) return null;
  return (
    <>
      <button
        className={`icon-btn devices-btn ${target ? 'on' : ''} ${className}`}
        onClick={(e) => {
          e.stopPropagation();
          setOpen(true);
        }}
        aria-label="Elegir aparato"
        title="Elegir dónde suena"
      >
        <DevicesIcon size={20} />
        {!target && devices.some((d) => d.playing) && <span className="devices-dot" aria-hidden="true" />}
      </button>
      {open && <DeviceSheet onClose={() => setOpen(false)} />}
    </>
  );
}

function DeviceSheet({ onClose }: { onClose: () => void }) {
  const { devices, target } = useConnect();
  const pick = (id: string | null) => {
    chooseDevice(id);
    onClose();
  };
  return createPortal(
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet devices-sheet" role="dialog" aria-label="Elegir aparato" onClick={(e) => e.stopPropagation()}>
        <h3>¿Dónde suena?</h3>
        <p className="muted small">Tus aparatos con la misma cuenta. Al elegir uno, la música pasa a sonar allí y este hace de mando.</p>
        <ul className="devices-list">
          <li>
            <button className={`device ${target ? '' : 'current'}`} onClick={() => pick(null)}>
              <DevicesIcon size={22} />
              <span className="device-text">
                <span className="device-name">Este aparato</span>
                <span className="muted small">{DEVICE_NAME}</span>
              </span>
              {!target && <span className="pill">Aquí</span>}
            </button>
          </li>
          {devices.map((d) => (
            <li key={d.id}>
              <button className={`device ${target === d.id ? 'current' : ''}`} onClick={() => pick(d.id)}>
                <DevicesIcon size={22} />
                <span className="device-text">
                  <span className="device-name">{d.name || kindLabel(d)}</span>
                  <span className="muted small">
                    {d.track ? `${d.playing ? 'Sonando' : 'En pausa'}: ${d.track.title} · ${d.track.artist}` : 'Sin nada puesto'}
                  </span>
                </span>
                {target === d.id && <span className="pill">Controlando</span>}
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>,
    document.body,
  );
}

/**
 * Franja sobre la barra: avisa si se está controlando otro aparato, o si en otro aparato de tu
 * cuenta está sonando algo y aquí no, para controlarlo o traerte la música.
 */
export function ConnectBar() {
  const { on, devices, target } = useConnect();
  const { state } = usePlayerCtx();
  if (!on) return null;
  if (target) {
    const d = devices.find((x) => x.id === target);
    return (
      <div className="connect-bar on" role="status">
        <DevicesIcon size={16} />
        <span>
          Sonando en <b>{d?.name ?? 'otro aparato'}</b>
        </span>
        <button className="btn btn-sm btn-outline" onClick={() => chooseDevice(null)}>
          Escuchar aquí
        </button>
      </div>
    );
  }
  const other = devices.find((d) => d.playing && d.track);
  if (!other || state.isPlaying || state.loading) return null;
  return (
    <div className="connect-bar" role="status">
      <DevicesIcon size={16} />
      <span className="connect-text">
        En <b>{other.name}</b>: {other.track!.title}
      </span>
      <button className="btn btn-sm btn-outline" onClick={() => chooseDevice(other.id)}>
        Controlar
      </button>
      <button className="btn btn-sm btn-primary" onClick={() => bringHere(other.id)}>
        Escuchar aquí
      </button>
    </div>
  );
}
