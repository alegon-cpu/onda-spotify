// Onda en inglés.
// Los textos de Onda están escritos en español dentro de cada pantalla. En vez de reescribirlas
// todas, con el inglés activado se traduce lo que se ve en pantalla (textos, nombres de botones,
// ayudas) con un diccionario que solo se descarga si eliges inglés. En español no hace nada ni
// gasta nada. Lo que no esté en el diccionario (nombres de canciones, artistas…) se queda igual.
import { settingsStore } from './store';

export type Lang = 'es' | 'en';

/** Idioma elegido; «auto»: inglés solo si el aparato no tiene el español entre sus idiomas. */
export function currentLang(): Lang {
  const l = settingsStore.get().lang ?? 'auto';
  if (l === 'es' || l === 'en') return l;
  const langs = (navigator.languages?.length ? navigator.languages : [navigator.language || 'es']).map((x) => x.toLowerCase());
  return langs.some((x) => x.startsWith('es')) ? 'es' : 'en';
}

let exact: Map<string, string> | null = null;
let patterns: { re: RegExp; lit: string; out: string }[] = [];
const memo = new Map<string, string | null>();

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function build(dict: Record<string, string>) {
  exact = new Map();
  patterns = [];
  for (const [es, en] of Object.entries(dict)) {
    if (!/\{\d\}/.test(es)) {
      exact.set(es, en);
      continue;
    }
    const parts = es.split(/\{\d\}/);
    const order = [...es.matchAll(/\{(\d)\}/g)].map((m) => Number(m[1]));
    const lit = parts.reduce((a, b) => (b.length > a.length ? b : a), '');
    const re = new RegExp('^' + parts.map(escapeRe).join('(.*?)') + '$', 's');
    // la traducción usa {n} según el orden del original
    patterns.push({ re, lit, out: en.replace(/\{(\d)\}/g, (_, n) => `\u0000${order.indexOf(Number(n))}\u0000`) });
  }
}

function lookup(text: string): string | null {
  if (!exact) return null;
  const hit = memo.get(text);
  if (hit !== undefined) return hit;
  let res: string | null = exact.get(text) ?? null;
  if (res === null && /[a-záéíóúñ]/i.test(text)) {
    for (const p of patterns) {
      if (p.lit && !text.includes(p.lit)) continue;
      const m = p.re.exec(text);
      if (m) {
        res = p.out.replace(/\u0000(\d+)\u0000/g, (_, i) => {
          const v = m[Number(i) + 1] ?? '';
          return exact!.get(v) ?? v;
        });
        break;
      }
    }
  }
  if (memo.size > 4000) memo.clear();
  memo.set(text, res);
  return res;
}

/** Traduce un texto suelto (avisos, mensajes para compartir…). En español lo devuelve igual. */
export function tr(text: string): string {
  if (!exact || !text) return text;
  const t = text.trim();
  const r = lookup(t);
  return r === null ? text : text.replace(t, r);
}

const ATTRS = ['aria-label', 'placeholder', 'title'];

function fixText(n: Text) {
  const v = n.data;
  if (v.length < 2 || v.length > 400) return;
  const t = v.trim();
  if (!t) return;
  const r = lookup(t);
  if (r !== null && r !== t) n.data = v.replace(t, r);
}
function fixEl(el: Element) {
  for (const a of ATTRS) {
    const v = el.getAttribute(a);
    if (!v) continue;
    const r = lookup(v.trim());
    if (r !== null && r !== v) el.setAttribute(a, r);
  }
}
function walk(root: Node) {
  if (root.nodeType === 3) return fixText(root as Text);
  if (root.nodeType !== 1) return;
  const el = root as Element;
  const tag = el.tagName;
  if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'TEXTAREA') return;
  fixEl(el);
  const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  for (let n = w.nextNode(); n; n = w.nextNode()) {
    if (n.nodeType === 3) fixText(n as Text);
    else fixEl(n as Element);
  }
}

let observer: MutationObserver | null = null;

/** Activa el inglés (descarga el diccionario la primera vez). */
export async function startI18n() {
  if (currentLang() !== 'en' || observer) return;
  const { default: dict } = await import('../i18n/en.json');
  build(dict as Record<string, string>);
  document.documentElement.lang = 'en';
  walk(document.body);
  observer = new MutationObserver((list) => {
    for (const m of list) {
      if (m.type === 'characterData') fixText(m.target as Text);
      else if (m.type === 'attributes') fixEl(m.target as Element);
      else m.addedNodes.forEach(walk);
    }
  });
  observer.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });
  // los diálogos del sistema también
  const { confirm, alert, prompt } = window;
  window.confirm = (m?: string) => confirm.call(window, tr(String(m ?? '')));
  window.alert = (m?: string) => alert.call(window, tr(String(m ?? '')));
  window.prompt = (m?: string, d?: string) => prompt.call(window, tr(String(m ?? '')), d);
}

/** Cambia de idioma: al inglés al momento; al español recargando (así vuelve cada texto original). */
export function applyLang() {
  if (currentLang() === 'en') void startI18n();
  else if (observer) location.reload();
}
