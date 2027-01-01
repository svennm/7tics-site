// Where accounts are kept. The same checks for the store in memory and, when TEST_DATABASE_URL names an empty
// database, for the one in Postgres:   TEST_DATABASE_URL=postgres://… node --test tests/account-store.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { memoryStore, postgresStore, storeFromEnv } from '../lib/account-store.mjs';

async function checks(t, store) {
  const player = (name, email, pass = 'hash') => ({ name, key: name.toLowerCase(), pass, email, emailKey: email.toLowerCase() });

  await t.test('a player is made once, whatever the capitals of the name or the email', async () => {
    const { user: sam } = await store.createUser(player('Sam', 'Sam@Mail.example', 'hash-1'));
    assert.deepEqual({ name: sam.name, key: sam.key, pass: sam.pass, email: sam.email, emailKey: sam.emailKey },
      { name: 'Sam', key: 'sam', pass: 'hash-1', email: 'Sam@Mail.example', emailKey: 'sam@mail.example' });
    assert.equal(typeof sam.id, 'string');
    assert.deepEqual(await store.createUser(player('SAM', 'other@mail.example')), { taken: 'name' });
    assert.deepEqual(await store.createUser(player('Samuel', 'SAM@mail.example')), { taken: 'email' });
    assert.deepEqual(await store.userByKey('sam'), sam);
    assert.deepEqual(await store.userByEmail('sam@mail.example'), sam);
    assert.deepEqual(await store.userById(sam.id), sam);
    assert.equal(await store.userByKey('nobody'), null);
    assert.equal(await store.userByEmail('nobody@mail.example'), null);
    assert.equal(await store.userByEmail('sam'), null, 'a name is not an email');
    assert.equal(await store.userById('999999'), null);
    assert.equal(await store.countUsers(), 1);
    // Two sign-ups for one name at the same moment, and two for one email: one of each gets it.
    const names = await Promise.all([store.createUser(player('Kim', 'kim@a.example')), store.createUser(player('kim', 'kim@b.example'))]);
    assert.deepEqual(names.map((r) => !!r.user).sort(), [false, true]);
    assert.equal(names.find((r) => !r.user).taken, 'name');
    const mails = await Promise.all([store.createUser(player('Lee', 'lee@a.example')), store.createUser(player('Lea', 'LEE@a.example'))]);
    assert.deepEqual(mails.map((r) => !!r.user).sort(), [false, true]);
    assert.equal(mails.find((r) => !r.user).taken, 'email');
    assert.equal(await store.countUsers(), 3);
    await store.setPass(sam.id, 'hash-3');
    assert.equal((await store.userById(sam.id)).pass, 'hash-3');
  });

  await t.test('an email is changed to one nobody else has', async () => {
    const sam = await store.userByKey('sam'), kim = await store.userByKey('kim');
    assert.equal(await store.setEmail(sam.id, kim.email, kim.emailKey), false, "another player's");
    assert.equal((await store.userById(sam.id)).email, 'Sam@Mail.example');
    assert.equal(await store.setEmail(sam.id, 'Sam@New.example', 'sam@new.example'), true);
    assert.equal(await store.userByEmail('sam@mail.example'), null, 'the old one finds nobody');
    assert.equal((await store.userByEmail('sam@new.example')).id, sam.id);
    assert.equal(await store.setEmail(sam.id, 'sam@new.example', 'sam@new.example'), true, 'their own again');
    assert.equal(await store.setEmail('999999', 'x@y.example', 'x@y.example'), false);
    const { user: ann } = await store.createUser(player('Ann', 'sam@mail.example'));
    assert.ok(ann, 'and the old one is free for someone else');
    await store.deleteUser(ann.id);
    assert.equal(await store.setEmail(sam.id, 'Sam@Mail.example', 'sam@mail.example'), true);
  });

  await t.test('a password reset is used once, by whoever is first, before it runs out', async () => {
    const sam = await store.userByKey('sam'), kim = await store.userByKey('kim');
    await store.newReset('r1', sam.id, 5000);
    await store.newReset('r2', sam.id, 5000);
    await store.newReset('r3', kim.id, 5000);
    assert.deepEqual(await store.reset('r1'), { userId: sam.id, expires: 5000 });
    assert.equal(await store.reset('none'), null);
    assert.ok(await store.reset('r1'), 'looking does not use it up');
    const both = await Promise.all([store.takeReset('r1', 1000), store.takeReset('r1', 1000)]);
    assert.deepEqual(both.sort(), [null, sam.id].sort(), 'of two uses at once, one');
    assert.equal(await store.takeReset('r1', 1000), null);
    assert.equal(await store.reset('r1'), null);
    assert.equal(await store.takeReset('r2', 5000), null, 'too old');
    assert.equal(await store.reset('r2'), null, 'and gone for trying');
    await store.newReset('r4', sam.id, 9000);
    await store.newReset('r5', sam.id, 9000);
    await store.dropResetsOf(sam.id);
    assert.equal(await store.reset('r4'), null);
    assert.equal(await store.reset('r5'), null);
    assert.ok(await store.reset('r3'), "another player's stays");
    await store.dropExpired(5000);
    assert.equal(await store.reset('r3'), null, 'run out');
  });

  await t.test('sessions are found, extended, dropped and run out', async () => {
    const sam = await store.userByKey('sam');
    await store.newSession('t1', sam.id, 5000);
    await store.newSession('t2', sam.id, 9000);
    await store.newSession('t3', sam.id, 9000);
    assert.deepEqual(await store.session('t1'), { userId: sam.id, expires: 5000 });
    assert.equal(await store.session('none'), null);
    await store.extendSession('t1', 12000);
    assert.equal((await store.session('t1')).expires, 12000);
    await store.dropSession('t2');
    assert.equal(await store.session('t2'), null);
    await store.dropExpired(9000);
    assert.equal(await store.session('t3'), null, 'run out');
    assert.ok(await store.session('t1'));
    await store.newSession('t4', sam.id, 20000);
    await store.dropSessionsOf(sam.id, 't4');
    assert.equal(await store.session('t1'), null);
    assert.ok(await store.session('t4'), 'all but the one asking');
    await store.dropSessionsOf(sam.id);
    assert.equal(await store.session('t4'), null);
  });

  await t.test('a record is changed in one step and counts its changes', async () => {
    const sam = await store.userByKey('sam');
    assert.equal(await store.record(sam.id), null);
    assert.deepEqual(await store.changeRecord(sam.id, (old) => (assert.equal(old, null), null)), { rev: 0, changed: false });
    assert.equal(await store.record(sam.id), null, 'nothing to keep: nothing kept');
    const one = { v: 2, days: { '2027-01-01': { live: true, done: false, rounds: [{ t: 1, youR: 0.1 + 0.2, why: ['breakout'] }] } } };
    assert.deepEqual(await store.changeRecord(sam.id, () => one), { rev: 1, changed: true });
    assert.deepEqual(await store.record(sam.id), { rev: 1, record: one }, 'to the last digit, keys in their order');
    assert.equal(JSON.stringify((await store.record(sam.id)).record), JSON.stringify(one));
    assert.deepEqual(await store.changeRecord(sam.id, (old) => (assert.deepEqual(old, one), null)), { rev: 1, changed: false });
    assert.deepEqual(await store.changeRecord(sam.id, (old) => ({ ...old, more: 1 })), { rev: 2, changed: true });
    await assert.rejects(store.changeRecord(sam.id, () => { throw new Error('no'); }), /no/);
    assert.equal((await store.record(sam.id)).rev, 2, 'a change that fails changes nothing');
    await assert.rejects(store.changeRecord('999999', () => one), /no such player/);
    // Twenty devices at once: every change lands, none is lost.
    await store.changeRecord(sam.id, () => ({ n: [] }));
    const was = (await store.record(sam.id)).rev;
    await Promise.all(Array.from({ length: 20 }, (_, i) => store.changeRecord(sam.id, (old) => ({ n: [...old.n, i] }))));
    const now = await store.record(sam.id);
    assert.equal(now.rev, was + 20);
    assert.deepEqual([...now.record.n].sort((a, b) => a - b), Array.from({ length: 20 }, (_, i) => i));
  });

  await t.test('a deleted player leaves nothing behind', async () => {
    const sam = await store.userByKey('sam');
    await store.newSession('t9', sam.id, 99000);
    await store.newReset('r9', sam.id, 99000);
    await store.deleteUser(sam.id);
    assert.equal(await store.userByKey('sam'), null);
    assert.equal(await store.userByEmail('sam@mail.example'), null);
    assert.equal(await store.session('t9'), null);
    assert.equal(await store.reset('r9'), null);
    assert.equal(await store.takeReset('r9', 0), null);
    assert.equal(await store.record(sam.id), null);
    assert.equal(await store.countUsers(), 2);
    const { user: again } = await store.createUser(player('sam', 'sam@mail.example', 'hash-9'));
    assert.ok(again && again.id !== sam.id, 'and the name and the email are free again');
    assert.equal(await store.record(again.id), null);
  });
}

