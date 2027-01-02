// account-api.mjs — /api/account: sign up, log in, log out, a forgotten password, and the signed-in player's record.
//
//   GET  /             { on, mail, user: { name, email } | null }   who is logged in here; on: false, the site keeps
//                                                                   no accounts; mail: whether it can mail a reset
//   POST /signup       { email, name, password }     201 { user }, and the session cookie
//   POST /login        { id, password }              200 { user }, and the session cookie; id: the name or the email
//   POST /logout                                     200
//   POST /password     { password, next }            200; every other device is logged out
//   POST /email        { password, email }           200 { user }
//   POST /forgot       { email, lang? }              200 whether or not the email has an account; a link is mailed
//   POST /reset/check  { token }                     200 { name } while the link works, 410 after
//   POST /reset        { token, password }           200 { user } and the session cookie; every device is logged out
//   POST /delete       { password }                  200; the player, their sessions and their record are gone
//   GET  /record                                     200 { rev, record }
//   PUT  /record       { days }                      200 { rev }: the days sent are merged into the record
//
// A password is kept as an scrypt hash with its own salt. A session is 32 random bytes in an HttpOnly cookie, and a
// reset is 32 random bytes in a link that works once, for an hour; the store holds the SHA-256 of each. What is kept
// about a player is the email, the name, that hash and the finished rounds: no address, no device.
import express from 'express';
import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { MOST_DAYS, clean, emailKey, emailProblem, empty, isEmail, merge, nameKey, nameProblem, normPassword, passwordProblem, same } from '../public/assets/play/account.mjs';

const COOKIE = 'sid7';
const SESSION_MS = 365 * 24 * 3600 * 1000;   // a session lasts a year from its last week of use
const RENEW_MS = 7 * 24 * 3600 * 1000;
const AHEAD_MS = 14 * 3600 * 1000;           // a day has begun once it has begun somewhere on earth (UTC+14)
const RESET_MS = 3600 * 1000;                // a reset link works for an hour
const SITE = 'https://7tics.com';

// ---- passwords

// scrypt, N = 2^15, r = 8, p = 3: 32 MB and about a fifth of a second a hash. The cost is written into the hash, so
// it can be raised later without breaking the ones already kept.
const COST = { ln: 15, r: 8, p: 3 };
const run = (password, salt, { ln, r, p }) => new Promise((ok, no) => {
  scrypt(password, salt, 32, { N: 2 ** ln, r, p, maxmem: 256 * 1024 * 1024 }, (e, key) => (e ? no(e) : ok(key)));
});
export async function hashPassword(password, cost = COST) {
  const salt = randomBytes(16);
  const key = await run(normPassword(password), salt, cost);
  return `scrypt$${cost.ln}$${cost.r}$${cost.p}$${salt.toString('base64url')}$${key.toString('base64url')}`;
}
export async function checkPassword(password, kept) {
  const [kind, ln, r, p, salt, key] = String(kept).split('$');
  if (kind !== 'scrypt' || !key) return false;
  const cost = { ln: Number(ln), r: Number(r), p: Number(p) };
  if (!(cost.ln >= 10 && cost.ln <= 20 && cost.r >= 1 && cost.r <= 32 && cost.p >= 1 && cost.p <= 16)) return false;
  const want = Buffer.from(key, 'base64url');
  const got = await run(normPassword(password), Buffer.from(salt, 'base64url'), cost);
  return want.length === got.length && timingSafeEqual(want, got);
}
// At most `most` hashes at once, so a burst of sign-ups cannot take the server's memory. `wait`: how many may queue.
function gate(most, wait) {
  let busy = 0;
  const line = [];
  return async (work) => {
    if (busy >= most) {
      if (line.length >= wait) throw Object.assign(new Error('busy'), { busy: true });
      await new Promise((go) => line.push(go));
    } else busy += 1;
    try {
      return await work();
    } finally {
      const next = line.shift();
      if (next) next();
      else busy -= 1;
    }
  };
}

// ---- limits

