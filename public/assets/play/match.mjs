// match.mjs — a round of the daily, by the rules of the practice match being built for voldesk (its
// src/game/match_*.cpp at feat/runs d69ce98d, rule for rule): a disguised chart that runs candle by candle, a side or a pass, a stop that fixes what is at risk (always 1R, the
// round's whole risk), and then holding, getting out, moving the stop or adding, at any time and at one to three pauses. A ghost with the same entry and stop runs beside by a rule named before the start. The round is then judged
// by what the chart showed at each decision and nothing after it, and that score moves a rating.
//
// Everything here is what is known now: the candles that ended. Decisions fall between candles, so no candle is ever
// half known. Pure: no DOM, no clock, no randomness; time passes by tick() and step().
import { barHit, stratum, suggestStop, typicalBar } from './engine.mjs';

const O = 0, H = 1, L = 2, C = 3;
const sign = (side) => (side === 'long' ? 1 : -1);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const INF = Infinity;

export const BARS_PER_SEC = 3, WATCH_FACTOR = 5;   // candles a second at speed 1 in a trade, and how much faster out of one
export const WAIT = 24;                             // candles an order waits for the price to come to it
export const LAST_TRY = 12;                         // fewer candles left than this: no new try
export const RISK_SLACK = 1.02;
export const MIN_STOP = 1, MAX_STOP = 8;            // a stop's distance, in typical candles
export const TARGET_R = 2;
export const LONG_HELD = 50;                        // "it took too long" holds after this many candles in the trade
export const LARGE_R = 10;                          // a result beyond this says more about the size of 1R than about the trade
export const SPEEDS = [1, 1.5, 2.5];                // 0 is the round's own pace

// ============================================================ the four setups (replay_setup.cpp)

export const SETUPS = ['breakout', 'pullback', 'range_edge', 'sweep'];
const SETUP_BARS = 40, SETUP_MIN_BARS = 20;
const SWEEP_BARS = 5, BREAK_SKIP = 3, HIGH_AGE = 5, PULLBACK_AGE = 2;
const LEG_BARS = 4, BACK_LO = 0.25, BACK_HI = 0.7, NEW_HIGH = 0.25, FLAT = 0.3, EDGE = 0.25;

export const setupName = (k) => ({ breakout: 'Breakout', pullback: 'Pullback', range_edge: 'Range edge', sweep: 'False break' })[k] ?? '';
export function setupPhrase(k, side) {
  const buy = side === 'long';
  if (k === 'breakout') return buy ? 'a breakout above the recent high' : 'a breakdown below the recent low';
  if (k === 'pullback') return buy ? 'a pullback in a move up' : 'a bounce in a move down';
  if (k === 'range_edge') return buy ? 'a buy at the bottom of a range' : 'a sell at the top of a range';
  if (k === 'sweep') return buy ? 'a buy after the low was swept' : 'a sell after the high was swept';
  return '';
}

// The candles as a long would see them: a short's are mirrored, so one set of rules serves both.
const asLong = (bars, side) => (side === 'long' ? bars : bars.map((b) => [-b[O], -b[L], -b[H], -b[C]]));

// `all`: ended before the entry, oldest first (the last 40 are read; under 20: nothing holds). For a long, mirrored for a
// short:
//   sweep      one of the last 5 candles traded below the low of those before them, and the entry is back above it
//   breakout   the entry is above the high of every candle but the last 3, and that high is at least 5 candles old
//   pullback   the move from the lowest low to the highest high after it is at least 4 average candles and ends above
//              every earlier high by a quarter of its length, it ended at least 2 candles ago, and the entry gave back
//              25 % to 70 % of it
//   range_edge first and last close lie within 30 % of the height of each other and the entry is in the bottom 25 %
export function setupHolds(all, side, entryPx, kind) {
  if (all.length < SETUP_MIN_BARS || !Number.isFinite(entryPx)) return false;
  const b = asLong(all.slice(-SETUP_BARS), side), px = side === 'long' ? entryPx : -entryPx, n = b.length;
  if (kind === 'sweep') {
    const lowOf = (from, to) => {
      let v = b[from][L];
      for (let i = from; i < to; i++) v = Math.min(v, b[i][L]);
      return v;
    };
    const old = lowOf(0, n - SWEEP_BARS);
    return lowOf(n - SWEEP_BARS, n) < old && px > old;
  }
  if (kind === 'breakout') {
    let hi = 0;
    for (let i = 0; i < n - BREAK_SKIP; i++) if (b[i][H] > b[hi][H]) hi = i;
    return px > b[hi][H] && n - hi > HIGH_AGE;
  }
  if (kind !== 'pullback' && kind !== 'range_edge') return false;
  let mean = 0, lo = 0;
  for (const x of b) mean += (x[H] - x[L]) / n;
  for (let i = 0; i < n; i++) if (b[i][L] < b[lo][L]) lo = i;
  if (kind === 'pullback') {
    let top = lo;
    for (let i = lo; i < n; i++) if (b[i][H] > b[top][H]) top = i;
    const leg = b[top][H] - b[lo][L];
    let before = b[lo][L];   // the highest high up to the low: a real move leaves it well behind, a swing in a range does not
    for (let i = 0; i < lo; i++) before = Math.max(before, b[i][H]);
    if (!(mean > 0) || top <= lo || leg < LEG_BARS * mean || b[top][H] - before < NEW_HIGH * leg || n - 1 - top < PULLBACK_AGE) return false;
    const back = (b[top][H] - px) / leg;
    return back >= BACK_LO && back <= BACK_HI;
  }
  let topPx = b[0][H];
  for (const x of b) topPx = Math.max(topPx, x[H]);
  const height = topPx - b[lo][L];
  return height > 0 && Math.abs(b[n - 1][C] - b[0][C]) <= FLAT * height && px >= b[lo][L] && px <= b[lo][L] + EDGE * height;
}
export function guessSetup(bars, side, entryPx) {
  for (const k of ['sweep', 'breakout', 'pullback', 'range_edge']) if (setupHolds(bars, side, entryPx, k)) return k;
  return null;
}

// ============================================================ the judge (match_judge.cpp)

export const FAULTS = ['doubled_down', 'add_off_plan', 'over_risk', 'widened_stop', 'no_reason', 'too_many_tries', 'stop_too_tight', 'stop_too_wide', 'against_chart', 'wrong_setup'];
const SERIOUS = new Set(['doubled_down', 'add_off_plan', 'over_risk', 'widened_stop', 'too_many_tries', 'stop_too_tight', 'stop_too_wide']);
export const serious = (f) => SERIOUS.has(f);
export const faultWords = (f) => ({
  doubled_down: 'doubling down: adding while the trade was losing',
  add_off_plan: 'an add outside the plan',
  over_risk: 'more at risk than the round allows',
  widened_stop: 'moving the stop further away',
  no_reason: 'getting out with nothing on the chart for it',
  too_many_tries: 'a third try at the same idea',
  stop_too_tight: "a stop inside the market's own noise",
  stop_too_wide: 'a stop too far away to say you were wrong',
  against_chart: 'going against the move with nothing on the chart for it',
  wrong_setup: 'a reason the chart did not show',
})[f] ?? '';
export const faultFix = (f) => ({
  doubled_down: 'never add while the trade is losing',
  add_off_plan: 'add only to a working trade, at a level, with the stop moved up behind it',
  over_risk: "keep the whole position inside the round's risk",
  widened_stop: 'leave the stop where you put it, or move it closer',
  no_reason: 'leave at the stop, the target, a broken trend or on time',
  too_many_tries: 'two tries at an idea, then let it go',
  stop_too_tight: 'put the stop past the last swing, outside the noise',
  stop_too_wide: 'put the stop where the idea is wrong, no further',
  against_chart: 'find something on the chart first, or pass',
  wrong_setup: 'name what is there, or say that nothing is',
})[f] ?? '';

