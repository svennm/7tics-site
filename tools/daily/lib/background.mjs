// background.mjs — what was known beside a round's chart, as the practice match keeps it (match_background.cpp and
// match_crowd.cpp): who pays funding against this market's own weeks before, how others were placed on Binance's
// perpetual of it (open interest against the price, how many accounts were long, who was taking), the volatility
// Deribit's options priced in (BTC and ETH), and for a share, an index fund, a metal or an energy contract whether the
// market behind it was open.
//
// WHEN A FIGURE COUNTS. A funding settlement counts from its own time until the next is long overdue. Binance stamps a
// positions row with the end of the five minutes it is of; it counts from five minutes after that stamp and for
// fifteen. An hour of DVOL counts from the hour's end and for two. Before and after that nothing is carried on, and
// "usual" is always against what had been published before that moment, never the whole history.
//
// UPSIDE DOWN the longs are the shorts: who pays, the ratios and the taker's side are turned with the chart, and open
// interest, which has no side, is set against the price as shown. Until the reveal in general words only: no rate, no
// name, no date. Context, not a signal, and no part of the rating. Pure: no file, no clock.
import { typicalBar } from '../../../public/assets/play/engine.mjs';
import { CLASSES, hoursAt } from './hours.mjs';

const MIN = 60 * 1000, HOUR = 60 * MIN, DAY = 24 * HOUR;
export const WEEKS = 56 * DAY;                 // "usual" is against this long before
const LEAST = 14 * DAY;                        // less history than this: nothing is said
const RANK_MIN = 48;                           // settlements a funding rate is ranked among, at least
const SLOT = 5 * MIN;
export const CROWD_LATE = 5 * MIN, CROWD_GOOD = 15 * MIN, CROWD_BARS = 24;
export const BEFORE = WEEKS + DAY;             // what to read before a round's start

const good = (v) => Number.isFinite(v) && v > 0;
const sign = (v) => (v > 0 ? 1 : v < 0 ? -1 : 0);

// Percent of `sorted` below `v`, ties by half.
function shareBelow(sorted, v) {
  let a = 0, b = sorted.length;
  while (a < b) {
    const m = (a + b) >> 1;
    if (sorted[m] < v) a = m + 1;
    else b = m;
  }
  let lo = a;
  b = sorted.length;
  while (a < b) {
    const m = (a + b) >> 1;
    if (sorted[m] <= v) a = m + 1;
    else b = m;
  }
  return (50 * (lo + a)) / sorted.length;
}

// The moment `k` candles of the round have been played: the start for none, else the end of the last one. A market
// that shuts at the weekend has no candles then, so the moments are not evenly apart. `k` below 0 reaches into the
// history.
export const moment = (times, hist, len, k) => (k === 0 ? times[hist] : times[Math.max(0, hist + k - 1)] + len);

// --- funding. `settles`: [{ at, rate, every }] in time order, `every` the milliseconds a settlement covered.
function rank(settles, perHour, from, to) {
  let below = 0, equal = 0, n = 0, oldest = 0;
  for (const x of settles) {
    if (x.at < from || x.at >= to || !(x.every > 0)) continue;
    const h = (x.rate * HOUR) / x.every, tol = 1e-12 * Math.max(Math.abs(h), Math.abs(perHour)) + 1e-18;
    if (Math.abs(h - perHour) <= tol) equal += 1;
    else if (h < perHour) below += 1;
    if (n === 0 || x.at < oldest) oldest = x.at;
    n += 1;
  }
  return n < RANK_MIN ? null : { pct: ((below + equal / 2) / n) * 100, oldest };
}

// Every settlement a round can ask about: the one in force at its start, and those up to its end.
export function funding(settles, start, end, flip) {
  const out = [];
  for (let i = 0; i < settles.length; i++) {
    const f = settles[i];
    if (!(f.every > 0) || f.at > end || (i + 1 < settles.length && settles[i + 1].at <= start)) continue;
    const perHour = (f.rate * HOUR) / f.every, r = rank(settles, perHour, f.at - WEEKS, f.at);
    if (!r || f.at - r.oldest < LEAST) continue;
    const side = sign(perHour);
    out.push({ at: f.at, until: f.at + 2 * f.every, pays: flip ? -side : side, above: side < 0 ? 100 - r.pct : r.pct, rateH: perHour, paid: Math.abs(f.rate),
               days: Math.floor((f.at - r.oldest) / DAY) });
  }
  return out;
}

