// desk-live.js — the home page's live chart: BTC on Hyperliquid, one-minute candles and a tape of larger trades,
// read straight from Hyperliquid's public API in the visitor's browser and drawn in voldesk's colours.
// Mounts on [data-desk-live]. Nothing is sent anywhere else, and the feed is closed while the tab is hidden.
(function () {
  const root = document.querySelector('[data-desk-live]');
  if (!root) return;
  const canvas = root.querySelector('canvas');
  const legend = root.querySelector('[data-legend]');
  const tape = document.querySelector('[data-tape]');  // the tape sits in the panel beside the chart
  const feed = root.querySelector('[data-feed]');
  if (!canvas || !canvas.getContext) return;
  const ctx = canvas.getContext('2d');

  const COIN = 'BTC';
  const BAR_MS = 60 * 1000;
  const BARS = 90;
  const TAPE_MIN_USD = 100000;
  const TAPE_ROWS = 6;
  const REST = 'https://api.hyperliquid.xyz/info';
  const WS = 'wss://api.hyperliquid.xyz/ws';

  const css = getComputedStyle(document.documentElement);
  const token = (name, fallback) => css.getPropertyValue(name).trim() || fallback;
  const COL = {
    bg: token('--bg', '#0a0a0a'), strip: token('--head', '#171717'), rule: token('--raised', '#1f1f1f'),
    text: token('--text', '#e5e5e5'), dim: token('--dim', '#aaaaaa'), faint: token('--faint', '#6a6a6a'),
    up: token('--up', '#669e5b'), down: token('--down', '#965654'), vol: token('--vol', '#2a3751'),
    gold: token('--gold', '#dac94f'),
  };
  const FONT = "11px 'JetBrains Mono', ui-monospace, Menlo, monospace";
  const FONT_BOLD = "700 11px 'JetBrains Mono', ui-monospace, Menlo, monospace";
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  let bars = [];           // {t, o, h, l, c, v}, oldest first
  let hover = null;        // {x, y} in CSS pixels, while the pointer is over the chart
  let socket = null;
  let wanted = true;       // false while the tab is hidden
  let retryMs = 1000;
  let lastMessage = 0;
  let failed = false;      // the history request failed and no feed message has arrived
  let drawQueued = false;
  let lastDraw = 0;

  const price = (x, digits) => x.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
  const usd = (x) => (x >= 1e6 ? '$' + (x / 1e6).toFixed(1) + 'M' : '$' + Math.round(x / 1e3) + 'K');
  const two = (n) => String(n).padStart(2, '0');
  const clock = (ms, seconds) => {
    const d = new Date(ms);
    return two(d.getHours()) + ':' + two(d.getMinutes()) + (seconds ? ':' + two(d.getSeconds()) : '');
  };

  function setFeed(state) {
    const label = { live: 'Live', connecting: 'Connecting', stale: 'Stale', down: 'Unavailable' }[state];
    if (!feed || feed.dataset.state === state) return;
    feed.dataset.state = state;
    feed.className = 'badge' + (state === 'live' ? ' live' : state === 'stale' ? ' stale' : state === 'down' ? ' down' : '');
    feed.textContent = '';
    if (state === 'live') {
      const dot = document.createElement('span');
      dot.className = 'dot';
      feed.appendChild(dot);
    }
    feed.appendChild(document.createTextNode(label));
  }

  function showBar(bar) {
    if (!legend || !bar) return;
    const part = (k, v) => k + ' <b>' + v + '</b>';
    legend.innerHTML = COIN + ' · hyperliquid · 1m &nbsp; ' + clock(bar.t) + ' &nbsp; ' +
      [part('O', price(bar.o, 1)), part('H', price(bar.h, 1)), part('L', price(bar.l, 1)), part('C', price(bar.c, 1)),
        part('V', bar.v.toFixed(1))].join(' ');
  }

  // --- data ---------------------------------------------------------------------------------------------------------
  async function loadHistory() {
    const end = Date.now();
    const res = await fetch(REST, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'candleSnapshot', req: { coin: COIN, interval: '1m', startTime: end - BARS * BAR_MS, endTime: end } }),
    });
    if (!res.ok) throw new Error('history ' + res.status);
    const rows = await res.json();
    if (!Array.isArray(rows)) throw new Error('history shape');
    bars = rows.map(toBar).filter(Boolean).slice(-BARS);
  }

  // The tape starts with the latest larger trades instead of empty.
  async function loadRecentTrades() {
    const res = await fetch(REST, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'recentTrades', coin: COIN }),
    });
    if (res.ok && tape && tape.querySelector('tr.empty')) onTrades(await res.json());
  }

  function toBar(k) {
    const bar = { t: Number(k.t), o: Number(k.o), h: Number(k.h), l: Number(k.l), c: Number(k.c), v: Number(k.v) };
    return Object.values(bar).every(Number.isFinite) ? bar : null;
  }

  function putBar(bar) {
    if (!bar) return;
    const last = bars[bars.length - 1];
    if (last && bar.t === last.t) bars[bars.length - 1] = bar;
    else if (!last || bar.t > last.t) { bars.push(bar); if (bars.length > BARS) bars.shift(); }
  }

  function onTrades(trades) {
    if (!Array.isArray(trades)) return;
    const orders = new Map();  // one taker order fills against many resting ones: add its fills up
    for (const t of trades) {
      const px = Number(t.px), sz = Number(t.sz), time = Number(t.time);
      if (!(px > 0) || !(sz > 0) || !Number.isFinite(time)) continue;
      const last = bars[bars.length - 1];
      if (last && time >= last.t && time < last.t + BAR_MS) {  // move the forming bar between candle messages
        last.c = px; last.h = Math.max(last.h, px); last.l = Math.min(last.l, px);
      }
      const key = (t.hash || t.tid) + t.side;
      const o = orders.get(key) || { time, buy: t.side === 'B', usd: 0, size: 0 };
      o.usd += px * sz; o.size += sz;
      orders.set(key, o);
    }
    const big = [...orders.values()].filter((o) => o.usd >= TAPE_MIN_USD).sort((a, b) => a.time - b.time);
    if (big.length && tape) {
      const empty = tape.querySelector('tr.empty');
      if (empty) empty.remove();
      for (const o of big) {
        const row = document.createElement('tr');
        row.className = o.buy ? 'b' : 's';
        const cell = (cls, text) => { const td = document.createElement('td'); td.className = cls; td.textContent = text; row.appendChild(td); };
        cell('t', clock(o.time, true));
        cell('side', o.buy ? 'Buy' : 'Sell');
        cell('px', price(o.usd / o.size, 1));
        cell('val', usd(o.usd));
        tape.insertBefore(row, tape.firstChild);
      }
      while (tape.children.length > TAPE_ROWS) tape.lastChild.remove();
    }
  }

  function connect() {
    if (!wanted || socket) return;
    let ping = 0;
    const ws = new WebSocket(WS);
    socket = ws;
    ws.onopen = () => {
      retryMs = 1000;
      ws.send(JSON.stringify({ method: 'subscribe', subscription: { type: 'trades', coin: COIN } }));
      ws.send(JSON.stringify({ method: 'subscribe', subscription: { type: 'candle', coin: COIN, interval: '1m' } }));
      ping = setInterval(() => { if (ws.readyState === 1) ws.send(JSON.stringify({ method: 'ping' })); }, 30000);
    };
    ws.onmessage = (event) => {
      let msg;
      try { msg = JSON.parse(event.data); } catch (_) { return; }
      if (msg.channel === 'trades') onTrades(msg.data);
      else if (msg.channel === 'candle') putBar(toBar(msg.data || {}));
      else return;
      lastMessage = Date.now();
      failed = false;
      setFeed('live');
      queueDraw();
    };
    ws.onclose = () => {
      clearInterval(ping);
      if (socket === ws) socket = null;
      if (!wanted) return;
      setFeed(failed ? 'down' : 'connecting');
      setTimeout(connect, retryMs);
      retryMs = Math.min(retryMs * 2, 30000);
    };
    ws.onerror = () => ws.close();
  }

  async function start() {
    wanted = true;
    setFeed('connecting');
    try { await loadHistory(); failed = false; } catch (_) { failed = bars.length === 0; if (failed) setFeed('down'); }
    showBar(bars[bars.length - 1]);
    queueDraw();
    loadRecentTrades().catch(() => {});
    connect();
  }

  function stop() {
    wanted = false;
    if (socket) { socket.close(); socket = null; }
  }

  // --- drawing ------------------------------------------------------------------------------------------------------
  function queueDraw() {
    if (drawQueued) return;
    drawQueued = true;
    const wait = calm ? Math.max(0, 1000 - (performance.now() - lastDraw)) : 0;
    setTimeout(() => requestAnimationFrame(draw), wait);
  }

  function niceStep(span, target) {
    const raw = span / target, mag = Math.pow(10, Math.floor(Math.log10(raw)));
    const n = raw / mag;
    return (n < 1.5 ? 1 : n < 3.5 ? 2 : n < 7.5 ? 5 : 10) * mag;
  }

  function draw() {
    drawQueued = false;
    lastDraw = performance.now();
    const box = canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    const W = Math.round(box.width), H = Math.round(box.height);
    if (W < 40 || H < 40) return;
    if (canvas.width !== Math.round(W * dpr) || canvas.height !== Math.round(H * dpr)) {
      canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = COL.bg;
    ctx.fillRect(0, 0, W, H);

    const AXIS_W = 62, TIME_H = 18;
    const plotW = W - AXIS_W, plotH = H - TIME_H;
    ctx.fillStyle = COL.strip;
    ctx.fillRect(plotW, 0, AXIS_W, H);
    ctx.textBaseline = 'middle';
    ctx.font = FONT;

    if (!bars.length) {
      ctx.fillStyle = COL.dim; ctx.textAlign = 'center';
      ctx.fillText(failed ? 'Hyperliquid did not answer. This chart fills in when it does.' : 'Loading', plotW / 2, plotH / 2);
      return;
    }

    const volH = Math.round(plotH * 0.16);
    const priceH = plotH - volH - 8;
    let lo = Infinity, hi = -Infinity, vmax = 0;
    for (const b of bars) { lo = Math.min(lo, b.l); hi = Math.max(hi, b.h); vmax = Math.max(vmax, b.v); }
    const pad = Math.max((hi - lo) * 0.08, hi * 0.0002);
    lo -= pad; hi += pad;
    const y = (p) => 6 + (hi - p) / (hi - lo) * (priceH - 6);
    const slot = plotW / BARS;
    const bodyW = Math.max(1, Math.floor(slot * 0.68));
    const x = (i) => (i + BARS - bars.length) * slot + slot / 2;

    // price scale
    const step = niceStep(hi - lo, Math.max(3, Math.floor(priceH / 46)));
    ctx.textAlign = 'left'; ctx.fillStyle = COL.dim;
    for (let p = Math.ceil(lo / step) * step; p < hi; p += step) ctx.fillText(price(p, 0), plotW + 8, Math.round(y(p)));

    // time scale
    ctx.textAlign = 'center';
    bars.forEach((b, i) => {
      const d = new Date(b.t);
      if (d.getMinutes() % 15 === 0 && x(i) > 24 && x(i) < plotW - 24) ctx.fillText(clock(b.t), x(i), plotH + TIME_H / 2);
    });

    // volume, then candles
    bars.forEach((b, i) => {
      const cx = Math.round(x(i) - bodyW / 2);
      const vh = vmax > 0 ? Math.max(1, Math.round(b.v / vmax * volH)) : 0;
      ctx.fillStyle = COL.vol;
      ctx.fillRect(cx, plotH - vh, bodyW, vh);
      ctx.fillStyle = b.c >= b.o ? COL.up : COL.down;
      const top = Math.round(y(Math.max(b.o, b.c))), bottom = Math.round(y(Math.min(b.o, b.c)));
      ctx.fillRect(Math.round(x(i)), Math.round(y(b.h)), 1, Math.max(1, Math.round(y(b.l)) - Math.round(y(b.h))));
      ctx.fillRect(cx, top, bodyW, Math.max(1, bottom - top));
    });

    // last price: a dotted gold line and its tag, with the time left in the bar
    const last = bars[bars.length - 1];
    const ly = Math.round(y(last.c)) + 0.5;
    ctx.strokeStyle = COL.gold; ctx.lineWidth = 1; ctx.setLineDash([2, 3]);
    ctx.beginPath(); ctx.moveTo(0, ly); ctx.lineTo(plotW, ly); ctx.stroke();
    ctx.setLineDash([]);
    const left = Math.max(0, Math.ceil((last.t + BAR_MS - Date.now()) / 1000));
    const tagH = 30, tagY = Math.min(Math.max(ly - tagH / 2, 0), plotH - tagH);
    ctx.fillStyle = COL.gold;
    ctx.fillRect(plotW, tagY, AXIS_W, tagH);
    ctx.fillStyle = COL.bg; ctx.textAlign = 'left';
    ctx.font = FONT_BOLD;
    ctx.fillText(price(last.c, 0), plotW + 8, tagY + 9);
    ctx.font = FONT;
    ctx.fillText(two(Math.floor(left / 60)) + ':' + two(left % 60), plotW + 8, tagY + 22);

    // crosshair
    let shown = last;
    if (hover && hover.x < plotW && hover.y < plotH) {
      const i = Math.floor(hover.x / slot) - (BARS - bars.length);
      if (i >= 0 && i < bars.length) shown = bars[i];
      ctx.fillStyle = COL.faint;
      ctx.fillRect(Math.round(hover.x), 0, 1, plotH);
      ctx.fillRect(0, Math.round(hover.y), plotW, 1);
      if (hover.y < priceH) {
        const p = hi - (hover.y - 6) / (priceH - 6) * (hi - lo);
        ctx.fillStyle = COL.rule;
        ctx.fillRect(plotW, Math.round(hover.y) - 8, AXIS_W, 16);
        ctx.fillStyle = COL.text;
        ctx.fillText(price(p, 0), plotW + 8, Math.round(hover.y));
      }
    }
    showBar(shown);
  }

  canvas.addEventListener('pointermove', (e) => {
    const box = canvas.getBoundingClientRect();
    hover = { x: e.clientX - box.left, y: e.clientY - box.top };
    queueDraw();
  });
  canvas.addEventListener('pointerleave', () => { hover = null; queueDraw(); });
  window.addEventListener('resize', queueDraw);
  if ('ResizeObserver' in window) new ResizeObserver(queueDraw).observe(canvas);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(queueDraw);

  // once a second: the bar's countdown, and whether the feed has gone quiet
  setInterval(() => {
    if (!wanted) return;
    if (feed && feed.dataset.state === 'live' && Date.now() - lastMessage > 20000) setFeed('stale');
    if (bars.length) queueDraw();
  }, 1000);

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stop();
    else start();
  });

  if (!document.hidden) start();
})();
