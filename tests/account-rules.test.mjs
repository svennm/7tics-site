// The rules an account runs on, shared by the page and the server: what a name and a password may be, what a record
// holds, and how the records of two devices become one.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as A from '../public/assets/play/account.mjs';
import * as M from '../public/assets/play/match.mjs';
import * as Store from '../public/assets/play/store.mjs';
import { played, daysOf } from './lib/played.mjs';

const json = (x) => JSON.parse(JSON.stringify(x));

test('a name is 3 to 20 letters, digits, - or _, and not one the site would speak as', () => {
  for (const ok of ['sam', 'Sam_the-1st', 'a1b2c3', 'x'.repeat(20), '  padded  ']) assert.equal(A.nameProblem(ok), null, ok);
  assert.equal(A.nameProblem('ab'), 'short');
  assert.equal(A.nameProblem('x'.repeat(21)), 'long');
  for (const bad of ['sam smith', 'sam@home', 'sám', '<b>sam</b>', '___', '-_-']) assert.equal(A.nameProblem(bad), 'chars', bad);
  for (const bad of ['admin', 'Admin', 'SUPPORT', '7tics', 'guest', 'ghost']) assert.equal(A.nameProblem(bad), 'reserved', bad);
  assert.equal(A.nameKey(' Sam '), 'sam');
});

test('an email has the shape of one, and capitals do not tell two apart', () => {
  for (const ok of ['a@b.co', 'Sam.Smith+7tics@mail.example.com', 'x_y-z@sub.domain.io', "o'brien@ex.ie", '  padded@mail.example  ', 'sam@xn--e1afmkfd.xn--p1ai', `${'x'.repeat(64)}@b.co`]) {
    assert.equal(A.emailProblem(ok), null, ok);
  }
  for (const none of ['', '   ', null, undefined]) assert.equal(A.emailProblem(none), 'empty');
  assert.equal(A.emailProblem(`a@${'b'.repeat(250)}.co`), 'long');
  for (const bad of ['sam', 'a@b', '@b.co', 'a@@b.co', 'a b@c.co', 'a@b..co', '.a@b.co', 'a.@b.co', 'a..b@c.co', 'a@-b.co', 'a@b.c', 'a@b.c0m', `${'x'.repeat(65)}@b.co`,
    'a@b.co,c@d.co', '<a@b.co>', 'Sam <a@b.co>', 'a@b.co\nBcc: x@y.z', 'a@b.co\r\nx', 'a@[127.0.0.1]', 'ä@b.co']) {
    assert.equal(A.emailProblem(bad), 'shape', JSON.stringify(bad));
  }
  assert.equal(A.emailKey('  Sam.Smith@Mail.Example '), 'sam.smith@mail.example');
  assert.equal(A.emailKey('a@b.co\r\n'), 'a@b.co', 'what is around it is not part of it');
  assert.deepEqual([A.isEmail('sam@mail.example'), A.isEmail('sam'), A.isEmail('')], [true, false, false]);
  assert.equal(A.nameProblem('sam@mail.example'), 'chars', 'so a name is never taken for an email');
});

test('a password is 8 characters or more, and not the name, the email or one anyone would guess first', () => {
  for (const ok of ['correct horse', 'Tr1cky-pass', 'ünïcödé-pass', 'x'.repeat(198) + 'yz']) assert.equal(A.passwordProblem(ok, 'sam'), null, ok);
  assert.equal(A.passwordProblem('short1!', 'sam'), 'short');
  assert.equal(A.passwordProblem('x'.repeat(201) + 'yz', 'sam'), 'long');
  assert.equal(A.passwordProblem('Samantha', 'samantha'), 'name');
  assert.equal(A.passwordProblem('Sam.Smith@mail.example', 'sam', 'sam.smith@Mail.example'), 'name', 'the email');
  assert.equal(A.passwordProblem('Sam.Smith', 'sam', 'sam.smith@mail.example'), 'name', 'the part before the @');
  assert.equal(A.passwordProblem('sam.smith@mail.example', 'sam', 'other@mail.example'), null);
  for (const bad of ['password', 'PASSWORD', '12345678', 'qwertyuiop', 'aaaaaaaa', 'abababab']) assert.equal(A.passwordProblem(bad, 'sam'), 'common', bad);
  assert.equal(A.normPassword('ｐａｓｓ'), 'pass', 'the same characters however they were typed');
});