const lastGood = (all, now) => {
  let got = null;
  for (const x of all) {
    if (x.at > now) break;
    got = x;
  }
  return got && got.until >= now ? got : null;
};

// --- positions. `rows`: Map from a stamp (milliseconds, on the five minutes) to { oi, accounts, taker }.
const change = (rows, t, span) => {
  const now = rows.get(t), was = rows.get(t - span);
  return now && was && good(was.oi) && good(now.oi) ? now.oi / was.oi - 1 : NaN;
};

// What "usual" is, from what was published before the start: a value an hour.
export function crowdUsual(rows, start, len) {
  const ratio = [], moves = [], span = CROWD_BARS * len;
  let oldest = 0;
  for (let t = Math.ceil((start - WEEKS) / HOUR) * HOUR; t + CROWD_LATE <= start; t += HOUR) {
    const r = rows.get(t);
    if (!r) continue;
    if (good(r.accounts)) {
      if (!ratio.length) oldest = t;
      ratio.push(r.accounts);
    }
    const d = change(rows, t, span);
    if (t >= start - LEAST && Number.isFinite(d)) moves.push(Math.abs(d));
  }
  ratio.sort((a, b) => a - b);
  moves.sort((a, b) => a - b);
  return { ratio, oldest, usual: moves.length < 48 ? 0 : moves[moves.length >> 1], weeks: ratio.length >= 200 && start - oldest >= LEAST };
}

// The row that counts at `now`, read against `span` before it: null when nothing good is there. The newest row that
// says anything is the one asked, and it is good for fifteen minutes.
export function crowdAt(rows, u, now, span, start, flip) {
  for (let t = Math.floor((now - CROWD_LATE) / SLOT) * SLOT; t + CROWD_LATE + CROWD_GOOD >= now; t -= SLOT) {
    const r = rows.get(t);
    if (!r) continue;
    const n = { oi: 2, longs: -1, taker: 2, coins: r.oi, accounts: r.accounts, pct: NaN, usual: 100 * u.usual, ratio: NaN, days: 0 };
    const d = change(rows, t, span);
    n.pct = 100 * d;
    if (Number.isFinite(d) && u.usual > 0) n.oi = Math.abs(d) < u.usual / 2 ? 0 : d > 0 ? 1 : -1;
    if (u.weeks && good(r.accounts)) {
      const p = shareBelow(u.ratio, r.accounts);
      n.longs = flip ? 100 - p : p;
      n.days = Math.floor((start - u.oldest) / DAY);
    }
    let sum = 0, k = 0;
    for (let i = 0; i < 12; i++) {
      const x = rows.get(t - i * SLOT);
      if (x && good(x.taker)) sum += Math.log(x.taker), k += 1;
    }
    if (k >= 10) {
      n.ratio = Math.exp(sum / k);
      n.taker = (n.ratio > 1.05 ? 1 : n.ratio < 1 / 1.05 ? -1 : 0) * (flip ? -1 : 1);
    }
    if (n.oi === 2 && n.longs < 0 && n.taker === 2) continue;
    return n;
  }
  return null;
}

// --- the volatility the options priced in. `hours`: [{ t, close }] in time order, t the hour's start.
export function dvol(hours, start, end) {
  const past = [];
  let first = 0;
  for (const v of hours) {
    if (v.t < start - WEEKS || v.t + HOUR > start) continue;
    if (!past.length) first = v.t;
    past.push(v.close);
  }
  past.sort((a, b) => a - b);
  const known = past.length >= 200 && start - first >= LEAST, out = [];
  for (const v of hours) {
    if (v.t + 3 * HOUR < start || v.t + HOUR > end) continue;
    out.push({ at: v.t + HOUR, until: v.t + 3 * HOUR, vol: v.close, above: known ? shareBelow(past, v.close) : -1, days: known ? Math.floor((start - first) / DAY) : 0 });
  }
  return out;
}

// --- a round's own record. Each list holds what changed and after how many played candles: [k, ...what is said from
// then on], null for "nothing is stored". The words are made on the page (more.mjs), so a record stays small.
const fundBand = (above) => (above >= 95 ? 3 : above >= 80 ? 2 : above > 20 ? 1 : 0);
const band = (above) => (above >= 80 ? 1 : above <= 20 ? -1 : 0);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
function changes(play, at) {
  const out = [];
  for (let k = 0; k <= play; k++) {
    const v = at(k);
    if (!out.length || !same(out[out.length - 1].slice(1), v)) out.push([k, ...v]);
  }
  return out;
}

