// app.mjs — the 7tics daily on the page: the lobby with the year, a round (choose, plan, play, result) and the day's
// result. The rules are engine.mjs's; this file only moves between screens, keeps the record and makes the noise.
import * as E from './engine.mjs';
import { Chart, setPalette } from './chart.mjs';
import * as FX from './fx.mjs';
import * as Store from './store.mjs';
import { shareCard } from './card.mjs';
import { alpha, nextSkin, palette, setSkin } from './theme.mjs';

const $ = (id) => document.getElementById(id);
const MON = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const DOW = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const STEP_MS = 190, FAST_MS = 45, REST_MS = 22;   // a candle's time: playing, fast, and the rest after the trade is over

const S = {
  store: Store.load(),
  today: E.localDate(),
  date: null,        // the day on the screen
  set: null,         // its three rounds, from the server
  i: 0,              // the round
  phase: 'lobby',
  plan: null,
  full: null,        // how the plan ends when it is never bailed
  ended: null,       // how it did end
  n: 0,              // candles played
  fast: false,
  timer: 0,
  sel: null,         // the day picked in the year
};
let chart = null;

// ---- small things

const pad3 = (n) => String(n).padStart(3, '0');
const markOf = (r) => (r > 0.0049 ? 'win' : r < -0.0049 ? 'loss' : 'flat');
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
const botsOf = (r) => r.bots.map((x) => (x == null ? null : { r: x }));
const nameOf = (t) => (t.name.toUpperCase() === t.coin ? t.name : `${t.name} (${t.coin})`);
const OUT = { target: 'at the target', stop: 'at the stop', bail: 'by hand', time: "when time ran out" };

let toastTimer = 0;
function toast(text) {
  const t = $('toast');
  t.textContent = text;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), 2200);
}

// The bot's face. mood: idle, smug, sad, wow. Its colours are the skin's, so they are given as CSS variables.
let faces = 0;
function botFace(mood = 'idle') {
  const id = `botg${++faces}`, eye = mood === 'sad' ? 'var(--down)' : 'var(--up)', lip = '#fff7e6';
  const big = mood === 'wow';
  const eyes = mood === 'smug'
    ? `<ellipse class="eye" cx="24" cy="32" rx="4.5" ry="5.5" style="fill:${eye}"/><path d="M35 32 q5 -5 10 0" fill="none" style="stroke:${eye}" stroke-width="3.2" stroke-linecap="round"/>`
    : mood === 'sad'
      ? `<path d="M19 33 q5 -5 10 0M35 33 q5 -5 10 0" fill="none" style="stroke:${eye}" stroke-width="3.2" stroke-linecap="round"/><path d="M27 37 q-1.5 4 0 6" style="stroke:var(--info)" stroke-width="2.4" fill="none" stroke-linecap="round"/>`
      : `<ellipse class="eye" cx="24" cy="32" rx="${big ? 5.5 : 4.5}" ry="${big ? 6.5 : 5.5}" style="fill:${eye}"/><ellipse class="eye" cx="40" cy="32" rx="${big ? 5.5 : 4.5}" ry="${big ? 6.5 : 5.5}" style="fill:${eye}"/>`;
  const mouth = mood === 'smug' ? `<path d="M24 43 q9 7 17 -2" fill="none" stroke="${lip}" stroke-width="3" stroke-linecap="round"/>`
    : mood === 'sad' ? `<path d="M25 46 q7 -6 14 0" fill="none" stroke="${lip}" stroke-width="3" stroke-linecap="round"/>`
      : big ? `<ellipse cx="32" cy="45" rx="3.5" ry="4" fill="${lip}"/>`
        : `<path d="M25 43 q7 5 14 0" fill="none" stroke="${lip}" stroke-width="3" stroke-linecap="round"/>`;
  return `<svg viewBox="0 0 64 64" aria-hidden="true"><defs><linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" style="stop-color:var(--info)"/><stop offset="1" style="stop-color:var(--pop)"/></linearGradient></defs>
<path d="M32 12V5" style="stroke:var(--pop-d)" stroke-width="3" stroke-linecap="round"/><circle cx="32" cy="4.5" r="4" style="fill:var(--hot)"/>
<rect x="2" y="27" width="7" height="13" rx="3.5" style="fill:var(--pop-d)"/><rect x="55" y="27" width="7" height="13" rx="3.5" style="fill:var(--pop-d)"/>
<rect x="7" y="11" width="50" height="46" rx="17" style="fill:var(--pop-d)"/><rect x="7" y="8" width="50" height="46" rx="17" fill="url(#${id})"/>
<rect x="13" y="19" width="38" height="31" rx="12" fill="#0b0a09"/>${eyes}${mouth}</svg>`;
}
const setBot = (el, mood) => {
  el.innerHTML = botFace(mood);
};