test('a round played by the game is kept exactly as it was played', () => {
  let n = 0;
  const seen = { passed: 0, unfilled: 0, traded: 0, faults: new Set() };
  for (const entries of played()) {
    const record = A.clean({ days: daysOf(entries) });
    const back = Object.values(record.days).flatMap((d) => d.rounds);
    assert.deepEqual(back, json(entries));
    assert.deepEqual(M.ratingOf(back), M.ratingOf(entries), 'and gives the same rating');
    assert.deepEqual(M.focus(back), M.focus(entries));
    assert.deepEqual(M.habits(back), M.habits(entries));
    for (const e of entries) {
      n += 1;
      if (e.unfilled) seen.unfilled += 1;
      else if (e.passed) seen.passed += 1;
      else seen.traded += 1;
      for (const f of e.faults) seen.faults.add(f);
    }
  }
  assert.ok(n >= 400 && seen.passed > 10 && seen.unfilled > 3 && seen.traded > 200, JSON.stringify({ n, ...seen, faults: seen.faults.size }));
  assert.equal(seen.faults.size, M.FAULTS.length);
});

test('a record holds finished rounds and nothing else', () => {
  const [e] = played()[0];
  const record = A.clean({
    v: 9, sound: true, owner: 'sam', name: 'sam',
    days: {
      '2027-01-03': { live: true, done: true, rounds: [e, { ...e, extra: '<script>', faults: ['made_up', 'over_risk'], youR: 1e9, ghost: 'boss', why: ['breakout', 'DROP TABLE', 7] }], pending: { i: 2, log: [[1, 'go']] }, note: 'x' },
      '2027-01-02': { live: 'yes', rounds: [e] },
      '2027-01-04': { live: true, rounds: [] },
      '2027-01-05': { live: true, rounds: [null, null] },
      '2027-01-07': { live: true, rounds: [e, null, e] },
      '2027-01-06': 'not a day',
      '2027-02-30': { live: true, rounds: [e] },
      tomorrow: { live: true, rounds: [e] },
    },
  });
  assert.deepEqual(Object.keys(record), ['v', 'days']);
  assert.deepEqual(Object.keys(record.days), ['2027-01-02', '2027-01-03', '2027-01-07'], 'days in order, only real dates with a finished round');
  assert.deepEqual(record.days['2027-01-07'].rounds, [json(e)], 'a day is played in order: nothing is kept past a chart that was not finished');
  assert.deepEqual(record.days['2027-01-02'], { live: false, done: false, rounds: [json(e)] });
  const d = record.days['2027-01-03'];
  assert.deepEqual(Object.keys(d), ['live', 'done', 'rounds']);
  assert.equal(d.done, false, 'done is three finished rounds, whatever was claimed');
  assert.deepEqual(Object.keys(d.rounds[1]), Object.keys(json(e)));
  assert.deepEqual(d.rounds[1].faults, ['over_risk']);
  assert.equal(d.rounds[1].youR, 1000);
  assert.equal(d.rounds[1].ghost, 'no_add');
  assert.deepEqual(d.rounds[1].why, ['breakout']);
  assert.equal(A.finished(record), 4);
  assert.equal(A.clean(null), null);
  assert.equal(A.clean({ days: [] }), null);
  assert.equal(A.clean({ days: Object.fromEntries(Array.from({ length: A.MOST_DAYS + 1 }, (_, i) => [new Date(Date.UTC(2027, 0, 1 + i)).toISOString().slice(0, 10), { rounds: [e] }])) }), null);
  assert.deepEqual(A.clean(A.clean({ days: daysOf(played()[1]) })), A.clean({ days: daysOf(played()[1]) }), 'cleaning twice changes nothing');
});

test('two devices become one record: every round of both, and the earlier play of a chart stands', () => {
  const [p, q] = played();
  const early = (e) => ({ ...e, t: p[0].t - 1000 });   // played before the other device's first chart
  const a = A.clean({ days: { '2027-01-01': { live: true, rounds: [p[0], p[1]] }, '2027-01-02': { live: true, rounds: [p[3], p[4], p[5]] } } });
  const b = A.clean({ days: { '2027-01-01': { live: false, rounds: [early(q[0]), q[1], q[2]] }, '2027-01-03': { live: true, rounds: [q[6]] } } });
  const all = A.merge(a, b);
  assert.deepEqual(Object.keys(all.days), ['2027-01-01', '2027-01-02', '2027-01-03']);
  assert.deepEqual(all.days['2027-01-01'].rounds, json([early(q[0]), p[1], q[2]]));
  assert.equal(all.days['2027-01-01'].done, true);
  assert.equal(all.days['2027-01-01'].live, false, 'the day is live if the device whose first chart stands opened it on its date');
  assert.deepEqual(all.days['2027-01-02'], a.days['2027-01-02']);
  assert.deepEqual(all.days['2027-01-03'], b.days['2027-01-03']);
  assert.ok(A.same(A.merge(b, a), all), 'whichever way round');
  assert.ok(A.same(A.merge(all, a), all) && A.same(A.merge(all, b), all) && A.same(A.merge(all, all), all), 'and again changes nothing');
  assert.ok(A.same(A.merge(a, A.empty()), a) && A.same(A.merge(A.empty(), a), a));
  assert.deepEqual(Object.keys(A.news(all, a)), ['2027-01-01', '2027-01-03'], 'what a has to be sent to hold it all');
  assert.deepEqual(A.news(all, all), {});
});

