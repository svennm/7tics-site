// app.mjs — the 7tics daily on the page: the lobby with the year, a round, and the day's result. The rules are
// match.mjs's; this file only moves between screens, runs the clock, keeps the record and makes the noise.
import * as E from './engine.mjs';
import * as M from './match.mjs';
import * as More from './more.mjs';
import * as Learn from './learn.mjs';
import { Chart, setPalette } from './chart.mjs';
import * as FX from './fx.mjs';
import * as Store from './store.mjs';
import * as A from './account.mjs';
import { shareCard } from './card.mjs';
import { alpha, nextSkin, palette, setSkin } from './theme.mjs';
import * as I from './i18n.mjs';
import * as Fr from './match-fr.mjs';

const { t, tn } = I;
// What the round says, in the page's language. The rules are match.mjs's in every language.
const W = I.lang() === 'fr' ? Fr : M;

const $ = (id) => document.getElementById(id);
const BREATH_MS = 900;   // the clock waits this long after a trade ends, so what happened can be read

const S = {
  store: Store.load(),
  today: E.localDate(),
  date: null,        // the day on the screen
  set: null,         // its three rounds, from the server
  i: 0,              // the round
  m: null,           // the round being played (match.mjs's Round)
  log: [],           // what was done in it: [candles played, what, with what]
  again: false,      // the same chart again: for practice, not rated, not kept
  before: M.newRating(),
  ghost: 'no_add',
  habits: undefined,
  targetR: M.TARGET_R,   // the target follows the stop at this many R; null: it was put at a price, or there is none
  hold: false,       // a line is held: the clock waits
  said: [],          // the reasons in the sentence before a trade, at most three
  breath: 0,         // the clock waits until then
  view: '',
  screen: 'lobby',   // lobby, round or summary
  sel: null,         // the day picked in the year
};
let chart = null;
let besides = [];   // the charts beside the played one: the same round in longer candles
// For a page that drives the game from outside (the walkthrough that checks it): the state and the chart, read only.
export const peek = () => ({ S, chart });

// ---- small things

const pad3 = (n) => String(n).padStart(3, '0');
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const sgn = (side) => (side === 'long' ? 1 : -1);
const rMark = (r) => (r > 0.0049 ? 'win' : r < -0.0049 ? 'loss' : 'flat');
const { prettyDay, shortDay, prettyRange } = I;
const rec = () => Store.day(S.store, S.date, S.today);
const keep = () => Store.save(S.store);
// "Nvidia (NVDA)"; a name that is its id in other letters is shown once ("Gold"), and a name that is a word is said in
// the page's language, with the id it then no longer repeats ("Or (GOLD)").
function nameOf(tr) {
  const name = I.known(tr.name);
  return name.toUpperCase() === tr.coin ? name : `${name} (${tr.coin})`;
}
const stateOf = (e) => (e.unfilled ? t('Not filled') : e.passed ? t('Passed') : M.fmtR(e.youR));

let toastTimer = 0;
function toast(text) {
  const el = $('toast');
  el.textContent = text;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.hidden = true), 2200);
}

// The ghost's face. mood: idle, smug, sad. Its colours are the skin's, so they are given as CSS variables.
function ghostFace(mood = 'idle') {
  const body = 'M10 57V30a22 22 0 0 1 44 0v27l-7.300-6-7.400 6-7.300-6-7.300 6-7.400-6z';
  const eyes = mood === 'sad'
    ? '<path d="M20 31q4.500-4.500 9 0M35 31q4.500-4.500 9 0" fill="none" stroke="#15110a" stroke-width="3.200" stroke-linecap="round"/>'
    : mood === 'smug'
      ? '<ellipse class="eye" cx="24.500" cy="30" rx="4" ry="5.500" fill="#15110a"/><path d="M35 30q4.500-4.500 9 0" fill="none" stroke="#15110a" stroke-width="3.200" stroke-linecap="round"/>'
      : '<ellipse class="eye" cx="24.500" cy="30" rx="4" ry="5.500" fill="#15110a"/><ellipse class="eye" cx="39.500" cy="30" rx="4" ry="5.500" fill="#15110a"/>';
  const mouth = mood === 'sad' ? '<path d="M27 43q5-4 10 0" fill="none" stroke="#15110a" stroke-width="2.800" stroke-linecap="round"/>'
    : mood === 'smug' ? '<path d="M26 40q6 6 13-1" fill="none" stroke="#15110a" stroke-width="2.800" stroke-linecap="round"/>'
      : '<ellipse cx="32" cy="41.500" rx="3.200" ry="3.800" fill="#15110a"/>';
  return `<svg viewBox="0 0 64 64" aria-hidden="true"><path d="${body}" transform="translate(0 4)" style="fill:var(--pop-d)"/><path d="${body}" style="fill:var(--info)"/>
<path d="M17 30a15 15 0 0 1 9-13.500" fill="none" stroke="#fff" stroke-opacity="0.55" stroke-width="3" stroke-linecap="round"/>${eyes}${mouth}</svg>`;
}
const setGhost = (el, mood) => {
  el.innerHTML = ghostFace(mood);
};

function show(view) {
  for (const v of ['lobby', 'round', 'summary']) $(v).hidden = v !== view;
  document.body.classList.toggle('in-round', view === 'round');
  S.screen = view;
  if (view !== 'round') {
    persist();
    chart?.stop();
    for (const b of besides) b.stop();
    scrollTo(0, 0);
    settle();
  }
}

// ============================================================ the account

// Anyone plays as a guest, with the record in this browser. A player who signs up (email, username, password) or logs
// in has the finished rounds kept on the server too, and they are brought together with this browser's whenever the
// page opens, a round ends or the player comes back to the tab. S.store.owner says whose rounds this browser holds:
// a name, or null for a guest's.
const acct = {
  known: false,    // the server has said whether it keeps accounts, and who is logged in here
  on: false,       // it keeps them
  mail: false,     // it can mail a link that resets a forgotten password
  user: null,      // { name, email }, logged in here
  view: 'form',    // what the sheet shows a player who is not logged in: form (sign up, log in), lost, new
  token: null,     // from a reset link this page was opened with
  claim: null,     // a name this browser's record is about to become, once no round is being played
  fresh: null,     // { name, record }: the account's record, to be taken in once no round is being played
  state: '',       // saved, saving, waiting (not saved yet: the server could not be reached)
  syncing: false, again: false, at: 0,
  tab: 'signup',
};
const sameName = (a, b) => !!a && !!b && A.nameKey(a) === A.nameKey(b);
const midRound = () => S.screen === 'round' && S.view !== 'result';

const EMAIL_WORDS = { empty: t('Type your email.'), long: t('That email is too long.'), shape: t("That doesn't look like an email address.") };
const NAME_WORDS = { short: t('A name is at least {n} characters.', { n: A.NAME_MIN }), long: t('A name is at most {n} characters.', { n: A.NAME_MAX }), chars: t('Letters, digits, - and _ only.'), reserved: t("That name isn't available.") };
const PASS_WORDS = { short: t('A password is at least {n} characters.', { n: A.PASS_MIN }), long: t('That password is too long.'), name: t("Your password can't be your name or your email."), common: t('That password is too easy to guess.') };
function errorWords(e) {
  const w = e?.what;
  if (w === 'name') return NAME_WORDS[e.why] ?? NAME_WORDS.chars;
  if (w === 'password') return PASS_WORDS[e.why] ?? PASS_WORDS.short;
  if (w === 'email') return EMAIL_WORDS[e.why] ?? EMAIL_WORDS.shape;
  if (w === 'taken') return t('That name is taken.');
  if (w === 'email_taken') return t('That email already has an account. Log in with it instead.');
  if (w === 'no_match') return t("That login and password don't match.");
  if (w === 'no_mail') return t("Resetting by email isn't switched on yet.");
  if (w === 'expired') return t('That link has been used, or is more than an hour old.');
  if (w === 'busy') return t('Too many tries. Wait a few minutes.');
  if (w === 'offline') return t("Can't reach 7tics. Check your connection.");
  if (w === 'signed_out') return t('You are logged out here. Log in again.');
  return t("That didn't work. Try again in a moment.");
}

function renderAccount() {
  const owner = S.store.owner, inn = !!acct.user, line = $('acctline');
  line.hidden = !(acct.on || inn || owner);
  $('b-signup').hidden = inn || !!owner || !acct.on;
  $('b-login').hidden = inn || !acct.on;
  $('b-acct').hidden = !inn;
  const text = $('acct-text');
  text.textContent = '';
  if (inn || owner) {
    const b = document.createElement('b'), i = document.createElement('i');
    b.textContent = inn ? acct.user.name : owner;
    i.textContent = !inn ? (acct.known ? t('Logged out on this device') : t('Not saved yet: offline')) : acct.state === 'waiting' ? t('Not saved yet: will try again') : acct.state === 'saving' ? t('Saving…') : t('Saved to your account');
    i.className = inn && acct.state === 'saved' ? '' : 'wait';
    text.append(b, ' ', i);
  } else text.textContent = t('You are playing as a guest. Your rating is kept in this browser.');
  $('sum-keep').hidden = inn || !!owner || !acct.on;
  const top = $('top-acct');
  top.hidden = line.hidden;
  top.textContent = inn ? acct.user.name : owner ? t('Log in') : t('Sign up');
  // Where the bar is short of room and the words are long (French on a phone) it shows one short word instead.
  if (inn) delete top.dataset.brief, top.removeAttribute('aria-label');
  else (top.dataset.brief = t('Account')), top.setAttribute('aria-label', top.textContent);
  top.classList.toggle('gold', !inn);
  top.classList.toggle('ghost', inn);
  const kept = inn ? t('Your record and your rating are kept with your account, and in this browser.') : acct.on ? t('Your record and your rating are kept in this browser only, unless you make an account.') : null;
  if (kept) $('fine-kept').textContent = $('sheet-kept').textContent = kept;
  const view = acct.view === 'new' ? 'new' : inn ? 'user' : acct.view;
  for (const [id, is] of [['acct-guest', 'form'], ['acct-lost', 'lost'], ['acct-new', 'new'], ['acct-user', 'user']]) $(id).hidden = view !== is;
  $('acct-forgot').hidden = acct.tab !== 'login' || !acct.mail;
  if (inn) {
    $('acct-who').textContent = acct.user.name;
    $('acct-mail').textContent = acct.user.email ?? t('none yet');
    $('acct-em').querySelector('summary').textContent = acct.user.email ? t('Change my email') : t('Add my email');
    const n = A.finished(A.carried(S.store));
    $('acct-state').textContent = acct.state === 'waiting' ? t("Your latest rounds aren't saved to your account yet. They will be, once 7tics can be reached.") : tn(n, '{n} round saved to your account.', '{n} rounds saved to your account.');
  }
}

