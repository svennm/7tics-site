// app.mjs — the 7tics daily on the page: the lobby with the year, a round, and the day's result. The rules are
// match.mjs's; this file only moves between screens, runs the clock, keeps the record and makes the noise.
import * as E from './engine.mjs';
import * as M from './match.mjs';
import { Chart, setPalette } from './chart.mjs';
import * as FX from './fx.mjs';
import * as Store from './store.mjs';
import { shareCard } from './card.mjs';
import { alpha, nextSkin, palette, setSkin } from './theme.mjs';

const $ = (id) => document.getElementById(id);
const MON = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const DOW = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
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
  breath: 0,         // the clock waits until then
  view: '',
  sel: null,         // the day picked in the year
};
let chart = null;
// For a page that drives the game from outside (the walkthrough that checks it): the state and the chart, read only.
export const peek = () => ({ S, chart });

// ---- small things

const pad3 = (n) => String(n).padStart(3, '0');
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const sgn = (side) => (side === 'long' ? 1 : -1);
const rMark = (r) => (r > 0.0049 ? 'win' : r < -0.0049 ? 'loss' : 'flat');
const prettyDay = (date) => {
  const d = new Date(`${date}T00:00:00Z`);
  return `${DOW[d.getUTCDay()]} · ${MON[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()}`;
};
const shortDay = (date) => `${MON[Number(date.slice(5, 7)) - 1]} ${Number(date.slice(8))}`;
function prettyRange(from, to) {
  const a = new Date(from), b = new Date(Date.parse(to) - 60000);
  const day = (d) => `${MON[d.getUTCMonth()]} ${d.getUTCDate()}`;
  const same = a.toISOString().slice(0, 10) === b.toISOString().slice(0, 10);
  if (same) return `${day(a)}, ${a.getUTCFullYear()}`;
  const years = a.getUTCFullYear() === b.getUTCFullYear() ? '' : `, ${a.getUTCFullYear()}`;
  return `${day(a)}${years} – ${day(b)}, ${b.getUTCFullYear()}`;
}
const rec = () => Store.day(S.store, S.date, S.today);
const keep = () => Store.save(S.store);
const nameOf = (t) => (t.name.toUpperCase() === t.coin ? t.name : `${t.name} (${t.coin})`);
const stateOf = (e) => (e.unfilled ? 'not filled' : e.passed ? 'passed' : M.fmtR(e.youR));

let toastTimer = 0;
function toast(text) {
  const t = $('toast');
  t.textContent = text;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), 2200);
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
  if (view !== 'round') {
    persist();
    chart?.stop();
    scrollTo(0, 0);
  }
}

// ============================================================ the lobby

async function openDay(date, then) {
  persist();   // a round left half way is kept under its own day, and comes back as it was
  S.m = null;
  S.date = date;
  S.set = null;
  show('lobby');
  renderLobby();
  try {
    const r = await fetch(`/api/daily/${date}`);
    if (r.status === 403) throw new Error("that day hasn't started yet");
    if (!r.ok) throw new Error("couldn't load the charts. try again in a moment");
    S.set = await r.json();
  } catch (e) {
    $('lobby-msg').textContent = e.message || "couldn't load the charts";
  }
  renderLobby();
  if (S.set && then) then();
}

