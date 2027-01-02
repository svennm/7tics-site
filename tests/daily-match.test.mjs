import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../public/assets/play/match.mjs';

// Charts made by hand. A candle is [open, high, low, close, volume]; `flat` candles are 1 high around `px`.
const flat = (n, px = 100) => Array.from({ length: n }, () => [px, px + 0.5, px - 0.5, px, 1]);
const bar = (o, c, up = 0.5, down = 0.5) => [o, Math.max(o, c) + up, Math.min(o, c) - down, c, 1];
const path = (from, closes) => {
  const out = [];
  let last = from;
  for (const c of closes) out.push(bar(last, c)), (last = c);
  return out;
};
const deal = (play, hist = flat(96), pauses = []) => ({ hist: hist.length, bars: [...hist, ...play], pauses });
const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} is not ${b}`);
// Runs a round on to the reveal the way a player with nothing to say would.
const finish = (r) => {
  for (let i = 0; i < 500 && r.stage !== 'reveal'; i++) {
    if (r.stage === 'why') r.why('skipped');
    else if (r.stage === 'paused') r.goOn();
    else if (r.stage === 'playing' && !r.in && !r.waiting) r.toEnd();
    else r.step();
  }
  return r.result;
};

// ---- the four setups

test('a breakout: the entry is above a high that is at least five candles old, and not above one made in the last three', () => {
  const b = flat(40);
  b[20] = [100, 103, 99.5, 100, 1];
  assert.ok(M.setupHolds(b, 'long', 103.5, 'breakout'));
  assert.ok(!M.setupHolds(b, 'long', 102.9, 'breakout'));
  assert.ok(!M.setupHolds(flat(19), 'long', 200, 'breakout'), 'under 20 candles nothing holds');
  const fresh = flat(40);
  fresh[36] = [100, 103, 99.5, 100, 1];   // the high is four candles old
  assert.ok(!M.setupHolds(fresh, 'long', 103.5, 'breakout'));
  const low = flat(40);
  low[20] = [100, 100.5, 97, 100, 1];
  assert.ok(M.setupHolds(low, 'short', 96.5, 'breakout'), 'mirrored for a short');
  assert.equal(M.guessSetup(b, 'long', 103.5), 'breakout');
});

test('a sweep: one of the last five candles went under the old low and the entry is back above it', () => {
  const b = flat(40);
  b[37] = [100, 100.5, 98, 100, 1];
  assert.ok(M.setupHolds(b, 'long', 100, 'sweep'));
  assert.ok(!M.setupHolds(b, 'long', 99.4, 'sweep'), 'still under the old low');
  assert.ok(!M.setupHolds(flat(40), 'long', 100, 'sweep'));
  assert.equal(M.guessSetup(b, 'long', 100), 'sweep', 'a sweep is looked for first');
});

test('a pullback: a move of four candles or more to a new high, ended two candles ago, a quarter to seven tenths given back', () => {
  // 20 flat candles at 100, a climb to 110, then back to 106.
  const b = [...flat(20), ...path(100, [101, 102.5, 104, 105.5, 107, 108.5, 110]), ...path(110, [108.5, 107, 106])];
  const leg = 110.5 - 99.5;
  assert.ok(M.setupHolds(b, 'long', 106, 'pullback'));
  near((110.5 - 106) / leg, 0.409, 1e-3);
  assert.ok(!M.setupHolds(b, 'long', 109.5, 'pullback'), 'too little given back');
  assert.ok(!M.setupHolds(b, 'long', 101, 'pullback'), 'too much given back');
  assert.ok(!M.setupHolds(flat(40), 'long', 100, 'pullback'), 'no move, no pullback');
  assert.equal(M.setupPhrase('pullback', 'short'), 'a bounce in a move down');
});

test('a range edge: closes that went nowhere and an entry in the bottom quarter', () => {
  const b = flat(40);
  for (let i = 5; i < 35; i += 6) b[i] = [100, 104, 99.5, 100, 1], (b[i + 3] = [100, 100.5, 96, 100, 1]);
  assert.ok(M.setupHolds(b, 'long', 97, 'range_edge'));
  assert.ok(!M.setupHolds(b, 'long', 100, 'range_edge'), 'the middle is not an edge');
  assert.ok(M.setupHolds(b, 'short', 103, 'range_edge'), 'the top is the edge for a short');
  assert.ok(M.setupThere([...b, [100, 100.5, 97.5, 98, 1]]));
  assert.ok(!M.setupThere(flat(40)));
});

// ---- the judge

test('a level is a swing of the last 60 candles or the edge of the last 20, within one typical candle', () => {
  const b = flat(60);
  b[30] = [100, 100.5, 95, 100, 1];
  assert.ok(M.atLevel(b, 95.6));
  assert.ok(M.atLevel(b, 100.4), 'the high of the last 20');
  assert.ok(!M.atLevel(b, 97.5));
});

test('an add is sound only on a working trade, at a level, with the stop moved up and the risk inside the round', () => {
  const b = [...flat(56), ...path(100, [101, 102, 103, 103])];
  b[57] = [101, 103.6, 100.5, 102, 1];
  const a = { side: 'long', px: 103, first: 100, firstStop: 98, stop: 101.5, held: 0.5, avg: 100, qty: 0.5, risk: 1 };
  const ok = M.judgeAdd(b, a);
  assert.deepEqual(ok, { working: true, level: true, ownStop: true, inRisk: true, room: true });
  assert.ok(M.addSound(ok));
  const lazy = M.judgeAdd(b, { ...a, stop: 98 });
  assert.ok(!lazy.ownStop && !lazy.inRisk);
  assert.equal(M.addWhy(lazy), 'it put more at risk than the round allows');
  const losing = M.judgeAdd(b, { ...a, px: 99.5 });
  assert.ok(!losing.working);
  assert.equal(M.addWhy(losing), 'the trade was not working yet');
  assert.ok(!M.judgeAdd(b, { ...a, px: 103.6, first: 100, firstStop: 98.2, stop: 102.5 }).room, 'the 2R line is close');
});

test('a way out holds only when the chart shows it', () => {
  const ask = { side: 'long', first: 100, firstStop: 98, heldBars: 10, leftBars: 40 };
  const b = flat(70);
  assert.ok(M.exitHolds(b, 'target', { ...ask, px: 103.7 }), '1.85R is at the 2R target');
  assert.ok(!M.exitHolds(b, 'target', { ...ask, px: 101 }));
  const top = flat(70);
  top[40] = [100, 102.6, 99.5, 100, 1];   // an old high before the entry
  assert.ok(M.exitHolds(top, 'target', { ...ask, px: 102.2 }), 'the last high before the entry, worth 1R or more');
  assert.ok(!M.exitHolds(flat(70), 'trend_break', { ...ask, px: 100 }));
  const broke = flat(70);
  broke[69] = [100, 100.5, 97, 97.5, 1];
  assert.ok(M.exitHolds(broke, 'trend_break', { ...ask, px: 97.5 }), 'a close under the eight candles before it');
  assert.ok(!M.exitHolds(b, 'time', { ...ask, px: 100.2 }), 'ten candles in is early');
  assert.ok(M.exitHolds(b, 'time', { ...ask, px: 100.2, heldBars: 25 }), 'halfway and going nowhere');
  assert.ok(!M.exitHolds(b, 'time', { ...ask, px: 101.5, heldBars: 25 }));
  assert.ok(M.exitHolds(b, 'time', { ...ask, px: 101.5, leftBars: 6 }));
  assert.ok(M.exitHolds(b, 'comfort', { ...ask, px: 100 }) && M.exitHolds(b, 'skipped', { ...ask, px: 100 }), 'never checked');
  assert.ok(M.exitPaid({ ...ask, px: 103.7 }, null));
  assert.ok(M.exitPaid({ ...ask, px: 101.4 }, 101.5), "most of the way to the player's own target");
  assert.ok(!M.exitPaid({ ...ask, px: 101.4 }, null));
});

const clean = { side: 'long', stopBars: 2, reads: 1, peakRisk: 1, firstR: 0, allR: 0, out: 'stop', outHolds: true, adds: [], widened: false, doubled: false, paid: false, wrongSetup: false };

test('the score is three quarters how it was decided: a clean loss beats a lucky win with a broken rule', () => {
  const lost = M.score([{ ...clean, firstR: -1, allR: -1 }], -1);
  assert.deepEqual(lost.faults, []);
  near(lost.process, 1);
  near(lost.outcome, 0.8 * 0.25 + 0.2 * 0.5);
  near(lost.score, 0.75 + 0.25 * 0.3);
  const lucky = M.score([{ ...clean, firstR: 3, allR: 6, out: 'target', paid: true, doubled: true, adds: [{ working: false, level: true, ownStop: true, inRisk: true, room: true }] }], 0);
  assert.deepEqual(lucky.faults, ['doubled_down']);
  near(lucky.process, 0.3);
  assert.ok(lucky.score < lost.score, `${lucky.score} against ${lost.score}`);
  assert.ok(lost.score > 0.5, 'a clean loss lifts a rating at 1200');
  assert.ok(lucky.score < 0.5, 'a lucky win with a broken rule does not');
});

test('the score names each fault, the costliest first', () => {
  const s = M.score([{ ...clean, stopBars: 0.4, reads: 0, wrongSetup: true, out: 'comfort', widened: true, peakRisk: 1.6 }], 0);
  assert.deepEqual(s.faults, ['over_risk', 'widened_stop', 'no_reason', 'stop_too_tight', 'against_chart', 'wrong_setup']);
  assert.ok(s.process <= 0.3);
  assert.deepEqual(M.score([{ ...clean, stopBars: 9 }], 0).faults, ['stop_too_wide']);
  assert.deepEqual(M.score([{ ...clean, out: 'target', outHolds: false }], 0).faults, ['no_reason'], 'a reason the chart did not show');
  assert.deepEqual(M.score([{ ...clean, out: 'comfort', paid: true }], 0).faults, [], 'out at a target is out at a target, whatever was said');
  assert.deepEqual(M.score([clean, clean, clean], 0).faults, ['too_many_tries']);
  assert.deepEqual(M.score([clean, { ...clean, side: 'short' }, clean], 0).faults, []);
  assert.equal(M.score([], 0).score, 0);
  for (const f of M.FAULTS) assert.ok(M.faultWords(f) && M.faultFix(f), f);
});

test("what an add off plan won is not counted; what it lost is", () => {
  const off = [{ working: true, level: false, ownStop: true, inRisk: true, room: true }];
  const won = M.score([{ ...clean, firstR: 1, allR: 3, adds: off }], 0), plain = M.score([{ ...clean, firstR: 1, allR: 1 }], 0);
  near(won.outcome, plain.outcome);
  const lost = M.score([{ ...clean, firstR: 1, allR: -0.5, adds: off }], 0);
  assert.ok(lost.outcome < plain.outcome);
  assert.deepEqual(won.faults, ['add_off_plan']);
});

// ---- the pace

test('the round runs slowly near a line of the player and quickly far from all of them', () => {
  assert.equal(M.paceOf(0.2), M.PACE_SLOW);
  assert.equal(M.paceOf(1), M.PACE_SLOW);
  assert.equal(M.paceOf(4), M.PACE_FAST);
  assert.equal(M.paceOf(Infinity), M.PACE_FAST);
  near(M.paceOf(2.5), (M.PACE_SLOW + M.PACE_FAST) / 2);
});

// ---- a round

test('a long that is stopped costs 1R; the ghost with the same entry and stop loses the same', () => {
  const r = new M.Round(deal([bar(100, 100.4), bar(100.4, 99), [99, 99.2, 97, 97.5, 1], ...flat(20, 97.5)]));
  assert.equal(r.stage, 'choose');
  assert.ok(r.aim('long'));
  assert.ok(r.stop < 100 && 100 - r.stop >= 1.5 - 1e-9, 'the stop starts 1.5 typical candles away or more');
  assert.ok(r.setStop(98));
  assert.ok(!r.setStop(100.5), 'not on the wrong side');
  assert.ok(r.go(['breakout']));
  assert.ok(r.in && r.stage === 'playing');
  near(r.openRisk(), 1);
  r.step();
  near(r.markR(r.lastPx), 0.2);
  r.step();
  r.step();
  assert.ok(!r.in, 'the stop was hit');
  const o = finish(r);
  near(o.youR, -1);
  near(o.ghostR, -1);
  assert.equal(o.out, 'stop');
  assert.deepEqual(o.score.faults, ['wrong_setup'], 'a flat chart holds no breakout');
  assert.equal(r.tries[0].named, 'breakout');
});

test('a target takes the trade out by itself at the target, and that is a way out that paid', () => {
  const r = new M.Round(deal([bar(100, 101), bar(101, 103), [103, 105, 102.5, 104.5, 1], ...flat(10, 104.5)]));
  r.aim('long');
  r.setStop(98);
  assert.ok(r.setTarget(104));
  assert.ok(!r.setTarget(99), 'not on the losing side');
  r.go([]);
  const o = finish(r);
  near(o.youR, 2);
  assert.equal(o.out, 'target');
  assert.deepEqual(o.score.faults, []);
  assert.ok(o.frozen, 'the comparison with the ghost ends where the plan ended');
});

test('a gap through the stop costs more than 1R', () => {
  const r = new M.Round(deal([[95, 96, 94, 95, 1], ...flat(5, 95)]));
  r.aim('long');
  r.setStop(98);
  r.go([]);
  near(finish(r).youR, -2.5);
});

test('a stop inside the noise still risks a whole typical candle, and is marked', () => {
  const r = new M.Round(deal([[100, 100.2, 99.6, 100, 1], ...flat(5)]));
  r.aim('long');
  r.setStop(99.8);
  r.go([]);
  near(r.oneR, 1);
  const o = finish(r);
  near(o.youR, -0.2);
  assert.ok(o.score.faults.includes('stop_too_tight'));
});

test('an entry away from the price waits for it: in when the price comes, at the open when it jumps over', () => {
  const r = new M.Round(deal([bar(100, 100.2), [100.2, 100.4, 98.8, 99.2, 1], ...flat(30, 99.2)]));
  r.aim('long');
  r.setStop(98);
  assert.ok(r.setEntry(99));
  near(r.stop, 97);
  r.go([]);
  assert.ok(r.waiting && !r.in);
  r.step();
  assert.ok(r.waiting);
  r.step();
  assert.ok(r.in && !r.waiting);
  near(r.entry, 99);
  const gap = new M.Round(deal([[98, 98.5, 97.6, 98.2, 1], ...flat(30, 98.2)]));
  gap.aim('long');
  gap.setStop(98);
  gap.setEntry(99);
  gap.go([]);
  gap.step();
  near(gap.entry, 98, 1e-9);
  const close = new M.Round(deal(flat(30)));
  close.aim('long');
  close.setEntry(100.2);
  assert.equal(close.entryAt, null, 'a quarter of a candle from the price is now, not a wait');
});

test('an order the price never comes to is no trade: not judged, not rated', () => {
  const r = new M.Round(deal(flat(60)));
  r.aim('long');
  r.setStop(97);
  r.setEntry(98);
  r.go([]);
  for (let i = 0; i < M.WAIT; i++) r.step();
  assert.equal(r.stage, 'reveal');
  assert.ok(r.result.unfilled && r.result.passed);
  const e = M.entryOf(r);
  assert.ok(!M.rated(e));
  assert.deepEqual(M.rateEntry(M.newRating(), e), M.newRating());
  assert.equal(M.mattered(r), 'The price never came to your entry. Nothing lost, nothing to judge.');
  const off = new M.Round(deal(flat(60)));
  off.aim('short');
  off.setEntry(102);
  off.go([]);
  assert.ok(off.takeOff());
  assert.ok(off.result.unfilled);
});

test('a pass: right with nothing there, a small step with a setup on the chart', () => {
  const r = new M.Round(deal(flat(20)));
  assert.ok(r.pass());
  assert.equal(M.mattered(r), 'You passed, and there was nothing to take. Right.');
  assert.deepEqual(M.rateEntry(M.newRating(), M.entryOf(r)), M.newRating());
  const hist = flat(96);
  hist[93] = [100, 100.5, 98, 100, 1];   // a sweep of the low
  const s = new M.Round(deal(flat(20), hist));
  s.pass();
  assert.ok(s.result.setupThere);
  assert.equal(M.rateEntry(M.newRating(), M.entryOf(s)).r, 1198);
  assert.equal(M.rateEntry(M.newRating(), M.entryOf(s)).rounds, 0);
  assert.ok(!s.pass(), 'only before the first try');
});

test('an add while the trade is losing is doubling down, and puts more at risk than the round allows', () => {
  const r = new M.Round(deal([bar(100, 99.2), ...flat(20, 99.2)]));
  r.aim('long');
  r.setStop(98);
  r.go([]);
  r.step();
  near(r.riskWithAdd(), 0.5 * (100 - 98) + 0.5 * (99.2 - 98));
  assert.ok(r.add());
  near(r.openRisk(), 1.6);
  r.out();
  assert.equal(r.stage, 'why');
  assert.ok(!r.add() && !r.step());
  r.why('comfort');
  const o = finish(r);
  assert.deepEqual(o.score.faults, ['doubled_down', 'over_risk', 'no_reason']);
  assert.equal(o.offAdds, 1);
  near(o.youR, -0.4);   // the add was made at the price it left at
  near(o.firstR, -0.4);
  assert.ok(o.score.process <= 0.3);
  assert.ok(M.mattered(r).startsWith('What mattered most: doubling down'));
});

test('an add on a working trade at a level, with the stop moved up behind it, is sound', () => {
  const hist = flat(96);
  hist[80] = [100, 103.2, 99.5, 100, 1];   // an old high at 103.2: the level the add is made at
  const r = new M.Round(deal([bar(100, 101.5), bar(101.5, 103), ...flat(12, 103), bar(103, 106), ...flat(5, 106)], hist));
  r.aim('long');
  r.setStop(98);
  r.go([]);
  r.step();
  r.step();
  assert.ok(r.setStop(101.8));
  assert.ok(r.add());
  const a = r.tries[0].adds[0];
  assert.deepEqual(a, { working: true, level: true, ownStop: true, inRisk: true, room: true });
  const o = finish(r);
  assert.equal(o.soundAdds, 1);
  assert.deepEqual(o.score.faults, []);
  assert.ok(M.mattered(r).startsWith('What mattered most: a sound add.'));
});

test('a stop moved further away while losing is marked; one moved closer is not', () => {
  const r = new M.Round(deal([bar(100, 99.4), ...flat(20, 99.4)]));
  r.aim('long');
  r.setStop(98);
  r.go([]);
  r.step();
  assert.ok(r.setStop(98.4));
  assert.ok(!r.tries[0].widened);
  assert.ok(r.setStop(97));
  assert.ok(r.tries[0].widened);
  assert.ok(r.tries[0].peakRisk > 1.02);
  r.out();
  r.why('comfort');
  assert.deepEqual(finish(r).score.faults, ['over_risk', 'widened_stop', 'no_reason']);
});

test('getting out by hand asks why, and the answer is checked against the chart', () => {
  const play = [bar(100, 101), bar(101, 102.5), bar(102.5, 103.8), ...flat(40, 103.8)];
  const said = (e) => {
    const r = new M.Round(deal(play));
    r.aim('long');
    r.setStop(98);
    r.go([]);
    r.step(), r.step(), r.step();
    assert.ok(r.out());
    assert.ok(!r.why('nonsense'));
    assert.ok(r.why(e));
    return { r, o: finish(r) };
  };
  const target = said('target');
  near(target.o.youR, 1.9);
  assert.deepEqual(target.o.score.faults, []);
  assert.ok(target.o.frozen);
  assert.equal(M.after(target.r), 'What the price did after your exit does not count.');
  assert.deepEqual(said('comfort').o.score.faults, [], 'out at 1.9R is out at a target, whatever it is called');
  const early = new M.Round(deal([bar(100, 100.6), ...flat(40, 100.6)]));
  early.aim('long');
  early.setStop(98);
  early.go([]);
  early.step();
  early.out();
  early.why('time');
  const o = finish(early);
  assert.deepEqual(o.score.faults, ['no_reason']);
  assert.equal(M.mattered(early), 'What mattered most: you said it took too long, and it was still early.');
  assert.ok(!o.frozen);
});

test('the ghosts: no add and out at the stop or the end; the patient one out at 2R; the best self by the player\'s habits', () => {
  const play = [bar(100, 102), bar(102, 104.5), bar(104.5, 103), ...flat(10, 103)];
  const run = (ghost, habits) => {
    const r = new M.Round(deal(play), ghost, habits);
    r.aim('long');
    r.setStop(98);
    r.go([]);
    r.step();
    r.out();
    r.why('comfort');
    return finish(r);
  };
  near(run('no_add').ghostR, 1.5);
  near(run('patient').ghostR, 2);
  near(run('best', { takeR: 1, hold: 40, rounds: 6 }).ghostR, 1);
  near(run('best', { takeR: 4, hold: 5, rounds: 6 }).ghostR, 1.5, 1e-9);
  assert.equal(M.ghostFor(5, M.newRating(), null), 'no_add');
  assert.equal(M.ghostFor(5, { r: 1200, rd: 100, rounds: 6 }, null), 'patient');
  assert.equal(M.ghostFor(5, { r: 1200, rd: 100, rounds: 30 }, { takeR: 1, hold: 20, rounds: 9 }), 'best');
  assert.equal(M.ghostRule('best', { takeR: 1.5, hold: 30, rounds: 7 }), 'Your entry and stop; out at 1.5R, the stop, or after 30 candles, as your 7 clean rounds did.');
});

test('the round stops and asks at its pauses, and when the price comes close to the stop', () => {
  const r = new M.Round(deal(flat(40), flat(96), [5, 9, 20]));
  r.aim('long');
  r.setStop(97);
  r.go([]);
  for (let i = 0; i < 4; i++) r.step();
  assert.equal(r.stage, 'playing');
  r.step();
  assert.equal(r.stage, 'paused');
  assert.equal(r.moment, 'routine');
  assert.ok(!r.step() && r.played === 5, 'nothing moves while it asks');
  assert.ok(r.goOn());
  const n = new M.Round(deal([...flat(5), bar(100, 98.6), ...flat(10, 98.6)]));
  n.aim('long');
  n.setStop(98);
  n.go([]);
  for (let i = 0; i < 6; i++) n.step();
  assert.equal(n.stage, 'paused');
  assert.equal(n.moment, 'near_stop');
  assert.equal(M.prompt(n).detail, 'The price is close to your stop. Hold, get out, or move the stop.');
  assert.ok(n.out());
});

test('time: a candle a third of a second at speed 1 in a trade, five times as fast out of one, slower near a line by itself', () => {
  const r = new M.Round(deal(flat(60)));
  r.aim('long');
  r.setStop(96);
  assert.equal(r.tick(1, 1), 0, 'nothing runs while a plan is aimed');
  r.go([]);
  assert.equal(r.tick(1, 1), 3);
  assert.equal(r.tick(0.1, 1), 0);
  assert.equal(r.tick(5, 1), 3, 'a long frame counts as one second');
  near(r.pace(), M.PACE_FAST);
  r.setStop(99.2);
  near(r.pace(), M.PACE_SLOW);
  r.out();
  r.why('comfort');
  assert.equal(r.tick(1, 1), 15);
  assert.ok(r.canAim(), 'out with time left: another try is allowed');
  for (let i = 0; i < 40; i++) r.step();
  assert.ok(!r.canAim(), 'under 12 candles left: no new try');
});

test('when the candles run out a trade still on ends at the last close, on time', () => {
  const r = new M.Round(deal([bar(100, 100.5), bar(100.5, 101)]));
  r.aim('short');
  r.setStop(102);
  r.go([]);
  r.step(), r.step();
  assert.equal(r.stage, 'reveal');
  near(r.result.youR, -0.5);
  assert.equal(r.result.out, 'time');
  assert.deepEqual(r.result.score.faults, []);
});

test('leaving: before choosing the round does not count; in a trade it is settled at the last price without a reason', () => {
  const a = new M.Round(deal(flat(20)));
  a.leave();
  assert.ok(a.result.left && a.result.passed);
  assert.ok(!M.rated(M.entryOf(a)));
  const b = new M.Round(deal([bar(100, 100.5), ...flat(20, 100.5)]));
  b.aim('long');
  b.setStop(98);
  b.go([]);
  b.step();
  b.leave();
  near(b.result.youR, 0.25);
  assert.ok(b.result.score.faults.includes('no_reason'));
  assert.ok(M.rated(M.entryOf(b)));
});

test('a round comes back from the record of what was done in it', () => {
  const d = deal([bar(100, 101), bar(101, 102.5), bar(102.5, 103.8), ...flat(40, 103.8)], flat(96), [4, 9, 20]);
  const log = [[0, 'go', { side: 'long', stop: 98, target: null, entry: null, why: ['pullback'] }], [3, 'stop', 100.5], [4, 'hold'], [4, 'out'], [4, 'why', 'target']];
  const r = M.replay(d, 'patient', undefined, log, 10);
  assert.ok(r);
  assert.equal(r.played, 10);
  assert.ok(!r.in && r.stage === 'playing');
  near(r.markR(r.lastPx), 1.9);
  const again = M.replay(d, 'patient', undefined, log, 10);
  assert.deepEqual(again.tries, r.tries);
  assert.equal(M.replay(d, 'patient', undefined, [[0, 'add']]), null, 'a record of another round');
  const half = M.replay(d, 'patient', undefined, log.slice(0, 1), 1);
  assert.ok(half.in && half.played === 1);
});

// ---- what the player marked

test('a mark: a level is its price, a trend line runs on along its slope, a box on to the right, and neither before it begins', () => {
  near(M.lineGap({ kind: 'level', t1: 0, t2: 0, p1: 100, p2: 100 }, 50, 103), 3);
  const trend = { kind: 'trend', t1: 10, t2: 20, p1: 100, p2: 110 };
  near(M.lineGap(trend, 15, 105), 0);
  near(M.lineGap(trend, 30, 118), 2);   // past its end: still on the slope
  assert.equal(M.lineGap(trend, 9, 100), Infinity);
  assert.equal(M.lineGap({ ...trend, t2: 10 }, 12, 100), Infinity);   // upright: no price for a time
  near(M.lineGap({ ...trend, t1: 20, t2: 10, p1: 110, p2: 100 }, 30, 118), 2);   // drawn from right to left: the same line
  const box = { kind: 'box', t1: 10, t2: 20, p1: 104, p2: 100 };
  near(M.lineGap(box, 40, 102), 0);
  near(M.lineGap(box, 40, 106.5), 2.5);
  near(M.lineGap(box, 40, 99), 1);
  assert.equal(M.lineGap(box, 9, 102), Infinity);
});

test('in a trade the round slows near a mark and stops to ask when the price gets there, once', () => {
  // A candle is 1 high. Long at 100 with the stop far away; the price walks up to a level at 106.
  const d = deal([...path(100, [100.5, 101, 102, 103, 104, 105, 105.6, 105.9, 106.3, 107, 108]), ...flat(30, 108)]);
  const r = new M.Round(d);
  assert.ok(M.act(r, 'lines', [[0, 96, 96, 106, 106]]));
  assert.ok(M.act(r, 'go', { side: 'long', stop: 90, target: null, entry: null, why: [] }));
  near(r.pace(), M.PACE_FAST);   // six candles away
  const paces = [];
  while (r.stage === 'playing' && r.played < 12) r.step(), paces.push(r.pace());
  assert.equal(r.stage, 'paused');
  assert.equal(r.moment, 'at_mark');
  assert.equal(M.prompt(r).detail, 'The price is at your mark. Hold, get out, or move the stop.');
  assert.equal(r.played, 7, 'when the close is within 0.8 of a candle of it');
  near(paces[paces.length - 1], M.PACE_SLOW);
  assert.ok(paces[3] < paces[0] && paces[5] < paces[3], `slower as it comes nearer: ${paces.map((x) => x.toFixed(2))}`);
  r.goOn();
  while (r.stage === 'playing' && r.played < 12) r.step();
  assert.equal(r.stage, 'playing', 'it does not ask again while the price stays there');
  // Without the mark the same round runs through.
  const plain = new M.Round(d);
  M.act(plain, 'go', { side: 'long', stop: 90, target: null, entry: null, why: [] });
  while (plain.stage === 'playing' && plain.played < 12) plain.step();
  assert.equal(plain.stage, 'playing');
});

test('the marks are part of the record of a round: it comes back with them, and only well-formed ones are taken', () => {
  const d = deal([...path(100, [100.5, 101, 102, 103, 104, 105, 105.6, 105.9, 106.3, 107, 108]), ...flat(30, 108)]);
  const log = [[0, 'lines', [[0, 96, 96, 106, 106], [1, 90, 100, 99, 101]]], [0, 'go', { side: 'long', stop: 90, target: null, entry: null, why: [] }], [7, 'hold'], [8, 'lines', []]];
  const r = M.replay(d, 'no_add', undefined, log.slice(0, 2), 7);   // up to the question the mark asks
  assert.ok(r && r.stage === 'paused' && r.moment === 'at_mark' && r.lines.length === 2);
  assert.deepEqual(r.lines[1], { kind: 'trend', t1: 90, t2: 100, p1: 99, p2: 101 });
  const on = M.replay(d, 'no_add', undefined, log, 9);   // held, and the chart cleaned a candle later
  assert.ok(on && on.in && on.played === 9 && on.lines.length === 0);
  const fresh = new M.Round(d);
  for (const bad of [null, [[3, 0, 0, 1, 1]], [[0, 0, 0, 1]], [[0, 0, 0, NaN, 1]], Array.from({ length: M.MOST_LINES + 1 }, () => [0, 0, 0, 1, 1])]) {
    assert.equal(M.act(fresh, 'lines', bad), false);
  }
  assert.equal(fresh.lines.length, 0);
});

// ---- the rating

test("the rating is Glicko's step against 1200: half a point holds it, and it is never sure", () => {
  let m = M.newRating();
  assert.ok(M.provisional(m));
  near(M.rate(m, 0.5).r, 1200);
  assert.ok(M.rate(m, 0.5).rd < m.rd);
  assert.ok(M.rate(m, 0.9).r > 1200 && M.rate(m, 0.1).r < 1200);
  assert.equal(M.rate(m, NaN).rounds, 0);
  for (let i = 0; i < 400; i++) m = M.rate(m, 0.7);
  assert.ok(Math.abs(m.r - (1200 + 400 * Math.log10(0.7 / 0.3))) < 3, `${m.r}`);
  assert.equal(m.rd, M.MIN_RD);
  assert.ok(!M.provisional(m));
  assert.equal(M.ratePass(m, false), m);
  assert.equal(M.ratePass(m, true).r, m.r - M.PASS_STEP);
  assert.equal(M.ratePass({ ...m, r: 1100 }, true).r, 1100, 'a pass never takes it below 1150');
  assert.equal(M.ratingText(M.newRating()), '1200 give or take 500, provisional (0 of 50 rounds)');
  assert.equal(M.ratingText({ r: 1240.4, rd: 90, rounds: 60 }), '1240 give or take 180');
});

test('a provisional rating moves by at most 40 a round, and is always worked out again from the rounds', () => {
  const e = (score, more = {}) => ({ passed: false, unfilled: false, left: false, setupThere: false, score, faults: [], ...more });
  const one = M.rateEntry(M.newRating(), e(1));
  assert.equal(one.r, 1240);
  assert.equal(M.rateEntry(M.newRating(), e(0)).r, 1160);
  const all = [e(0.8), e(0.4), e(0, { passed: true, setupThere: true }), e(0, { unfilled: true, passed: true }), e(0.9)];
  const m = M.ratingOf(all);
  assert.equal(m.rounds, 3);
  assert.deepEqual(M.ratingOf(all), m);
  assert.deepEqual(M.ratingOf([]), M.newRating());
});

test('the one thing to take along is the fault seen most in the last rounds with a trade', () => {
  const e = (faults, passed = false) => ({ passed, faults });
  assert.equal(M.focus([]).text, 'mark where you are wrong before you get in');
  assert.equal(M.focus([e(['no_reason'])]).fault, null, 'once is not a habit');
  const f = M.focus([e(['no_reason']), e([], true), e(['widened_stop', 'no_reason']), e(['widened_stop']), e(['widened_stop'])]);
  assert.equal(f.fault, 'widened_stop');
  assert.equal(f.text, 'leave the stop where you put it, or move it closer');
  assert.equal(f.why, '3 of your last 4 rounds: moving the stop further away.');
});

test('the best-self ghost needs 20 rounds with a trade and 5 clean ones', () => {
  const e = (firstR, held, more = {}) => ({ passed: false, faults: [], left: false, out: 'target', firstR, held, ...more });
  assert.equal(M.habits(Array.from({ length: 19 }, () => e(1, 10))), null);
  const many = [...Array.from({ length: 16 }, () => e(-1, 8, { out: 'stop', faults: ['no_reason'] })), e(1.2, 10), e(1.6, 20), e(2.4, 30), e(-1, 6, { out: 'stop' }), e(0.8, 12)];
  const h = M.habits(many);
  assert.deepEqual(h, { takeR: 1.6, hold: 20, rounds: 5 });
});

// ---- what the reveal says

test('the reveal: the race, what mattered, and why the rating moved', () => {
  const r = new M.Round(deal([bar(100, 100.4), [100.4, 100.6, 97, 97.5, 1], ...flat(20, 97.5)]));
  r.aim('long');
  r.setStop(98);
  r.go([]);
  finish(r);
  assert.equal(M.race(r), 'You −1.00R, the no-add ghost −1.00R');
  assert.equal(M.mattered(r), 'What mattered most: you let the stop do its work. It cost what you had planned.');
  assert.equal(M.well(r), '');
  const before = M.newRating(), now = M.rateEntry(before, M.entryOf(r));
  assert.ok(now.r > before.r, 'a clean loss lifts the rating');
  assert.match(M.ratingLine(r, before, now), /^Rating 1200 to 12\d\d \(\+\d+\): every rule kept\.$/);
  const p = new M.Round(deal(flat(20)));
  p.pass();
  assert.equal(M.race(p), 'You passed');
  assert.equal(M.ratingLine(p, before, before), 'Rating stays at 1200: a pass with nothing there changes nothing.');
  assert.equal(M.fmtR(0.004), '0.00R');
  assert.equal(M.fmtR(12.4), '+12R');
});

test('a named reason is checked against the candles of the trade', () => {
  const hist = flat(96);
  hist[70] = [100, 103, 99.5, 100, 1];
  hist[95] = bar(100, 103.5);
  const held = new M.Round(deal([bar(103.5, 104.5), bar(104.5, 106), ...flat(20, 106)], hist));
  held.aim('long');
  held.setStop(101.5);
  held.go(['breakout']);
  finish(held);
  const said = M.reasonSaid(held);
  assert.equal(said[0].mark, 'held');
  assert.deepEqual(M.reasonLines(said, held.result.youR), ['Breakout: held. No candle closed back inside the range.']);
  assert.deepEqual(held.result.score.faults, []);
  const failed = new M.Round(deal([bar(103.5, 102.4), [102.4, 102.6, 101, 101.2, 1], ...flat(20, 101.2)], hist));
  failed.aim('long');
  failed.setStop(101.5);
  failed.go(['breakout']);
  finish(failed);
  assert.deepEqual(M.reasonLines(M.reasonSaid(failed), failed.result.youR), ['Breakout: did not hold. The price closed back inside the range after 1 candle.']);
  const none = new M.Round(deal(flat(20)));
  none.aim('long');
  none.go(['range_edge']);
  finish(none);
  assert.equal(M.reasonSaid(none)[0].fact, 'The chart did not meet its definition at the entry.');
});

test('the line over the buttons says what the round asks now', () => {
  const r = new M.Round(deal([bar(100, 100.5), ...flat(40, 100.5)]));
  assert.equal(M.prompt(r).title, 'Long, short, or stay out?');
  r.aim('short');
  assert.equal(M.prompt(r).title, 'Why short?');
  r.setStop(102);
  r.setEntry(101.5);
  r.go([]);
  assert.equal(M.prompt(r).title, 'Waiting to go short');
  r.takeOff();
  const t = new M.Round(deal([bar(100, 100.5), ...flat(40, 100.5)]));
  t.aim('long');
  t.setStop(98);
  t.go([]);
  t.step();
  assert.deepEqual(M.prompt(t), { title: 'You are long', detail: 'At risk 1.0 of 1. With an add: 2.3.' });
  t.out();
  assert.equal(M.prompt(t).title, 'Why out?');
  t.why('comfort');
  assert.deepEqual(M.prompt(t), { title: 'You are out', detail: 'Try again, or go straight to the result.' });
});

test('what mattered speaks of the try that earned the fault, not of the round\'s last exit', () => {
  const score = { faults: ['no_reason'] };
  const one = (out, outHolds = true, paid = false) => ({ out, outHolds, paid, adds: [] });
  const round = (tries) => ({ tries, result: { passed: false, left: false, unfilled: false, youR: -0.8, firstR: -0.8, soundAdds: 0, out: tries[tries.length - 1].out, score } });
  // Left for comfort, tried again, stopped out: nobody said they left at the stop.
  assert.equal(M.mattered(round([one('comfort'), one('stop')])), 'What mattered most: getting out with nothing on the chart for it.');
  // Said the trend broke when it had not, then stopped out on a second try.
  assert.equal(M.mattered(round([one('trend_break', false), one('stop')])), 'What mattered most: you said you left on a broken trend, and the chart did not show it.');
  assert.equal(M.mattered(round([one('time', false)])), 'What mattered most: you said it took too long, and it was still early.');
  assert.equal(M.mattered(round([one('skipped')])), 'What mattered most: getting out with nothing on the chart for it.');
});
