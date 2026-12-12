import { useEffect, useState } from 'react';
import { api, type Device } from '../lib/api';
import type { Mode, Playback } from '../hooks/usePlayback';

interface Props {
  pb: Playback;
  mode: Mode;
  setMode: (m: Mode) => void;
  onClose: () => void;
}

export function DeviceSheet({ pb, mode, setMode, onClose }: Props) {
  const [devices, setDevices] = useState<Device[] | null>(null);

  useEffect(() => {
    const load = () => api.devices().then((r) => setDevices(r.devices)).catch(() => setDevices([]));
    void load();
    const id = window.setInterval(load, 4000);
    return () => window.clearInterval(id);
  }, []);

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Dispositivos">
        <h3>¿Dónde suena?</h3>
        <div className="segmented">
          <button className={mode === 'browser' ? 'on' : ''} onClick={() => setMode('browser')}>
            Este dispositivo
          </button>
          <button className={mode === 'remote' ? 'on' : ''} onClick={() => setMode('remote')}>
            Modo mando
          </button>
        </div>
        <p className="muted small">
          {mode === 'browser'
            ? 'La música suena dentro de esta app.'
            : 'Esta app hace de mando: la música suena en la app oficial de Spotify (móvil, PC, altavoz…).'}
        </p>

        <h4>Dispositivos de Spotify</h4>
        {devices === null && <p className="muted">Buscando…</p>}
        {devices?.length === 0 && (
          <p className="muted">
            No hay ninguno. Abre la app de Spotify en tu móvil u ordenador y reproduce algo un momento.
          </p>
        )}
        <ul className="devices">
          {devices?.map((d) => (
            <li key={d.id ?? d.name}>
              <button
                className={`device ${d.is_active ? 'active' : ''}`}
                disabled={!d.id}
                onClick={() => {
                  if (!d.id) return;
                  if (d.id !== pb.deviceId && mode === 'browser') setMode('remote');
                  void pb.controls.transferTo(d.id);
                  onClose();
                }}
              >
                <span>{d.name}</span>
                <span className="muted small">{d.is_active ? 'Sonando' : d.type}</span>
              </button>
            </li>
          ))}
        </ul>
        <a className="btn btn-ghost" href="spotify:">
          Abrir la app de Spotify
        </a>
        <button className="btn btn-primary" onClick={onClose}>
          Cerrar
        </button>
      </div>
    </div>
  );
}
