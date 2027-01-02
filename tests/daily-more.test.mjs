// What is known beside a round's chart: the hours of the market behind it, funding, positions and options as the
// practice match keeps them (tools/daily/lib/background.mjs, hours.mjs, history.mjs), and the page's sentences
// (public/assets/play/more.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nyseDay, nyOffset, hoursAt } from '../tools/daily/lib/hours.mjs';
import { background, funding, crowdUsual, crowdAt, dvol, moment, WEEKS } from '../tools/daily/lib/background.mjs';
import { parseFunding, parseMetrics, History } from '../tools/daily/lib/history.mjs';
import * as More from '../public/assets/play/more.mjs';

const MIN = 60000, HOUR = 60 * MIN, DAY = 24 * HOUR;
const utc = (y, m, d, h = 0, min = 0) => Date.UTC(y, m - 1, d, h, min);

test('the New York stock exchange keeps its holidays and its short days', () => {
  assert.equal(nyseDay(2024, 12, 25), 2);
  assert.equal(nyseDay(2024, 3, 29), 2, 'Good Friday');
  assert.equal(nyseDay(2024, 11, 28), 2, 'Thanksgiving');
  assert.equal(nyseDay(2024, 11, 29), 1, 'the day after closes at 13:00');
  assert.equal(nyseDay(2024, 7, 3), 1);
  assert.equal(nyseDay(2026, 7, 3), 2, 'July 4 on a Saturday is kept on Friday');
  assert.equal(nyseDay(2022, 6, 20), 2, 'Juneteenth on a Sunday is kept on Monday');
  assert.equal(nyseDay(2021, 6, 18), 0, 'not yet a holiday of the exchange in 2021');
  assert.equal(nyseDay(2025, 1, 9), 2);
  assert.equal(nyseDay(2022, 1, 17), 2, 'the third Monday of January');
  assert.equal(nyseDay(2024, 3, 5), 0);
  assert.equal(nyseDay(2024, 3, 9), 2, 'a Saturday');
});

test('New York changes its clock on the second Sunday of March and the first of November', () => {
  assert.equal(nyOffset(utc(2024, 3, 10, 6, 59)), -5 * HOUR);
  assert.equal(nyOffset(utc(2024, 3, 10, 7)), -4 * HOUR);
  assert.equal(nyOffset(utc(2024, 11, 3, 5, 59)), -4 * HOUR);
  assert.equal(nyOffset(utc(2024, 11, 3, 6)), -5 * HOUR);
});

test('a share says when its exchange is shut, and only then', () => {
  assert.equal(hoursAt('stocks', utc(2024, 3, 5, 15)), '', 'Tuesday 10:00 in New York');
  assert.equal(hoursAt('stocks', utc(2024, 3, 5, 13)), 'its stock exchange is not open yet: thin early trading only');
  assert.equal(hoursAt('stocks', utc(2024, 3, 5, 22)), 'its stock exchange is shut: thin late trading only');
  assert.equal(hoursAt('stocks', utc(2024, 3, 6, 3)), 'its stock exchange is closed for the night');
  assert.equal(hoursAt('stocks', utc(2024, 3, 9, 15)), 'its stock exchange is closed for the weekend');
  assert.equal(hoursAt('stocks', utc(2024, 3, 9, 2)), 'its stock exchange is closed for the weekend', 'Friday night');
  assert.equal(hoursAt('indexes', utc(2024, 3, 9, 15)), 'the shares in it are closed for the weekend');
  assert.equal(hoursAt('stocks', utc(2024, 12, 25, 16)), 'its stock exchange is closed for a US holiday');
  assert.equal(hoursAt('stocks', utc(2024, 11, 29, 19)), 'its stock exchange is shut early today: thin late trading only');
});

