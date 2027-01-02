// account.mjs — an account is optional. Anyone plays straight away as a guest, with the record kept in the browser;
// signing up (an email, a username and a password) keeps it on the server too, so it is there on every device the
// player logs in on, with the username or the email. The email is what a forgotten password is reset through.
//
// What is kept for an account is the finished rounds, a day at a time. Two devices that both played are merged, never
// overwritten: of two plays of the same chart the earlier one stands, so a chart cannot be played again elsewhere for
// a better result. The rating is not kept: it is worked out from the rounds, as everywhere.
//
// Shared by the page, the server and the tests: the rules for an email, a name and a password, what a record may hold,
// how two become one, and the page's calls to the server. No dependencies beyond the game's own lists.
import { isDate } from './engine.mjs';
import { FAULTS, GHOSTS } from './match.mjs';

// ============================================================ emails, names and passwords

export const NAME_MIN = 3, NAME_MAX = 20, PASS_MIN = 8, PASS_MAX = 200, EMAIL_MAX = 254;
// Names that would read as the site speaking.
const RESERVED = ['admin', 'administrator', 'mod', 'moderator', 'support', 'help', 'staff', 'system', 'official', 'root',
  'guest', 'ghost', 'null', 'undefined', 'anonymous', '7tics', 'seventics', 'sventics', 'voldesk', 'svenn'];
// The passwords tried first by anyone guessing.
const COMMON = ['password', 'password1', 'password12', 'password123', 'passw0rd', '12345678', '123456789', '1234567890',
  '87654321', 'qwertyui', 'qwertyuiop', 'qwerty123', '1q2w3e4r', '1q2w3e4r5t', 'iloveyou', 'sunshine', 'princess',
  'football', 'baseball', 'superman', 'trustno1', 'letmein1', 'welcome1', 'abc12345', 'abcd1234', 'asdfghjk',
  'asdfghjkl', 'zaq12wsx', 'admin123', 'changeme', 'computer', 'internet', 'whatever', 'starwars', 'bitcoin1'];

