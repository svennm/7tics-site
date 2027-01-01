// Where accounts are kept. The same checks for the store in memory and, when TEST_DATABASE_URL names an empty
// database, for the one in Postgres:   TEST_DATABASE_URL=postgres://… node --test tests/account-store.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { memoryStore, postgresStore, storeFromEnv } from '../lib/account-store.mjs';

async function checks(t, store) {
  await t.test('a player is made once, whatever the capitals', async () => {
    const sam = await store.createUser('Sam', 'sam', 'hash-1');
    assert.deepEqual({ name: sam.name, key: sam.key, pass: sam.pass }, { name: 'Sam', key: 'sam', pass: 'hash-1' });
    assert.equal(typeof sam.id, 'string');
    assert.equal(await store.createUser('SAM', 'sam', 'hash-2'), null);
    assert.deepEqual(await store.userByKey('sam'), sam);
    assert.deepEqual(await store.userById(sam.id), sam);
    assert.equal(await store.userByKey('nobody'), null);
    assert.equal(await store.userById('999999'), null);
    assert.equal(await store.countUsers(), 1);
    // Two sign-ups for one name at the same moment: one of them gets it.
    const both = await Promise.all([store.createUser('Kim', 'kim', 'a'), store.createUser('kim', 'kim', 'b')]);
    assert.equal(both.filter(Boolean).length, 1);
    await store.setPass(sam.id, 'hash-3');
    assert.equal((await store.userById(sam.id)).pass, 'hash-3');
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
    await store.deleteUser(sam.id);
    assert.equal(await store.userByKey('sam'), null);
    assert.equal(await store.session('t9'), null);
    assert.equal(await store.record(sam.id), null);
    assert.equal(await store.countUsers(), 1);
    const again = await store.createUser('sam', 'sam', 'hash-9');
    assert.ok(again && again.id !== sam.id, 'and the name is free again');
    assert.equal(await store.record(again.id), null);
  });
}

test('the store in memory', async (t) => {
  await checks(t, memoryStore());
});

test('the store in Postgres', { skip: process.env.TEST_DATABASE_URL ? false : 'TEST_DATABASE_URL is not set' }, async (t) => {
  const { default: pg } = await import('pg');
  const pool = new pg.Pool({ connectionString: process.env.TEST_DATABASE_URL, max: 5 });
  await pool.query('DROP TABLE IF EXISTS play_records, play_sessions, play_users');
  const store = postgresStore(pool);
  try {
    await checks(t, store);
    await t.test('the tables are made once and found again', async () => {
      const second = postgresStore(pool);
      assert.equal(await second.countUsers(), 2);
    });
  } finally {
    await pool.query('DROP TABLE IF EXISTS play_records, play_sessions, play_users');
    await store.close();
  }
});

test('without a database the site keeps no accounts', async () => {
  assert.equal(await storeFromEnv({}), null);
  const mem = await storeFromEnv({ PLAY_ACCOUNTS: 'memory' });
  assert.equal(mem.kind, 'memory');
});
