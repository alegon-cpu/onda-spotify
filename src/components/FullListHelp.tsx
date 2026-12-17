import { useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { fillFromFile, linkPlaylist } from "../lib/linked";
import { detectSource, spotifyTrackIds, spotifyTracks } from "../lib/importer";
import type { Item } from "../lib/listFiles";
import type { Playlist } from "../lib/types";

const EXPORTIFY = "https://exportify.app/";
const TUNEMYMUSIC = "https://www.tunemymusic.com/es/transfer";
const SPOTIFY_DEV = "https://developer.spotify.com/dashboard";
const VERCEL = "https://vercel.com/";

/**
 * Spotify solo deja ver las primeras 100 canciones de una lista sin su conexión oficial.
 * Aquí se explican las maneras de traerla entera, con botones que llevan a cada página.
 */
export function FullListHelp({
  p,
  onClose,
}: {
  p: Playlist;
  onClose: () => void;
}) {
  const [open, setOpen] = useState<
    "copy" | "file" | "deezer" | "split" | "keys"
  >(p.link?.source === "apple" ? "file" : "copy");
  // canciones copiadas de la app de Spotify y lo que se ha leído de ellas
  const [pasted, setPasted] = useState("");
  const [read, setRead] = useState<{ items: Item[]; failed: number } | null>(
    null,
  );
  const pastedIds = spotifyTrackIds(pasted);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<[number, number]>([0, 0]);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [dz, setDz] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);
  const service = p.link?.source === "apple" ? "Apple Music" : "Spotify";

  const pickFile = async (file: File) => {
    setBusy(true);
    setMsg(null);
    try {
      const r = await fillFromFile(p.id, file, (d, t) => setProgress([d, t]));
      const fixedTxt = r.fixed
        ? ` Se han quitado ${r.fixed} que habían entrado mal (con el código de Spotify en vez del nombre).`
        : "";
      setMsg({
        ok: true,
        text:
          (r.added
            ? `Listo: ${r.added === 1 ? "1 canción nueva" : `${r.added} canciones nuevas`} en «${p.name}» (el archivo tenía ${r.total}).`
            : `Ya tenías todas las canciones del archivo (${r.total}). No se ha repetido ninguna.`) +
          fixedTxt,
      });
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };

  const readPasted = async () => {
    setBusy(true);
    setMsg(null);
    setRead(null);
    try {
      const r = await spotifyTracks(pastedIds, (d, t) => setProgress([d, t]));
      setRead(r);
      if (!r.items.length)
        setMsg({
          ok: false,
          text: "No se ha podido leer ninguna de esas canciones.",
        });
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };
  const readText = read
    ? read.items.map((t) => `${t.title} - ${t.artist}`).join("\n")
    : "";
  const addRead = async () => {
    if (!read) return;
    setBusy(true);
    setMsg(null);
    try {
      const r = await fillFromFile(p.id, read.items, (d, t) =>
        setProgress([d, t]),
      );
      setMsg({
        ok: true,
        text:
          (r.added
            ? `Listo: ${r.added === 1 ? "1 canción nueva" : `${r.added} canciones nuevas`} en «${p.name}».`
            : `Ya tenías todas esas canciones (${r.total}). No se ha repetido ninguna.`) +
          (r.fixed ? ` Se han quitado ${r.fixed} que habían entrado mal.` : ""),
      });
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };

  const linkDeezer = async () => {
    const url = dz.trim();
    if (detectSource(url) !== "deezer" && detectSource(url) !== "short") {
      setMsg({
        ok: false,
        text: "Pega el enlace de la lista de Deezer (empieza por https://www.deezer.com/… o https://link.deezer.com/…).",
      });
      return;
    }
    setBusy(true);
    setMsg(null);
    try {
      await linkPlaylist(p.id, url);
      setMsg({
        ok: true,
        text: `Hecho: «${p.name}» ahora se mantiene al día con la lista de Deezer, entera.`,
      });
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };

  // una función que devuelve JSX (no un componente): así el campo de Deezer no pierde el foco al escribir
  const section = (
    id: typeof open,
    title: string,
    tag: string | undefined,
    children: ReactNode,
  ) => (
    <section className={`fl-way ${open === id ? "open" : ""}`}>
      <button
        className="fl-head"
        aria-expanded={open === id}
        onClick={() => setOpen(id)}
      >
        <span>{title}</span>
        {tag && <span className="fl-tag">{tag}</span>}
      </button>
      {open === id && <div className="fl-body">{children}</div>}
    </section>
  );

  return createPortal(
    <div className="sheet-backdrop" onClick={() => !busy && onClose()}>
      <div
        className="sheet full-list"
        role="dialog"
        aria-label="Traer la lista entera"
        onClick={(e) => e.stopPropagation()}
      >
        <h3>Traer la lista entera</h3>
        <p className="muted small">
          {service} solo deja ver a Onda las primeras 100 canciones de una
          lista. Las que ya tienes aquí no se pierden, pero para tener todas
          elige una de estas maneras:
        </p>

        {service === "Spotify" &&
          section(
            "copy",
            "Copiando las canciones de la app de Spotify",
            "Recomendada · sin cuenta",
            <>
              <ol>
                <li>
                  Abre «{p.name}» en la <b>app de Spotify del ordenador</b> (en
                  la web no se puede).
                </li>
                <li>
                  Haz clic en una canción, pulsa <kbd>Ctrl</kbd>+<kbd>A</kbd>{" "}
                  para marcarlas todas y luego <kbd>Ctrl</kbd>+<kbd>C</kbd>.
                </li>
                <li>
                  Vuelve aquí, haz clic en el cuadro de abajo y pulsa{" "}
                  <kbd>Ctrl</kbd>+<kbd>V</kbd>. Después, <b>Leer canciones</b>.
                </li>
              </ol>
              <textarea
                className="fl-input fl-paste"
                rows={3}
                placeholder="Pega aquí las canciones copiadas (https://open.spotify.com/track/…)"
                aria-label="Canciones copiadas de Spotify"
                value={pasted}
                disabled={busy}
                onChange={(e) => {
                  setPasted(e.target.value);
                  setRead(null);
                }}
              />
              <div className="fl-actions">
                <button
                  className="btn btn-sm btn-primary"
                  disabled={busy || !pastedIds.length}
                  onClick={() => void readPasted()}
                >
                  {pastedIds.length
                    ? `Leer ${pastedIds.length === 1 ? "1 canción" : `${pastedIds.length} canciones`}`
                    : "Leer canciones"}
                </button>
              </div>
              {read && read.items.length > 0 && (
                <>
                  <p className="muted small">
                    {read.items.length} canciones leídas
                    {read.failed
                      ? ` (${read.failed} no se han podido leer)`
                      : ""}
                    . Este es el texto, por si lo quieres:
                  </p>
                  <textarea
                    className="fl-input fl-paste"
                    rows={6}
                    readOnly
                    value={readText}
                    aria-label="Canciones leídas: canción - artista"
                  />
                  <div className="fl-actions">
                    <button
                      className="btn btn-sm btn-primary"
                      disabled={busy}
                      onClick={() => void addRead()}
                    >
                      Añadir a «{p.name}»
                    </button>
                    <button
                      className="btn btn-sm btn-outline"
                      onClick={() =>
                        void navigator.clipboard
                          ?.writeText(readText)
                          .then(() =>
                            setMsg({ ok: true, text: "Texto copiado." }),
                          )
                      }
                    >
                      Copiar el texto
                    </button>
                  </div>
                </>
              )}
              <p className="muted small">
                Lo que añadas después en Spotify, a partir de la 100, no llega
                solo: repite estos pasos cuando quieras (no se repite nada).
              </p>
            </>,
          )}

        {section(
          "file",
          "Con un archivo de la lista",
          "Gratis",
          <>
            <ol>
              <li>
                Pulsa <b>Abrir Exportify</b> y entra con tu cuenta de Spotify.
                Solo pide permiso para leer tus listas.
              </li>
              <li>
                Busca «{p.name}» y pulsa <b>Export</b>. Se descarga un archivo
                que acaba en <code>.csv</code>.
              </li>
              <li>
                Vuelve aquí, pulsa <b>Elegir el archivo</b> y escoge ese archivo
                (suele estar en Descargas).
              </li>
            </ol>
            <p className="muted small">
              Las canciones que ya tienes no se repiten ni se vuelven a buscar.
              Lo que añadas después en Spotify, a partir de la 100, no llega
              solo: repite estos pasos cuando quieras.
            </p>
            <div className="fl-actions">
              <a
                className="btn btn-sm btn-outline"
                href={EXPORTIFY}
                target="_blank"
                rel="noreferrer"
              >
                Abrir Exportify
              </a>
              <button
                className="btn btn-sm btn-primary"
                disabled={busy}
                onClick={() => fileInput.current?.click()}
              >
                Elegir el archivo
              </button>
              <input
                ref={fileInput}
                type="file"
                accept=".csv,.tsv,.txt,.m3u,.m3u8,.xspf,.xml,text/csv"
                hidden
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = "";
                  if (f) void pickFile(f);
                }}
              />
            </div>
          </>,
        )}

        {section(
          "deezer",
          "Pasarla a Deezer",
          "Se mantiene al día",
          <>
            <ol>
              <li>
                Pulsa <b>Abrir TuneMyMusic</b>, elige <b>{service}</b> como
                origen y pega el enlace de tu lista (lo tienes en «Ver
                original»).
              </li>
              <li>
                Elige <b>Deezer</b> como destino y entra con tu cuenta de Deezer
                (es gratis crearla). Pulsa <b>Iniciar transferencia</b>.
              </li>
              <li>
                En Deezer, abre la lista nueva, pulsa{" "}
                <b>Compartir → Copiar enlace</b> y pégalo aquí abajo.
              </li>
            </ol>
            <p className="muted small">
              Onda la lee entera y la mantiene al día con la de Deezer (no con
              la de {service}: lo que cambies allí tendrías que pasarlo otra
              vez). La versión gratis de TuneMyMusic tiene un límite de
              canciones por traspaso.
            </p>
            <div className="fl-actions">
              <a
                className="btn btn-sm btn-outline"
                href={TUNEMYMUSIC}
                target="_blank"
                rel="noreferrer"
              >
                Abrir TuneMyMusic
              </a>
            </div>
            <div className="fl-actions">
              <input
                className="fl-input"
                type="url"
                inputMode="url"
                placeholder="https://www.deezer.com/playlist/…"
                aria-label="Enlace de la lista de Deezer"
                value={dz}
                disabled={busy}
                onChange={(e) => setDz(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && void linkDeezer()}
              />
              <button
                className="btn btn-sm btn-primary"
                disabled={busy || !dz.trim()}
                onClick={() => void linkDeezer()}
              >
                Enlazar con Deezer
              </button>
            </div>
          </>,
        )}

        {section(
          "split",
          `Partirla en ${service}`,
          undefined,
          <>
            <ol>
              <li>
                En {service}, crea listas de menos de 100 canciones con partes
                de la tuya, por ejemplo «{p.name} 1», «{p.name} 2»…
              </li>
              <li>
                En Onda, pulsa <b>Importar lista</b> y pega el enlace de cada
                parte, con «Mantenerla al día» marcado.
              </li>
            </ol>
            <p className="muted small">
              Cada parte se mantiene al día entera, pero tendrás varias listas
              en vez de una.
            </p>
            {p.link && (
              <div className="fl-actions">
                <a
                  className="btn btn-sm btn-outline"
                  href={p.link.url}
                  target="_blank"
                  rel="noreferrer"
                >
                  Abrir la lista en {service}
                </a>
              </div>
            )}
          </>,
        )}

        {service === "Spotify" &&
          section(
            "keys",
            "Con la conexión oficial de Spotify",
            "Solo quien publica Onda",
            <>
              <p className="muted small">
                La única manera de que se lea entera y se mantenga al día sola.
                La hace una vez quien tiene Onda en Vercel, y vale para todos.
              </p>
              <ol>
                <li>
                  En <b>Spotify for Developers</b>, pulsa <b>Create app</b>:
                  nombre «Onda», cualquier descripción, Redirect URI{" "}
                  <code>https://onda-spotify.vercel.app/callback</code> y marca
                  solo <b>Web API</b>.
                </li>
                <li>
                  En la app, abre <b>Settings</b> y copia el <b>Client ID</b> y
                  el <b>Client secret</b>.
                </li>
                <li>
                  En <b>Vercel</b>, abre el proyecto →{" "}
                  <b>Settings → Environment Variables</b> y crea{" "}
                  <code>SPOTIFY_CLIENT_ID</code> y{" "}
                  <code>SPOTIFY_CLIENT_SECRET</code> con esos valores (en
                  Production).
                </li>
                <li>
                  Publica otra vez Onda. Después, pulsa «Actualizar ahora» en la
                  lista.
                </li>
              </ol>
              <p className="muted small">
                Las listas hechas por Spotify (Top, Mixes diarios…) siguen
                viéndose solo hasta la 100.
              </p>
              <div className="fl-actions">
                <a
                  className="btn btn-sm btn-outline"
                  href={SPOTIFY_DEV}
                  target="_blank"
                  rel="noreferrer"
                >
                  Abrir Spotify for Developers
                </a>
                <a
                  className="btn btn-sm btn-outline"
                  href={VERCEL}
                  target="_blank"
                  rel="noreferrer"
                >
                  Abrir Vercel
                </a>
              </div>
            </>,
          )}

        <div className="fl-status" role="status" aria-live="polite">
          {busy ? (
            <span className="muted small">
              {progress[1]
                ? `Buscando canciones… ${progress[0]} de ${progress[1]}`
                : "Leyendo…"}
            </span>
          ) : msg ? (
            <span className={`small ${msg.ok ? "" : "error"}`}>{msg.text}</span>
          ) : null}
        </div>
        <button className="btn btn-ghost" disabled={busy} onClick={onClose}>
          Cerrar
        </button>
      </div>
    </div>,
    document.body,
  );
}