// Whose rounds this browser holds from now on. Another player's are not this one's: they go.
function own(name) {
  if (S.store.owner && !sameName(S.store.owner, name)) S.store.days = {};
  S.store.owner = name;
  keep();
}
// Takes in what the account brought, when no round is being played: a round in progress is never pulled away.
function settle() {
  if (midRound()) return;
  let changed = false;
  if (acct.claim) {
    own(acct.claim);
    acct.claim = null;
    changed = true;
    syncNow();
  }
  const f = acct.fresh;
  acct.fresh = null;
  if (f && acct.user && sameName(acct.user.name, f.name) && sameName(S.store.owner, f.name)) {
    const mine = A.carried(S.store), all = A.merge(mine, f.record);   // with whatever was finished here meanwhile
    if (!A.same(all, mine)) {
      A.adopt(S.store, all);
      keep();
      changed = true;
    }
    if (!A.same(all, f.record)) syncNow();
  }
  if (changed && S.screen === 'lobby') renderLobby();
  renderAccount();
}

async function syncNow() {
  if (!acct.user || acct.claim) return;
  if (acct.syncing) {
    acct.again = true;
    return;
  }
  const name = acct.user.name;
  acct.syncing = true;
  acct.state = 'saving';
  renderAccount();
  try {
    const got = await A.sync(A.carried(S.store));
    if (sameName(acct.user?.name, name)) {
      acct.fresh = { name, record: got.record };
      acct.state = 'saved';
      acct.at = Date.now();
    }
  } catch (e) {
    if (e.what === 'signed_out' && sameName(acct.user?.name, name)) acct.user = null;   // logged out elsewhere: the rounds stay here for the next log in
    else acct.state = 'waiting';
  }
  acct.syncing = false;
  settle();
  if (acct.again) {
    acct.again = false;
    syncNow();
  }
}

async function initAccount() {
  renderAccount();
  let me;
  try {
    me = await A.me();
  } catch {
    return renderAccount();   // offline: asked again when the page is looked at next
  }
  acct.known = true;
  acct.on = me.on;
  acct.mail = me.on && me.mail;
  acct.user = me.on ? me.user : null;
  if (acct.user) acct.claim = acct.user.name;
  settle();
  if (acct.token && acct.on) openReset();
}
function wake() {
  if (document.visibilityState !== 'visible') return;
  if (!acct.known) initAccount();
  else if (acct.user && !midRound() && (acct.state === 'waiting' || Date.now() - acct.at > 60000)) syncNow();
}

function openAccount(tab) {
  if (acct.view !== 'new' || tab) acct.view = 'form';
  if (tab) setTab(tab);
  for (const id of ['acct-err', 'user-err', 'pw-err', 'em-err', 'del-err', 'fg-err']) $(id).textContent = '';
  $('acct-pw').open = $('acct-em').open = $('acct-del').open = false;
  renderAccount();
  if (!$('acct').open) $('acct').showModal();
  if (acct.view === 'new') $('rs-pass').focus();
  else if (!acct.user) $(acct.tab === 'signup' ? 'acct-email' : 'acct-name').focus();
}
function setTab(tab) {
  acct.tab = tab;
  const fresh = tab === 'signup', name = $('acct-name');
  $('tab-signup').setAttribute('aria-selected', String(fresh));
  $('tab-login').setAttribute('aria-selected', String(!fresh));
  $('f-email').hidden = $('acct-lead').hidden = !fresh;
  $('l-name').textContent = fresh ? t('Username') : t('Username or email');
  name.maxLength = fresh ? A.NAME_MAX : A.EMAIL_MAX;
  if (fresh && name.value.includes('@')) name.value = '';
  $('acct-pass').autocomplete = fresh ? 'new-password' : 'current-password';
  $('acct-go').textContent = fresh ? t('Sign up') : t('Log in');
  $('acct-title').textContent = fresh ? t('Keep your rating') : t('Welcome back');
  $('acct-err').textContent = '';
  $('acct-forgot').hidden = fresh || !acct.mail;
  $('acct-note').textContent = fresh
    ? t("Your email is how you reset a forgotten password. Your username is the name on your rating. The rounds you've played here as a guest come with you.")
    : t('Rounds played in this browser as a guest are added to your record. Where a chart was played twice, the earlier play stands.');
}
const busy = (form, on) => form.querySelectorAll('button, input').forEach((el) => (el.disabled = on));
function showHide(input, btn) {
  const on = input.type === 'password';
  input.type = on ? 'text' : 'password';
  btn.textContent = on ? t('Hide') : t('Show');
  btn.setAttribute('aria-pressed', String(on));
}
// This browser is now `user`'s: logged in by signing up, logging in or a reset link.
function entered(user, words, fresh = false) {
  acct.known = acct.on = true;
  acct.user = user;
  acct.claim = user.name;
  acct.state = 'saving';
  acct.view = 'form';
  acct.token = null;
  $('acct').close();
  toast(words);
  if (!fresh && S.screen === 'summary') openDay(S.today);   // the day on the screen may not be this player's
  else settle();
}

async function submitAccount(ev) {
  ev.preventDefault();
  const form = $('acct-form'), err = $('acct-err'), fresh = acct.tab === 'signup';
  const email = $('acct-email').value.trim(), name = $('acct-name').value.trim(), pass = $('acct-pass').value;
  err.textContent = '';
  if (fresh) {
    const off = A.emailProblem(email), bad = off ? null : A.nameProblem(name), weak = off || bad ? null : A.passwordProblem(pass, name, email);
    if (off || bad || weak) return void (err.textContent = off ? EMAIL_WORDS[off] : bad ? NAME_WORDS[bad] : PASS_WORDS[weak]);
  } else if (!name || !pass) return void (err.textContent = t('Type your username or email, and your password.'));
  busy(form, true);
  try {
    const user = fresh ? await A.signUp(email, name, pass) : await A.logIn(name, pass);
    $('acct-pass').value = '';
    entered(user, fresh ? t("You're in, {name}", { name: user.name }) : t('Welcome back, {name}', { name: user.name }), fresh);
  } catch (e) {
    err.textContent = errorWords(e);
  }
  busy(form, false);
}

// A forgotten password: a link is mailed, and the page it opens asks for a new one.
function openLost() {
  const typed = $('acct-name').value.trim();
  acct.view = 'lost';
  $('fg-email').value = A.isEmail(typed) ? typed : '';
  $('fg-err').textContent = '';
  $('fg-sent').hidden = true;
  $('fg-form').hidden = $('fg-lead').hidden = false;
  renderAccount();
  if (!$('acct').open) $('acct').showModal();
  $('fg-email').focus();
}
async function submitLost(ev) {
  ev.preventDefault();
  const form = $('fg-form'), err = $('fg-err'), email = $('fg-email').value.trim();
  const off = A.emailProblem(email);
  err.textContent = off ? EMAIL_WORDS[off] : '';
  if (off) return;
  busy(form, true);
  try {
    await A.forgot(email, undefined, I.lang());
    form.hidden = $('fg-lead').hidden = true;
    $('fg-sent').hidden = false;
  } catch (e) {
    err.textContent = errorWords(e);
  }
  busy(form, false);
}
// The page was opened with a reset link: ask for the new password, or say that the link no longer works.
async function openReset() {
  acct.view = 'new';
  $('rs-live').hidden = false;
  $('rs-dead').hidden = true;
  $('rs-err').textContent = '';
  $('rs-pass').value = '';
  openAccount();
  try {
    const { name } = await A.resetCheck(acct.token);
    $('rs-name').value = name;
    $('rs-lead').textContent = t('A new password for {name}. Saving it logs you in here and logs every other device out.', { name });
  } catch (e) {
    if (e.what === 'expired') deadLink();
    else $('rs-err').textContent = errorWords(e);
  }
}
function deadLink() {
  acct.token = null;
  $('rs-live').hidden = true;
  $('rs-dead').hidden = false;
  $('rs-again').hidden = !acct.mail;
}
async function submitReset(ev) {
  ev.preventDefault();
  const form = $('rs-form'), err = $('rs-err'), pass = $('rs-pass').value;
  const weak = A.passwordProblem(pass, $('rs-name').value);
  err.textContent = weak ? PASS_WORDS[weak] : '';
  if (weak) return;
  busy(form, true);
  try {
    if (acct.user && !acct.claim) await A.sync(A.carried(S.store)).catch(() => {});   // whoever was logged in here keeps their rounds
    const user = await A.reset(acct.token, pass);
    $('rs-pass').value = '';
    entered(user, t('New password saved, {name}', { name: user.name }));
  } catch (e) {
    if (e.what === 'expired') deadLink();
    else err.textContent = errorWords(e);
  }
  busy(form, false);
}

