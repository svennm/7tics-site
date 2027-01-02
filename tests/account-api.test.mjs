// /api/account, over HTTP, as the page uses it: sign up, log in, log out, the record of one player on two devices.
import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { accountRoutes, hashPassword, checkPassword, limiter } from '../lib/account-api.mjs';
import { memoryStore } from '../lib/account-store.mjs';
import { memoryMailer } from '../lib/mailer.mjs';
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
// What the site says about itself and who is here, and a player as they are told about themselves.
const here = (user, mail = false) => ({ on: true, mail, user });
const mailOf = (name) => `${name.toLowerCase()}@mail.example`;
const is = (name, email = mailOf(name)) => ({ name, email });
// Signs a player up with the email that goes with the name in these tests.
const join = (name, password, opts) => A.signUp(mailOf(name), name, password, opts);
// The token in the link of the last mail sent.
const linkOf = (mail) => /#reset=([\w-]+)/.exec(mail.text)[1];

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
    assert.deepEqual((await b.ask('GET', '')).body, { on: false, mail: false, user: null });
    assert.deepEqual(await A.me(b.opts), { on: false, mail: false, user: null });
    const r = await b.ask('POST', '/signup', { email: 'sam@mail.example', name: 'sam', password: 'a good password' });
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
    assert.deepEqual(await A.me(b.opts), here(null));
    const e = 'sam@mail.example';
    for (const [email, name, password, error, why] of [[undefined, 'sam', 'a good password', 'email', 'empty'], ['sam', 'sam', 'a good password', 'email', 'shape'],
      ['sam@mail', 'sam', 'a good password', 'email', 'shape'], [`sam@${'m'.repeat(250)}.example`, 'sam', 'a good password', 'email', 'long'], [{ a: 1 }, 'sam', 'a good password', 'email', 'shape'],
      [e, 'ab', 'a good password', 'name', 'short'], [e, 'sam smith', 'a good password', 'name', 'chars'], [e, 'admin', 'a good password', 'name', 'reserved'], [e, e, 'a good password', 'name', 'chars'],
      [e, 'sam', 'short', 'password', 'short'], [e, 'sam', 'password', 'password', 'common'], [e, 'samantha', 'Samantha', 'password', 'name'], [e, 'sam', 'SAM@mail.example', 'password', 'name'],
      [e, 'sam', 12345678, 'password', 'short'], [e, 'sam', undefined, 'password', 'short']]) {
      const r = await b.ask('POST', '/signup', { email, name, password });
      assert.deepEqual([r.status, r.body], [400, { error, why }], `${email} / ${name} / ${password}`);
    }
    assert.equal(await s.store.countUsers(), 0);
    await assert.rejects(join('sam', 'short', b.opts), (e) => e.what === 'password' && e.why === 'short');

    const r = await b.ask('POST', '/signup', { email: ' Sam@Mail.example ', name: ' Sam ', password: 'a good password' });
    assert.deepEqual([r.status, r.body], [201, { user: { name: 'Sam', email: 'Sam@Mail.example' } }]);
    assert.equal(r.headers.get('cache-control'), 'no-store');
    assert.match(b.last, /^sid7=[\w-]{43}; Max-Age=31536000; Path=\/; Expires=[^;]+; HttpOnly; SameSite=Lax$/, 'a cookie the page itself cannot read');
    assert.deepEqual(await A.me(b.opts), here(is('Sam', 'Sam@Mail.example')));

    const kept = await s.store.userByKey('sam');
    assert.deepEqual([kept.email, kept.emailKey], ['Sam@Mail.example', 'sam@mail.example']);
    assert.match(kept.pass, /^scrypt\$/);
    assert.ok(!JSON.stringify(kept).includes('a good password'), 'the password itself is not kept');
    assert.equal(await s.store.session(b.cookie), null, 'nor is the cookie');
    assert.equal((await s.store.session(sha(b.cookie))).userId, kept.id, 'only its hash');

    for (const name of ['sam', 'SAM', 'Sam']) await assert.rejects(A.signUp('other@mail.example', name, 'another password', s.browser().opts), what('taken'));
    for (const email of ['sam@mail.example', 'SAM@MAIL.EXAMPLE']) await assert.rejects(A.signUp(email, 'Samuel', 'another password', s.browser().opts), what('email_taken'));
    assert.equal(await s.store.countUsers(), 1);
    assert.deepEqual(await join('Kim', 'a good password', s.browser().opts), is('Kim'));
  } finally {
    await s.close();
  }
});

