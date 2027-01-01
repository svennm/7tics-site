// /api/account, over HTTP, as the page uses it: sign up, log in, log out, the record of one player on two devices.
import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { accountRoutes, hashPassword, checkPassword, limiter } from '../lib/account-api.mjs';
import { memoryStore } from '../lib/account-store.mjs';
import * as A from '../public/assets/play/account.mjs';
import { played, daysOf } from './lib/played.mjs';

const CHEAP = { ln: 10, r: 8, p: 1 };   // the tests' hashes: the same code, a thousandth of the work
const DAY = 24 * 3600 * 1000;
const sha = (t) => createHash('sha256').update(t).digest('hex');

// A site with accounts on its own port. `clock.t`: its time, which a test may move.
async function site(options = {}) {
  const store = 'store' in options ? options.store : memoryStore();
  const clock = { t: Date.parse('2027-03-01T12:00:00Z') };
  const app = express();
  app.use('/api/account', accountRoutes({ store, cost: CHEAP, now: () => clock.t, ...options }));
  const server = await new Promise((ok) => {
    const s = app.listen(0, '127.0.0.1', () => ok(s));
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  // A browser, as far as these calls go: it keeps the cookie it is given and sends it back.
  const browser = () => {
    const b = { cookie: null, last: null };
    b.fetch = async (url, init = {}) => {
      const headers = { ...(init.headers ?? {}) };
      if (b.cookie) headers.cookie = `sid7=${b.cookie}`;
      const r = await fetch(url, { ...init, headers });
      for (const c of r.headers.getSetCookie()) {
        b.last = c;
        const v = /^sid7=([^;]*)/.exec(c)?.[1];
        if (v !== undefined) b.cookie = v || null;
      }
      return r;
    };
    b.opts = { fetch: b.fetch, base };
    b.ask = async (method, path, body, headers = {}) => {
      const r = await b.fetch(`${base}/api/account${path}`, { method, headers: body === undefined ? headers : { 'Content-Type': 'application/json', ...headers }, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body) });
      return { status: r.status, body: await r.json().catch(() => null), headers: r.headers };
    };
    return b;
  };
  return { store, clock, base, browser, close: () => new Promise((ok) => server.close(ok)) };
}
const what = (w) => (e) => e instanceof A.AccountError && e.what === w;

test('a password is kept as a salted hash and checked against it', async () => {
  const a = await hashPassword('correct horse battery'), b = await hashPassword('correct horse battery');
  assert.match(a, /^scrypt\$15\$8\$3\$[\w-]{22}\$[\w-]{43}$/);
  assert.notEqual(a, b, 'its own salt each time');
  assert.ok(!a.includes('correct'));
  assert.equal(await checkPassword('correct horse battery', a), true);
  assert.equal(await checkPassword('correct horse batterz', a), false);
  assert.equal(await checkPassword('ｐａｓｓword-9', await hashPassword('password-9', CHEAP)), true, 'the same characters however they were typed');
  for (const junk of ['', 'plain', 'scrypt$15$8$3$c2FsdA', 'scrypt$99$8$3$c2FsdA$aGFzaA', 'md5$1$1$1$a$b']) assert.equal(await checkPassword('x', junk), false);
});

test('a limit lets so many through a window, counted by who asks', () => {
  let t = 0;
  const l = limiter(3, 1000, () => t);
  assert.deepEqual([l.take('a'), l.take('a'), l.take('a'), l.take('a'), l.take('b')], [true, true, true, false, true]);
  t = 999;
  assert.equal(l.take('a'), false);
  t = 1000;
  assert.equal(l.take('a'), true, 'a new window');
});

test('without a store the site says it keeps no accounts', async () => {
  const s = await site({ store: null });
  try {
    const b = s.browser();
    assert.deepEqual((await b.ask('GET', '')).body, { on: false, user: null });
    assert.deepEqual(await A.me(b.opts), { on: false, user: null });
    const r = await b.ask('POST', '/signup', { name: 'sam', password: 'a good password' });
    assert.deepEqual([r.status, r.body], [503, { error: 'off' }]);
    await assert.rejects(A.sync(A.empty(), b.opts), what('off'));
  } finally {
    await s.close();
  }
});

test('signing up makes the player and logs this browser in', async () => {
  const s = await site();
  try {
    const b = s.browser();
    assert.deepEqual(await A.me(b.opts), { on: true, user: null });
    for (const [name, password, error, why] of [['ab', 'a good password', 'name', 'short'], ['sam smith', 'a good password', 'name', 'chars'], ['admin', 'a good password', 'name', 'reserved'],
      ['sam', 'short', 'password', 'short'], ['sam', 'password', 'password', 'common'], ['samantha', 'Samantha', 'password', 'name'], ['sam', 12345678, 'password', 'short'], ['sam', undefined, 'password', 'short']]) {
      const r = await b.ask('POST', '/signup', { name, password });
      assert.deepEqual([r.status, r.body], [400, { error, why }], `${name} / ${password}`);
    }
    assert.equal(await s.store.countUsers(), 0);
    await assert.rejects(A.signUp('sam', 'short', b.opts), (e) => e.what === 'password' && e.why === 'short');

    const r = await b.ask('POST', '/signup', { name: ' Sam ', password: 'a good password' });
    assert.deepEqual([r.status, r.body], [201, { user: { name: 'Sam' } }]);
    assert.equal(r.headers.get('cache-control'), 'no-store');
    assert.match(b.last, /^sid7=[\w-]{43}; Max-Age=31536000; Path=\/; Expires=[^;]+; HttpOnly; SameSite=Lax$/, 'a cookie the page itself cannot read');
    assert.deepEqual(await A.me(b.opts), { on: true, user: { name: 'Sam' } });

    const kept = await s.store.userByKey('sam');
    assert.match(kept.pass, /^scrypt\$/);
    assert.ok(!JSON.stringify(kept).includes('a good password'), 'the password itself is not kept');
    assert.equal(await s.store.session(b.cookie), null, 'nor is the cookie');
    assert.equal((await s.store.session(sha(b.cookie))).userId, kept.id, 'only its hash');

    for (const name of ['sam', 'SAM', 'Sam']) await assert.rejects(A.signUp(name, 'another password', s.browser().opts), what('taken'));
    assert.equal(await s.store.countUsers(), 1);
    assert.deepEqual(await A.signUp('Kim', 'a good password', s.browser().opts), { name: 'Kim' });
  } finally {
    await s.close();
  }
});

test('over https the cookie is for https only', async () => {
  const s = await site();
  try {
    const b = s.browser();
    await b.ask('POST', '/signup', { name: 'sam', password: 'a good password' }, { 'x-forwarded-proto': 'https' });
    assert.match(b.last, /; HttpOnly; Secure; SameSite=Lax$/);
  } finally {
    await s.close();
  }
});

test('logging in needs the name and its password, and says no more than that when it fails', async () => {
  const s = await site();
  try {
    await A.signUp('Sam', 'a good password', s.browser().opts);
    const b = s.browser();
    const wrong = await b.ask('POST', '/login', { name: 'sam', password: 'a bad password' });
    const nobody = await b.ask('POST', '/login', { name: 'nobody', password: 'a good password' });
    assert.deepEqual([wrong.status, wrong.body], [401, { error: 'no_match' }]);
    assert.deepEqual([nobody.status, nobody.body], [wrong.status, wrong.body], 'a wrong password and an unknown name read the same');
    for (const body of [{}, { name: 'sam' }, { name: 'sam', password: 7 }, { name: 'x'.repeat(65), password: 'a good password' }, { name: 'sam', password: 'x'.repeat(1001) }]) assert.equal((await b.ask('POST', '/login', body)).status, 401);
    assert.equal(b.cookie, null);
    assert.deepEqual(await A.me(b.opts), { on: true, user: null });

    assert.deepEqual(await A.logIn('SAM', 'a good password', b.opts), { name: 'Sam' }, 'capitals in the name do not matter, the name comes back as it was made');
    assert.deepEqual(await A.me(b.opts), { on: true, user: { name: 'Sam' } });

    const was = b.cookie;
    await A.logOut(b.opts);
    assert.equal(b.cookie, null, 'the cookie is taken back');
    assert.deepEqual(await A.me(b.opts), { on: true, user: null });
    b.cookie = was;
    assert.deepEqual(await A.me(b.opts), { on: true, user: null }, 'and a copy of it is worth nothing');
    await assert.rejects(A.sync(A.empty(), b.opts), what('signed_out'));
  } finally {
    await s.close();
  }
});

test('guessing is slowed: so many tries at a name, so many sign-ups from one place', async () => {
  const s = await site({ limits: { loginsName: 4, signupsVisitor: 2 } });
  try {
    await A.signUp('Sam', 'a good password', s.browser().opts);
    const b = s.browser();
    for (let i = 0; i < 4; i++) await assert.rejects(A.logIn('sam', `guess number ${i}`, b.opts), what('no_match'));
    await assert.rejects(A.logIn('sam', 'a good password', b.opts), what('busy'), 'even the right one has to wait now');
    s.clock.t += 16 * 60 * 1000;
    assert.deepEqual(await A.logIn('sam', 'a good password', b.opts), { name: 'Sam' });

    await A.signUp('two', 'a good password', s.browser().opts);
    await assert.rejects(A.signUp('three', 'a good password', s.browser().opts), what('busy'));
    await assert.rejects(A.signUp('Sam', 'a good password', s.browser().opts), what('taken'), 'a taken name is still told');
    assert.equal(await s.store.countUsers(), 2);
  } finally {
    await s.close();
  }
});

test('one player on two devices: every round of both, the earlier play of a chart stands', async () => {
  const s = await site();
  try {
    const [p, q] = played();
    const phone = s.browser(), laptop = s.browser();
    assert.equal((await phone.ask('GET', '/record')).status, 401, 'a guest has no record here');
    assert.equal((await phone.ask('PUT', '/record', { days: daysOf(p.slice(0, 3)) })).status, 401);

    // Played as a guest on the phone, then signed up there.
    const onPhone = A.clean({ days: daysOf(p.slice(0, 7), '2027-02-20') });
    await A.signUp('Sam', 'a good password', phone.opts);
    assert.deepEqual((await phone.ask('GET', '/record')).body, { rev: 0, record: A.empty() });
    let got = await A.sync(onPhone, phone.opts);
    assert.deepEqual([got.rev, got.sent], [1, true]);

    // Logged in on the laptop, which had played two of the same days as a guest, one of them earlier.
    const early = { ...q[0], t: p[0].t - 1000 };
    const onLaptop = A.clean({ days: { '2027-02-20': { live: false, rounds: [early, q[1]] }, '2027-02-21': { live: true, rounds: [{ ...q[3], t: p[3].t + 1000 }] }, '2027-02-25': { live: true, rounds: [q[9]] } } });
    await A.logIn('sam', 'a good password', laptop.opts);
    got = await A.sync(onLaptop, laptop.opts);
    const both = A.merge(onPhone, onLaptop);
    assert.ok(A.same(got.record, both));
    assert.deepEqual(got.record.days['2027-02-20'].rounds.map((e) => e.t), [early.t, p[1].t, p[2].t], 'the laptop played the first chart first');
    assert.equal(got.record.days['2027-02-21'].rounds[0].t, p[3].t, 'the phone played this one first');
    assert.equal(A.finished(got.record), 8);

    // Back on the phone it is all there, and nothing is sent again.
    got = await A.sync(onPhone, phone.opts);
    assert.ok(A.same(got.record, both));
    assert.deepEqual([got.rev, got.sent], [2, false]);
    assert.ok(A.same(A.clean((await s.store.record((await s.store.userByKey('sam')).id)).record), both));

    // A round finished on the phone a moment later goes up alone.
    const next = A.merge(both, A.clean({ days: { '2027-02-25': { live: true, rounds: [q[9], p[20]] } } }));
    let sent = null;
    got = await A.sync(next, { ...phone.opts, fetch: (url, init) => (init?.method === 'PUT' && (sent = JSON.parse(init.body)), phone.fetch(url, init)) });
    assert.deepEqual(Object.keys(sent.days), ['2027-02-25'], 'only the day that changed is sent');
    assert.equal(got.rev, 3);
  } finally {
    await s.close();
  }
});

test('the record takes finished rounds of days that have begun, and nothing else', async () => {
  const s = await site();
  try {
    const [p] = played();
    const b = s.browser();
    await A.signUp('Sam', 'a good password', b.opts);
    const put = (days) => b.ask('PUT', '/record', typeof days === 'string' ? days : { days });

    let r = await put({ '2027-03-01': { live: true, done: true, pending: { i: 1 }, note: '<script>', rounds: [{ ...p[0], extra: 1, faults: ['made_up'], youR: 1e12 }] } });
    assert.deepEqual([r.status, r.body], [200, { rev: 1 }]);
    const kept = (await b.ask('GET', '/record')).body.record;
    assert.deepEqual(Object.keys(kept.days['2027-03-01']), ['live', 'done', 'rounds']);
    assert.equal(kept.days['2027-03-01'].done, false);
    assert.deepEqual([kept.days['2027-03-01'].rounds[0].youR, kept.days['2027-03-01'].rounds[0].faults, 'extra' in kept.days['2027-03-01'].rounds[0]], [1000, [], false]);

    assert.equal((await put({ '2027-03-02': { live: true, rounds: [p[1]] } })).status, 200, 'tomorrow has begun somewhere on earth');
    assert.equal((await put({ '2027-03-03': { live: true, rounds: [p[1]] } })).status, 400, 'the day after has not');
    assert.equal((await put({ '2028-01-01': { live: true, rounds: [p[1]] } })).status, 400);
    for (const bad of [null, [], 7, true]) assert.equal((await put(bad)).status, 400, JSON.stringify(bad));
    assert.equal((await b.ask('PUT', '/record', {})).status, 400, 'no days at all');
    assert.equal((await put('{not json')).status, 400);
    assert.equal((await put(JSON.stringify({ days: { '2027-03-01': { rounds: [{ ...p[0], pad: 'x'.repeat(2_200_000) }] } } }))).status, 413, 'too large to be a record');
    assert.equal((await put({})).status, 200, 'no days: nothing to do');
    const zipped = await b.fetch(`${s.base}/api/account/record`, { method: 'PUT', headers: { 'Content-Type': 'application/json', 'Content-Encoding': 'gzip' }, body: gzipSync(JSON.stringify({ days: {} })) });
    assert.equal(zipped.status, 415, 'a compressed body is not unpacked');

    r = await put({ '2027-03-01': kept.days['2027-03-01'] });
    assert.deepEqual([r.status, r.body], [200, { rev: 2 }], 'what is already kept changes nothing');
    assert.equal((await b.ask('GET', '/record')).body.rev, 2);
    // A later play of a kept chart does not replace it.
    await put({ '2027-03-01': { live: true, rounds: [{ ...p[5], t: p[0].t + 5000 }] } });
    const after = (await b.ask('GET', '/record')).body;
    assert.deepEqual([after.rev, after.record.days['2027-03-01'].rounds[0].t], [2, p[0].t]);
  } finally {
    await s.close();
  }
});

test('a player sees their own record only', async () => {
  const s = await site();
  try {
    const [p, q] = played();
    const sam = s.browser(), kim = s.browser();
    await A.signUp('Sam', 'a good password', sam.opts);
    await A.signUp('Kim', 'another password', kim.opts);
    await A.sync(A.clean({ days: daysOf(p.slice(0, 6), '2027-02-01') }), sam.opts);
    await A.sync(A.clean({ days: daysOf(q.slice(0, 3), '2027-02-10') }), kim.opts);
    assert.deepEqual(Object.keys((await A.sync(A.empty(), sam.opts)).record.days), ['2027-02-01', '2027-02-02']);
    assert.deepEqual(Object.keys((await A.sync(A.empty(), kim.opts)).record.days), ['2027-02-10']);
  } finally {
    await s.close();
  }
});

test('a new password logs every other device out', async () => {
  const s = await site();
  try {
    const phone = s.browser(), laptop = s.browser();
    await A.signUp('Sam', 'a good password', phone.opts);
    await A.logIn('sam', 'a good password', laptop.opts);
    await assert.rejects(A.changePassword('not the password', 'a better password', phone.opts), what('no_match'));
    await assert.rejects(A.changePassword('a good password', 'short', phone.opts), (e) => e.what === 'password' && e.why === 'short');
    await assert.rejects(A.changePassword('a good password', 'a better password', s.browser().opts), what('signed_out'));
    await A.changePassword('a good password', 'a better password', phone.opts);
    assert.deepEqual(await A.me(phone.opts), { on: true, user: { name: 'Sam' } }, 'the device that changed it stays in');
    assert.deepEqual(await A.me(laptop.opts), { on: true, user: null });
    await assert.rejects(A.logIn('sam', 'a good password', laptop.opts), what('no_match'));
    assert.deepEqual(await A.logIn('sam', 'a better password', laptop.opts), { name: 'Sam' });
  } finally {
    await s.close();
  }
});

test('deleting an account takes the player, the sessions and the record', async () => {
  const s = await site();
  try {
    const [p] = played();
    const phone = s.browser(), laptop = s.browser();
    await A.signUp('Sam', 'a good password', phone.opts);
    await A.logIn('sam', 'a good password', laptop.opts);
    await A.sync(A.clean({ days: daysOf(p.slice(0, 3), '2027-02-01') }), phone.opts);
    const id = (await s.store.userByKey('sam')).id;
    await assert.rejects(A.deleteAccount('not the password', phone.opts), what('no_match'));
    assert.ok(await s.store.userById(id));
    await A.deleteAccount('a good password', phone.opts);
    assert.equal(phone.cookie, null);
    assert.equal(await s.store.userById(id), null);
    assert.equal(await s.store.record(id), null);
    assert.deepEqual(await A.me(laptop.opts), { on: true, user: null }, 'the other device is out too');
    await assert.rejects(A.logIn('sam', 'a good password', laptop.opts), what('no_match'));
    assert.deepEqual(await A.signUp('Sam', 'a new password', laptop.opts), { name: 'Sam' }, 'the name is free again');
    assert.deepEqual((await laptop.ask('GET', '/record')).body, { rev: 0, record: A.empty() }, 'and starts empty');
  } finally {
    await s.close();
  }
});

test('a session lasts a year from its last week of use, then has to log in again', async () => {
  const s = await site();
  try {
    const b = s.browser();
    await A.signUp('Sam', 'a good password', b.opts);
    const token = sha(b.cookie), first = (await s.store.session(token)).expires;
    assert.equal(first, s.clock.t + 365 * DAY);
    b.last = null;
    s.clock.t += 6 * DAY;
    await A.me(b.opts);
    assert.equal(b.last, null, 'within the week: left as it is');
    s.clock.t += 2 * DAY;
    assert.deepEqual(await A.me(b.opts), { on: true, user: { name: 'Sam' } });
    assert.match(b.last, /^sid7=[\w-]{43}; Max-Age=31536000/, 'after it: the cookie is given again for a year');
    assert.equal((await s.store.session(token)).expires, s.clock.t + 365 * DAY);
    s.clock.t += 365 * DAY + 1;
    assert.deepEqual(await A.me(b.opts), { on: true, user: null });
    assert.equal(await s.store.session(token), null, 'a session that ran out is not kept');
  } finally {
    await s.close();
  }
});

test('a page of another site cannot act for a logged-in player', async () => {
  const s = await site();
  try {
    const b = s.browser();
    await A.signUp('Sam', 'a good password', b.opts);
    const cross = { 'sec-fetch-site': 'cross-site' };
    for (const [method, path, body] of [['POST', '/logout', {}], ['POST', '/delete', { password: 'a good password' }], ['POST', '/password', { password: 'a good password', next: 'a better password' }], ['PUT', '/record', { days: {} }], ['POST', '/login', { name: 'sam', password: 'a good password' }]]) {
      assert.equal((await b.ask(method, path, body, cross)).status, 403, `${method} ${path}`);
    }
    assert.deepEqual(await A.me(b.opts), { on: true, user: { name: 'Sam' } }, 'still logged in, still there');
    assert.equal((await b.ask('POST', '/logout', {}, { 'sec-fetch-site': 'same-origin' })).status, 200);
    // A form on another site can post text, not JSON: that is no login either.
    const form = await b.fetch(`${s.base}/api/account/login`, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify({ name: 'sam', password: 'a good password' }) });
    assert.equal(form.status, 401);
    assert.equal(b.cookie, null);
  } finally {
    await s.close();
  }
});
