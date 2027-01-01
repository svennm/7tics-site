#!/usr/bin/env node
// build.mjs — a year of the 7tics daily: 366 sets of three disguised charts, one set for every date of the year
// (February 29 included, so the sets fit any year), written to data/daily/<year>/MM-DD.json with a manifest.
//
//   node tools/daily/build.mjs --year 2027 [--seed "7tics daily 2027"] [--through 2026-11] [--cache DIR] [--out DIR]
//
// The candles are the 15-minute ones Binance publishes for its USDT perpetuals (data.binance.vision), each file checked
// against its .CHECKSUM and kept in the cache folder, so a run that was stopped goes on where it was. At most four
// requests run at a time. The same seed over the same months gives the same sets, byte for byte.
// Behind a proxy that only the environment names, run it with NODE_USE_ENV_PROXY=1.
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { HIST, PLAY, botResult } from '../../public/assets/play/engine.mjs';
import { MIN15, parseKlines, join as joinBars, stretches } from './lib/klines.mjs';
import { LORE, NAMES } from './lib/lore.mjs';
import { RULE, TFS, pickYear } from './lib/pick.mjs';
import { seedOf } from './lib/rng.mjs';
import { unzipOne } from './lib/zip.mjs';

const HOST = 'https://data.binance.vision';
const AGENT = 'history-fetch/1.0';
const WORKERS = 4;
const FIRST = '2020-01';
// What the coin is called here, and its perpetual on Binance.
export const COINS = {
  BTC: 'BTCUSDT', ETH: 'ETHUSDT', SOL: 'SOLUSDT', XRP: 'XRPUSDT', BNB: 'BNBUSDT', DOGE: 'DOGEUSDT', ADA: 'ADAUSDT', LINK: 'LINKUSDT',
  AVAX: 'AVAXUSDT', LTC: 'LTCUSDT', SUI: 'SUIUSDT', PEPE: '1000PEPEUSDT', SHIB: '1000SHIBUSDT', WIF: 'WIFUSDT', HYPE: 'HYPEUSDT', TON: 'TONUSDT',
};

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function args(argv) {
  const a = { year: new Date().getUTCFullYear(), cache: join(root, 'tools', 'daily', '.cache'), out: join(root, 'data', 'daily') };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i].replace(/^--/, '');
    if (!['year', 'seed', 'through', 'cache', 'out'].includes(k) || i + 1 >= argv.length) throw new Error(`unknown argument ${argv[i]}`);
    a[k] = argv[++i];
  }
  a.year = Number(a.year);
  if (!Number.isInteger(a.year) || a.year < 2000 || a.year > 2200) throw new Error('--year is not a year');
  a.seed ??= `7tics daily ${a.year}`;
  if (a.through && !/^\d{4}-\d{2}$/.test(a.through)) throw new Error('--through is YYYY-MM');
  return a;
}

const nextMonth = (m) => {
  const [y, mo] = m.split('-').map(Number);
  return mo === 12 ? `${y + 1}-01` : `${y}-${String(mo + 1).padStart(2, '0')}`;
};

// A file, or null when the server has none (404). Busy servers get a pause and another try.
async function get(path) {
  let why = 'no answer';
  for (let i = 0; i < 6; i++) {
    if (i) await sleep(Math.min(60000, 2 ** i * 1000));
    try {
      const r = await fetch(HOST + path, { headers: { 'User-Agent': AGENT, Accept: '*/*' } });
      if (r.status === 200) return Buffer.from(await r.arrayBuffer());
      if (r.status === 404) return null;
      why = `HTTP ${r.status}`;
      if (r.status === 429 || r.status === 418) await sleep(60000);
      else if (r.status < 500) break;
    } catch (e) {
      why = e.cause?.code ?? e.message;
    }
  }
  throw new Error(`${path}: ${why}`);
}