test('a metal or an energy contract follows the futures hours', () => {
  assert.equal(hoursAt('metals', utc(2024, 3, 5, 15)), '');
  assert.equal(hoursAt('metals', utc(2024, 3, 5, 22, 30)), 'its futures market has its daily pause');
  assert.equal(hoursAt('energy', utc(2024, 3, 8, 22, 30)), 'its futures market is closed for the weekend');
  assert.equal(hoursAt('metals', utc(2024, 3, 10, 23)), '', 'Sunday 19:00 in New York: open again');
  assert.equal(hoursAt('metals', utc(2024, 12, 25, 15)), 'its futures market is closed for a holiday');
  assert.equal(hoursAt('metals', utc(2024, 11, 28, 15)), 'a US holiday: thin trading');
  assert.equal(hoursAt('crypto', utc(2024, 3, 9, 15)), '');
  assert.equal(hoursAt(null, utc(2024, 3, 9, 15)), '');
});

test('the published files read as rows, and a row that does not read is left out', () => {
  const f = parseFunding('calc_time,funding_interval_hours,last_funding_rate\n1709251200003,8,0.00053322\n1709280000000,8,-0.0001\nbad,8,1\n1709308800000,0,0.1\n1709337600000,8,2\n');
  assert.deepEqual(f, [{ at: 1709251200000, rate: 0.00053322, every: 8 * HOUR }, { at: 1709280000000, rate: -0.0001, every: 8 * HOUR }]);
  const head = 'create_time,symbol,sum_open_interest,sum_open_interest_value,count_toptrader_long_short_ratio,sum_toptrader_long_short_ratio,count_long_short_ratio,sum_taker_long_short_vol_ratio';
  const m = parseMetrics([head,
    '2024-03-05 00:00:00,BTCUSDT,81105.699,5.5e9,1.08,1.44,1.11307545,1.199933',
    '2024-03-05 00:05:07,BTCUSDT,81200,5.5e9,1.08,1.44,1.12,',
    '2024-03-05 00:07:00,BTCUSDT,1,1,1,1,1,1',
    '2024-03-05 00:10:00,ETHUSDT,5,5,5,5,5,5',
    '2024-03-05 00:15:00,BTCUSDT,,,,,,', ''].join('\n'), 'BTCUSDT');
  assert.equal(m.length, 2);
  assert.deepEqual(m[0], [utc(2024, 3, 5), 81105.699, 1.11307545, 1.199933]);
  assert.equal(m[1][0], utc(2024, 3, 5, 0, 5), 'stamped a few seconds late');
  assert.ok(Number.isNaN(m[1][3]));
  assert.throws(() => parseMetrics('time,value\n1,2\n', 'BTCUSDT'), /another heading/);
  assert.deepEqual(History.months(utc(2024, 11, 20), utc(2025, 1, 2)), ['2024-11', '2024-12', '2025-01']);
  assert.deepEqual(History.dates(utc(2024, 2, 28, 5), utc(2024, 3, 1, 1)), ['2024-02-28', '2024-02-29', '2024-03-01']);
});

// Settlements every eight hours for `days`, the rate given by `rate(i)`.
const settles = (from, days, rate) => Array.from({ length: days * 3 }, (_, i) => ({ at: from + i * 8 * HOUR, rate: rate(i), every: 8 * HOUR }));

test('funding is ranked against its own weeks before, for the side that pays now', () => {
  const start = utc(2024, 3, 1), from = start - 40 * DAY;
  const all = settles(from, 42, (i) => (i + 1) * 1e-6);   // every settlement asks more of the longs than any before it
  const f = funding(all, start, start + 21 * HOUR, false);
  assert.ok(f.length >= 3);
  assert.equal(f[0].at, start, 'the one in force at the start is the first');
  assert.equal(f[0].pays, 1);
  assert.equal(f[0].above, 100);
  assert.equal(f[0].until, f[0].at + 16 * HOUR);
  assert.equal(f[0].days, 40);
  assert.ok(Math.abs(f[0].rateH - f[0].paid / 8) < 1e-15);
  assert.equal(funding(all, start, start + 21 * HOUR, true)[0].pays, -1, 'upside down the longs are the shorts');
  // Shorts pay, and less than they ever did: the smallest of the negative rates.
  const neg = funding(settles(from, 42, (i) => -(200 - i) * 1e-6), start, start + HOUR, false)[0];
  assert.equal(neg.pays, -1);
  assert.equal(neg.above, 0);
  // Too little history: nothing is said.
  assert.deepEqual(funding(settles(start - 10 * DAY, 12, () => 1e-5), start, start + HOUR, false), []);
  assert.deepEqual(funding(settles(start - 15 * DAY, 15, () => 1e-5).slice(0, 40), start, start + HOUR, false), [], 'fewer than 48 settlements');
});