function show(view) {
  for (const v of ['lobby', 'round', 'summary']) $(v).hidden = v !== view;
  document.body.classList.toggle('in-round', view === 'round');
  if (view !== 'round') {
    clearTimeout(S.timer);
    chart?.stop();
    scrollTo(0, 0);
  }
}

// ============================================================ the lobby

async function openDay(date, then) {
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
    const st = card.querySelector('.state'), res = r?.rounds[i];
    if (res) {
      const m = E.roundMark(res);
      card.classList.add(m);
      st.textContent = res.skipped ? 'skipped' : E.fmtR(res.r);
    } else if (i === done && set) {
      card.classList.add('upnext');
      st.textContent = 'up next';
    } else st.textContent = '';
  });
  const play = $('play');
  play.disabled = !set;
  play.textContent = !set ? 'loading…' : r?.done ? 'see your result' : done || r?.pending ? `keep going · ${done + 1} of 3` : late ? `play day ${pad3(set.n)}` : 'play today';
  if (set) $('lobby-msg').textContent = late && !r?.done ? 'a day played late fills its square, but not your streak' : '';
  setBot($('lobby-bot'), 'smug');

  const life = Store.lifetime(S.store), live = Store.liveDone(S.store);
  $('st-streak').textContent = E.streak(live, S.today);
  $('st-best').textContent = E.bestStreak(live);
  $('st-days').textContent = life.days;
  $('st-r').textContent = E.fmtR(life.r);
  $('st-bot').textContent = `${life.botW}–${life.botL}`;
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
        const t = E.dayTotals(r.rounds, botsOf(r));
        cls.push(markOf(t.you));
        if (!r.live) cls.push('late');
        label += `: ${E.fmtR(t.you)}`;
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
    const t = E.dayTotals(r.rounds, botsOf(r));
    $('pick-text').textContent = `${shortDay(S.sel)} · ${E.fmtR(t.you)} · bot ${E.fmtR(t.bot)}`;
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

function phase(name) {
  S.phase = name;
  for (const p of ['choose', 'plan', 'play', 'result']) $(`p-${p}`).hidden = p !== name;
  $('live').hidden = !S.plan;
  $('progress').hidden = name !== 'play';
  $('bubble').hidden = true;
}

function pips() {
  const r = rec();
  document.querySelectorAll('#pips i').forEach((el, i) => {
    el.className = r.rounds[i] ? E.roundMark(r.rounds[i]) : i === S.i ? 'on' : '';
  });
}

function startRound(i) {
  S.i = i;
  S.plan = S.full = S.ended = null;
  S.n = 0;
  S.fast = false;
  const round = S.set.rounds[i];
  show('round');
  setPalette(palette());
  chart ??= new Chart($('chart'), { onPlan: (p) => (($('bubble').hidden = true), planChanged(p)), onSnap: () => (FX.sfx.snap(), FX.buzz(6)) });
  chart.resize();
  chart.setRound(round);
  $('rtitle').textContent = `chart ${i + 1} of 3 · ${round.tf}`;
  $('lock-text').textContent = `${round.hist} candles · locked view`;
  pips();
  const r = rec();
  if (r.pending && r.pending.i === i) {   // locked in before the page was left: the plan stands
    S.plan = r.pending.plan;
    beginPlay();
  } else {
    phase('choose');
    splash(i, round);
  }
  setBot($('tease-bot'), 'idle');
  $('tease').textContent = TEASE[(S.set.n + i) % TEASE.length];
}