// A swing low or high of the last 60 candles, or the edge of the last 20, within one typical candle of `px`.
export function atLevel(ended, px) {
  const b = ended.slice(-60), near = typicalBar(ended);
  let hi = -1e300, lo = 1e300;
  const edge = b.length > 20 ? b.length - 20 : 0;
  for (let i = edge; i + 1 < b.length; i++) hi = Math.max(hi, b[i][H]), lo = Math.min(lo, b[i][L]);
  if (Math.abs(px - hi) <= near || Math.abs(px - lo) <= near) return true;
  for (let i = 2; i + 2 < b.length; i++) {
    const low = b[i][L] < b[i - 1][L] && b[i][L] < b[i - 2][L] && b[i][L] < b[i + 1][L] && b[i][L] < b[i + 2][L];
    const high = b[i][H] > b[i - 1][H] && b[i][H] > b[i - 2][H] && b[i][H] > b[i + 1][H] && b[i][H] > b[i + 2][H];
    if ((low && Math.abs(px - b[i][L]) <= near) || (high && Math.abs(px - b[i][H]) <= near)) return true;
  }
  return false;
}

// An add is sound when the trade is already working, it is made at a level with the stop moved up behind it, all of the
// open risk stays inside the round's risk, and the 2R line is not close.
export const addSound = (a) => a.working && a.level && a.ownStop && a.inRisk && a.room;
export function addWhy(a) {
  if (!a.working) return 'the trade was not working yet';
  if (!a.inRisk) return 'it put more at risk than the round allows';
  if (!a.ownStop) return 'the stop was not moved up behind it';
  if (!a.level) return 'there was no level there';
  if (!a.room) return 'the 2R line was already close';
  return '';
}
// `a`: { side, px, first, firstStop, stop, held, avg, qty, risk }: the add's price, the first entry and the stop it was
// made with, the stop now, the position before it and the add's size, and the round's risk in the same money.
export function judgeAdd(ended, a) {
  const s = sign(a.side), one = Math.abs(a.first - a.firstStop), bar = typicalBar(ended);
  const r = { working: false, level: false, ownStop: false, inRisk: false, room: false };
  if (!(one > 0) || !ended.length) return r;
  const moved = ((a.px - a.first) * s) / one;   // in R of the first size
  r.working = (a.px - a.avg) * s > 0 && moved >= 0.5;
  r.room = TARGET_R - moved >= 0.5;
  const qty = a.held + a.qty, avg = (a.avg * a.held + a.px * a.qty) / qty;
  r.inRisk = qty * Math.max(0, (avg - a.stop) * s) <= (a.risk ?? 1) * RISK_SLACK;
  // Its own stop: moved in the trade's favour since the entry, and not inside the noise under the add.
  r.ownStop = (a.stop - a.firstStop) * s > 0 && (a.px - a.stop) * s >= 0.5 * bar;
  r.level = atLevel(ended, a.px);
  return r;
}

export const EXITS = ['target', 'trend_break', 'time', 'comfort', 'skipped'];   // what a way out by hand can be called
export const exitWords = (e) => ({
  none: 'still in', stop: 'at the stop', target: 'at the target', trend_break: 'on a broken trend', time: 'on time',
  comfort: 'for comfort', skipped: 'without a reason',
})[e] ?? '';

// What was said holds on the chart. `a`: { side, px, first, firstStop, heldBars, leftBars }. The stop, comfort and a
// skipped reason are never checked.
export function exitHolds(ended, said, a) {
  const s = sign(a.side), one = Math.abs(a.first - a.firstStop);
  const r = one > 0 ? ((a.px - a.first) * s) / one : 0;
  if (said === 'target') {
    if (r >= 0.9 * TARGET_R) return true;
    // Or the last extreme before the entry, when that is worth at least the risk.
    const held = Math.max(0, a.heldBars);
    if (r < 1 || ended.length <= held) return false;
    let top = -1e300;
    for (const b of ended.slice(0, ended.length - held).slice(-60)) top = Math.max(top, a.side === 'long' ? b[H] : -b[L]);
    return a.px * s >= top - 0.5 * typicalBar(ended);
  }
  if (said === 'trend_break') {   // one of the last three closes ended past the eight candles before it
    if (ended.length < 12) return false;
    for (let i = ended.length - 3; i < ended.length; i++) {
      let floor = 1e300;
      for (let k = i - 8; k < i; k++) floor = Math.min(floor, a.side === 'long' ? ended[k][L] : -ended[k][H]);
      if (ended[i][C] * s < floor) return true;
    }
    return false;
  }
  if (said === 'time') return a.leftBars <= 6 || a.heldBars >= LONG_HELD || (a.heldBars >= LONG_HELD / 2 && Math.abs(r) < 0.5);
  return true;
}

// At or past where a target would be: 2R, or most of the way to the player's own. Whoever leaves there, for whatever
// they say, has left at a target.
export function exitPaid(a, target) {
  const s = sign(a.side), one = Math.abs(a.first - a.firstStop), made = (a.px - a.first) * s;
  if (!(one > 0) || made <= 0) return false;
  return made >= 0.9 * TARGET_R * one || (target != null && (target - a.first) * s > 0 && made >= 0.9 * (target - a.first) * s);
}

// Whether a way of trading the side asked is on the chart: 1 a setup the game knows, 0.5 none but not against the move,
// 0 against it with none.
export function reads(ended, side, st) {
  if (!ended.length) return 0.5;
  if (guessSetup(ended, side, ended[ended.length - 1][C])) return 1;
  return st.trend === (side === 'long' ? 'down' : 'up') ? 0 : 0.5;
}
export function setupThere(ended) {
  if (!ended.length) return false;
  const px = ended[ended.length - 1][C];
  return !!guessSetup(ended, 'long', px) || !!guessSetup(ended, 'short', px);
}

// The round's score, 0 to 1: three quarters how it was decided, one quarter how it came out. The process is .3 the
// plan, .3 the risk, .2 the management, .2 the exit, and at most .3 with a serious fault. The outcome counts little and
// cannot be gamed: four fifths is the player's own result per risk taken (never above 2R or below -1R), one fifth the
// first size against the ghost (one R either way). What a sound add made or lost stays out of both; what an add off plan
// won is not counted, what it lost is.
export function score(tries, ghostR) {
  const m = { plan: 0, risk: 0, manage: 0, exit: 0, process: 0, outcome: 0, score: 0, faults: [] };
  if (!tries.length) return m;
  const n = tries.length, hit = new Set(), same = { long: 0, short: 0 };
  m.risk = m.manage = 1;
  let own = 0, first = 0;
  for (const t of tries) {
    let plan = t.reads >= 1 ? 1 : t.reads > 0 ? 0.8 : 0.3;
    if (t.stopBars < MIN_STOP) plan = 0, hit.add('stop_too_tight');
    else if (t.stopBars > MAX_STOP) plan = 0, hit.add('stop_too_wide');
    if (t.reads <= 0) hit.add('against_chart');
    if (t.wrongSetup) plan = Math.min(plan, 0.5), hit.add('wrong_setup');
    m.plan += plan / n;
    if (t.peakRisk > RISK_SLACK) m.risk = 0, hit.add('over_risk');
    if (t.widened) m.manage = 0, hit.add('widened_stop');
    const off = t.adds.some((a) => !addSound(a));
    if (off) m.manage = 0, hit.add(t.doubled ? 'doubled_down' : 'add_off_plan');
    if (++same[t.side] > 2) m.manage = 0, hit.add('too_many_tries');
    const claim = t.out === 'target' || t.out === 'trend_break' || t.out === 'time';
    const e = t.paid ? 1 : t.out === 'comfort' ? 0.4 : t.out === 'skipped' || (claim && !t.outHolds) ? 0.25 : 1;
    if (e < 1) hit.add('no_reason');
    m.exit += e / n;
    const r = off ? Math.min(t.firstR, t.allR) : t.firstR;
    own += r / Math.max(1, t.peakRisk) / n;
    first += r / Math.max(1, t.peakRisk);
  }
  m.process = 0.3 * m.plan + 0.3 * m.risk + 0.2 * m.manage + 0.2 * m.exit;
  for (const f of FAULTS) {   // the costliest first
    if (!hit.has(f)) continue;
    m.faults.push(f);
    if (serious(f)) m.process = Math.min(m.process, 0.3);
  }
  const a = 0.5 + clamp(own, -1, 2) / 4, b = 0.5 + clamp(first - ghostR, -1, 1) / 2;
  m.outcome = 0.8 * a + 0.2 * b;
  m.score = 0.75 * m.process + 0.25 * m.outcome;
  return m;
}