// A positions row every five minutes from `from` to `to`.
function rows(from, to, at) {
  const m = new Map();
  for (let t = from; t <= to; t += 5 * MIN) m.set(t, at(t));
  return m;
}

test('positions are read against the usual, and turned with the chart', () => {
  const start = utc(2024, 3, 1), len = 15 * MIN;
  // Open interest wobbles a little for eight weeks, then climbs through the round; the accounts lean long as never before.
  const r = rows(start - 57 * DAY, start + 2 * DAY, (t) => ({
    oi: t < start ? 1000 + 5 * Math.sin(t / (7 * HOUR)) : 1000 + (t - start) / MIN,
    accounts: t < start ? 1 + 0.1 * Math.sin(t / (11 * HOUR)) : 2,
    taker: t < start ? 1 : 1.2,
  }));
  const u = crowdUsual(r, start, len);
  assert.ok(u.weeks);
  assert.ok(u.usual > 0);
  assert.equal(u.ratio.length, 56 * 24);
  const now = start + 12 * HOUR, c = crowdAt(r, u, now, 24 * len, start, false);
  assert.equal(c.oi, 1);
  assert.equal(c.longs, 100);
  assert.equal(c.taker, 1);
  assert.equal(c.days, 56);
  const up = crowdAt(r, u, now, 24 * len, start, true);
  assert.equal(up.oi, 1, 'open interest has no side');
  assert.equal(up.longs, 0);
  assert.equal(up.taker, -1);
  // A row counts from five minutes after its stamp and for fifteen: with nothing newer, nothing is said.
  const gap = new Map([...r].filter(([t]) => t < now - 30 * MIN));
  assert.equal(crowdAt(gap, u, now, 24 * len, start, false), null);
  assert.ok(crowdAt(new Map([...r].filter(([t]) => t <= now - 20 * MIN)), u, now, 24 * len, start, false), 'twenty minutes old is the last that counts');
  // No history before the start: only the taker's side can be said.
  const young = rows(start - 2 * HOUR, start + DAY, () => ({ oi: 1000, accounts: 1.5, taker: 0.8 }));
  const y = crowdAt(young, crowdUsual(young, start, len), start + HOUR, 24 * len, start, false);
  assert.deepEqual([y.oi, y.longs, y.taker], [2, -1, -1]);
});

test('the volatility the options price in counts from the hour\'s end and for two', () => {
  const start = utc(2024, 3, 1);
  const hours = Array.from({ length: 60 * 24 }, (_, i) => ({ t: start - 58 * DAY + i * HOUR, close: 40 + (i % 50) }));
  const v = dvol(hours, start, start + 21 * HOUR);
  assert.ok(v.length > 20);
  assert.equal(v[0].at - HOUR + 3 * HOUR, v[0].until);
  assert.ok(v.every((x) => x.above >= 0 && x.above <= 100 && x.days === 56));
  assert.ok(dvol(hours.slice(-24 * 10), start, start + HOUR).every((x) => x.above === -1), 'too little before it: no "usual"');
});

// A round's candles: `hist` of history, `play` played, 15 minutes each from `t0`, going up a little.
function deal(t0, hist = 96, play = 84) {
  const times = Array.from({ length: hist + play }, (_, i) => t0 + i * 15 * MIN);
  const bars = times.map((_, i) => [100 + i * 0.1, 100.3 + i * 0.1, 99.9 + i * 0.1, 100.1 + i * 0.1, 1]);
  return { times, hist, play, len: 15 * MIN, bars };
}