// What the bot says while you look. Never a hint: it says the same whatever the chart is.
const TEASE = [
  'the bot already made its call. it\'s not telling.',
  'same chart, same candles. the bot is waiting on you.',
  'the bot never gets bored and never gets scared. you can skip, though.',
  'the bot made up its mind in a millisecond. take your time.',
  'no ticker, no date. the bot doesn\'t know what this is either.',
];

const ROUNDS = [['⚡', 'the quick one'], ['🌊', 'the mid'], ['🐋', 'the big one']];
let splashTimer = 0;
function splash(i, round) {
  const el = $('splash');
  clearTimeout(splashTimer);
  el.hidden = true;
  if (FX.calm()) return;
  el.querySelector('.em').textContent = ROUNDS[i][0];
  el.querySelector('b').textContent = ROUNDS[i][1];
  el.querySelector('i').textContent = `chart ${i + 1} of 3 · ${round.tf} candles`;
  void el.offsetWidth;
  el.hidden = false;
  splashTimer = setTimeout(() => (el.hidden = true), 1150);
}

function pick(side) {
  const round = S.set.rounds[S.i];
  S.plan = E.startPlan(round, side);
  chart.setPlan(S.plan);
  chart.setMode('plan');
  const tag = $('plan-side');
  tag.textContent = side;
  tag.className = `sticker ${side}`;
  planChanged(S.plan);
  phase('plan');
  FX.sfx.tap();
  // The first few plans say how the lines move: the whole chart is their handle.
  if ((S.store.hints ?? 0) < 3) {
    S.store.hints = (S.store.hints ?? 0) + 1;
    keep();
    const [loss, gain] = side === 'long' ? ['below', 'above'] : ['above', 'below'];
    bubble(`drag anywhere on the chart: ${loss} your entry moves the stop, ${gain} moves the target.`, 4200);
  }
}

function planChanged(p) {
  S.plan = p;
  const bar = E.typicalBar(E.history(S.set.rounds[S.i])), dist = Math.abs(p.entry - p.stop);
  const pct = (px) => `${px >= p.entry ? '+' : '−'}${Math.abs(((px - p.entry) / p.entry) * 100).toFixed(2)}%`;
  $('v-stop').textContent = E.fmtPx(p.stop);
  $('n-stop').textContent = pct(p.stop);
  $('x-stop').textContent = `· ${(dist / bar).toFixed(1)} typical candles away`;
  $('n-target').textContent = pct(p.target);
  $('v-target').textContent = E.fmtPx(p.target);
  const r = E.planR(p);
  $('lock-r').textContent = `${r.toFixed(2)}R`;
  document.querySelectorAll('#rchips button').forEach((b) => b.classList.toggle('on', Math.abs(Number(b.dataset.r) - r) < 0.005));
}

function lockIn() {
  if (!S.plan) return;
  const { side, entry, stop, target } = S.plan;
  rec().pending = { i: S.i, plan: { side, entry, stop, target } };
  keep();
  FX.sfx.lock();
  FX.buzz(12);
  beginPlay();
}

function beginPlay() {
  const round = S.set.rounds[S.i];
  S.full = S.plan ? E.simulate(round, S.plan) : null;
  S.ended = null;
  S.n = 0;
  chart.setPlan(S.plan);
  chart.setMode('play');
  phase('play');
  $('b-bail').hidden = !S.plan;
  $('b-bail').disabled = true;
  $('bail-r').textContent = '';
  $('b-fast').setAttribute('aria-pressed', 'false');
  $('play-note').textContent = S.plan ? 'stop and target are live. B bails · F speeds up' : 'you sat out. here is what you skipped';
  hud(0);
  S.timer = setTimeout(step, S.plan ? 420 : 200);
}

function hud(r) {
  const live = $('live');
  live.textContent = E.fmtR(r);
  live.className = `live ${r > 0.0049 ? 'up' : r < -0.0049 ? 'down' : ''}`;
  $('count').textContent = `${S.n} / ${E.PLAY} candles`;
  $('progress').firstElementChild.style.width = `${(S.n / E.PLAY) * 100}%`;
}