test('merging is the same in any order and any grouping, on real records with shared days', () => {
  const cut = (entries, keep) => A.clean({ days: Object.fromEntries(Object.entries(daysOf(entries)).map(([k, d], i) => [k, { ...d, live: (i + keep) % 3 > 0, rounds: d.rounds.filter((_, j) => (i + j + keep) % 4 > 0) }])) });
  const [p, q, r] = played();
  const a = cut(p, 0), b = cut(q, 1), c = cut(r, 2);
  const abc = A.merge(A.merge(a, b), c);
  for (const other of [A.merge(a, A.merge(b, c)), A.merge(A.merge(c, a), b), A.merge(b, A.merge(c, a)), A.merge(A.merge(c, b), a)]) assert.ok(A.same(other, abc));
  assert.ok(A.finished(abc) >= Math.max(A.finished(a), A.finished(b), A.finished(c)));
  // Two plays in the same millisecond: still one answer.
  const e = p[0], f = { ...q[0], t: e.t };
  const x = A.clean({ days: { '2027-01-01': { live: true, rounds: [e] } } }), y = A.clean({ days: { '2027-01-01': { live: false, rounds: [f] } } });
  assert.ok(A.same(A.merge(x, y), A.merge(y, x)));
  // The same play on both, opened live on one: live.
  const z = A.clean({ days: { '2027-01-01': { live: false, rounds: [e] } } });
  assert.equal(A.merge(x, z).days['2027-01-01'].live, true);
  assert.equal(A.merge(z, x).days['2027-01-01'].live, true);
});

test('a record goes into a device\'s store beside what the device keeps for itself', () => {
  const [p, q] = played();
  const state = { ...Store.load({ getItem: () => null }), sound: true, speed: 2 };
  state.days['2027-01-01'] = { live: true, rounds: [p[0]], pending: { i: 1, log: [[3, 'go']] }, done: false };
  state.days['2027-01-02'] = { live: true, rounds: [p[3]], pending: { i: 1, log: [] }, done: false };
  state.days['2027-01-09'] = { live: true, rounds: [], pending: { i: 0, log: [] }, done: false };
  const mine = A.carried(state);
  assert.deepEqual(Object.keys(mine.days), ['2027-01-01', '2027-01-02'], 'only days with a finished round are an account\'s');
  assert.deepEqual(Object.keys(mine), ['v', 'days']);
  for (const d of Object.values(mine.days)) assert.deepEqual(Object.keys(d), ['live', 'done', 'rounds'], 'no round in progress, no switches');
  const theirs = A.clean({ days: { '2027-01-02': { live: true, rounds: [{ ...q[0], t: p[3].t - 5 }, q[1], q[2]] }, '2027-01-05': { live: false, rounds: [q[3]] } } });
  A.adopt(state, A.merge(mine, theirs));
  assert.equal(state.sound, true);
  assert.equal(state.speed, 2);
  assert.deepEqual(state.days['2027-01-01'].pending, { i: 1, log: [[3, 'go']] }, 'a round in progress stays');
  assert.equal(state.days['2027-01-02'].pending, null, 'unless that chart was finished elsewhere');
  assert.equal(state.days['2027-01-02'].done, true);
  assert.deepEqual(state.days['2027-01-05'], { live: false, rounds: json([q[3]]), pending: null, done: false });
  assert.deepEqual(state.days['2027-01-09'].pending, { i: 0, log: [] });
  assert.ok(A.same(A.carried(state), A.merge(mine, theirs)));
  assert.equal(Store.timeline(state).length, 5, 'and the store reads it as its own: one chart was played on both');
});

// A server that keeps one record, as the site's does, behind the page's fetch.
function server(record = A.empty(), rev = 0) {
  const s = { record, rev, gets: 0, puts: 0, between: null };
  s.fetch = async (url, init = {}) => {
    const answer = (status, body) => ({ ok: status < 300, status, json: async () => body });
    if (!url.endsWith('/api/account/record')) return answer(404, {});
    if (s.signedOut) return answer(401, { error: 'signed_out' });
    if ((init.method ?? 'GET') === 'GET') {
      s.gets += 1;
      const body = { rev: s.rev, record: json(s.record) };
      if (s.between) {   // another device writes after this one has read
        s.record = A.merge(s.record, s.between);
        s.rev += 1;
        s.between = null;
      }
      return answer(200, body);
    }
    s.puts += 1;
    const all = A.merge(s.record, A.clean({ days: JSON.parse(init.body).days }));
    if (!A.same(all, s.record)) {
      s.record = all;
      s.rev += 1;
    }
    return answer(200, { rev: s.rev });
  };
  return s;
}