test('a round with nothing published says "not stored", and a coin has no hours', () => {
  const d = deal(utc(2024, 3, 1));
  const { more, truth } = background({ ...d, flip: false });
  assert.deepEqual(more, { fund: [[0, null]], opt: [[0, null]], pos: [[0, null]], take: [[0, null]] });
  assert.deepEqual(truth, { facts: [] });
  const l = More.lines(more, 10);
  assert.deepEqual(l.map((x) => x.key), ['funding', 'positions', 'options', 'reports']);
  assert.ok(l.every((x) => x.none && x.text === 'Not stored for this stretch.'));
  assert.equal(More.any(more, 10), false);
  assert.equal(More.assetLine(more, 10), '');
  assert.deepEqual(More.lines(undefined, 3), []);
});

test('a whole background: what is said changes with the candles, and the numbers wait for the reveal', () => {
  const t0 = utc(2024, 3, 4, 12), d = deal(t0), start = d.times[d.hist], end = start + 84 * 15 * MIN;
  const all = settles(Math.floor((start - 50 * DAY) / (8 * HOUR)) * 8 * HOUR, 52, (i) => (i % 7 === 0 ? 3e-4 : 1e-4));
  const r = rows(start - 57 * DAY, end, (t) => ({ oi: t < start ? 1000 + 5 * Math.sin(t / (7 * HOUR)) : 1000 - (t - start) / (2 * MIN), accounts: 1 + 0.1 * Math.sin(t / (11 * HOUR)), taker: 1 }));
  const hours = Array.from({ length: 60 * 24 }, (_, i) => ({ t: start - 58 * DAY + i * HOUR, close: i >= 58 * 24 ? 90 : 40 + (i % 50) }));   // from the round's start on, more than ever before
  const { more, truth } = background({ ...d, flip: false, cls: 'stocks', unit: 'NVDA', settles: all, rows: r, hours });

  for (const key of ['hours', 'fund', 'opt', 'pos', 'take']) {
    assert.equal(more[key][0][0], 0, `${key} starts with the round`);
    for (let i = 1; i < more[key].length; i++) {
      assert.ok(more[key][i][0] > more[key][i - 1][0] && more[key][i][0] <= 84);
      assert.notDeepEqual(more[key][i].slice(1), more[key][i - 1].slice(1), `${key}: an entry is a change`);
    }
  }
  assert.equal(more.cls, 'stocks');
  assert.equal(More.assetLine(more, 0), 'Stocks: its stock exchange is not open yet: thin early trading only', 'the round starts on a Tuesday at 07:00 in New York');
  assert.equal(More.assetLine(more, 12), 'Stocks', 'ten o\'clock: open, and nothing more to say');
  const lines = Object.fromEntries(More.lines(more, 84).map((l) => [l.key, l.text]));
  assert.match(lines.market, /^Stocks.*\. Its company\u2019s report dates are not stored\.$/);
  assert.match(lines.funding, /^Longs are paying shorts, (less than usual|about as much as usual|more than usual|far more than usual) for this market\.$/);
  assert.equal(lines.positions, 'Open interest down, price up; about as many accounts long as usual.');
  assert.equal(lines.flow, 'Over the last hour about as much was bought as sold at the market.');
  assert.equal(lines.options, 'They price in a bigger move than usual for this market.');
  assert.equal(lines.reports, 'Not stored for this stretch.');
  assert.ok(More.any(more, 0));
  // Nothing during the round gives a number away.
  assert.doesNotMatch(Object.values(lines).join(' '), /\d/);

  assert.equal(truth.facts.length, 3);
  assert.match(truth.facts[0], /^Funding at the start: longs paid shorts 0\.00\d\d% an hour, more than at \d+% of the settlements of the \d+ days before\.$/);
  assert.match(truth.facts[1], /^Positions at the start \(Binance\): open interest \d+ NVDA, [+−]\d+\.\d% in 24 candles; \d\.\d\d accounts long for each one short, more than at \d+% of the 56 days before; bought 1\.00 times what was sold in the last hour\.$/);
  assert.match(truth.facts[2], /^Volatility priced in \(Deribit DVOL\): \d+% a year, more than at \d+% of the 56 days before\.$/);
  // What fell due in the round: after how many candles, who paid, how much.
  assert.ok(truth.due.length >= 2);
  for (const [k, pays, paid] of truth.due) {
    assert.ok(Number.isInteger(k) && k >= 1 && k <= 84);
    assert.equal(pays, 1);
    assert.ok(paid === 1e-4 || paid === 3e-4);
    assert.ok(moment(d.times, d.hist, d.len, k) >= start && moment(d.times, d.hist, d.len, k - 1) < moment(d.times, d.hist, d.len, k));
  }
  assert.ok(WEEKS === 56 * DAY);
});

