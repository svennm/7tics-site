// The 400 rounds of the reference fixture, played through the port: real finished rounds of every kind, for tests that
// need a record. played() → [[entry, …] per player], each entry as match.mjs's entryOf gives it, stamped in order.
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import * as M from '../../public/assets/play/match.mjs';
import { apply, madeUp } from './reference.mjs';

let kept = null;
export function played() {
  if (kept) return kept;
  const fx = JSON.parse(gunzipSync(readFileSync(new URL('../fixtures/match-reference.json.gz', import.meta.url))));
  let t = 1_800_000_000_000;
  kept = fx.players.map((player) => {
    const entries = [];
    for (const c of player) {
      const chart = madeUp(c.seed);
      const r = new M.Round(chart, c.ghost, c.habits);
      for (const op of c.ops) apply(r, op);
      const e = M.entryOf(r, (t += 61_000));
      if (e) entries.push(e);
    }
    return entries;
  });
  return kept;
}
// A store's days from a run of entries: three a day from `from`, every day opened on its own date.
export function daysOf(entries, from = '2027-01-01') {
  const days = {};
  const d = new Date(`${from}T00:00:00Z`);
  for (let i = 0; i < entries.length; i += 3) {
    const rounds = entries.slice(i, i + 3);
    days[d.toISOString().slice(0, 10)] = { live: true, rounds, pending: null, done: rounds.length === 3 };
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return days;
}
