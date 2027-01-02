import { test } from 'node:test';
import assert from 'node:assert/strict';
import zlib, { deflateRawSync } from 'node:zlib';
import { HIST, PLAY, stratum } from '../public/assets/play/engine.mjs';
import { MIN15, parseKlines, join, stretches, weekend } from '../tools/daily/lib/klines.mjs';
import { LORE, NAMES } from '../tools/daily/lib/lore.mjs';
import { GRID, SHARE, TFS, candidates, disguise, pickOne, pickYear, weighted } from '../tools/daily/lib/pick.mjs';
import { Rng, seedOf } from '../tools/daily/lib/rng.mjs';
import { unzipOne } from '../tools/daily/lib/zip.mjs';
import { MARKETS } from '../tools/daily/build.mjs';

// ---- rng

test('splitmix64 gives the reference numbers, the same on every machine', () => {
  const r = new Rng(0n);
  assert.equal(r.next(), 0xe220a8397b1dcdafn);
  assert.equal(r.next(), 0x6e789e6aa1b965f4n);
  const a = new Rng(seedOf('7tics daily 2027')), b = new Rng(seedOf('7tics daily 2027'));
  for (let i = 0; i < 50; i++) assert.equal(a.next(), b.next());
  assert.notEqual(seedOf('7tics daily 2027'), seedOf('7tics daily 2028'));
  const u = new Rng(7n);
  for (let i = 0; i < 200; i++) {
    const x = u.unit(), k = u.below(9);
    assert.ok(x >= 0 && x < 1 && k >= 0 && k < 9);
  }
  assert.deepEqual([...new Rng(3n).shuffle([1, 2, 3, 4, 5])].sort(), [1, 2, 3, 4, 5]);
});

// ---- zip

// A zip of one file, written by hand: local header, data, central directory, end record.
function zipOf(name, data, method = 8) {
  const body = method === 8 ? deflateRawSync(data) : data, n = Buffer.from(name);
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(method, 8);
  local.writeUInt32LE(body.length, 18);
  local.writeUInt32LE(data.length, 22);
  local.writeUInt16LE(n.length, 26);
  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE(method, 10);
  central.writeUInt32LE(zlib.crc32(data), 16);
  central.writeUInt32LE(body.length, 20);
  central.writeUInt32LE(data.length, 24);
  central.writeUInt16LE(n.length, 28);
  central.writeUInt32LE(0, 42);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(1, 8);
  end.writeUInt16LE(1, 10);
  end.writeUInt32LE(46 + n.length, 12);
  end.writeUInt32LE(30 + n.length + body.length, 16);
  return Buffer.concat([local, n, body, central, n, end]);
}

test('the one file of a zip is read, deflated or stored; anything else is refused', () => {
  const csv = Buffer.from('1583020800000,8532.50,8618.47,8526.00,8589.30,3106.183\n'.repeat(40));
  assert.deepEqual(unzipOne(zipOf('a.csv', csv)), { name: 'a.csv', data: csv });
  assert.deepEqual(unzipOne(zipOf('a.csv', csv, 0)).data, csv);
  assert.throws(() => unzipOne(Buffer.from('not a zip at all, just some text')), /not a zip/);
  const cut = zipOf('a.csv', csv);
  cut.writeUInt32LE(csv.length + 5, cut.length - 22 - 5 - 46 + 24);   // the directory promises another size
  assert.throws(() => unzipOne(cut), /promised/);
  // A file changed on the way is caught by the zip's own check sum.
  const bent = zipOf('a.csv', csv, 0);
  bent[30 + 5 + 7] ^= 1;
  assert.throws(() => unzipOne(bent), /damaged on the way/);
});

// ---- candles