// ============================================================ the pace (match_pace.cpp)

export const PACE_SLOW = 0.5, PACE_FAST = 3;   // candles a second
const PACE_NEAR = 1, PACE_FAR = 4;             // typical candles away
// Quickly while the price is far from every line of the player's own, slowly near one. Worked out from the candles that
// have ended and the player's lines, nothing else: the speed must not say that something is coming.
export function paceOf(gap) {
  if (!(gap > PACE_NEAR)) return PACE_SLOW;
  return PACE_SLOW + (PACE_FAST - PACE_SLOW) * Math.min(1, (gap - PACE_NEAR) / (PACE_FAR - PACE_NEAR));
}
export const momentWords = (m) => ({ near_stop: 'The price is close to your stop.', near_target: 'The price is close to your target.', at_mark: 'The price is at your mark.' })[m] ?? '';

// Something the player marked, on the round's own clock and prices: { kind, t1, t2, p1, p2 }. The clock counts candles
// from the first one of the chart, each one wide, so "now" is the end of the newest candle that has ended. A level uses
// p1 alone. How far the price is from it now: a level and a box run on to the right, a trend line along its slope. 0
// inside a box; infinite before it begins.
export const LINE_KINDS = ['level', 'trend', 'box'];
export function lineGap(l, now, px) {
  if (l.kind === 'level') return Math.abs(px - l.p1);
  if (now < Math.min(l.t1, l.t2)) return INF;
  if (l.kind === 'box') {
    const lo = Math.min(l.p1, l.p2), hi = Math.max(l.p1, l.p2);
    return px < lo ? lo - px : px > hi ? px - hi : 0;
  }
  if (l.t1 === l.t2) return INF;
  const k = (now - l.t1) / (l.t2 - l.t1);
  return Math.abs(px - (l.p1 + (l.p2 - l.p1) * k));
}

// Which line the price has come to. Each speaks once, and again only after the price was 1.6 typical candles away; two
// questions are at least four candles apart.
const ARM = 1.6, REACH = 0.8, MOMENT_GAP = 4;
class Moments {
  constructor() {
    this.stop = this.target = this.mark = false;
    this.since = 0;
  }
  start(stop, target, mark) {
    this.stop = stop >= ARM;
    this.target = target >= ARM;
    this.mark = mark >= ARM;
    this.since = 0;
  }
  next(stop, target, mark, routine) {
    this.since += 1;
    const now = this.since >= MOMENT_GAP;   // before that a line waits its turn
    const speak = (key, gap) => {
      if (gap >= ARM) this[key] = true;
      if (!now || !this[key] || gap > REACH) return false;
      this[key] = false;
      return true;
    };
    const s = speak('stop', stop), t = speak('target', target), m = speak('mark', mark);
    const what = s ? 'near_stop' : t ? 'near_target' : m ? 'at_mark' : routine ? 'routine' : 'none';
    if (what === 'none' || !now) return 'none';
    this.since = 0;
    return what;
  }
}

// ============================================================ the ghosts

export const GHOSTS = ['no_add', 'patient', 'best'];
export const ghostName = (g) => (g === 'no_add' ? 'the no-add ghost' : g === 'patient' ? 'the patient ghost' : 'your best self');
export function ghostRule(g, h = { takeR: 1, hold: 40, rounds: 0 }) {
  if (g === 'no_add') return 'Your entry and stop, never an add; out at the stop or when the round ends.';
  if (g === 'patient') return 'Your entry and stop, never an add; out at 2R or the stop.';
  return `Your entry and stop; out at ${h.takeR.toFixed(1)}R, the stop, or after ${h.hold} candles, as your ${h.rounds} clean rounds did.`;
}
// Who races is settled by the round's own number and what is on record, before anything is shown.
export function ghostFor(pick, rating, best) {
  if (best) return GHOSTS[pick % 3];
  if (rating.rounds >= 6) return GHOSTS[pick % 2];
  return 'no_add';
}

// ============================================================ a round (match_round.cpp)

const stopSideOk = (side, entry, stop) => Number.isFinite(stop) && stop > 0 && (side === 'long' ? stop < entry : stop > entry);

export class Round {
  // `deal`: { bars, hist, pauses, stratum }: the disguised candles, history first; how many of them are history; the
  // three candle counts after which the round stops and asks; what the history looks like.
  constructor(deal, ghost = 'no_add', habits = { takeR: 1, hold: 40, rounds: 0 }) {
    this.d = deal;
    this.total = deal.bars.length - deal.hist;
    this.stratum = deal.stratum ?? stratum(deal.bars.slice(0, deal.hist)) ?? { vol: 'normal', trend: 'flat' };   // of the history, fixed at the start
    this.ghost = ghost;
    this.habits = habits;
    this.stage = 'choose';   // choose, playing, paused, why, reveal
    this.played = 0;         // candles since the start
    this.part = 0;           // of the next candle's time
    this.aimed = null;
    this.stopPx = 0;
    this.entryAt = null;
    this.targetPx = null;
    this.waiting = false;
    this.waited = 0;
    this.pending = null;
    this.moments = new Moments();
    this.moment_ = 'none';
    this.lines = [];         // what the player marked: the round slows near them and stops at them
    // The running try.
    this.side_ = 'long';
    this.qty = this.avg = this.unit = this.firstPx = this.firstStop = this.banked = this.one = 0;
    this.inAt = 0;
    this.tries = [];
    this.marks = [];
    // The ghost: the first try's.
    this.ghostOn = this.ghostDone = false;
    this.ghostPx = this.ghostStop = this.ghostR_ = 0;
    this.ghostOne = 1;
    this.ghostIn = 0;
    this.frozenGhost = null;
    this.youLine = [];
    this.ghostLine = [];
    this.res = {
      passed: false, setupThere: false, score: score([], 0), youR: 0, ghostR: 0, judgedGhostR: 0, frozen: false, out: 'none',
      outHolds: true, soundAdds: 0, offAdds: 0, held: 0, firstR: 0, left: false, unfilled: false,
    };
    this.cache = null;
  }