// One month of one market's 15-minute candles; null when it is not published. Kept in the cache as the checked CSV.
async function month(cache, symbol, m) {
  const name = `${symbol}-15m-${m}`, file = join(cache, `${name}.csv`), none = join(cache, `${name}.none`);
  try {
    return parseKlines(await readFile(file, 'utf8'));
  } catch {}
  try {
    await readFile(none);
    return null;
  } catch {}
  const path = `/data/futures/um/monthly/klines/${symbol}/15m/${name}.zip`;
  const zip = await get(path);
  if (!zip) {
    await writeFile(none, '');
    return null;
  }
  const sum = await get(`${path}.CHECKSUM`);
  const want = sum ? sum.toString('utf8').trim().split(/\s+/)[0] : '';
  const have = createHash('sha256').update(zip).digest('hex');
  if (want !== have) throw new Error(`${name}.zip does not match its checksum`);
  const csv = unzipOne(zip).data.toString('utf8');
  const rows = parseKlines(csv);
  await writeFile(file, csv);
  return rows;
}

async function pooled(jobs, n) {
  const out = new Array(jobs.length);
  let next = 0;
  await Promise.all(Array.from({ length: n }, async () => {
    while (next < jobs.length) {
      const i = next++;
      out[i] = await jobs[i]();
    }
  }));
  return out;
}

async function main() {
  const a = args(process.argv.slice(2));
  await mkdir(a.cache, { recursive: true });
  const now = new Date();
  const thisMonth = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
  const months = [];
  for (let m = FIRST; m < thisMonth && (!a.through || m <= a.through); m = nextMonth(m)) months.push(m);

  const series = [], coins = {};
  let through = '';
  for (const [coin, symbol] of Object.entries(COINS)) {
    const got = await pooled(months.map((m) => () => month(a.cache, symbol, m)), WORKERS);
    const have = months.filter((_, i) => got[i]);
    if (!have.length) {
      console.log(`${coin}: nothing published`);
      continue;
    }
    const rows = got.filter(Boolean).flat().sort((x, y) => x.t - y.t).filter((r, i, all) => i === 0 || r.t !== all[i - 1].t);
    coins[coin] = { symbol, first: have[0], last: have[have.length - 1], months: have.length };
    if (have[have.length - 1] > through) through = have[have.length - 1];
    for (const tf of TFS) series.push({ coin, tf: tf.id, first: rows[0].t, stretches: stretches(joinBars(rows, MIN15, tf.ms), tf.ms) });
    console.log(`${coin}: ${have[0]} to ${have[have.length - 1]}, ${rows.length} candles of 15 minutes`);
  }

  // Every date of a leap year, so February 29 has a set of its own.
  const dates = [];
  for (let d = Date.UTC(2028, 0, 1); d < Date.UTC(2029, 0, 1); d += 86400000) dates.push(new Date(d).toISOString().slice(5, 10));
  const { days, stats } = pickYear({ series, seed: seedOf(a.seed), days: dates.length, names: NAMES, lore: LORE });

  const dir = join(a.out, String(a.year));
  await rm(dir, { recursive: true, force: true });
  await mkdir(dir, { recursive: true });
  const bot = { trades: 0, satOut: 0, wins: 0, total: 0 };
  for (let i = 0; i < dates.length; i++) {
    for (const r of days[i]) {
      const b = botResult(r);
      if (!b) bot.satOut += 1;
      else {
        bot.trades += 1;
        bot.total += b.r;
        if (b.r > 0) bot.wins += 1;
      }
    }
    await writeFile(join(dir, `${dates[i]}.json`), JSON.stringify({ v: 1, day: dates[i], rounds: days[i] }) + '\n');
  }
  bot.total = Math.round(bot.total * 100) / 100;
  const manifest = {
    v: 1, year: a.year, seed: a.seed, rule: RULE, sets: dates.length, rounds: dates.length * 3, hist: HIST, play: PLAY,
    source: `${HOST}/data/futures/um/monthly/klines/<symbol>/15m`, through, coins, ...stats, bot,
  };
  await writeFile(join(dir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
  console.log(`${dates.length} sets in ${dir}`);
  console.log(JSON.stringify({ byTf: stats.byTf, flips: stats.flips, bot }, null, 0));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((e) => {
    console.error(e.message);
    process.exit(1);
  });
}