test('a market that shuts at the weekend: the moments follow its own candles', () => {
  const fri = utc(2024, 3, 8, 23, 45), mon = utc(2024, 3, 11);
  const times = [fri - 15 * MIN, fri, mon, mon + 15 * MIN];
  assert.equal(moment(times, 2, 15 * MIN, 0), mon, 'the round starts with its first candle');
  assert.equal(moment(times, 2, 15 * MIN, 1), mon + 15 * MIN);
  assert.equal(moment(times, 2, 15 * MIN, -1), fri, 'one candle back is Friday\'s last, ended');
  assert.equal(moment(times, 1, 15 * MIN, 1), fri + 15 * MIN, 'Friday\'s last candle ends at midnight, not on Monday');
});

test('the page\'s sentences', () => {
  const more = { cls: 'metals', hours: [[0, ''], [5, 'its futures market has its daily pause'], [9, '']],
    fund: [[0, -1, 3], [4, 0, 0], [8, null]], opt: [[0, -1], [3, 0]], pos: [[0, 2, 0, 1], [2, -1, 0, 2], [6, 0, 1, -1]], take: [[0, null], [7, -1], [9, 1]] };
  const at = (k) => Object.fromEntries(More.lines(more, k).map((l) => [l.key, l.text]));
  assert.equal(at(0).market, 'Metals.');
  assert.equal(at(5).market, 'Metals: its futures market has its daily pause.');
  assert.equal(at(0).funding, 'Shorts are paying longs, far more than usual for this market.');
  assert.equal(at(4).funding, 'Neither side is paying the other.');
  assert.equal(at(8).funding, 'Not stored for this stretch.');
  assert.equal(at(0).options, 'They price in a smaller move than usual for this market.');
  assert.equal(at(3).options, 'They price in about the usual move for this market.');
  assert.equal(at(0).positions, 'More accounts long than usual.');
  assert.equal(at(2).positions, 'Open interest down, price flat.');
  assert.equal(at(6).positions, 'Open interest flat, price up; fewer accounts long than usual.');
  assert.equal(at(0).flow, undefined);
  assert.equal(at(7).flow, 'Over the last hour more was sold than bought at the market.');
  assert.equal(at(9).flow, 'Over the last hour more was bought than sold at the market.');
  assert.deepEqual(More.changed(more, 0, 1), []);
  assert.deepEqual(More.changed(more, 0, 2), ['positions']);
  assert.deepEqual(More.changed(more, 6, 7), ['flow']);
  assert.deepEqual(More.changed(more, 3, 5).sort(), ['funding', 'market']);
});