function renderLobby() {
  const set = S.set, late = S.date !== S.today, r = S.store.days[S.date];
  $('day-num').textContent = set ? pad3(set.n) : '···';
  $('day-of').textContent = set ? `of ${set.of}` : ' ';
  $('day-date').textContent = `${late ? 'catching up · ' : ''}${prettyDay(S.date)}`;
  const done = r?.rounds.length ?? 0;
  document.querySelectorAll('#deck .card').forEach((card, i) => {
    card.className = `card c${i + 1}`;
    const st = card.querySelector('.state'), e = r?.rounds[i];
    if (e) {
      card.classList.add(M.markOf(e));
      st.textContent = stateOf(e);
    } else if (i === done && set) {
      card.classList.add('upnext');
      st.textContent = 'up next';
    } else st.textContent = '';
  });
  const play = $('play');
  play.disabled = !set;
  play.textContent = !set ? 'loading…' : r?.done ? 'see your result' : done || r?.pending ? `keep going · ${done + 1} of 3` : late ? `play day ${pad3(set.n)}` : 'play today';
  if (set) $('lobby-msg').textContent = late && !r?.done ? 'a day played late fills its square, but not your streak' : '';
  setGhost($('lobby-ghost'), 'smug');

  const life = Store.lifetime(S.store), live = Store.liveDone(S.store), rating = Store.rating(S.store);
  $('st-streak').textContent = E.streak(live, S.today);
  $('st-best').textContent = E.bestStreak(live);
  $('st-days').textContent = life.days;
  $('st-r').textContent = M.fmtR(life.r);
  $('st-rating').textContent = rating.r.toFixed(0);
  $('rating-text').textContent = M.ratingText(rating);
  renderYear();
}