function step() {
  const round = S.set.rounds[S.i], total = round.bars.length - round.hist;
  S.n += 1;
  chart.reveal(S.n);
  const k = S.n - 1;
  if (S.plan && !S.ended) {
    if (S.full.bar === k) finishTrade(S.full);
    else {
      const r = S.full.open[k], bar = round.bars[round.hist + k];
      hud(r);
      $('b-bail').disabled = false;
      $('bail-r').textContent = E.fmtR(r);
      FX.sfx.tick(bar[3] >= bar[0]);
    }
  } else if (S.plan) hud(S.ended.r);
  else $('progress').firstElementChild.style.width = `${(S.n / total) * 100}%`;
  if (S.n >= total) return (S.timer = setTimeout(showResult, S.plan ? 500 : 250));
  S.timer = setTimeout(step, !S.plan || S.ended ? REST_MS : S.fast ? FAST_MS : STEP_MS);
}

function finishTrade(result) {
  S.ended = result;
  hud(result.r);
  $('b-bail').disabled = true;
  $('bail-r').textContent = '';
  $('play-note').textContent = 'out. here is the rest of the chart';
  const stage = $('stage'), box = stage.getBoundingClientRect();
  stage.classList.remove('flash-win', 'flash-loss');
  void stage.offsetWidth;
  if (result.r > 0.0049) {
    stage.classList.add('flash-win');
    if (result.out === 'target') FX.confetti(box.left + box.width * 0.62, box.top + box.height * 0.4);
    FX.sfx.win();
    FX.buzz([10, 40, 20]);
  } else if (result.r < -0.0049) {
    stage.classList.add('flash-loss');
    FX.sfx.loss();
    FX.buzz(60);
  } else FX.sfx.bail();
}

function bail() {
  if (S.phase !== 'play' || !S.plan || S.ended || S.n < 1) return;
  finishTrade(E.simulate(S.set.rounds[S.i], S.plan, S.n - 1));
}

function skip() {
  S.plan = null;
  FX.sfx.tap();
  beginPlay();
}

function showResult() {
  const round = S.set.rounds[S.i], r = rec(), bot = E.botResult(round);
  const res = S.plan ? { side: S.plan.side, stop: S.plan.stop, target: S.plan.target, out: S.ended.out, bar: S.ended.bar, px: S.ended.px, r: S.ended.r } : { skipped: true };
  r.rounds[S.i] = res;
  r.bots[S.i] = bot ? bot.r : null;
  r.pending = null;
  if (S.i === 2) r.done = true;
  keep();
  chart.setPlan(S.plan);
  chart.finish(S.plan ? S.ended : null, bot);
  pips();

  const mark = E.roundMark(res), stamp = $('stamp'), big = $('res-r');
  stamp.textContent = res.skipped ? 'SAT OUT' : res.out === 'target' ? 'TARGET HIT' : res.out === 'stop' ? 'STOPPED OUT' : res.out === 'bail' ? 'BAILED' : "TIME'S UP";
  stamp.className = `stamp ${mark}`;
  big.className = `bigr ${mark}`;
  if (res.skipped) big.textContent = '0R';
  else FX.countUp(0, res.r, (v) => (big.textContent = E.fmtR(v)), 700);

  const t = round.truth;
  $('rv-when').textContent = '';
  FX.scramble($('rv-name'), nameOf(t).toUpperCase(), 850).then(() => {
    $('rv-when').textContent = `· ${prettyRange(t.from, t.to)}`;
  });
  FX.sfx.reveal();
  const twist = [t.kind === 'tradfi' ? 'tradfi: the weekend is not drawn' : '', t.flip ? 'plot twist: you saw it upside down 🙃' : '', t.note ? `this was during ${t.note}` : ''].filter(Boolean).join(' · ');
  $('rv-twist').hidden = !twist;
  $('rv-twist').textContent = twist;

  const you = res.skipped ? 0 : res.r, b = bot ? bot.r : 0;
  setBot($('res-bot'), you > b + 0.0049 ? 'sad' : you < b - 0.0049 ? 'smug' : 'idle');
  $('res-botline').innerHTML = bot
    ? `the bot went <b>${bot.plan.side}</b> and got out ${OUT[bot.out]}: <b>${E.fmtR(bot.r)}</b>`
    : 'the bot sat out: <b>no trend to follow</b>';
  $('res-tags').innerHTML = (S.plan ? E.tags(round, S.plan, S.ended) : []).map((x) => `<li>${x}</li>`).join('');
  $('b-next').textContent = S.i < 2 ? 'next chart →' : 'see your day →';
  phase('result');
}