// Logging out leaves this browser a guest's, with nothing in it: the rounds are the account's, and go with it.
async function logOut() {
  const err = $('user-err'), btn = $('acct-out');
  err.textContent = '';
  btn.disabled = true;
  try {
    if (acct.claim) own(acct.claim), (acct.claim = null);
    await A.sync(A.carried(S.store));   // nothing played here is left behind
    await A.logOut();
    acct.user = acct.fresh = null;
    acct.state = '';
    S.store.owner = null;
    S.store.days = {};
    keep();
    $('acct').close();
    toast(t('Logged out'));
    openDay(S.today);
  } catch (e) {
    if (e.what === 'signed_out') {
      acct.user = null;
      $('acct').close();
    } else err.textContent = e.what === 'offline' ? t("Can't reach 7tics, so your latest rounds can't be saved first. Try again when you're back online.") : errorWords(e);
  }
  btn.disabled = false;
  renderAccount();
}
async function changePassword(ev) {
  ev.preventDefault();
  const form = $('pw-form'), err = $('pw-err'), old = $('pw-old').value, next = $('pw-new').value;
  err.className = 'err';
  const weak = A.passwordProblem(next, acct.user?.name);
  if (!old || weak) return void (err.textContent = !old ? t('Type your current password.') : PASS_WORDS[weak]);
  busy(form, true);
  try {
    await A.changePassword(old, next);
    $('pw-old').value = $('pw-new').value = '';
    err.className = 'err ok';
    err.textContent = t('Changed. Your other devices were logged out.');
  } catch (e) {
    err.textContent = e.what === 'no_match' ? t("That's not your current password.") : errorWords(e);
  }
  busy(form, false);
}
async function changeEmail(ev) {
  ev.preventDefault();
  const form = $('em-form'), err = $('em-err'), email = $('em-new').value.trim(), pass = $('em-pass').value;
  err.className = 'err';
  const off = A.emailProblem(email);
  if (off || !pass) return void (err.textContent = off ? EMAIL_WORDS[off] : t('Type your password.'));
  busy(form, true);
  try {
    const user = await A.changeEmail(pass, email);
    if (acct.user) acct.user.email = user.email;
    $('em-new').value = $('em-pass').value = '';
    renderAccount();
    err.className = 'err ok';
    err.textContent = t('Changed.');
  } catch (e) {
    err.textContent = e.what === 'no_match' ? t("That's not your password.") : e.what === 'email_taken' ? t('Another account uses that email.') : errorWords(e);
  }
  busy(form, false);
}
async function deleteAccount(ev) {
  ev.preventDefault();
  const form = $('del-form'), err = $('del-err'), pass = $('del-pass').value;
  if (!pass) return void (err.textContent = t('Type your password.'));
  busy(form, true);
  try {
    await A.deleteAccount(pass);
    $('del-pass').value = '';
    acct.user = acct.fresh = acct.claim = null;
    acct.state = '';
    S.store.owner = null;   // the rounds stay in this browser, as a guest's
    keep();
    $('acct').close();
    toast(t('Account deleted'));
    renderAccount();
  } catch (e) {
    err.textContent = e.what === 'no_match' ? t("That's not your password.") : errorWords(e);
  }
  busy(form, false);
}

function wireAccount() {
  const sheet = $('acct');
  $('b-signup').addEventListener('click', () => openAccount('signup'));
  $('sum-signup').addEventListener('click', () => openAccount('signup'));
  $('b-login').addEventListener('click', () => openAccount('login'));
  $('b-acct').addEventListener('click', () => openAccount());
  $('top-acct').addEventListener('click', () => openAccount(acct.user ? undefined : S.store.owner ? 'login' : 'signup'));
  $('tab-signup').addEventListener('click', () => setTab('signup'));
  $('tab-login').addEventListener('click', () => setTab('login'));
  $('acct-show').addEventListener('click', () => showHide($('acct-pass'), $('acct-show')));
  $('rs-show').addEventListener('click', () => showHide($('rs-pass'), $('rs-show')));
  $('acct-form').addEventListener('submit', submitAccount);
  $('acct-forgot').addEventListener('click', openLost);
  $('fg-form').addEventListener('submit', submitLost);
  $('fg-back').addEventListener('click', () => openAccount('login'));
  $('rs-form').addEventListener('submit', submitReset);
  $('rs-again').addEventListener('click', openLost);
  $('em-form').addEventListener('submit', changeEmail);
  sheet.addEventListener('close', () => {
    if (acct.view !== 'form') acct.view = 'form', renderAccount();
  });
  $('acct-out').addEventListener('click', logOut);
  $('pw-form').addEventListener('submit', changePassword);
  $('del-form').addEventListener('submit', deleteAccount);
  sheet.addEventListener('click', (e) => {
    if (e.target === sheet) sheet.close();
  });
  document.addEventListener('visibilitychange', wake);
  addEventListener('online', wake);
  setTab('signup');
  // A reset link: the token is after the #, where only this page sees it, and leaves the address bar at once.
  const takeLink = () => {
    const link = /^#reset=([A-Za-z0-9_-]{40,64})$/.exec(location.hash);
    if (!link) return false;
    acct.token = link[1];
    history.replaceState(null, '', location.pathname + location.search);
    return true;
  };
  takeLink();
  addEventListener('hashchange', () => {   // the link opened in a tab that already had the page
    if (takeLink() && acct.known && acct.on) openReset();
  });
}

// ============================================================ the lobby

async function openDay(date, then) {
  persist();   // a round left half way is kept under its own day, and comes back as it was
  lessonOver();
  S.m = null;
  S.date = date;
  S.set = null;
  show('lobby');
  renderLobby();
  try {
    const r = await fetch(`/api/daily/${date}`);
    if (r.status === 403) throw new Error(t("That day hasn't started yet."));
    if (!r.ok) throw new Error(t("Couldn't load the charts. Try again in a moment."));
    S.set = await r.json();
  } catch (e) {
    $('lobby-msg').textContent = e.message || t("Couldn't load the charts.");
  }
  renderLobby();
  if (S.set && then) then();
}

function renderLobby() {
  const set = S.set, late = S.date !== S.today, r = S.store.days[S.date];
  $('day-num').textContent = set ? pad3(set.n) : '';
  $('day-of').textContent = set ? t('of {n}', { n: set.of }) : ' ';
  $('day-title').textContent = late ? t('A day you missed') : t("Today's three");
  $('day-date').textContent = prettyDay(S.date);
  const done = r?.rounds.length ?? 0;
  document.querySelectorAll('#deck .card').forEach((card, i) => {
    card.className = 'card';
    const st = card.querySelector('.state'), e = r?.rounds[i];
    if (e) {
      card.classList.add(M.markOf(e));
      st.textContent = stateOf(e);
    } else if (i === done && set) {
      card.classList.add('upnext');
      st.textContent = t('Up next');
    } else st.textContent = '';
  });
  thumbs();
  const play = $('play');
  play.disabled = !set;
  play.textContent = !set ? t('Loading…') : r?.done ? t('See your result') : r?.pending ? t('Continue chart {n} of 3', { n: done + 1 }) : done ? t('Play chart {n} of 3', { n: done + 1 }) : late ? t('Play day {n}', { n: pad3(set.n) }) : t("Play today's charts");
  if (set) $('lobby-msg').textContent = late && !r?.done ? t('A day played late fills its square, but not your streak.') : '';
  setGhost($('lobby-ghost'), 'smug');

  const life = Store.lifetime(S.store), live = Store.liveDone(S.store), rating = Store.rating(S.store);
  $('stats').hidden = !life.days;   // a record of zeros says nothing: it shows once a day has been played
  $('st-streak').textContent = E.streak(live, S.today);
  $('st-best').textContent = E.bestStreak(live);
  $('st-r').textContent = M.fmtR(life.r);
  $('st-rating').textContent = rating.r.toFixed(0);
  $('rating-text').textContent = W.ratingText(rating);
  renderYear();
}

function renderYear() {
  const year = Number(S.today.slice(0, 4)), grid = $('grid');
  $('year-title').textContent = t('{year}, day by day', { year });
  let played = 0;
  const rows = [];
  for (let m = 0; m < 12; m++) {
    const cells = [`<span class="mname">${I.month(m).replace('.', '')}</span>`];
    const days = new Date(Date.UTC(year, m + 1, 0)).getUTCDate();
    for (let d = 1; d <= 31; d++) {
      if (d > days) {
        cells.push('<span></span>');
        continue;
      }
      const date = `${year}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`, r = S.store.days[date];
      const cls = ['d'];
      let label = shortDay(date);
      if (date > S.today) cls.push('future');
      else if (date < S.today) cls.push('past');
      if (date === S.today) cls.push('today');
      if (r?.done) {
        played += 1;
        const total = M.dayR(r.rounds);
        cls.push(rMark(total));
        if (!r.live) cls.push('late');
        label = t('{day}: {r}', { day: label, r: M.fmtR(total) });
      } else if (date <= S.today) label = t('{day}: not played', { day: label });
      if (date === S.sel) cls.push('sel');
      cells.push(`<button type="button" class="${cls.join(' ')}" data-date="${date}" aria-label="${label}"${date > S.today ? ' disabled' : ''}></button>`);
    }
    rows.push(`<div class="mrow">${cells.join('')}</div>`);
  }
  grid.innerHTML = rows.join('');
  $('year-count').textContent = t('{n} of {of} played', { n: played, of: E.daysInYear(year) });
  const pick = $('pick');
  if (!S.sel) {
    pick.hidden = true;
    return;
  }
  const r = S.store.days[S.sel];
  pick.hidden = false;
  const text = $('pick-text');
  if (r?.done) {
    const b = document.createElement('b');
    b.textContent = M.fmtR(M.dayR(r.rounds));
    text.replaceChildren(`${shortDay(S.sel)} `, b);
    $('pick-go').textContent = t('See this day');
  } else {
    text.textContent = S.sel === S.today ? t('{day}, today', { day: shortDay(S.sel) }) : t('{day}, not played yet', { day: shortDay(S.sel) });
    $('pick-go').textContent = S.sel === S.today ? t("Play today's charts") : t('Play this day late');
  }
}

