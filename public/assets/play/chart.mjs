// chart.mjs — the chart of a round, on a canvas. It shows exactly the candles that have ended: the history, then one
// more for each candle played, and nothing to the right of now can be reached. It is looked at as in voldesk's
// practice match: the wheel or two fingers zoom, a drag on the empty chart moves it, two taps put it back, and it
// can be switched to the longer timeframes the round came with (a long candle is joined from the candles that have
// ended, so it never holds anything later). None of that reaches the round: no time passes by it and nothing is
// judged. A price axis runs down the right. The plan is one box: the entry, the stop (where the idea is wrong) and
// the target. A touch near a line picks that line up, one inside the box moves the whole plan. In a trade only the
// stop moves. The round itself (match.mjs) is read every frame; this file never changes it, it only reports what
// was dragged. `mini`: a chart beside the played one, that is looked at and not touched.
import { fmtPx, swings, typicalBar } from './engine.mjs';
import { calm } from './fx.mjs';
import { alpha } from './theme.mjs';
import * as I from './i18n.mjs';   // the chart has its own t's (a time, a try): the words are asked for as I.t()

const GUTTER = 9;      // empty candle slots between the newest candle and the axis
const GRAB = 26;       // px: a touch this near a line picks it up without moving it
const SNAP = 7;        // px: a dragged line within this of a level rests on it
const ZOOM = [0.1, 8]; // candles across against the usual, as in the practice match
const LEAST = 16;      // candles across when zoomed all the way in
const TAP = 320;       // ms between the two taps that put the view back
// The colours, from the skin that is on: setPalette() fills them in before anything is drawn.
const C = {};
export function setPalette(p) {
  Object.assign(C, {
    up: p.up, upHi: p.upHi, down: p.down, downHi: p.downHi, gold: p.hot, ink: p.ink, text: p.text, bg: p.bg,
    dim: alpha(p.text, 0.58), faint: alpha(p.text, 0.3), grid: p.grid, vol: p.vol, cyan: p.info,
  });
}
const MONO = '"JetBrains Mono", ui-monospace, Menlo, Consolas, monospace';   // prices
const SANS = '"Instrument Sans", system-ui, -apple-system, "Segoe UI", sans-serif';   // words
const sgn = (side) => (side === 'long' ? 1 : -1);

function niceStep(range, want) {
  const raw = range / want, p = 10 ** Math.floor(Math.log10(raw)), m = raw / p;
  return (m < 1.5 ? 1 : m < 3.5 ? 2.5 : m < 7.5 ? 5 : 10) * p;
}

export class Chart {
  // onDrag(which, px, done): a line was moved ('entry', 'stop' or 'target'). In a trade the stop is only asked for
  // when it is let go (done), so a stop dragged past and back is one move, not two. onHold(on): a line is held.
  // onInk(why): what is drawn, the tool in hand or the drawing taken hold of changed ('add', 'move', 'remove', 'undo',
  // 'clean'; 'drag' while one is moved, 'tool', 'select', 'full').
  constructor(canvas, { onDrag = () => {}, onHold = () => {}, onSnap = () => {}, onLook = () => {}, onInk = () => {}, mini = false } = {}) {
    this.cv = canvas;
    this.g = canvas.getContext('2d');
    this.onDrag = onDrag;
    this.onHold = onHold;
    this.onSnap = onSnap;
    this.onLook = onLook;   // the zoom or the place changed: (true when it is not the usual view)
    this.mini = mini;
    this.lens = null;       // the timeframe shown: the round's own, or one of round.wide
    this.look = { zoom: 1, back: 0 };   // candles across against the usual, and how far the right edge is before now
    this.cache = null;
    this.ptrs = new Map();
    this.pan = this.pinch = null;
    this.tapAt = 0;
    this.keep = [];         // [{ x, y, w, h }] of the canvas that buttons lie over: no word is written under them
    this.onInk = onInk;
    this.ink = [];          // what the player drew: { kind, t1, t2, p1, p2 } on the round's candles and prices
    this.undo = [];         // the drawings as they were before each change
    this.tool = null;       // 'level', 'trend' or 'box': the next touch on the chart draws one
    this.sketch = null;     // the one being drawn
    this.inkDrag = null;    // the one being moved
    this.sel = -1;          // the one taken hold of last
    this.most = 24;         // drawings a chart holds
    this.round = null;
    this.m = null;
    this.done = false;
    this.shown = 0;
    this.view = { start: 0, span: 1 };
    this.to = { start: 0, span: 1 };
    this.y = { lo: 0, hi: 1 };
    this.drag = null;
    this.preview = null;   // the stop of a trade while it is dragged
    this.cross = null;
    this.hintAt = 0;
    this.popAt = 0;
    this.snapped = null;
    this.last = 0;
    this.W = 0;
    this.H = 0;
    this.running = false;
    new ResizeObserver(() => this.resize()).observe(canvas);
    if (!mini) {
      canvas.addEventListener('pointerdown', (e) => this.down(e));
      canvas.addEventListener('pointermove', (e) => this.move(e));
      canvas.addEventListener('pointerup', (e) => this.up(e));
      canvas.addEventListener('pointercancel', (e) => this.up(e));
      canvas.addEventListener('pointerleave', () => {
        if (!this.drag) this.cross = null;
      });
      canvas.addEventListener('wheel', (e) => this.wheel(e), { passive: false });
    }
    this.resize();
  }

  // ---- what is shown

