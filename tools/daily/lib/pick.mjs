// pick.mjs — which charts a year of the daily is played on, and their disguise. The rule is the practice match's:
// a start is chosen by a seeded rule that reads only the candles before it (their kind: calm, normal or fast; rising,
// falling or going nowhere), never what came after. A coin says which way up it is shown. The price is rescaled so the
// last close before the start is a number between 40 and 400 that says nothing, volume is against the usual of the
// history, and no time is kept. Within one market no two rounds of the year share a candle, whatever their timeframe.
// Which market a round is on is drawn by weight, so the year leans the way its maker wants (the majors, TradFi) without
// any chart being chosen for what it did.
import { HIST, PLAY, stratum, mirrored } from '../../../public/assets/play/engine.mjs';
import { Rng } from './rng.mjs';

export const GRID = 24;               // starts are looked at this many candles apart
export const LISTING_DAYS = 7;        // a market's first week is left out: thin and wild
export const RULE = 3;                // the version of this rule, written to the manifest
// How much of a market's own history a timeframe may take. The longest is picked first and a 4h round is 26 days of
// candles, so without this a young market would be spent on a handful of 4h rounds. 15m takes what is left.
export const SHARE = { '4h': 0.6, '1h': 0.25 };
export const TFS = [
  { id: '15m', ms: 15 * 60 * 1000 },
  { id: '1h', ms: 60 * 60 * 1000 },
  { id: '4h', ms: 4 * 60 * 60 * 1000 },
];
// The longer timeframes a round's chart can be switched to, and the charts beside it. As in the practice match, each
// gets the same number of closed candles before the round's own, or the round does not have it at all: a shorter
// one would say that the market is young.
export const WIDE = { '15m': ['1h', '4h', '1d'], '1h': ['4h', '1d'], '4h': ['1d'] };
export const DEPTH = 48;
const LENS = { '1h': 60 * 60 * 1000, '4h': 4 * 60 * 60 * 1000, '1d': 24 * 60 * 60 * 1000 };
const VOLS = ['calm', 'normal', 'fast'], TRENDS = ['down', 'flat', 'up'];
export const stratumIndex = (s) => VOLS.indexOf(s.vol) * 3 + TRENDS.indexOf(s.trend);
export const stratumAt = (i) => ({ vol: VOLS[Math.floor(i / 3)], trend: TRENDS[i % 3] });

const bar = (r) => [r.o, r.h, r.l, r.c, r.v];

// The real start of each of a round's candles and their length, for whoever builds its background: kept beside the
// round, never in it.
export const TIMES = new WeakMap();

// Every start on the grid with a whole window round it, by the kind of its history as stored.
export function candidates(coin, tf, stretch, firstEver, kind = 'crypto') {
  const out = [];
  for (let at = HIST; at + PLAY <= stretch.length; at += GRID) {
    if (stretch[at - HIST].t < firstEver + LISTING_DAYS * 86400000) continue;
    const st = stratum(stretch.slice(at - HIST, at).map(bar));
    if (!st) continue;
    out.push({ coin, kind, tf: tf.id, stretch, at, t0: stretch[at - HIST].t, t1: stretch[at + PLAY - 1].t + tf.ms, stratum: st });
  }
  return out;
}

const round3 = (x) => Math.round(x * 1000) / 1000;
const round2 = (x) => Math.round(x * 100) / 100;
const iso = (ms) => new Date(ms).toISOString().slice(0, 16) + 'Z';