function enter() {
  if (!S.set) return;
  const r = rec();
  keep();
  if (r.done) return showSummary();
  startRound(Math.min(2, r.rounds.length));
}

// ============================================================ a round

function pips() {
  const r = rec();
  document.querySelectorAll('#pips i').forEach((el, i) => {
    el.className = r.rounds[i] ? M.markOf(r.rounds[i]) : i === S.i ? 'on' : '';
  });
}

// `again`: the chart that was just played, once more: practice, not rated and not kept.
function startRound(i, again = false) {
  const round = S.set.rounds[i], r = rec(), all = Store.entries(S.store);
  S.i = i;
  S.again = again;
  S.before = M.ratingOf(all);
  const best = M.habits(all), pend = !again && r.pending?.i === i && r.pending.log?.length ? r.pending : null;
  // Who runs beside the player is settled before anything is shown, and stays settled when the page comes back.
  S.ghost = pend?.ghost ?? M.ghostFor(round.pick ?? 0, S.before, best);
  S.habits = pend ? pend.habits ?? undefined : best ?? undefined;
  S.m = pend ? M.replay(round, S.ghost, S.habits, pend.log, pend.played) : null;
  S.log = S.m ? pend.log.slice() : [];
  // What was drawn comes back with a half-played round, and stays for the chart's second go.
  const drawn = again && chart ? chart.ink : S.m ? S.m.lines.map((l) => ({ ...l })) : [];
  S.m ??= new M.Round(round, S.ghost, S.habits);
  if (again && drawn.length) M.act(S.m, 'lines', packInk(drawn));
  S.targetR = M.TARGET_R;
  S.said = [];
  S.hold = false;
  S.breath = 0;
  S.view = '';

  show('round');
  setPalette(palette());
  chart ??= new Chart($('chart'), {
    onDrag: dragged,
    onHold: (on) => (S.hold = on, ($('bubble').hidden = true)),
    onSnap: () => (FX.sfx.snap(), FX.buzz(6)),
    onLook: (on) => (($('relook').hidden = !on), keepOut()),
    onInk: inkChanged,
  });
  chart.most = M.MOST_LINES;
  if (!besides.length) besides = [0, 1].map((n) => new Chart($(`beside-${n}`), { mini: true }));
  chart.resize();
  chart.setRound(round, S.m);
  chart.inkReset(drawn);
  lensSetup(round);
  inkChanged('select');
  moreSetup(round);
  $('rtitle').textContent = S.lesson ? t('Learn to play') : again ? t('Practice') : t('Chart {n} of 3', { n: i + 1 });
  $('round').classList.toggle('lesson', !!S.lesson);
  $('rtf').textContent = I.tfCandles(round.tf);
  $('ghost-rule').innerHTML = `${t('{ghost} runs beside you.', { ghost: `<b>${cap(W.ghostName(S.ghost))}</b>` })} ${W.ghostRule(S.ghost, S.habits)}`;
  setGhost($('ghost-face'), 'idle');
  pips();
  if (S.m.stage === 'reveal') return finishRound();
  render();
  if (S.m.stage === 'choose' && !S.lesson) splash(i, round, again);   // the lesson's first card is its opening
}

const ROUNDS = [t('The quick one'), t('The middle one'), t('The big one')];
let splashTimer = 0;
function splash(i, round, again) {
  const el = $('splash');
  clearTimeout(splashTimer);
  el.hidden = true;
  if (FX.calm()) return;
  el.querySelector('b').textContent = again ? t('Same chart again') : ROUNDS[i];
  el.querySelector('i').textContent = again ? t('Practice: not rated') : t('Chart {n} of 3, {tf}', { n: i + 1, tf: I.tfCandles(round.tf) });
  void el.offsetWidth;
  el.hidden = false;
  splashTimer = setTimeout(() => (el.hidden = true), 1150);
}

// What is done in a round goes through here: it is done, written down, and the page follows.
function doAct(name, arg) {
  const m = S.m, at = m.played;
  if (!M.act(m, name, arg)) return false;
  S.log.push(arg === undefined ? [at, name] : [at, name, arg]);
  persist();
  if (m.stage === 'reveal') finishRound();
  else render();
  return true;
}
function persist() {
  if (!S.m || S.again || S.m.stage === 'reveal' || !S.date) return;
  const r = S.store.days[S.date];
  if (!r || r.rounds[S.i]) return;
  r.pending = S.log.length ? { i: S.i, ghost: S.ghost, habits: S.habits ?? null, log: S.log, played: S.m.played } : null;
  keep();
}

// ---- before the trade

function aim(side) {
  const m = S.m;
  if (!m || !m.aim(side)) return;
  S.said = [];
  S.targetR = M.TARGET_R;
  retarget();
  chart.hint();
  FX.sfx.tap();
  render();
  // The first few plans say how the lines move: the whole chart is their handle.
  // On a phone the line that says how reasons work has no room, so it takes its turn here.
  const narrow = matchMedia('(max-width: 560px)').matches, told = S.store.hints ?? 0;
  if (told < (narrow ? 5 : 3) && !S.lesson) {   // in the lesson its own cards say this
    S.store.hints = told + 1;
    keep();
    bubble(narrow && told % 2 === 1 ? t('One tap on a reason goes in with it. Hold a reason down to name more than one, up to three.')
      : t('Drag a line to change the plan, or the inside of the box to move all of it. Red is where you are wrong: it always costs 1R.'), 5200);
  }
}
function retarget() {   // a target nobody placed stays at its R when the stop moves
  const m = S.m;
  if (m.aimed && S.targetR != null) m.setTarget(m.planEntry + sgn(m.aimed) * S.targetR * m.oneRAimed);
}
function setTargetR(r) {
  const m = S.m;
  if (!m.aimed) return;
  S.targetR = r;
  if (r == null) m.clearTarget();
  else retarget();
  planText();
}
// A line was moved on the chart.
function dragged(which, px, done) {
  const m = S.m;
  if (m.aimed) {
    if (which === 'body') m.setEntry(px);   // the inside of the box: the whole plan moves
    else if (which === 'entry') m.setEntryAlone(px);
    else if (which === 'stop') m.setStop(px) && retarget();
    else if (m.setTarget(px)) S.targetR = null;
    planText();
  } else if (which === 'stop' && done) moveStop(px);
}
function nudgeStop(dir) {   // a quarter of a typical candle, away from the entry (+1) or towards it (-1)
  const m = S.m, by = 0.25 * m.typical();
  if (m.aimed) {
    if (m.setStop(m.stop - sgn(m.aimed) * dir * by)) retarget();
    planText();
  } else if (m.canAct) moveStop(m.stop - sgn(m.side) * dir * by);
}
function planText() {
  const m = S.m;
  if (!m.aimed) return;
  const e = m.planEntry, dist = Math.abs(e - m.stop) / m.typical(), at = m.target;
  $('v-entry').textContent = E.fmtPx(e);
  $('n-entry').textContent = m.entryAt == null ? t('at the price now') : t('waits for the price');
  $('v-stop').textContent = E.fmtPx(m.stop);
  const n = $('n-stop'), off = dist < M.MIN_STOP || dist > M.MAX_STOP;
  n.textContent = t(dist < M.MIN_STOP ? '{n} candles: inside the noise' : dist > M.MAX_STOP ? '{n} candles: too far to be wrong' : '{n} candles away', { n: dist.toFixed(1) });
  n.classList.toggle('warn', off);
  $('v-target').textContent = at == null ? t('None') : E.fmtPx(at);
  $('n-target').textContent = at == null ? t('out by hand') : `+${(Math.abs(at - e) / m.oneRAimed).toFixed(2)}R`;
  document.querySelectorAll('#rchips button').forEach((b) => {
    const r = b.dataset.r === 'none' ? null : Number(b.dataset.r);
    b.classList.toggle('on', r == null ? at == null : at != null && S.targetR === r);
  });
}
// The sentence before a trade, as the practice match has it: one tap on a reason goes in with it; with shift, or
// held down, it only joins or leaves the sentence, up to three, and Enter goes in.
const REASON = { breakout: 'breakout', pullback: 'pullback', range_edge: 'range edge', sweep: 'false break' };
function tapReason(why, only) {
  const has = S.said.includes(why);
  if (only) {
    if (has) S.said = S.said.filter((x) => x !== why);
    else if (S.said.length < 3) S.said = [...S.said, why];
    else toast(t('Three reasons at most'));
    return sentence();
  }
  if (!has && S.said.length >= 3) return toast(t('Three reasons at most: Enter goes in with those'));
  go(has ? S.said : [...S.said, why]);
}
function sentence() {
  const m = S.m, n = S.said.length;
  if (!m?.aimed) return;
  const side = cap(t(m.aimed));
  $('ask').textContent = n ? t('{side} because of {list}', { side, list: I.list(S.said.map((w) => t(REASON[w]))) }) : t('{side} because…', { side });
  $('ask').classList.toggle('said', n > 0);
  $('detail').textContent = n
    ? t('One more tap goes in with these; hold a reason, or shift and click, to add or take one out. Three at most.')
    : t('Drag your entry, stop and target first: that is the plan. One tap on a reason goes in with it; hold it to name more than one.');
  for (const b of document.querySelectorAll('#reasons button')) b.setAttribute('aria-pressed', String(S.said.includes(b.dataset.why)));
  $('b-go').textContent = n ? t('Go in') : t('Go in, no reason');
}
function go(why) {
  const m = S.m;
  if (!m.aimed) return;
  if (!doAct('go', { side: m.aimed, entry: m.entryAt, stop: m.stop, target: m.target, why })) return toast(t('The stop has to be on the losing side of the entry'));
  FX.sfx.lock();
  FX.buzz(12);
  if (m.waiting) toast(t('Your order waits at {px}', { px: E.fmtPx(m.waitingPx) }));
}

