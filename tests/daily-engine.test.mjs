import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../public/assets/play/engine.mjs';
import * as Store from '../public/assets/play/store.mjs';

// A chart made by hand: `hist` flat candles around 100 with a height of 1, then what the test plays.
const flat = (n, px = 100) => Array.from({ length: n }, () => [px, px + 0.5, px - 0.5, px, 1]);
const roundOf = (play, hist = 96) => ({ tf: '15m', hist, bars: [...flat(hist), ...play] });
const long = { side: 'long', entry: 100, stop: 98, target: 104 };
const short = { side: 'short', entry: 100, stop: 102, target: 96 };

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

test('simulate: a target is +R of the plan, a stop is -1R, and the candle it happened on is named', () => {
  const up = roundOf([[100, 101, 99.5, 101, 1], [101, 104.2, 100.8, 104, 1], [104, 105, 103, 104, 1]]);
  const r = E.simulate(up, long);
  assert.equal(r.out, 'target');
  assert.equal(r.bar, 1);
  assert.equal(r.r, 2);
  assert.deepEqual(r.open, [0.5]);
  const down = roundOf([[100, 100.2, 97.5, 98, 1]]);
  assert.equal(E.simulate(down, long).r, -1);
  assert.equal(E.simulate(down, short).out, 'time');
  assert.equal(E.simulate(down, short).r, 1);
});

test('simulate: a gap through the stop costs more than 1R', () => {
  const gap = roundOf([[95, 96, 94, 95, 1]]);
  const r = E.simulate(gap, long);
  assert.equal(r.out, 'stop');
  assert.equal(r.r, -2.5);
});

test('simulate: a bail is the close of the candle it followed, and only if the trade was still on', () => {
  const r = roundOf([[100, 101.2, 99.8, 101, 1], [101, 101.5, 100.5, 101.4, 1], [101.4, 104.5, 101, 104, 1]]);
  const bailed = E.simulate(r, long, 1);
  assert.equal(bailed.out, 'bail');
  assert.equal(bailed.bar, 1);
  assert.ok(Math.abs(bailed.r - 0.7) < 1e-9);
  const late = E.simulate(r, long, 2);   // the target came on that candle before any bail could
  assert.equal(late.out, 'target');
});

test('simulate: with neither touched, the trade ends at the last close when time is up', () => {
  const r = roundOf([[100, 101, 99.5, 100.6, 1], [100.6, 101, 100, 100.4, 1]]);
  const out = E.simulate(r, long);
  assert.equal(out.out, 'time');
  assert.equal(out.bar, 1);
  assert.ok(Math.abs(out.r - 0.2) < 1e-9);
});

test('the stop is kept between one and eight typical candles from the entry, on the losing side', () => {
  const r = roundOf([]);
  assert.equal(E.clampStop(r, 'long', 99.9), 99);
  assert.equal(E.clampStop(r, 'long', 50), 92);
  assert.equal(E.clampStop(r, 'long', 103), 99);      // the wrong side: the nearest it may be
  assert.equal(E.clampStop(r, 'short', 100.2), 101);
  assert.equal(E.clampStop(r, 'short', 150), 108);
});

test('the target is kept between half an R and six R', () => {
  const r = roundOf([]);
  assert.equal(E.clampTarget(r, 'long', 98, 100.1), 101);
  assert.equal(E.clampTarget(r, 'long', 98, 500), 112);
  assert.equal(E.clampTarget(r, 'short', 102, 99.9), 99);
});