function renderYear() {
  const year = Number(S.today.slice(0, 4)), grid = $('grid');
  $('year-title').textContent = `${year}, day by day`;
  let played = 0;
  const rows = [];
  for (let m = 0; m < 12; m++) {
    const cells = [`<span class="mname">${MON[m]}</span>`];
    const days = new Date(Date.UTC(year, m + 1, 0)).getUTCDate();
    for (let d = 1; d <= 31; d++) {
      if (d > days) {
        cells.push('<span></span>');
        continue;
      }
      const date = `${year}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`, r = S.store.days[date];
      const cls = ['d'];
      let label = `${MON[m]} ${d}`;
      if (date > S.today) cls.push('future');
      else if (date < S.today) cls.push('past');
      if (date === S.today) cls.push('today');
      if (r?.done) {
        played += 1;
        const total = M.dayR(r.rounds);
        cls.push(rMark(total));
        if (!r.live) cls.push('late');
        label += `: ${M.fmtR(total)}`;
      } else if (date <= S.today) label += ': not played';
      if (date === S.sel) cls.push('sel');
      cells.push(`<button type="button" class="${cls.join(' ')}" data-date="${date}" aria-label="${label}"${date > S.today ? ' disabled' : ''}></button>`);
    }
    rows.push(`<div class="mrow">${cells.join('')}</div>`);
  }
  grid.innerHTML = rows.join('');
  $('year-count').textContent = `${played} of ${E.daysInYear(year)} played`;
  const pick = $('pick');
  if (!S.sel) {
    pick.hidden = true;
    return;
  }
  const r = S.store.days[S.sel];
  pick.hidden = false;
  if (r?.done) {
    $('pick-text').textContent = `${shortDay(S.sel)} · ${M.fmtR(M.dayR(r.rounds))}`;
    $('pick-go').textContent = 'see it';
  } else {
    $('pick-text').textContent = `${shortDay(S.sel)} · ${S.sel === S.today ? 'today' : 'not played yet'}`;
    $('pick-go').textContent = S.sel === S.today ? 'play today' : 'play it late';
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
  S.m ??= new M.Round(round, S.ghost, S.habits);
  S.targetR = M.TARGET_R;
  S.hold = false;
  S.breath = 0;
  S.view = '';

  show('round');
  setPalette(palette());
  chart ??= new Chart($('chart'), {
    onDrag: dragged,
    onHold: (on) => (S.hold = on, ($('bubble').hidden = true)),
    onSnap: () => (FX.sfx.snap(), FX.buzz(6)),
  });
  chart.resize();
  chart.setRound(round, S.m);
  $('rtitle').textContent = `${again ? 'practice' : `chart ${i + 1} of 3`} · ${round.tf}`;
  $('lock-text').textContent = `${round.hist} candles · locked view`;
  $('ghost-rule').innerHTML = `<b>${cap(M.ghostName(S.ghost))}</b> runs beside you. ${M.ghostRule(S.ghost, S.habits)}`;
  setGhost($('ghost-face'), 'idle');
  pips();
  if (S.m.stage === 'reveal') return finishRound();
  render();
  if (S.m.stage === 'choose') splash(i, round, again);
}

const ROUNDS = [['⚡', 'the quick one'], ['🌊', 'the mid'], ['🐋', 'the big one']];
let splashTimer = 0;
function splash(i, round, again) {
  const el = $('splash');
  clearTimeout(splashTimer);
  el.hidden = true;
  if (FX.calm()) return;
  el.querySelector('.em').textContent = again ? '🔁' : ROUNDS[i][0];
  el.querySelector('b').textContent = again ? 'same chart again' : ROUNDS[i][1];
  el.querySelector('i').textContent = again ? 'practice: not rated' : `chart ${i + 1} of 3 · ${round.tf} candles`;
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
  S.targetR = M.TARGET_R;
  retarget();
  chart.hint();
  FX.sfx.tap();
  render();
  // The first few plans say how the lines move: the whole chart is their handle.
  if ((S.store.hints ?? 0) < 3) {
    S.store.hints = (S.store.hints ?? 0) + 1;
    keep();
    bubble('drag the lines. red is where you are wrong: it always costs 1R. drag the gold one to wait for a better price.', 5200);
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
    if (which === 'entry') m.setEntry(px);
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
  const e = m.planEntry, dist = Math.abs(e - m.stop) / m.typical(), t = m.target;
  $('v-entry').textContent = E.fmtPx(e);
  $('n-entry').textContent = m.entryAt == null ? 'the price now' : 'waits for the price';
  $('v-stop').textContent = E.fmtPx(m.stop);
  const n = $('n-stop'), off = dist < M.MIN_STOP || dist > M.MAX_STOP;
  n.textContent = `${dist.toFixed(1)} candles${dist < M.MIN_STOP ? ': inside the noise' : dist > M.MAX_STOP ? ': too far to be wrong' : ' away'}`;
  n.classList.toggle('warn', off);
  $('v-target').textContent = t == null ? 'none' : E.fmtPx(t);
  $('n-target').textContent = t == null ? 'out by hand' : `+${(Math.abs(t - e) / m.oneRAimed).toFixed(2)}R`;
  document.querySelectorAll('#rchips button').forEach((b) => {
    const r = b.dataset.r === 'none' ? null : Number(b.dataset.r);
    b.classList.toggle('on', r == null ? t == null : t != null && S.targetR === r);
  });
}
function go(why) {
  const m = S.m;
  if (!m.aimed) return;
  if (!doAct('go', { side: m.aimed, entry: m.entryAt, stop: m.stop, target: m.target, why })) return toast('the stop has to be on the losing side of the entry');
  FX.sfx.lock();
  FX.buzz(12);
  if (m.waiting) toast(`your order waits at ${E.fmtPx(m.waitingPx)}`);
}

// ---- in the trade

function moveStop(px) {
  if (!doAct('stop', px)) toast('the stop stays on the losing side of the price');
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
  if (!m || $('round').hidden || m.stage !== 'playing' || m.aimed || S.hold || now < S.breath || $('sheet').open) return;
  const was = { in: m.in, waiting: m.waiting, tries: m.tries.length };
  const n = m.tick(dt, S.store.speed ?? 0);
  if (!n) return;
  const bar = m.d.bars[m.at - 1], t = m.tries[m.tries.length - 1];
  if (was.waiting && m.in) {
    FX.sfx.lock();
    toast(`in at ${E.fmtPx(m.entry)}`);
  } else if (m.in) FX.sfx.tick(bar[3] >= bar[0]);
  const closed = !m.in && (was.in || m.tries.length > was.tries);   // by the stop, the target, or time
  if (closed) {
    flash(t.allR, t.out === 'target');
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
  const p = M.prompt(m), side = m.aimed ?? m.side;
  $('ask').textContent = p.title;
  $('ask').className = `ask ${v === 'aim' || m.in || m.waiting ? side : ''}`;
  $('detail').textContent = p.detail;
  if (v === 'aim') planText();
  if (v === 'play') {
    $('acts-trade').hidden = !m.in;
    $('acts-wait').hidden = !m.waiting;
    $('acts-out').hidden = m.in || m.waiting;
    $('b-pause').textContent = m.stage === 'paused' ? 'hold ▶' : 'pause';
    $('b-pause').classList.toggle('gold', m.stage === 'paused');
    $('b-pause').classList.toggle('ghost', m.stage !== 'paused');
    $('b-try-long').disabled = $('b-try-short').disabled = !m.canAim();
    $('stage').classList.toggle('asking', m.stage === 'paused');
  } else $('stage').classList.remove('asking');
  hud();
}
function hud() {
  const m = S.m, has = m.tries.length > 0, r = has ? m.markR(m.lastPx) : 0, live = $('live');
  live.textContent = has ? M.fmtR(r) : m.waiting ? 'waiting' : '0.00R';
  live.className = `live ${!has ? 'idle' : r > 0.0049 ? 'up' : r < -0.0049 ? 'down' : ''}`;
  $('count').textContent = `${m.played} / ${m.total} candles`;
  $('progress').hidden = m.played === 0;
  $('progress').firstElementChild.style.width = `${(m.played / m.total) * 100}%`;
  const race = $('race');
  race.hidden = !has;
  if (has) race.innerHTML = `you <b class="${rMark(r)}">${M.fmtR(r)}</b> · ghost <b>${M.fmtR(m.ghostLine[m.ghostLine.length - 1] ?? 0)}</b>`;
  document.querySelectorAll('#speed button').forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.speed) === (S.store.speed ?? 0))));
}

