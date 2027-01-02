// hours.mjs — whether the market behind a perpetual was open at a moment. A perpetual on a share, an index fund, a metal
// or an energy contract trades day and night; what it follows does not, and a trader at a desk knows which it is. The
// rules are the practice match's (match_asset.cpp): the New York stock exchange's own hours and holidays for shares
// and index funds, and for metals and energy those of the futures in general, whose holiday hours differ by product:
// such a day is called thin. From the published rules, 2020 to 2030. Pure: no clock, no file.
const MIN = 60 * 1000, DAY = 1440 * MIN;

export const CLASSES = { stocks: 'Stocks', indexes: 'Indexes', metals: 'Metals', energy: 'Energy' };

const days = (y, m, d) => Math.floor(Date.UTC(y, m - 1, d) / DAY);
const weekday = (y, m, d) => (((days(y, m, d) + 3) % 7) + 7) % 7;             // Monday is 0
const nth = (y, m, day, n) => 1 + ((day - weekday(y, m, 1) + 7) % 7) + 7 * (n - 1);   // the n-th such weekday of a month

// The New York stock exchange that day: 0 open, 1 closes at 13:00, 2 closed.
export function nyseDay(y, m, d) {
  const wd = weekday(y, m, d);
  if (wd >= 5) return 2;
  // Easter Sunday (Butcher), Good Friday two days before.
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, e = b % 4;
  const h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
  const l = (32 + 2 * e + 2 * Math.floor(c / 4) - h - (c % 4)) % 7, k = Math.floor((a + 11 * h + 22 * l) / 451);
  const em = Math.floor((h + l - 7 * k + 114) / 31), ed = ((h + l - 7 * k + 114) % 31) + 1;
  if (days(y, m, d) === days(y, em, ed) - 2) return 2;
  // A fixed date on a Sunday is kept on Monday, on a Saturday on Friday; New Year's Saturday is not kept at all.
  const kept = (hm, hd) => m === hm && (d === hd || (d === hd + 1 && wd === 0) || (d === hd - 1 && wd === 4 && hd > 1));
  if (kept(1, 1) || kept(7, 4) || kept(12, 25) || (y >= 2022 && kept(6, 19))) return 2;
  if (m === 1 && d === nth(y, 1, 0, 3)) return 2;
  if (m === 2 && d === nth(y, 2, 0, 3)) return 2;
  if (m === 5 && wd === 0 && d > 24) return 2;
  if (m === 9 && d === nth(y, 9, 0, 1)) return 2;
  const thanks = nth(y, 11, 3, 4);
  if (m === 11 && d === thanks) return 2;
  if (y === 2025 && m === 1 && d === 9) return 2;   // the day of mourning for a former president
  if ((m === 11 && d === thanks + 1) || (m === 12 && d === 24) || (m === 7 && d === 3)) return 1;
  return 0;
}

// New York's clock against UTC, in milliseconds: summer time from the second Sunday of March, 02:00, to the first
// Sunday of November, 02:00.
export function nyOffset(t) {
  const y = new Date(t).getUTCFullYear();
  const from = Date.UTC(y, 2, nth(y, 3, 6, 2), 7), to = Date.UTC(y, 10, nth(y, 11, 6, 1), 6);
  return (t >= from && t < to ? -4 : -5) * 60 * MIN;
}

// New York's date, weekday and minute of the day.
function local(t) {
  const l = t + nyOffset(t), d = new Date(l), n = Math.floor(l / DAY);
  return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate(), wd: (((n + 3) % 7) + 7) % 7, min: Math.floor((l - n * DAY) / MIN) };
}
function next(l) {   // the exchange's day after
  const d = new Date(Date.UTC(l.y, l.m - 1, l.d) + DAY);
  return nyseDay(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
}

function stock(l, index) {
  const what = index ? 'the shares in it are' : 'its stock exchange is';
  const day = nyseDay(l.y, l.m, l.d), shut = day === 1 ? 13 * 60 : 16 * 60;
  if (l.wd >= 5) return `${what} closed for the weekend`;
  if (day === 2) return `${what} closed for a US holiday`;
  if (l.min >= 570 && l.min < shut) return '';
  if (l.min >= 240 && l.min < 570) return `${what} not open yet: thin early trading only`;
  if (l.min >= shut && l.min < shut + 240) return what + (day === 1 ? ' shut early today: thin late trading only' : ' shut: thin late trading only');
  return what + (l.wd === 4 && l.min >= shut ? ' closed for the weekend' : ' closed for the night');
}

// Sunday 18:00 to Friday 17:00 New York, with an hour's pause at 17:00.
function futures(l) {
  const open = 18 * 60;
  if (l.wd === 5 || (l.wd === 6 && l.min < open) || (l.wd === 4 && l.min >= 17 * 60)) return 'its futures market is closed for the weekend';
  const day = nyseDay(l.y, l.m, l.d);
  const feast = (l.m === 12 && l.d === 25) || (l.m === 1 && l.d === 1);
  if (feast && l.min < open) return 'its futures market is closed for a holiday';
  if (l.min >= 17 * 60 && l.min < open) return 'its futures market has its daily pause';
  if (day === 2 && l.wd < 5 && l.min < open) return 'a US holiday: thin trading';
  if (l.min >= open && l.wd < 4 && next(l) === 2) return 'the eve of a US holiday: thin trading';
  return '';
}

// What there is to say of the market behind a `cls` at `t` (milliseconds): '' when it is open, or for a coin.
export function hoursAt(cls, t) {
  if (cls === 'stocks' || cls === 'indexes') return stock(local(t), cls === 'indexes');
  if (cls === 'metals' || cls === 'energy') return futures(local(t));
  return '';
}