  // ---- what is known
  get at() { return this.d.hist + this.played; }   // candles that have ended: also where "now" is on the chart
  get left() { return this.total - this.played; }
  get in() { return this.qty > 0; }
  ended() {
    if (!this.cache || this.cache.length !== this.at) this.cache = this.d.bars.slice(0, this.at);
    return this.cache;
  }
  get lastPx() { return this.d.bars[this.at - 1][C]; }
  typical() { return typicalBar(this.ended()); }
  get side() { return this.in || this.waiting || this.tries.length ? this.side_ : null; }
  get stop() { return this.aimed || this.in || this.waiting ? this.stopPx : null; }
  get target() { return this.aimed || this.in || this.waiting ? this.targetPx : null; }
  get planEntry() { return this.entryAt ?? this.lastPx; }
  get waitingPx() { return this.entryAt ?? this.firstPx; }
  get entry() { return this.firstPx; }              // the running try's
  get oneR() { return this.one; }                   // the distance that is 1R: to the stop, but never less than a typical candle
  get oneRAimed() { return this.aimed ? Math.max(Math.abs(this.planEntry - this.stopPx), MIN_STOP * this.typical()) : 0; }
  get moment() { return this.stage === 'paused' ? this.moment_ : 'none'; }
  get result() { return this.stage === 'reveal' ? this.res : null; }
  get canAct() { return this.in && (this.stage === 'playing' || this.stage === 'paused'); }
  openRisk() { return this.in ? this.qty * Math.max(0, (this.avg - this.stopPx) * sign(this.side_)) : 0; }
  riskWithAdd() {
    if (!this.in) return 0;
    const q = this.qty + this.unit, avg = (this.avg * this.qty + this.lastPx * this.unit) / q;
    return q * Math.max(0, (avg - this.stopPx) * sign(this.side_));
  }
  markR(px) { return this.banked + (this.in ? (px - this.avg) * sign(this.side_) * this.qty : 0); }

  // ---- the plan. A side is aimed at first: the stop's line is shown at the last swing and can be moved; go() takes it.
  // The entry is the last price unless it is moved: then the round waits up to WAIT candles for the price to come
  // there. A plan may have a target: the trade is out there by itself.
  canAim() {
    if (this.in || this.waiting || this.stage === 'why' || this.stage === 'reveal') return false;
    return this.stage === 'choose' || this.left >= LAST_TRY;
  }
  aim(side) {
    if (!this.canAim() || (side !== 'long' && side !== 'short')) return false;
    const at = suggestStop(this.ended(), side, this.lastPx);
    if (at == null) return false;
    this.aimed = side;
    this.stopPx = at;
    this.entryAt = null;
    this.targetPx = null;
    return true;
  }
  unaim() { this.aimed = null; }
  entryNear(px) { return Math.abs(px - this.lastPx) <= 0.25 * this.typical() ? this.lastPx : px; }   // close to the last price is now, not a wait
  // The whole plan moves: the stop and the target keep their distance.
  setEntry(px) {
    if (!this.aimed || !Number.isFinite(px)) return false;
    const to = this.entryNear(px), by = to - this.planEntry;
    if (to <= 0 || this.stopPx + by <= 0 || (this.targetPx != null && this.targetPx + by <= 0)) return false;
    this.entryAt = to === this.lastPx ? null : to;
    this.stopPx += by;
    if (this.targetPx != null) this.targetPx += by;
    return true;
  }
  // The stop and the target stay, so it has to lie between them.
  setEntryAlone(px) {
    if (!this.aimed || !Number.isFinite(px)) return false;
    const to = this.entryNear(px);
    if (to <= 0 || !stopSideOk(this.aimed, to, this.stopPx) || (this.targetPx != null && (this.targetPx - to) * sign(this.aimed) <= 0)) return false;
    this.entryAt = to === this.lastPx ? null : to;
    return true;
  }
  setTarget(px) {
    if (!this.aimed || !Number.isFinite(px) || px <= 0 || (px - this.planEntry) * sign(this.aimed) <= 0) return false;
    this.targetPx = px;
    return true;
  }
  clearTarget() {   // no target: out at the stop, by hand, or when the round ends
    if (!this.aimed) return false;
    this.targetPx = null;
    return true;
  }
  // The whole aimed plan at once. False, and nothing changed, when it is not a plan.
  setPlan({ entry = null, stop, target = null }) {
    if (!this.aimed || !Number.isFinite(stop)) return false;
    const e = entry == null ? this.lastPx : this.entryNear(entry);
    if (!(e > 0) || !stopSideOk(this.aimed, e, stop)) return false;
    if (target != null && !(target > 0 && (target - e) * sign(this.aimed) > 0)) return false;
    this.entryAt = e === this.lastPx ? null : e;
    this.stopPx = stop;
    this.targetPx = target;
    return true;
  }
  // The aimed plan's stop, or the open position's. False on the wrong side of the price.
  setStop(px) {
    if (this.stage === 'reveal' || this.stage === 'why' || !Number.isFinite(px)) return false;
    if (this.aimed) {
      if (!stopSideOk(this.aimed, this.planEntry, px)) return false;
      this.stopPx = px;
      return true;
    }
    if (!this.in || !stopSideOk(this.side_, this.lastPx, px)) return false;
    const s = sign(this.side_), t = this.tries[this.tries.length - 1];
    const further = (px - this.stopPx) * s < 0, losing = (this.lastPx - this.avg) * s < 0;
    if (further && (losing || (px - this.firstStop) * s < 0) && !t.widened) {
      t.widened = true;
      t.widenedAt = this.at;
      t.widenedPx = px;
    }
    this.stopPx = px;
    t.peakRisk = Math.max(t.peakRisk, this.openRisk());
    return true;
  }

  // `why`: up to three reasons. Only the four chart setups among them are checked against the chart as it is now; with
  // any other the chart's own reading is never held against the player.
  go(why = []) {
    if (!this.aimed || !this.canAim() || why.length > 3) return false;
    const px = this.planEntry, one = Math.abs(px - this.stopPx);
    if (!(one > 0)) return false;
    this.side_ = this.aimed;
    this.one = this.oneRAimed;
    // Judged now, on the chart the plan was made on, also when the entry waits.
    const seen = this.ended(), bar = this.typical();
    const t = {
      side: this.side_, stopBars: one / Math.max(bar, 1e-300), bar,
      reads: reads(seen, this.side_, stratum(seen) ?? this.stratum),   // the chart as it is now, not as it was at the start
      peakRisk: 1, firstR: 0, allR: 0, out: 'none', outHolds: true, adds: [], widened: false, doubled: false, paid: false,
      wrongSetup: false, named: null, because: [...why], askedAt: this.at, askedPx: px,
      inAt: 0, outAt: 0, widenedAt: 0, overAt: 0, inPx: 0, outPx: 0, stopPx: this.stopPx, widenedPx: 0, one: this.one,
      target: this.targetPx, addAt: [],
    };
    let there = false;
    for (const r of why) {
      if (!SETUPS.includes(r)) {
        t.reads = Math.max(t.reads, 0.5);   // kept as said: not right, not wrong
        continue;
      }
      if (!t.named) t.named = r;
      if (setupHolds(seen, this.side_, px, r)) there = true;
      else if (!t.wrongSetup) t.wrongSetup = true, t.named = r;   // the reveal speaks of the one that was not there
    }
    if (there) t.reads = 1;
    this.pending = t;
    if (!this.tries.length) this.res.setupThere = setupThere(seen);
    this.aimed = null;
    this.stage = 'playing';
    if (this.entryAt != null) {
      this.waiting = true;
      this.waited = 0;
      return true;
    }
    this.enter(px);
    if (!this.youLine.length) this.line();
    return true;
  }
  enter(px) {
    this.waiting = false;
    // A fill beyond the plan (a gap) keeps the size: what is at risk is what it is.
    this.unit = this.qty = 1 / this.one;   // a stop hit costs 1R, or less when it is nearer than a typical candle
    this.avg = this.firstPx = px;
    this.firstStop = this.stopPx;
    this.inAt = this.played;
    this.pending.inAt = this.at;
    this.pending.inPx = px;
    this.tries.push(this.pending);
    this.frozenGhost = null;
    if (this.tries.length === 1) {
      this.ghostOn = true;
      this.ghostPx = px;
      this.ghostStop = this.stopPx;
      this.ghostOne = this.one;
      this.ghostIn = this.played;
    }
    this.marks.push({ kind: 'in', side: this.side_, at: this.at, px, qty: this.unit });
    const g = this.gaps();
    this.moments.start(g.stop, g.target, g.mark);
  }
  takeOff() {   // the waiting entry
    if (!this.waiting) return false;
    this.unfilled();
    return true;
  }
  unfilled() {
    this.waiting = false;
    if (this.tries.length) return;
    this.res.passed = this.res.unfilled = true;
    this.stage = 'reveal';
  }
  pass() {   // before the first try only
    if (this.stage !== 'choose') return false;
    this.aimed = null;
    this.res.passed = true;
    this.res.setupThere = setupThere(this.ended());
    this.stage = 'reveal';
    return true;
  }

