import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import app, { dailyGate, dailyFolder } from '../server.mjs';
import { HIST, PLAY, stratum, isDate } from '../public/assets/play/engine.mjs';
import * as M from '../public/assets/play/match.mjs';
import * as More from '../public/assets/play/more.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', 'data', 'daily');
const YEARS = readdirSync(ROOT).filter((n) => /^\d{4}$/.test(n));
const TF_MS = { '15m': 900000, '1h': 3600000, '4h': 14400000 };
const stamp = (s) => Date.parse(s.replace('Z', ':00Z'));
// A TradFi chart is drawn without Saturday and Sunday (UTC). `n` candles on from `t`, or back, over the days it is shut.
const shut = (t) => [0, 6].includes(new Date(t).getUTCDay());
function walk(t, n, ms, kind) {
  const step = Math.sign(n) * ms;
  for (let i = 0; i < Math.abs(n); i++) {
    t += step;
    while (kind === 'tradfi' && shut(t)) t += step;
  }
  return t;
}

test('there is a year of sets to serve', () => {
  assert.ok(YEARS.length > 0);
});

for (const year of YEARS) {
  const dir = join(ROOT, year);
  const manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'));
  const files = readdirSync(dir).filter((n) => /^\d\d-\d\d\.json$/.test(n)).sort();
  const sets = files.map((f) => ({ day: f.slice(0, 5), ...JSON.parse(readFileSync(join(dir, f), 'utf8')) }));

  test(`${year}: one set for every day a year can have, 29 February included`, () => {
    assert.equal(files.length, 366);
    for (const f of files) assert.ok(isDate(`2028-${f.slice(0, 5)}`), f);   // 2028 is a leap year: every MM-DD is real
    assert.equal(manifest.sets, 366);
    assert.equal(manifest.rounds, 1098);
    assert.equal(manifest.hist, HIST);
    assert.equal(manifest.play, PLAY);
    assert.equal(manifest.year, Number(year));
  });

  test(`${year}: every day is a 15m, a 1h and a 4h chart, on three different markets`, () => {
    for (const s of sets) {
      assert.equal(s.v, 2);
      assert.deepEqual(s.rounds.map((r) => r.tf), ['15m', '1h', '4h'], s.day);
      assert.equal(new Set(s.rounds.map((r) => r.truth.coin)).size, 3, s.day);
    }
  });

  test(`${year}: every chart is 96 candles to read and 84 to play, each a possible candle, on the made-up scale`, () => {
    for (const s of sets) {
      for (const r of s.rounds) {
        const at = `${s.day} ${r.tf}`;
        assert.equal(r.hist, HIST, at);
        assert.equal(r.bars.length, HIST + PLAY, at);
        for (const b of r.bars) {
          assert.equal(b.length, 5, at);
          const [o, h, l, c, v] = b;
          assert.ok([o, h, l, c, v].every(Number.isFinite), at);
          assert.ok(l > 0 && h >= Math.max(o, c) && l <= Math.min(o, c) && v >= 0, `${at} ${b}`);
        }
        const entry = r.bars[HIST - 1][3];   // the last close before the start
        assert.ok(entry >= 40 && entry <= 400, `${at} starts at ${entry}`);
        assert.ok(stratum(r.bars.slice(0, HIST)), `${at} has a history that traded`);
      }
    }
  });

  test(`${year}: the answer is a market, the time it played, and whether it was upside down`, () => {
    for (const s of sets) {
      for (const r of s.rounds) {
        const t = r.truth, at = `${s.day} ${r.tf}`;
        assert.ok(manifest.coins[t.coin], `${at} ${t.coin}`);
        assert.ok(t.name && typeof t.flip === 'boolean', at);
        assert.ok(t.kind === manifest.coins[t.coin].kind && ['crypto', 'tradfi'].includes(t.kind), at);
        assert.match(t.from, /^\d{4}-\d\d-\d\dT\d\d:\d\dZ$/, at);
        assert.ok(t.kind !== 'tradfi' || !shut(stamp(t.from)), `${at} starts on a weekend`);
        assert.equal(stamp(t.to), walk(stamp(t.from), PLAY - 1, TF_MS[r.tf], t.kind) + TF_MS[r.tf], at);
        const [ty, tm] = manifest.through.split('-').map(Number);
        assert.ok(stamp(t.to) <= Date.UTC(ty, tm, 1), `${at} ends ${t.to}, after the last month of history`);
        if ('note' in t) assert.ok(typeof t.note === 'string' && t.note.length > 0, at);
      }
    }
  });

  test(`${year}: no two charts of a market share a candle, so nothing seen on one day gives away another`, () => {
    const spans = {};
    for (const s of sets) {
      for (const r of s.rounds) {
        (spans[r.truth.coin] ??= []).push([walk(stamp(r.truth.from), -HIST, TF_MS[r.tf], r.truth.kind), stamp(r.truth.to), `${s.day} ${r.tf}`]);
      }
    }
    for (const [coin, list] of Object.entries(spans)) {
      list.sort((a, b) => a[0] - b[0]);
      for (let i = 1; i < list.length; i++) {
        assert.ok(list[i][0] >= list[i - 1][1], `${coin}: ${list[i - 1][2]} and ${list[i][2]} overlap`);
      }
    }
  });

  test(`${year}: no meme coins, and most of the year is BTC, ETH, HYPE and TradFi`, () => {
    const n = { focus: 0, tradfi: 0, all: 0 };
    for (const s of sets) {
      for (const r of s.rounds) {
        n.all += 1;
        if (r.truth.kind === 'tradfi') n.tradfi += 1;
        if (r.truth.kind === 'tradfi' || ['BTC', 'ETH', 'HYPE'].includes(r.truth.coin)) n.focus += 1;
      }
    }
    for (const meme of ['DOGE', 'PEPE', 'SHIB', 'WIF', 'BONK', 'FLOKI']) assert.ok(!(meme in manifest.coins), meme);
    assert.ok(n.focus / n.all > 0.6, `${n.focus} of ${n.all} rounds are on the focus markets`);
    assert.ok(n.tradfi / n.all > 0.25, `${n.tradfi} of ${n.all} rounds are TradFi`);
    for (const coin of ['BTC', 'ETH', 'HYPE']) assert.ok(manifest.byCoin[coin] >= 50, `${coin}: ${manifest.byCoin[coin]}`);
    assert.equal(manifest.rule, 3);
  });

  test(`${year}: a round's longer timeframes reach 48 candles back, join on to its own candles, and hold nothing of the round`, () => {
    const want = { '15m': ['1h', '4h', '1d'], '1h': ['4h', '1d'], '4h': ['1d'] }, per = { '15m': 1, '1h': 4, '4h': 16, '1d': 96 };
    let have = 0, all = 0;
    for (const s of sets) {
      for (const r of s.rounds) {
        for (const id of Object.keys(r.wide)) assert.ok(want[r.tf].includes(id), `${s.day} ${r.tf}: ${id}`);
        all += want[r.tf].length;
        for (const [id, w] of Object.entries(r.wide)) {
          const at = `${s.day} ${r.tf} in ${id}`;
          have += 1;
          assert.equal(w.k, per[id] / per[r.tf], at);
          assert.equal(w.older.length, manifest.depth, at);
          assert.ok(Number.isInteger(w.off) && w.off >= 1 && w.off <= w.k, at);
          assert.equal(w.head === null, w.off === w.k, `${at}: a head only where the round begins inside a long candle`);
          const list = w.head ? [...w.older, w.head] : w.older;
          for (const [o, h, l, c, v] of list) assert.ok(l > 0 && h >= Math.max(o, c) - 1e-9 && l <= Math.min(o, c) + 1e-9 && v >= 0, at);
          // Each candle opens about where the one before it closed: they are one market, on the round's scale.
          const next = [...list.slice(1).map((b) => b[0]), r.bars[0][0]], typical = r.bars.slice(0, HIST).reduce((a, b) => a + b[1] - b[2], 0) / HIST;
          list.forEach((b, i) => assert.ok(Math.abs(next[i] - b[3]) <= 6 * typical * Math.sqrt(w.k), `${at}: candle ${i} closes at ${b[3]}, the next opens at ${next[i]}`));
        }
      }
    }
    assert.ok(have / all > 0.8, `${have} of ${all} longer timeframes are there`);
  });

  test(`${year}: every round says what was known beside it, in general words, with the numbers kept for the reveal`, () => {
    const allowed = { fund: [[1, -1, 0, null], [0, 1, 2, 3]], opt: [[1, 0, -1, null]], pos: [[1, 0, -1, 2, null], [1, 0, -1], [1, 0, -1, 2]], take: [[1, 0, -1, null]] };
    const lesson = JSON.parse(readFileSync(join(dir, 'lesson.json'), 'utf8')).rounds;
    const n = { all: 0, funding: 0, positions: 0, options: 0, hours: 0, due: 0 };
    for (const s of [...sets, { day: 'lesson', rounds: lesson }]) {
      for (const r of s.rounds) {
        const at = `${s.day} ${r.tf}`, m = r.more;
        n.all += 1;
        assert.ok(m, `${at}: a background`);
        for (const [key, cols] of Object.entries(allowed)) {
          const list = m[key];
          assert.ok(Array.isArray(list) && list.length >= 1 && list[0][0] === 0, `${at} ${key}: said from the start`);
          list.forEach((e, i) => {
            assert.ok(Number.isInteger(e[0]) && e[0] <= PLAY && (i === 0 || e[0] > list[i - 1][0]), `${at} ${key}: in the order of the candles`);
            if (e[1] === null) return assert.equal(e.length, 2, `${at} ${key}`);
            assert.equal(e.length, cols.length + 1, `${at} ${key}`);
            cols.forEach((ok, c) => assert.ok(ok.includes(e[c + 1]), `${at} ${key}: ${JSON.stringify(e)}`));
          });
        }
        // A TradFi round says what kind of market it is and whether the market behind it is open; a coin says neither.
        assert.equal('cls' in m, r.truth.kind === 'tradfi', at);
        if (m.cls) {
          assert.ok(['stocks', 'indexes', 'metals', 'energy'].includes(m.cls), at);
          assert.equal(m.hours[0][0], 0, at);
          for (const [, why] of m.hours) assert.ok(why === '' || /^(its|the|a) [a-zA-Z :]+$/.test(why), `${at}: ${why}`);
          n.hours += 1;
        } else assert.ok(!('hours' in m), at);
        // Whatever the round says while it runs holds no number: no rate, no price, no date.
        for (let k = 0; k <= PLAY; k += 7) {
          for (const l of More.lines(m, k)) assert.doesNotMatch(l.text, /\d|undefined|NaN/, `${at} after ${k}: ${l.text}`);
        }
        if (m.fund.some((e) => e[1] !== null)) n.funding += 1;
        if (m.pos.some((e) => e[1] !== null) || m.take.some((e) => e[1] !== null)) n.positions += 1;
        if (m.opt.some((e) => e[1] !== null)) {
          n.options += 1;
          assert.ok(['BTC', 'ETH'].includes(r.truth.coin), `${at}: options are stored for Bitcoin and Ethereum only`);
        }
        // The reveal's own sentences, and what fell due while the round ran.
        assert.ok(Array.isArray(r.truth.facts) && r.truth.facts.length <= 3, at);
        for (const f of r.truth.facts) assert.match(f, /^(Funding at the start: |Positions at the start \(Binance\): |Volatility priced in \(Deribit DVOL\): ).*\.$/, `${at}: ${f}`);
        for (const f of r.truth.facts) assert.doesNotMatch(f, /undefined|NaN|Infinity/, `${at}: ${f}`);
        if (r.truth.due) {
          n.due += r.truth.due.length;
          for (const [k, pays, paid] of r.truth.due) assert.ok(Number.isInteger(k) && k >= 1 && k <= PLAY && [1, 0, -1].includes(pays) && paid >= 0 && paid < 0.05, `${at}: ${k} ${pays} ${paid}`);
        }
      }
    }
    // Most of the year has something real to say: funding nearly everywhere, positions from the day they were published.
    assert.ok(n.funding / n.all > 0.85, `${n.funding} of ${n.all} rounds have funding`);
    assert.ok(n.positions / n.all > 0.85, `${n.positions} of ${n.all} rounds have positions`);
    assert.ok(n.options > 50, `${n.options} rounds have the options' volatility`);
    assert.ok(n.hours > 250 && n.due > 1000, `${n.hours} with hours, ${n.due} settlements due`);
    assert.deepEqual(manifest.background.rounds, { funding: n.funding, positions: n.positions, options: n.options, hours: n.hours });
  });

  test(`${year}: the lesson's chart is a fourth kind of round: well known, never a day's, and sharing no candle with one`, () => {
    const lesson = JSON.parse(readFileSync(join(dir, 'lesson.json'), 'utf8'));
    assert.equal(lesson.lesson, true);
    assert.equal(lesson.rounds.length, 1);
    const r = lesson.rounds[0];
    assert.equal(r.tf, '15m');
    assert.ok(['BTC', 'ETH'].includes(r.truth.coin));
    assert.equal(r.bars.length, HIST + PLAY);
    const from = walk(stamp(r.truth.from), -HIST, TF_MS[r.tf], r.truth.kind), to = stamp(r.truth.to);
    for (const s of sets) {
      for (const x of s.rounds) {
        if (x.truth.coin !== r.truth.coin) continue;
        const a = walk(stamp(x.truth.from), -HIST, TF_MS[x.tf], x.truth.kind), b = stamp(x.truth.to);
        assert.ok(b <= from || a >= to, `the lesson and ${s.day} ${x.tf} overlap`);
      }
    }
    // A first plan starts sound: the suggested stop, long or short, is neither inside the noise nor too far.
    assert.ok(M.setupThere(r.bars.slice(0, HIST)));
    for (const side of ['long', 'short']) {
      const m = new M.Round(r, 'no_add');
      assert.equal(m.stage, 'choose');
      assert.ok(m.aim(side));
      const away = Math.abs(m.planEntry - m.stopPx) / m.typical();
      assert.ok(away >= 1.5 * M.MIN_STOP && away <= 0.75 * M.MAX_STOP, `${side}: the stop starts ${away.toFixed(1)} candles away`);
    }
  });

  test(`${year}: every round says when it stops to ask and which ghost it draws, from the seed alone`, () => {
    const picks = new Set();
    for (const s of sets) {
      for (const r of s.rounds) {
        const at = `${s.day} ${r.tf}`, [a, b, c] = r.pauses;
        assert.equal(r.pauses.length, 3, at);
        assert.ok(a >= 6 && a <= 10 && b >= 20 && b <= 29 && c >= 46 && c <= 61, `${at}: ${r.pauses}`);
        assert.ok(Number.isInteger(r.pick) && r.pick >= 0 && r.pick < 6, at);
        picks.add(r.pick);
      }
    }
    assert.equal(picks.size, 6);
  });

  test(`${year}: every chart can be played to an end, long and short, and the round is judged and rated`, () => {
    let trades = 0, stopped = 0, asked = 0;
    for (const s of sets) {
      for (const r of s.rounds) {
        for (const side of ['long', 'short']) {
          const m = new M.Round(r, M.GHOSTS[r.pick % 3], { takeR: 1.5, hold: 30, rounds: 5 });
          assert.ok(m.aim(side), `${s.day} ${r.tf} ${side}`);
          assert.ok(m.setTarget(m.planEntry + (side === 'long' ? 1 : -1) * 2 * m.oneRAimed));
          assert.ok(m.go([]));
          for (let i = 0; i < 400 && m.stage !== 'reveal'; i++) {
            if (m.stage === 'paused') asked += 1, m.goOn();
            else if (!m.in) m.toEnd();
            else m.step();
          }
          const o = m.result;
          assert.ok(o, `${s.day} ${r.tf} ${side}: never ended`);
          assert.ok(Number.isFinite(o.youR) && o.youR >= -8 && o.youR <= 8, `${s.day} ${r.tf} ${side}: ${o.youR}`);   // a gap fills past the stop or the target
          assert.ok(Number.isFinite(o.ghostR) && o.score.score >= 0 && o.score.score <= 1);
          assert.ok(['stop', 'target', 'time'].includes(o.out));
          const e = M.entryOf(m, 0), to = M.rateEntry(M.newRating(), e);
          assert.ok(Number.isFinite(to.r) && Math.abs(to.r - 1200) <= 40 && to.rounds === 1);
          trades += 1;
          if (o.out === 'stop') stopped += 1;
        }
      }
    }
    assert.equal(trades, 2196);
    assert.ok(stopped > 600 && stopped < 1800, `${stopped} of ${trades} were stopped`);
    assert.ok(asked > 2000, `the rounds stopped to ask ${asked} times`);
  });
}