// ---- the reveal

const STAMP = { stop: 'STOPPED OUT', target: 'TARGET HIT', time: "TIME'S UP", trend_break: 'OUT: TREND BROKE', comfort: 'OUT BY HAND', skipped: 'OUT BY HAND' };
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
  }
  chart.finish();
  pips();
  S.view = $('round').dataset.view = 'result';
  for (const p of ['choose', 'aim', 'play', 'why', 'result']) $(`p-${p}`).hidden = p !== 'result';
  $('say').hidden = true;
  $('bubble').hidden = true;
  $('stage').classList.remove('asking');
  $('progress').hidden = true;
  // The race as it ended: the ghost ran on by its rule after the player was out.
  $('race').hidden = o.passed;
  $('race').innerHTML = `you <b class="${rMark(o.youR)}">${M.fmtR(o.youR)}</b> · ghost <b>${M.fmtR(o.ghostR)}</b>`;

  const mark = M.markOf(e), stamp = $('stamp'), big = $('res-r');
  stamp.textContent = o.unfilled ? 'NOT FILLED' : o.passed ? 'STAYED OUT' : o.out === 'stop' && o.firstR > 0 ? 'STOP KEPT IT' : STAMP[o.out] ?? 'OUT';
  stamp.className = `stamp ${mark}`;
  big.className = `bigr ${mark}`;
  if (o.passed) big.textContent = '0R';
  else FX.countUp(0, o.youR, (v) => (big.textContent = M.fmtR(v)), 700);

  const ghost = o.passed ? 'idle' : o.youR > o.ghostR + 0.0049 ? 'sad' : o.youR < o.ghostR - 0.0049 ? 'smug' : 'idle';
  setGhost($('res-ghost'), ghost);
  $('res-race').textContent = `${M.race(m)}.`;
  $('res-mattered').textContent = M.mattered(m);
  const lines = [M.well(m), ...M.reasonLines(M.reasonSaid(m), o.youR), M.after(m), M.wonAnyway(m)].filter(Boolean);
  $('res-lines').innerHTML = lines.map((x) => `<li>${x}</li>`).join('');
  const rl = $('res-rating');
  rl.textContent = S.again ? 'Practice: the same chart again is not rated.' : M.ratingLine(m, S.before, now);
  rl.className = `ratingl ${S.again ? '' : now.r > S.before.r + 0.5 ? 'up' : now.r < S.before.r - 0.5 ? 'down' : ''}`;

  const t = round.truth;
  $('rv-when').textContent = '';
  FX.scramble($('rv-name'), nameOf(t).toUpperCase(), 850).then(() => {
    $('rv-when').textContent = `· ${round.tf} candles · ${prettyRange(t.from, t.to)}`;
  });
  FX.sfx.reveal();
  const twist = [t.kind === 'tradfi' ? 'tradfi: the weekend is not drawn' : '', t.flip ? 'plot twist: you saw it upside down 🙃' : '', t.note ? `this was during ${t.note}` : ''].filter(Boolean).join(' · ');
  $('rv-twist').hidden = !twist;
  $('rv-twist').textContent = twist;
  $('b-next').textContent = S.i < 2 ? 'next chart →' : 'see your day →';
  $('p-result').scrollTop = 0;
}

