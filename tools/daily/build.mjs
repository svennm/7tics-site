#!/usr/bin/env node
// build.mjs — a year of the 7tics daily: 366 sets of three disguised charts, one set for every date of the year
// (February 29 included, so the sets fit any year), written to data/daily/<year>/MM-DD.json with a manifest.
//
//   node tools/daily/build.mjs --year 2027 [--seed "7tics daily 2027"] [--through 2026-11] [--cache DIR] [--out DIR]
//
// The candles are the 15-minute ones Binance publishes for its USDT perpetuals (data.binance.vision), each file checked
// against its .CHECKSUM and kept in the cache folder, so a run that was stopped goes on where it was. At most four
// requests run at a time. The same seed over the same months gives the same sets, byte for byte.
// Each round also gets its background (`more`: funding, positions, options, the hours of the market behind it) from
// the published history of its real dates: lib/background.mjs says what, lib/history.mjs from where. The first run
// fetches about thirty thousand small files, eight at a time.
// Beside the sets goes lesson.json: the one chart "Learn to play" is practised on.
// The markets are the table below: the majors, liquid crypto, and TradFi (metals, oil, index funds, big stocks). No
// meme coins. A TradFi market is drawn without its weekends.
// Behind a proxy that only the environment names, run it with NODE_USE_ENV_PROXY=1.
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { HIST, PLAY } from '../../public/assets/play/engine.mjs';
import { MAX_STOP, MIN_STOP, Round, setupThere } from '../../public/assets/play/match.mjs';
import { MIN15, parseKlines, join as joinBars, stretches, weekend } from './lib/klines.mjs';
import { LORE, NAMES } from './lib/lore.mjs';
import { BEFORE, background } from './lib/background.mjs';
import { DVOL_COINS, History } from './lib/history.mjs';
import { DEPTH, RULE, TFS, TIMES, pickOne, pickYear } from './lib/pick.mjs';
import { seedOf } from './lib/rng.mjs';
import { unzipOne } from './lib/zip.mjs';