  setRound(round, m) {
    this.round = round;
    this.m = m;
    this.done = false;
    this.drag = this.cross = this.snapped = this.preview = this.pan = this.pinch = this.sketch = this.inkDrag = null;
    this.ptrs.clear();
    this.shown = m.at;
    this.lens = round.tf;
    this.look = { zoom: 1, back: 0 };
    this.cache = null;
    this.to = this.target();
    this.view = { ...this.to };
    this.y = this.fit();
    this.onLook(false);
    this.start();
  }
  // The timeframes this round can be looked at in: its own, then the longer ones it came with.
  lenses() {
    return this.round ? [this.round.tf, ...Object.keys(this.round.wide ?? {})] : [];
  }
  setLens(id) {
    if (!this.round || !this.lenses().includes(id)) return false;
    if (id === this.lens) return true;
    this.lens = id;
    this.look.zoom = 1;   // as many candles as fit; the place stays
    this.cache = null;
    this.clampLook();
    this.to = this.target();
    this.view = { ...this.to };   // the new chart's range at once
    this.y = this.fit();
    this.onLook(this.looked);
    return true;
  }
  get k() {   // how many of the round's own candles make one of the shown ones
    return this.lens === this.round.tf ? 1 : this.round.wide[this.lens].k;
  }
  // The candles of the shown timeframe. [a, b): the stretch of the round's own candles one covers, a below 0 for
  // those from before the round's first. A long candle is joined from what has ended; the last may still be forming.
  series() {
    const r = this.round, n = this.shown, id = this.lens;
    if (this.cache && this.cache.id === id && this.cache.n === n) return this.cache.list;
    const list = [];
    if (id === r.tf) {
      for (let i = 0; i < n; i++) {
        const b = r.bars[i];
        list.push({ a: i, b: i + 1, o: b[0], h: b[1], l: b[2], c: b[3], v: b[4] });
      }
    } else {
      const w = r.wide[id], k = w.k, zero = w.off - k, old = w.older.length;
      w.older.forEach((c, i) => list.push({ a: zero - (old - i) * k, b: zero - (old - i - 1) * k, o: c[0], h: c[1], l: c[2], c: c[3], v: c[4] }));
      for (let a = zero; a < n; a += k) {
        const head = a < 0 ? w.head : null;
        let o = head ? head[0] : null, h = head ? head[1] : -Infinity, l = head ? head[2] : Infinity, c = head ? head[3] : null, v = head ? head[4] : 0;
        for (let i = Math.max(0, a); i < Math.min(n, a + k); i++) {
          const b = r.bars[i];
          o ??= b[0];
          h = Math.max(h, b[1]);
          l = Math.min(l, b[2]);
          c = b[3];
          v += b[4];
        }
        list.push({ a, b: a + k, o, h, l, c, v });
      }
    }
    this.cache = { id, n, list };
    return list;
  }
  // The usual view: the newest candles with some room to their right, or the whole round once it is over.
  frame() {
    const r = this.round, k = this.k, first = this.series()[0]?.a ?? 0;
    const right = (this.done ? r.bars.length : this.shown) + (this.done ? 5 : GUTTER) * k;
    const usual = Math.min(this.done && k === 1 ? right : (r.hist + GUTTER) * k, right - first);
    return { first, right, usual, least: Math.min(LEAST * k, right - first) };
  }
  // Where the view is headed: the usual one, then the player's zoom and place.
  target() {
    const f = this.frame();
    if (!this.looked) return { start: f.right - f.usual, span: f.usual };
    const span = Math.min(Math.max(f.usual * this.look.zoom, f.least), f.right - f.first);
    return { start: f.right - this.look.back - span, span };
  }
  get looked() {
    return this.look.zoom !== 1 || this.look.back !== 0;
  }
  clampLook() {
    const f = this.frame(), z = Math.min(ZOOM[1], Math.max(ZOOM[0], this.look.zoom));
    const span = Math.min(Math.max(f.usual * z, f.least), f.right - f.first);
    this.look.zoom = Math.abs(span / f.usual - 1) < 0.02 ? 1 : span / f.usual;
    this.look.back = Math.max(0, Math.min(this.look.back, f.right - f.first - span));
    if (this.look.back < 0.01 * span) this.look.back = 0;
  }
  zoomTo(z) {
    this.look.zoom = z;
    this.clampLook();
    this.onLook(this.looked);
  }
  backTo(b) {
    this.look.back = b;
    this.clampLook();
    this.onLook(this.looked);
  }
  resetLook() {
    this.look = { zoom: 1, back: 0 };
    this.onLook(false);
  }
  hint() {   // a side was just aimed: the handles beat for a moment
    this.hintAt = performance.now();
  }
  // The round is over: the whole of it on one chart, with where it went in and out.
  finish() {
    this.done = true;
    this.drag = this.preview = this.pan = this.pinch = null;
    this.shown = this.round.bars.length;
    this.cache = null;
    this.resetLook();
    this.to = this.target();
  }

  // The lines that are on the chart now, from the round. null: none.
  plan() {
    const m = this.m;
    if (!m || this.done || m.stage === 'reveal') return null;
    if (m.aimed) return { live: 'aim', side: m.aimed, entry: m.planEntry, stop: m.stop, target: m.target, one: m.oneRAimed, waits: m.entryAt != null, from: m.at - 0.5 };
    if (m.waiting) return { live: 'wait', side: m.side, entry: m.waitingPx, stop: m.stop, target: m.target, one: m.oneR, waits: true, from: m.at - 0.5 };
    if (m.in) {
      const t = m.tries[m.tries.length - 1];
      return {
        live: 'trade', side: m.side, entry: m.entry, stop: this.preview ?? m.stop, target: m.target, one: m.oneR, first: m.firstStop,
        from: t.inAt - 0.5, keeps: ((this.preview ?? m.stop) - m.avg) * sgn(m.side) * m.qty,
      };
    }
    return null;
  }

  // ---- geometry

  resize() {
    const r = this.cv.getBoundingClientRect(), dpr = Math.min(3, globalThis.devicePixelRatio || 1);
    if (!r.width || !r.height) {
      this.W = 0;   // not on the page now: nothing is drawn
      return;
    }
    this.W = r.width;
    this.H = r.height;
    this.cv.width = Math.round(r.width * dpr);
    this.cv.height = Math.round(r.height * dpr);
    this.g.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.axisW = this.mini ? 56 : this.W < 520 ? 58 : 72;
    this.padT = this.mini ? 34 : 16;   // a chart beside has its timeframes written over its top
    this.timeH = 18;
    this.volH = this.mini ? 0 : Math.round(this.H * 0.12);
    this.plotL = 0;
    this.plotR = this.W - this.axisW;
    this.plotB = this.H - this.timeH - this.volH - 6;
    if (this.round) this.draw(performance.now());
  }
  get cw() {
    return (this.plotR - this.plotL) / this.view.span;
  }
  xAt(t) {   // t: a place along the round's own candles, candle i from i to i + 1
    return this.plotL + (t - this.view.start) * this.cw;
  }
  xOf(i) {   // the middle of the round's own candle i
    return this.xAt(i + 0.5);
  }
  yOf(p) {
    return this.padT + ((this.y.hi - p) / (this.y.hi - this.y.lo)) * (this.plotB - this.padT);
  }
  pxAt(y) {
    return this.y.hi - ((y - this.padT) / (this.plotB - this.padT)) * (this.y.hi - this.y.lo);
  }
  // The price range that holds what is on the chart: the candles in view, and the plan's lines.
  fit() {
    const a0 = this.to.start, a1 = a0 + this.to.span;
    let lo = Infinity, hi = -Infinity;
    for (const c of this.series()) {
      if (c.b <= a0 || c.a >= a1) continue;
      lo = Math.min(lo, c.l);
      hi = Math.max(hi, c.h);
    }
    if (lo === Infinity) lo = hi = this.round.bars[this.shown - 1][3];
    const p = this.plan();
    if (p) {
      // The plan's lines are in the range. Looked at somewhere else, only those that are near: the candles stay readable.
      const lo0 = lo, hi0 = hi, w = 0.7 * Math.max(hi - lo, hi * 1e-6);
      for (const px of [p.entry, p.stop, p.target]) {
        if (px == null || ((this.looked || this.mini) && (px < lo0 - w || px > hi0 + w))) continue;
        lo = Math.min(lo, px);
        hi = Math.max(hi, px);
      }
    }
    const pad = (hi - lo) * 0.09 || hi * 0.01;
    return { lo: lo - pad, hi: hi + pad };
  }

  // ---- the lines

