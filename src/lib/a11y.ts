import type { KeyboardEvent } from 'react';

/**
 * Para un elemento que se pulsa pero no es un botón (las tarjetas, por ejemplo): que también se
 * pueda llegar con Tab y pulsar con Intro o Espacio, y que el lector de pantalla lo diga como botón.
 */
export const pressable = (label?: string) => ({
  role: 'button' as const,
  tabIndex: 0,
  ...(label ? { 'aria-label': label } : {}),
  onKeyDown: (e: KeyboardEvent<HTMLElement>) => {
    if (e.target !== e.currentTarget) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      e.currentTarget.click();
    }
  },
});

/** Escape cierra la ventana flotante que esté encima (las hojas que suben desde abajo). */
export function closeSheetsOnEscape() {
  const k = (e: globalThis.KeyboardEvent) => {
    if (e.key !== 'Escape' || e.defaultPrevented) return;
    const all = document.querySelectorAll<HTMLElement>('.sheet-backdrop');
    const top = all[all.length - 1];
    if (!top) return;
    e.preventDefault();
    top.click();
  };
  document.addEventListener('keydown', k);
  return () => document.removeEventListener('keydown', k);
}
