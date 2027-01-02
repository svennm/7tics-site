// history.mjs — the published history a round's background is read from, kept in the cache folder so a run that was
// stopped goes on where it was: Binance's funding settlements (a file a month) and its positions figures (a file a
// day: open interest, the long/short ratio by accounts, taker buys against sells, every five minutes) from
// data.binance.vision, and Deribit's volatility index for BTC and ETH, an hour at a time. Nothing is guessed: a row
// that does not read is left out, and a file that was never published is remembered as such.
import { createHash } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { unzipOne } from './zip.mjs';

const HOUR = 3600 * 1000, DAY = 24 * HOUR, SLOT = 5 * 60 * 1000;
export const DVOL_COINS = ['BTC', 'ETH'], DVOL_FROM = Date.UTC(2021, 2, 1);
const DERIBIT = 'https://www.deribit.com';

const ratio = (s) => {
  const v = Number(s);
  return s !== '' && Number.isFinite(v) && v > 0 ? v : NaN;
};

// calc_time, funding_interval_hours, last_funding_rate. Stamped some milliseconds after the hour.
export function parseFunding(csv) {
  const out = new Map();
  for (const line of csv.split('\n')) {
    const f = line.trim().split(',');
    const ms = Number(f[0]), hours = Number(f[1]), rate = Number(f[2]);
    if (f.length < 3 || !Number.isInteger(ms) || !Number.isInteger(hours) || !(ms > 0) || hours < 1 || hours > 24 || !Number.isFinite(rate) || Math.abs(rate) >= 1) continue;
    out.set(Math.floor(ms / 1000) * 1000, { at: Math.floor(ms / 1000) * 1000, rate, every: hours * HOUR });
  }
  return [...out.values()].sort((a, b) => a.at - b.at);
}

// By the row's own stamp, on the five minutes; some are stamped a few seconds late.
export function parseMetrics(csv, symbol) {
  const lines = csv.split('\n'), head = (lines[0] ?? '').trim().split(',');
  const want = ['create_time', 'symbol', 'sum_open_interest', 'count_long_short_ratio', 'sum_taker_long_short_vol_ratio'];
  const at = want.map((w) => head.indexOf(w));
  if (at.some((i) => i < 0)) throw new Error(`${symbol} metrics: another heading`);
  const out = [];
  for (let i = 1; i < lines.length; i++) {
    const r = lines[i].trim().split(',');
    if (r.length !== head.length || r[at[1]] !== symbol) continue;
    const m = /^(\d{4})-(\d\d)-(\d\d) (\d\d):(\d\d):(\d\d)$/.exec(r[at[0]]);
    if (!m) continue;
    let t = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]);
    if (t % SLOT < 60 * 1000) t -= t % SLOT;
    const oi = ratio(r[at[2]]), accounts = ratio(r[at[3]]), taker = ratio(r[at[4]]);
    if (t % SLOT === 0 && !(Number.isNaN(oi) && Number.isNaN(accounts) && Number.isNaN(taker))) out.push([t, oi, accounts, taker]);
  }
  return out;
}

const month = (t) => new Date(t).toISOString().slice(0, 7);
const day = (t) => new Date(t).toISOString().slice(0, 10);

export class History {
  // `get(path)`: a file of data.binance.vision, or null when it has none. `fetchJson(url)`: for Deribit.
  constructor({ cache, get, fetchJson, say = () => {} }) {
    this.cache = cache, this.get = get, this.fetchJson = fetchJson, this.say = say;
    this.days = new Map();
  }

  async file(dir, name, path, checked) {
    const folder = join(this.cache, dir), file = join(folder, `${name}.zip`), none = join(folder, `${name}.none`);
    try {
      return unzipOne(await readFile(file)).data.toString('utf8');
    } catch {}
    try {
      await readFile(none);
      return null;
    } catch {}
    await mkdir(folder, { recursive: true });
    const zip = await this.get(path);
    if (!zip) {
      await writeFile(none, '');
      return null;
    }
    if (checked) {
      const sum = await this.get(`${path}.CHECKSUM`);
      if ((sum ? sum.toString('utf8').trim().split(/\s+/)[0] : '') !== createHash('sha256').update(zip).digest('hex')) throw new Error(`${name}.zip does not match its checksum`);
    }
    const csv = unzipOne(zip).data.toString('utf8');   // a zip's own check sum is read here
    await writeFile(file, zip);
    return csv;
  }