const fixed = (v, n) => v.toFixed(n);
const signed = (v, n) => (v >= 0 ? '+' : '−') + Math.abs(v).toFixed(n);

// `times`: the real start of each of the round's candles, history first. `bars`: the same candles as they are shown.
// `unit`: what open interest is counted in ("BTC"). Returns { more, truth }: what the page may say during the round,
// and the numbers for the reveal.
export function background({ times, hist, play, len, flip, bars, cls = null, unit = '', settles = [], rows = new Map(), hours = [] }) {
  const at = (k) => moment(times, hist, len, k), start = at(0), end = at(play);
  const more = {}, facts = [];

  if (cls && CLASSES[cls]) {
    more.cls = cls;
    more.hours = changes(play, (k) => [hoursAt(cls, at(k))]);
  }

  const fund = funding(settles, start, end, flip);
  more.fund = changes(play, (k) => {
    const f = lastGood(fund, at(k));
    return f ? [f.pays, f.pays === 0 ? 0 : fundBand(f.above)] : [null];
  });
  const f0 = fund.length && fund[0].at <= start ? fund[0] : null;
  if (f0) {
    facts.push(f0.rateH === 0 ? 'Funding at the start: nobody paid.'
      : `Funding at the start: ${f0.rateH > 0 ? 'longs paid shorts' : 'shorts paid longs'} ${fixed(Math.abs(f0.rateH) * 100, 4)}% an hour, more than at ${fixed(f0.above, 0)}% of the settlements of the ${f0.days} days before.`);
  }
  // What fell due while the round was played: after how many candles, who paid as the chart is shown, and how much of
  // the position's value.
  const due = [];
  for (const f of fund) {
    if (f.at <= start || f.at > end) continue;
    let k = 1;
    while (k < play && at(k) < f.at) k++;
    due.push([k, f.pays, Number(f.paid.toPrecision(6))]);
  }

  const vols = dvol(hours, start, end);
  more.opt = changes(play, (k) => {
    const v = lastGood(vols, at(k));
    return v && v.above >= 0 ? [band(v.above)] : [null];
  });

  const u = crowdUsual(rows, start, len);
  const crowd = (k) => crowdAt(rows, u, at(k), at(k) - at(k - CROWD_BARS), start, flip);
  more.pos = changes(play, (k) => {
    const c = crowd(k);
    if (!c || (c.oi === 2 && c.longs < 0)) return [null];
    // The price as shown, over the same candles; flat is under one typical candle.
    const b = bars.slice(0, hist + k), was = b.length > CROWD_BARS ? b[b.length - 1 - CROWD_BARS][3] : b[0][3], d = b[b.length - 1][3] - was;
    return [c.oi, c.oi === 2 ? 0 : Math.abs(d) < typicalBar(b) ? 0 : sign(d), c.longs < 0 ? 2 : band(c.longs)];
  });
  more.take = changes(play, (k) => {
    const c = crowd(k);
    return c && c.taker !== 2 ? [c.taker] : [null];
  });

  const c0 = crowd(0);
  if (c0) {
    const said = [];
    if (good(c0.coins) && Number.isFinite(c0.pct)) said.push(`open interest ${fixed(c0.coins, 0)} ${unit}, ${signed(c0.pct, 1)}% in ${CROWD_BARS} candles`);
    if (good(c0.accounts)) {
      said.push(`${fixed(c0.accounts, 2)} accounts long for each one short` + (c0.longs >= 0 ? `, more than at ${fixed(flip ? 100 - c0.longs : c0.longs, 0)}% of the ${c0.days} days before` : ''));
    }
    if (good(c0.ratio)) said.push(`bought ${fixed(c0.ratio, 2)} times what was sold in the last hour`);
    if (said.length) facts.push(`Positions at the start (Binance): ${said.join('; ')}.`);
  }
  const v0 = lastGood(vols, start);
  if (v0) facts.push(`Volatility priced in (Deribit DVOL): ${fixed(v0.vol, 0)}% a year` + (v0.above >= 0 ? `, more than at ${fixed(v0.above, 0)}% of the ${v0.days} days before` : '') + '.');

  return { more, truth: fund.length ? { facts, due } : { facts } };
}