  // ---- in the trade
  gaps() {   // in typical candles; infinite: no such line
    const px = this.lastPx, bar = Math.max(typicalBar(this.ended()), 1e-300);
    return {
      stop: this.in ? Math.abs(px - this.stopPx) / bar : INF,
      target: this.in && this.targetPx != null ? Math.abs(px - this.targetPx) / bar : INF,
      entry: this.waiting && this.entryAt != null ? Math.abs(px - this.entryAt) / bar : INF,
      mark: this.lines.reduce((g, l) => Math.min(g, lineGap(l, this.at, px) / bar), INF),
    };
  }
  setLines(lines) {
    this.lines = lines;
  }
  pace() {   // candles a second, when it runs by itself
    if (!this.in && !this.waiting) return BARS_PER_SEC * WATCH_FACTOR;
    const g = this.gaps();
    return paceOf(Math.min(g.stop, g.target, g.mark, g.entry));
  }
  add() {   // the first size again, at the last price
    if (!this.canAct) return false;
    const px = this.lastPx, s = sign(this.side_), t = this.tries[this.tries.length - 1];
    t.adds.push(judgeAdd(this.ended(), { side: this.side_, px, first: this.firstPx, firstStop: this.firstStop, stop: this.stopPx, held: this.qty, avg: this.avg, qty: this.unit, risk: 1 }));
    if ((px - this.avg) * s < 0) t.doubled = true;
    this.avg = (this.avg * this.qty + px * this.unit) / (this.qty + this.unit);
    this.qty += this.unit;
    t.peakRisk = Math.max(t.peakRisk, this.openRisk());
    t.addAt.push(this.at);
    if (t.peakRisk > RISK_SLACK && !t.overAt) t.overAt = this.at;
    this.marks.push({ kind: 'add', side: this.side_, at: this.at, px, qty: this.unit });
    if (this.stage === 'paused') this.stage = 'playing';
    return true;
  }
  closeAt(px, how) {
    const t = this.tries[this.tries.length - 1], s = sign(this.side_);
    t.firstR = (px - this.firstPx) * s * this.unit;
    t.allR = (px - this.avg) * s * this.qty;
    t.out = how;
    t.outAt = this.at;
    t.outPx = px;
    this.banked += t.allR;
    this.res.held += this.played - this.inAt;
    this.marks.push({ kind: 'out', side: this.side_, at: this.at, px, qty: this.qty });
    this.qty = 0;
  }
  out() {   // by hand, at the last price; then the reason is asked
    if (!this.canAct) return false;
    this.closeAt(this.lastPx, 'skipped');
    this.stage = 'why';
    return true;
  }
  why(e) {
    if (this.stage !== 'why' || !EXITS.includes(e)) return false;
    const t = this.tries[this.tries.length - 1], s = sign(this.side_);
    const ask = { side: this.side_, px: this.lastPx, first: this.firstPx, firstStop: this.firstStop, heldBars: this.played - this.inAt, leftBars: this.left };
    t.out = e;
    t.outHolds = exitHolds(this.ended(), e, ask);
    // The unit is the round's own R (never less than a typical candle), so a stop inside the noise makes no early target.
    t.paid = exitPaid({ ...ask, firstStop: this.firstPx - s * this.one }, this.targetPx);
    // A way out that holds ends the comparison there: what the price did later is not the player's to answer for.
    const holds = t.paid || (t.outHolds && e !== 'comfort' && e !== 'skipped');
    this.frozenGhost = holds ? (this.ghostLine.length ? this.ghostLine[this.ghostLine.length - 1] : 0) : null;
    this.stage = 'playing';
    if (this.left <= 0) this.finish();
    return true;
  }