const HOST = 'https://data.binance.vision';
const AGENT = 'history-fetch/1.0';
const LESSON = ['BTC', 'ETH'];
const WORKERS = 4, BACKGROUND_WORKERS = 8;   // the background is tens of thousands of small files
const FIRST = '2020-01';
// A market: its perpetual on Binance, its weight in the pick, its kind, and the first month worth asking for.
const market = (symbol, weight, kind = 'crypto', from = FIRST) => ({ symbol, weight, kind, from });
// What a TradFi market is a perpetual on: it decides whose opening hours are told beside the chart (lib/hours.mjs).
const CLS = { XAUUSDT: 'metals', XAGUSDT: 'metals', COPPERUSDT: 'metals', CLUSDT: 'energy', NATGASUSDT: 'energy', QQQUSDT: 'indexes', SPYUSDT: 'indexes' };
const tradfi = (symbol, weight, from) => ({ ...market(symbol, weight, 'tradfi', from), cls: CLS[symbol] ?? 'stocks' });
export const MARKETS = {
  // the majors
  BTC: market('BTCUSDT', 50), ETH: market('ETHUSDT', 44), HYPE: market('HYPEUSDT', 40),
  // liquid crypto
  SOL: market('SOLUSDT', 14), XRP: market('XRPUSDT', 10), BNB: market('BNBUSDT', 8),
  LINK: market('LINKUSDT', 4), AVAX: market('AVAXUSDT', 4), SUI: market('SUIUSDT', 4), AAVE: market('AAVEUSDT', 4),
  LTC: market('LTCUSDT', 4), ADA: market('ADAUSDT', 4), BCH: market('BCHUSDT', 4), TON: market('TONUSDT', 4), UNI: market('UNIUSDT', 4),
  // TradFi: metals and energy, the two index funds, the stocks that trade the most
  GOLD: tradfi('XAUUSDT', 16, '2025-12'), SILVER: tradfi('XAGUSDT', 9, '2026-01'), COPPER: tradfi('COPPERUSDT', 4, '2026-03'),
  WTI: tradfi('CLUSDT', 9, '2026-04'), NATGAS: tradfi('NATGASUSDT', 5, '2026-04'),
  QQQ: tradfi('QQQUSDT', 11, '2026-04'), SPY: tradfi('SPYUSDT', 11, '2026-04'),
  NVDA: tradfi('NVDAUSDT', 12, '2026-03'), TSLA: tradfi('TSLAUSDT', 12, '2026-01'), AAPL: tradfi('AAPLUSDT', 7, '2026-04'),
  GOOGL: tradfi('GOOGLUSDT', 7, '2026-03'), MSFT: tradfi('MSFTUSDT', 6, '2026-04'), AMZN: tradfi('AMZNUSDT', 6, '2026-02'),
  META: tradfi('METAUSDT', 6, '2026-03'), MSTR: tradfi('MSTRUSDT', 5, '2026-02'), COIN: tradfi('COINUSDT', 5, '2026-02'),
  AMD: tradfi('AMDUSDT', 5, '2026-05'), MU: tradfi('MUUSDT', 4, '2026-04'), PLTR: tradfi('PLTRUSDT', 4, '2026-02'),
  INTC: tradfi('INTCUSDT', 4, '2026-02'), AVGO: tradfi('AVGOUSDT', 4, '2026-04'), TSM: tradfi('TSMUSDT', 4, '2026-04'),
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

async function fetchJson(url) {
  let why = 'no answer';
  for (let i = 0; i < 40; i++) {
    if (i) await sleep(Math.min(60000, 2 ** i * 1000));
    try {
      const r = await fetch(url, { headers: { 'User-Agent': AGENT, Accept: 'application/json' } });
      if (r.status === 200) return await r.json();
      // Deribit answers 400 "method switched off" for minutes at a time, several times an hour: a pause, not a
      // refusal, so this waits it out (up to half an hour) rather than lose the run.
      why = `HTTP ${r.status} ${(await r.text().catch(() => '')).replace(/\s+/g, ' ').slice(0, 120)}`;
      if (r.status === 429) await sleep(30000);
      else if (r.status === 404) break;
    } catch (e) {
      why = e.cause?.code ?? e.message;
    }
  }
  throw new Error(`${new URL(url).host}: ${why}`);
}

// The chart "Learn to play" is practised on has to be kind to a first plan: the stop the game suggests, long or
// short, is a sound one as it stands (neither inside the noise nor too far to be wrong), and the chart shows
// something that has a name.
export function lessonFits(round) {
  if (!setupThere(round.bars.slice(0, round.hist))) return false;
  return ['long', 'short'].every((side) => {
    const m = new Round(round, 'no_add');
    if (!m.aim(side)) return false;
    const away = Math.abs(m.planEntry - m.stopPx) / m.typical();
    return away >= 1.5 * MIN_STOP && away <= 0.75 * MAX_STOP;
  });
}

// What was known beside each round's chart (lib/background.mjs), from the funding, positions and options history of
// its real dates and the eight weeks before them. Written into the round as `more`, with the numbers for the reveal
// under `truth`. A market or a stretch with nothing published gets "not stored", never a guess.
async function backgrounds(days, cache) {
  const history = new History({ cache: join(cache, 'background'), get, fetchJson, say: console.log });
  const rounds = days.flat().map((round) => {
    const { times, len } = TIMES.get(round), m = MARKETS[round.truth.coin];
    return { round, times, len, m, start: times[round.hist], end: times[times.length - 1] + len };
  }).sort((x, y) => (x.m.symbol < y.m.symbol ? -1 : x.m.symbol > y.m.symbol ? 1 : x.start - y.start));

  const files = new Map();
  for (const r of rounds) {
    for (const mo of History.months(r.start - BEFORE, r.end)) files.set(`f ${r.m.symbol} ${mo}`, () => history.fundingMonth(r.m.symbol, mo));
    for (const d of History.dates(r.start - BEFORE, r.end)) files.set(`m ${r.m.symbol} ${d}`, () => history.metricsDay(r.m.symbol, d));
  }
  let done = 0;
  await pooled([...files.values()].map((job) => async () => {
    await job();
    if (++done % 2000 === 0) console.log(`background: ${done} of ${files.size} files`);
  }), BACKGROUND_WORKERS);

  const until = Math.max(...rounds.map((r) => r.end)), dvol = {};
  for (const coin of DVOL_COINS) dvol[coin] = rounds.some((r) => r.round.truth.coin === coin) ? await history.dvol(coin, until) : [];

  const told = { funding: 0, positions: 0, options: 0, hours: 0 };
  const any = (list) => (list ?? []).some((x) => x[1] !== null);
  for (const r of rounds) {
    const settles = await history.funding(r.m.symbol, r.start - BEFORE, r.end);
    const rows = await history.metrics(r.m.symbol, r.start - BEFORE, r.end);
    const b = background({
      times: r.times, hist: r.round.hist, play: PLAY, len: r.len, flip: r.round.truth.flip, bars: r.round.bars, cls: r.m.cls ?? null,
      unit: r.m.symbol.replace(/USDT$/, ''), settles, rows, hours: dvol[r.round.truth.coin] ?? [],
    });
    const truth = r.round.truth;
    delete r.round.truth;
    r.round.more = b.more;
    r.round.truth = { ...truth, ...b.truth };
    if (any(b.more.fund)) told.funding += 1;
    if (any(b.more.pos) || any(b.more.take)) told.positions += 1;
    if (any(b.more.opt)) told.options += 1;
    if (b.more.cls) told.hours += 1;
  }
  return told;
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
  for (const [coin, { symbol, weight, kind, from }] of Object.entries(MARKETS)) {
    const asked = months.filter((m) => m >= from);
    const got = await pooled(asked.map((m) => () => month(a.cache, symbol, m)), WORKERS);
    const have = asked.filter((_, i) => got[i]);
    if (!have.length) {
      console.log(`${coin}: nothing published`);
      continue;
    }
    const rows = got.filter(Boolean).flat().sort((x, y) => x.t - y.t).filter((r, i, all) => i === 0 || r.t !== all[i - 1].t);
    coins[coin] = { symbol, kind, weight, first: have[0], last: have[have.length - 1], months: have.length };
    if (have[have.length - 1] > through) through = have[have.length - 1];
    const closed = kind === 'tradfi' ? weekend : null;
    for (const tf of TFS) {
      series.push({ coin, kind, weight, tf: tf.id, first: rows[0].t, stretches: stretches(joinBars(rows, MIN15, tf.ms), tf.ms, closed) });
    }
    console.log(`${coin}: ${have[0]} to ${have[have.length - 1]}, ${rows.length} candles of 15 minutes`);
  }

  // Every date of a leap year, so February 29 has a set of its own.
  const dates = [];
  for (let d = Date.UTC(2028, 0, 1); d < Date.UTC(2029, 0, 1); d += 86400000) dates.push(new Date(d).toISOString().slice(5, 10));
  const { days, stats, used } = pickYear({ series, seed: seedOf(a.seed), days: dates.length, names: NAMES, lore: LORE });
  // The chart "Learn to play" is practised on: one more round in 15-minute candles, on a market a beginner has heard
  // of, from candles none of the year's rounds uses. Never rated.
  const lesson = pickOne({
    series: series.filter((x) => LESSON.includes(x.coin)), seed: seedOf(`${a.seed} lesson`), names: NAMES, lore: LORE, taken: used, fits: lessonFits,
  });
  const told = await backgrounds([...days, [lesson]], a.cache);

  const dir = join(a.out, String(a.year));
  await rm(dir, { recursive: true, force: true });
  await mkdir(dir, { recursive: true });
  for (let i = 0; i < dates.length; i++) {
    await writeFile(join(dir, `${dates[i]}.json`), JSON.stringify({ v: 2, day: dates[i], rounds: days[i] }) + '\n');
  }
  await writeFile(join(dir, 'lesson.json'), JSON.stringify({ v: 2, lesson: true, rounds: [lesson] }) + '\n');
  const manifest = {
    v: 2, year: a.year, seed: a.seed, rule: RULE, sets: dates.length, rounds: dates.length * 3, hist: HIST, play: PLAY, depth: DEPTH,
    source: `${HOST}/data/futures/um/monthly/klines/<symbol>/15m`, through, coins, ...stats,
    background: {
      funding: `${HOST}/data/futures/um/monthly/fundingRate/<symbol>`, positions: `${HOST}/data/futures/um/daily/metrics/<symbol>`,
      options: 'https://www.deribit.com/api/v2/public/get_volatility_index_data (BTC, ETH)', rounds: told,
    },
  };
  await writeFile(join(dir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
  console.log(`${dates.length} sets in ${dir}`);
  console.log(JSON.stringify({ byKind: stats.byKind, byTfKind: stats.byTfKind, byCoin: stats.byCoin, flips: stats.flips }, null, 0));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((e) => {
    console.error(e.message);
    process.exit(1);
  });
}
