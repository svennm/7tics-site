// play-fr.mjs — /jouer: the daily's page as a French reader and a French link preview get it. play.html is written
// once, in English; the words on the page are put in French by the page itself (public/assets/play/i18n.mjs). What a
// chat app or a search engine reads is the head, and it runs no script, so the head is put in French here.
import { FR_HEAD } from '../public/assets/play/fr.mjs';

const SWAPS = [
  ['<html lang="en">', '<html lang="fr">'],
  ...FR_HEAD,   // the title, the descriptions, the words for the picture, the line shown without JavaScript
  ['rel="canonical" href="https://7tics.com/play"', 'rel="canonical" href="https://7tics.com/jouer"'],
  ['property="og:url" content="https://7tics.com/play"', 'property="og:url" content="https://7tics.com/jouer"'],
  ['property="og:locale" content="en_US"', 'property="og:locale" content="fr_FR"'],
  ['property="og:locale:alternate" content="fr_FR"', 'property="og:locale:alternate" content="en_US"'],
  ['/assets/play/og.png?', '/assets/play/og-fr.png?'],   // the picture a link shows, with French words on it
  ['href="/jouer" hreflang="fr" lang="fr" aria-label="Passer en français" title="Français">FR<', 'href="/play" hreflang="en" lang="en" aria-label="Switch to English" title="English">EN<'],
];

// `html`: play.html. Returns the French page, and what was looked for and not found: play.html has changed, and the
// list above has to follow it.
export function frenchPage(html) {
  const missed = [];
  for (const [en, fr] of SWAPS) {
    if (!html.includes(en)) missed.push(en);
    else html = html.split(en).join(fr);
  }
  return { html, missed };
}