// ---- in the trade

function moveStop(px) {
  if (!doAct('stop', px)) toast(t('The stop stays on the losing side of the price'));
  else FX.sfx.snap();
}
function getOut() {
  const m = S.m;
  if (!m.canAct || !doAct('out')) return;
  flash(m.tries[m.tries.length - 1].allR, false);
}
function add() {
  if (S.m.canAct && doAct('add')) FX.sfx.lock();
}
function pauseOrHold() {
  const m = S.m;
  if (m.stage === 'paused') doAct('hold');
  else if (m.in) doAct('pause');
  FX.sfx.tap();
}
function flash(r, party) {
  const stage = $('stage'), box = stage.getBoundingClientRect();
  stage.classList.remove('flash-win', 'flash-loss');
  void stage.offsetWidth;
  if (r > 0.0049) {
    stage.classList.add('flash-win');
    if (party) FX.confetti(box.left + box.width * 0.62, box.top + box.height * 0.4);
    FX.sfx.win();
    FX.buzz([10, 40, 20]);
  } else if (r < -0.0049) {
    stage.classList.add('flash-loss');
    FX.sfx.loss();
    FX.buzz(60);
  } else FX.sfx.bail();
}

// ---- the clock: the round's own time, in candles

let lastFrame = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.25, (now - lastFrame) / 1000 || 0);
  lastFrame = now;
  const m = S.m;
  if (!m || $('round').hidden || m.stage !== 'playing' || m.aimed || S.hold || now < S.breath || $('sheet').open || $('more-sheet').open || coach.step) return;
  const was = { in: m.in, waiting: m.waiting, tries: m.tries.length };
  const n = m.tick(dt, S.store.speed ?? 0);
  if (!n) return;
  const bar = m.d.bars[m.at - 1], last = m.tries[m.tries.length - 1];
  if (was.waiting && m.in) {
    FX.sfx.lock();
    toast(t('In at {px}', { px: E.fmtPx(m.entry) }));
  } else if (m.in) FX.sfx.tick(bar[3] >= bar[0]);
  const closed = !m.in && (was.in || m.tries.length > was.tries);   // by the stop, the target, or time
  if (closed) {
    flash(last.allR, last.out === 'target');
    S.breath = now + BREATH_MS;
  }
  if (m.stage === 'paused') {
    FX.sfx.snap();
    FX.buzz(20);
  }
  if (m.played % 4 === 0 || m.stage !== 'playing') persist();
  if (m.stage === 'reveal') return void setTimeout(finishRound, closed ? 650 : 250);
  render();
}

// ---- what the panel shows

const viewOf = (m) => (m.stage === 'reveal' ? 'result' : m.stage === 'why' ? 'why' : m.aimed ? 'aim' : m.stage === 'choose' ? 'choose' : 'play');
function render() {
  const m = S.m, v = viewOf(m);
  if (v !== S.view) {
    S.view = v;
    $('round').dataset.view = v;
    for (const p of ['choose', 'aim', 'play', 'why', 'result']) $(`p-${p}`).hidden = p !== v;
    $('say').hidden = v === 'result';
    $('bubble').hidden = true;
  }
  if (v === 'result') return;
  const p = W.prompt(m), side = m.aimed ?? m.side;
  $('ask').textContent = p.title;
  $('ask').className = `ask ${v === 'aim' || m.in || m.waiting ? side : ''}`;   // (the sentence puts its own mark back on)
  $('detail').textContent = p.detail;
  if (v === 'aim') planText(), sentence();
  if (v === 'play') {
    $('acts-trade').hidden = !m.in;
    $('acts-wait').hidden = !m.waiting;
    $('acts-out').hidden = m.in || m.waiting;
    $('b-pause').textContent = m.stage === 'paused' ? t('Hold') : t('Pause');
    $('b-pause').classList.toggle('gold', m.stage === 'paused');
    $('b-try-long').disabled = $('b-try-short').disabled = !m.canAim();
    $('stage').classList.toggle('asking', m.stage === 'paused');
  } else $('stage').classList.remove('asking');
  hud();
  moreDraw();
  coachTick();
}
const raceWords = (you, ghost) => `<span>${t('You')} <b class="${rMark(you)}">${M.fmtR(you)}</b></span><span>${t('Ghost')} <b>${M.fmtR(ghost)}</b></span>`;
function hud() {
  const m = S.m, has = m.tries.length > 0, r = has ? m.markR(m.lastPx) : 0, live = $('live');
  live.textContent = has ? M.fmtR(r) : '0.00R';   // an order that waits has made nothing yet: the title says it waits
  live.className = `live ${!has ? 'idle' : r > 0.0049 ? 'up' : r < -0.0049 ? 'down' : ''}`;
  $('count').textContent = t('{n} of {of} candles', { n: m.played, of: m.total });
  $('progress').hidden = m.played === 0;
  $('progress').firstElementChild.style.width = `${(m.played / m.total) * 100}%`;
  const race = $('race');
  race.hidden = !has;
  if (has) race.innerHTML = raceWords(r, m.ghostLine[m.ghostLine.length - 1] ?? 0);
  document.querySelectorAll('#speed button').forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.speed) === (S.store.speed ?? 0))));
}

// ---- the reveal

const STAMP = { stop: t('Stopped out'), target: t('Target hit'), time: t("Time's up"), trend_break: t('Out: trend broke'), comfort: t('Out by hand'), skipped: t('Out by hand') };
function finishRound() {
  const m = S.m, o = m.result, round = S.set.rounds[S.i], r = rec();
  if (!o || S.view === 'result') return;
  const e = M.entryOf(m, Date.now());
  let now = S.before;
  if (!S.again && !r.rounds[S.i]) {
    r.rounds[S.i] = e;
    r.pending = null;
    if (S.i === 2) r.done = true;
    keep();
    now = M.rateEntry(S.before, e);
    syncNow();
  }
  chart.finish();
  for (const b of besides) if (b.round) b.finish();
  pips();
  S.view = $('round').dataset.view = 'result';
  for (const p of ['choose', 'aim', 'play', 'why', 'result']) $(`p-${p}`).hidden = p !== 'result';
  $('say').hidden = true;
  $('bubble').hidden = true;
  $('stage').classList.remove('asking');
  $('progress').hidden = true;
  // The race as it ended: the ghost ran on by its rule after the player was out.
  $('race').hidden = o.passed;
  $('race').innerHTML = raceWords(o.youR, o.ghostR);

  const mark = M.markOf(e), stamp = $('stamp'), big = $('res-r');
  stamp.textContent = o.unfilled ? t('Not filled') : o.passed ? t('Stayed out') : o.out === 'stop' && o.firstR > 0 ? t('Stop kept it') : STAMP[o.out] ?? t('Out');
  stamp.className = `stamp ${mark}`;
  big.className = `bigr ${mark}`;
  if (o.passed) big.textContent = '0R';
  else FX.countUp(0, o.youR, (v) => (big.textContent = M.fmtR(v)), 700);

  const ghost = o.passed ? 'idle' : o.youR > o.ghostR + 0.0049 ? 'sad' : o.youR < o.ghostR - 0.0049 ? 'smug' : 'idle';
  setGhost($('res-ghost'), ghost);
  $('res-race').textContent = `${W.race(m)}.`;
  $('res-mattered').textContent = W.mattered(m);
  const lines = [W.well(m), ...W.reasonLines(M.reasonSaid(m), o.youR), W.after(m), W.wonAnyway(m)].filter(Boolean);
  $('res-lines').innerHTML = lines.map((x) => `<li>${x}</li>`).join('');
  const rl = $('res-rating');
  rl.textContent = S.lesson ? t('Practice: this chart is not rated.') : S.again ? t('Practice: the same chart again is not rated.') : W.ratingLine(m, S.before, now);
  rl.className = `ratingl ${S.again ? '' : now.r > S.before.r + 0.5 ? 'up' : now.r < S.before.r - 0.5 ? 'down' : ''}`;

  const tr = round.truth;
  $('rv-tf').textContent = I.tfCandles(round.tf);
  $('rv-when').textContent = '';
  FX.scramble($('rv-name'), nameOf(tr), 850).then(() => {
    $('rv-when').textContent = prettyRange(tr.from, tr.to);
  });
  FX.sfx.reveal();
  const twist = [tr.flip ? t('Plot twist: you saw it upside down.') : '', tr.kind === 'tradfi' ? t('TradFi: the weekend is not drawn.') : '', tr.note ? t('This was during {note}.', { note: t(tr.note) }) : ''].filter(Boolean).join(' ');
  $('rv-twist').hidden = !twist;
  $('rv-twist').textContent = twist;
  // The numbers behind More, which the round only gave in general words, and what the funding would have done.
  const facts = [...(tr.facts ?? []).map(I.fact), More.fundingTold(tr.due, m.marks, round.hist)].filter(Boolean);
  $('res-facts').hidden = !facts.length;
  $('res-facts').replaceChildren(...facts.map((x) => Object.assign(document.createElement('li'), { textContent: x })));
  moreDraw();
  $('b-next').textContent = S.lesson ? t('Play today\u2019s charts') : S.i < 2 ? t('Next chart') : t('See your day');
  $('p-result').scrollTop = 0;
  coachTick();
}

function next() {
  if (S.lesson) return void openDay(S.today);
  if (S.i < 2 && rec().rounds[S.i]) startRound(S.i + 1);
  else showSummary(true);
}

