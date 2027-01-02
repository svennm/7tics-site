// i18n.mjs — the game in another language. English is written where it is used and stays the page's own text; French
// is looked up by the English (fr.mjs). The language is the page's: <html lang>, set by the small script in the head
// before anything is painted (/jouer is French, /play English), and it does not change while the page is open: the
// switch goes to the other page. Nothing here reads the page until it is asked to, so the tests can use it.
import { FR, FR_HTML, frFact } from './fr.mjs';

export const LANGS = ['en', 'fr'];
export const PAGES = { en: '/play', fr: '/jouer' };
export const LANG_KEY = '7tics.daily.lang';

let now = 'en';
try {
  if (document.documentElement.lang === 'fr') now = 'fr';
} catch {}
export const lang = () => now;
export const setLang = (l) => (now = l === 'fr' ? 'fr' : 'en');   // for the tests

// What the page should be in. `path`: the address; `asked`: ?lang=; `stored`: the choice kept on this device;
// `browser`: the browser's own language. /jouer is always French; /play follows the choice, or on a first visit the
// browser, and then goes to /jouer (`go`); any other address (a copy of the page) is one page for both.
export function pickLang({ path = '', asked = null, stored = null, browser = '' } = {}) {
  const ok = (l) => l === 'fr' || l === 'en';
  const want = ok(asked) ? asked : ok(stored) ? stored : /^fr\b/i.test(browser || '') ? 'fr' : 'en';
  const p = path.replace(/\/+$/, '');
  if (p === PAGES.fr) return { lang: 'fr', go: null };
  if (p === PAGES.en) return { lang: 'en', go: want === 'fr' ? PAGES.fr : null };
  return { lang: want, go: null };
}

// English strings that were asked for in French and are not in fr.mjs: the tests read this.
export const missing = new Set();
const fill = (s, vars) => (vars ? s.replace(/\{(\w+)\}/g, (all, k) => (k in vars ? vars[k] : all)) : s);
// `en` as it is written in the code, with {name} for what is put in.
export function t(en, vars) {
  if (now !== 'fr') return fill(en, vars);
  const fr = FR[en];
  if (fr === undefined) missing.add(en);
  return fill(fr ?? en, vars);
}
// A word that has a French one only sometimes (a market's name: Gold is Or, Nvidia is Nvidia).
export const known = (en) => (now === 'fr' ? FR[en] ?? en : en);
// One or many: English counts 1 as one, French 0 and 1.
export const tn = (n, one, many, vars) => t((now === 'fr' ? n < 2 : n === 1) ? one : many, { n, ...vars });
// "a", "a and b", "a, b and c".
export function list(words) {
  if (words.length < 2) return words.join('');
  return `${words.slice(0, -1).join(', ')}${t(' and ')}${words[words.length - 1]}`;
}

// ---- dates and timeframes

const MON = {
  en: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
  fr: ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'],
};
const DOW = {
  en: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
  fr: ['Dimanche', 'Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi'],
};
export const month = (m) => MON[now][m];
const dm = (d) => (now === 'fr' ? `${d.getUTCDate() === 1 ? '1er' : d.getUTCDate()} ${MON.fr[d.getUTCMonth()]}` : `${MON.en[d.getUTCMonth()]} ${d.getUTCDate()}`);
const withYear = (d) => (now === 'fr' ? `${dm(d)} ${d.getUTCFullYear()}` : `${dm(d)}, ${d.getUTCFullYear()}`);
// "Saturday, Jan 2, 2027"; "Samedi 2 janv. 2027".
export function prettyDay(date) {
  const d = new Date(`${date}T00:00:00Z`);
  return now === 'fr' ? `${DOW.fr[d.getUTCDay()]} ${withYear(d)}` : `${DOW.en[d.getUTCDay()]}, ${withYear(d)}`;
}
export const shortDay = (date) => dm(new Date(`${date}T00:00:00Z`));
// The days a chart ran over: `to` is the end of its last candle.
export function prettyRange(from, to) {
  const a = new Date(from), b = new Date(Date.parse(to) - 60000);
  if (a.toISOString().slice(0, 10) === b.toISOString().slice(0, 10)) return withYear(a);
  return `${a.getUTCFullYear() === b.getUTCFullYear() ? dm(a) : withYear(a)} – ${withYear(b)}`;
}
// A timeframe as it is written on a button ("1d", "1j") and in a sentence ("15m candles", "bougies 15 min").
export const tfShort = (tf) => (now === 'fr' ? String(tf).replace(/d$/, 'j').replace(/w$/, 's') : String(tf));
export function tfCandles(tf) {
  if (now !== 'fr') return `${tf} candles`;
  const m = /^(\d+)([mhdw])$/.exec(String(tf));
  return m ? `bougies ${m[1]}\u00a0${{ m: 'min', h: 'h', d: 'j', w: 'sem.' }[m[2]]}` : `bougies ${tf}`;   // the number and its unit stay on one line
}