  // ---- time
  line() {   // the race up to now, one number a candle, in R
    const px = this.lastPx;
    this.youLine.push(this.markR(px));
    this.ghostLine.push(this.ghostDone ? this.ghostR_ : ((px - this.ghostPx) * sign(this.tries[0].side)) / this.ghostOne);
  }
  runGhost(b, fresh) {
    if (!this.ghostOn || this.ghostDone) return;
    const side = this.tries[0].side, one = this.ghostOne, s = sign(side);
    let target = null;
    if (this.ghost === 'patient') target = this.ghostPx + TARGET_R * one * s;
    if (this.ghost === 'best') target = this.ghostPx + this.habits.takeR * one * s;
    if (fresh) target = null;
    const h = barHit(b, side, this.ghostStop, target);
    let px;
    if (h) px = h.px;
    else {
      if (this.ghost !== 'best' || this.played - this.ghostIn < this.habits.hold) return;
      px = b[C];
    }
    this.ghostDone = true;
    this.ghostR_ = ((px - this.ghostPx) * s) / one;
    this.marks.push({ kind: 'ghost_out', side, at: this.at, px, qty: 0 });
  }
  barEnded() {
    const b = this.d.bars[this.at];
    this.played += 1;
    let fresh = false;   // filled inside this candle: its order is not known, so the stop counts and the target does not
    if (this.waiting) {
      const px = this.entryAt, from = this.d.bars[this.at - 2][C];
      if (from < px ? b[O] > px : b[O] < px) fresh = true, this.enter(b[O]);   // jumped over: at the open, better or worse
      else if (b[L] <= px && b[H] >= px) fresh = true, this.enter(px);
      else if (++this.waited >= WAIT || this.left < LAST_TRY) return this.unfilled();
    }
    if (this.in) {
      const h = barHit(b, this.side_, this.stopPx, fresh ? null : this.targetPx);
      if (h?.what === 'stop') {
        this.closeAt(h.px, 'stop');
        this.frozenGhost = null;
      } else if (h?.what === 'target') {
        this.closeAt(h.px, 'target');
        this.tries[this.tries.length - 1].paid = true;
        this.frozenGhost = null;
      }
    }
    this.runGhost(b, fresh);
    if (this.tries.length) this.line();
    // Out by the plan, at its stop or its target: from here on, what the price does is nobody's fault either.
    const t = this.tries[this.tries.length - 1];
    if (!this.in && t && (t.out === 'stop' || (t.out === 'target' && t.outAt === this.at)) && this.frozenGhost == null) {
      this.frozenGhost = this.ghostLine[this.ghostLine.length - 1];
    }
    if (this.left <= 0) {
      if (this.in) {
        this.closeAt(b[C], 'time');
        this.frozenGhost = this.ghostLine[this.ghostLine.length - 1];
      }
      this.finish();
    }
    return undefined;
  }
  step() {   // one candle on
    if (this.stage !== 'playing' || this.aimed) return;
    this.part = 0;
    this.barEnded();
    if (this.stage !== 'playing' || !this.in) return;
    const routine = (this.d.pauses ?? []).includes(this.played), g = this.gaps();
    this.moment_ = this.moments.next(g.stop, g.target, g.mark, routine);
    if (this.moment_ !== 'none') this.stage = 'paused';
  }
  // `speed` 0: by pace(). Returns how many candles ended.
  tick(wallS, speed = 1) {
    if (this.stage !== 'playing' || this.aimed || !(wallS > 0) || !(speed >= 0)) return 0;
    const set = speed * BARS_PER_SEC * (this.in ? 1 : WATCH_FACTOR);
    this.part += Math.min(wallS, 1) * (speed > 0 ? set : this.pace());
    let n = 0;
    while (this.part >= 1 && this.stage === 'playing') {
      const rest = this.part - 1;
      this.step();
      this.part = rest;
      n += 1;
    }
    if (this.stage !== 'playing') this.part = 0;
    return n;
  }
  pauseHere() {   // the player's own pause
    if (this.stage !== 'playing' || !this.in) return false;
    this.stage = 'paused';
    this.moment_ = 'yours';
    return true;
  }
  goOn() {
    if (this.stage !== 'paused') return false;
    this.stage = 'playing';
    return true;
  }
  toEnd() {   // out, with nothing more to try: the rest at once
    if (this.stage !== 'playing' || this.in || this.waiting || !this.tries.length) return false;
    this.aimed = null;
    this.finish();
    return true;
  }
  leave() {   // now: a trade on is settled at the last price, without a reason
    if (this.stage === 'reveal') return;
    this.aimed = null;
    this.waiting = false;
    this.res.left = true;
    if (!this.tries.length) {
      this.res.passed = true;
      this.stage = 'reveal';
      return;
    }
    if (this.in) this.closeAt(this.lastPx, 'skipped'), (this.frozenGhost = null);
    this.finish();
  }
  finish() {
    // A ghost still in when the player's part is over runs on by its own rules to the end of the round.
    const seen = this.played;
    let ghost = this.ghostLine.length ? this.ghostLine[this.ghostLine.length - 1] : 0;
    while (!this.ghostDone && this.played < this.total) {
      const b = this.d.bars[this.at];
      this.played += 1;
      this.runGhost(b, false);
      ghost = this.ghostDone ? this.ghostR_ : ((b[C] - this.ghostPx) * sign(this.tries[0].side)) / this.ghostOne;
    }
    this.played = seen;
    const r = this.res, last = this.tries[this.tries.length - 1];
    r.youR = this.banked;
    r.ghostR = this.ghostDone ? this.ghostR_ : ghost;
    r.frozen = this.frozenGhost != null;
    r.judgedGhostR = this.frozenGhost ?? r.ghostR;
    r.out = last.out;
    r.outHolds = last.outHolds;
    for (const t of this.tries) {
      for (const a of t.adds) addSound(a) ? (r.soundAdds += 1) : (r.offAdds += 1);
      r.firstR += t.firstR;
    }
    r.score = score(this.tries, r.judgedGhostR);
    this.stage = 'reveal';
  }
}

// ---- a round from its record of what was done: [candles played, what, with what]. The same actions at the same
// candles give the same round, so a page that was closed mid-round comes back to where it was.
export const MOST_LINES = 24;   // the page's own limit: a record of a round stays small
export function act(r, name, arg) {
  switch (name) {
    case 'go': {
      if (!r.aimed && !r.aim(arg.side)) return false;
      if (r.aimed !== arg.side || !r.setPlan(arg)) return false;
      return r.go(arg.why ?? []);
    }
    case 'pass': return r.pass();
    case 'stop': return r.setStop(arg);
    case 'add': return r.add();
    case 'out': return r.out();
    case 'why': return r.why(arg);
    case 'pause': return r.pauseHere();
    case 'hold': return r.goOn();
    case 'take_off': return r.takeOff();
    case 'to_end': return r.toEnd();
    case 'lines': {   // what is marked now, whole: [[kind, t1, t2, p1, p2], ...]
      if (!Array.isArray(arg) || arg.length > MOST_LINES) return false;
      const lines = arg.map((l) => (Array.isArray(l) && l.length === 5 && LINE_KINDS[l[0]] && l.slice(1).every(Number.isFinite) ? { kind: LINE_KINDS[l[0]], t1: l[1], t2: l[2], p1: l[3], p2: l[4] } : null));
      if (lines.includes(null)) return false;
      r.setLines(lines);
      return true;
    }
    default: return false;
  }
}
export function replay(deal, ghost, habits, log, played = 0) {
  const r = new Round(deal, ghost, habits);
  const run = (to) => {
    while (r.stage === 'playing' && r.played < to) r.step();
  };
  for (const [at, name, arg] of log) {
    run(at);
    if (r.played !== at || !act(r, name, arg)) return null;   // not a record of this round
  }
  run(played);
  return r;
}

// ============================================================ the rating (match_rating.cpp, match_record.cpp)

export const START = 1200, START_RD = 250, MIN_RD = 50, PROVISIONAL = 50;
export const PASS_STEP = 2, PASS_FLOOR = 1150, MOST_STEP = 40;
export const newRating = () => ({ r: START, rd: START_RD, rounds: 0 });
export const provisional = (m) => m.rounds < PROVISIONAL;

// Glicko's update, one round at a time against a fixed opponent at 1200. A round gives a score between 0 and 1: 0.5
// holds a player at 1200, more lifts them.
export function rate(m, sc) {
  if (!Number.isFinite(sc)) return m;
  const q = Math.LN10 / 400;
  const e = 1 / (1 + 10 ** ((START - m.r) / 400));
  const prec = 1 / (m.rd * m.rd) + q * q * e * (1 - e);
  return { r: m.r + (q / prec) * (clamp(sc, 0, 1) - e), rd: Math.max(MIN_RD, Math.sqrt(1 / prec)), rounds: m.rounds + 1 };
}
// A pass is no free point and no loss: with nothing on the chart it changes nothing; with a setup there it costs one
// small step, and never below 1150.
export function ratePass(m, there) {
  return there && m.r > PASS_FLOOR ? { ...m, r: Math.max(PASS_FLOOR, m.r - PASS_STEP) } : m;
}
// A finished round as it is kept: see entryOf(). Left before choosing, or an order that never filled: not rated.
export const rated = (e) => !(e.left && e.passed) && !e.unfilled;
export function rateEntry(m, e) {
  if (!rated(e)) return m;
  if (e.passed) return ratePass(m, e.setupThere);
  const to = rate(m, e.score);
  if (provisional(m)) to.r = clamp(to.r, m.r - MOST_STEP, m.r + MOST_STEP);   // no round moves a provisional rating by more
  return to;
}
// The rating is always worked out again from the rounds, never stored.
export const ratingOf = (entries) => entries.reduce(rateEntry, newRating());
export function ratingText(m) {
  const s = `${m.r.toFixed(0)} give or take ${(2 * m.rd).toFixed(0)}`;
  return provisional(m) ? `${s}, provisional (${m.rounds} of ${PROVISIONAL} rounds)` : s;
}