  levels(which, p) {
    const s = sgn(p.side), past = this.m.ended(), bar = typicalBar(past), out = [];
    if (which === 'stop') {
      for (const lv of swings(past, p.side)) out.push({ px: lv - s * 0.1 * bar, why: p.side === 'long' ? 'behind a swing low' : 'behind a swing high' });
      if (p.live === 'trade') out.push({ px: p.entry, why: 'at your entry' });
    } else if (which === 'target') {
      for (const lv of swings(past, p.side === 'long' ? 'short' : 'long')) out.push({ px: lv, why: p.side === 'long' ? 'at a swing high' : 'at a swing low' });
      for (let k = 1; k <= 12; k++) out.push({ px: p.entry + s * k * 0.5 * p.one, why: `${(k * 0.5).toFixed(1)}R` });
    }
    return out;
  }
  place(which, px) {
    const p = this.plan();
    if (!p) return;
    let why = null;
    const y = this.yOf(px);
    let best = SNAP;
    for (const lv of this.levels(which, p)) {
      const d = Math.abs(this.yOf(lv.px) - y);
      if (d < best) {
        best = d;
        px = lv.px;
        why = lv.why;
      }
    }
    const key = why ? `${which}:${why}` : null;
    if (key && key !== this.snapped) this.onSnap(which, why);
    this.snapped = key;
    if (p.live === 'trade') {
      // Shown where it is held, and asked for once, when it is let go. Never on the wrong side of the price.
      const s = sgn(p.side), last = this.m.lastPx, least = 0.05 * typicalBar(this.m.ended());
      this.preview = (last - px) * s < least ? last - s * least : px;
    } else this.onDrag(which, px, false);
  }

  // ---- the pointer

  at(e) {
    const r = this.cv.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }
  // What of the plan a touch takes: [which, how far the touch is from it]. A line anywhere along it, the nearest
  // one; then the inside of the box, which moves the whole plan ('body').
  pick(pt, p) {
    if (pt.x >= this.plotR || pt.y > this.plotB + 12) return [null, 0];
    const lines = p.live === 'aim' ? [['stop', p.stop], ['target', p.target], ['entry', p.entry]] : p.live === 'trade' ? [['stop', p.stop]] : [];
    let which = null, off = 0, best = GRAB + 1;
    for (const [k, px] of lines) {
      if (px == null) continue;
      const d = pt.y - this.yOf(px);
      if (Math.abs(d) < best) best = Math.abs(d), (which = k), (off = d);
    }
    if (!which && p.live === 'aim' && pt.x >= this.boxLeft(p)) {
      const ya = this.yOf(p.stop), yb = this.yOf(p.target ?? p.entry);
      if (pt.y > Math.min(ya, yb) && pt.y < Math.max(ya, yb)) (which = 'body'), (off = pt.y - this.yOf(p.entry));
    }
    return [which, off];
  }
  boxLeft(p) {   // where the plan's box begins: at the candle the plan is from
    return Math.max(this.plotL, this.xOf(p.from));
  }
  down(e) {
    if (!this.round) return;
    const pt = this.at(e), p = this.plan();
    this.ptrs.set(e.pointerId, pt);
    if (this.ptrs.size === 2 && !this.drag && !this.inkDrag) {   // two fingers: the zoom is theirs
      const [a, b] = [...this.ptrs.values()];
      if (this.sketch && !this.sketch.second) this.inkDrop();
      this.pan = this.cross = null;
      this.pinch = { d: Math.max(24, Math.hypot(a.x - b.x, a.y - b.y)), zoom: this.look.zoom };
      e.preventDefault();
      return;
    }
    if (this.ptrs.size > 1) return;
    const onPlot = pt.x < this.plotR && pt.y <= this.plotB + 12;
    if (this.tool && onPlot) {
      this.inkDown(pt, e);
      e.preventDefault();
      return;
    }
    const [which, off] = p ? this.pick(pt, p) : [null, 0];
    // A drawing is taken when no line of the plan's is nearer.
    const hit = onPlot ? this.inkPick(pt, e.pointerType === 'mouse' ? 9 : 16) : null;
    if (hit && (!which || which === 'body' || hit[2] < Math.abs(off))) {
      this.inkDrag = { i: hit[0], part: hit[1], x: pt.x, y: pt.y, was: this.ink[hit[0]], moved: false, id: e.pointerId };
      this.cross = null;
      if (this.sel !== hit[0]) (this.sel = hit[0]), this.onInk('select');
      try {
        this.cv.setPointerCapture(e.pointerId);
      } catch {}
      e.preventDefault();
      return;
    }
    if (this.sel >= 0) (this.sel = -1), this.onInk('select');
    if (which) {
      this.drag = { which, off, id: e.pointerId, live: p.live };
      this.cross = null;
      this.hintAt = 0;
      try {
        this.cv.setPointerCapture(e.pointerId);
      } catch {}
      this.onHold(true, which);
      this.place(which, this.pxAt(pt.y - off));
      e.preventDefault();
    } else if (pt.x < this.plotR) {   // the empty chart: it moves with the hand
      this.pan = { x: pt.x, y: pt.y, back: this.look.back, moved: false, id: e.pointerId };
      try {
        this.cv.setPointerCapture(e.pointerId);
      } catch {}
      e.preventDefault();
    }
  }
  wheel(e) {
    if (!this.round) return;
    e.preventDefault();
    const side = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.shiftKey ? e.deltaY : 0;
    if (side) return this.backTo(this.look.back - side / this.cw);
    const notches = Math.max(-3, Math.min(3, -e.deltaY / (e.ctrlKey ? 25 : 100)));
    this.zoomTo(this.look.zoom * 0.88 ** notches);
  }
  move(e) {
    if (!this.round) return;
    const pt = this.at(e);
    if (this.ptrs.has(e.pointerId)) this.ptrs.set(e.pointerId, pt);
    if (this.pinch && this.ptrs.size >= 2) {
      const [a, b] = [...this.ptrs.values()];
      this.zoomTo((this.pinch.zoom * this.pinch.d) / Math.max(24, Math.hypot(a.x - b.x, a.y - b.y)));
      e.preventDefault();
      return;
    }
    if (this.sketch) {
      const k = this.sketch;
      if (k.id === e.pointerId || (k.second && e.pointerType === 'mouse')) {
        const at = this.inkPoint(pt);
        if (k.id === e.pointerId && Math.hypot(pt.x - k.x, pt.y - k.y) > 6) k.moved = true;
        if (k.kind === 'level') k.p1 = k.p2 = at.px;
        else (k.t2 = at.t), (k.p2 = at.px);
      }
      if (e.pointerType === 'mouse') this.cross = pt.x < this.plotR ? pt : null;
      e.preventDefault();
      return;
    }
    if (this.inkDrag) {
      const d = this.inkDrag, was = d.was;
      if (!d.moved && Math.hypot(pt.x - d.x, pt.y - d.y) > 4) {
        d.moved = true;
        this.undo.push(this.ink);
        this.onHold(true, 'ink');
      }
      if (d.moved) {
        const dt = Math.round(((pt.x - d.x) / this.cw) * 1000) / 1000, dp = this.pxAt(pt.y) - this.pxAt(d.y), at = this.inkPoint(pt);
        const now = was.kind === 'level' ? { ...was, p1: was.p1 + dp, p2: was.p1 + dp }
          : d.part === 'a' ? { ...was, t1: at.t, p1: at.px }
          : d.part === 'b' ? { ...was, t2: at.t, p2: at.px }
          : { ...was, t1: was.t1 + dt, t2: was.t2 + dt, p1: was.p1 + dp, p2: was.p2 + dp };
        this.ink = this.ink.map((x, i) => (i === d.i ? now : x));
        this.onInk('drag');
        this.cv.style.cursor = 'grabbing';
      }
      e.preventDefault();
      return;
    }
    if (this.pan) {
      if (Math.hypot(pt.x - this.pan.x, pt.y - this.pan.y) > 4) this.pan.moved = true;
      if (this.pan.moved) {
        this.backTo(this.pan.back + (pt.x - this.pan.x) / this.cw);
        this.cv.style.cursor = 'grabbing';
      }
      e.preventDefault();
      return;
    }
    if (this.drag) {
      this.place(this.drag.which, this.pxAt(Math.min(this.plotB, Math.max(this.padT, pt.y - this.drag.off))));
      e.preventDefault();
      return;
    }
    if (e.pointerType === 'mouse') this.cross = pt.x < this.plotR ? pt : null;
    const mouse = e.pointerType === 'mouse', p = this.plan(), [which, off] = p && mouse ? this.pick(pt, p) : [null, 0];
    const hit = mouse && !this.tool ? this.inkPick(pt, 9) : null, ink = hit && (!which || which === 'body' || hit[2] < Math.abs(off));
    this.cv.style.cursor = ink ? (hit[1] === 'body' ? 'move' : 'pointer') : which === 'body' ? 'move' : which ? 'ns-resize' : 'crosshair';
  }
  up(e) {
    this.ptrs.delete(e.pointerId);
    if (this.ptrs.size < 2) this.pinch = null;
    if (this.pan && this.pan.id === e.pointerId) {
      const still = !this.pan.moved, now = performance.now();
      this.pan = null;
      this.cv.style.cursor = 'crosshair';
      if (still && e.type === 'pointerup') {   // two taps on the empty chart: back to the usual view
        if (now - this.tapAt < TAP) this.resetLook(), (this.tapAt = 0);
        else this.tapAt = now;
      }
    }
    if (this.sketch && this.sketch.id === e.pointerId) {
      const k = this.sketch;
      k.id = null;
      if (e.type === 'pointercancel') this.inkDrop();
      else if (k.kind === 'level' || k.moved) this.inkCommit();
      else k.second = true;   // a tap: the next one is the other end
    }
    if (this.inkDrag && this.inkDrag.id === e.pointerId) {
      const d = this.inkDrag;
      this.inkDrag = null;
      this.cv.style.cursor = 'crosshair';
      if (d.moved) {
        const now = this.ink[d.i];
        if (this.thin(now)) (this.ink = this.undo.pop()), this.onInk('drag');   // squeezed to nothing: as it was
        else this.onInk('move');
        this.onHold(false, 'ink');
      }
    }
    if (this.drag) {
      const d = this.drag, px = this.preview;
      this.drag = null;
      this.snapped = null;
      this.preview = null;
      if (d.live === 'trade' && px != null) this.onDrag('stop', px, true);
      this.onHold(false, d.which);
    }
    if (e.pointerType !== 'mouse') this.cross = null;
  }

