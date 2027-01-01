// store.mjs — what the daily remembers, on this device only: the days played, the round in progress, the sound switch.
// Nothing is sent anywhere. A store that cannot be read or written (private mode, a full disk) is an empty one.
const KEY = '7tics.daily.v1';

function blank() {
  return { v: 1, sound: false, seenHow: false, days: {} };
}

export function load(storage = globalThis.localStorage) {
  try {
    const s = JSON.parse(storage.getItem(KEY));
    if (s && s.v === 1 && s.days && typeof s.days === 'object') return { ...blank(), ...s };
  } catch {}
  return blank();
}

export function save(state, storage = globalThis.localStorage) {
  try {
    storage.setItem(KEY, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}

// The day's record, made when it is first opened. `live`: it was started on its own date, so it counts for the streak.
export function day(state, date, today) {
  if (!state.days[date]) state.days[date] = { live: date === today, rounds: [], bots: [], pending: null, done: false };
  return state.days[date];
}

// The dates finished on their own day.
export function liveDone(state) {
  return new Set(Object.entries(state.days).filter(([, d]) => d.done && d.live).map(([k]) => k));
}

// Every finished day's totals, for the lifetime line.
export function lifetime(state) {
  const t = { days: 0, rounds: 0, trades: 0, wins: 0, r: 0, botW: 0, botL: 0, botT: 0 };
  for (const d of Object.values(state.days)) {
    if (!d.done) continue;
    t.days += 1;
    let you = 0, bot = 0;
    d.rounds.forEach((r, i) => {
      t.rounds += 1;
      if (!r.skipped) {
        t.trades += 1;
        you += r.r;
        if (r.r > 0.0049) t.wins += 1;
      }
      bot += d.bots[i] ?? 0;
    });
    t.r += you;
    if (you > bot + 0.0049) t.botW += 1;
    else if (you < bot - 0.0049) t.botL += 1;
    else t.botT += 1;
  }
  return t;
}