// A finished round, for the record.
export function entryOf(r, t = 0) {
  const o = r.result;
  if (!o) return null;
  const first = r.tries[0];
  return {
    t, passed: o.passed, setupThere: o.setupThere, unfilled: o.unfilled, left: o.left, ghost: r.ghost,
    stratum: r.stratum, out: o.out, faults: [...o.score.faults], youR: o.youR, ghostR: o.ghostR, firstR: o.firstR,
    score: o.score.score, process: o.score.process, held: o.held, soundAdds: o.soundAdds, offAdds: o.offAdds,
    side: first ? first.side : null, why: first ? [...first.because] : [],
    reward: first && first.target != null && first.one > 0 ? Math.abs(first.target - first.askedPx) / first.one : null,
  };
}

// The fault seen most in the last 20 rounds with a trade: by what was done, never by how it came out.
const FOCUS_ROUNDS = 20, FOCUS_MIN = 2;
export function focus(entries) {
  const n = Object.fromEntries(FAULTS.map((f) => [f, 0]));
  let of = 0;
  for (let i = entries.length - 1; i >= 0 && of < FOCUS_ROUNDS; i--) {
    const e = entries[i];
    if (e.passed) continue;
    of += 1;
    for (const f of e.faults) n[f] += 1;
  }
  let top = FAULTS[0];
  for (const f of FAULTS) if (n[f] > n[top]) top = f;
  if (n[top] < FOCUS_MIN) return { fault: null, times: 0, of, text: 'mark where you are wrong before you get in', why: '' };
  return { fault: top, times: n[top], of, text: faultFix(top), why: `${n[top]} of your last ${of} rounds: ${faultWords(top)}.` };
}

// The player's own habits, for the "best self" ghost: where the clean rounds that won got out, the middle one, and how
// long most of them were held. null under 20 rounds with a trade or 5 clean ones.
const BEST_ROUNDS = 20, BEST_CLEAN = 5;
export function habits(entries) {
  let traded = 0;
  const take = [], hold = [];
  for (const e of entries) {
    if (e.passed) continue;
    traded += 1;
    if (e.faults.length || e.left) continue;
    hold.push(e.held);
    if (e.firstR > 0 && e.out !== 'stop') take.push(e.firstR);
  }
  if (traded < BEST_ROUNDS || hold.length < BEST_CLEAN || !take.length) return null;
  take.sort((a, b) => a - b);
  hold.sort((a, b) => a - b);
  return { takeR: clamp(take[Math.floor(take.length / 2)], 0.5, 4), hold: clamp(hold[Math.floor((hold.length * 3) / 4)], 5, 84), rounds: hold.length };
}

// ============================================================ what the reveal says (match_view.cpp, match_habit.cpp)

export const fmtR = (r) => `${r > 0.0049 ? '+' : r < -0.0049 ? '−' : ''}${Math.abs(r) >= LARGE_R ? Math.abs(r).toFixed(0) : Math.abs(r).toFixed(2)}R`;

export function race(r) {
  const o = r.result;
  if (!o) return '';
  if (o.unfilled) return 'Your order was not filled';
  if (o.passed) return 'You passed';
  return `You ${fmtR(o.youR)}, ${ghostName(r.ghost)} ${fmtR(o.ghostR)}`;
}

// A result so large is a story about the stop, not about the trade: said first.
function large(r) {
  const small = r.tries.some((t) => t.stopBars < MIN_STOP), made = fmtR(r.result.youR);
  return small ? `${made}: the stop was far too small for this market.` : `${made}: one rare move made it. Not a usual result.`;
}
const CLAIMS = ['target', 'trend_break', 'time'];   // ways out that say something the chart can be asked about
export function mattered(r) {
  const o = r.result;
  if (!o) return '';
  let s;
  if (o.left && o.passed) s = 'You left before choosing. The round does not count.';
  else if (o.unfilled) s = 'The price never came to your entry. Nothing lost, nothing to judge.';
  else if (o.passed) s = o.setupThere ? 'You passed, and the chart did hold a setup. One small step off.' : 'You passed, and there was nothing to take. Right.';
  else if (o.score.faults.length) {
    const f = o.score.faults[0];
    s = `${o.youR >= 1 ? `It made ${fmtR(o.youR)}. Marked down all the same for ` : 'What mattered most: '}${faultWords(f)}`;
    const off = r.tries.flatMap((t) => t.adds).find((a) => !addSound(a));
    if (f === 'add_off_plan' && off) s += `; ${addWhy(off)}.`;
    else if (f === 'no_reason' && o.youR < 1) {
      // About the try that earned it. (The app's sentence takes the round's last exit: after a second try that can be
      // another one, and "you said you left at the stop" is nothing the player said.)
      const t = r.tries.find((x) => !x.paid && (x.out === 'comfort' || x.out === 'skipped' || (CLAIMS.includes(x.out) && !x.outHolds)));
      const out = t ? t.out : o.out;
      if (out === 'comfort' || out === 'skipped') s += '.';
      else s = out === 'time' ? 'What mattered most: you said it took too long, and it was still early.' : `What mattered most: you said you left ${exitWords(out)}, and the chart did not show it.`;
    } else s += '.';
  } else if (o.soundAdds > 0) s = 'What mattered most: a sound add. The trade worked, the stop was behind it, the risk stayed inside.';
  else if (o.out === 'stop') s = o.firstR > 0 ? 'What mattered most: the stop you moved up kept the gain.' : 'What mattered most: you let the stop do its work. It cost what you had planned.';
  else if (o.out === 'target') s = 'What mattered most: you left at the target, as planned.';
  else if (o.out === 'trend_break') s = 'What mattered most: you left when the trend broke.';
  else if (o.out === 'time') s = 'What mattered most: you gave the trade its time.';
  else s = 'You kept the plan.';
  return !o.passed && Math.abs(o.youR) >= LARGE_R ? `${large(r)} ${s}` : s;
}
export function well(r) {
  const o = r.result;
  if (!o || o.passed || !o.score.faults.length || !r.tries.length) return '';
  const first = r.tries[0];
  if (o.soundAdds > 0 && o.offAdds === 0) return 'Done well: your add. The trade worked, and the stop was behind it.';
  if (first.named && !first.wrongSetup) return 'Done well: the setup you named was on the chart.';
  if (o.out === 'target' && o.outHolds) return 'Done well: you left at the target, as planned.';
  if (o.out === 'trend_break' && o.outHolds) return 'Done well: you left when the trend broke, and it had.';
  if (o.out === 'stop' && !r.tries.some((t) => t.widened) && !o.score.faults.includes('over_risk')) return 'Done well: you let the stop do its work.';
  return '';
}
// Why the rating moved, or did not. `before`, `now`: the rating either side of the round.
export function ratingLine(r, before, now) {
  const o = r.result;
  if (!o) return '';
  if (o.left && o.passed) return 'Not rated.';
  if (o.unfilled) return 'Not rated: there was no trade.';
  const moved = Math.round(now.r) - Math.round(before.r);
  const why = o.passed ? (o.setupThere ? 'a pass on a setup is a small step' : 'a pass with nothing there changes nothing')
    : o.score.faults.length ? `${moved > 0 ? 'up, but held back by ' : 'for '}${faultWords(o.score.faults[0])}` : 'every rule kept';
  if (moved === 0) return `Rating stays at ${Math.round(now.r)}: ${why}.`;
  return `Rating ${before.r.toFixed(0)} to ${now.r.toFixed(0)} (${moved > 0 ? '+' : '−'}${Math.abs(moved)}): ${why}.`;
}
export const after = (r) => (r.result?.frozen && r.played < r.total ? 'What the price did after your exit does not count.' : '');
export function wonAnyway(r) {
  const o = r.result;
  if (!o || o.passed || !o.score.faults.length || o.youR < 0.25) return '';
  return `It made ${o.youR.toFixed(1)}R, and that is yours. One round cannot show whether the rule matters: the score is for how it was done.`;
}

