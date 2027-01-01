// fx.mjs — the loud parts: confetti, a count-up, text that decodes itself, and a few synthesized sounds. All of it
// steps aside for a visitor who asked for less motion, and the sounds are off until switched on.
import { palette } from './theme.mjs';
export const calm = () => globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;


const skinColors = () => {
  const p = palette();
  return [p.up, p.hot, p.down, p.pop, p.info, p.cream];
};

// A burst of paper from a point of the page (client coordinates).
export function confetti(x, y, { count = 110, colors = skinColors(), spread = 1 } = {}) {
  if (calm()) return;
  const c = document.createElement('canvas');
  const dpr = Math.min(2, globalThis.devicePixelRatio || 1);
  c.className = 'fx-layer';
  c.width = innerWidth * dpr;
  c.height = innerHeight * dpr;
  document.body.append(c);
  const g = c.getContext('2d');
  g.scale(dpr, dpr);
  const parts = Array.from({ length: count }, () => {
    const a = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI * 1.25 * spread, v = 5 + Math.random() * 11;
    return {
      x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 2, w: 5 + Math.random() * 7, h: 3 + Math.random() * 5,
      rot: Math.random() * 6.3, vr: (Math.random() - 0.5) * 0.5, color: colors[Math.floor(Math.random() * colors.length)], round: Math.random() < 0.25,
    };
  });
  const t0 = performance.now();
  const frame = (now) => {
    const age = (now - t0) / 1000;
    g.clearRect(0, 0, innerWidth, innerHeight);
    for (const p of parts) {
      p.vy += 0.34;
      p.vx *= 0.985;
      p.x += p.vx;
      p.y += p.vy;
      p.rot += p.vr;
      g.save();
      g.globalAlpha = Math.max(0, 1 - age / 1.7);
      g.translate(p.x, p.y);
      g.rotate(p.rot);
      g.fillStyle = p.color;
      if (p.round) {
        g.beginPath();
        g.arc(0, 0, p.h, 0, 6.3);
        g.fill();
      } else g.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
      g.restore();
    }
    if (age < 1.7) requestAnimationFrame(frame);
    else c.remove();
  };
  requestAnimationFrame(frame);
}

// A number that runs up to its value. `write(v)` puts it on the page.
export function countUp(from, to, write, ms = 900) {
  if (calm() || ms <= 0) return write(to);
  const t0 = performance.now();
  const frame = (now) => {
    const k = Math.min(1, (now - t0) / ms), e = 1 - (1 - k) ** 3;
    write(from + (to - from) * e);
    if (k < 1) requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

// Text that settles from noise, left to right.
const GLYPHS = 'ABCDEFGHJKLMNPQRSTUVWXYZ0123456789$#%&@?';
export function scramble(el, text, ms = 800) {
  if (calm()) {
    el.textContent = text;
    return Promise.resolve();
  }
  return new Promise((done) => {
    const t0 = performance.now();
    const frame = (now) => {
      const k = Math.min(1, (now - t0) / ms), fixed = Math.floor(k * text.length);
      let s = text.slice(0, fixed);
      for (let i = fixed; i < text.length; i++) s += text[i] === ' ' ? ' ' : GLYPHS[Math.floor(Math.random() * GLYPHS.length)];
      el.textContent = s;
      if (k < 1) requestAnimationFrame(frame);
      else done();
    };
    requestAnimationFrame(frame);
  });
}

export function shake(el) {
  if (calm()) return;
  el.classList.remove('shake');
  void el.offsetWidth;
  el.classList.add('shake');
}

export const buzz = (ms) => {
  try {
    navigator.vibrate?.(ms);
  } catch {}
};

// ---- sound: a few notes from an oscillator. Nothing is loaded.
let ctx = null, on = false;
export function setSound(v) {
  on = v;
  if (v && !ctx) {
    const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (AC) ctx = new AC();
  }
  if (v) ctx?.resume?.();
}
function note(freq, at, len, type = 'triangle', gain = 0.06) {
  if (!on || !ctx) return;
  const o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime + at;
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(gain, t + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, t + len);
  o.connect(g).connect(ctx.destination);
  o.start(t);
  o.stop(t + len + 0.02);
}
export const sfx = {
  tap: () => note(520, 0, 0.06, 'square', 0.025),
  tick: (up) => note(up ? 880 : 620, 0, 0.03, 'sine', 0.018),
  snap: () => note(1240, 0, 0.04, 'sine', 0.03),
  lock: () => [196, 294, 392].forEach((f, i) => note(f, i * 0.05, 0.16, 'sawtooth', 0.035)),
  win: () => [523, 659, 784, 1047].forEach((f, i) => note(f, i * 0.07, 0.22, 'triangle', 0.06)),
  loss: () => [330, 262, 196].forEach((f, i) => note(f, i * 0.09, 0.24, 'sawtooth', 0.04)),
  bail: () => [660, 440].forEach((f, i) => note(f, i * 0.06, 0.12, 'square', 0.03)),
  reveal: () => [784, 988, 1175, 1568].forEach((f, i) => note(f, i * 0.045, 0.14, 'sine', 0.04)),
};