test('a side starts with the stop at least 1.5 typical candles away and the target at 2R', () => {
  const r = roundOf([]);
  const p = E.startPlan(r, 'long');
  assert.equal(p.entry, 100);
  assert.ok(p.entry - p.stop >= 1.5 - 1e-9);
  assert.ok(Math.abs(E.planR(p) - 2) < 1e-9);
  const s = E.startPlan(r, 'short');
  assert.ok(s.stop > s.entry && s.target < s.entry);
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

// A history that climbs (or falls) steadily, for the bot.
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

test('the bot trades with the move, sits out without one, and its target is 2R', () => {
  const up = { tf: '1h', hist: 96, bars: [...trend(0.2), [119.2, 140, 119, 139, 1]] };
  const b = E.botResult(up);
  assert.equal(b.plan.side, 'long');
  assert.ok(Math.abs(E.planR(b.plan) - 2) < 1e-9);
  assert.equal(b.out, 'target');
  assert.ok(Math.abs(b.r - 2) < 1e-9);
  assert.equal(E.botResult({ tf: '1h', hist: 96, bars: [...trend(-0.2), [80.8, 81, 60, 61, 1]] }).plan.side, 'short');
  assert.equal(E.botResult(roundOf([[100, 101, 99, 100, 1]])), null);
});

test('tags name the decisions: the trend, and what a bail saved or gave up', () => {
  const up = { tf: '1h', hist: 96, bars: [...trend(0.2), [119.2, 119.6, 119, 119.5, 1], [119.5, 119.6, 100, 101, 1]] };
  const plan = E.startPlan(up, 'long');
  const bailed = E.simulate(up, plan, 0);
  assert.equal(bailed.out, 'bail');
  const t = E.tags(up, plan, bailed);
  assert.ok(t.includes('with the trend'));
  assert.ok(t.includes('clean escape'));
  assert.ok(E.tags(up, E.startPlan(up, 'short'), E.simulate(up, E.startPlan(up, 'short'))).includes('against the trend'));
  assert.deepEqual(E.tags(up, null, { skipped: true }), []);
});

test('the day: totals, who beat whom, and the text to share', () => {
  const results = [{ r: 2, out: 'target' }, { r: -1, out: 'stop' }, { skipped: true }];
  const bots = [{ r: -1 }, null, { r: 0.5 }];
  assert.deepEqual(E.dayTotals(results, bots), { you: 1, bot: -0.5, beat: 'win' });
  assert.equal(E.dayTotals([{ skipped: true }], [null]).beat, 'tie');
  assert.equal(E.shareText({ n: 7, results, bots, streak: 3 }), '7tics daily · day 007\n🟩🟥⬜ +1.00R\nbeat the bot 🤖 (−0.50R)\n🔥 3 days\n7tics.com/play');
  assert.ok(!E.shareText({ n: 7, results, bots, streak: 1 }).includes('🔥'));
  assert.equal(E.fmtR(0), '0.00R');
  assert.equal(E.fmtR(-0.004), '0.00R');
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

test('the record: saved and read back; a broken or missing one is an empty one', () => {
  const st = memory(), s = Store.load(st);
  assert.deepEqual(s.days, {});
  const d = Store.day(s, '2027-01-01', '2027-01-01');
  d.rounds = [{ r: 2 }, { r: -1 }, { skipped: true }];
  d.bots = [0.5, null, -1];
  d.done = true;
  assert.ok(Store.save(s, st));
  assert.deepEqual(Store.load(st).days['2027-01-01'].rounds, d.rounds);
  st.setItem('7tics.daily.v1', '{not json');
  assert.deepEqual(Store.load(st).days, {});
  assert.equal(Store.save(s, { setItem() { throw new Error('full'); } }), false);
});

test('the record: only a day played on its own date counts for the streak; every finished day counts for the totals', () => {
  const s = Store.load(memory());
  const live = Store.day(s, '2027-01-02', '2027-01-02'), late = Store.day(s, '2027-01-01', '2027-01-02'), open = Store.day(s, '2027-01-03', '2027-01-03');
  Object.assign(live, { rounds: [{ r: 2 }, { r: -1 }, { skipped: true }], bots: [0.5, null, -1], done: true });
  Object.assign(late, { rounds: [{ r: -1 }, { r: -1 }, { r: -1 }], bots: [2, 2, 2], done: true });
  open.rounds = [{ r: 5 }];
  assert.deepEqual([...Store.liveDone(s)], ['2027-01-02']);
  assert.ok(live.live && !late.live);
  const t = Store.lifetime(s);
  assert.equal(t.days, 2);
  assert.equal(t.trades, 5);
  assert.equal(t.wins, 1);
  assert.equal(t.r, -2);
  assert.deepEqual([t.botW, t.botL, t.botT], [1, 1, 0]);
});
