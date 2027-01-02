// The port's side of the comparison with the reference rules (the practice match's C++ at feat/runs d69ce98d). A
// scripted round is a list of steps; after each the round's state is written as one line of text, and at the end its
// result, its tries, its record, what the reveal says and what the record then shows. The same steps were played
// through the C++ and its lines are kept in tests/fixtures/match-reference.json.gz; tests/daily-reference.test.mjs
// plays them through match.mjs again and compares.
import * as M from '../../public/assets/play/match.mjs';

const VOL = { calm: 0, normal: 1, fast: 2 }, TREND = { down: 0, flat: 1, up: 2 }, MARK = { held: 0, not: 1, unknown: 2 };
const b01 = (x) => (x ? 1 : 0);
const num = (x) => (x == null ? 0 : Number(x));
const last = (v) => (v.length ? v[v.length - 1] : 0);

// The fixture's charts are made up, so it holds nothing of the year's sets: whole ticks, moved by a small generator that
// only adds and multiplies whole numbers, so every machine makes the same candles from the same number.
export function rng(seed) {   // mulberry32
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return { next, below: (n) => Math.floor(next() * n), in: (a, b) => a + (b - a) * next(), chance: (p) => next() < p };
}
export function madeUp(seed, hist = 96, play = 84) {
  const r = rng(seed * 2654435761);
  let px = 20000 + r.below(60000), vol = 6 + r.below(40), drift = 0, left = 0;
  const bars = [];
  for (let i = 0; i < hist + play; i++) {
    if (left-- <= 0) {   // a new stretch: up, down or sideways, calmer or faster
      left = 6 + r.below(30);
      drift = (r.below(5) - 2) * Math.floor(vol / 5);
      vol = Math.min(90, Math.max(4, vol + r.below(25) - 12));
    }
    const o = Math.max(2000, px + (r.below(20) === 0 ? r.below(4 * vol + 1) - 2 * vol : 0));   // now and then a gap
    let c = o, h = o, l = o;
    for (let k = 0; k < 5; k++) {
      c = Math.max(2000, c + r.below(2 * vol + 1) - vol + drift);
      h = Math.max(h, c);
      l = Math.min(l, c);
    }
    h += r.below(Math.floor(vol / 2) + 1);
    l = Math.max(1000, l - r.below(Math.floor(vol / 2) + 1));
    px = c;
    bars.push([o / 100, h / 100, l / 100, c / 100]);
  }
  return { id: `m${seed}`, hist, bars, pauses: [6 + r.below(5), 20 + r.below(10), 46 + r.below(16)], pick: r.below(6) };
}

// One step. Returns what the round answered (true where a step has no answer).
export function apply(r, text) {
  const [op, ...a] = text.split(' ');
  switch (op) {
    case 'aim': return r.aim(a[0]);
    case 'unaim': r.unaim(); return true;
    case 'entry': return r.setEntry(Number(a[0]));
    case 'entry_alone': return r.setEntryAlone(Number(a[0]));
    case 'stop': return r.setStop(Number(a[0]));
    case 'target': return r.setTarget(Number(a[0]));
    case 'go': return r.go(a.slice(1));
    case 'run':   // candles, holding at every question
      for (let i = 0; i < Number(a[0]); i++) {
        if (r.stage === 'paused') r.goOn();
        if (r.stage !== 'playing') break;
        r.step();
      }
      return true;
    case 'step': r.step(); return true;
    case 'hold': r.goOn(); return true;
    case 'pause': return r.pauseHere();
    case 'add': return r.add();
    case 'out': return r.out();
    case 'why': return r.why(a[0]);
    case 'takeoff': return r.takeOff();
    case 'pass': return r.pass();
    case 'toend': r.toEnd(); return true;
    case 'leave': r.leave(); return true;
    case 'tick': r.tick(Number(a[0]), Number(a[1])); return true;
    case 'lines': {   // what the player marked, whole: a kind, two times in candles of the chart and two prices for each
      const v = a.slice(1).map(Number), lines = [];
      for (let i = 0; i < Number(a[0]); i++) lines.push({ kind: M.LINE_KINDS[v[5 * i]], t1: v[5 * i + 1], t2: v[5 * i + 2], p1: v[5 * i + 3], p2: v[5 * i + 4] });
      r.setLines(lines);
      return true;
    }
    default: throw new Error(`no such step: ${text}`);
  }
}