test('a published month reads with or without its header row, and a bad row is refused', () => {
  const rows = '1583020800000,8532.50,8618.47,8526.00,8589.30,3106.183,1583021699999,1,2,3,4,0\n1583021700000,8589.00,8617.71,8587.67,8611.22,1411.474,1583022599999,1,2,3,4,0\n';
  const want = [{ t: 1583020800000, o: 8532.5, h: 8618.47, l: 8526, c: 8589.3, v: 3106.183 }, { t: 1583021700000, o: 8589, h: 8617.71, l: 8587.67, c: 8611.22, v: 1411.474 }];
  assert.deepEqual(parseKlines(rows), want);
  assert.deepEqual(parseKlines('open_time,open,high,low,close,volume,close_time\n' + rows), want);
  assert.equal(parseKlines('1583020800000000,1,2,1,2,5\n')[0].t, 1583020800000);   // microseconds
  assert.throws(() => parseKlines('1583020800000,1,2,0,2,5\n'), /does not read/);
  assert.throws(() => parseKlines('1583020800000,1,x,1,2,5\n'), /does not read/);
});

const quarter = (i, px = 100) => ({ t: i * MIN15, o: px + i, h: px + i + 2, l: px + i - 1, c: px + i + 1, v: 10 });

test('candles are joined into longer ones only where every one of them is there', () => {
  const rows = Array.from({ length: 12 }, (_, i) => quarter(i));
  const hours = join(rows, MIN15, 4 * MIN15);
  assert.equal(hours.length, 3);
  assert.deepEqual(hours[0], { t: 0, o: 100, h: 105, l: 99, c: 104, v: 40 });
  const holed = rows.filter((_, i) => i !== 5);
  assert.deepEqual(join(holed, MIN15, 4 * MIN15).map((r) => r.t), [0, 8 * MIN15]);
  assert.equal(join(rows.slice(1), MIN15, 4 * MIN15).length, 2);   // the first hour lacks its first quarter
  assert.equal(join(rows, MIN15, MIN15), rows);
});

test('a market is cut at its holes', () => {
  const rows = [0, 1, 2, 4, 5, 9].map((i) => quarter(i));
  assert.deepEqual(stretches(rows, MIN15).map((s) => s.map((r) => r.t / MIN15)), [[0, 1, 2], [4, 5], [9]]);
  assert.deepEqual(stretches([], MIN15), []);
});

test('a market that shuts at the weekend runs on from Friday\'s last candle to Monday\'s first', () => {
  const H = 3600000, fri = Date.UTC(2026, 9, 2), rows = [];   // Friday 2 October 2026, hourly through Tuesday
  for (let t = fri; t < fri + 5 * 86400000; t += H) rows.push({ t, o: 100, h: 101, l: 99, c: 100, v: 1 });
  assert.ok(weekend(fri + 86400000) && weekend(fri + 2 * 86400000) && !weekend(fri) && !weekend(fri + 3 * 86400000));
  const open = stretches(rows, H, weekend);
  assert.equal(open.length, 1);
  assert.equal(open[0].length, 3 * 24);
  assert.equal(open[0][23].t, fri + 23 * H);
  assert.equal(open[0][24].t, fri + 3 * 86400000);            // Monday 00:00 follows Friday 23:00
  assert.ok(open[0].every((r) => !weekend(r.t)));
  // A hole in the week still cuts it, and so does a missing Monday morning.
  assert.equal(stretches(rows.filter((r) => r.t !== fri + 5 * H), H, weekend).length, 2);
  assert.equal(stretches(rows.filter((r) => r.t !== fri + 3 * 86400000), H, weekend).length, 2);
  // Without the rule the weekend is part of the market.
  assert.equal(stretches(rows, H)[0].length, 5 * 24);
});

// ---- the pick

// A market that moves: a walk from the seed, with no hole, starting `t0`.
function market(seed, n, t0 = Date.UTC(2021, 0, 1), len = MIN15) {
  const rng = new Rng(seed);
  let px = 100;
  return Array.from({ length: n }, (_, i) => {
    const o = px, c = o * (1 + (rng.unit() - 0.5) * 0.02), h = Math.max(o, c) * (1 + rng.unit() * 0.004), l = Math.min(o, c) * (1 - rng.unit() * 0.004);
    px = c;
    return { t: t0 + i * len, o, h, l, c, v: 50 + rng.unit() * 100 };
  });
}