test('syncing leaves the device and the account with the same record', async () => {
  const [p, q, r] = played();
  const mine = A.clean({ days: daysOf(p.slice(0, 7)) });
  const s = server();
  let got = await A.sync(mine, { fetch: s.fetch });
  assert.ok(A.same(got.record, mine) && A.same(s.record, mine));
  assert.deepEqual([got.rev, got.sent, s.gets, s.puts], [1, true, 1, 1]);
  got = await A.sync(mine, { fetch: s.fetch });
  assert.deepEqual([got.rev, got.sent, s.gets, s.puts], [1, false, 2, 1], 'nothing new: nothing sent');

  const other = A.clean({ days: daysOf(q.slice(0, 5), '2027-01-02') });
  const t = server(other, 4);
  got = await A.sync(mine, { fetch: t.fetch });
  assert.ok(A.same(got.record, A.merge(mine, other)) && A.same(t.record, got.record));
  assert.equal(got.rev, 5);

  // Another device writes between this one's read and its write: its rounds are picked up too.
  const u = server(other, 4);
  u.between = A.clean({ days: daysOf(r.slice(0, 3), '2027-03-01') });
  got = await A.sync(mine, { fetch: u.fetch });
  assert.ok(A.same(got.record, u.record));
  assert.ok(got.record.days['2027-03-01'] && got.record.days['2027-01-01'] && got.record.days['2027-01-03']);
  assert.deepEqual([u.gets, u.puts], [2, 1]);

  // A device with nothing yet takes the account's record and sends nothing.
  const v = server(other, 4);
  got = await A.sync(A.empty(), { fetch: v.fetch });
  assert.ok(A.same(got.record, other));
  assert.deepEqual([got.sent, v.puts], [false, 0]);
});

test('the page is told plainly what went wrong', async () => {
  const s = server();
  s.signedOut = true;
  await assert.rejects(A.sync(A.empty(), { fetch: s.fetch }), (e) => e instanceof A.AccountError && e.what === 'signed_out');
  await assert.rejects(A.sync(A.empty(), { fetch: async () => { throw new TypeError('network'); } }), (e) => e.what === 'offline');
  const says = (status, body) => ({ fetch: async () => ({ ok: status < 300, status, json: async () => body }) });
  await assert.rejects(A.signUp('sam@mail.example', 'sam', 'a good password', says(409, { error: 'taken' })), (e) => e.what === 'taken');
  await assert.rejects(A.signUp('sam@mail.example', 'sam', 'a good password', says(409, { error: 'email_taken' })), (e) => e.what === 'email_taken');
  await assert.rejects(A.signUp('sam', 'sam', 'a good password', says(400, { error: 'email', why: 'shape' })), (e) => e.what === 'email' && e.why === 'shape');
  await assert.rejects(A.signUp('sam@mail.example', 'sam', 'short', says(400, { error: 'password', why: 'short' })), (e) => e.what === 'password' && e.why === 'short');
  await assert.rejects(A.forgot('sam@mail.example', says(503, { error: 'no_mail' })), (e) => e.what === 'no_mail');
  await assert.rejects(A.reset('t'.repeat(43), 'a good password', says(410, { error: 'expired' })), (e) => e.what === 'expired');
  await assert.rejects(A.resetCheck('t'.repeat(43), says(410, { error: 'expired' })), (e) => e.what === 'expired');
  await assert.rejects(A.logIn('sam', 'wrong password', says(401, { error: 'no_match' })), (e) => e.what === 'no_match');
  await assert.rejects(A.logIn('sam', 'wrong password', says(429, { error: 'busy' })), (e) => e.what === 'busy');
  await assert.rejects(A.logIn('sam', 'x', says(502, null)), (e) => e.what === 'failed');
  const sam = { name: 'Sam', email: 'sam@mail.example' };
  assert.deepEqual(await A.me(says(200, { on: true, mail: true, user: sam })), { on: true, mail: true, user: sam });
  assert.deepEqual(await A.me(says(200, { on: true, user: null })), { on: true, mail: false, user: null }, 'no word about mail: no mail');
  assert.deepEqual(await A.me(says(200, { on: false })), { on: false, mail: false, user: null });
  assert.deepEqual(await A.me(says(404, null)), { on: false, mail: false, user: null }, 'a server without accounts is a site without them');
  assert.deepEqual(await A.logIn('sam', 'a good password', says(200, { user: { name: 'Sam' } })), { name: 'Sam' });
});