  // One month's settlements, checked against the published SHA-256.
  async fundingMonth(symbol, m) {
    const name = `${symbol}-fundingRate-${m}`;
    const csv = await this.file('funding', name, `/data/futures/um/monthly/fundingRate/${symbol}/${name}.zip`, true);
    return csv ? parseFunding(csv) : [];
  }

  // One day's positions rows, checked against the zip's own check sum: there are tens of thousands of these files.
  async metricsDay(symbol, d) {
    const key = `${symbol} ${d}`;
    if (this.days.has(key)) return this.days.get(key);
    const name = `${symbol}-metrics-${d}`;
    const csv = await this.file(join('metrics', symbol), name, `/data/futures/um/daily/metrics/${symbol}/${name}.zip`, false);
    const rows = csv ? parseMetrics(csv, symbol) : [];
    if (this.days.size > 600) this.days.delete(this.days.keys().next().value);
    this.days.set(key, rows);
    return rows;
  }

  static months(from, to) {
    const out = [];
    for (let m = month(from); m <= month(to); ) {
      out.push(m);
      const [y, mo] = m.split('-').map(Number);
      m = mo === 12 ? `${y + 1}-01` : `${y}-${String(mo + 1).padStart(2, '0')}`;
    }
    return out;
  }
  static dates(from, to) {
    const out = [];
    for (let t = Math.floor(from / DAY) * DAY; t <= to; t += DAY) out.push(day(t));
    return out;
  }

  async funding(symbol, from, to) {
    const all = [];
    for (const m of History.months(from, to)) all.push(...(await this.fundingMonth(symbol, m)));
    return all.sort((a, b) => a.at - b.at).filter((x, i, a) => i === 0 || x.at !== a[i - 1].at);
  }

  async metrics(symbol, from, to) {
    const rows = new Map();
    for (const d of History.dates(from, to)) {
      for (const [t, oi, accounts, taker] of await this.metricsDay(symbol, d)) rows.set(t, { oi, accounts, taker });
    }
    return rows;
  }

  // Every hour of the index up to `until`, 720 at a request with a pause after each.
  async dvol(coin, until) {
    const file = join(this.cache, `dvol-${coin}.json`), to = Math.floor(until / HOUR) * HOUR;
    let rows = new Map(), t = DVOL_FROM;
    try {
      const kept = JSON.parse(await readFile(file, 'utf8'));
      if (kept.through >= to) return kept.rows.map(([at, close]) => ({ t: at, close }));
      rows = new Map(kept.rows);
      t = Math.max(t, kept.through);
    } catch {}
    // What has been fetched is kept after every answer, so a run that is cut off goes on where it stopped.
    const keep = async (through) => {
      await mkdir(this.cache, { recursive: true });
      await writeFile(`${file}.part`, JSON.stringify({ through, rows: [...rows].sort((a, b) => a[0] - b[0]) }));
      await rename(`${file}.part`, file);
    };
    while (t < to) {
      const end = Math.min(to, t + 720 * HOUR) - HOUR;
      const r = await this.fetchJson(`${DERIBIT}/api/v2/public/get_volatility_index_data?currency=${coin}&start_timestamp=${t}&end_timestamp=${end}&resolution=3600`);
      if (!Array.isArray(r?.result?.data)) throw new Error(`DVOL ${coin}: an answer with no data`);
      for (const x of r.result.data) {
        const close = Number(x[4]);
        if (x[0] % HOUR === 0 && x[0] >= t && x[0] <= end && close > 0 && close < 1000) rows.set(x[0], close);
      }
      t = end + HOUR;
      await keep(t);
      await new Promise((ok) => setTimeout(ok, 400));
    }
    const sorted = [...rows].sort((a, b) => a[0] - b[0]);
    this.say(`DVOL ${coin}: ${sorted.length} hours`);
    return sorted.map(([at, close]) => ({ t: at, close }));
  }
}