test('a start is on the grid, has a whole window round it, and is never in a market\'s first week', () => {
  const tf = TFS[0], rows = market(1n, 2000), first = rows[0].t;
  const c = candidates('BTC', tf, rows, first);
  assert.ok(c.length > 0);
  for (const x of c) {
    assert.equal((x.at - HIST) % GRID, 0);
    assert.ok(x.at >= HIST && x.at + PLAY <= rows.length);
    assert.ok(rows[x.at - HIST].t >= first + 7 * 86400000);
    assert.equal(x.t0, rows[x.at - HIST].t);
    assert.equal(x.t1, rows[x.at + PLAY - 1].t + tf.ms);
  }
  assert.deepEqual(candidates('BTC', tf, rows.slice(0, HIST + PLAY - 1), 0), []);
});

test('the disguise: nothing of the market is left in the candles, and upside down is the exact mirror', () => {
  const tf = TFS[0], rows = market(2n, 1200), c = candidates('BTC', tf, rows, 0)[3];
  const up = disguise(c, false, new Rng(9n), NAMES, []), down = disguise(c, true, new Rng(9n), NAMES, []);
  assert.equal(up.bars.length, HIST + PLAY);
  assert.equal(up.hist, HIST);
  // When the round stops to ask and which ghost it draws come from the seed, the same whichever way up it is shown.
  assert.deepEqual(up.pauses, down.pauses);
  assert.equal(up.pick, down.pick);
  assert.ok(up.pauses[0] >= 6 && up.pauses[0] <= 10 && up.pauses[1] >= 20 && up.pauses[1] <= 29 && up.pauses[2] >= 46 && up.pauses[2] <= 61, `${up.pauses}`);
  assert.ok(Number.isInteger(up.pick) && up.pick >= 0 && up.pick < 6);
  const level = up.bars[HIST - 1][3];
  assert.ok(level >= 40 && level <= 400, `level ${level}`);
  assert.equal(down.bars[HIST - 1][3], level);
  for (const r of [up, down]) {
    for (const [o, h, l, cl, v] of r.bars) {
      assert.ok(h >= Math.max(o, cl) && l <= Math.min(o, cl) && l > 0 && v >= 0);
    }
  }
  // The ratio of any two prices is the market's own, or upside down its inverse.
  const real = rows[c.at + 10].c / rows[c.at - 1].c;
  assert.ok(Math.abs(up.bars[HIST + 10][3] / level - real) < 1e-4);
  assert.ok(Math.abs(down.bars[HIST + 10][3] / level - 1 / real) < 1e-4);
  assert.deepEqual(up.truth, { coin: 'BTC', name: 'Bitcoin', kind: 'crypto', from: new Date(rows[c.at].t).toISOString().slice(0, 16) + 'Z', to: new Date(rows[c.at + PLAY - 1].t + tf.ms).toISOString().slice(0, 16) + 'Z', flip: false });
  assert.equal(down.truth.flip, true);
  assert.ok(!JSON.stringify(up.bars).includes('BTC'));
  // Volume is against the usual of the history.
  const vols = up.bars.slice(0, HIST).map((b) => b[4]).sort((a, b) => a - b);
  assert.ok(Math.abs(vols[HIST / 2] - 1) < 0.02);
});

test('a note is attached when the played candles fall on a remembered day, and only then', () => {
  const tf = TFS[1], rows = market(3n, 800, Date.UTC(2022, 10, 1), tf.ms);   // hourly, through 8 November 2022
  const all = candidates('ETH', tf, rows, 0);
  const on = all.find((x) => rows[x.at].t <= Date.UTC(2022, 10, 9) && rows[x.at + PLAY - 1].t >= Date.UTC(2022, 10, 8));
  assert.equal(disguise(on, false, new Rng(1n), NAMES, LORE).truth.note, 'the week ftx collapsed');
  const off = all.find((x) => rows[x.at].t > Date.UTC(2022, 10, 14));
  assert.equal(disguise(off, false, new Rng(1n), NAMES, LORE).truth.note, undefined);
  // A crypto day is no note for a stock.
  const stock = disguise({ ...on, coin: 'NVDA', kind: 'tradfi' }, false, new Rng(1n), NAMES, LORE).truth;
  assert.equal(stock.kind, 'tradfi');
  assert.equal(stock.name, 'Nvidia');
  assert.equal(stock.note, undefined);
});