test('the store in memory', async (t) => {
  await checks(t, memoryStore());
});

test('the store in Postgres', { skip: process.env.TEST_DATABASE_URL ? false : 'TEST_DATABASE_URL is not set' }, async (t) => {
  const { default: pg } = await import('pg');
  const pool = new pg.Pool({ connectionString: process.env.TEST_DATABASE_URL, max: 5 });
  await pool.query('DROP TABLE IF EXISTS play_records, play_resets, play_sessions, play_users');
  const store = postgresStore(pool);
  try {
    await checks(t, store);
    await t.test('the tables are made once and found again', async () => {
      const second = postgresStore(pool);
      assert.equal(await second.countUsers(), 3);
    });
    await t.test('a database made before accounts had an email gets the column, and its players keep their names', async () => {
      await pool.query('DROP TABLE IF EXISTS play_records, play_resets, play_sessions, play_users');
      await pool.query(`CREATE TABLE play_users (id bigserial PRIMARY KEY, name text NOT NULL, name_key text NOT NULL UNIQUE, pass text NOT NULL, created_at timestamptz NOT NULL DEFAULT now())`);
      await pool.query(`INSERT INTO play_users (name, name_key, pass) VALUES ('Old', 'old', 'h1'), ('Older', 'older', 'h2')`);
      const third = postgresStore(pool);
      const old = await third.userByKey('old');
      assert.deepEqual({ name: old.name, email: old.email, emailKey: old.emailKey }, { name: 'Old', email: null, emailKey: null });
      assert.equal(await third.setEmail(old.id, 'old@mail.example', 'old@mail.example'), true);
      assert.equal((await third.userByEmail('old@mail.example')).id, old.id);
      assert.equal((await third.userByKey('older')).email, null, 'two players without one are no clash');
    });
  } finally {
    await pool.query('DROP TABLE IF EXISTS play_records, play_resets, play_sessions, play_users');
    await store.close();
  }
});

test('without a database the site keeps no accounts', async () => {
  assert.equal(await storeFromEnv({}), null);
  const mem = await storeFromEnv({ PLAY_ACCOUNTS: 'memory' });
  assert.equal(mem.kind, 'memory');
});
