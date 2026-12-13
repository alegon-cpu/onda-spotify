// Botón "atrás" de la app de Android: primero cierra lo que esté abierto encima (pantalla
// Reproduciendo, menús, resúmenes). Si no hay nada, la app vuelve a la pantalla anterior con el
// historial y, en Inicio, se va a segundo plano sin cerrarse (la música sigue).
(window as unknown as { __ondaBack?: () => number }).__ondaBack = () => {
  const dialogs = document.querySelectorAll<HTMLElement>('[role="dialog"]');
  const top = dialogs[dialogs.length - 1];
  if (!top) return 0;
  if (top.classList.contains('sheet')) {
    // las hojas se cierran al tocar el fondo oscuro que las rodea
    top.parentElement?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  } else {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  }
  return 1;
};
export {};