test('the order markets are tried in: all of them, the heavy ones first more often, the same for the same seed', () => {
  const coins = ['A', 'B', 'C', 'D'], w = { A: 12, B: 1, C: 1, D: 1 };
  const first = { A: 0, B: 0, C: 0, D: 0 }, rng = new Rng(5n);
  for (let i = 0; i < 600; i++) {
    const o = weighted(rng, coins, (c) => w[c]);
    assert.deepEqual([...o].sort(), coins);
    first[o[0]] += 1;
  }
  assert.ok(first.A > 420 && first.A < 540, `A first ${first.A} times of 600`);   // 12 of 15 is 480
  assert.ok(first.B > 15 && first.C > 15 && first.D > 15);
  assert.deepEqual(weighted(new Rng(9n), coins, (c) => w[c]), weighted(new Rng(9n), coins, (c) => w[c]));
  assert.deepEqual(coins, ['A', 'B', 'C', 'D']);   // the list given is left alone
});

test('a year: three rounds a day on three coins, 15m then 1h then 4h, and no two rounds of a coin share a candle', () => {
  const coins = ['BTC', 'ETH', 'SOL', 'XRP'];
  const series = coins.flatMap((coin, k) => {
    const rows = market(BigInt(10 + k), 40000);
    return TFS.map((tf) => ({ coin, tf: tf.id, first: rows[0].t, stretches: stretches(join(rows, MIN15, tf.ms), tf.ms) }));
  });
  const ask = { series, seed: seedOf('a test year'), days: 6, names: NAMES, lore: LORE };
  const { days, stats } = pickYear(ask);
  assert.equal(days.length, 6);
  const spans = {};
  for (const day of days) {
    assert.deepEqual(day.map((r) => r.tf), ['15m', '1h', '4h']);
    assert.equal(new Set(day.map((r) => r.truth.coin)).size, 3);
    for (const r of day) {
      assert.equal(r.bars.length, HIST + PLAY);
      assert.ok(stratum(r.bars.slice(0, HIST)), 'a history that traded');
      const tf = TFS.find((t) => t.id === r.tf), from = Date.parse(r.truth.from.replace('Z', ':00Z')), to = Date.parse(r.truth.to.replace('Z', ':00Z'));
      (spans[r.truth.coin] ??= []).push([from - HIST * tf.ms, to]);
    }
  }
  for (const list of Object.values(spans)) {
    list.sort((a, b) => a[0] - b[0]);
    for (let i = 1; i < list.length; i++) assert.ok(list[i][0] >= list[i - 1][1], 'two rounds share a candle');
  }
  assert.equal(stats.byTf['15m'] + stats.byTf['1h'] + stats.byTf['4h'], 18);
  // The same seed gives the same year; another seed another.
  assert.deepEqual(pickYear(ask).days, days);
  assert.notDeepEqual(pickYear({ ...ask, seed: seedOf('another year') }).days, days);

  // The lesson's chart comes after the year: one more round, the right way up, on candles the year left alone.
  const { used } = pickYear(ask), one = pickOne({ series, seed: seedOf('a lesson'), names: NAMES, lore: LORE, taken: used });
  assert.equal(one.tf, '15m');
  assert.equal(one.truth.flip, false);
  assert.equal(one.bars.length, HIST + PLAY);
  const span = (r) => [Date.parse(r.truth.from.replace('Z', ':00Z')) - HIST * TFS.find((t) => t.id === r.tf).ms, Date.parse(r.truth.to.replace('Z', ':00Z'))];
  const [a0, a1] = span(one);
  for (const r of days.flat().filter((x) => x.truth.coin === one.truth.coin)) {
    const [b0, b1] = span(r);
    assert.ok(b1 <= a0 || b0 >= a1, 'the lesson shares no candle with a round of the year');
  }
  assert.deepEqual(pickOne({ series, seed: seedOf('a lesson'), names: NAMES, lore: LORE, taken: used }), one);
  assert.throws(() => pickOne({ series: [], seed: 1n }), /no chart left for the lesson/);
  // A chart can be turned down: the next is tried, and with none left it is an error, not a bad lesson.
  let asked = 0;
  const third = pickOne({ series, seed: seedOf('a lesson'), names: NAMES, lore: LORE, taken: used, fits: () => ++asked === 3 });
  assert.equal(asked, 3);
  assert.notDeepEqual(third.bars, one.bars);
  assert.throws(() => pickOne({ series, seed: seedOf('a lesson'), taken: used, fits: () => false }), /no chart left for the lesson/);
});