test('what the funding would have done to a trade is arithmetic', () => {
  const hist = 96, due = [[10, 1, 0.002], [42, 1, 0.002], [74, -1, 0.001]];
  const long = [{ kind: 'in', side: 'long', at: hist + 5, px: 100, qty: 0.5 }, { kind: 'out', side: 'long', at: hist + 20, px: 104, qty: 0.5 }];
  // One settlement fell due, the longs paid 0.2% of 100 x 0.5: a tenth of 1R.
  assert.equal(More.fundingTold(due, long, hist), 'The funding due while you were in would have cost you 0.10R; your result leaves it out.');
  const short = long.map((m) => ({ ...m, side: 'short' }));
  assert.equal(More.fundingTold(due, short, hist), 'The funding due while you were in would have earned you 0.10R; your result leaves it out.');
  assert.equal(More.fundingTold(due, [{ ...long[0], at: hist + 11 }, { ...long[1], at: hist + 30 }], hist), 'No funding fell due while you were in.');
  assert.equal(More.fundingTold([[10, 1, 0.0002]], long, hist), 'The funding due while you were in was under 0.05R: it did not matter.');
  // An add is held from its own candle on; the ghost's way out is not the player's.
  const added = [long[0], { kind: 'add', side: 'long', at: hist + 30, px: 110, qty: 0.5 }, { kind: 'ghost_out', side: 'long', at: hist + 40, px: 1, qty: 0 }, { kind: 'out', side: 'long', at: hist + 50, px: 112, qty: 1 }];
  assert.equal(More.fundingTold(due, added, hist), 'The funding due while you were in would have cost you 0.32R; your result leaves it out.');
  assert.equal(More.fundingTold(due, [], hist), '', 'no trade, nothing to say');
  assert.equal(More.fundingTold(undefined, long, hist), '', 'no funding stored for the round');
});

// ---- "Learn to play" (public/assets/play/learn.mjs)
import * as Learn from '../public/assets/play/learn.mjs';

test('the lesson says each thing once, when its moment is there, and in an order a beginner can follow', () => {
  const ids = Learn.STEPS.map((s) => s.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const s of Learn.STEPS) {
    assert.ok(s.title && s.text && s.on, s.id);
    assert.ok(s.text.length < 330, `${s.id}: a card is short`);
    assert.doesNotMatch(s.title + s.text, /undefined|\bNaN\b/);
  }
  const round = (over = {}) => ({ in: false, waiting: false, stage: 'choose', tries: [], result: null, ...over });
  const seen = new Set(), walk = (c) => {
    const got = [];
    for (let s = Learn.next(seen, c); s; s = Learn.next(seen, c)) got.push(s.id), seen.add(s.id);
    return got;
  };
  assert.deepEqual(walk({ view: 'choose', m: round() }), ['candles', 'now', 'sides']);
  assert.deepEqual(walk({ view: 'choose', m: round() }), [], 'nothing is said twice');
  assert.deepEqual(walk({ view: 'aim', m: round() }), ['plan', 'r', 'why']);
  assert.deepEqual(walk({ view: 'play', m: round({ waiting: true, stage: 'playing' }) }), ['waiting']);
  assert.deepEqual(walk({ view: 'play', m: round({ in: true, stage: 'playing', tries: [{}] }) }), ['live', 'ghost', 'acts']);
  assert.deepEqual(walk({ view: 'play', m: round({ in: true, stage: 'paused', tries: [{}] }) }), ['pause']);
  assert.deepEqual(walk({ view: 'why', m: round({ stage: 'why', tries: [{}] }) }), ['whyout']);
  assert.deepEqual(walk({ view: 'play', m: round({ stage: 'playing', tries: [{}] }) }), ['out']);
  assert.deepEqual(walk({ view: 'result', m: round({ stage: 'reveal', tries: [{}], result: { passed: false } }) }), ['result', 'rating', 'name', 'done']);
  // Whoever stays out is told so, and is not shown a result that is not there.
  const out = new Set(['candles', 'now', 'sides']);
  assert.equal(Learn.next(out, { view: 'result', m: round({ stage: 'reveal', result: { passed: true } }) }).id, 'passed');
  assert.equal(Learn.next(new Set(), null), null);
  // A card says "Next" while another belongs to the same moment.
  const c = { view: 'choose', m: round() };
  assert.equal(Learn.more(new Set(), c, Learn.STEPS[0]), true);
  assert.equal(Learn.more(new Set(['candles', 'now']), c, Learn.STEPS[2]), false);
});