test('over https the cookie is for https only', async () => {
  const s = await site();
  try {
    const b = s.browser();
    await b.ask('POST', '/signup', { email: 'sam@mail.example', name: 'sam', password: 'a good password' }, { 'x-forwarded-proto': 'https' });
    assert.match(b.last, /; HttpOnly; Secure; SameSite=Lax$/);
  } finally {
    await s.close();
  }
});

test('logging in needs the name or the email and the password, and says no more than that when it fails', async () => {
  const s = await site();
  try {
    await join('Sam', 'a good password', s.browser().opts);
    const b = s.browser();
    const wrong = await b.ask('POST', '/login', { id: 'sam', password: 'a bad password' });
    assert.deepEqual([wrong.status, wrong.body], [401, { error: 'no_match' }]);
    for (const id of ['nobody', 'nobody@mail.example', 'sam@mail.example.org']) {
      const nobody = await b.ask('POST', '/login', { id, password: 'a good password' });
      assert.deepEqual([nobody.status, nobody.body], [wrong.status, wrong.body], 'a wrong password, an unknown name and an unknown email read the same');
    }
    const wrongMail = await b.ask('POST', '/login', { id: 'sam@mail.example', password: 'a bad password' });
    assert.deepEqual([wrongMail.status, wrongMail.body], [wrong.status, wrong.body]);
    for (const body of [{}, { id: 'sam' }, { name: 'sam', password: 'a good password' }, { id: 'sam', password: 7 }, { id: 'x'.repeat(255), password: 'a good password' }, { id: 'sam', password: 'x'.repeat(1001) }]) {
      assert.equal((await b.ask('POST', '/login', body)).status, 401);
    }
    assert.equal(b.cookie, null);
    assert.deepEqual(await A.me(b.opts), here(null));

    assert.deepEqual(await A.logIn('SAM', 'a good password', b.opts), is('Sam'), 'capitals in the name do not matter, the name comes back as it was made');
    const c = s.browser();
    assert.deepEqual(await A.logIn(' SAM@Mail.Example ', 'a good password', c.opts), is('Sam'), 'the email logs in too, whatever its capitals');
    assert.deepEqual(await A.me(c.opts), here(is('Sam')));
    assert.deepEqual(await A.me(b.opts), here(is('Sam')));

    const was = b.cookie;
    await A.logOut(b.opts);
    assert.equal(b.cookie, null, 'the cookie is taken back');
    assert.deepEqual(await A.me(b.opts), here(null));
    b.cookie = was;
    assert.deepEqual(await A.me(b.opts), here(null), 'and a copy of it is worth nothing');
    await assert.rejects(A.sync(A.empty(), b.opts), what('signed_out'));
  } finally {
    await s.close();
  }
});

test('guessing is slowed: so many tries at a name, so many sign-ups from one place', async () => {
  const s = await site({ limits: { loginsName: 4, signupsVisitor: 2 } });
  try {
    await join('Sam', 'a good password', s.browser().opts);
    const b = s.browser();
    for (let i = 0; i < 4; i++) await assert.rejects(A.logIn('sam', `guess number ${i}`, b.opts), what('no_match'));
    await assert.rejects(A.logIn('sam', 'a good password', b.opts), what('busy'), 'even the right one has to wait now');
    s.clock.t += 16 * 60 * 1000;
    assert.deepEqual(await A.logIn('sam', 'a good password', b.opts), is('Sam'));

    await join('two', 'a good password', s.browser().opts);
    await assert.rejects(join('three', 'a good password', s.browser().opts), what('busy'));
    await assert.rejects(join('Sam', 'a good password', s.browser().opts), what('taken'), 'a taken name is still told');
    await assert.rejects(A.signUp('sam@mail.example', 'four', 'a good password', s.browser().opts), what('email_taken'), 'and a taken email');
    assert.equal(await s.store.countUsers(), 2);
    // Each email is its own count, as each name is.
    for (let i = 0; i < 4; i++) await assert.rejects(A.logIn('two@mail.example', `guess number ${i}`, b.opts), what('no_match'));
    await assert.rejects(A.logIn('two@mail.example', 'a good password', b.opts), what('busy'));
    assert.deepEqual(await A.logIn('two', 'a good password', b.opts), is('two'), 'the name has its own');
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
    await join('Sam', 'a good password', phone.opts);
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
    await join('Sam', 'a good password', b.opts);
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
    await join('Sam', 'a good password', sam.opts);
    await join('Kim', 'another password', kim.opts);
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
    await join('Sam', 'a good password', phone.opts);
    await A.logIn('sam', 'a good password', laptop.opts);
    await assert.rejects(A.changePassword('not the password', 'a better password', phone.opts), what('no_match'));
    await assert.rejects(A.changePassword('a good password', 'short', phone.opts), (e) => e.what === 'password' && e.why === 'short');
    await assert.rejects(A.changePassword('a good password', 'a better password', s.browser().opts), what('signed_out'));
    await A.changePassword('a good password', 'a better password', phone.opts);
    assert.deepEqual(await A.me(phone.opts), here(is('Sam')), 'the device that changed it stays in');
    assert.deepEqual(await A.me(laptop.opts), here(null));
    await assert.rejects(A.logIn('sam', 'a good password', laptop.opts), what('no_match'));
    assert.deepEqual(await A.logIn('sam', 'a better password', laptop.opts), is('Sam'));
  } finally {
    await s.close();
  }
});

