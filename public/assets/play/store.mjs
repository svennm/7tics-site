// store.mjs — what the daily remembers in this browser: the rounds played, the round in progress, the sound and speed
// switches, and whose rounds they are. A guest's record stays here and nowhere else; a player with an account has
// the finished rounds kept on the server too (account.mjs). A store that cannot be read or written (private mode, a
// full disk) is an empty one. The rating is never kept: it is worked out from the rounds each time it is shown.
import { dayR, newRating, rateEntry, traded } from './match.mjs';

const KEY = '7tics.daily.v2';   // v1 was the first game, with one call a chart and no rating: its days are not read

function blank() {
  return { v: 2, sound: false, speed: 0, hints: 0, owner: null, days: {} };   // owner: the account's name, or null for a guest
}

// `storage`: the browser's own unless one is given. Where the browser keeps it from the page, even asking for it
// throws: then the game runs without a record.
export function load(storage) {
  try {
    const s = JSON.parse((storage ?? globalThis.localStorage).getItem(KEY));
    if (s && s.v === 2 && s.days && typeof s.days === 'object') return { ...blank(), ...s };
  } catch {}
  return blank();
}

export function save(state, storage) {
  try {
    (storage ?? globalThis.localStorage).setItem(KEY, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}

// The day's record, made when it is first opened. `live`: it was started on its own date, so it counts for the streak.
// `rounds`: a finished round each (match.mjs's entryOf). `pending`: the round in progress, as what was done in it.
export function day(state, date, today) {
  if (!state.days[date]) state.days[date] = { live: date === today, rounds: [], pending: null, done: false };
  return state.days[date];
}

// The dates finished on their own day.
export function liveDone(state) {
  return new Set(Object.entries(state.days).filter(([, d]) => d.done && d.live).map(([k]) => k));
}

// Every finished round in the order it was played, with the rating before and after it.
export function timeline(state) {
  const all = [];
  for (const [date, d] of Object.entries(state.days)) d.rounds.forEach((e, i) => e && all.push({ date, i, e }));
  all.sort((a, b) => (a.e.t ?? 0) - (b.e.t ?? 0) || (a.date < b.date ? -1 : a.date > b.date ? 1 : a.i - b.i));
  let m = newRating();
  for (const x of all) {
    x.before = m;
    x.after = m = rateEntry(m, x.e);
  }
  return all;
}
export const entries = (state) => timeline(state).map((x) => x.e);
export function rating(state) {
  const t = timeline(state);
  return t.length ? t[t.length - 1].after : newRating();
}

// Every finished day's totals, for the lifetime line.
export function lifetime(state) {
  const t = { days: 0, rounds: 0, trades: 0, wins: 0, clean: 0, r: 0 };
  for (const d of Object.values(state.days)) {
    if (!d.done) continue;
    t.days += 1;
    for (const e of d.rounds) {
      t.rounds += 1;
      if (!traded(e)) continue;
      t.trades += 1;
      if (e.youR > 0.0049) t.wins += 1;
      if (!e.faults.length) t.clean += 1;
    }
    t.r += dayR(d.rounds);
  }
  return t;
}