// ---- which day may be asked for

const at = (iso) => Date.parse(iso);

test('the gate: today and the days behind it this year, never a day that has not begun anywhere', () => {
  const noon = at('2027-03-10T12:00:00Z');   // already 02:00 on the 11th at UTC+14
  assert.equal(dailyGate('2027-03-10', noon), null);
  assert.equal(dailyGate('2027-01-01', noon), null);
  assert.equal(dailyGate('2027-03-11', noon), null);
  assert.equal(dailyGate('2027-03-12', noon), 'not yet');
  assert.equal(dailyGate('2027-12-31', noon), 'not yet');
  assert.equal(dailyGate('2027-03-11', at('2027-03-10T09:59:59Z')), 'not yet');
  assert.equal(dailyGate('2027-03-11', at('2027-03-10T10:00:00Z')), null);   // midnight at UTC+14
});

test('the gate: another year is closed, except the days that are still today somewhere', () => {
  const newYear = at('2028-01-01T05:00:00Z');   // the 1st at UTC+14, still the 31st at UTC-12
  assert.equal(dailyGate('2028-01-01', newYear), null);
  assert.equal(dailyGate('2027-12-31', newYear), null);
  assert.equal(dailyGate('2027-12-30', newYear), null);
  assert.equal(dailyGate('2027-12-29', newYear), 'gone');
  assert.equal(dailyGate('2027-06-01', newYear), 'gone');
  assert.equal(dailyGate('2026-06-01', at('2027-03-10T12:00:00Z')), 'gone');
  // The year before the first one: its last day is open by date, and has no sets to hand out.
  assert.equal(dailyGate('2026-12-31', at('2027-01-01T05:00:00Z')), null);
  assert.equal(dailyFolder(2026), null);
});

