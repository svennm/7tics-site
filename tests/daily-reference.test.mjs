// The port against the reference rules. tests/fixtures/match-reference.json.gz holds scripted rounds on made-up charts
// and, line for line, what the practice match's C++ rules (feat/runs d69ce98d) said at every step of them: the round's
// state, its result, each try as it was judged, the record, the rating, the reveal's sentences, the focus and the
// habits. Here the same steps go through match.mjs. A difference is a rule that is no longer the same rule.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import * as M from '../public/assets/play/match.mjs';
import { apply, caseLine, stateLine, endLines, same, madeUp } from './lib/reference.mjs';

const fx = JSON.parse(gunzipSync(readFileSync(new URL('./fixtures/match-reference.json.gz', import.meta.url))));

test('the reference was written down for the rules this port names', () => {
  assert.equal(fx.reference, 'feat/runs d69ce98d');
  assert.ok(fx.players.length >= 16);
});

test('every reference round plays out in the port as it did in the reference rules', () => {
  let rounds = 0, lines = 0;
  const seen = { ghosts: new Set(), faults: new Set(), outs: new Set(), steps: new Set(), moments: new Set() };
  for (const player of fx.players) {
    const entries = [];
    for (const c of player) {
      const chart = madeUp(c.seed);
      // Who races, and by which habits, is the port's own answer from the record so far.
      const best = M.habits(entries);
      const ghost = M.ghostFor(chart.pick, M.ratingOf(entries), best), habits = best ?? { takeR: 1, hold: 40, rounds: 0 };
      assert.equal(ghost, c.ghost, `${chart.id}: the ghost`);
      assert.deepEqual(habits, c.habits, `${chart.id}: the habits`);
      const r = new M.Round(chart, ghost, habits);
      const mine = [caseLine(chart.id, r)];
      for (const op of c.ops) {
        mine.push(stateLine(r, apply(r, op)));
        seen.moments.add(r.moment);
      }
      mine.push(...endLines(r, entries));
      assert.equal(mine.length, c.lines.length, `${chart.id}: as many lines`);
      mine.forEach((line, i) => {
        if (!same(line, c.lines[i])) assert.fail(`${chart.id}, line ${i}${i > 0 && i <= c.ops.length ? ` after "${c.ops[i - 1]}"` : ''}:\n  port      ${line}\n  reference ${c.lines[i]}`);
      });
      rounds += 1;
      lines += mine.length;
      seen.ghosts.add(ghost);
      for (const op of c.ops) seen.steps.add(op.split(' ')[0]);
      if (r.result) {
        seen.outs.add(r.result.out);
        for (const f of r.result.score.faults) seen.faults.add(f);
      }
    }
  }
  assert.ok(rounds >= 640 && lines >= 12000, `${rounds} rounds, ${lines} lines`);
  // The fixture is only worth its name while it reaches every rule.
  assert.deepEqual([...seen.ghosts].sort(), [...M.GHOSTS].sort());
  assert.deepEqual([...seen.faults].sort(), [...M.FAULTS].sort());
  assert.deepEqual([...seen.outs].sort(), ['comfort', 'none', 'skipped', 'stop', 'target', 'time', 'trend_break']);
  for (const s of ['aim', 'unaim', 'entry', 'entry_alone', 'stop', 'target', 'go', 'run', 'step', 'tick', 'pause', 'hold', 'add', 'out', 'why', 'takeoff', 'pass', 'toend', 'leave', 'lines']) {
    assert.ok(seen.steps.has(s), `a ${s} step`);
  }
  // Every reason a round stops by itself, the player's own marks among them.
  for (const m of ['routine', 'near_stop', 'near_target', 'at_mark', 'yours']) assert.ok(seen.moments.has(m), `a stop for "${m}"`);
});

test('a made-up chart is a chart: whole ticks, highs over lows, the same from the same number', () => {
  const a = madeUp(7), b = madeUp(7), c = madeUp(8);
  assert.deepEqual(a, b);
  assert.notDeepEqual(a.bars, c.bars);
  assert.equal(a.bars.length, 180);
  for (const [o, h, l, cl] of a.bars) {
    assert.ok(l > 0 && h >= Math.max(o, cl) && l <= Math.min(o, cl));
    for (const v of [o, h, l, cl]) assert.equal(Math.round(v * 100) / 100, v);
  }
});