// `most` a `windowMs`, counted by key. take(key): true while under.
export function limiter(most, windowMs, now = Date.now) {
  const seen = new Map();
  return {
    take(key) {
      const t = now();
      if (seen.size > 20000) for (const [k, v] of seen) if (v.until <= t) seen.delete(k);
      const v = seen.get(key);
      if (!v || v.until <= t) {
        seen.set(key, { n: 1, until: t + windowMs });
        return true;
      }
      v.n += 1;
      return v.n <= most;
    },
  };
}
// Who is asking, for the limits only: never kept. Cloudflare names the visitor; without it, the first forwarder does.
const visitor = (req) => String(req.headers['cf-connecting-ip'] || String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket?.remoteAddress || '?');

const sha = (text) => createHash('sha256').update(text).digest('hex');
function cookieOf(req) {
  for (const part of String(req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === COOKIE) return part.slice(i + 1).trim();
  }
  return null;
}

// The mail a forgotten password is reset through. `link` carries the token after a #, which a browser keeps to
// itself: it is not sent to the server, so it is in no log, and not to any site the page links to.
const esc = (t) => String(t).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
export function resetMail(name, link, lang = 'en') {
  if (lang === 'fr') {
    return {
      subject: 'Réinitialisez votre mot de passe 7tics',
      text: [`Bonjour ${name},`, '', 'Quelqu’un a demandé à réinitialiser le mot de passe de votre compte 7tics. Si c’était vous, choisissez-en un nouveau ici\u00a0:', '', link, '',
        'Le lien fonctionne une fois, pendant une heure. Si ce n’était pas vous, ignorez cet e-mail\u00a0: votre mot de passe reste inchangé.', '', '7tics.com'].join('\n'),
      html: `<p>Bonjour ${esc(name)},</p><p>Quelqu’un a demandé à réinitialiser le mot de passe de votre compte 7tics. Si c’était vous, choisissez-en un nouveau ici\u00a0:</p>`
        + `<p><a href="${esc(link)}">Choisir un nouveau mot de passe</a></p>`
        + '<p>Le lien fonctionne une fois, pendant une heure. Si ce n’était pas vous, ignorez cet e-mail\u00a0: votre mot de passe reste inchangé.</p><p>7tics.com</p>',
    };
  }
  return {
    subject: 'Reset your 7tics password',
    text: [`Hi ${name},`, '', 'Someone asked to reset the password of your 7tics account. If that was you, choose a new one here:', '', link, '',
      "The link works once, for one hour. If it wasn't you, ignore this email: your password stays as it is.", '', '7tics.com'].join('\n'),
    html: `<p>Hi ${esc(name)},</p><p>Someone asked to reset the password of your 7tics account. If that was you, choose a new one here:</p>`
      + `<p><a href="${esc(link)}">Choose a new password</a></p>`
      + "<p>The link works once, for one hour. If it wasn't you, ignore this email: your password stays as it is.</p><p>7tics.com</p>",
  };
}