// Two names are the same player when these are equal: capitals do not tell names apart.
export const nameKey = (name) => String(name ?? '').trim().toLowerCase();
// The same for two emails. (An address may tell capitals apart before the @; no mailbox a person signs up with does.)
export const emailKey = (email) => String(email ?? '').trim().toLowerCase();
// What is wrong with an email, or null. Only its shape: whether it is anyone's shows when a reset is mailed to it.
export function emailProblem(email) {
  const e = String(email ?? '').trim();
  if (!e) return 'empty';
  if (e.length > EMAIL_MAX) return 'long';
  const at = e.lastIndexOf('@'), box = e.slice(0, at), host = e.slice(at + 1);
  if (at < 1 || box.length > 64 || !/^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+$/.test(box) || box.startsWith('.') || box.endsWith('.') || box.includes('..')) return 'shape';
  if (!/^(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+(?:[A-Za-z]{2,63}|xn--[A-Za-z0-9-]{1,59})$/.test(host)) return 'shape';
  return null;
}
// What a player logs in with is their email when it has an @ (a name never does), and their name otherwise.
export const isEmail = (id) => String(id ?? '').includes('@');
// What is wrong with a name, or null.
export function nameProblem(name) {
  const n = String(name ?? '').trim();
  if (n.length < NAME_MIN) return 'short';
  if (n.length > NAME_MAX) return 'long';
  if (!/^[A-Za-z0-9_-]+$/.test(n)) return 'chars';
  if (!/[A-Za-z0-9]/.test(n)) return 'chars';
  if (RESERVED.includes(nameKey(n))) return 'reserved';
  return null;
}
// A password as it is checked: the same characters however the keyboard made them.
export const normPassword = (password) => String(password ?? '').normalize('NFKC');
// What is wrong with a new password, or null.
export function passwordProblem(password, name = '', email = '') {
  const p = normPassword(password), chars = [...p], low = p.toLowerCase();
  if (chars.length < PASS_MIN) return 'short';
  if (chars.length > PASS_MAX) return 'long';
  if (name && low === nameKey(name)) return 'name';
  if (email && (low === emailKey(email) || low === emailKey(email).split('@')[0])) return 'name';
  if (COMMON.includes(low) || new Set(chars).size < 3) return 'common';
  return null;
}

// ============================================================ the record

const OUTS = ['none', 'stop', 'target', 'trend_break', 'time', 'comfort', 'skipped'];
const VOLS = ['calm', 'normal', 'fast'], TRENDS = ['down', 'flat', 'up'];
export const MOST_DAYS = 1500;

const real = (x) => typeof x === 'number' && Number.isFinite(x);
const num = (x, lo, hi) => (real(x) ? Math.min(hi, Math.max(lo, x)) : 0);
const int = (x, lo, hi) => Math.round(num(x, lo, hi));
const one = (x, of, or) => (of.includes(x) ? x : or);

// A finished round with every field it may have and nothing else, in one order (match.mjs's entryOf). null: not one.
function cleanEntry(e) {
  if (!e || typeof e !== 'object' || Array.isArray(e)) return null;
  const s = e.stratum;
  return {
    t: int(e.t, 0, 1e14),
    passed: e.passed === true, setupThere: e.setupThere === true, unfilled: e.unfilled === true, left: e.left === true,
    ghost: one(e.ghost, GHOSTS, GHOSTS[0]),
    stratum: s && VOLS.includes(s.vol) && TRENDS.includes(s.trend) ? { vol: s.vol, trend: s.trend } : null,
    out: one(e.out, OUTS, 'none'),
    faults: FAULTS.filter((f) => Array.isArray(e.faults) && e.faults.includes(f)),
    youR: num(e.youR, -1000, 1000), ghostR: num(e.ghostR, -1000, 1000), firstR: num(e.firstR, -1000, 1000),
    score: num(e.score, 0, 1), process: num(e.process, 0, 1),
    held: int(e.held, 0, 100000), soundAdds: int(e.soundAdds, 0, 1000), offAdds: int(e.offAdds, 0, 1000),
    side: one(e.side, ['long', 'short'], null),
    why: Array.isArray(e.why) ? e.why.filter((w) => typeof w === 'string' && /^[a-z_]{1,24}$/.test(w)).slice(0, 4) : [],
    reward: real(e.reward) ? Math.min(1000, Math.max(0, e.reward)) : null,
  };
}

// A record as it is kept: { v: 2, days: { 'YYYY-MM-DD': { live, done, rounds: [one to three rounds] } } },
// days in order, only those with a finished round. Whatever else was in it is left behind. null: not a record.
export function clean(record) {
  const days = record?.days;
  if (!days || typeof days !== 'object' || Array.isArray(days)) return null;
  const keys = Object.keys(days).filter(isDate).sort();
  if (keys.length > MOST_DAYS) return null;
  const out = {};
  for (const k of keys) {
    const d = days[k];
    if (!d || typeof d !== 'object' || !Array.isArray(d.rounds)) continue;
    const rounds = [];   // a day is played in order: what comes after a chart that was not finished is not kept
    for (const e of d.rounds.slice(0, 3)) {
      const c = cleanEntry(e);
      if (!c) break;
      rounds.push(c);
    }
    if (!rounds.length) continue;
    out[k] = { live: d.live === true, done: rounds.length === 3 && rounds.every(Boolean), rounds };
  }
  return { v: 2, days: out };
}
export const empty = () => ({ v: 2, days: {} });
// How many finished rounds a cleaned record holds.
export const finished = (record) => Object.values(record.days).reduce((n, d) => n + d.rounds.filter(Boolean).length, 0);
export const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// Of two plays of one chart, the one that stands: the earlier. Played in the same millisecond: always the same one.
function stands(p, q) {
  if (!p || !q) return p ?? q ?? null;
  if (p.t !== q.t) return p.t < q.t ? p : q;
  return JSON.stringify(p) <= JSON.stringify(q) ? p : q;
}
// Two cleaned records as one, whichever way round they are given. A day counts for the streak if the device whose
// first chart stands had opened it on its own date.
export function merge(a, b) {
  const days = {};
  for (const k of [...new Set([...Object.keys(a.days), ...Object.keys(b.days)])].sort()) {
    const x = a.days[k], y = b.days[k];
    if (!x || !y) {
      days[k] = x ?? y;
      continue;
    }
    const rounds = [0, 1, 2].map((i) => stands(x.rounds[i], y.rounds[i])).filter(Boolean);
    const p = x.rounds[0] ?? null, q = y.rounds[0] ?? null;
    const live = !p || !q ? (p ? x.live : q ? y.live : x.live || y.live) : same(p, q) ? x.live || y.live : rounds[0] === p ? x.live : y.live;
    days[k] = { live, done: rounds.length === 3 && rounds.every(Boolean), rounds };
  }
  return { v: 2, days };
}
// The days of `all` that `base` does not hold as they are: what has to be sent.
export function news(all, base) {
  const days = {};
  for (const [k, d] of Object.entries(all.days)) if (!base.days[k] || !same(d, base.days[k])) days[k] = d;
  return days;
}

// What of this device's store an account keeps: its finished rounds. The round in progress, the sound and the speed
// stay on the device.
export const carried = (state) => clean({ days: state.days }) ?? empty();
// Puts a record into this device's store. A round in progress stays, unless that chart is now finished.
export function adopt(state, record) {
  for (const [k, d] of Object.entries(record.days)) {
    const old = state.days[k], pending = old?.pending && !d.rounds[old.pending.i] ? old.pending : null;
    state.days[k] = { live: d.live, rounds: [...d.rounds], pending, done: d.done };
  }
  return state;
}

// ============================================================ the page's calls

export class AccountError extends Error {
  constructor(what, status = 0) {
    super(what);
    // 'offline', 'off', 'busy', 'signed_out', 'taken', 'email_taken', 'no_match', 'name', 'email', 'password',
    // 'no_mail' (the site cannot send mail), 'expired' (a reset link that was used or is too old), 'failed'
    this.what = what;
    this.status = status;
  }
}
async function call(path, { method = 'GET', body, fetch = globalThis.fetch, base = '' } = {}) {
  let r;
  try {
    r = await fetch(`${base}/api/account${path}`, {
      method, cache: 'no-store', credentials: 'same-origin',
      headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new AccountError('offline');
  }
  let j = null;
  try {
    j = await r.json();
  } catch {}
  if (r.ok && j) return j;
  const known = ['off', 'busy', 'signed_out', 'taken', 'email_taken', 'no_match', 'name', 'email', 'password', 'no_mail', 'expired'];
  const e = new AccountError(known.includes(j?.error) ? j.error : r.status === 429 ? 'busy' : r.status === 401 ? 'signed_out' : 'failed', r.status);
  e.why = j?.why ?? null;   // which rule a name, an email or a password broke
  throw e;
}

// { on, mail, user }: whether the site keeps accounts at all, whether it can mail a password reset, and who is logged
// in here ({ name, email }) or null.
export async function me(opts) {
  try {
    const j = await call('', opts);
    return { on: j.on === true, mail: j.mail === true, user: j.user ?? null };
  } catch (e) {
    if (e.what === 'offline') throw e;
    return { on: false, mail: false, user: null };
  }
}
const post = (path, body, opts) => call(path, { ...opts, method: 'POST', body });
export const signUp = async (email, name, password, opts) => (await post('/signup', { email, name, password }, opts)).user;
// `id`: the player's name or their email.
export const logIn = async (id, password, opts) => (await post('/login', { id, password }, opts)).user;
export const logOut = async (opts) => post('/logout', {}, opts);
export const changePassword = async (password, next, opts) => post('/password', { password, next }, opts);
export const changeEmail = async (password, email, opts) => (await post('/email', { password, email }, opts)).user;
// Asks for a reset link by mail. The answer is the same whether or not the email has an account.
export const forgot = async (email, opts, lang) => post('/forgot', lang ? { email, lang } : { email }, opts);   // lang: the page's, for the mail
// Whose password a reset link is for ({ name }), while the link still works.
export const resetCheck = async (token, opts) => post('/reset/check', { token }, opts);
// Sets the new password and logs this browser in.
export const reset = async (token, password, opts) => (await post('/reset', { token, password }, opts)).user;
export const deleteAccount = async (password, opts) => post('/delete', { password }, opts);

// Brings this device's record and the account's together and leaves the result in both. `record`: this device's,
// cleaned. Returns { record, rev, sent }: the merged record, the server's count of changes, whether anything was sent.
export async function sync(record, opts) {
  let mine = record;
  for (let go = 0; go < 4; go++) {
    const got = await call('/record', opts);
    const theirs = clean(got.record);
    if (!theirs) throw new AccountError('failed', 200);
    const all = merge(mine, theirs);
    if (same(all, theirs)) return { record: all, rev: got.rev, sent: go > 0 };
    const put = await call('/record', { ...opts, method: 'PUT', body: { days: news(all, theirs) } });
    if (put.rev === got.rev + 1) return { record: all, rev: put.rev, sent: true };
    mine = all;   // another device wrote in between: once more, with its rounds
  }
  throw new AccountError('busy');
}
