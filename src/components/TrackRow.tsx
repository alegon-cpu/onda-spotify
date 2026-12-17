import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { askText } from "./AskText";
import {
  favoritesStore,
  library,
  playlistsStore,
  useStore,
} from "../lib/store";
import { canEdit } from "../lib/publicLists";
import { trackKey, type Track } from "../lib/types";
import { fmtTime } from "../lib/format";
import { useRouter } from "../hooks/useRouter";
import { usePlayerCtx } from "../hooks/usePlayerContext";
import {
  AlbumIcon,
  ArtistIcon,
  BackIcon,
  ChevronRightIcon,
  ExternalIcon,
  HeartBrokenIcon,
  HeartIcon,
  HeartOutlineIcon,
  MoreIcon,
  PlayNextIcon,
  PlusIcon,
  QueueIcon,
  RemoveIcon,
  ShareIcon,
} from "./Icons";
import { Eq } from "./Visualizer";
import { Art } from "./Art";
import { coolTrack, warmTrack } from "../lib/youtube";
import { shareLink, songLink } from "../lib/deepLink";

const CHUNK = 80;

interface Props {
  tracks: Track[];
  /** al pulsar: por defecto reproduce la lista desde esa canción */
  onPlay?: (index: number) => void;
  numbered?: boolean;
  showAlbum?: boolean;
  hideArt?: boolean;
  onRemove?: (t: Track, index: number) => void;
  removeLabel?: string;
  source?: string;
}

