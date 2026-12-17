import { createContext, useCallback, useContext, useEffect, useState } from 'react';

export type Tab = 'home' | 'search' | 'library' | 'wrapped' | 'settings' | 'friends';
export type Route =
  | { name: Tab }
  | { name: 'artist'; id: number }
  | { name: 'album'; id: number }
  | { name: 'mix'; key: string; title?: string }
  | { name: 'chartlist'; id: number }
  | { name: 'playlist'; id: string }
  | { name: 'liked' }
  | { name: 'user'; uid: string }
  | { name: 'publist'; id: string };

/** Navegación con historial real (el botón "atrás" del móvil funciona). */
export function useRouterState() {
  const [route, setRoute] = useState<Route>(() => (history.state?.route as Route) ?? { name: 'home' });
  const [tab, setTab] = useState<Tab>(() => (history.state?.tab as Tab) ?? 'home');

  useEffect(() => {
    if (!history.state?.route) history.replaceState({ route, tab }, '');
    const onPop = (e: PopStateEvent) => {
      if (e.state?.route) {
        setRoute(e.state.route);
        setTab(e.state.tab ?? 'home');
      }
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const go = useCallback(
    (r: Route) => {
      const isTab = ['home', 'search', 'library', 'wrapped', 'settings', 'friends'].includes(r.name);
      const nextTab = isTab ? (r.name as Tab) : tab;
      history.pushState({ route: r, tab: nextTab }, '');
      setRoute(r);
      setTab(nextTab);
      document.querySelector('.content')?.scrollTo({ top: 0 });
    },
    [tab],
  );

  /** Cambia la pantalla sin dejar la anterior en el historial */
  const replace = useCallback(
    (r: Route) => {
      history.replaceState({ route: r, tab }, '');
      setRoute(r);
    },
    [tab],
  );

  const back = useCallback(() => {
    if (history.length > 1) history.back();
    else go({ name: tab });
  }, [go, tab]);

  return { route, tab, go, back, replace };
}

export type Router = ReturnType<typeof useRouterState>;
export const RouterContext = createContext<Router | null>(null);
export const useRouter = () => useContext(RouterContext)!;