// The reason that was named, checked against the candles between the entry and the exit (trade_reason.cpp). For a
// long, mirrored for a short: a breakout holds unless a candle closed back below the high it broke; a pullback holds
// when the move's old high was passed before a candle closed below its start; a range edge holds unless a candle
// closed below the range; a false break holds unless a candle closed below the low that was swept.
function levelOf(all, side, k) {
  const b = asLong(all.slice(-SETUP_BARS), side), n = b.length;
  const low = (to) => {
    let at = 0;
    for (let i = 0; i < to; i++) if (b[i][L] < b[at][L]) at = i;
    return at;
  };
  const high = (from, to) => {
    let v = b[from][H];
    for (let i = from; i < to; i++) v = Math.max(v, b[i][H]);
    return v;
  };
  if (k === 'breakout') return { keep: high(0, n - 3), pass: 0 };
  if (k === 'sweep') return { keep: b[low(n - 5)][L], pass: 0 };
  if (k === 'range_edge') return { keep: b[low(n)][L], pass: 0 };
  return { keep: b[low(n)][L], pass: high(low(n), n) };
}
export function reasonSaid(r) {
  if (!r.result || !r.tries.length) return [];
  const t = r.tries[0], all = r.d.bars, buy = t.side === 'long';
  const before = all.slice(0, t.askedAt), during = all.slice(t.inAt, Math.max(t.inAt, t.outAt));
  return t.because.map((k) => {
    const s = { reason: k, mark: 'unknown', fact: 'Kept as you said it. It has no fixed definition, so nothing is checked.' };
    if (!SETUPS.includes(k)) return s;
    if (before.length < SETUP_MIN_BARS) return { ...s, fact: 'Too few candles before the entry to check it.' };
    if (!setupHolds(before, t.side, t.askedPx, k)) return { ...s, mark: 'not', fact: 'The chart did not meet its definition at the entry.' };
    if (!during.length) return { ...s, fact: 'It was on the chart; the trade ended before a candle did.' };
    const l = levelOf(before, t.side, k), b = asLong(during, t.side);
    let back = b.length, past = b.length;
    for (let i = b.length - 1; i >= 0; i--) {
      if (b[i][C] < l.keep) back = i;
      if (k === 'pullback' && b[i][H] > l.pass) past = i;
    }
    const at = ` after ${back + 1}${back === 0 ? ' candle.' : ' candles.'}`, gone = back < b.length;
    s.mark = k === 'pullback' ? (past < b.length && past <= back ? 'held' : 'not') : gone ? 'not' : 'held';
    if (k === 'breakout') s.fact = gone ? `The price closed back inside the range${at}` : 'No candle closed back inside the range.';
    else if (k === 'pullback') {
      s.fact = s.mark === 'held' ? `The move went on past its old ${buy ? 'high.' : 'low.'}`
        : gone ? `The price closed past where the move began${at}` : `The move did not pass its old ${buy ? 'high' : 'low'} while you were in.`;
    } else if (k === 'range_edge') s.fact = gone ? `The price closed outside the range${at}` : 'The edge of the range was not closed through.';
    else s.fact = gone ? `The price closed past the swept ${buy ? 'low' : 'high'}${at}` : `The swept ${buy ? 'low' : 'high'} was not closed through.`;
    return s;
  });
}
export function reasonLines(said, r) {
  const v = said.map((s) => `${setupName(s.reason) || s.reason}${s.mark === 'held' ? ': held. ' : s.mark === 'not' ? ': did not hold. ' : ': cannot be checked. '}${s.fact}`);
  const held = said.filter((s) => s.mark === 'held').length, not = said.filter((s) => s.mark === 'not').length;
  if (held > 0 && not === 0 && r < -0.1) v.push('What could be checked held, and the trade still lost. That happens: a good reason can lose.');
  if (not > 0 && held === 0 && r > 0.1) v.push('What could be checked did not hold, and the trade still won. The result does not make the reason right.');
  return v;
}

// The one line over the buttons: what the round asks now.
export function prompt(r) {
  const side = r.aimed ?? r.side;
  if (r.stage === 'choose' && !r.aimed) return { title: 'Long, short, or stay out?', detail: 'Staying out is an answer too.' };
  if (r.aimed) return { title: `Why ${side}?`, detail: 'Drag your entry, stop and target first: that is the plan. One tap on a reason goes in with it.' };
  if (r.stage === 'paused') return { title: 'Still the plan?', detail: `${momentWords(r.moment)} Hold, get out, or move the stop.`.trim() };
  if (r.stage === 'why') return { title: 'Why out?', detail: 'One tap. The reason is checked against the chart.' };
  if (r.stage === 'playing') {
    if (r.waiting) return { title: `Waiting to go ${side}`, detail: 'In when the price comes to your line. If it does not come in time, the round is over and costs nothing.' };
    if (r.in) {
      const risk = `At risk ${r.openRisk().toFixed(1)} of 1. With an add: ${r.riskWithAdd().toFixed(1)}.`;
      return r.openRisk() > RISK_SLACK ? { title: 'You risk more than the plan', detail: risk } : { title: `You are ${side}`, detail: risk };
    }
    return { title: 'You are out', detail: r.canAim() ? 'Try again, or go straight to the result.' : 'The round runs out.' };
  }
  return { title: '', detail: '' };
}

// ============================================================ the day

// A finished round as a square: won, lost, level, or no trade.
export const traded = (e) => !!e && !e.passed;
export const markOf = (e) => (!traded(e) ? 'skip' : e.youR > 0.0049 ? 'win' : e.youR < -0.0049 ? 'loss' : 'flat');
export const dayR = (rounds) => rounds.reduce((a, e) => a + (traded(e) ? e.youR : 0), 0);
// One line a round, as the match's last page says it.
export function roundLine(e, i) {
  const n = `Round ${i + 1}: `;
  if (e.unfilled) return `${n}your order was not filled.`;
  if (e.passed) return `${n}you passed${e.left ? '' : e.setupThere ? ', and the chart held a setup' : ', and there was nothing to take'}.`;
  return `${n}you ${fmtR(e.youR)}, ghost ${fmtR(e.ghostR)}. ${e.faults.length ? `Watch: ${faultWords(e.faults[0])}.` : 'Clean.'}`;
}
// `from`, `to`: the rating before the day's first round and after its last.
export function ratingMove(from, to) {
  const d = Math.round(to.r) - Math.round(from.r);
  return `${Math.round(to.r)}${d ? ` (${d > 0 ? '+' : '−'}${Math.abs(d)})` : ''}`;
}
export function shareText({ n, rounds, streak, from, to }) {
  const sq = { win: '🟩', loss: '🟥', flat: '🟨', skip: '⬜' };
  const lines = [`7tics daily · day ${String(n).padStart(3, '0')}`, `${rounds.map((e) => sq[markOf(e)]).join('')} ${fmtR(dayR(rounds))}`, `rating ${ratingMove(from, to)}`];
  if (streak > 1) lines.push(`🔥 ${streak} days`);
  lines.push('7tics.com/play');
  return lines.join('\n');
}