// The round as it is sent: nothing in `bars` names the market, the date or the price. With it go the three candle
// counts after which the round stops and asks (early, in the middle, late, as in the practice match), and a number from
// 0 to 5 that settles which ghost runs beside the player: both from the seed, neither from what the chart did.
// `wide` holds, for each longer timeframe the stretch reaches back far enough for, what came before the round's own
// candles: `older`, DEPTH closed candles, and `head`, the part of the long candle the round begins in that had
// already passed (null when the round begins where one begins). `k` own candles make one long one, and the first
// `off` of the round's belong to the candle `head` began. The page joins the rest from the candles that have ended,
// so a long candle never holds anything later than now.
export function disguise(c, flip, rng, names, lore) {
  const rows = c.stretch.slice(c.at - HIST, c.at + PLAY);
  const base = rows[HIST - 1].c, level = 40 * 10 ** rng.unit();
  const pauses = [6 + rng.below(5), 20 + rng.below(10), 46 + rng.below(16)], pick = rng.below(6);
  const px = (p) => round3(flip ? (level * base) / p : (level * p) / base);
  const vols = rows.slice(0, HIST).map((r) => r.v).sort((a, b) => a - b);
  const usual = vols[Math.floor(vols.length / 2)];
  const bars = rows.map((r) => [px(r.o), px(flip ? r.l : r.h), px(flip ? r.h : r.l), px(r.c), usual > 0 ? round2(r.v / usual) : 1]);
  const tfMs = TFS.find((t) => t.id === c.tf).ms;
  const joined = (rs) => {
    let h = -Infinity, l = Infinity, v = 0;
    for (const r of rs) h = Math.max(h, r.h), l = Math.min(l, r.l), v += r.v;
    return [px(rs[0].o), px(flip ? l : h), px(flip ? h : l), px(rs[rs.length - 1].c), usual > 0 ? round2(v / usual) : rs.length];
  };
  const wide = {};
  for (const id of WIDE[c.tf] ?? []) {
    const len = LENS[id], k = len / tfMs, first = c.at - HIST, of = (r) => Math.floor(r.t / len), own = of(c.stretch[first]);
    let i = first, off = 0;
    while (i > 0 && of(c.stretch[i - 1]) === own) i--;
    while (first + off < c.stretch.length && of(c.stretch[first + off]) === own) off++;
    if (first - i + off !== k) continue;   // the long candle the round begins in is cut: by a hole, or by the listing
    const older = [];
    for (let j = i; older.length < DEPTH && j - k >= 0 && of(c.stretch[j - k]) === of(c.stretch[j - 1]); j -= k) older.unshift(joined(c.stretch.slice(j - k, j)));
    if (older.length < DEPTH) continue;
    wide[id] = { k, off, head: first > i ? joined(c.stretch.slice(i, first)) : null, older };
  }
  const from = rows[HIST].t, to = rows[rows.length - 1].t + tfMs;
  const kind = c.kind ?? 'crypto';
  const truth = { coin: c.coin, name: names[c.coin] ?? c.coin, kind, from: iso(from), to: iso(to), flip };
  const note = lore.find((e) => (e.kind ?? 'crypto') === kind && Date.parse(`${e.from}T00:00:00Z`) < to && Date.parse(`${e.to}T00:00:00Z`) + 86400000 > from);
  if (note) truth.note = note.text;
  const round = { tf: c.tf, hist: HIST, pauses, pick, bars, wide, truth };
  TIMES.set(round, { times: rows.map((r) => r.t), len: tfMs });
  return round;
}

// The markets in the order they are tried for a round: drawn one at a time, each with a chance in proportion to its
// weight. Whole numbers only, so the order is the same on every machine.
export function weighted(rng, coins, weight) {
  const left = coins.slice(), out = [];
  let total = left.reduce((a, c) => a + weight(c), 0);
  while (left.length) {
    let r = rng.below(total), i = 0;
    while (r >= weight(left[i])) r -= weight(left[i++]);
    total -= weight(left[i]);
    out.push(left.splice(i, 1)[0]);
  }
  return out;
}