// The view is locked on purpose, and it says so when someone tries to move it.
let bubbleTimer = 0, bubbleAt = 0;
function bubble(text, ms = 3200) {
  const b = $('bubble');
  b.hidden = true;
  void b.offsetWidth;
  b.textContent = text;
  b.hidden = false;
  clearTimeout(bubbleTimer);
  bubbleTimer = setTimeout(() => (b.hidden = true), ms);
}
// ---- the chart's timeframes, and the charts beside it
// A chart beside shows its usual timeframe, or the round's own candles while the played chart shows that one.
const beside = { want: [null, null] };
function lensSetup(round) {
  const all = chart.lenses(), longer = all.slice(1);
  beside.want = [longer[0] ?? null, longer[1] ?? null];   // the longer charts, shortest first
  $('beside').hidden = !longer.length;
  $('charts').classList.toggle('split', longer.length > 0);
  besides.forEach((b, n) => {
    const on = beside.want[n] != null;
    b.cv.parentElement.hidden = !on;
    if (on) b.setRound(round, S.m);
    else b.stop(), (b.round = null);
  });
  stackDraw();
  lensDraw();
}
// On a narrow screen the charts beside have no room: one of them can be put under the played chart instead.
function stackDraw() {
  const can = beside.want[0] != null, on = can && !!S.store.stack;
  $('stack-toggle').hidden = !can;
  $('stack-toggle').setAttribute('aria-pressed', String(on));
  $('charts').classList.toggle('stack', on);
}
function stackToggle() {
  S.store.stack = !S.store.stack;
  keep();
  stackDraw();
  keepOut();
  if (S.store.stack) bubble(t('A longer timeframe is under the chart. Its buttons change which one.'), 3600);
}

// ---- learn to play (learn.mjs): a practice chart, never rated, with a card for each piece as it comes up
const coach = { on: false, seen: new Set(), step: null };
async function startLesson() {
  let set;
  try {
    const r = await fetch('/api/daily/lesson');
    if (!r.ok) throw new Error('none');
    set = await r.json();
  } catch {
    return toast(t('Couldn\u2019t load the practice chart. Try again in a moment.'));
  }
  for (const d of document.querySelectorAll('dialog[open]')) d.close();
  persist();
  S.lesson = true;
  S.set = set;
  Object.assign(coach, { on: true, seen: new Set(), step: null });
  chart?.inkReset([]);
  startRound(0, true);
}
function lessonOver() {
  S.lesson = false;
  coach.on = false;
  coachHide();
}
function coachHide() {
  coach.step = null;
  $('coach').hidden = $('coach-ring').hidden = true;
}
// Called whenever the round has changed: a card whose moment has passed goes, and the next one that fits comes.
function coachTick() {
  if (!coach.on || !S.lesson || !S.m) return;
  const c = { view: S.view, m: S.m };
  if (coach.step) {
    if (coach.step.at(c)) return;
    coach.seen.add(coach.step.id);   // the player went on by themselves
    coachHide();
  }
  const step = Learn.next(coach.seen, c);
  if (!step) return;
  coach.step = step;
  $('coach-h').textContent = t(step.title);
  $('coach-p').textContent = t(step.text);
  $('coach-next').textContent = t(Learn.more(coach.seen, c, step) ? 'Next' : step.go ?? 'Got it');
  $('coach').hidden = false;
  coachPlace(true);
  $('coach-next').focus({ preventScroll: true });
}
// The ring goes round what the card is about, and the card to the other half of the screen.
function coachPlace(scroll = false) {
  if (!coach.step) return;
  const on = document.querySelector(coach.step.on), there = on && on.getClientRects().length > 0;
  if (there && scroll) on.scrollIntoView({ block: 'nearest' });
  const r = there ? on.getBoundingClientRect() : null, ring = $('coach-ring');
  ring.hidden = !r;
  if (r) Object.assign(ring.style, { left: `${r.left - 6}px`, top: `${r.top - 6}px`, width: `${r.width + 12}px`, height: `${r.height + 12}px` });
  $('coach').dataset.at = r && r.top + r.height / 2 < innerHeight / 2 ? 'bottom' : 'top';
}
function coachNext() {
  const step = coach.step;
  if (!step) return;
  coach.seen.add(step.id);
  coachHide();
  FX.sfx.tap();
  if (step.id === 'done' && !S.store.learned) {
    S.store.learned = true;
    keep();
  }
  coachTick();
}

// ---- beside the chart: what a desk would know (more.mjs)
// On a wide screen it stands in the column of the charts beside; elsewhere it opens as a sheet, and the round waits.
const moreWide = () => matchMedia('(min-width: 900px)').matches && $('charts').classList.contains('split');
const moreState = { seen: 0, text: new Map(), key: '' };
function moreSetup(round) {
  moreState.seen = S.m?.played ?? 0;
  moreState.text = new Map();
  moreState.key = '';
  $('more-btn').hidden = !round.more;
  if ($('more-sheet').open) $('more-sheet').close();
  moreDraw();
}
function moreDraw() {
  const more = S.set?.rounds[S.i]?.more, m = S.m, sheet = $('more-sheet');
  if (!more || !m) {
    $('more').hidden = $('rmarket').hidden = $('more-btn').hidden = true;
    moreRoom('');
    return;
  }
  const k = m.played, asset = More.assetLine(more, k);
  $('rmarket').hidden = !asset;
  $('rmarket').textContent = $('rmarket').title = asset;
  moreRoom(asset);
  const inline = moreWide() && (S.store.more ?? true), shown = inline || sheet.open;
  $('more').hidden = !inline;
  $('more-btn').setAttribute('aria-expanded', String(shown));
  const lines = More.lines(more, k), key = JSON.stringify(lines);
  if (key !== moreState.key) {
    const first = !moreState.key;
    moreState.key = key;
    for (const dl of document.querySelectorAll('.morelist')) {
      dl.replaceChildren(...lines.flatMap((l) => {
        const dt = Object.assign(document.createElement('dt'), { textContent: l.label });
        const dd = Object.assign(document.createElement('dd'), { textContent: l.text });
        dd.className = l.none ? 'none' : !first && moreState.text.get(l.key) !== l.text ? 'fresh' : '';
        return [dt, dd];
      }));
    }
    moreState.text = new Map(lines.map((l) => [l.key, l.text]));
  }
  // Where it is not in sight, a dot on its button says that something reads differently now.
  if (shown) moreState.seen = k;
  $('more-dot').hidden = shown || !More.changed(more, moreState.seen, k).length;
}
// On a phone the market's line stands under the bar, one line or two: the bar is told how much room that takes.
function moreRoom(asset) {
  const key = `${asset}|${innerWidth}`;
  if (key === moreState.room) return;
  moreState.room = key;
  const el = $('rmarket'), under = asset && getComputedStyle(el).position === 'absolute';
  el.parentElement.style.setProperty('--mkt', under ? `${el.offsetHeight + 8}px` : '0px');
}
function moreToggle() {
  const sheet = $('more-sheet');
  if ($('more-btn').hidden) return;
  if (moreWide()) {
    S.store.more = !(S.store.more ?? true);
    keep();
  } else if (sheet.open) sheet.close();
  else sheet.showModal();
  FX.sfx.tap();
  moreDraw();
}
function lensDraw() {
  const all = chart.lenses();
  const row = (el, now, pick) => {
    el.hidden = all.length < 2;
    el.replaceChildren(...all.map((id) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = I.tfShort(id);
      b.setAttribute('aria-pressed', String(id === now));
      b.title = id === all[0] ? t('The round is played in these candles, whatever is shown') : t('Joined from the candles so far: the last one is still forming');
      b.addEventListener('click', () => (FX.sfx.tap(), pick(id)));
      return b;
    }));
  };
  row($('lens'), chart.lens, (id) => lensTo(id));
  besides.forEach((b, n) => {
    if (beside.want[n] == null) return;
    const shown = beside.want[n] === chart.lens ? all[0] : beside.want[n];
    b.setLens(shown);
    row($(`lens-${n}`), shown, (id) => {
      beside.want[n] = id;
      lensDraw();
    });
  });
  keepOut();
}
// Where the timeframe buttons lie over the played chart: its words keep clear of them.
function keepOut() {
  if (!chart) return;
  const c = chart.cv.getBoundingClientRect();
  chart.keep = [$('lens'), $('ink-toggle'), $('stack-toggle'), $('ink'), $('relook')].map((el) => (el.hidden ? null : el.getBoundingClientRect())).filter((r) => r && r.width)
    .map((r) => ({ x: r.left - c.left, y: r.top - c.top - 4, w: r.width, h: r.height + 8 }));
}

// ---- drawing on the chart

const INK_HINT = {
  level: t('Level: tap the chart where it goes.'),
  trend: t('Trend line: drag from one end to the other, or tap both.'),
  box: t('Box: drag across it, or tap two corners.'),
};
const packInk = (list) => list.map((d) => [M.LINE_KINDS.indexOf(d.kind), d.t1, d.t2, d.p1, d.p2]);
let inkTold = false;
// The chart's drawings, the tool in hand or the one taken hold of changed.
function inkChanged(why) {
  for (const b of besides) b.ink = chart.ink;
  for (const b of document.querySelectorAll('#ink [data-ink]')) b.setAttribute('aria-pressed', String(chart.tool === b.dataset.ink));
  const any = chart.ink.length > 0, back = chart.undo.length > 0;
  $('ink-undo').hidden = !any && !back;
  $('ink-undo').disabled = !back;
  $('ink-clean').hidden = !any;
  $('ink-remove').hidden = chart.sel < 0;
  // Folded into one button on a narrow chart: open from it, and while a drawing is held.
  if (why === 'tool' && chart.tool) $('tools').classList.remove('open');
  $('tools').classList.toggle('held', chart.sel >= 0);
  $('ink-toggle').setAttribute('aria-expanded', String($('tools').classList.contains('open')));
  $('ink-toggle').classList.toggle('on', !!chart.tool);
  keepOut();
  if (why === 'full') return bubble(t('The chart holds {n} drawings. Take one off first.', { n: M.MOST_LINES }));
  if (why === 'tool') return chart.tool ? bubble(INK_HINT[chart.tool], 2800) : ($('bubble').hidden = true);
  if (why === 'drag' || why === 'select') return;
  sendLines();
  if (why === 'add' && !inkTold && S.m && S.m.stage !== 'reveal') {
    inkTold = true;
    bubble(t('In a trade the round slows near what you draw, and stops to ask when the price gets there.'), 4600);
  }
}
// The round takes them as they are now, and the record of the round says so: a half-played round comes back the same.
function sendLines() {
  const m = S.m;
  if (!m || m.stage === 'reveal') return;
  const at = m.played, arg = packInk(chart.ink);
  if (!M.act(m, 'lines', arg)) return;
  const last = S.log[S.log.length - 1];
  if (last && last[0] === at && last[1] === 'lines') S.log.pop();
  S.log.push([at, 'lines', arg]);
  persist();
}

