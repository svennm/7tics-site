import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../public/assets/play/engine.mjs';
import * as M from '../public/assets/play/match.mjs';
import * as Store from '../public/assets/play/store.mjs';

// Candles made by hand: flat ones around 100 with a height of 1.
const flat = (n, px = 100) => Array.from({ length: n }, () => [px, px + 0.5, px - 0.5, px, 1]);

test('a typical candle is the median height of the last 30, so one spike does not move it', () => {
  const bars = flat(40);
  bars[39] = [100, 130, 70, 100, 1];
  assert.equal(E.typicalBar(bars), 1);
});

test('barHit: the target fills at the target, the stop at the stop', () => {
  assert.deepEqual(E.barHit([100, 104.5, 99.5, 104, 1], 'long', 98, 104), { what: 'target', px: 104, both: false });
  assert.deepEqual(E.barHit([100, 100.5, 97, 98, 1], 'long', 98, 104), { what: 'stop', px: 98, both: false });
  assert.equal(E.barHit([100, 101, 99, 100, 1], 'long', 98, 104), null);
});

test('barHit: when one candle holds both, the stop came first', () => {
  assert.deepEqual(E.barHit([100, 105, 97, 103, 1], 'long', 98, 104), { what: 'stop', px: 98, both: true });
  assert.deepEqual(E.barHit([100, 103, 95, 97, 1], 'short', 102, 96), { what: 'stop', px: 102, both: true });
});

test('barHit: a candle that opens past the stop fills at its open, never better than the stop', () => {
  assert.deepEqual(E.barHit([96, 97, 95, 96, 1], 'long', 98, 104), { what: 'stop', px: 96, both: false });
  assert.deepEqual(E.barHit([104, 105, 103, 104, 1], 'short', 102, 96), { what: 'stop', px: 104, both: false });
});

test('barHit: a candle that opens past the target fills at its open, whatever the rest of it did', () => {
  assert.deepEqual(E.barHit([106, 107, 97, 99, 1], 'long', 98, 104), { what: 'target', px: 106, both: false });
  assert.deepEqual(E.barHit([95, 103, 94, 95, 1], 'short', 102, 96), { what: 'target', px: 95, both: false });
});

test('barHit: a stop alone, a target alone, or neither line at all', () => {
  assert.deepEqual(E.barHit([100, 100.5, 97, 98, 1], 'long', 98, null), { what: 'stop', px: 98, both: false });
  assert.deepEqual(E.barHit([100, 104.5, 99.5, 104, 1], 'long', null, 104), { what: 'target', px: 104, both: false });
  assert.equal(E.barHit([100, 104.5, 95, 104, 1], 'long', null, null), null);
});

test('a stop starts at least 1.5 typical candles from the entry, on the losing side', () => {
  const bars = flat(96);
  assert.ok(100 - E.suggestStop(bars, 'long', 100) >= 1.5 - 1e-9);
  assert.ok(E.suggestStop(bars, 'short', 100) - 100 >= 1.5 - 1e-9);
  assert.equal(E.suggestStop([], 'long', 100), null);
});

test('the stop starts behind the last swing low that price left by two candles', () => {
  const bars = flat(60, 110);
  // A dip to 104 twelve candles ago, and price back at 110 since.
  bars[46] = [110, 110.5, 107, 107.5, 1];
  bars[47] = [107.5, 108, 104, 105, 1];
  bars[48] = [105, 109, 104.8, 108.5, 1];
  const stop = E.suggestStop(bars, 'long', 110);
  assert.ok(stop < 104 && stop > 103.5, `stop ${stop}`);
});

// A history that climbs (or falls) steadily.
const trend = (step) => Array.from({ length: 96 }, (_, i) => {
  const o = 100 + i * step, c = o + step;
  return [o, Math.max(o, c) + 0.3, Math.min(o, c) - 0.3, c, 1];
});

test('the kind of a history: rising, falling, or going nowhere; null for a market that hardly traded', () => {
  assert.equal(E.stratum(trend(0.2)).trend, 'up');
  assert.equal(E.stratum(trend(-0.2)).trend, 'down');
  assert.equal(E.stratum(flat(96)).trend, 'flat');
  assert.equal(E.stratum(Array.from({ length: 96 }, () => [100, 100, 100, 100, 0])), null);
  assert.equal(E.stratum(flat(40)), null);
  assert.deepEqual(E.mirrored({ vol: 'fast', trend: 'up' }), { vol: 'fast', trend: 'down' });
});

test('dates: a real date only, the day of the year, and leap years', () => {
  assert.ok(E.isDate('2027-01-01'));
  assert.ok(E.isDate('2028-02-29'));
  for (const bad of ['2027-02-29', '2027-13-01', '2027-1-1', 'nope', '', '2027-01-01T00:00']) assert.ok(!E.isDate(bad), bad);
  assert.equal(E.dayOfYear('2027-01-01'), 1);
  assert.equal(E.dayOfYear('2027-12-31'), 365);
  assert.equal(E.dayOfYear('2028-12-31'), 366);
  assert.equal(E.daysInYear(2027), 365);
  assert.equal(E.daysInYear(2028), 366);
  assert.equal(E.addDays('2027-12-31', 1), '2028-01-01');
});

test('a streak is the days in a row that end today, or yesterday while today is still to play', () => {
  assert.equal(E.streak(['2027-01-01', '2027-01-02', '2027-01-03'], '2027-01-03'), 3);
  assert.equal(E.streak(['2027-01-01', '2027-01-02'], '2027-01-03'), 2);
  assert.equal(E.streak(['2027-01-01'], '2027-01-03'), 0);
  assert.equal(E.streak([], '2027-01-03'), 0);
  assert.equal(E.bestStreak(['2027-01-01', '2027-01-02', '2027-01-05', '2027-01-06', '2027-01-07']), 3);
});

