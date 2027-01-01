// klines.mjs — a month of published candles as rows, candles joined into longer ones, and a market cut at its holes
// (and, for one that shuts at the weekend, run on across it).
// A candle here is { t, o, h, l, c, v } with t the start in milliseconds.

export const MIN15 = 15 * 60 * 1000;

// Binance's kline CSV: open_time, open, high, low, close, volume, ... The newer files have a header row; a few carry
// the time in microseconds.
export function parseKlines(csv) {
  const out = [];
  for (const line of csv.split('\n')) {
    if (!line || !(line.charCodeAt(0) >= 48 && line.charCodeAt(0) <= 57)) continue;
    const f = line.split(',');
    let t = Number(f[0]);
    if (t > 1e14) t = Math.floor(t / 1000);
    const o = Number(f[1]), h = Number(f[2]), l = Number(f[3]), c = Number(f[4]), v = Number(f[5]);
    if (![t, o, h, l, c, v].every(Number.isFinite) || !(l > 0) || h < l) throw new Error(`a row that does not read: ${line.slice(0, 80)}`);
    out.push({ t, o, h: Math.max(h, o, c), l: Math.min(l, o, c), c, v });
  }
  return out;
}

// Candles of `len` joined from candles of `from`, only where every one of them is there.
export function join(rows, from, len) {
  const each = len / from;
  if (each === 1) return rows;
  const out = [];
  let i = 0;
  while (i < rows.length) {
    const t0 = rows[i].t - (rows[i].t % len);
    let j = i;
    while (j < rows.length && rows[j].t < t0 + len) j++;
    if (j - i === each && rows[i].t === t0) {
      let h = -Infinity, l = Infinity, v = 0;
      for (let k = i; k < j; k++) {
        h = Math.max(h, rows[k].h);
        l = Math.min(l, rows[k].l);
        v += rows[k].v;
      }
      out.push({ t: t0, o: rows[i].o, h, l, c: rows[j - 1].c, v });
    }
    i = j;
  }
  return out;
}

// Saturday and Sunday, UTC: the days a stock or a commodity is shut. Their perpetuals still print candles then, a tenth
// as tall as the week's, and no chart of such a market draws them.
export const weekend = (t) => {
  const d = new Date(t).getUTCDay();
  return d === 0 || d === 6;
};

// Stretches without a hole: candle i of a stretch follows candle i - 1 by `len`. With `closed`, the candles of closed
// time are left out and a stretch runs on across it, so Friday's last candle is followed by Monday's first.
export function stretches(rows, len, closed = null) {
  const out = [];
  let cur = [];
  for (const r of rows) {
    if (closed && closed(r.t)) continue;
    if (cur.length) {
      let next = cur[cur.length - 1].t + len;
      while (closed && closed(next) && next < r.t) next += len;
      if (r.t !== next) {
        out.push(cur);
        cur = [];
      }
    }
    cur.push(r);
  }
  if (cur.length) out.push(cur);
  return out;
}