function lensTo(id) {
  if (chart.setLens(id)) lensDraw();
}
function lensStep(by) {   // , and . : shorter and longer
  const all = chart.lenses(), at = all.indexOf(chart.lens) + by;
  if (at >= 0 && at < all.length) lensTo(all[at]);
}

// ============================================================ the day's result

function spark(cv, round, e) {
  const dpr = Math.min(2, devicePixelRatio || 1), w = 92, h = 44, g = cv.getContext('2d');
  cv.width = w * dpr;
  cv.height = h * dpr;
  g.scale(dpr, dpr);
  const c = round.bars.map((b) => b[3]), lo = Math.min(...c), hi = Math.max(...c);
  const x = (i) => 2 + (i / (c.length - 1)) * (w - 4), y = (p) => 4 + ((hi - p) / (hi - lo || 1)) * (h - 8);
  const line = (from, to, color) => {
    g.strokeStyle = color;
    g.lineWidth = 2;
    g.lineJoin = 'round';
    g.beginPath();
    for (let i = from; i <= to; i++) g[i === from ? 'moveTo' : 'lineTo'](x(i), y(c[i]));
    g.stroke();
  };
  const P = palette(), mark = M.markOf(e);
  line(0, round.hist - 1, alpha(P.text, 0.45));
  line(round.hist - 1, c.length - 1, mark === 'win' ? P.upT : mark === 'loss' ? P.downT : P.neutral);
  g.fillStyle = P.hot;
  g.beginPath();
  g.arc(x(round.hist - 1), y(c[round.hist - 1]), 3, 0, 6.3);
  g.fill();
}

// A card of the lobby's three: the candles the round opens with, and, once it is played, how it went from there.
function thumb(cv, round, e) {
  const dpr = Math.min(2, devicePixelRatio || 1), w = cv.clientWidth, h = cv.clientHeight, g = cv.getContext('2d');
  if (!w || !h) return;
  cv.width = Math.round(w * dpr);
  cv.height = Math.round(h * dpr);
  g.scale(dpr, dpr);
  if (!round) return;
  const bars = round.bars.slice(0, e ? round.bars.length : round.hist), P = palette();
  const lo = Math.min(...bars.map((b) => b[2])), hi = Math.max(...bars.map((b) => b[1]));
  const step = w / bars.length, y = (p) => 2 + ((hi - p) / (hi - lo || 1)) * (h - 4);
  const mark = e ? M.markOf(e) : '', after = mark === 'win' ? P.upT : mark === 'loss' ? P.downT : P.neutral;
  if (step >= 2.6) {   // room for candles
    const body = Math.max(1, Math.floor(step * 0.62));
    bars.forEach((b, i) => {
      const x = i * step + step / 2, up = b[3] >= b[0];
      g.globalAlpha = e && i < round.hist ? 0.4 : 1;
      g.fillStyle = up ? P.up : P.down;
      g.fillRect(Math.round(x) - 0.5, y(b[1]), 1, Math.max(1, y(b[2]) - y(b[1])));
      g.fillRect(Math.round(x - body / 2), y(Math.max(b[0], b[3])), body, Math.max(1, Math.abs(y(b[0]) - y(b[3]))));
    });
    g.globalAlpha = 1;
  } else {             // a phone's card: the closes as one line
    const line = (from, to, color) => {
      g.strokeStyle = color;
      g.lineWidth = 1.6;
      g.lineJoin = 'round';
      g.beginPath();
      for (let i = from; i <= to; i++) g[i === from ? 'moveTo' : 'lineTo'](i * step + step / 2, y(bars[i][3]));
      g.stroke();
    };
    line(0, Math.min(bars.length, round.hist) - 1, alpha(P.text, e ? 0.45 : 0.8));
    if (e) line(round.hist - 1, bars.length - 1, after);
  }
  if (e) {             // where the round began
    g.fillStyle = P.hot;
    g.fillRect(Math.round((round.hist - 0.5) * step), 0, 1, h);
  }
}
function thumbs() {
  const r = S.store.days[S.date];
  document.querySelectorAll('#deck .thumb').forEach((cv, i) => thumb(cv, S.set?.rounds[i], r?.rounds[i]));
}

// The day as the numbers that are shown and shared.
function dayOf() {
  const r = rec(), mine = Store.timeline(S.store).filter((x) => x.date === S.date);
  const from = mine.length ? mine[0].before : Store.rating(S.store), to = mine.length ? mine[mine.length - 1].after : from;
  return { n: S.set.n, rounds: r.rounds, total: M.dayR(r.rounds), from, to, streak: r.live ? E.streak(Store.liveDone(S.store), S.today) : 0, live: r.live };
}

let countdown = 0;
function showSummary(fresh = false) {
  const set = S.set, d = dayOf(), mark = rMark(d.total), moved = Math.round(d.to.r) - Math.round(d.from.r);
  show('summary');
  $('sum-date').textContent = prettyDay(S.date);
  $('sum-n').textContent = pad3(set.n);
  $('sum-squares').innerHTML = d.rounds.map((e) => {
    const m = M.markOf(e);
    return `<i class="${m}">${m === 'win' ? t('W') : m === 'loss' ? t('L') : m === 'flat' ? '=' : '–'}</i>`;
  }).join('');
  const total = $('sum-total');
  total.className = `total ${mark}`;
  if (fresh) FX.countUp(0, d.total, (v) => (total.textContent = M.fmtR(v)), 1100);
  else total.textContent = M.fmtR(d.total);
  $('sum-from').textContent = d.from.r.toFixed(0);
  const to = $('sum-to');
  to.textContent = d.to.r.toFixed(0);
  to.className = moved > 0 ? 'up' : moved < 0 ? 'down' : '';
  $('sum-delta').textContent = moved ? `${moved > 0 ? '+' : '−'}${Math.abs(moved)}` : t('no change');
  $('sum-rating-text').textContent = W.ratingText(d.to);
  setGhost($('sum-ghost'), moved > 0 ? 'sad' : moved < 0 ? 'smug' : 'idle');
  $('sum-streak').textContent = !d.live ? t('Played late: it fills the square, not the streak.') : d.streak > 1 ? t('{n} days in a row', { n: d.streak }) : t('Day one of a streak');
  $('sum-msg').textContent = '';
  $('sum-lines').innerHTML = d.rounds.map((e, i) => `<li class="${e.faults?.length ? 'watch' : ''}">${W.roundLine(e, i)}</li>`).join('');
  const f = W.focus(Store.entries(S.store));
  $('sum-focus').innerHTML = `<b>${t('Take one thing along')}</b>${cap(f.text)}.${f.why ? `<span>${f.why}</span>` : ''}`;
  $('recap').innerHTML = set.rounds.map((round, i) => {
    const e = d.rounds[i], tr = round.truth, m = M.markOf(e);
    const facts = [I.tfCandles(round.tf), tr.kind === 'tradfi' ? 'TradFi' : '', prettyRange(tr.from, tr.to), tr.flip ? t('shown upside down') : '', tr.note ? t(tr.note) : ''].filter(Boolean);
    return `<li><canvas data-spark="${i}"></canvas><div class="what"><b>${nameOf(tr)}</b>
<span>${facts.map((x) => `<i>${x}</i>`).join('')}</span></div>
<div class="r ${m}">${stateOf(e)}<small>${M.traded(e) ? t('Ghost {r}', { r: M.fmtR(e.ghostR) }) : ''}</small></div></li>`;
  }).join('');
  document.querySelectorAll('[data-spark]').forEach((cv) => spark(cv, set.rounds[cv.dataset.spark], d.rounds[cv.dataset.spark]));
  if (fresh && moved > 0) setTimeout(() => FX.confetti(innerWidth / 2, innerHeight * 0.35, { count: 160 }), 500);
  if (fresh) (moved > 0 ? FX.sfx.win : FX.sfx.reveal)();

  clearInterval(countdown);
  const tick = () => {
    const now = new Date(), end = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1), s = Math.max(0, Math.floor((end - now) / 1000));
    const hh = String(Math.floor(s / 3600)).padStart(2, '0'), mm = String(Math.floor((s % 3600) / 60)).padStart(2, '0'), ss = String(s % 60).padStart(2, '0');
    $('sum-next').innerHTML = S.date === S.today ? t('Next 3 charts in {time}', { time: `<b>${hh}:${mm}:${ss}</b>` }) : t("That was a late one. Today's three are waiting.");
    if (E.localDate() !== S.today) location.reload();
  };
  tick();
  countdown = setInterval(tick, 1000);
}

async function share() {
  const text = W.shareText(dayOf());
  try {
    if (navigator.share && matchMedia('(pointer: coarse)').matches) return await navigator.share({ text });
    await navigator.clipboard.writeText(text);
    toast(t('Copied. Go post it.'));
  } catch (e) {
    if (e?.name !== 'AbortError') $('sum-msg').textContent = text;
  }
}
async function saveCard() {
  const d = dayOf(), cv = await shareCard(d);
  cv.toBlob(async (blob) => {
    const file = new File([blob], `7tics-daily-${pad3(d.n)}.png`, { type: 'image/png' });
    try {
      if (navigator.canShare?.({ files: [file] }) && matchMedia('(pointer: coarse)').matches) return await navigator.share({ files: [file], text: W.shareText(d) });
    } catch (e) {
      if (e?.name === 'AbortError') return;
    }
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = file.name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 4000);
  }, 'image/png');
}