function next() {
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
function locked() {
  if (S.view === 'result' || performance.now() - bubbleAt < 4000) return;
  bubbleAt = performance.now();
  bubble("no scrolling, no zoom. these candles are everything anyone gets today. that's the game.");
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
    return `<i class="${m}">${m === 'win' ? 'W' : m === 'loss' ? 'L' : m === 'flat' ? '=' : '–'}</i>`;
  }).join('');
  const total = $('sum-total');
  total.className = `total ${mark}`;
  if (fresh) FX.countUp(0, d.total, (v) => (total.textContent = M.fmtR(v)), 1100);
  else total.textContent = M.fmtR(d.total);
  $('sum-vs').textContent = 'that was the match';
  $('sum-from').textContent = d.from.r.toFixed(0);
  const to = $('sum-to');
  to.textContent = d.to.r.toFixed(0);
  to.className = moved > 0 ? 'up' : moved < 0 ? 'down' : '';
  $('sum-delta').textContent = moved ? `${moved > 0 ? '+' : '−'}${Math.abs(moved)}` : 'no change';
  $('sum-rating-text').textContent = M.ratingText(d.to);
  setGhost($('sum-ghost'), moved > 0 ? 'sad' : moved < 0 ? 'smug' : 'idle');
  $('sum-streak').textContent = !d.live ? 'played late: it fills the square, not the streak' : d.streak > 1 ? `🔥 ${d.streak} days in a row` : '🔥 day one of a streak';
  $('sum-msg').textContent = '';
  $('sum-lines').innerHTML = d.rounds.map((e, i) => `<li class="${e.faults?.length ? 'watch' : ''}">${M.roundLine(e, i)}</li>`).join('');
  const f = M.focus(Store.entries(S.store));
  $('sum-focus').innerHTML = `<b>take one thing along:</b> ${f.text}.${f.why ? ` <span>${f.why}</span>` : ''}`;
  $('recap').innerHTML = set.rounds.map((round, i) => {
    const e = d.rounds[i], tr = round.truth, m = M.markOf(e);
    return `<li><canvas data-spark="${i}"></canvas><div class="what"><b>${nameOf(tr)}</b>
<span>${round.tf}${tr.kind === 'tradfi' ? ' · tradfi' : ''} · ${prettyRange(tr.from, tr.to)}${tr.flip ? ' · upside down' : ''}${tr.note ? ` · ${tr.note}` : ''}</span></div>
<div class="r ${m}">${stateOf(e)}<small>${M.traded(e) ? `ghost ${M.fmtR(e.ghostR)}` : ''}</small></div></li>`;
  }).join('');
  document.querySelectorAll('[data-spark]').forEach((cv) => spark(cv, set.rounds[cv.dataset.spark], d.rounds[cv.dataset.spark]));
  if (fresh && moved > 0) setTimeout(() => FX.confetti(innerWidth / 2, innerHeight * 0.35, { count: 160 }), 500);
  if (fresh) (moved > 0 ? FX.sfx.win : FX.sfx.reveal)();

  clearInterval(countdown);
  const tick = () => {
    const now = new Date(), end = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1), s = Math.max(0, Math.floor((end - now) / 1000));
    const hh = String(Math.floor(s / 3600)).padStart(2, '0'), mm = String(Math.floor((s % 3600) / 60)).padStart(2, '0'), ss = String(s % 60).padStart(2, '0');
    $('sum-next').innerHTML = S.date === S.today ? `next 3 charts in <b>${hh}:${mm}:${ss}</b>` : "that was a late one. today's three are waiting";
    if (E.localDate() !== S.today) location.reload();
  };
  tick();
  countdown = setInterval(tick, 1000);
}