  // ---- what the player draws: a level, a trend line, a box. They sit at a candle and a price of the chart, so they
  // stay put when it is zoomed, moved or shown in another timeframe.

  tAt(x) {
    return this.view.start + (x - this.plotL) / this.cw;
  }
  // Takes a tool in hand, or puts it down.
  arm(kind) {
    if (this.sketch) this.inkDrop();
    if (kind && kind !== this.tool && this.ink.length >= this.most) return this.onInk('full');
    this.tool = kind && kind !== this.tool ? kind : null;
    this.sel = -1;
    this.onInk('tool');
  }
  // Where a point of a drawing goes: under the pointer, or on the high, low, close or open of the candle there when
  // one of them is near (then in the middle of that candle).
  inkPoint(pt) {
    let t = this.tAt(pt.x), px = this.pxAt(Math.min(this.plotB, Math.max(this.padT, pt.y))), best = SNAP;
    for (const c of this.series()) {
      if (t < c.a || t >= c.b) continue;
      for (const v of [c.h, c.l, c.c, c.o]) {
        const d = Math.abs(this.yOf(v) - pt.y);
        if (d < best) (best = d), (px = v), (t = (c.a + c.b) / 2);
      }
    }
    return { t: Math.round(t * 1000) / 1000, px };
  }
  inkDown(pt, e) {
    const at = this.inkPoint(pt), k = this.sketch;
    if (k && k.second) {   // the other end of one set by two taps
      (k.t2 = at.t), (k.p2 = at.px);
      return this.inkCommit();
    }
    this.sketch = { kind: this.tool, t1: at.t, t2: at.t, p1: at.px, p2: at.px, id: e.pointerId, x: pt.x, y: pt.y, moved: false, second: false };
    this.onHold(true, 'ink');
    try {
      this.cv.setPointerCapture(e.pointerId);
    } catch {}
  }
  inkDrop() {   // the one being drawn, given up
    if (!this.sketch) return;
    this.sketch = null;
    this.onHold(false, 'ink');
  }
  thin(d) {   // nothing to see or to reach
    return d.kind === 'trend' ? d.t1 === d.t2 : d.kind === 'box' ? d.t1 === d.t2 || d.p1 === d.p2 : false;
  }
  inkCommit() {
    const k = this.sketch, d = { kind: k.kind, t1: k.t1, t2: k.t2, p1: k.p1, p2: k.p2 };
    this.inkDrop();
    this.tool = null;
    if (this.thin(d)) return this.onInk('tool');
    this.inkSet([...this.ink, d], 'add');
  }
  inkSet(list, why) {
    this.undo.push(this.ink);
    if (this.undo.length > 60) this.undo.shift();
    this.ink = list;
    this.sel = -1;
    this.onInk(why);
  }
  inkUndo() {
    if (this.sketch) return this.inkDrop(), this.onInk('tool'), true;
    if (!this.undo.length) return false;
    this.ink = this.undo.pop();
    this.sel = -1;
    this.onInk('undo');
    return true;
  }
  inkClean() {
    if (this.sketch) this.inkDrop();
    if (!this.ink.length) return false;
    this.inkSet([], 'clean');
    return true;
  }
  inkRemove() {   // the one taken hold of
    if (this.sel < 0 || !this.ink[this.sel]) return false;
    this.inkSet(this.ink.filter((_, i) => i !== this.sel), 'remove');
    return true;
  }
  // A round's drawings, put on as they were: nothing to take back.
  inkReset(list = []) {
    this.ink = list;
    this.undo = [];
    this.tool = this.sketch = this.inkDrag = null;
    this.sel = -1;
  }
  // The drawing a touch takes: [which, 'a' or 'b' for an end, 'body' for all of it, how far the touch is from it].
  inkPick(pt, near) {
    if (this.mini || !this.ink.length) return null;
    const order = this.ink.map((_, i) => this.ink.length - 1 - i);
    if (this.sel >= 0) order.unshift(this.sel);
    for (const i of order) {
      const d = this.ink[i];
      if (!d) continue;
      const x1 = this.xAt(d.t1), x2 = this.xAt(d.t2), y1 = this.yOf(d.p1), y2 = this.yOf(d.p2);
      if (d.kind === 'level') {
        if (Math.abs(pt.y - y1) <= near) return [i, 'body', Math.abs(pt.y - y1)];
        continue;
      }
      const a = Math.hypot(pt.x - x1, pt.y - y1), b = Math.hypot(pt.x - x2, pt.y - y2);
      if (Math.min(a, b) <= near + 3) return [i, a <= b ? 'a' : 'b', Math.min(a, b)];
      if (d.kind === 'trend') {
        const len = Math.hypot(x2 - x1, y2 - y1) || 1, u = Math.min(1, Math.max(0, ((pt.x - x1) * (x2 - x1) + (pt.y - y1) * (y2 - y1)) / (len * len)));
        const off = Math.hypot(pt.x - (x1 + u * (x2 - x1)), pt.y - (y1 + u * (y2 - y1)));
        if (off <= near) return [i, 'body', off];
      } else {   // a box is taken by its edge: the chart inside it still moves with the hand
        const l = Math.min(x1, x2), r = Math.max(x1, x2), t = Math.min(y1, y2), bt = Math.max(y1, y2);
        const out = pt.x < l - near || pt.x > r + near || pt.y < t - near || pt.y > bt + near;
        const deep = pt.x > l + near && pt.x < r - near && pt.y > t + near && pt.y < bt - near;
        if (!out && !deep) return [i, 'body', Math.min(Math.abs(pt.x - l), Math.abs(pt.x - r), Math.abs(pt.y - t), Math.abs(pt.y - bt))];
      }
    }
    return null;
  }
  // Drawn as the round takes them: a level across the chart; a trend line and then, fainter, on along its slope; a box
  // and then, fainter, its prices on to the right.
  inkDraw(g) {
    const list = this.sketch ? [...this.ink, this.sketch] : this.ink;
    if (!list.length) return;
    g.save();
    g.beginPath();
    g.rect(this.plotL, this.padT - 8, this.plotR - this.plotL, this.plotB - this.padT + 16);
    g.clip();
    list.forEach((d, i) => {
      const on = d === this.sketch || i === this.sel, ink = on ? C.text : alpha(C.text, 0.7), soft = alpha(C.text, on ? 0.45 : 0.32);
      const x1 = this.xAt(d.t1), x2 = this.xAt(d.t2), y1 = this.yOf(d.p1), y2 = this.yOf(d.p2);
      g.lineWidth = on && !this.mini ? 2 : 1.5;
      g.strokeStyle = ink;
      g.setLineDash([]);
      g.beginPath();
      if (d.kind === 'level') {
        const y = Math.round(y1) + 0.5;
        g.moveTo(this.plotL, y);
        g.lineTo(this.plotR, y);
        g.stroke();
        if (y > this.padT - 8 && y < this.plotB + 8) this.tag(g, y, fmtPx(d.p1), alpha(C.text, 0.86), C.bg);
      } else if (d.kind === 'trend') {
        g.moveTo(x1, y1);
        g.lineTo(x2, y2);
        g.stroke();
        if (x1 !== x2) {   // on along its slope, as far as the chart goes
          const [xa, ya] = x2 >= x1 ? [x2, y2] : [x1, y1], k = (y2 - y1) / (x2 - x1);
          g.strokeStyle = soft;
          g.setLineDash([5, 5]);
          g.beginPath();
          g.moveTo(xa, ya);
          g.lineTo(this.plotR, ya + k * (this.plotR - xa));
          g.stroke();
        }
      } else {
        const l = Math.min(x1, x2), r = Math.max(x1, x2), t = Math.min(y1, y2), b = Math.max(y1, y2);
        g.fillStyle = alpha(C.text, on ? 0.1 : 0.06);
        g.fillRect(l, t, r - l, b - t);
        g.strokeRect(l, t, r - l, b - t);
        if (r < this.plotR) {
          g.fillStyle = alpha(C.text, 0.03);
          g.fillRect(r, t, this.plotR - r, b - t);
          g.strokeStyle = soft;
          g.setLineDash([5, 5]);
          g.beginPath();
          g.moveTo(r, t);
          g.lineTo(this.plotR, t);
          g.moveTo(r, b);
          g.lineTo(this.plotR, b);
          g.stroke();
        }
      }
      g.setLineDash([]);
      if (on && !this.mini && d.kind !== 'level') {   // its ends, to take hold of
        for (const [x, y] of [[x1, y1], [x2, y2]]) {
          g.fillStyle = C.bg;
          g.strokeStyle = C.text;
          g.lineWidth = 2;
          g.beginPath();
          g.arc(x, y, 5, 0, Math.PI * 2);
          g.fill();
          g.stroke();
        }
      }
    });
    g.lineWidth = 1;
    g.restore();
  }