// ============================================================ wiring

function wire() {
  $('play').addEventListener('click', enter);
  new ResizeObserver(thumbs).observe($('deck'));   // the three small charts are drawn at the size their cards have
  $('skin').addEventListener('click', () => {
    const to = setSkin(nextSkin());
    setPalette(palette());
    document.querySelectorAll('[data-spark]').forEach((cv) => {
      const e = S.store.days[S.date]?.rounds[cv.dataset.spark];
      if (e && S.set) spark(cv, S.set.rounds[cv.dataset.spark], e);
    });
    thumbs();
    $('skin').title = t('Change the colours (now: {skin})', { skin: to });
    FX.sfx.tap();
  });
  $('grid').addEventListener('click', (e) => {
    const d = e.target.closest('button[data-date]');
    if (!d) return;
    S.sel = d.dataset.date;
    renderYear();
  });
  $('pick-go').addEventListener('click', () => {
    const date = S.sel;
    S.sel = null;
    openDay(date, () => (S.store.days[date]?.done ? showSummary() : null));
  });

  $('b-long').addEventListener('click', () => aim('long'));
  $('b-short').addEventListener('click', () => aim('short'));
  $('b-pass').addEventListener('click', () => (FX.sfx.tap(), doAct('pass')));
  $('b-try-long').addEventListener('click', () => aim('long'));
  $('b-try-short').addEventListener('click', () => aim('short'));
  $('b-result').addEventListener('click', () => doAct('to_end'));
  $('b-notyet').addEventListener('click', () => (S.m.unaim(), (S.said = []), render()));
  $('b-go').addEventListener('click', () => go(S.said));
  // A reason held down only joins the sentence; let go, it does not also go in.
  document.querySelectorAll('#reasons button').forEach((b) => {
    let timer = 0, held = false;
    const drop = () => clearTimeout(timer);
    b.addEventListener('pointerdown', () => {
      held = false;
      drop();
      timer = setTimeout(() => ((held = true), FX.buzz(10), tapReason(b.dataset.why, true)), 380);
    });
    for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) b.addEventListener(ev, drop);
    b.addEventListener('contextmenu', (e) => e.preventDefault());
    b.addEventListener('click', (e) => (held ? (held = false) : tapReason(b.dataset.why, e.shiftKey)));
  });
  document.querySelectorAll('[data-nudge]').forEach((b) => b.addEventListener('click', () => (nudgeStop(Number(b.dataset.nudge)), FX.sfx.tap())));
  document.querySelectorAll('#rchips button').forEach((b) => b.addEventListener('click', () => (setTargetR(b.dataset.r === 'none' ? null : Number(b.dataset.r)), FX.sfx.tap())));
  $('b-pause').addEventListener('click', pauseOrHold);
  $('b-out').addEventListener('click', getOut);
  $('b-add').addEventListener('click', add);
  $('b-takeoff').addEventListener('click', () => doAct('take_off'));
  document.querySelectorAll('#whys button').forEach((b) => b.addEventListener('click', () => (FX.sfx.tap(), doAct('why', b.dataset.why))));
  document.querySelectorAll('#speed button').forEach((b) => b.addEventListener('click', () => {
    S.store.speed = Number(b.dataset.speed);
    keep();
    hud();
    FX.sfx.tap();
  }));
  $('b-next').addEventListener('click', next);
  $('b-again').addEventListener('click', () => startRound(S.i, true));
  $('quit').addEventListener('click', () => openDay(S.date));
  $('b-lobby').addEventListener('click', () => openDay(S.today));
  $('b-share').addEventListener('click', share);
  $('b-card').addEventListener('click', saveCard);

  wireAccount();

  const sheet = $('sheet');
  $('how').addEventListener('click', () => sheet.showModal());
  $('lock').addEventListener('click', () => {
    sheet.showModal();
    $('why').scrollIntoView({ block: 'start' });
  });
  sheet.addEventListener('click', (e) => {
    if (e.target === sheet) sheet.close();
  });

  const sound = $('sound');
  const setSound = (on) => {
    S.store.sound = on;
    keep();
    FX.setSound(on);
    sound.setAttribute('aria-pressed', String(on));
  };
  sound.addEventListener('click', () => {
    setSound(!S.store.sound);
    if (S.store.sound) FX.sfx.win();
  });
  sound.setAttribute('aria-pressed', String(S.store.sound));
  if (S.store.sound) addEventListener('pointerdown', () => FX.setSound(true), { once: true });

  $('relook').addEventListener('click', () => chart.resetLook());
  for (const b of document.querySelectorAll('#ink [data-ink]')) b.addEventListener('click', () => chart.arm(b.dataset.ink));
  $('ink-toggle').addEventListener('click', () => {
    if (chart.tool) chart.arm(null);   // a tool in hand is put down first
    else $('tools').classList.toggle('open');
    inkChanged('select');
  });
  $('learn').addEventListener('click', startLesson);
  $('learn-2').addEventListener('click', startLesson);
  $('coach-next').addEventListener('click', coachNext);
  $('coach-skip').addEventListener('click', () => ((coach.on = false), coachHide()));
  addEventListener('resize', () => (coachPlace(), moreDraw()));
  $('more-btn').addEventListener('click', moreToggle);
  $('stack-toggle').addEventListener('click', () => (FX.sfx.tap(), stackToggle()));
  $('more-sheet').addEventListener('click', (e) => {
    if (e.target === $('more-sheet')) $('more-sheet').close();
  });
  $('more-sheet').addEventListener('close', moreDraw);
  matchMedia('(min-width: 900px)').addEventListener('change', () => {
    if ($('more-sheet').open) $('more-sheet').close();
    if (!$('round').hidden) moreDraw(), keepOut();
  });
  $('ink-undo').addEventListener('click', () => chart.inkUndo());
  $('ink-remove').addEventListener('click', () => chart.inkRemove());
  $('ink-clean').addEventListener('click', () => chart.inkClean());
  addEventListener('pagehide', persist);

  addEventListener('keydown', (e) => {
    if (e.target.closest('input, textarea, dialog') || e.metaKey || e.ctrlKey || e.altKey) return;
    const k = e.key.toLowerCase(), act = (fn) => (e.preventDefault(), fn());
    if (coach.step) {   // the lesson's card is read first: the keys of the game wait
      if (k === 'escape') act(coachNext);
      else if ((k === 'enter' || k === ' ') && e.target.tagName !== 'BUTTON') act(coachNext);
      return;
    }
    if ($('round').hidden) {
      if (k === 'enter' && !$('lobby').hidden && !$('play').disabled && document.activeElement?.tagName !== 'BUTTON') act(enter);
      return;
    }
    const m = S.m, v = S.view, up = k === 'arrowup', down = k === 'arrowdown';
    if (k === ',' || k === '.') return act(() => lensStep(k === '.' ? 1 : -1));   // heard at every stage of a round
    if (k === 'm') return act(moreToggle);
    // So is the drawing: a tool, take back, clean, and Escape for a tool in hand before it means anything else.
    if (k === 'v' || k === 't' || k === 'b') return act(() => chart.arm({ v: 'level', t: 'trend', b: 'box' }[k]));
    if (k === 'z') return act(() => chart.inkUndo());
    if (k === 'e') return act(() => chart.inkClean());
    if ((k === 'delete' || k === 'backspace') && chart.sel >= 0) return act(() => chart.inkRemove());
    if (k === 'escape' && (chart.tool || chart.sketch)) return act(() => chart.arm(null));
    if (v === 'choose') {
      if (up || k === 'l') act(() => aim('long'));
      else if (down || k === 's') act(() => aim('short'));
      else if (k === 'p' || k === ' ') act(() => $('b-pass').click());
    } else if (v === 'aim') {
      const reasons = [...document.querySelectorAll('#reasons button')];
      if (k === 'enter') act(() => go(S.said));
      else if (k === 'escape') act(() => $('b-notyet').click());
      else if (/^Digit[1-4]$/.test(e.code)) act(() => tapReason(reasons[Number(e.code[5]) - 1].dataset.why, e.shiftKey));
      else if (up || down) act(() => nudgeStop((up ? 1 : -1) * -sgn(m.aimed)));   // the arrow moves the line the way it points
    } else if (v === 'play') {
      if (m.in) {
        if (k === ' ') act(pauseOrHold);
        else if (k === 'x') act(getOut);
        else if (k === 'a') act(add);
        else if (up || down) act(() => nudgeStop((up ? 1 : -1) * -sgn(m.side)));
      } else if (m.waiting) {
        if (k === 'escape' || k === 'x') act(() => $('b-takeoff').click());
      } else if (k === 'l') act(() => aim('long'));
      else if (k === 's') act(() => aim('short'));
      else if (k === 'enter') act(() => $('b-result').click());
    } else if (v === 'why') {
      const whys = [...document.querySelectorAll('#whys button')];
      if (/^Digit[1-5]$/.test(e.code)) act(() => whys[Number(e.code[5]) - 1].click());
    } else if (v === 'result' && (k === 'enter' || k === ' ')) act(next);
  });
}

function boot() {
  I.applyPage();
  I.wireSwitch($('lang'));
  wire();
  initAccount();
  requestAnimationFrame(frame);
  const q = new URLSearchParams(location.search), asked = q.get('d');
  const ok = asked && E.isDate(asked) && asked <= S.today && asked.slice(0, 4) === S.today.slice(0, 4);
  const opened = openDay(ok ? asked : S.today);
  if (q.has('learn')) opened.then(startLesson);   // /play?learn goes straight to the practice chart
}
boot();