// `store`: account-store.mjs's, or null: then every call but GET / answers 503 and GET / says on: false.
// `mailer`: mailer.mjs's, or null: then no reset is mailed, and GET / says mail: false.
// `site`: where the page is, for the link in a mail. Never taken from the request, which anyone can write.
// `secure`: whether the cookie is for https only; by default, whenever the request came over https.
export function accountRoutes({ store, mailer = null, site = SITE, now = Date.now, secure = null, cost = COST, limits = {} } = {}) {
  const r = express.Router();
  const L = { calls: 600, signupTries: 30, signupsVisitor: 5, signupsDay: 2000, loginsVisitor: 30, loginsName: 10, reads: 240, writes: 120, changes: 10, players: 500000,
    forgotsVisitor: 5, forgotsEmail: 3, forgotsDay: 1000, resetsVisitor: 20, ...limits };
  const hour = 3600 * 1000;
  const lim = {
    call: limiter(L.calls, hour / 6, now),
    signupTry: limiter(L.signupTries, hour, now), signupVisitor: limiter(L.signupsVisitor, hour, now), signupAll: limiter(L.signupsDay, 24 * hour, now),
    loginVisitor: limiter(L.loginsVisitor, hour / 4, now), loginName: limiter(L.loginsName, hour / 4, now),
    read: limiter(L.reads, hour / 6, now), write: limiter(L.writes, hour / 6, now), change: limiter(L.changes, hour, now),
    forgotVisitor: limiter(L.forgotsVisitor, hour, now), forgotEmail: limiter(L.forgotsEmail, hour, now), forgotAll: limiter(L.forgotsDay, 24 * hour, now),
    resetVisitor: limiter(L.resetsVisitor, hour / 4, now),
  };
  const home = String(site || SITE).replace(/\/+$/, ''), page = { en: `${home}/play`, fr: `${home}/jouer` };   // the game, in each language it is in
  const shown = (u) => ({ name: u.name, email: u.email ?? null });   // what a player is told about themselves
  const tokenOf = (t) => (typeof t === 'string' && /^[A-Za-z0-9_-]{40,64}$/.test(t) ? sha(t) : null);
  const hashing = gate(2, 40);
  let fake = null;   // checked against when a name is not known, so that takes as long as when it is
  const fakeHash = () => (fake ??= hashPassword('a password nobody has', cost));

  const https = (req) => secure ?? (req.secure || String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() === 'https');
  const setCookie = (req, res, token) => res.cookie(COOKIE, token, { httpOnly: true, secure: https(req), sameSite: 'lax', path: '/', maxAge: SESSION_MS });
  const clearCookie = (req, res) => res.clearCookie(COOKIE, { httpOnly: true, secure: https(req), sameSite: 'lax', path: '/' });
  const fail = (res, status, error, more) => res.status(status).json({ error, ...more });
  // Every answer here is one player's own: nothing in between may keep it.
  r.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  // A page of another site cannot act for a logged-in player: the browser says where a request comes from, and the
  // cookie is not sent with another site's requests anyway.
  r.use((req, res, next) => {
    if (req.method !== 'GET' && req.headers['sec-fetch-site'] === 'cross-site') return fail(res, 403, 'failed');
    next();
  });
  // Plain JSON only, as a browser sends it: a body that arrives compressed is refused, not unpacked.
  const small = express.json({ limit: '2kb', inflate: false }), large = express.json({ limit: '2mb', inflate: false });
  const wrap = (work) => (req, res) => work(req, res).catch((e) => {
    if (e?.busy) return fail(res, 429, 'busy');
    console.error('[7tics] accounts:', e?.message ?? e);
    if (!res.headersSent) fail(res, 503, 'failed');
  });

  // Who the cookie says is here: { user, token } or null.
  async function who(req) {
    const c = cookieOf(req);
    if (!c || c.length > 100) return null;
    const token = sha(c), s = await store.session(token);
    if (!s) return null;
    if (s.expires <= now()) {
      await store.dropSession(token);
      return null;
    }
    const user = await store.userById(s.userId);
    return user ? { user, token, expires: s.expires } : null;
  }
  async function open(req, res, user) {
    const c = randomBytes(32).toString('base64url');
    await store.newSession(sha(c), user.id, now() + SESSION_MS);
    setCookie(req, res, c);
  }
  const signedIn = (work) => wrap(async (req, res) => {
    const w = await who(req);
    if (!w) return fail(res, 401, 'signed_out');
    return work(req, res, w);
  });

  r.get('/', wrap(async (req, res) => {
    if (!store) return res.json({ on: false, mail: false, user: null });
    const w = await who(req);
    if (w && w.expires - now() < SESSION_MS - RENEW_MS) {
      await store.extendSession(w.token, now() + SESSION_MS);
      setCookie(req, res, cookieOf(req));
    }
    res.json({ on: true, mail: !!mailer, user: w ? shown(w.user) : null });
  }));
  r.use((req, res, next) => (!store ? fail(res, 503, 'off') : lim.call.take(visitor(req)) ? next() : fail(res, 429, 'busy')));

  r.post('/signup', small, wrap(async (req, res) => {
    const email = String(req.body?.email ?? '').trim(), name = String(req.body?.name ?? '').trim(), password = req.body?.password;
    const off = emailProblem(email);
    if (off) return fail(res, 400, 'email', { why: off });
    const bad = nameProblem(name);
    if (bad) return fail(res, 400, 'name', { why: bad });
    const weak = typeof password !== 'string' ? 'short' : passwordProblem(password, name, email);
    if (weak) return fail(res, 400, 'password', { why: weak });
    // Saying that a name or an email is taken tells who has an account, so the asking is counted; the accounts made are
    // counted apart, and only once nothing is taken.
    if (!lim.signupTry.take(visitor(req))) return fail(res, 429, 'busy');
    if (await store.userByKey(nameKey(name))) return fail(res, 409, 'taken');
    if (await store.userByEmail(emailKey(email))) return fail(res, 409, 'email_taken');
    if (!lim.signupVisitor.take(visitor(req)) || !lim.signupAll.take('all')) return fail(res, 429, 'busy');
    if (await store.countUsers() >= L.players) return fail(res, 503, 'off');
    const pass = await hashing(() => hashPassword(password, cost));
    const made = await store.createUser({ name, key: nameKey(name), pass, email, emailKey: emailKey(email) });
    if (!made.user) return fail(res, 409, made.taken === 'email' ? 'email_taken' : 'taken');
    await open(req, res, made.user);
    res.status(201).json({ user: shown(made.user) });
  }));

  r.post('/login', small, wrap(async (req, res) => {
    const id = String(req.body?.id ?? '').trim(), password = req.body?.password;
    if (typeof password !== 'string' || !id || id.length > 254 || password.length > 1000) return fail(res, 401, 'no_match');
    const key = isEmail(id) ? emailKey(id) : nameKey(id);
    if (!lim.loginVisitor.take(visitor(req)) || !lim.loginName.take(key)) return fail(res, 429, 'busy');
    const user = isEmail(id) ? await store.userByEmail(key) : await store.userByKey(key);
    const ok = await hashing(async () => checkPassword(password, user ? user.pass : await fakeHash()));
    if (!user || !ok) return fail(res, 401, 'no_match');
    await open(req, res, user);
    res.json({ user: shown(user) });
  }));

  r.post('/logout', small, wrap(async (req, res) => {
    const c = cookieOf(req);
    if (c && c.length <= 100) await store.dropSession(sha(c));
    clearCookie(req, res);
    res.json({ ok: true });
  }));

  r.post('/password', small, signedIn(async (req, res, w) => {
    const { password, next } = req.body ?? {};
    if (!lim.change.take(w.user.id)) return fail(res, 429, 'busy');
    if (typeof password !== 'string' || password.length > 1000 || !(await hashing(() => checkPassword(password, w.user.pass)))) return fail(res, 401, 'no_match');
    const weak = typeof next !== 'string' ? 'short' : passwordProblem(next, w.user.name);
    if (weak) return fail(res, 400, 'password', { why: weak });
    await store.setPass(w.user.id, await hashing(() => hashPassword(next, cost)));
    await store.dropSessionsOf(w.user.id, w.token);
    await store.dropResetsOf(w.user.id);
    res.json({ ok: true });
  }));

  r.post('/email', small, signedIn(async (req, res, w) => {
    const email = String(req.body?.email ?? '').trim(), { password } = req.body ?? {};
    if (!lim.change.take(w.user.id)) return fail(res, 429, 'busy');
    const off = emailProblem(email);
    if (off) return fail(res, 400, 'email', { why: off });
    if (typeof password !== 'string' || password.length > 1000 || !(await hashing(() => checkPassword(password, w.user.pass)))) return fail(res, 401, 'no_match');
    if (!(await store.setEmail(w.user.id, email, emailKey(email)))) return fail(res, 409, 'email_taken');
    await store.dropResetsOf(w.user.id);   // a link mailed to the old address opens nothing now
    res.json({ user: shown({ ...w.user, email }) });
  }));

  // The answer is the same, and as quick, whether or not the email has an account: the mail goes out after it.
  r.post('/forgot', small, wrap(async (req, res) => {
    if (!mailer) return fail(res, 503, 'no_mail');
    const email = String(req.body?.email ?? '').trim();
    const lang = req.body?.lang === 'fr' ? 'fr' : 'en';   // the language of the page it was asked on
    const off = emailProblem(email);
    if (off) return fail(res, 400, 'email', { why: off });
    if (!lim.forgotVisitor.take(visitor(req)) || !lim.forgotEmail.take(emailKey(email)) || !lim.forgotAll.take('all')) return fail(res, 429, 'busy');
    const user = await store.userByEmail(emailKey(email));
    if (user) {
      const token = randomBytes(32).toString('base64url');
      await store.newReset(sha(token), user.id, now() + RESET_MS);
      Promise.resolve().then(() => mailer.send({ to: user.email, ...resetMail(user.name, `${page[lang]}#reset=${token}`, lang) }))
        .catch((e) => console.error('[7tics] accounts: a reset mail was not sent:', e?.message ?? e));
    }
    res.json({ ok: true });
  }));

  r.post('/reset/check', small, wrap(async (req, res) => {
    if (!lim.resetVisitor.take(visitor(req))) return fail(res, 429, 'busy');
    const token = tokenOf(req.body?.token), kept = token && (await store.reset(token));
    const user = kept && kept.expires > now() ? await store.userById(kept.userId) : null;
    if (!user) return fail(res, 410, 'expired');
    res.json({ name: user.name });
  }));

  r.post('/reset', small, wrap(async (req, res) => {
    if (!lim.resetVisitor.take(visitor(req))) return fail(res, 429, 'busy');
    const token = tokenOf(req.body?.token), { password } = req.body ?? {};
    const kept = token && (await store.reset(token));
    const user = kept && kept.expires > now() ? await store.userById(kept.userId) : null;
    if (!user) return fail(res, 410, 'expired');
    const weak = typeof password !== 'string' ? 'short' : passwordProblem(password, user.name, user.email);
    if (weak) return fail(res, 400, 'password', { why: weak });   // the link still works: it is used up below
    const pass = await hashing(() => hashPassword(password, cost));
    if ((await store.takeReset(token, now())) !== user.id) return fail(res, 410, 'expired');   // used meanwhile
    await store.setPass(user.id, pass);
    await store.dropSessionsOf(user.id);
    await store.dropResetsOf(user.id);
    await open(req, res, user);
    res.json({ user: shown(user) });
  }));

  r.post('/delete', small, signedIn(async (req, res, w) => {
    const { password } = req.body ?? {};
    if (!lim.change.take(w.user.id)) return fail(res, 429, 'busy');
    if (typeof password !== 'string' || password.length > 1000 || !(await hashing(() => checkPassword(password, w.user.pass)))) return fail(res, 401, 'no_match');
    await store.deleteUser(w.user.id);
    clearCookie(req, res);
    res.json({ ok: true });
  }));

  r.get('/record', signedIn(async (req, res, w) => {
    if (!lim.read.take(w.user.id)) return fail(res, 429, 'busy');
    const kept = await store.record(w.user.id);
    res.json({ rev: kept?.rev ?? 0, record: kept?.record ?? empty() });
  }));

  r.put('/record', large, signedIn(async (req, res, w) => {
    if (!lim.write.take(w.user.id)) return fail(res, 429, 'busy');
    const sent = clean({ days: req.body?.days });
    if (!sent) return fail(res, 400, 'failed');
    const last = new Date(now() + AHEAD_MS).toISOString().slice(0, 10);
    if (Object.keys(sent.days).some((day) => day > last)) return fail(res, 400, 'failed');   // a day that has not begun
    let many = false;
    const { rev } = await store.changeRecord(w.user.id, (old) => {
      const was = old ? clean(old) ?? empty() : empty();
      const all = merge(was, sent);
      if (Object.keys(all.days).length > MOST_DAYS) {
        many = true;
        return null;
      }
      return same(all, was) ? null : all;
    });
    if (many) return fail(res, 413, 'failed');
    res.json({ rev });
  }));

  r.use((err, req, res, next) => {   // a body that is not JSON, or too large
    if (res.headersSent) return next(err);
    fail(res, err?.status === 413 || err?.status === 415 ? err.status : 400, 'failed');
  });

  if (store) {
    const sweep = () => store.dropExpired(now()).catch(() => {});
    sweep();
    setInterval(sweep, 24 * hour).unref();
  }
  return r;
}
