// engine.mjs — the rules of the 7tics daily: three disguised charts a day, a side or a skip, a stop that fixes the risk
// at 1R, a target, and then the chart plays candle by candle. Everything here reads only what the chart has shown so far.
// The rules are voldesk's practice match's (typical candle, stop behind the last swing, stop first when one candle holds
// both, a gap fills at its open), cut down to one decision a round. Pure: no DOM, no clock, no randomness. The browser,
// the chart generator (tools/daily) and the tests all import this file.
//
// A bar is [open, high, low, close, volume]. A round's `bars` hold HIST candles of history, then PLAY candles to play.

export const HIST = 96;            // candles shown before the decision: the whole information set
export const PLAY = 60;            // candles played after it
export const MIN_STOP_BARS = 1;    // a stop nearer than one typical candle is inside the market's own noise
export const MAX_STOP_BARS = 8;    // a stop further than eight says nothing about being wrong
export const SUGGEST_MIN_BARS = 1.5;
export const TARGET_R = 2;         // where the target starts, and where the bot gets out
export const MIN_TARGET_R = 0.5;
export const MAX_TARGET_R = 6;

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

// The history of a round and the price a trade goes on at: the last close anyone has seen.
export const history = (round) => round.bars.slice(0, round.hist);
export const entryOf = (round) => round.bars[round.hist - 1][C];

// The stop kept between one and eight typical candles from the entry, on the losing side.
export function clampStop(round, side, px) {
  const bar = typicalBar(history(round)), e = entryOf(round), s = sign(side);
  const d = Math.min(MAX_STOP_BARS * bar, Math.max(MIN_STOP_BARS * bar, (e - px) * s));
  return e - s * d;
}
// The target kept between half an R and six R from the entry, on the winning side.
export function clampTarget(round, side, stop, px) {
  const e = entryOf(round), s = sign(side), one = Math.abs(e - stop);
  const d = Math.min(MAX_TARGET_R * one, Math.max(MIN_TARGET_R * one, (px - e) * s));
  return e + s * d;
}
export const planR = (plan) => Math.abs(plan.target - plan.entry) / Math.abs(plan.entry - plan.stop);

// The plan a side starts with: in at the last close, the stop behind the last swing, the target at 2R.
export function startPlan(round, side) {
  const entry = entryOf(round);
  const stop = clampStop(round, side, suggestStop(history(round), side, entry) ?? entry);
  return { side, entry, stop, target: entry + sign(side) * TARGET_R * Math.abs(entry - stop) };
}

// What one candle does to a stop and a target. A candle that opens past the target fills there, at its open. A candle
// that holds the stop fills at the stop, or at its open when it opened past it: never better than the stop. When one
// candle holds both, the stop came first.
export function barHit(bar, side, stop, target) {
  const buy = side === 'long';
  const atStop = buy ? bar[L] <= stop : bar[H] >= stop;
  const atTarget = buy ? bar[H] >= target : bar[L] <= target;
  if (atTarget && (buy ? bar[O] > target : bar[O] < target)) return { what: 'target', px: bar[O], both: false };
  if (atStop) return { what: 'stop', px: buy ? Math.min(stop, bar[O]) : Math.max(stop, bar[O]), both: atTarget };
  if (atTarget) return { what: 'target', px: target, both: false };
  return null;
}

// A round played with a plan. `bailAt`: the played candle after whose close the player got out by hand (decisions fall
// between candles, so no candle is ever half known); null: never. Returns how it ended, where, after how many candles,
// the result in R, and the open result in R after every candle that closed with the trade still on.
export function simulate(round, plan, bailAt = null) {
  const s = sign(plan.side), one = Math.abs(plan.entry - plan.stop);
  const r = (px) => ((px - plan.entry) * s) / one;
  const open = [];
  for (let i = 0; i < round.bars.length - round.hist; i++) {
    const bar = round.bars[round.hist + i];
    const hit = barHit(bar, plan.side, plan.stop, plan.target);
    if (hit) return { out: hit.what, bar: i, px: hit.px, r: r(hit.px), both: hit.both, open };
    open.push(r(bar[C]));
    if (bailAt === i) return { out: 'bail', bar: i, px: bar[C], r: r(bar[C]), both: false, open };
  }
  const last = round.bars[round.bars.length - 1][C];
  return { out: 'time', bar: round.bars.length - round.hist - 1, px: last, r: r(last), both: false, open };
}

// The bot everyone plays against: it trades with the move of the last 60 candles, stop behind the last swing, out at 2R,
// the stop or when time is up. With no move to follow it sits out. Its rule reads the history only.
export function botPlan(round) {
  const s = stratum(history(round));
  if (!s || s.trend === 'flat') return null;
  return startPlan(round, s.trend === 'up' ? 'long' : 'short');
}
export function botResult(round) {
  const plan = botPlan(round);
  return plan ? { plan, ...simulate(round, plan) } : null;
}

// What a finished round says about the decisions in it. Each tag is a fact of the chart or of the plan.
export function tags(round, plan, result) {
  if (!plan) return [];
  const past = history(round), s = stratum(past), out = [];
  if (s && s.trend !== 'flat') out.push((s.trend === 'up') === (plan.side === 'long') ? 'with the trend' : 'against the trend');
  const bar = typicalBar(past);
  if (swings(past, plan.side).some((lv) => Math.abs(lv - plan.stop) <= 0.5 * bar)) out.push('stop behind a swing');
  const dist = Math.abs(plan.entry - plan.stop) / bar;
  if (dist <= 1.25) out.push('tight stop');
  else if (dist >= 6) out.push('wide stop');
  if (result.out === 'bail') {
    const held = simulate(round, plan);
    if (held.out === 'stop') out.push('clean escape');
    else if (held.out === 'target') out.push('paper hands');
    else out.push(held.r > result.r ? 'left early' : 'good exit');
  }
  if (result.out === 'target' && planR(plan) >= 3) out.push('big target, paid');
  if (result.out === 'stop' && result.both) out.push('stop and target in one candle');
  return out;
}

// ---- the day

export const fmtR = (r) => `${r > 0.0049 ? '+' : r < -0.0049 ? '−' : ''}${Math.abs(r).toFixed(2)}R`;
export const roundMark = (res) => (res.skipped ? 'skip' : res.r > 0.0049 ? 'win' : res.r < -0.0049 ? 'loss' : 'flat');
const SQUARE = { win: '🟩', loss: '🟥', skip: '⬜', flat: '🟨' };

export function dayTotals(results, bots) {
  const you = results.reduce((a, r) => a + (r.skipped ? 0 : r.r), 0);
  const bot = bots.reduce((a, b) => a + (b ? b.r : 0), 0);
  return { you, bot, beat: you > bot + 0.0049 ? 'win' : you < bot - 0.0049 ? 'loss' : 'tie' };
}

export function shareText({ n, results, bots, streak, url = '7tics.com/play' }) {
  const t = dayTotals(results, bots);
  const vs = t.beat === 'win' ? 'beat the bot' : t.beat === 'loss' ? 'lost to the bot' : 'tied the bot';
  const lines = [
    `7tics daily · day ${String(n).padStart(3, '0')}`,
    `${results.map((r) => SQUARE[roundMark(r)]).join('')} ${fmtR(t.you)}`,
    `${vs} 🤖 (${fmtR(t.bot)})`,
  ];
  if (streak > 1) lines.push(`🔥 ${streak} days`);
  lines.push(url);
  return lines.join('\n');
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
