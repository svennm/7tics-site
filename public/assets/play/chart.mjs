// chart.mjs — the chart of a round, on a canvas. It shows exactly the candles the round has shown so far: the history,
// then one more for each candle played. It cannot be scrolled or zoomed: what is on it is the whole information set,
// the same for every player. A price axis runs down the right; the stop and the target are lines with a tag and a
// handle, and the whole chart is their drag surface: a touch on the losing side of the entry moves the stop, one on
// the winning side moves the target, and a touch near a line picks it up where it is.
import { MAX_TARGET_R, clampStop, clampTarget, entryOf, fmtPx, history, planR, swings, typicalBar } from './engine.mjs';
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
const MONO = '"JetBrains Mono", ui-monospace, Menlo, Consolas, monospace';
const sgn = (side) => (side === 'long' ? 1 : -1);

function niceStep(range, want) {
  const raw = range / want, p = 10 ** Math.floor(Math.log10(raw)), m = raw / p;
  return (m < 1.5 ? 1 : m < 3.5 ? 2.5 : m < 7.5 ? 5 : 10) * p;
}

export class Chart {
  constructor(canvas, { onPlan = () => {}, onSnap = () => {} } = {}) {
    this.cv = canvas;
    this.g = canvas.getContext('2d');
    this.onPlan = onPlan;
    this.onSnap = onSnap;
    this.round = null;
    this.mode = 'choose';
    this.plan = null;
    this.result = null;
    this.bot = null;
    this.shown = 0;
    this.view = { start: 0, span: 1 };
    this.to = { start: 0, span: 1 };
    this.y = { lo: 0, hi: 1 };
    this.drag = null;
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

  setRound(round) {
    this.round = round;
    this.mode = 'choose';
    this.plan = this.result = this.bot = this.drag = this.cross = this.snapped = null;
    this.shown = round.hist;
    this.bar = typicalBar(history(round));
    this.to = { start: 0, span: round.hist + GUTTER };
    this.view = { ...this.to };
    this.y = this.fit();
    this.start();
  }
  setMode(mode) {
    this.mode = mode;
    this.drag = null;
    if (mode === 'plan') this.hintAt = performance.now();
    if (mode === 'choose') this.plan = null;
  }
  setPlan(plan) {
    this.plan = plan ? { ...plan } : null;
  }
  // `n` candles have been played.
  reveal(n) {
    const was = this.shown;
    this.shown = this.round.hist + n;
    if (this.shown > was) this.popAt = performance.now();
    this.to = { start: Math.max(0, this.shown - this.round.hist), span: this.round.hist + GUTTER };
  }
  // The round is over: the whole of it on one chart, with where it went in and out.
  finish(result, bot) {
    this.mode = 'done';
    this.result = result;
    this.bot = bot;
    this.shown = this.round.bars.length;
    this.to = { start: 0, span: this.round.bars.length + 5 };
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
    if (this.plan && this.mode !== 'choose') {
      lo = Math.min(lo, this.plan.stop, this.plan.target);
      hi = Math.max(hi, this.plan.stop, this.plan.target);
    }
    const pad = (hi - lo) * 0.09 || hi * 0.01;
    return { lo: lo - pad, hi: hi + pad };
  }

  // ---- the lines

  levels(which) {
    const p = this.plan, s = sgn(p.side), past = history(this.round), out = [];
    if (which === 'stop') {
      for (const lv of swings(past, p.side)) out.push({ px: lv - s * 0.1 * this.bar, why: p.side === 'long' ? 'behind a swing low' : 'behind a swing high' });
    } else {
      const one = Math.abs(p.entry - p.stop);
      for (const lv of swings(past, p.side === 'long' ? 'short' : 'long')) out.push({ px: lv, why: p.side === 'long' ? 'at a swing high' : 'at a swing low' });
      for (let k = 1; k <= MAX_TARGET_R * 2; k++) out.push({ px: p.entry + s * k * 0.5 * one, why: `${(k * 0.5).toFixed(1)}R` });
    }
    return out;
  }
  place(which, px, snap = true) {
    const p = this.plan;
    let why = null;
    if (snap) {
      const y = this.yOf(px);
      let best = SNAP;
      for (const lv of this.levels(which)) {
        const d = Math.abs(this.yOf(lv.px) - y);
        if (d < best) {
          best = d;
          px = lv.px;
          why = lv.why;
        }
      }
    }
    if (which === 'stop') {
      const r = planR(p), held = p.targetHeld;
      p.stop = clampStop(this.round, p.side, px);
      // A target nobody moved stays at its R; one the player put somewhere stays at its price, inside the limits.
      p.target = held ? clampTarget(this.round, p.side, p.stop, p.target) : p.entry + sgn(p.side) * r * Math.abs(p.entry - p.stop);
      if (Math.abs(p.stop - px) > 1e-9) why = null;
    } else {
      p.target = clampTarget(this.round, p.side, p.stop, px);
      p.targetHeld = true;
      if (Math.abs(p.target - px) > 1e-9) why = null;
    }
    const key = why ? `${which}:${why}` : null;
    if (key && key !== this.snapped) this.onSnap(which, why);
    this.snapped = key;
    this.onPlan({ ...p }, which, why);
  }
  // The target at `r` times the risk. It then keeps that R when the stop moves, until it is dragged to a price.
  setTargetR(r) {
    const p = this.plan;
    if (!p) return;
    this.place('target', p.entry + sgn(p.side) * r * Math.abs(p.entry - p.stop), false);
    p.targetHeld = false;
    this.onPlan({ ...p }, 'target', null);
  }
  // One step of a line from a button or a key, away from the entry (+1) or towards it (-1): a quarter of a typical
  // candle for the stop, a quarter R for the target.
  nudge(which, dir) {
    const p = this.plan;
    if (!p) return;
    if (which === 'stop') this.place('stop', p.stop - sgn(p.side) * dir * 0.25 * this.bar, false);
    else this.setTargetR(Math.round(planR(p) * 4) / 4 + dir * 0.25);
  }

  // ---- the pointer

  at(e) {
    const r = this.cv.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }
  down(e) {
    if (!this.round) return;
    const m = this.at(e);
    if (this.mode === 'plan' && this.plan) {
      const p = this.plan, ys = this.yOf(p.stop), yt = this.yOf(p.target);
      const ds = Math.abs(m.y - ys), dt = Math.abs(m.y - yt);
      let which, off = 0;
      if (Math.min(ds, dt) <= GRAB) {
        which = ds <= dt ? 'stop' : 'target';
        off = m.y - (which === 'stop' ? ys : yt);
      } else which = (this.pxAt(m.y) - p.entry) * sgn(p.side) < 0 ? 'stop' : 'target';
      this.drag = { which, off, id: e.pointerId };
      this.cross = null;
      this.hintAt = 0;
      try {
        this.cv.setPointerCapture(e.pointerId);
      } catch {}
      this.place(which, this.pxAt(m.y - off));
      e.preventDefault();
    } else if (e.pointerType !== 'mouse') this.cross = m;
  }
  move(e) {
    if (!this.round) return;
    const m = this.at(e);
    if (this.drag) {
      this.place(this.drag.which, this.pxAt(Math.min(this.plotB, Math.max(this.padT, m.y - this.drag.off))));
      e.preventDefault();
      return;
    }
    if (e.pointerType === 'mouse' || e.buttons) this.cross = m.x < this.plotR ? m : null;
    if (this.mode === 'plan' && this.plan && e.pointerType === 'mouse') {
      const near = Math.min(Math.abs(m.y - this.yOf(this.plan.stop)), Math.abs(m.y - this.yOf(this.plan.target))) <= GRAB;
      this.cv.style.cursor = near ? 'ns-resize' : 'crosshair';
    } else this.cv.style.cursor = 'crosshair';
  }
  up(e) {
    if (this.drag) {
      this.drag = null;
      this.snapped = null;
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
    const g = this.g, r = this.round;
    if (!r || !this.W) return;
    const dt = Math.min(0.1, (now - this.last) / 1000 || 0.016);
    this.last = now;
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
    this.grid(g);
    this.volume(g, r);
    if (this.plan && this.mode !== 'choose') this.zones(g);
    this.candles(g, r, now);
    if (this.plan && this.mode !== 'choose') this.lines(g, now);
    if (this.mode === 'done') this.marks(g);
    if (this.mode === 'choose' || this.mode === 'play') this.lastPrice(g, r, now);
    if (this.cross && !this.drag && this.mode !== 'done') this.crosshair(g);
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
    const now = this.mode === 'done' ? this.round.hist : this.shown, each = this.view.span > 120 ? 24 : 12;
    for (let i = now - 1; i >= this.view.start; i -= each) {
      const x = this.xOf(i);
      if (x < 16 || x > this.plotR - 14) continue;
      g.fillText(i === now - 1 ? (this.mode === 'done' ? 'in' : 'now') : `−${now - 1 - i}`, x, this.H - this.timeH / 2);
    }
    if (this.mode === 'done') {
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

  zones(g) {
    const p = this.plan, x0 = Math.max(this.plotL, this.xOf(this.round.hist - 0.5)), x1 = this.plotR;
    const ye = this.yOf(p.entry), ys = this.yOf(p.stop), yt = this.yOf(p.target);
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
    band(ye, yt, C.up);
    band(ye, ys, C.down);
    // Stripes over the risk: it is what is paid for the idea.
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
    g.restore();
  }

  candles(g, r, now) {
    const from = Math.max(0, Math.floor(this.view.start)), cw = this.cw, w = Math.max(1, Math.min(18, cw * 0.7));
    const wick = cw >= 5 ? 1.5 : 1, rad = Math.min(w / 2, 3.5);
    const pop = calm() ? 1 : Math.min(1, (now - this.popAt) / 110);
    for (let i = from; i < this.shown; i++) {
      const b = r.bars[i], x = this.xOf(i);
      if (x < -w || x > this.plotR + w) continue;
      const up = b[3] >= b[0], newest = i === this.shown - 1 && this.mode === 'play';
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
    if (this.mode !== 'choose') {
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
    g.font = `700 11px ${MONO}`;
    const w = g.measureText(text).width + 16, h = 20;
    y = Math.min(this.plotB + 8, Math.max(this.padT + 2, y));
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

  lines(g, now) {
    const p = this.plan, live = this.mode === 'plan';
    const pct = (px) => `${px >= p.entry ? '+' : '−'}${Math.abs(((px - p.entry) / p.entry) * 100).toFixed(2)}%`;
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
    const handle = (y, color, held) => {
      if (!live) return;
      const x = this.plotR - 22, beat = this.hintAt && now - this.hintAt < 2600 && !calm() ? Math.sin((now - this.hintAt) / 130) * 2.5 : 0;
      const rad = (held ? 16 : 13) + beat;
      g.save();
      g.shadowColor = color;
      g.shadowBlur = held ? 22 : 10;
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
      g.beginPath();
      g.moveTo(x, y - 8);
      g.lineTo(x + 5, y - 2.5);
      g.lineTo(x - 5, y - 2.5);
      g.closePath();
      g.moveTo(x, y + 8);
      g.lineTo(x + 5, y + 2.5);
      g.lineTo(x - 5, y + 2.5);
      g.closePath();
      g.fill();
      g.lineWidth = 1;
    };
    const ye = line(p.entry, alpha(C.gold, 0.75), 1, [5, 4]);
    const ys = line(p.stop, C.down, 2, []);
    const yt = line(p.target, C.up, 2, []);
    const wide = this.plotR - this.plotL > 420;
    this.pill(g, this.plotL + 8, ys, wide ? `STOP  −1R  ${pct(p.stop)}` : `STOP −1R`, C.down);
    this.pill(g, this.plotL + 8, yt, wide ? `TARGET  +${planR(p).toFixed(2)}R  ${pct(p.target)}` : `TARGET +${planR(p).toFixed(2)}R`, C.up);
    handle(ys, C.down, this.drag?.which === 'stop');
    handle(yt, C.up, this.drag?.which === 'target');
    this.tag(g, ye, fmtPx(p.entry), C.gold);
    this.tag(g, ys, fmtPx(p.stop), C.down);
    this.tag(g, yt, fmtPx(p.target), C.up);
  }

  lastPrice(g, r, now) {
    const i = this.shown - 1, px = r.bars[i][3], y = Math.round(this.yOf(px)) + 0.5, x = this.xOf(i);
    if (!(this.plan && this.mode === 'play')) {
      g.strokeStyle = alpha(C.gold, 0.45);
      g.setLineDash([2, 4]);
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(this.plotR, y);
      g.stroke();
      g.setLineDash([]);
      this.tag(g, y, fmtPx(px), C.gold);
    } else this.tag(g, y, fmtPx(px), C.text, C.bg);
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

  marks(g) {
    const r = this.round, dot = (x, y, fill, ring) => {
      g.save();
      g.shadowColor = fill;
      g.shadowBlur = 14;
      g.fillStyle = fill;
      g.beginPath();
      g.arc(x, y, 6.5, 0, 6.3);
      g.fill();
      g.restore();
      g.strokeStyle = ring;
      g.lineWidth = 2;
      g.beginPath();
      g.arc(x, y, 6.5, 0, 6.3);
      g.stroke();
      g.lineWidth = 1;
    };
    const path = (plan, res, color, dash) => {
      const x0 = this.xOf(r.hist - 0.5), y0 = this.yOf(plan.entry), x1 = this.xOf(r.hist + res.bar), y1 = this.yOf(res.px);
      g.strokeStyle = color;
      g.lineWidth = 2;
      g.setLineDash(dash);
      g.beginPath();
      g.moveTo(x0, y0);
      g.lineTo(x1, y1);
      g.stroke();
      g.setLineDash([]);
      g.lineWidth = 1;
      return [x0, y0, x1, y1];
    };
    if (this.bot && this.bot.plan) {
      const [, , x1, y1] = path(this.bot.plan, this.bot, alpha(C.cyan, 0.8), [3, 4]);
      dot(x1, y1, C.cyan, C.ink);
      this.pill(g, Math.min(this.plotR - 64, x1 + 10), y1 - 16, 'bot out', C.cyan);
    }
    if (this.plan && this.result) {
      const win = this.result.r > 0.0049, color = win ? C.up : this.result.r < -0.0049 ? C.down : C.gold;
      const [x0, y0, x1, y1] = path(this.plan, this.result, color, []);
      dot(x0, y0, C.gold, C.ink);
      dot(x1, y1, color, C.ink);
      this.pill(g, Math.min(this.plotR - 64, x1 + 10), y1 + 16, 'you out', color);
    }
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
