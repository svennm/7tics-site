// theme.mjs — the skin: which of the stylesheet's sets of colours is on, and those colours for what is drawn on a
// canvas, so that a candle and a button are the same green. The stylesheet is the one place a colour is written.
export const SKINS = ['gold', 'ocean', 'paper'];
const KEY = '7tics.daily.skin';
const TOKENS = ['bg', 'bg2', 'card', 'line', 'ink', 'text', 'up', 'up-d', 'up-hi', 'up-t', 'on-up', 'down', 'down-d', 'down-hi', 'down-t', 'on-down',
  'hot', 'hot-d', 'hot-hi', 'hot-lo', 'hot-t', 'on-hot', 'pop', 'info', 'cream', 'cream-d', 'neutral', 'vol', 'grid'];

export const skin = () => (SKINS.includes(document.documentElement.dataset.skin) ? document.documentElement.dataset.skin : SKINS[0]);

// Puts a skin on and remembers it on this device. Returns the skin that is on.
export function setSkin(name, storage) {
  const to = SKINS.includes(name) ? name : SKINS[0];
  document.documentElement.dataset.skin = to;
  try {
    (storage ?? globalThis.localStorage).setItem(KEY, to);   // asking for it can throw too, where the browser keeps it back
  } catch {}
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.content = palette().bg;
  return to;
}
export const nextSkin = () => SKINS[(SKINS.indexOf(skin()) + 1) % SKINS.length];

// The colours that are on, by name: { bg, text, up, upHi, down, hot, ... }.
export function palette() {
  const cs = getComputedStyle(document.documentElement), out = {};
  for (const t of TOKENS) out[t.replace(/-(\w)/g, (_, c) => c.toUpperCase())] = cs.getPropertyValue(`--${t}`).trim();
  return out;
}

// '#rrggbb' (or '#rgb') at an opacity.
export function alpha(hex, a) {
  let h = hex.replace('#', '');
  if (h.length === 3) h = h.replace(/./g, '$&$&');
  const n = parseInt(h, 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}