test('a forgotten password is reset through a link mailed to the account, once, within the hour', async () => {
  const mailer = memoryMailer();
  const s = await site({ mailer, site: 'https://7tics.example/', limits: { resetsVisitor: 1000 } });
  try {
    const phone = s.browser(), laptop = s.browser(), lost = s.browser();
    await join('Sam', 'a good password', phone.opts);
    await A.logIn('sam', 'a good password', laptop.opts);
    assert.deepEqual(await A.me(lost.opts), here(null, true), 'the page is told a reset can be mailed');

    // The answer is the same whether or not the email has an account; only the account gets a mail.
    const unknown = await lost.ask('POST', '/forgot', { email: 'nobody@mail.example' });
    const known = await lost.ask('POST', '/forgot', { email: ' SAM@mail.example ' }, { host: 'evil.example' });
    assert.deepEqual([unknown.status, unknown.body], [200, { ok: true }]);
    assert.deepEqual([known.status, known.body], [unknown.status, unknown.body]);
    assert.equal(mailer.sent.length, 1);
    const mail = mailer.sent[0];
    assert.equal(mail.to, 'sam@mail.example');
    assert.equal(mail.subject, 'Reset your 7tics password');
    assert.match(mail.text, /^Hi Sam,\n/);
    assert.match(mail.text, /\nhttps:\/\/7tics\.example\/play#reset=[\w-]{43}\n/, "the link is to the site's own address, never to the one a request names");
    assert.ok(!mail.text.includes('evil') && !mail.html.includes('evil'));
    assert.ok(mail.html.includes(`href="https://7tics.example/play#reset=${linkOf(mail)}"`));
    const token = linkOf(mail);
    assert.equal(await s.store.reset(token), null, 'the store does not hold the token');
    assert.ok(await s.store.reset(sha(token)), 'only its hash');
    for (const bad of [undefined, '', 'sam', 'sam@mail']) assert.equal((await lost.ask('POST', '/forgot', { email: bad })).status, 400);

    // The link says whose it is, as often as it is asked.
    assert.deepEqual(await A.resetCheck(token, lost.opts), { name: 'Sam' });
    assert.deepEqual(await A.resetCheck(token, lost.opts), { name: 'Sam' });
    for (const bad of [undefined, 7, '', 'x', 'x'.repeat(43), `${token}x`.slice(1), `${token}!`, { a: 1 }]) {
      const r = await lost.ask('POST', '/reset/check', { token: bad });
      assert.deepEqual([r.status, r.body], [410, { error: 'expired' }], JSON.stringify(bad));
      assert.equal((await lost.ask('POST', '/reset', { token: bad, password: 'a better password' })).status, 410);
    }
    // A password that will not do leaves the link as it was.
    for (const [password, why] of [['short', 'short'], ['password', 'common'], ['SAM@mail.example', 'name'], [undefined, 'short']]) {
      const r = await lost.ask('POST', '/reset', { token, password });
      assert.deepEqual([r.status, r.body], [400, { error: 'password', why }]);
    }
    assert.equal(lost.cookie, null);

    assert.deepEqual(await A.reset(token, 'a better password', lost.opts), is('Sam'));
    assert.deepEqual(await A.me(lost.opts), here(is('Sam'), true), 'and this browser is logged in');
    assert.deepEqual(await A.me(phone.opts), here(null, true), 'every other device is logged out');
    assert.deepEqual(await A.me(laptop.opts), here(null, true));
    await assert.rejects(A.logIn('sam', 'a good password', phone.opts), what('no_match'));
    assert.deepEqual(await A.logIn('sam@mail.example', 'a better password', phone.opts), is('Sam'));
    assert.ok(!JSON.stringify(await s.store.userByKey('sam')).includes('a better password'));

    // Used once.
    await assert.rejects(A.reset(token, 'another password', s.browser().opts), what('expired'));
    await assert.rejects(A.resetCheck(token, lost.opts), what('expired'));
    assert.deepEqual(await A.logIn('sam', 'a better password', laptop.opts), is('Sam'));

    // Good for an hour.
    await A.forgot('sam@mail.example', lost.opts);
    const late = linkOf(mailer.sent[1]);
    assert.notEqual(late, token);
    s.clock.t += 3600 * 1000;
    await assert.rejects(A.resetCheck(late, lost.opts), what('expired'));
    await assert.rejects(A.reset(late, 'another password', s.browser().opts), what('expired'));
    assert.deepEqual(await A.logIn('sam', 'a better password', s.browser().opts), is('Sam'), 'the password is as it was');

    // Two links: using one ends the other. Two uses of one at once: one of them.
    s.clock.t += 3600 * 1000;
    await A.forgot('sam@mail.example', lost.opts);
    await A.forgot('sam@mail.example', lost.opts);
    const [one, two] = [linkOf(mailer.sent[2]), linkOf(mailer.sent[3])];
    const both = await Promise.allSettled([A.reset(one, 'password number 3', s.browser().opts), A.reset(one, 'password number 4', s.browser().opts)]);
    assert.deepEqual(both.map((r) => r.status).sort(), ['fulfilled', 'rejected']);
    await assert.rejects(A.reset(two, 'password number 5', s.browser().opts), what('expired'));
  } finally {
    await s.close();
  }
});

test('the mail is in the language of the page the reset was asked on, and its link goes to that page', async () => {
  const mailer = memoryMailer();
  const s = await site({ mailer, site: 'https://7tics.example/' });
  try {
    const b = s.browser();
    await join('Sam', 'a good password', b.opts);
    await A.forgot('sam@mail.example', b.opts, 'fr');
    await A.forgot('sam@mail.example', b.opts, 'en');
    await b.ask('POST', '/forgot', { email: 'sam@mail.example', lang: 'https://evil.example/' });
    const [fr, en, other] = mailer.sent;
    assert.equal(fr.subject, 'Réinitialisez votre mot de passe 7tics');
    assert.match(fr.text, /^Bonjour Sam,\n/);
    assert.match(fr.text, /\nhttps:\/\/7tics\.example\/jouer#reset=[\w-]{43}\n/, 'the French page');
    assert.ok(fr.html.includes(`href="https://7tics.example/jouer#reset=${linkOf(fr)}"`));
    assert.equal(en.subject, 'Reset your 7tics password');
    assert.match(en.text, /\nhttps:\/\/7tics\.example\/play#reset=[\w-]{43}\n/);
    assert.equal(other.subject, en.subject, 'anything else asked for is English');
    assert.ok(!other.text.includes('evil') && !other.html.includes('evil'), 'and is not put in the mail');
    assert.deepEqual(await A.resetCheck(linkOf(fr), b.opts), { name: 'Sam' }, 'the link from the French mail works as any other');
  } finally {
    await s.close();
  }
});

test('a link mailed before the password or the email was changed opens nothing', async () => {
  const mailer = memoryMailer();
  const s = await site({ mailer });
  try {
    const b = s.browser();
    await join('Sam', 'a good password', b.opts);
    await A.forgot('sam@mail.example', b.opts);
    await A.changePassword('a good password', 'a better password', b.opts);
    await assert.rejects(A.resetCheck(linkOf(mailer.sent[0]), b.opts), what('expired'));

    await A.forgot('sam@mail.example', b.opts);
    assert.match(mailer.sent[1].text, /https:\/\/7tics\.com\/play#reset=/, 'the site is 7tics.com unless it is told otherwise');
    assert.deepEqual(await A.changeEmail('a better password', 'sam@new.example', b.opts), is('Sam', 'sam@new.example'));
    await assert.rejects(A.resetCheck(linkOf(mailer.sent[1]), b.opts), what('expired'), 'whoever reads the old mailbox cannot take the account');
    await A.forgot('sam@mail.example', b.opts);
    assert.equal(mailer.sent.length, 2, 'nothing goes to the old address');
    await A.forgot('SAM@new.example', b.opts);
    assert.equal(mailer.sent[2].to, 'sam@new.example');
  } finally {
    await s.close();
  }
});

test('the email is changed with the password, to one nobody else has', async () => {
  const s = await site();
  try {
    const sam = s.browser(), kim = s.browser();
    await join('Sam', 'a good password', sam.opts);
    await join('Kim', 'another password', kim.opts);
    for (const [body, status, answer] of [[{ password: 'a good password', email: 'sam' }, 400, { error: 'email', why: 'shape' }], [{ password: 'a good password' }, 400, { error: 'email', why: 'empty' }],
      [{ password: 'a bad password', email: 'sam@new.example' }, 401, { error: 'no_match' }], [{ email: 'sam@new.example' }, 401, { error: 'no_match' }],
      [{ password: 'a good password', email: 'KIM@mail.example' }, 409, { error: 'email_taken' }]]) {
      const r = await sam.ask('POST', '/email', body);
      assert.deepEqual([r.status, r.body], [status, answer], JSON.stringify(body));
    }
    assert.deepEqual(await A.me(sam.opts), here(is('Sam')));
    assert.equal((await s.browser().ask('POST', '/email', { password: 'a good password', email: 'sam@new.example' })).status, 401, 'nobody is logged in there');

    assert.deepEqual(await A.changeEmail('a good password', ' Sam@New.example ', sam.opts), is('Sam', 'Sam@New.example'));
    assert.deepEqual(await A.me(sam.opts), here(is('Sam', 'Sam@New.example')));
    await assert.rejects(A.logIn('sam@mail.example', 'a good password', s.browser().opts), what('no_match'), 'the old one logs nobody in');
    assert.deepEqual(await A.logIn('sam@new.example', 'a good password', s.browser().opts), is('Sam', 'Sam@New.example'));
    assert.deepEqual(await A.logIn('sam', 'a good password', s.browser().opts), is('Sam', 'Sam@New.example'));
    assert.deepEqual(await A.signUp('sam@mail.example', 'Ann', 'a third password', s.browser().opts), is('Ann', 'sam@mail.example'), 'and is free for someone else');
    assert.deepEqual(await A.me(kim.opts), here(is('Kim')), "nothing of Kim's changed");
  } finally {
    await s.close();
  }
});

test('a site that cannot send mail offers no reset, and one that can is not made to send many', async () => {
  const none = await site();
  try {
    const b = none.browser();
    await join('Sam', 'a good password', b.opts);
    assert.deepEqual(await A.me(b.opts), here(is('Sam'), false));
    const r = await b.ask('POST', '/forgot', { email: 'sam@mail.example' });
    assert.deepEqual([r.status, r.body], [503, { error: 'no_mail' }]);
    await assert.rejects(A.forgot('sam@mail.example', b.opts), what('no_mail'));
  } finally {
    await none.close();
  }

  const mailer = memoryMailer();
  const s = await site({ mailer, limits: { forgotsEmail: 2, forgotsVisitor: 4, resetsVisitor: 3 } });
  try {
    const b = s.browser();
    await join('Sam', 'a good password', b.opts);
    await join('Kim', 'another password', s.browser().opts);
    await A.forgot('sam@mail.example', b.opts);
    await A.forgot('SAM@mail.example', b.opts);
    await assert.rejects(A.forgot('sam@mail.example', b.opts), what('busy'), 'so many to one mailbox an hour');
    assert.equal(mailer.sent.length, 2);
    await A.forgot('kim@mail.example', b.opts);
    await assert.rejects(A.forgot('nobody@mail.example', b.opts), what('busy'), 'so many from one place an hour, whoever they are for');
    assert.equal(mailer.sent.length, 3);
    s.clock.t += 3600 * 1000;
    await A.forgot('sam@mail.example', b.opts);
    assert.equal(mailer.sent.length, 4);

    // Guessing at links is slowed like guessing at passwords.
    for (let i = 0; i < 3; i++) await assert.rejects(A.resetCheck(`${i}`.repeat(43), b.opts), what('expired'));
    await assert.rejects(A.resetCheck(linkOf(mailer.sent[3]), b.opts), what('busy'));
    s.clock.t += 16 * 60 * 1000;
    assert.deepEqual(await A.resetCheck(linkOf(mailer.sent[3]), b.opts), { name: 'Sam' });
  } finally {
    await s.close();
  }
});

test('a mail that cannot be sent is not the asker\'s to know, and is put in the log without the address', async () => {
  const lines = [], was = console.error;
  const s = await site({ mailer: { kind: 'broken', send: async () => { throw new Error('the mail service answered 500'); } } });
  console.error = (...a) => lines.push(a.join(' '));
  try {
    const b = s.browser();
    await join('Sam', 'a good password', b.opts);
    const r = await b.ask('POST', '/forgot', { email: 'sam@mail.example' });
    assert.deepEqual([r.status, r.body], [200, { ok: true }]);
    await new Promise((ok) => setTimeout(ok, 20));
    assert.equal(lines.length, 1);
    assert.match(lines[0], /a reset mail was not sent: the mail service answered 500$/);
    assert.ok(!lines[0].includes('sam@') && !lines[0].includes('reset='));
  } finally {
    console.error = was;
    await s.close();
  }
});

test('deleting an account takes the player, the sessions and the record', async () => {
  const s = await site();
  try {
    const [p] = played();
    const phone = s.browser(), laptop = s.browser();
    await join('Sam', 'a good password', phone.opts);
    await A.logIn('sam', 'a good password', laptop.opts);
    await A.sync(A.clean({ days: daysOf(p.slice(0, 3), '2027-02-01') }), phone.opts);
    const id = (await s.store.userByKey('sam')).id;
    await assert.rejects(A.deleteAccount('not the password', phone.opts), what('no_match'));
    assert.ok(await s.store.userById(id));
    await A.deleteAccount('a good password', phone.opts);
    assert.equal(phone.cookie, null);
    assert.equal(await s.store.userById(id), null);
    assert.equal(await s.store.record(id), null);
    assert.deepEqual(await A.me(laptop.opts), here(null), 'the other device is out too');
    await assert.rejects(A.logIn('sam', 'a good password', laptop.opts), what('no_match'));
    assert.deepEqual(await join('Sam', 'a new password', laptop.opts), is('Sam'), 'the name is free again');
    assert.deepEqual((await laptop.ask('GET', '/record')).body, { rev: 0, record: A.empty() }, 'and starts empty');
  } finally {
    await s.close();
  }
});

test('a session lasts a year from its last week of use, then has to log in again', async () => {
  const s = await site();
  try {
    const b = s.browser();
    await join('Sam', 'a good password', b.opts);
    const token = sha(b.cookie), first = (await s.store.session(token)).expires;
    assert.equal(first, s.clock.t + 365 * DAY);
    b.last = null;
    s.clock.t += 6 * DAY;
    await A.me(b.opts);
    assert.equal(b.last, null, 'within the week: left as it is');
    s.clock.t += 2 * DAY;
    assert.deepEqual(await A.me(b.opts), here(is('Sam')));
    assert.match(b.last, /^sid7=[\w-]{43}; Max-Age=31536000/, 'after it: the cookie is given again for a year');
    assert.equal((await s.store.session(token)).expires, s.clock.t + 365 * DAY);
    s.clock.t += 365 * DAY + 1;
    assert.deepEqual(await A.me(b.opts), here(null));
    assert.equal(await s.store.session(token), null, 'a session that ran out is not kept');
  } finally {
    await s.close();
  }
});

test('a page of another site cannot act for a logged-in player', async () => {
  const s = await site();
  try {
    const b = s.browser();
    await join('Sam', 'a good password', b.opts);
    const cross = { 'sec-fetch-site': 'cross-site' };
    for (const [method, path, body] of [['POST', '/logout', {}], ['POST', '/delete', { password: 'a good password' }], ['POST', '/email', { password: 'a good password', email: 'evil@mail.example' }], ['POST', '/forgot', { email: 'sam@mail.example' }], ['POST', '/password', { password: 'a good password', next: 'a better password' }], ['PUT', '/record', { days: {} }], ['POST', '/login', { name: 'sam', password: 'a good password' }]]) {
      assert.equal((await b.ask(method, path, body, cross)).status, 403, `${method} ${path}`);
    }
    assert.deepEqual(await A.me(b.opts), here(is('Sam')), 'still logged in, still there');
    assert.equal((await b.ask('POST', '/logout', {}, { 'sec-fetch-site': 'same-origin' })).status, 200);
    // A form on another site can post text, not JSON: that is no login either.
    const form = await b.fetch(`${s.base}/api/account/login`, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify({ id: 'sam', password: 'a good password' }) });
    assert.equal(form.status, 401);
    assert.equal(b.cookie, null);
  } finally {
    await s.close();
  }
});
