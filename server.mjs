import 'dotenv/config';
import express from 'express';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { readFile } from 'node:fs/promises';

import { addDays, dayOfYear, daysInYear, isDate } from './public/assets/play/engine.mjs';
import { accountRoutes } from './lib/account-api.mjs';
import { frenchPage } from './lib/play-fr.mjs';
import { storeFromEnv } from './lib/account-store.mjs';
import { mailerFromEnv } from './lib/mailer.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const app = express();
app.set('query parser', 'simple');   // no route reads a query string: it is not parsed into objects
const PORT = process.env.PORT || 3000;

const PUBLIC_DIR = join(__dirname, 'public');

// Founder Beta payment settings, read from the environment on every request so a Railway variable change
// (which restarts the service) shows up without a code change. Nothing here is secret: a USDC receiving
// address is public.
// When USDC_ADDRESS is not set at all, the page shows Svenn's public receiving address on Base, Arbitrum or
// Ethereum. USDC_ADDRESS / USDC_NETWORK override those defaults. If USDC_ADDRESS is set but empty or not a
// well-formed address, no address is sent and the page asks the visitor to DM or email for it instead.
const EVM_ADDRESS = /^0x[0-9a-fA-F]{40}$/;
const BASE58_ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/; // Solana and other base58 chains
const DEFAULT_FOUNDER_PRICE = '$19/mo';
export const DEFAULT_USDC_ADDRESS = '0x9608d814683749d3b50F10845fC5578cF05D9A5b';
export const DEFAULT_USDC_NETWORK = 'Base, Arbitrum, or Ethereum';

const wellFormed = (a) => EVM_ADDRESS.test(a) || (!a.startsWith('0x') && BASE58_ADDRESS.test(a));

export function founderOffer(env = process.env) {
  const price = String(env.FOUNDER_BETA_PRICE || '').trim().slice(0, 40) || DEFAULT_FOUNDER_PRICE;
  const addressSet = env.USDC_ADDRESS !== undefined && env.USDC_ADDRESS !== null;
  const address = addressSet ? String(env.USDC_ADDRESS).trim() : DEFAULT_USDC_ADDRESS;
  const valid = wellFormed(address);

  const networkOverride = String(env.USDC_NETWORK ?? '').trim().slice(0, 60);
  let network = null;
  if (valid) {
    if (networkOverride) network = networkOverride;
    else if (address === DEFAULT_USDC_ADDRESS || EVM_ADDRESS.test(address)) network = DEFAULT_USDC_NETWORK;
  }
  return {
    price,
    usdcAddress: valid ? address : null,
    usdcNetwork: network,
  };
}

app.get('/api/founder-offer', (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json(founderOffer());
});

// The daily: three disguised charts for every date of the year, built by tools/daily into data/daily/<year>/MM-DD.json.
// A day is the player's own calendar day, so a date is served once it has begun somewhere on earth (UTC+14), and never
// before: tomorrow's charts cannot be asked for. Dates of another year than the newest are refused, since their sets are
// the ones this year still has to play; the two days of slack are the time zones either side of a new year.
const DAILY_DIR = join(__dirname, 'data', 'daily');
const AHEAD_MS = 14 * 60 * 60 * 1000;

export function dailyGate(date, now = Date.now()) {
  if (!isDate(date)) return 'bad date';
  const latest = new Date(now + AHEAD_MS).toISOString().slice(0, 10);
  if (date > latest) return 'not yet';
  if (date.slice(0, 4) !== latest.slice(0, 4) && date < addDays(latest, -2)) return 'gone';
  return null;
}

// The folder of the year's sets: the year's own, else the newest one before it. A year before the first folder has
// none: its dates would hand out sets the first year has yet to play.
export function dailyFolder(year, dir = DAILY_DIR) {
  let years = [];
  try {
    years = readdirSync(dir).filter((n) => /^\d{4}$/.test(n)).map(Number).sort((a, b) => a - b);
  } catch {}
  const at = years.filter((y) => y <= year).pop();
  return at === undefined ? null : join(dir, String(at));
}

// The chart "Learn to play" is practised on: one round of this year's folder that no day of the year is played on.
app.get('/api/daily/lesson', (req, res) => {
  const folder = dailyFolder(new Date(Date.now() + AHEAD_MS).getUTCFullYear());
  if (!folder) return res.status(404).json({ error: 'no sets' });
  readFile(join(folder, 'lesson.json'), 'utf8').then((text) => {
    const set = JSON.parse(text);
    res.set('Cache-Control', 'public, max-age=3600');
    res.json({ v: set.v, lesson: true, rounds: set.rounds });
  }, () => res.status(404).json({ error: 'no lesson' }));
});

app.get('/api/daily/:date', (req, res) => {
  const date = req.params.date;
  const why = dailyGate(date);
  if (why) return res.status(why === 'bad date' ? 400 : why === 'not yet' ? 403 : 404).json({ error: why });
  const folder = dailyFolder(Number(date.slice(0, 4)));
  if (!folder) return res.status(404).json({ error: 'no sets' });
  readFile(join(folder, `${date.slice(5)}.json`), 'utf8').then((text) => {
    const set = JSON.parse(text);
    res.set('Cache-Control', 'public, max-age=600');
    res.json({ v: set.v, date, n: dayOfYear(date), of: daysInYear(Number(date.slice(0, 4))), rounds: set.rounds });
  }, () => res.status(404).json({ error: 'no set for that day' }));
});

// Accounts for the daily, for players who want their rating on every device. Kept in Postgres where DATABASE_URL names
// one; without it the site keeps no accounts, the page does not offer them, and everyone plays as a guest.
export const accounts = await storeFromEnv();
app.use('/api/account', accountRoutes({ store: accounts, mailer: mailerFromEnv(), site: process.env.SITE_URL }));

// The daily in French: the same page and the same game as /play, with a French head for whatever reads only that.
const PLAY_PAGE = join(PUBLIC_DIR, 'play.html');
let jouer = null;
app.get('/jouer', (req, res, next) => {
  try {
    const at = statSync(PLAY_PAGE).mtimeMs;
    if (jouer?.at !== at) {
      const made = frenchPage(readFileSync(PLAY_PAGE, 'utf8'));
      if (made.missed.length) console.error('[7tics] /jouer: not found in play.html, so left in English:', made.missed);
      jouer = { at, html: made.html };
    }
    res.type('html').send(jouer.html);
  } catch (e) {
    next(e);
  }
});

app.use(express.static(PUBLIC_DIR, {
  extensions: ['html'],
  index: 'index.html',
}));

app.get('/work/:name', (req, res) => {
  const name = req.params.name;
  if (!/^[a-z0-9-]+$/.test(name)) return res.status(400).send('bad name');
  res.sendFile(join(PUBLIC_DIR, 'work', `${name}.html`), (err) => {
    if (err) res.status(404).sendFile(join(PUBLIC_DIR, '404.html'));
  });
});

app.get('/api/trace/:name', (req, res) => {
  const name = req.params.name;
  if (!/^[a-z0-9-]+$/.test(name)) return res.status(400).json({ error: 'bad name' });
  res.sendFile(join(PUBLIC_DIR, 'assets', 'trace-data', `${name}.json`), (err) => {
    if (err) res.status(404).json({ error: 'trace not found' });
  });
});

app.use((req, res) => {
  res.status(404).sendFile(join(PUBLIC_DIR, '404.html'));
});

// Listen only when started directly (node server.mjs), so tests can import the app on their own port.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  app.listen(PORT, () => {
    console.log(`[7tics] listening on :${PORT}`);
  });
}

export default app;
