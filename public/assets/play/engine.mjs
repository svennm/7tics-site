// engine.mjs — what the 7tics daily reads off a chart, and its calendar: a typical candle, the kind of market the
// history shows, the swings, where a stop starts, and what one candle does to a stop and a target. These are the
// definitions of the practice match being built for voldesk; the round that is played with them is match.mjs. Everything here reads only the
// candles it is given. Pure: no DOM, no clock, no randomness. The browser, the chart generator (tools/daily) and the
// tests all import this file.
//
// A bar is [open, high, low, close, volume]. A round's `bars` hold HIST candles of history, then PLAY candles to play.

export const HIST = 96;            // candles shown before the start: the whole information set
export const PLAY = 84;            // candles played after it
export const SUGGEST_MIN_BARS = 1.5;

const O = 0, H = 1, L = 2, C = 3;
const sign = (side) => (side === 'long' ? 1 : -1);
const median = (v) => {
  if (!v.length) return 0;
  const s = [...v].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
};

// A typical candle: the median height of the last 30.
export function typicalBar(bars) {
  if (!bars.length) return 0;
  const h = bars.slice(-30).map((b) => b[H] - b[L]);
  return Math.max(median(h), bars[bars.length - 1][C] * 1e-6);
}

// How the candles before the start look, from them alone: calm, normal or fast against their own usual; rising, falling
// or going nowhere over the last 60. null: a market that hardly traded.
const NEAR = 24, TREND_BARS = 60;
export function stratum(past) {
  if (past.length < TREND_BARS + 1) return null;
  const height = (b) => Math.log(b[H] / b[L]);
  let all = 0, near = 0, typical = 0, dead = 0;
  for (const b of past) all += height(b) / past.length;
  for (const b of past.slice(-NEAR)) near += height(b) / NEAR;
  const t = past.slice(-TREND_BARS);
  for (const b of t) {
    typical += height(b) / TREND_BARS;
    if (!(b[H] > b[L])) dead += 1;
  }
  if (!(all > 2e-5) || !(near > 1e-5) || dead * 5 > TREND_BARS) return null;
  const move = Math.log(past[past.length - 1][C] / past[past.length - TREND_BARS - 1][C]) / (typical * Math.sqrt(TREND_BARS));
  return {
    vol: near < 0.75 * all ? 'calm' : near > 1.3 * all ? 'fast' : 'normal',
    trend: move > 0.35 ? 'up' : move < -0.35 ? 'down' : 'flat',
  };
}
export const mirrored = (s) => ({ vol: s.vol, trend: s.trend === 'up' ? 'down' : s.trend === 'down' ? 'up' : 'flat' });
export function stratumWords(s) {
  const t = s.trend === 'up' ? 'rising' : s.trend === 'down' ? 'falling' : 'going nowhere';
  return `${s.vol} and ${t}`;
}

// The swing lows (a long's side) or highs (a short's) of the last 60 candles: beyond the two candles either side.
export function swings(bars, side) {
  const b = bars.slice(-60);
  const far = (x) => (side === 'long' ? x[L] : -x[H]);
  const out = [];
  for (let i = 2; i + 2 < b.length; i++) {
    const v = far(b[i]);
    if (v <= far(b[i - 1]) && v <= far(b[i - 2]) && v < far(b[i + 1]) && v < far(b[i + 2])) out.push(side === 'long' ? b[i][L] : b[i][H]);
  }
  return out;
}

// Where the stop's line starts: a tenth of a typical candle past the most recent swing on the losing side that price
// then left by two typical candles; with none, past the furthest of the last 20. Never nearer than 1.5 typical candles.
export function suggestStop(bars, side, entry) {
  if (!bars.length || !(entry > 0)) return null;
  const b = bars.slice(-60);
  const s = sign(side);
  const far = (x) => (side === 'long' ? x[L] : -x[H]);
  const e = s * entry;
  const bar = Math.max(median(b.map((x) => x[H] - x[L])), entry * 1e-4);
  const settle = (v) => {
    const px = s * Math.min(v, e - SUGGEST_MIN_BARS * bar);
    return Number.isFinite(px) && px > 0 ? px : null;
  };
  let back = e;
  for (let i = b.length - 1; i >= 0; i--) {
    const v = far(b[i]);
    if (i >= 2 && i + 2 < b.length && v < e && back - v >= 2 * bar && v <= far(b[i - 1]) && v <= far(b[i - 2]) && v < far(b[i + 1]) && v < far(b[i + 2])) {
      return settle(v - 0.1 * bar);
    }
    back = Math.max(back, side === 'long' ? b[i][H] : -b[i][L]);
  }
  let v = e;
  for (const x of b.slice(-20)) v = Math.min(v, far(x) - 0.1 * bar);
  return settle(v);
}

// What one candle does to a stop and a target; either may be missing (null). A candle that opens past the target fills
// there, at its open. A candle that holds the stop fills at the stop, or at its open when it opened past it: never
// better than the stop. When one candle holds both, the stop came first. null: it touched neither.
export function barHit(bar, side, stop, target) {
  const buy = side === 'long';
  const atStop = stop != null && (buy ? bar[L] <= stop : bar[H] >= stop);
  const atTarget = target != null && (buy ? bar[H] >= target : bar[L] <= target);
  if (atTarget && (buy ? bar[O] > target : bar[O] < target)) return { what: 'target', px: bar[O], both: false };
  if (atStop) return { what: 'stop', px: buy ? Math.min(stop, bar[O]) : Math.max(stop, bar[O]), both: atTarget };
  if (atTarget) return { what: 'target', px: target, both: false };
  return null;
}

// ---- dates. A day is the player's own calendar day, written YYYY-MM-DD.

export const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;
export const localDate = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export function addDays(date, n) {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
export function dayOfYear(date) {
  return Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${date.slice(0, 4)}-01-01T00:00:00Z`)) / 86400000) + 1;
}
export const daysInYear = (year) => ((year % 4 === 0 && year % 100 !== 0) || year % 400 === 0 ? 366 : 365);

// Days in a row that end today, or yesterday while today is still to play. `done`: the dates played on their own day.
export function streak(done, today) {
  const has = done instanceof Set ? done : new Set(done);
  let d = has.has(today) ? today : addDays(today, -1), n = 0;
  while (has.has(d)) {
    n += 1;
    d = addDays(d, -1);
  }
  return n;
}
export function bestStreak(done) {
  const all = [...done].sort();
  let best = 0, run = 0, prev = null;
  for (const d of all) {
    run = prev && addDays(prev, 1) === d ? run + 1 : 1;
    best = Math.max(best, run);
    prev = d;
  }
  return best;
}

// A price as the axis writes it: the disguised prices stand between 40 and 400 before the start.
export const fmtPx = (p) => (Math.abs(p) >= 1000 ? p.toFixed(1) : Math.abs(p) >= 100 ? p.toFixed(2) : p.toFixed(3));
