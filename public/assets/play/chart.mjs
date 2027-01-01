// chart.mjs — the chart of a round, on a canvas. It shows exactly the candles that have ended: the history, then one
// more for each candle played. It cannot be scrolled or zoomed: what is on it is the whole information set, the same
// for every player. A price axis runs down the right. The plan is three lines with a tag and a handle: the entry, the
// stop (where the idea is wrong) and the target. While a side is aimed the whole chart is their drag surface: a touch
// near a line picks it up, one on the losing side of the entry moves the stop, one on the winning side the target. In
// a trade only the stop moves, and only when it is picked up. The round itself (match.mjs) is read every frame; this
// file never changes it, it only reports what was dragged.
import { fmtPx, swings, typicalBar } from './engine.mjs';
import { calm } from './fx.mjs';
import { alpha } from './theme.mjs';

const GUTTER = 9;      // empty candle slots between the newest candle and the axis
const GRAB = 26;       // px: a touch this near a line picks it up without moving it
const SNAP = 7;        // px: a dragged line within this of a level rests on it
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
  constructor(canvas, { onDrag = () => {}, onHold = () => {}, onSnap = () => {} } = {}) {
    this.cv = canvas;
    this.g = canvas.getContext('2d');
    this.onDrag = onDrag;
    this.onHold = onHold;
    this.onSnap = onSnap;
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
    canvas.addEventListener('pointerdown', (e) => this.down(e));
    canvas.addEventListener('pointermove', (e) => this.move(e));
    canvas.addEventListener('pointerup', (e) => this.up(e));
    canvas.addEventListener('pointercancel', (e) => this.up(e));
    canvas.addEventListener('pointerleave', () => {
      if (!this.drag) this.cross = null;
    });
    this.resize();
  }

  // ---- what is shown

  setRound(round, m) {
    this.round = round;
    this.m = m;
    this.done = false;
    this.drag = this.cross = this.snapped = this.preview = null;
    this.shown = m.at;
    this.to = { start: Math.max(0, m.at - round.hist), span: round.hist + GUTTER };
    this.view = { ...this.to };
    this.y = this.fit();
    this.start();
  }
  hint() {   // a side was just aimed: the handles beat for a moment
    this.hintAt = performance.now();
  }
  // The round is over: the whole of it on one chart, with where it went in and out.
  finish() {
    this.done = true;
    this.drag = this.preview = null;
    this.shown = this.round.bars.length;
    this.to = { start: 0, span: this.round.bars.length + 5 };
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
    if (!r.width || !r.height) return;
    this.W = r.width;
    this.H = r.height;
    this.cv.width = Math.round(r.width * dpr);
    this.cv.height = Math.round(r.height * dpr);
    this.g.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.axisW = this.W < 520 ? 58 : 72;
    this.padT = 16;
    this.timeH = 18;
    this.volH = Math.round(this.H * 0.12);
    this.plotL = 0;
    this.plotR = this.W - this.axisW;
    this.plotB = this.H - this.timeH - this.volH - 6;
    if (this.round) this.draw(performance.now());
  }
  get cw() {
    return (this.plotR - this.plotL) / this.view.span;
  }
  xOf(i) {
    return this.plotL + (i - this.view.start + 0.5) * this.cw;
  }
  yOf(p) {
    return this.padT + ((this.y.hi - p) / (this.y.hi - this.y.lo)) * (this.plotB - this.padT);
  }
  pxAt(y) {
    return this.y.hi - ((y - this.padT) / (this.plotB - this.padT)) * (this.y.hi - this.y.lo);
  }
  // The price range that holds what is on the chart: the candles in view, and the plan's lines.
  fit() {
    const from = Math.max(0, Math.floor(this.to.start)), bars = this.round.bars;
    let lo = Infinity, hi = -Infinity;
    for (let i = from; i < this.shown; i++) {
      lo = Math.min(lo, bars[i][2]);
      hi = Math.max(hi, bars[i][1]);
    }
    const p = this.plan();
    if (p) {
      for (const px of [p.entry, p.stop, p.target]) {
        if (px == null) continue;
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
  pick(pt, p) {   // the line a touch takes: [which, how far the touch is from it]
    const lines = p.live === 'aim' ? [['entry', p.entry], ['stop', p.stop], ['target', p.target]] : p.live === 'trade' ? [['stop', p.stop]] : [];
    let which = null, off = 0, best = GRAB + 1;
    for (const [k, px] of lines) {
      if (px == null) continue;
      const d = pt.y - this.yOf(px);
      if (Math.abs(d) < best) best = Math.abs(d), (which = k), (off = d);
    }
    if (!which && p.live === 'aim' && pt.x < this.plotR) {
      which = (this.pxAt(pt.y) - p.entry) * sgn(p.side) < 0 ? 'stop' : p.target != null ? 'target' : null;
    }
    return [which, off];
  }
  down(e) {
    if (!this.round) return;
    const pt = this.at(e), p = this.plan();
    const [which, off] = p ? this.pick(pt, p) : [null, 0];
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
    } else if (e.pointerType !== 'mouse') this.cross = pt;
  }
  move(e) {
    if (!this.round) return;
    const pt = this.at(e);
    if (this.drag) {
      this.place(this.drag.which, this.pxAt(Math.min(this.plotB, Math.max(this.padT, pt.y - this.drag.off))));
      e.preventDefault();
      return;
    }
    if (e.pointerType === 'mouse' || e.buttons) this.cross = pt.x < this.plotR ? pt : null;
    const p = this.plan();
    let near = false;
    if (p && e.pointerType === 'mouse') {
      const lines = p.live === 'aim' ? [p.entry, p.stop, p.target] : p.live === 'trade' ? [p.stop] : [];
      near = lines.some((px) => px != null && Math.abs(pt.y - this.yOf(px)) <= GRAB);
    }
    this.cv.style.cursor = near ? 'ns-resize' : 'crosshair';
  }
  up(e) {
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
      this.to = { start: Math.max(0, this.shown - r.hist), span: r.hist + GUTTER };
    }
    const k = calm() ? 1 : 1 - Math.exp(-dt * 11);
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
    this.volume(g, r);
    if (p) this.zones(g, p);
    this.candles(g, r, now);
    if (this.done) this.paths(g);
    if (p) this.lines(g, now, p);
    this.marks(g);
    if (!this.done) this.lastPrice(g, r, now, p);
    if (this.cross && !this.drag && !this.done) this.crosshair(g);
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
    const now = this.done ? this.round.hist : this.shown, each = this.view.span > 120 ? 24 : 12;
    for (let i = now - 1; i >= this.view.start; i -= each) {
      const x = this.xOf(i);
      if (x < 16 || x > this.plotR - 14) continue;
      g.fillText(i === now - 1 ? (this.done ? 'start' : 'now') : `−${now - 1 - i}`, x, this.H - this.timeH / 2);
    }
    if (this.done) {
      for (let i = now - 1 + each; i < this.round.bars.length; i += each) g.fillText(`+${i - now + 1}`, this.xOf(i), this.H - this.timeH / 2);
    }
  }

  volume(g, r) {
    const from = Math.max(0, Math.floor(this.view.start)), base = this.H - this.timeH - 2, w = Math.max(1, this.cw * 0.62);
    let top = 0;
    for (let i = from; i < this.shown; i++) top = Math.max(top, r.bars[i][4]);
    if (!(top > 0)) return;
    g.fillStyle = C.vol;
    for (let i = from; i < this.shown; i++) {
      const h = Math.max(1, (r.bars[i][4] / top) * this.volH), x = this.xOf(i);
      if (x < -w || x > this.plotR) continue;
      g.fillRect(x - w / 2, base - h, w, h);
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
    const from = Math.max(0, Math.floor(this.view.start)), cw = this.cw, w = Math.max(1, Math.min(18, cw * 0.7));
    const wick = cw >= 5 ? 1.5 : 1, rad = Math.min(w / 2, 3.5);
    const pop = calm() ? 1 : Math.min(1, (now - this.popAt) / 110);
    for (let i = from; i < this.shown; i++) {
      const b = r.bars[i], x = this.xOf(i);
      if (x < -w || x > this.plotR + w) continue;
      const up = b[3] >= b[0], newest = i === this.shown - 1 && !this.done && i >= r.hist;
      const yo = this.yOf(b[0]), yc = this.yOf(b[3]), yh = this.yOf(b[1]), yl = this.yOf(b[2]);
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
    // Where the history ends and the round begins.
    if (this.shown > r.hist) {
      const x = Math.round(this.xOf(r.hist - 0.5)) + 0.5;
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
    const held = (k) => this.drag?.which === k;
    // The marks first: the +1R line, and the stop the trade began with once it has been moved.
    const r = (px) => ((px - p.entry) * s) / p.one;
    if (p.one > 0 && (p.target == null || Math.abs(r(p.target) - 1) > 0.2)) note(line(p.entry + s * p.one, alpha(C.up, 0.4), 1, [2, 5]), '+1R', alpha(C.up, 0.8));
    if (p.first != null && Math.abs(p.first - p.stop) > 1e-9) note(line(p.first, alpha(C.down, 0.45), 1, [2, 5]), 'First stop', alpha(C.down, 0.85));

    const ye = line(p.entry, alpha(C.gold, 0.8), p.live === 'trade' ? 1 : 1.5, [5, 4]);
    const ys = line(p.stop, C.down, 2, []);
    const yt = p.target != null ? line(p.target, C.up, 2, []) : null;
    const entry = p.live === 'trade' ? 'In' : p.waits ? 'Waits here' : 'In here';
    this.pill(g, this.plotL + 8, ye, wide || p.live !== 'trade' ? entry : 'In', C.gold);
    let stop;
    if (p.live === 'trade') stop = p.keeps >= 0.005 ? `Stop keeps +${p.keeps.toFixed(2)}R` : p.keeps > -0.005 ? 'Stop at your entry' : `Stop costs ${Math.abs(p.keeps).toFixed(2)}R`;
    else {
      const cost = Math.abs(p.entry - p.stop) / p.one;
      stop = `Wrong here: costs ${cost < 0.995 ? `${cost.toFixed(2)}R` : '1R'}`;
    }
    this.pill(g, this.plotL + 8, ys, stop, p.live === 'trade' && p.keeps >= 0.005 ? C.up : C.down);
    if (yt != null) this.pill(g, this.plotL + 8, yt, `Target +${r(p.target).toFixed(Math.abs(r(p.target)) >= 10 ? 0 : 1)}R`, C.up);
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
    const i = this.shown - 1, px = r.bars[i][3], y = Math.round(this.yOf(px)) + 0.5, x = this.xOf(i);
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
        if (this.done) name(x, y, -16, 'Ghost out', C.cyan);
      } else {
        const t = m.tries.find((v) => v.outAt === k.at), color = !t || Math.abs(t.allR) < 0.005 ? C.gold : t.allR > 0 ? C.up : C.down;
        ring(x, y, color);
        if (this.done) name(x, y, 16, 'You out', color);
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