export const caseLine = (id, r) => `C ${id} ${VOL[r.stratum.vol]} ${TREND[r.stratum.trend]}`;
export function stateLine(r, ok) {
  const side = r.in || r.tries.length ? r.side_ : '-';   // as the reference has it: none while a first order waits
  return ['S', b01(ok), r.stage, r.played, b01(r.in), b01(r.waiting), side, num(r.stop), num(r.target), r.openRisk(), r.riskWithAdd(), r.typical(), r.oneR, r.pace(),
    r.moment, b01(r.canAim()), last(r.youLine), last(r.ghostLine), b01(r.ghostDone), r.planEntry, r.oneRAimed, r.lastPx, r.youLine.length].join(' ');
}
// After the last step. A finished round is added to `entries`.
export function endLines(r, entries) {
  const o = r.result;
  if (!o) return ['R none'];
  const sc = o.score, out = [];
  out.push(['R', b01(o.passed), b01(o.unfilled), b01(o.setupThere), o.youR, o.ghostR, o.judgedGhostR, b01(o.frozen), o.out, b01(o.outHolds), o.soundAdds, o.offAdds, o.held,
    o.firstR, b01(o.left), sc.plan, sc.risk, sc.manage, sc.exit, sc.process, sc.outcome, sc.score, ...sc.faults].join(' '));
  for (const t of r.tries) {
    out.push(['T', t.side, t.stopBars, t.bar, t.reads, t.peakRisk, t.firstR, t.allR, t.out, b01(t.outHolds), b01(t.widened), b01(t.doubled), b01(t.paid), b01(t.wrongSetup),
      t.named ?? 'unknown', t.inPx, t.outPx, t.stopPx, t.one, num(t.target),
      ...t.adds.map((a) => `${b01(a.working)}${b01(a.level)}${b01(a.ownStop)}${b01(a.inRisk)}${b01(a.room)}`)].join(' '));
  }
  const e = M.entryOf(r, entries.length + 1);
  entries.push(e);
  const m = M.ratingOf(entries);
  out.push(`E ${b01(M.rated(e))} ${e.youR} ${e.ghostR} ${e.firstR} ${e.score} ${e.process} ${e.held} ${e.reward ?? -1} | ${m.r} ${m.rd} ${m.rounds} | ${M.ratingText(m)}`);
  out.push(`W ${M.well(r)}`);
  out.push(`A ${M.wonAnyway(r)}`);
  // A reason with no fixed definition is not offered on the website: its wording is not compared.
  for (const s of M.reasonSaid(r)) out.push(M.SETUPS.includes(s.reason) ? `Q ${s.reason} ${MARK[s.mark]} ${s.fact}` : `Q ${s.reason} -`);
  const f = M.focus(entries);
  out.push(`F ${f.fault ?? '-'} ${f.times} ${f.of} | ${f.text} | ${f.why}`);
  const h = M.habits(entries);
  out.push(h ? `H ${h.takeR} ${h.hold} ${h.rounds}` : 'H none');
  return out;
}

// The website's sets are the same for everyone, so its focus never says where the next rounds come from.
const norm = (s) => s.replaceAll('−', '-').replace(/ Half of the next rounds come from .* markets, where you did it most\.$/, '');
// The same line: word for word, numbers to seven digits.
export function same(a, b) {
  const x = norm(a).split(' '), y = norm(b).split(' ');
  if (x.length !== y.length) return false;
  return x.every((v, i) => {
    if (v === y[i]) return true;
    if (v === '' || y[i] === '') return false;
    const p = Number(v), q = Number(y[i]);
    return Number.isFinite(p) && Number.isFinite(q) && Math.abs(p - q) <= 1e-7 + 1e-7 * Math.max(Math.abs(p), Math.abs(q));
  });
}