test('the gate: only a real date', () => {
  for (const bad of ['2027-02-30', '2027-13-01', 'nope', '2027-1-1', '../../package', '2027-01-01.json', '']) {
    assert.equal(dailyGate(bad, at('2027-03-10T12:00:00Z')), 'bad date', bad);
  }
});

test('a year with no sets of its own plays the newest before it, and never one from after it', () => {
  const dir = mkdtempSync(join(tmpdir(), 'daily-'));
  try {
    assert.equal(dailyFolder(2027, dir), null);
    for (const y of ['2027', '2029', 'notes']) mkdirSync(join(dir, y));
    assert.equal(dailyFolder(2026, dir), null);
    assert.equal(dailyFolder(2027, dir), join(dir, '2027'));
    assert.equal(dailyFolder(2028, dir), join(dir, '2027'));
    assert.equal(dailyFolder(2031, dir), join(dir, '2029'));
    assert.equal(dailyFolder(2027, join(dir, 'missing')), null);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// ---- over HTTP

let server, base;
before(async () => {
  server = app.listen(0);
  await new Promise((r) => server.once('listening', r));
  base = 'http://127.0.0.1:' + server.address().port;
});
after(() => new Promise((r) => server.close(r)));

test('GET /api/daily: what the gate refuses is refused with its reason', async () => {
  const far = `${new Date().getUTCFullYear() + 2}-01-01`;
  for (const [path, status, error] of [[far, 403, 'not yet'], ['2001-06-01', 404, 'gone'], ['2027-13-01', 400, 'bad date'], ['nope', 400, 'bad date']]) {
    const r = await fetch(`${base}/api/daily/${path}`);
    assert.equal(r.status, status, path);
    assert.deepEqual(await r.json(), { error }, path);
  }
});

test('GET /api/daily: today answers with the day\'s three charts, or says plainly that this year has none', async () => {
  const today = new Date().toISOString().slice(0, 10), year = Number(today.slice(0, 4));
  const r = await fetch(`${base}/api/daily/${today}`);
  if (!dailyFolder(year)) {
    assert.equal(r.status, 404);
    assert.deepEqual(await r.json(), { error: 'no sets' });
    return;
  }
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-type'), /application\/json/);
  const set = await r.json();
  assert.equal(set.date, today);
  assert.ok(set.n >= 1 && set.n <= set.of && (set.of === 365 || set.of === 366));
  assert.deepEqual(set.rounds.map((x) => x.tf), ['15m', '1h', '4h']);
  assert.equal(set.rounds[0].bars.length, HIST + PLAY);
});

test('GET /api/daily/lesson: the practice chart of "Learn to play", whatever the day', async () => {
  const r = await fetch(`${base}/api/daily/lesson`);
  if (!dailyFolder(new Date().getUTCFullYear())) return assert.equal(r.status, 404);
  assert.equal(r.status, 200);
  const set = await r.json();
  assert.equal(set.lesson, true);
  assert.equal(set.rounds.length, 1);
  assert.equal(set.rounds[0].bars.length, HIST + PLAY);
});

test('the game and its engine are served as a page and as modules', async () => {
  const page = await fetch(`${base}/play`);
  assert.equal(page.status, 200);
  assert.match(page.headers.get('content-type'), /text\/html/);
  const html = await page.text();
  assert.match(html, /<canvas/);
  assert.match(html, /What can I do with the chart\?/);
  assert.match(html, /id="learn"/);
  for (const m of ['app', 'engine', 'match', 'chart', 'store', 'fx', 'card', 'theme', 'more', 'learn']) {
    const r = await fetch(`${base}/assets/play/${m}.mjs`);
    assert.equal(r.status, 200, m);
    assert.match(r.headers.get('content-type'), /javascript/, m);
  }
  assert.equal((await fetch(`${base}/assets/play/play.css`)).status, 200);
  // The page's three faces are its own files: it asks no other site for a font.
  assert.doesNotMatch(html, /fonts\.googleapis|fonts\.gstatic/);
  for (const f of ['anybody', 'instrument-sans', 'jetbrains-mono']) {
    const r = await fetch(`${base}/assets/play/fonts/${f}.woff2`);
    assert.equal(r.status, 200, f);
    assert.match(r.headers.get('content-type'), /font\/woff2/, f);
  }
});

test('the sets are not served as files: a day is only reachable through the gate', async () => {
  for (const path of ['/data/daily/2027/12-31.json', '/daily/2027/12-31.json', '/data/daily/2027/manifest.json']) {
    assert.equal((await fetch(base + path)).status, 404, path);
  }
});