test('prices are written with enough digits for the disguised scale', () => {
  assert.equal(E.fmtPx(213.392), '213.39');
  assert.equal(E.fmtPx(87.95), '87.950');
  assert.equal(E.fmtPx(1234.56), '1234.6');
});

// ---- the record kept on the device

const memory = () => {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, v) };
};
// A finished round as the record keeps it.
const entry = (t, youR, more = {}) => ({ t, passed: false, unfilled: false, left: false, setupThere: false, faults: [], youR, ghostR: 0, firstR: youR, score: 0.6, held: 10, out: 'stop', ...more });

test('the record: saved and read back; a broken or missing one is an empty one', () => {
  const st = memory(), s = Store.load(st);
  assert.deepEqual(s.days, {});
  const d = Store.day(s, '2027-01-01', '2027-01-01');
  d.rounds = [entry(1, 2), entry(2, -1), entry(3, 0, { passed: true })];
  d.pending = { i: 2, ghost: 'no_add', habits: null, log: [[0, 'go', { side: 'long', stop: 98 }]], played: 7 };
  assert.ok(Store.save(s, st));
  assert.deepEqual(Store.load(st).days['2027-01-01'], d);
  st.setItem('7tics.daily.v2', '{not json');
  assert.deepEqual(Store.load(st).days, {});
  assert.equal(Store.save(s, { setItem() { throw new Error('full'); } }), false);
  const old = memory();
  old.setItem('7tics.daily.v1', JSON.stringify({ v: 1, days: { '2027-01-01': { done: true, rounds: [{ r: 2 }] } } }));
  assert.deepEqual(Store.load(old).days, {}, 'the first game kept other things: its days are not read');
});

test('the record: only a day played on its own date counts for the streak; every finished day counts for the totals', () => {
  const s = Store.load(memory());
  const live = Store.day(s, '2027-01-02', '2027-01-02'), late = Store.day(s, '2027-01-01', '2027-01-02'), open = Store.day(s, '2027-01-03', '2027-01-03');
  Object.assign(live, { rounds: [entry(4, 2), entry(5, -1, { faults: ['no_reason'] }), entry(6, 0, { passed: true })], done: true });
  Object.assign(late, { rounds: [entry(1, -1), entry(2, -1), entry(3, -1)], done: true });
  open.rounds = [entry(7, 5)];
  assert.deepEqual([...Store.liveDone(s)], ['2027-01-02']);
  assert.ok(live.live && !late.live);
  const t = Store.lifetime(s);
  assert.deepEqual(t, { days: 2, rounds: 6, trades: 5, wins: 1, clean: 4, r: -2 });
});

test('the rating is worked out from the rounds in the order they were played, whatever day they belong to', () => {
  const s = Store.load(memory());
  assert.deepEqual(Store.rating(s), M.newRating());
  Store.day(s, '2027-01-02', '2027-01-02').rounds = [entry(30, 1, { score: 0.9 }), entry(40, -1, { score: 0.2 })];
  Store.day(s, '2027-01-01', '2027-01-02').rounds = [entry(10, 1, { score: 0.8 }), entry(20, 0, { passed: true, setupThere: true })];
  const line = Store.timeline(s);
  assert.deepEqual(line.map((x) => x.e.t), [10, 20, 30, 40]);
  assert.equal(line[0].before.r, 1200);
  assert.ok(line[0].after.r > 1200);
  assert.equal(line[1].after.r, line[0].after.r - 2, 'a pass on a setup is one small step');
  assert.deepEqual(line[2].before, line[1].after);
  assert.deepEqual(Store.rating(s), line[3].after);
  assert.deepEqual(Store.rating(s), M.ratingOf(Store.entries(s)));
  assert.equal(Store.rating(s).rounds, 3);
});

test('the day: its squares, its total, a line a round, and the text to share', () => {
  const rounds = [entry(1, 2, { ghostR: 1 }), entry(2, -1, { faults: ['widened_stop', 'no_reason'], ghostR: -1 }), entry(3, 0, { passed: true })];
  assert.deepEqual(rounds.map(M.markOf), ['win', 'loss', 'skip']);
  assert.equal(M.dayR(rounds), 1);
  assert.equal(M.roundLine(rounds[0], 0), 'Round 1: you +2.00R, ghost +1.00R. Clean.');
  assert.equal(M.roundLine(rounds[1], 1), 'Round 2: you −1.00R, ghost −1.00R. Watch: moving the stop further away.');
  assert.equal(M.roundLine(rounds[2], 2), 'Round 3: you passed, and there was nothing to take.');
  const from = { r: 1200, rd: 250, rounds: 0 }, to = { r: 1216.4, rd: 200, rounds: 2 };
  assert.equal(M.shareText({ n: 7, rounds, streak: 3, from, to }), '7tics daily · day 007\n🟩🟥⬜ +1.00R\nrating 1216 (+16)\n🔥 3 days\n7tics.com/play');
  assert.ok(!M.shareText({ n: 7, rounds, streak: 1, from, to }).includes('🔥'));
  assert.equal(M.ratingMove(from, from), '1200');
  assert.equal(M.ratingMove(to, from), '1200 (−16)');
});

test('the game runs without a record where the browser keeps storage from the page', () => {
  const had = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, get() { throw new Error('storage is blocked'); } });
  try {
    const s = Store.load();
    assert.deepEqual(s.days, {});
    assert.equal(Store.save(s), false);
  } finally {
    if (had) Object.defineProperty(globalThis, 'localStorage', had);
    else delete globalThis.localStorage;
  }
});
