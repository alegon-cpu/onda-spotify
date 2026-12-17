// Ventana para escribir un texto (nombre de lista, enlace…). Sustituye a window.prompt, que la
// app de PC (Electron) no muestra: allí "Crear lista" o "Renombrar" no hacían nada.
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

interface Ask {
  title: string;
  message?: string;
  value?: string;
  placeholder?: string;
  ok?: string;
  /** campo de varias líneas (p. ej. para pegar enlaces largos) */
  multiline?: boolean;
  resolve: (v: string | null) => void;
}

let show: ((a: Ask) => void) | null = null;

/** Pide un texto. Devuelve lo escrito (sin espacios a los lados) o null si se cancela. */
export function askText(opts: Omit<Ask, 'resolve'>): Promise<string | null> {
  return new Promise((resolve) => {
    if (!show) return resolve(null);
    show({ ...opts, resolve });
  });
}

export function AskTextHost() {
  const [ask, setAsk] = useState<Ask | null>(null);
  const [value, setValue] = useState('');
  const field = useRef<HTMLInputElement & HTMLTextAreaElement>(null);

  useEffect(() => {
    show = (a) => {
      setAsk((prev) => {
        prev?.resolve(null);
        return a;
      });
      setValue(a.value ?? '');
    };
    return () => {
      show = null;
    };
  }, []);

  useEffect(() => {
    if (!ask) return;
    const t = window.setTimeout(() => {
      field.current?.focus();
      field.current?.select();
    }, 40);
    return () => window.clearTimeout(t);
  }, [ask]);

  if (!ask) return null;
  const done = (v: string | null) => {
    ask.resolve(v == null ? null : v.trim() || null);
    setAsk(null);
  };
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      done(null);
    } else if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (value.trim()) done(value);
    }
  };

  return createPortal(
    <div className="sheet-backdrop ask-backdrop" onClick={() => done(null)}>
      <form
        className="sheet ask-text"
        role="dialog"
        aria-label={ask.title}
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault();
          if (value.trim()) done(value);
        }}
      >
        <h3>{ask.title}</h3>
        {ask.message && <p className="muted small">{ask.message}</p>}
        {ask.multiline ? (
          <textarea ref={field} className="import-field" aria-label={ask.title} rows={3} value={value} placeholder={ask.placeholder} onChange={(e) => setValue(e.target.value)} onKeyDown={onKey} />
        ) : (
          <input ref={field} className="ask-input" aria-label={ask.title} value={value} placeholder={ask.placeholder} onChange={(e) => setValue(e.target.value)} onKeyDown={onKey} maxLength={100} />
        )}
        <div className="btn-row end">
          <button type="button" className="btn btn-ghost" onClick={() => done(null)}>
            Cancelar
          </button>
          <button type="submit" className="btn btn-primary" disabled={!value.trim()}>
            {ask.ok ?? 'Aceptar'}
          </button>
        </div>
      </form>
    </div>,
    document.body,
  );
}
