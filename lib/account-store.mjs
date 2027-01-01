// account-store.mjs — where accounts are kept: the players, their sessions and their records. Two of them with the
// same calls: one in memory, for the tests and for trying the site on a laptop, and one in Postgres, for the site.
//
// A player is { id, name, key, pass }: the name as it was typed, the key that tells names apart (lower case), and
// the password as account-api.mjs hashed it. A session is known by the hash of its cookie, never by the cookie.
// A record is the player's finished rounds as account.mjs cleans them, with a count of its changes.
//
// Every call returns a promise.

// ---- memory

export function memoryStore() {
  const users = new Map(), byKey = new Map(), sessions = new Map(), records = new Map();
  let next = 1;
  return {
    kind: 'memory',
    async createUser(name, key, pass) {
      if (byKey.has(key)) return null;
      const u = { id: String(next++), name, key, pass };
      users.set(u.id, u);
      byKey.set(key, u);
      return { ...u };
    },
    async userByKey(key) {
      const u = byKey.get(key);
      return u ? { ...u } : null;
    },
    async userById(id) {
      const u = users.get(String(id));
      return u ? { ...u } : null;
    },
    async setPass(id, pass) {
      const u = users.get(String(id));
      if (u) u.pass = pass;
    },
    async deleteUser(id) {
      const u = users.get(String(id));
      if (!u) return;
      users.delete(u.id);
      byKey.delete(u.key);
      records.delete(u.id);
      for (const [t, s] of sessions) if (s.userId === u.id) sessions.delete(t);
    },
    async countUsers() {
      return users.size;
    },
    async newSession(token, userId, expires) {
      sessions.set(token, { userId: String(userId), expires });
    },
    async session(token) {
      const s = sessions.get(token);
      return s ? { ...s } : null;
    },
    async extendSession(token, expires) {
      const s = sessions.get(token);
      if (s) s.expires = expires;
    },
    async dropSession(token) {
      sessions.delete(token);
    },
    async dropSessionsOf(userId, except = null) {
      for (const [t, s] of sessions) if (s.userId === String(userId) && t !== except) sessions.delete(t);
    },
    async dropExpired(now) {
      for (const [t, s] of sessions) if (s.expires <= now) sessions.delete(t);
    },
    async record(userId) {
      const r = records.get(String(userId));
      return r ? { rev: r.rev, record: JSON.parse(r.text) } : null;
    },
    // Changes a player's record in one step. `change(old)` is given the record as it is (or null) and returns the new
    // one, or null to leave it. Returns { rev, changed }.
    async changeRecord(userId, change) {
      const id = String(userId);
      if (!users.has(id)) throw new Error('no such player');
      const old = records.get(id);
      const to = change(old ? JSON.parse(old.text) : null);
      if (to === null) return { rev: old?.rev ?? 0, changed: false };
      const rev = (old?.rev ?? 0) + 1;
      records.set(id, { rev, text: JSON.stringify(to) });
      return { rev, changed: true };
    },
    async close() {},
  };
}

// ---- Postgres

const SCHEMA = `
CREATE TABLE IF NOT EXISTS play_users (
  id bigserial PRIMARY KEY,
  name text NOT NULL,
  name_key text NOT NULL UNIQUE,
  pass text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS play_sessions (
  token text PRIMARY KEY,
  user_id bigint NOT NULL REFERENCES play_users(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS play_sessions_user ON play_sessions (user_id);
CREATE TABLE IF NOT EXISTS play_records (
  user_id bigint PRIMARY KEY REFERENCES play_users(id) ON DELETE CASCADE,
  rev integer NOT NULL,
  record text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);`;