  // ---- drawing

  start() {
    if (this.running) return;
    this.running = true;
    const loop = (now) => {
      if (!this.running) return;
      this.draw(now);
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }
  stop() {
    this.running = false;
  }

  draw(now) {
    const g = this.g, r = this.round, m = this.m;
    if (!r || !this.W) return;
    const dt = Math.min(0.1, (now - this.last) / 1000 || 0.016);
    this.last = now;
    if (!this.done) {
      if (m.at > this.shown) this.popAt = now;
      this.shown = m.at;
    }
    if (this.looked) this.clampLook();
    this.to = this.target();
    const k = calm() || this.pan || this.pinch ? 1 : 1 - Math.exp(-dt * 11);   // under the hand it does not lag
    this.view.start += (this.to.start - this.view.start) * k;
    this.view.span += (this.to.span - this.view.span) * k;
    if (!this.drag) {
      const f = this.fit();
      this.y.lo += (f.lo - this.y.lo) * k;
      this.y.hi += (f.hi - this.y.hi) * k;
    }
    g.clearRect(0, 0, this.W, this.H);
    this.tags = [];
    this.labels = [];
    const p = this.plan();
    this.grid(g);
    if (!this.mini) this.volume(g);
    if (p && !this.mini) this.zones(g, p);
    this.candles(g, r, now);
    this.inkDraw(g);
    if (this.done && !this.mini) this.paths(g);
    if (p) this.mini ? this.levelsOnly(g, p) : this.lines(g, now, p);
    if (!this.mini) this.marks(g);
    if (!this.done) this.lastPrice(g, r, now, p);
    if (this.cross && !this.drag && !this.pan && !this.inkDrag && (!this.done || this.tool)) this.crosshair(g);
    this.axis(g);
  }

  grid(g) {
    const step = niceStep(this.y.hi - this.y.lo, Math.max(3, Math.round((this.plotB - this.padT) / 56)));
    g.font = `500 11px ${MONO}`;
    g.textBaseline = 'middle';
    g.textAlign = 'left';
    for (let p = Math.ceil(this.y.lo / step) * step; p < this.y.hi; p += step) {
      const y = Math.round(this.yOf(p)) + 0.5;
      if (y < this.padT + 6 || y > this.plotB - 4) continue;
      g.strokeStyle = C.grid;
      g.setLineDash([2, 5]);
      g.beginPath();
      g.moveTo(this.plotL, y);
      g.lineTo(this.plotR, y);
      g.stroke();
      g.setLineDash([]);
      this.labels.push({ y, text: fmtPx(p) });
    }
    // The axis strip, and along the bottom how many candles back a place is: the chart has no dates.
    g.strokeStyle = alpha(C.text, 0.12);
    g.beginPath();
    g.moveTo(this.plotR + 0.5, 0);
    g.lineTo(this.plotR + 0.5, this.H);
    g.stroke();
    g.textAlign = 'center';
    g.fillStyle = C.faint;
    g.font = `500 10px ${MONO}`;
    // Counted in candles of the shown timeframe, from the newest one (from where the round began, once it is over).
    const list = this.series(), ref = (this.done ? this.round.hist : this.shown) - 1;
    let at = list.length - 1;
    while (at > 0 && list[at].a > ref) at--;
    const wide = this.k * this.cw, each = [1, 2, 3, 4, 6, 12, 24, 48].find((n) => n * wide >= (this.mini ? 44 : 52)) ?? 96;
    for (let j = 0; j < list.length; j++) {
      if ((j - at) % each !== 0) continue;
      const x = this.xAt((list[j].a + list[j].b) / 2);
      if (x < 16 || x > this.plotR - 14) continue;
      g.fillText(j === at ? I.t(this.done ? 'start' : 'now') : j < at ? `−${at - j}` : `+${j - at}`, x, this.H - this.timeH / 2);
    }
  }

  volume(g) {
    const a0 = this.view.start, a1 = a0 + this.view.span, base = this.H - this.timeH - 2, w = Math.max(1, this.k * this.cw * 0.62);
    const seen = this.series().filter((c) => c.b > a0 && c.a < a1);
    const top = seen.reduce((t, c) => Math.max(t, c.v), 0);
    if (!(top > 0)) return;
    g.fillStyle = C.vol;
    for (const c of seen) {
      const h = Math.max(1, (c.v / top) * this.volH), x = this.xAt((c.a + c.b) / 2);
      if (x > this.plotR) continue;
      g.fillRect(x - w / 2, base - h, Math.min(w, this.plotR - x + w / 2), h);
    }
  }

  zones(g, p) {
    const x0 = Math.max(this.plotL, this.xOf(p.from)), x1 = this.plotR;
    const ye = this.yOf(p.entry), ys = this.yOf(p.stop);
    const band = (ya, yb, color) => {
      const top = Math.min(ya, yb), h = Math.abs(ya - yb), grad = g.createLinearGradient(0, ya, 0, yb);
      grad.addColorStop(0, alpha(color, 0.05));
      grad.addColorStop(1, alpha(color, 0.22));
      g.fillStyle = grad;
      g.fillRect(x0, top, x1 - x0, h);
    };
    g.save();
    g.beginPath();
    g.rect(this.plotL, this.padT - 8, this.plotR - this.plotL, this.plotB - this.padT + 16);
    g.clip();
    if (p.target != null) band(ye, this.yOf(p.target), C.up);
    // What the stop gives back: red while it costs, green once it is past the entry.
    const costs = (p.stop - p.entry) * sgn(p.side) < 0;
    band(ye, ys, costs ? C.down : C.up);
    if (costs) {   // stripes over the risk: it is what is paid for the idea
      g.strokeStyle = alpha(C.down, 0.16);
      g.lineWidth = 1;
      g.beginPath();
      const top = Math.min(ye, ys), h = Math.abs(ye - ys);
      g.save();
      g.rect(x0, top, x1 - x0, h);
      g.clip();
      for (let x = x0 - h; x < x1; x += 9) {
        g.moveTo(x, top + h);
        g.lineTo(x + h, top);
      }
      g.stroke();
      g.restore();
    }
    g.restore();
  }

  candles(g, r, now) {
    const list = this.series(), cw = this.k * this.cw, w = Math.max(1, Math.min(this.mini ? 12 : 18, cw * 0.7));
    const wick = cw >= 5 ? 1.5 : 1, rad = Math.min(w / 2, 3.5);
    const pop = calm() ? 1 : Math.min(1, (now - this.popAt) / 110);
    g.save();
    g.beginPath();
    g.rect(this.plotL, 0, this.plotR - this.plotL, this.H);   // nothing of a candle on the price axis
    g.clip();
    for (let i = 0; i < list.length; i++) {
      const b = list[i], x = this.xAt((b.a + b.b) / 2);
      if (x < -w || x > this.plotR + w) continue;
      const up = b.c >= b.o, newest = i === list.length - 1 && !this.done && !this.mini && this.shown > r.hist;
      const yo = this.yOf(b.o), yc = this.yOf(b.c), yh = this.yOf(b.h), yl = this.yOf(b.l);
      const top = Math.min(yo, yc), h = Math.max(1.5, Math.abs(yc - yo));
      g.save();
      if (newest) {
        g.globalAlpha = 0.35 + 0.65 * pop;
        g.shadowColor = up ? C.up : C.down;
        g.shadowBlur = 16;
      }
      g.fillStyle = up ? C.up : C.down;
      g.fillRect(x - wick / 2, yh, wick, yl - yh);
      if (w >= 3) {
        g.beginPath();
        g.roundRect(x - w / 2, top, w, h, Math.min(rad, h / 2));
        g.fill();
        if (w >= 6 && h >= 5) {  // the shine down one side: the candles are not flat
          g.shadowBlur = 0;
          g.fillStyle = up ? C.upHi : C.downHi;
          g.globalAlpha *= 0.55;
          g.fillRect(x - w / 2 + 1.5, top + 2, Math.max(1, w * 0.22), h - 4);
        }
      } else g.fillRect(x - w / 2, top, w, h);
      g.restore();
    }
    g.restore();
    // Where the history ends and the round begins.
    if (this.shown > r.hist) {
      const x = Math.round(this.xAt(r.hist)) + 0.5;
      if (x > this.plotL && x < this.plotR) {
        g.strokeStyle = alpha(C.gold, 0.5);
        g.setLineDash([3, 4]);
        g.beginPath();
        g.moveTo(x, this.padT - 6);
        g.lineTo(x, this.H - this.timeH);
        g.stroke();
        g.setLineDash([]);
      }
    }
  }

  // A price tag on the axis. They are drawn together at the end, so that none covers another.
  tag(g, y, text, bg, fg = C.ink) {
    this.tags.push({ y, text, bg, fg });
  }
  axis(g) {
    const h = 20, x = this.plotR + 3, w = this.axisW - 6, top = h / 2 + 1, bottom = this.H - this.timeH - h / 2;
    const t = this.tags.sort((a, b) => a.y - b.y);
    for (const a of t) a.y = Math.min(bottom, Math.max(top, a.y));
    for (let i = 1; i < t.length; i++) t[i].y = Math.max(t[i].y, t[i - 1].y + h + 2);
    for (let i = t.length - 1; i >= 0; i--) {
      t[i].y = Math.min(t[i].y, i === t.length - 1 ? bottom : t[i + 1].y - h - 2);
    }
    g.textBaseline = 'middle';
    g.font = `500 11px ${MONO}`;
    g.textAlign = 'left';
    g.fillStyle = C.dim;
    for (const l of this.labels) {
      if (!t.some((a) => Math.abs(a.y - l.y) < h)) g.fillText(l.text, this.plotR + 9, l.y);
    }
    g.font = `700 11px ${MONO}`;
    g.textAlign = 'center';
    for (const a of t) {
      g.fillStyle = a.bg;
      g.beginPath();
      g.roundRect(x, a.y - h / 2, w, h, 6);
      g.fill();
      g.fillStyle = a.fg;
      g.fillText(a.text, x + w / 2, a.y + 0.5);
    }
  }
  pill(g, x, y, text, bg, fg = C.ink) {
    g.font = `700 12px ${SANS}`;
    const w = g.measureText(text).width + 16, h = 20;
    y = Math.min(this.plotB + 8, Math.max(this.padT + 2, y));
    let moved = false;
    for (const k of this.keep) {
      if (x < k.x + k.w + 6 && x + w > k.x && y + h / 2 > k.y && y - h / 2 < k.y + k.h) (x = k.x + k.w + 8), (moved = true);
    }
    // No room left beside the buttons, clear of the handles: the line and its price on the axis say it without the word.
    if (moved && x + w > this.plotR - 76) return 0;
    x = Math.max(this.plotL + 4, Math.min(x, this.plotR - w - 4));
    g.fillStyle = bg;
    g.beginPath();
    g.roundRect(x, y - h / 2, w, h, 10);
    g.fill();
    g.fillStyle = fg;
    g.textAlign = 'left';
    g.textBaseline = 'middle';
    g.fillText(text, x + 8, y + 0.5);
    return w;
  }

  // On a chart beside: the plan's three lines and their prices, nothing to take hold of.
  levelsOnly(g, p) {
    for (const [px, color, dash] of [[p.entry, alpha(C.gold, 0.8), [5, 4]], [p.stop, C.down, []], [p.target, C.up, []]]) {
      if (px == null) continue;
      const y = Math.round(this.yOf(px)) + 0.5;
      if (y < this.padT - 6 || y > this.plotB + 6) continue;
      g.strokeStyle = color;
      g.setLineDash(dash);
      g.beginPath();
      g.moveTo(this.plotL, y);
      g.lineTo(this.plotR, y);
      g.stroke();
      g.setLineDash([]);
      this.tag(g, y, fmtPx(px), color === C.down ? C.down : color === C.up ? C.up : C.gold);
    }
  }

  lines(g, now, p) {
    const s = sgn(p.side), wide = this.plotR - this.plotL > 420;
    const line = (px, color, width, dash) => {
      const y = Math.round(this.yOf(px)) + 0.5;
      g.strokeStyle = color;
      g.lineWidth = width;
      g.setLineDash(dash);
      g.beginPath();
      g.moveTo(this.plotL, y);
      g.lineTo(this.plotR, y);
      g.stroke();
      g.setLineDash([]);
      g.lineWidth = 1;
      return y;
    };
    const note = (y, text, color) => {   // a quiet label for a line that is only a mark
      g.font = `600 12px ${SANS}`;
      g.fillStyle = color;
      g.textAlign = 'right';
      g.textBaseline = 'bottom';
      g.fillText(text, this.plotR - 44, y - 3);   // clear of the handles
    };
    const handle = (y, color, held, small) => {
      const x = this.plotR - (small ? 58 : 22), beat = this.hintAt && now - this.hintAt < 2600 && !calm() ? Math.sin((now - this.hintAt) / 130) * 2.5 : 0;
      const rad = (held ? 16 : small ? 11 : 13) + beat;
      g.save();
      g.shadowColor = color;
      g.shadowBlur = held ? 16 : 0;   // lit only while it is held
      g.fillStyle = color;
      g.beginPath();
      g.arc(x, y, rad, 0, 6.3);
      g.fill();
      g.restore();
      g.strokeStyle = C.ink;
      g.lineWidth = 2;
      g.beginPath();
      g.arc(x, y, rad, 0, 6.3);
      g.stroke();
      g.fillStyle = C.ink;
      const a = small ? 0.8 : 1;
      g.beginPath();
      g.moveTo(x, y - 8 * a);
      g.lineTo(x + 5 * a, y - 2.5 * a);
      g.lineTo(x - 5 * a, y - 2.5 * a);
      g.closePath();
      g.moveTo(x, y + 8 * a);
      g.lineTo(x + 5 * a, y + 2.5 * a);
      g.lineTo(x - 5 * a, y + 2.5 * a);
      g.closePath();
      g.fill();
      g.lineWidth = 1;
    };
    const held = (k) => this.drag?.which === k || this.drag?.which === 'body';
    // The marks first: the +1R line, and the stop the trade began with once it has been moved.
    const r = (px) => ((px - p.entry) * s) / p.one;
    if (p.one > 0 && (p.target == null || Math.abs(r(p.target) - 1) > 0.2)) note(line(p.entry + s * p.one, alpha(C.up, 0.4), 1, [2, 5]), '+1R', alpha(C.up, 0.8));
    if (p.first != null && Math.abs(p.first - p.stop) > 1e-9) note(line(p.first, alpha(C.down, 0.45), 1, [2, 5]), I.t('First stop'), alpha(C.down, 0.85));

    const ye = line(p.entry, alpha(C.gold, 0.8), p.live === 'trade' ? 1 : 1.5, [5, 4]);
    const ys = line(p.stop, C.down, 2, []);
    const yt = p.target != null ? line(p.target, C.up, 2, []) : null;
    const entry = p.live === 'trade' ? I.t('In') : p.waits ? I.t('Waits here') : I.t('In here');
    this.pill(g, this.plotL + 8, ye, wide || p.live !== 'trade' ? entry : I.t('In'), C.gold);
    let stop;
    if (p.live === 'trade') stop = p.keeps >= 0.005 ? I.t('Stop keeps +{r}R', { r: p.keeps.toFixed(2) }) : p.keeps > -0.005 ? I.t('Stop at your entry') : I.t('Stop costs {r}R', { r: Math.abs(p.keeps).toFixed(2) });
    else {
      const cost = Math.abs(p.entry - p.stop) / p.one;
      stop = I.t('Wrong here: costs {r}', { r: cost < 0.995 ? `${cost.toFixed(2)}R` : '1R' });
    }
    this.pill(g, this.plotL + 8, ys, stop, p.live === 'trade' && p.keeps >= 0.005 ? C.up : C.down);
    if (yt != null) this.pill(g, this.plotL + 8, yt, I.t('Target +{r}R', { r: r(p.target).toFixed(Math.abs(r(p.target)) >= 10 ? 0 : 1) }), C.up);
    if (p.live === 'aim') {
      handle(ye, C.gold, held('entry'), true);
      handle(ys, C.down, held('stop'));
      if (yt != null) handle(yt, C.up, held('target'));
    } else if (p.live === 'trade') handle(ys, C.down, held('stop'));
    this.tag(g, ye, fmtPx(p.entry), C.gold);
    this.tag(g, ys, fmtPx(p.stop), C.down);
    if (yt != null) this.tag(g, yt, fmtPx(p.target), C.up);
  }

  lastPrice(g, r, now, p) {
    const list = this.series(), c = list[list.length - 1];
    const px = r.bars[this.shown - 1][3], y = Math.round(this.yOf(px)) + 0.5, x = this.xAt((c.a + c.b) / 2);
    if (this.mini) {
      if (!p) this.tag(g, y, fmtPx(px), C.gold);
      if (x < this.plotR) {
        g.fillStyle = C.gold;
        g.beginPath();
        g.arc(x, y, 3, 0, 6.3);
        g.fill();
      }
      return;
    }
    if (!p || p.waits || p.live === 'trade') {
      if (!p) {
        g.strokeStyle = alpha(C.gold, 0.45);
        g.setLineDash([2, 4]);
        g.beginPath();
        g.moveTo(x, y);
        g.lineTo(this.plotR, y);
        g.stroke();
        g.setLineDash([]);
      }
      this.tag(g, y, fmtPx(px), p ? C.text : C.gold, p ? C.bg : C.ink);
    }
    if (x > this.plotR + 6 || x < this.plotL - 6) return;   // looked at somewhere else: the newest candle is not on the chart
    // The comet: where price is now.
    const beat = calm() ? 0 : (now / 900) % 1;
    g.save();
    g.strokeStyle = alpha(C.gold, 0.7 * (1 - beat));
    g.lineWidth = 2;
    g.beginPath();
    g.arc(x, y, 5 + beat * 12, 0, 6.3);
    g.stroke();
    g.shadowColor = C.gold;
    g.shadowBlur = 14;
    g.fillStyle = C.gold;
    g.beginPath();
    g.arc(x, y, 4.5, 0, 6.3);
    g.fill();
    g.restore();
  }

  // Where the player went in, added and got out, and where the ghost got out: each on the candle it happened on.
  marks(g) {
    const m = this.m;
    const tri = (x, y, side, size, fill) => {
      const d = side === 'long' ? -1 : 1;   // a long points up
      g.beginPath();
      g.moveTo(x, y + d * size);
      g.lineTo(x + size * 0.9, y - d * size * 0.7);
      g.lineTo(x - size * 0.9, y - d * size * 0.7);
      g.closePath();
      g.fillStyle = fill;
      g.fill();
      g.strokeStyle = C.ink;
      g.lineWidth = 1.5;
      g.stroke();
      g.lineWidth = 1;
    };
    const ring = (x, y, fill) => {
      g.save();
      g.fillStyle = fill;
      g.beginPath();
      g.arc(x, y, 6, 0, 6.3);
      g.fill();
      g.restore();
      g.strokeStyle = C.ink;
      g.lineWidth = 2;
      g.beginPath();
      g.arc(x, y, 6, 0, 6.3);
      g.stroke();
      g.lineWidth = 1;
    };
    // A name beside a mark at the reveal, moved clear of a name that is already there.
    const placed = [];
    const name = (x, y, dy, text, color) => {
      g.font = `700 12px ${SANS}`;
      const w = g.measureText(text).width + 16, px = Math.max(this.plotL + 4, Math.min(x + 10, this.plotR - w - 4));
      const hits = (py) => placed.some((b) => px < b.x + b.w + 4 && b.x < px + w + 4 && Math.abs(py - b.y) < 24);
      const py = [y + dy, y - dy, y + 2.6 * dy, y - 2.6 * dy].find((v) => !hits(v)) ?? y + dy;
      placed.push({ x: px, y: py, w });
      this.pill(g, px, py, text, color);
    };
    for (const k of m.marks) {
      const x = this.xOf(k.at - 1), y = this.yOf(k.px);
      if (x < this.plotL - 12 || x > this.plotR + 12) continue;
      if (k.kind === 'in') tri(x, y, k.side, 9, C.gold);
      else if (k.kind === 'add') tri(x, y, k.side, 6.5, C.text);
      else if (k.kind === 'ghost_out') {
        ring(x, y, C.cyan);
        if (this.done) name(x, y, -16, I.t('Ghost out'), C.cyan);
      } else {
        const tried = m.tries.find((v) => v.outAt === k.at), color = !tried || Math.abs(tried.allR) < 0.005 ? C.gold : tried.allR > 0 ? C.up : C.down;
        ring(x, y, color);
        if (this.done) name(x, y, 16, I.t('You out'), color);
      }
    }
  }
  // At the reveal: each try as a line from where it went in to where it got out, and the ghost's beside the first.
  paths(g) {
    const m = this.m, seg = (a, pa, b, pb, color, dash) => {
      g.strokeStyle = color;
      g.lineWidth = 2;
      g.setLineDash(dash);
      g.beginPath();
      g.moveTo(this.xOf(a - 1), this.yOf(pa));
      g.lineTo(this.xOf(b - 1), this.yOf(pb));
      g.stroke();
      g.setLineDash([]);
      g.lineWidth = 1;
    };
    const first = m.tries[0];
    if (first) {
      const out = m.marks.find((k) => k.kind === 'ghost_out'), bars = this.round.bars;
      seg(first.inAt, first.inPx, out ? out.at : bars.length, out ? out.px : bars[bars.length - 1][3], alpha(C.cyan, 0.8), [3, 4]);
      if (!out) this.pill(g, this.xOf(bars.length - 1) - 40, this.yOf(bars[bars.length - 1][3]) - 18, 'Ghost', C.cyan);
    }
    for (const t of m.tries) seg(t.inAt, t.inPx, t.outAt, t.outPx, Math.abs(t.allR) < 0.005 ? C.gold : t.allR > 0 ? C.up : C.down, []);
  }

  crosshair(g) {
    const { x, y } = this.cross;
    if (y < this.padT || y > this.plotB) return;
    g.strokeStyle = alpha(C.text, 0.35);
    g.setLineDash([4, 4]);
    g.beginPath();
    g.moveTo(this.plotL, Math.round(y) + 0.5);
    g.lineTo(this.plotR, Math.round(y) + 0.5);
    g.moveTo(Math.round(x) + 0.5, this.padT);
    g.lineTo(Math.round(x) + 0.5, this.H - this.timeH);
    g.stroke();
    g.setLineDash([]);
    this.tag(g, y, fmtPx(this.pxAt(y)), C.text, C.bg);
  }
}