test('a year leans to the heavy markets, and no timeframe takes more of a market than its share', () => {
  const coins = { BTC: 9, SOL: 1, XRP: 1, ADA: 1, NVDA: 3 };
  const series = Object.entries(coins).flatMap(([coin, weight], k) => {
    const kind = coin === 'NVDA' ? 'tradfi' : 'crypto';
    const rows = market(BigInt(30 + k), 30000, Date.UTC(2021, 0, 4));
    return TFS.map((tf) => ({ coin, kind, weight, tf: tf.id, first: rows[0].t, stretches: stretches(join(rows, MIN15, tf.ms), tf.ms, kind === 'tradfi' ? weekend : null) }));
  });
  const { days, stats } = pickYear({ series, seed: seedOf('a weighted year'), days: 24, names: NAMES, lore: LORE });
  assert.ok(stats.byCoin.BTC > stats.byCoin.SOL && stats.byCoin.BTC > stats.byCoin.XRP && stats.byCoin.BTC > stats.byCoin.ADA, JSON.stringify(stats.byCoin));
  assert.equal(stats.byKind.crypto + stats.byKind.tradfi, 72);
  assert.ok(stats.byKind.tradfi > 0);
  // 30000 candles of 15 minutes are 312.5 days; a 4h round is 26 of them, so 60% is 7 rounds, and 25% is 12 of 1h.
  const count = (coin, tf) => days.flat().filter((r) => r.truth.coin === coin && r.tf === tf).length;
  assert.equal(SHARE['4h'], 0.6);
  assert.ok(count('BTC', '4h') <= 7, `BTC at 4h: ${count('BTC', '4h')}`);
  assert.ok(count('BTC', '1h') <= 12, `BTC at 1h: ${count('BTC', '1h')}`);
  for (const r of days.flat()) assert.equal(r.truth.kind, r.truth.coin === 'NVDA' ? 'tradfi' : 'crypto');
  assert.throws(() => pickYear({ series: series.map((x) => ({ ...x, weight: 0.5 })), seed: 1n, days: 1 }), /whole number/);
});

test('a history that holds too little is an error, not a short year', () => {
  const rows = market(5n, 3000);
  const series = TFS.map((tf) => ({ coin: 'BTC', tf: tf.id, first: rows[0].t, stretches: stretches(join(rows, MIN15, tf.ms), tf.ms) }));
  assert.throws(() => pickYear({ series, seed: 1n, days: 2 }), /holds too little/);
});

test('every market of the build has a name for the reveal, none is a meme coin, and the remembered days are in order', () => {
  for (const [coin, m] of Object.entries(MARKETS)) {
    assert.ok(NAMES[coin], coin);
    assert.ok(['crypto', 'tradfi'].includes(m.kind) && Number.isInteger(m.weight) && m.weight > 0 && /^\d{4}-\d\d$/.test(m.from), coin);
  }
  for (const meme of ['DOGE', 'PEPE', 'SHIB', 'WIF', 'BONK', 'FLOKI', 'FARTCOIN', 'TRUMP', 'PENGU', 'POPCAT']) {
    assert.ok(!(meme in MARKETS) && !Object.values(MARKETS).some((m) => m.symbol.includes(meme)), meme);
  }
  for (const focus of ['BTC', 'ETH', 'HYPE']) assert.ok(MARKETS[focus].weight >= 3 * MARKETS.LINK.weight, focus);
  assert.ok(Object.values(MARKETS).filter((m) => m.kind === 'tradfi').length >= 10);
  for (let i = 0; i < LORE.length; i++) {
    assert.ok(LORE[i].from <= LORE[i].to);
    if (i) assert.ok(LORE[i - 1].to < LORE[i].from);
    assert.equal(LORE[i].text, LORE[i].text.trim());
  }
});