// `pool`: a pg Pool. The tables are made the first time anything is asked, and again after a failure.
export function postgresStore(pool) {
  let ready = null;
  const init = () => (ready ??= pool.query(SCHEMA).catch((e) => {
    ready = null;
    throw e;
  }));
  const q = async (text, values) => {
    await init();
    return pool.query(text, values);
  };
  const user = (r) => (r ? { id: String(r.id), name: r.name, key: r.name_key, pass: r.pass } : null);
  return {
    kind: 'postgres',
    async createUser(name, key, pass) {
      const r = await q('INSERT INTO play_users (name, name_key, pass) VALUES ($1, $2, $3) ON CONFLICT (name_key) DO NOTHING RETURNING id, name, name_key, pass', [name, key, pass]);
      return user(r.rows[0]);
    },
    async userByKey(key) {
      return user((await q('SELECT id, name, name_key, pass FROM play_users WHERE name_key = $1', [key])).rows[0]);
    },
    async userById(id) {
      return user((await q('SELECT id, name, name_key, pass FROM play_users WHERE id = $1', [id])).rows[0]);
    },
    async setPass(id, pass) {
      await q('UPDATE play_users SET pass = $2 WHERE id = $1', [id, pass]);
    },
    async deleteUser(id) {
      await q('DELETE FROM play_users WHERE id = $1', [id]);   // its sessions and its record go with it
    },
    async countUsers() {
      return Number((await q('SELECT count(*) AS n FROM play_users')).rows[0].n);
    },
    async newSession(token, userId, expires) {
      await q('INSERT INTO play_sessions (token, user_id, expires_at) VALUES ($1, $2, to_timestamp($3 / 1000.0))', [token, userId, expires]);
    },
    async session(token) {
      const r = (await q('SELECT user_id, extract(epoch FROM expires_at) * 1000 AS expires FROM play_sessions WHERE token = $1', [token])).rows[0];
      return r ? { userId: String(r.user_id), expires: Math.round(Number(r.expires)) } : null;
    },
    async extendSession(token, expires) {
      await q('UPDATE play_sessions SET expires_at = to_timestamp($2 / 1000.0) WHERE token = $1', [token, expires]);
    },
    async dropSession(token) {
      await q('DELETE FROM play_sessions WHERE token = $1', [token]);
    },
    async dropSessionsOf(userId, except = null) {
      await q('DELETE FROM play_sessions WHERE user_id = $1 AND token IS DISTINCT FROM $2', [userId, except]);
    },
    async dropExpired(now) {
      await q('DELETE FROM play_sessions WHERE expires_at <= to_timestamp($1 / 1000.0)', [now]);
    },
    async record(userId) {
      const r = (await q('SELECT rev, record FROM play_records WHERE user_id = $1', [userId])).rows[0];
      return r ? { rev: r.rev, record: JSON.parse(r.record) } : null;
    },
    // One writer at a time for a player: the player's row is held until the change is in.
    async changeRecord(userId, change) {
      await init();
      const c = await pool.connect();
      try {
        await c.query('BEGIN');
        const held = await c.query('SELECT id FROM play_users WHERE id = $1 FOR UPDATE', [userId]);
        if (!held.rows.length) throw new Error('no such player');
        const old = (await c.query('SELECT rev, record FROM play_records WHERE user_id = $1', [userId])).rows[0];
        const to = change(old ? JSON.parse(old.record) : null);
        if (to === null) {
          await c.query('COMMIT');
          return { rev: old?.rev ?? 0, changed: false };
        }
        const rev = (old?.rev ?? 0) + 1;
        await c.query(`INSERT INTO play_records (user_id, rev, record) VALUES ($1, $2, $3)
          ON CONFLICT (user_id) DO UPDATE SET rev = $2, record = $3, updated_at = now()`, [userId, rev, JSON.stringify(to)]);
        await c.query('COMMIT');
        return { rev, changed: true };
      } catch (e) {
        await c.query('ROLLBACK').catch(() => {});
        throw e;
      } finally {
        c.release();
      }
    },
    async close() {
      await pool.end();
    },
  };
}

// The store the site runs on: Postgres where DATABASE_URL names one, and none otherwise. Then the site keeps no
// accounts and the page does not offer them. PLAY_ACCOUNTS=memory keeps them in memory, for trying the site locally:
// they are gone when the server stops.
export async function storeFromEnv(env = process.env) {
  if (env.DATABASE_URL) {
    const { default: pg } = await import('pg');
    const pool = new pg.Pool({ connectionString: env.DATABASE_URL, max: 5, idleTimeoutMillis: 30000, connectionTimeoutMillis: 5000 });
    pool.on('error', (e) => console.error('[7tics] accounts: database connection lost:', e.message));
    return postgresStore(pool);
  }
  return env.PLAY_ACCOUNTS === 'memory' ? memoryStore() : null;
}