async function share() {
  const text = M.shareText(dayOf());
  try {
    if (navigator.share && matchMedia('(pointer: coarse)').matches) return await navigator.share({ text });
    await navigator.clipboard.writeText(text);
    toast('copied. go post it');
  } catch (e) {
    if (e?.name !== 'AbortError') $('sum-msg').textContent = text;
  }
}
async function saveCard() {
  const d = dayOf(), cv = await shareCard(d);
  cv.toBlob(async (blob) => {
    const file = new File([blob], `7tics-daily-${pad3(d.n)}.png`, { type: 'image/png' });
    try {
      if (navigator.canShare?.({ files: [file] }) && matchMedia('(pointer: coarse)').matches) return await navigator.share({ files: [file], text: M.shareText(d) });
    } catch (e) {
      if (e?.name === 'AbortError') return;
    }
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = file.name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 4000);
    toast('card saved');
  }, 'image/png');
}

// ============================================================ wiring

function wire() {
  $('play').addEventListener('click', enter);
  $('skin').addEventListener('click', () => {
    const to = setSkin(nextSkin());
    setPalette(palette());
    document.querySelectorAll('[data-spark]').forEach((cv) => {
      const e = S.store.days[S.date]?.rounds[cv.dataset.spark];
      if (e && S.set) spark(cv, S.set.rounds[cv.dataset.spark], e);
    });
    toast(`skin: ${to}`);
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
  $('b-notyet').addEventListener('click', () => (S.m.unaim(), render()));
  $('b-go').addEventListener('click', () => go([]));
  document.querySelectorAll('#reasons button').forEach((b) => b.addEventListener('click', () => go([b.dataset.why])));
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

  // The chart does not scroll or zoom; an attempt gets the reason.
  const cv = $('chart');
  cv.addEventListener('wheel', (e) => {
    e.preventDefault();
    locked();
  }, { passive: false });
  cv.addEventListener('touchstart', (e) => {
    if (e.touches.length > 1) locked();
  }, { passive: true });
  let swipe = null;
  cv.addEventListener('pointerdown', (e) => (swipe = S.m?.aimed || S.hold ? null : e.clientX));
  cv.addEventListener('pointermove', (e) => {
    if (swipe != null && e.buttons && !S.hold && Math.abs(e.clientX - swipe) > 60) {
      swipe = null;
      locked();
    }
  });
  addEventListener('pagehide', persist);

  addEventListener('keydown', (e) => {
    if (e.target.closest('input, textarea, dialog') || e.metaKey || e.ctrlKey || e.altKey) return;
    const k = e.key.toLowerCase(), act = (fn) => (e.preventDefault(), fn());
    if ($('round').hidden) {
      if (k === 'enter' && !$('lobby').hidden && !$('play').disabled && document.activeElement?.tagName !== 'BUTTON') act(enter);
      return;
    }
    const m = S.m, v = S.view, up = k === 'arrowup', down = k === 'arrowdown';
    if (v === 'choose') {
      if (up || k === 'l') act(() => aim('long'));
      else if (down || k === 's') act(() => aim('short'));
      else if (k === 'p' || k === ' ') act(() => $('b-pass').click());
    } else if (v === 'aim') {
      const reasons = [...document.querySelectorAll('#reasons button')];
      if (k === 'enter') act(() => go([]));
      else if (k === 'escape') act(() => $('b-notyet').click());
      else if (k >= '1' && k <= '4') act(() => reasons[Number(k) - 1].click());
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
      if (k >= '1' && k <= '5') act(() => whys[Number(k) - 1].click());
    } else if (v === 'result' && (k === 'enter' || k === ' ')) act(next);
  });
}

function boot() {
  wire();
  requestAnimationFrame(frame);
  const asked = new URLSearchParams(location.search).get('d');
  const ok = asked && E.isDate(asked) && asked <= S.today && asked.slice(0, 4) === S.today.slice(0, 4);
  openDay(ok ? asked : S.today);
}
boot();