function next() {
  if (S.i < 2) startRound(S.i + 1);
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
  if (S.phase === 'result' || performance.now() - bubbleAt < 4000) return;
  bubbleAt = performance.now();
  bubble("no scrolling, no zoom. these candles are everything anyone gets today. that's the game.");
}

// ============================================================ the day's result

function spark(cv, round, res) {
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
  const P = palette();
  line(0, round.hist - 1, alpha(P.text, 0.45));
  line(round.hist - 1, c.length - 1, res.skipped ? P.neutral : res.r > 0 ? P.upT : P.downT);
  g.fillStyle = P.hot;
  g.beginPath();
  g.arc(x(round.hist - 1), y(c[round.hist - 1]), 3, 0, 6.3);
  g.fill();
}

let countdown = 0;
function showSummary(fresh = false) {
  const r = rec(), set = S.set, t = E.dayTotals(r.rounds, botsOf(r)), live = Store.liveDone(S.store);
  const streak = E.streak(live, S.today), mark = markOf(t.you);
  show('summary');
  $('sum-date').textContent = prettyDay(S.date);
  $('sum-n').textContent = pad3(set.n);
  $('sum-squares').innerHTML = r.rounds.map((x) => {
    const m = E.roundMark(x);
    return `<i class="${m}">${m === 'win' ? 'W' : m === 'loss' ? 'L' : m === 'flat' ? '=' : '–'}</i>`;
  }).join('');
  const total = $('sum-total');
  total.className = `total ${mark}`;
  if (fresh) FX.countUp(0, t.you, (v) => (total.textContent = E.fmtR(v)), 1100);
  else total.textContent = E.fmtR(t.you);
  $('sum-vs').textContent = t.beat === 'win' ? 'you cooked the bot' : t.beat === 'loss' ? 'the bot cooked you' : 'dead even with the bot';
  $('sum-you').textContent = E.fmtR(t.you);
  $('sum-botr').textContent = E.fmtR(t.bot);
  setBot($('sum-bot'), t.beat === 'win' ? 'sad' : t.beat === 'loss' ? 'smug' : 'idle');
  $('sum-streak').textContent = !r.live ? 'played late: it fills the square, not the streak' : streak > 1 ? `🔥 ${streak} days in a row` : '🔥 day one of a streak';
  $('sum-msg').textContent = '';
  $('recap').innerHTML = set.rounds.map((round, i) => {
    const x = r.rounds[i], tr = round.truth, b = r.bots[i];
    const m = E.roundMark(x);
    return `<li><canvas data-spark="${i}"></canvas><div class="what"><b>${nameOf(tr)}</b>
<span>${round.tf}${tr.kind === 'tradfi' ? ' · tradfi' : ''} · ${prettyRange(tr.from, tr.to)}${tr.flip ? ' · upside down' : ''}${tr.note ? ` · ${tr.note}` : ''}</span></div>
<div class="r ${m}">${x.skipped ? 'skip' : E.fmtR(x.r)}<small>bot ${b == null ? 'sat out' : E.fmtR(b)}</small></div></li>`;
  }).join('');
  document.querySelectorAll('[data-spark]').forEach((cv) => spark(cv, set.rounds[cv.dataset.spark], r.rounds[cv.dataset.spark]));
  if (fresh && t.beat === 'win') setTimeout(() => FX.confetti(innerWidth / 2, innerHeight * 0.35, { count: 160 }), 500);
  if (fresh) (t.you > 0 ? FX.sfx.win : FX.sfx.reveal)();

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

function shareArgs() {
  const r = rec();
  return { n: S.set.n, results: r.rounds, bots: botsOf(r), streak: r.live ? E.streak(Store.liveDone(S.store), S.today) : 0 };
}
async function share() {
  const text = E.shareText(shareArgs());
  try {
    if (navigator.share && matchMedia('(pointer: coarse)').matches) return await navigator.share({ text });
    await navigator.clipboard.writeText(text);
    toast('copied. go post it');
  } catch (e) {
    if (e?.name !== 'AbortError') $('sum-msg').textContent = text;
  }
}
async function saveCard() {
  const a = shareArgs(), cv = await shareCard({ ...a, totals: E.dayTotals(a.results, a.bots) });
  cv.toBlob(async (blob) => {
    const file = new File([blob], `7tics-daily-${pad3(a.n)}.png`, { type: 'image/png' });
    try {
      if (navigator.canShare?.({ files: [file] }) && matchMedia('(pointer: coarse)').matches) return await navigator.share({ files: [file], text: E.shareText(a) });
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
      const r = S.store.days[S.date]?.rounds[cv.dataset.spark];
      if (r && S.set) spark(cv, S.set.rounds[cv.dataset.spark], r);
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
  $('b-long').addEventListener('click', () => pick('long'));
  $('b-short').addEventListener('click', () => pick('short'));
  $('b-skip').addEventListener('click', skip);
  $('b-back').addEventListener('click', () => {
    chart.setMode('choose');
    S.plan = null;
    phase('choose');
  });
  $('b-lock').addEventListener('click', lockIn);
  $('b-bail').addEventListener('click', bail);
  $('b-fast').addEventListener('click', () => {
    S.fast = !S.fast;
    $('b-fast').setAttribute('aria-pressed', String(S.fast));
  });
  $('b-next').addEventListener('click', next);
  $('quit').addEventListener('click', () => openDay(S.date));
  $('b-lobby').addEventListener('click', () => openDay(S.today));
  $('b-share').addEventListener('click', share);
  $('b-card').addEventListener('click', saveCard);
  document.querySelectorAll('[data-nudge]').forEach((b) => b.addEventListener('click', () => {
    const [which, dir] = b.dataset.nudge.split(':');
    chart.nudge(which, Number(dir));
    FX.sfx.tap();
  }));
  document.querySelectorAll('#rchips button').forEach((b) => b.addEventListener('click', () => {
    chart.setTargetR(Number(b.dataset.r));
    FX.sfx.tap();
  }));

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
  cv.addEventListener('pointerdown', (e) => (swipe = S.phase === 'plan' ? null : e.clientX));
  cv.addEventListener('pointermove', (e) => {
    if (swipe != null && e.buttons && Math.abs(e.clientX - swipe) > 60) {
      swipe = null;
      locked();
    }
  });

  addEventListener('keydown', (e) => {
    if (e.target.closest('input, textarea, dialog') || e.metaKey || e.ctrlKey || e.altKey) return;
    const k = e.key.toLowerCase(), act = (fn) => (e.preventDefault(), fn());
    if ($('round').hidden) {
      if (k === 'enter' && !$('lobby').hidden && !$('play').disabled && document.activeElement?.tagName !== 'BUTTON') act(enter);
      return;
    }
    if (S.phase === 'choose') {
      if (k === 'arrowup' || k === 'l') act(() => pick('long'));
      else if (k === 'arrowdown' || k === 's') act(() => pick('short'));
      else if (k === ' ') act(skip);
    } else if (S.phase === 'plan') {
      if (k === 'enter') act(lockIn);
      else if (k === 'escape') act(() => $('b-back').click());
      else if (k === 'arrowup' || k === 'arrowdown') {
        // The arrow moves the line the way it points: the stop, or with Shift the target.
        const long = S.plan.side === 'long', up = k === 'arrowup';
        act(() => (e.shiftKey ? chart.nudge('target', up === long ? 1 : -1) : chart.nudge('stop', up === long ? -1 : 1)));
      }
    } else if (S.phase === 'play') {
      if (k === 'b') act(bail);
      else if (k === 'f') act(() => $('b-fast').click());
    } else if (S.phase === 'result' && (k === 'enter' || k === ' ')) act(next);
  });
}

function boot() {
  wire();
  const asked = new URLSearchParams(location.search).get('d');
  const ok = asked && E.isDate(asked) && asked <= S.today && asked.slice(0, 4) === S.today.slice(0, 4);
  openDay(ok ? asked : S.today);
}
boot();