// A year: for each day three rounds, 15m, 1h and 4h, on three different markets. `series`: [{ coin, tf, stretches,
// first, weight = 1, kind = 'crypto' }]. Returns { days: [[round, round, round], ...], stats }. Throws when the history
// holds too little. `used` says which candles the year took, for a pick that comes after it (pickOne).
export function pickYear({ series, seed, days, names = {}, lore = [], share = SHARE }) {
  const rng = new Rng(seed);
  const used = new Map();   // coin -> [[t0, t1], ...] of every timeframe
  const free = (c) => !(used.get(c.coin) ?? []).some(([a, b]) => c.t0 < b && c.t1 > a);
  const picked = Array.from({ length: days }, () => [null, null, null]);
  const stats = { byCoin: {}, byKind: {}, byTf: {}, byTfKind: {}, byStratum: {}, flips: 0 };
  const weight = new Map(), kindOf = new Map(), span = new Map();   // span: a market's history, as time traded
  for (const s of series) {
    const w = s.weight ?? 1;
    if (!Number.isInteger(w) || w < 1) throw new Error(`${s.coin}: a weight is a whole number, 1 or more`);
    weight.set(s.coin, w);
    kindOf.set(s.coin, s.kind ?? 'crypto');
    const tf = TFS.find((t) => t.id === s.tf);
    span.set(s.coin, Math.max(span.get(s.coin) ?? 0, s.stretches.reduce((a, st) => a + st.length * tf.ms, 0)));
  }

  // The longest timeframe first: it needs the most room.
  for (const tf of [...TFS].reverse()) {
    const slot = TFS.indexOf(tf), each = (HIST + PLAY) * tf.ms;
    const pool = new Map();  // coin -> 9 lists, by the stored kind
    const spent = new Map(); // coin -> the time this timeframe has taken of it
    for (const s of series.filter((x) => x.tf === tf.id)) {
      const by = Array.from({ length: 9 }, () => []);
      for (const st of s.stretches) for (const c of candidates(s.coin, tf, st, s.first, kindOf.get(s.coin))) by[stratumIndex(c.stratum)].push(c);
      pool.set(s.coin, by);
    }
    const room = (coin) => share[tf.id] === undefined || (spent.get(coin) ?? 0) + each <= share[tf.id] * span.get(coin);
    const draw = (list) => {  // one that shares no candle with what is taken; those that do are dropped for good
      while (list.length) {
        const i = rng.below(list.length), c = list[i];
        list[i] = list[list.length - 1];
        list.pop();
        if (free(c)) return c;
      }
      return null;
    };
    for (let d = 0; d < days; d++) {
      const taken = new Set(picked[d].filter(Boolean).map((r) => r.truth.coin));
      let got = null;
      for (const coin of weighted(rng, [...pool.keys()].sort(), (c) => weight.get(c))) {
        if (taken.has(coin) || !room(coin)) continue;
        const by = pool.get(coin);
        for (const seen of rng.shuffle([0, 1, 2, 3, 4, 5, 6, 7, 8])) {
          const flip = (rng.next() & 1n) === 1n;
          for (const f of [flip, !flip]) {
            const stored = stratumIndex(f ? mirrored(stratumAt(seen)) : stratumAt(seen));
            const c = draw(by[stored]);
            if (c) {
              got = { c, flip: f, seen };
              break;
            }
          }
          if (got) break;
        }
        if (got) break;
      }
      if (!got) throw new Error(`day ${d + 1}, ${tf.id}: no chart left; the history holds too little`);
      const { c, flip, seen } = got;
      if (!used.has(c.coin)) used.set(c.coin, []);
      used.get(c.coin).push([c.t0, c.t1]);
      spent.set(c.coin, (spent.get(c.coin) ?? 0) + each);
      picked[d][slot] = disguise(c, flip, new Rng(rng.next()), names, lore);
      const bump = (o, k) => (o[k] = (o[k] ?? 0) + 1);
      bump(stats.byCoin, c.coin);
      bump(stats.byKind, c.kind);
      bump(stats.byTf, tf.id);
      bump(stats.byTfKind, `${tf.id} ${c.kind}`);
      const words = `${stratumAt(seen).vol}/${stratumAt(seen).trend}`;
      bump(stats.byStratum, words);
      if (flip) stats.flips += 1;
    }
  }
  return { days: picked, stats, used };
}

// One more round of one timeframe, from candles no round of the year uses (`taken`: pickYear's `used`): the chart
// "Learn to play" is practised on. It is shown the right way up, and its history is an ordinary market going somewhere
// (normal, rising or falling), chosen like every start from the candles before it alone. `fits(round)` may turn a
// chart down; the next one is tried, in an order the seed fixes.
export function pickOne({ series, seed, tf = '15m', names = {}, lore = [], taken = new Map(), fits = () => true }) {
  const rng = new Rng(seed), t = TFS.find((x) => x.id === tf);
  const free = (c) => !(taken.get(c.coin) ?? []).some(([a, b]) => c.t0 < b && c.t1 > a);
  const all = [];
  for (const s of series.filter((x) => x.tf === tf)) {
    for (const st of s.stretches) for (const c of candidates(s.coin, t, st, s.first, s.kind ?? 'crypto')) if (free(c)) all.push(c);
  }
  const plain = all.filter((c) => c.stratum.vol === 'normal' && c.stratum.trend !== 'flat'), from = plain.length ? plain : all;
  for (let left = from.length; left > 0; left--) {
    const i = rng.below(left), c = from[i];
    from[i] = from[left - 1];
    const round = disguise(c, false, new Rng(rng.next()), names, lore);
    if (fits(round)) return round;
  }
  throw new Error('no chart left for the lesson; the history holds too little');
}