export function TrackRows({
  tracks,
  onPlay,
  numbered,
  showAlbum = true,
  hideArt,
  onRemove,
  removeLabel,
  source = "",
}: Props) {
  const { state, controls } = usePlayerCtx();
  const favs = useStore(favoritesStore);
  const { go } = useRouter();
  const [menu, setMenu] = useState<{ t: Track; i: number; at?: MenuAt } | null>(
    null,
  );
  const curKey = state.current ? trackKey(state.current) : "";
  const favKeys = new Set(favs.map(trackKey));
  // Listas largas: se pintan por tandas según bajas, no las 1000 canciones de golpe
  const [shown, setShown] = useState(CHUNK);
  const more = useRef<HTMLLIElement>(null);
  useEffect(() => {
    const el = more.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(
      (es) => es.some((e) => e.isIntersecting) && setShown((n) => n + CHUNK),
      { rootMargin: "800px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [shown, tracks.length]);
  // la canción que suena siempre se pinta, aunque esté muy abajo
  const curIdx = curKey ? tracks.findIndex((t) => trackKey(t) === curKey) : -1;
  const limit = Math.max(shown, curIdx + 1);

  return (
    <>
      <ol className={`rows ${hideArt ? "no-art" : ""}`}>
        {tracks.slice(0, limit).map((t, i) => {
          const k = trackKey(t);
          const isCur = k === curKey;
          const fav = favKeys.has(k);
          return (
            <li
              key={`${k}-${i}`}
              className={`row ${isCur ? "active" : ""}`}
              tabIndex={0}
              aria-current={isCur ? "true" : undefined}
              aria-label={`${t.title}, de ${t.artist}`}
              onClick={() =>
                isCur
                  ? controls.togglePlay()
                  : onPlay
                    ? onPlay(i)
                    : controls.playList(tracks, i, source)
              }
              onKeyDown={(e) => {
                if (e.target !== e.currentTarget) return;
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  e.currentTarget.click();
                } else if (
                  e.key === "ContextMenu" ||
                  (e.key === "F10" && e.shiftKey)
                ) {
                  e.preventDefault();
                  const r = e.currentTarget.getBoundingClientRect();
                  setMenu({
                    t,
                    i,
                    at: { x: r.left + 48, y: r.bottom, up: r.top },
                  });
                } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                  e.preventDefault();
                  const next = (
                    e.key === "ArrowDown"
                      ? e.currentTarget.nextElementSibling
                      : e.currentTarget.previousElementSibling
                  ) as HTMLElement | null;
                  if (next?.classList.contains("row")) next.focus();
                }
              }}
              onContextMenu={(e) => {
                e.preventDefault();
                setMenu({ t, i, at: { x: e.clientX, y: e.clientY } });
              }}
              onPointerEnter={(e) => e.pointerType === "mouse" && warmTrack(t)}
              onPointerLeave={coolTrack}
            >
              <span className="row-n">
                {isCur ? (
                  <Eq playing={state.isPlaying && !state.loading} />
                ) : numbered ? (
                  i + 1
                ) : null}
              </span>
              {!hideArt && <Art t={t} className="row-art" px={144} />}
              <span className="row-text">
                <span className="row-title">{t.title}</span>
                <span
                  className="row-artist link"
                  onClick={(e) => {
                    if (!t.artistId) return;
                    e.stopPropagation();
                    go({ name: "artist", id: t.artistId });
                  }}
                >
                  {t.artist}
                </span>
              </span>
              {showAlbum && (
                <span
                  className="row-album link"
                  onClick={(e) => {
                    if (!t.albumId) return;
                    e.stopPropagation();
                    go({ name: "album", id: t.albumId });
                  }}
                >
                  {t.album ?? ""}
                </span>
              )}
              <button
                className={`icon-btn sm heart ${fav ? "fav" : ""}`}
                onClick={(e) => {
                  e.stopPropagation();
                  library.toggleFav(t);
                }}
                aria-label={fav ? "Quitar de favoritos" : "Añadir a favoritos"}
              >
                {fav ? <HeartIcon size={18} /> : <HeartOutlineIcon size={18} />}
              </button>
              <span className="row-time">
                {t.durationMs ? fmtTime(t.durationMs) : ""}
              </span>
              <button
                className="icon-btn sm"
                onClick={(e) => {
                  e.stopPropagation();
                  const r = e.currentTarget.getBoundingClientRect();
                  setMenu({
                    t,
                    i,
                    at: { x: r.right, y: r.bottom + 4, up: r.top - 4 },
                  });
                }}
                aria-label={`Más opciones de «${t.title}»`}
                aria-haspopup="menu"
              >
                <MoreIcon size={18} />
              </button>
            </li>
          );
        })}
        {limit < tracks.length && (
          <li
            ref={more}
            className="rows-more"
            aria-hidden="true"
            style={{ height: (tracks.length - limit) * 56 }}
          />
        )}
      </ol>
      {menu && (
        <TrackMenu
          t={menu.t}
          at={menu.at}
          onClose={() => setMenu(null)}
          onRemove={onRemove ? () => onRemove(menu.t, menu.i) : undefined}
          removeLabel={removeLabel}
        />
      )}
    </>
  );
}

/** Dónde abrir el menú: debajo de y o, si no cabe, encima de up (por defecto, encima de y). */
type MenuAt = { x: number; y: number; up?: number };

type MenuItem = {
  id: string;
  label: string;
  icon: ReactNode;
  /** tecla de atajo (se ve en el menú de escritorio) */
  kbd: string;
  run: () => void;
  /** abre otro paso del menú en vez de cerrarlo */
  sub?: boolean;
  danger?: boolean;
};

/** Escritorio con ratón: menú flotante junto al clic. Móvil: hoja que sube desde abajo. */
const asPopover = () =>
  typeof matchMedia !== "undefined" &&
  matchMedia("(min-width: 700px) and (pointer: fine)").matches;

export function TrackMenu({
  t,
  onClose,
  onRemove,
  removeLabel = "Quitar de esta lista",
  at,
}: {
  t: Track;
  onClose: () => void;
  onRemove?: () => void;
  removeLabel?: string;
  /** dónde abrirlo (clic derecho o el botón de los 3 puntos) */
  at?: MenuAt;
}) {
  const { controls } = usePlayerCtx();
  const playlists = useStore(playlistsStore);
  const favs = useStore(favoritesStore);
  const { go } = useRouter();
  const [picking, setPicking] = useState(false);
  const [filter, setFilter] = useState("");
  const box = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{
    left: number;
    top: number;
    maxHeight?: number;
  } | null>(null);
  const [popover] = useState(asPopover);
  const fav = favs.some((f) => trackKey(f) === trackKey(t));
  const close = useRef(onClose);
  close.current = onClose;

  // al cerrar, el foco vuelve a donde estaba (el botón de los 3 puntos o la fila)
  useEffect(() => {
    const back = document.activeElement as HTMLElement | null;
    return () => back?.focus?.({ preventScroll: true });
  }, []);

  const items: MenuItem[] = [
    {
      id: "fav",
      label: fav ? "Quitar de favoritos" : "Añadir a favoritos",
      icon: fav ? (
        <HeartBrokenIcon size={18} />
      ) : (
        <HeartOutlineIcon size={18} />
      ),
      kbd: "F",
      run: () => library.toggleFav(t),
    },
    {
      id: "list",
      label: "Añadir a una lista",
      icon: <PlusIcon size={18} />,
      kbd: "L",
      run: () => setPicking(true),
      sub: true,
    },
    {
      id: "next",
      label: "Reproducir a continuación",
      icon: <PlayNextIcon size={18} />,
      kbd: "S",
      run: () => controls.addToQueue(t),
    },
    {
      id: "queue",
      label: "Añadir a la cola",
      icon: <QueueIcon size={18} />,
      kbd: "C",
      run: () => controls.appendToQueue(t),
    },
    ...(t.artistId
      ? [
          {
            id: "artist",
            label: "Ir al artista",
            icon: <ArtistIcon size={18} />,
            kbd: "A",
            run: () => go({ name: "artist", id: t.artistId! }),
          },
        ]
      : []),
    ...(t.albumId
      ? [
          {
            id: "album",
            label: "Ir al álbum",
            icon: <AlbumIcon size={18} />,
            kbd: "D",
            run: () => go({ name: "album", id: t.albumId! }),
          },
        ]
      : []),
    {
      id: "yt",
      label: "Abrir en YouTube Music",
      icon: <ExternalIcon size={18} />,
      kbd: "Y",
      run: () =>
        void window.open(
          t.id
            ? `https://music.youtube.com/watch?v=${t.id}`
            : `https://music.youtube.com/search?q=${encodeURIComponent(`${t.artist} ${t.title}`)}`,
          "_blank",
          "noopener",
        ),
    },
    // enlace de Onda: quien lo abra la escucha en Onda (y la descubre)
    {
      id: "share",
      label: "Compartir",
      icon: <ShareIcon size={18} />,
      kbd: "E",
      run: () =>
        void shareLink(
          `Escucha «${t.title}» de ${t.artist} en Onda`,
          songLink(t),
        ),
    },
    ...(onRemove
      ? [
          {
            id: "remove",
            label: removeLabel,
            icon: <RemoveIcon size={18} />,
            kbd: "Supr",
            run: onRemove,
            danger: true,
          },
        ]
      : []),
  ];
  const run = (it: MenuItem) => {
    it.run();
    if (!it.sub) onClose();
  };

  const editable = playlists.filter(canEdit);
  const q = filter.trim().toLowerCase();
  const shownLists = q
    ? editable.filter((p) => p.name.toLowerCase().includes(q))
    : editable;
  const newList = () => {
    onClose();
    void askText({
      title: "Nueva lista",
      value: `Mi lista ${playlists.length + 1}`,
      ok: "Crear",
    }).then((name) => name && library.createPlaylist(name, t));
  };

  // colocarlo junto al clic sin que se salga de la ventana
  useLayoutEffect(() => {
    const el = box.current;
    if (!popover || !el) return;
    const w = el.offsetWidth;
    const h = el.scrollHeight;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const M = 8;
    const x = at?.x ?? (vw - w) / 2;
    const left = Math.max(M, Math.min(x + w > vw - M ? x - w : x, vw - w - M));
    if (!at)
      return setPos({
        left,
        top: Math.max(M, (vh - h) / 2),
        maxHeight: vh - 2 * M,
      });
    // debajo de la canción si cabe; si no, encima, pegado a ella; si no cabe en ninguno de los
    // dos, en el lado con más sitio y con scroll dentro (nunca se va al otro extremo de la ventana)
    const up = at.up ?? at.y;
    const below = vh - M - at.y;
    const above = up - M;
    if (h <= below) setPos({ left, top: at.y });
    else if (h <= above) setPos({ left, top: up - h });
    else if (below >= above) setPos({ left, top: at.y, maxHeight: below });
    else setPos({ left, top: M, maxHeight: above });
  }, [popover, at, picking, shownLists.length]);

  // el foco entra en el menú (primera opción, o el buscador de listas), ya colocado y visible
  const placed = !popover || !!pos;
  useEffect(() => {
    const el = box.current;
    if (!el || !placed) return;
    const first = el.querySelector<HTMLElement>(
      picking ? "input, .menu-item" : ".menu-item",
    );
    first?.focus({ preventScroll: true });
  }, [picking, placed]);

  // con el menú abierto la página de detrás no se mueve (la rueda solo mueve el menú, si es largo);
  // y se cierra si cambia el tamaño de la ventana
  useEffect(() => {
    if (!popover) return;
    const shut = () => close.current();
    const block = (e: WheelEvent) => {
      const el = box.current;
      if (el && el.contains(e.target as Node)) {
        // dentro del menú: que su lista se mueva, pero sin pasar el movimiento a la página al llegar al final
        const sc = (e.target as HTMLElement).closest(".mi-lists") ?? el;
        const atTop = sc.scrollTop <= 0 && e.deltaY < 0;
        const atEnd =
          sc.scrollTop + sc.clientHeight >= sc.scrollHeight - 1 && e.deltaY > 0;
        if (atTop || atEnd) e.preventDefault();
        return;
      }
      e.preventDefault();
    };
    window.addEventListener("resize", shut);
    window.addEventListener("wheel", block, { capture: true, passive: false });
    return () => {
      window.removeEventListener("resize", shut);
      window.removeEventListener("wheel", block, { capture: true });
    };
  }, [popover]);

  const onKey = (e: React.KeyboardEvent) => {
    const el = box.current;
    if (!el) return;
    const all = [
      ...el.querySelectorAll<HTMLElement>(".menu-item:not(:disabled)"),
    ];
    const i = all.indexOf(document.activeElement as HTMLElement);
    const typing = (e.target as HTMLElement).tagName === "INPUT";
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      if (picking) setPicking(false);
      else onClose();
    } else if (e.key === "ArrowDown" || (e.key === "Tab" && !e.shiftKey)) {
      e.preventDefault();
      all[(i + 1) % all.length]?.focus();
    } else if (e.key === "ArrowUp" || (e.key === "Tab" && e.shiftKey)) {
      e.preventDefault();
      all[(i - 1 + all.length) % all.length]?.focus();
    } else if (e.key === "Home" && !typing) {
      e.preventDefault();
      all[0]?.focus();
    } else if (e.key === "End" && !typing) {
      e.preventDefault();
      all[all.length - 1]?.focus();
    } else if (
      !picking &&
      e.key === "ArrowRight" &&
      document.activeElement?.getAttribute("data-id") === "list"
    ) {
      e.preventDefault();
      setPicking(true);
    } else if (
      picking &&
      (e.key === "ArrowLeft" || (e.key === "Backspace" && !filter)) &&
      !(typing && filter)
    ) {
      e.preventDefault();
      setPicking(false);
    } else if (!picking && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const k = e.key === "Delete" ? "Supr" : e.key.toUpperCase();
      const it = items.find((x) => x.kbd === k);
      if (it) {
        e.preventDefault();
        run(it);
      }
    }
  };

  const body = (
    <>
      <div className="sheet-track">
        <Art t={t} eager />
        <div className="row-text">
          <span className="row-title">{t.title}</span>
          <span className="row-artist">{t.artist}</span>
        </div>
      </div>
      {!picking ? (
        items.map((it) => (
          <button
            key={it.id}
            data-id={it.id}
            role="menuitem"
            aria-haspopup={it.sub ? "menu" : undefined}
            aria-keyshortcuts={it.kbd === "Supr" ? "Delete" : it.kbd}
            className={`menu-item ${it.danger ? "danger" : ""}`}
            onClick={() => run(it)}
          >
            <span className="mi-icon">{it.icon}</span>
            <span className="mi-label">{it.label}</span>
            {it.sub ? (
              <ChevronRightIcon size={16} />
            ) : (
              <kbd className="mi-kbd">{it.kbd}</kbd>
            )}
          </button>
        ))
      ) : (
        <>
          <button
            className="menu-item mi-back"
            role="menuitem"
            onClick={() => setPicking(false)}
          >
            <span className="mi-icon">
              <BackIcon size={18} />
            </span>
            <span className="mi-label">Añadir a una lista</span>
          </button>
          {editable.length > 6 && (
            <input
              className="mi-filter"
              type="search"
              placeholder="Buscar una lista"
              aria-label="Buscar una lista"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && shownLists.length) {
                  e.preventDefault();
                  library.addToPlaylist(shownLists[0].id, t);
                  onClose();
                }
              }}
            />
          )}
          <button className="menu-item" role="menuitem" onClick={newList}>
            <span className="mi-icon">
              <PlusIcon size={18} />
            </span>
            <span className="mi-label">Nueva lista…</span>
          </button>
          <div className="mi-lists">
            {shownLists.map((p) => {
              const has = p.tracks.some((x) => trackKey(x) === trackKey(t));
              return (
                <button
                  key={p.id}
                  role="menuitem"
                  className="menu-item"
                  onClick={() => {
                    library.addToPlaylist(p.id, t);
                    onClose();
                  }}
                >
                  <span className="mi-icon" aria-hidden="true">
                    {has ? "✓" : ""}
                  </span>
                  <span className="mi-label">{p.name}</span>
                  <span className="mi-kbd">{p.tracks.length}</span>
                </button>
              );
            })}
            {!shownLists.length && (
              <p className="muted small mi-empty">
                {q ? "Ninguna lista se llama así." : "Aún no tienes listas."}
              </p>
            )}
          </div>
        </>
      )}
    </>
  );

  return createPortal(
    popover ? (
      <>
        <div
          className="ctx-backdrop"
          onClick={onClose}
          onContextMenu={(e) => {
            e.preventDefault();
            onClose();
          }}
        />
        <div
          ref={box}
          className="ctx-menu"
          role="menu"
          aria-label={`Opciones de «${t.title}»`}
          onKeyDown={onKey}
          onContextMenu={(e) => e.preventDefault()}
          style={
            pos
              ? { left: pos.left, top: pos.top, maxHeight: pos.maxHeight }
              : { visibility: "hidden", left: 0, top: 0 }
          }
        >
          {body}
        </div>
      </>
    ) : (
      <div className="sheet-backdrop" onClick={onClose}>
        <div
          ref={box}
          className="sheet track-sheet"
          onClick={(e) => e.stopPropagation()}
          onKeyDown={onKey}
          role="menu"
          aria-label={`Opciones de «${t.title}»`}
        >
          {body}
          <button className="btn btn-ghost" onClick={onClose}>
            Cerrar
          </button>
        </div>
      </div>
    ),
    document.body,
  );
}