// A sentence the year's files carry in English (the numbers behind More, at the reveal).
export const fact = (en) => (now === 'fr' ? frFact(en) ?? en : en);

// ---- the page

const ATTRS = ['aria-label', 'title', 'placeholder', 'alt'];
const norm = (s) => s.replace(/\s+/g, ' ').trim();
// Puts the page's own words (play.html is written in English) into the language the page is in. Text is looked up
// piece by piece; an element marked data-t is replaced whole, since its sentence runs through its <b>s.
export function applyPage(doc = document) {
  const root = doc.documentElement;
  if (now === 'fr') {
    for (const el of doc.querySelectorAll('[data-t]')) {
      const html = FR_HTML[el.dataset.t];
      if (html === undefined) missing.add(`data-t ${el.dataset.t}`);
      else el.innerHTML = html;
    }
    const walk = doc.createTreeWalker(doc.body, 4 /* text */);
    const nodes = [];
    while (walk.nextNode()) nodes.push(walk.currentNode);
    for (const n of nodes) {
      const el = n.parentElement;
      if (!el || el.closest('script, style, [data-t]')) continue;
      const key = norm(n.nodeValue), fr = key && FR[key];
      if (fr === undefined || fr === false || !key) continue;
      const lead = /^\s*/.exec(n.nodeValue)[0], tail = /\s*$/.exec(n.nodeValue)[0];
      n.nodeValue = `${lead && !/^[\u00a0:;?!]/.test(fr) ? lead : ''}${fr}${tail}`;
    }
    for (const el of doc.querySelectorAll(ATTRS.map((a) => `[${a}]`).join(','))) {
      for (const a of ATTRS) {
        const v = el.getAttribute(a), fr = v && FR[norm(v)];
        if (fr) el.setAttribute(a, fr);
      }
    }
    const title = FR[norm(doc.title)];
    if (title) doc.title = title;
  }
  root.classList.remove('i18n-wait');
}

// The switch in the top bar: it names the other language and goes to its page. On an address that is neither page
// (a copy), the choice is kept and the page opened again.
export function wireSwitch(a, { path = location.pathname, store = null } = {}) {
  if (!a) return;
  const to = now === 'fr' ? 'en' : 'fr';
  a.textContent = to.toUpperCase();
  a.lang = to;
  a.hreflang = to;
  a.setAttribute('aria-label', to === 'fr' ? 'Passer en français' : 'Switch to English');
  a.title = to === 'fr' ? 'Français' : 'English';
  const own = Object.values(PAGES).includes(path.replace(/\/+$/, ''));
  a.href = own ? PAGES[to] : `?lang=${to}`;
  a.hidden = false;
  a.addEventListener('click', () => {
    try {
      (store ?? localStorage).setItem(LANG_KEY, to);   // a browser that keeps nothing still follows the link
    } catch {}
  });
}
