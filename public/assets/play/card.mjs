// card.mjs — the day's result as a picture to post: 1080 x 1350, drawn on a canvas from the same numbers the page shows.
import { fmtR, roundMark } from './engine.mjs';
import { alpha, palette } from './theme.mjs';

const DISP = '"Fredoka", "Nunito", system-ui, sans-serif';
const SIGN = { win: 'W', loss: 'L', flat: '=', skip: '–' };

function blob(g, x, y, r, color, a) {
  const grad = g.createRadialGradient(x, y, 0, x, y, r);
  grad.addColorStop(0, alpha(color, a));
  grad.addColorStop(1, alpha(color, 0));
  g.fillStyle = grad;
  g.fillRect(x - r, y - r, 2 * r, 2 * r);
}

export async function shareCard({ n, results, totals, streak }) {
  try {
    await Promise.all([document.fonts.load(`700 100px ${DISP}`), document.fonts.ready]);
  } catch {}
  const W = 1080, H = 1350, c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d');
  // The card wears the skin that is on.
  const P = palette();
  const FILL = { win: P.up, loss: P.down, flat: P.hot, skip: P.cream };
  const EDGE = { win: P.upD, loss: P.downD, flat: P.hotD, skip: P.creamD };
  const ON = { win: P.onUp, loss: P.onDown, flat: P.onHot, skip: P.ink };
  const TEXT = { win: P.upT, loss: P.downT, skip: P.neutral };
  const bg = g.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, P.bg2);
  bg.addColorStop(1, P.bg);
  g.fillStyle = bg;
  g.fillRect(0, 0, W, H);
  blob(g, 120, 80, 640, P.hot, 0.26);
  blob(g, 1000, 1250, 640, P.down, 0.16);
  blob(g, 900, 300, 380, P.pop, 0.14);
  g.fillStyle = alpha(P.text, 0.07);
  for (let y = 30; y < H; y += 44) for (let x = 30; x < W; x += 44) g.fillRect(x, y, 3, 3);

  g.textBaseline = 'alphabetic';
  g.textAlign = 'left';
  g.fillStyle = P.text;
  g.font = `700 76px ${DISP}`;
  g.fillText('7tics', 80, 150);
  const bw = g.measureText('7tics').width;
  g.save();
  g.translate(80 + bw + 30, 112);
  g.rotate(-0.07);
  g.fillStyle = P.hotD;
  g.beginPath();
  g.roundRect(0, 6, 170, 64, 32);
  g.fill();
  g.fillStyle = P.hot;
  g.beginPath();
  g.roundRect(0, -2, 170, 64, 32);
  g.fill();
  g.fillStyle = P.onHot;
  g.font = `700 42px ${DISP}`;
  g.textAlign = 'center';
  g.fillText('daily', 85, 44);
  g.restore();

  g.textAlign = 'center';
  g.fillStyle = P.info;
  g.font = `600 52px ${DISP}`;
  g.fillText(`day ${String(n).padStart(3, '0')}`, W / 2, 330);

  const size = 210, gap = 40, x0 = (W - 3 * size - 2 * gap) / 2, y0 = 400;
  results.forEach((r, i) => {
    const m = roundMark(r), x = x0 + i * (size + gap);
    g.fillStyle = EDGE[m];
    g.beginPath();
    g.roundRect(x, y0 + 18, size, size, 60);
    g.fill();
    g.fillStyle = FILL[m];
    g.beginPath();
    g.roundRect(x, y0, size, size, 60);
    g.fill();
    g.fillStyle = ON[m];
    g.font = `700 110px ${DISP}`;
    g.fillText(SIGN[m], x + size / 2, y0 + size / 2 + 38);
  });

  const mark = totals.you > 0.0049 ? 'win' : totals.you < -0.0049 ? 'loss' : 'skip';
  g.fillStyle = alpha(P.ink, 0.28);
  g.font = `700 250px ${DISP}`;
  g.fillText(fmtR(totals.you), W / 2, 912);
  g.fillStyle = TEXT[mark];
  g.fillText(fmtR(totals.you), W / 2, 900);

  g.fillStyle = P.text;
  g.font = `700 62px ${DISP}`;
  const vs = totals.beat === 'win' ? 'beat the bot' : totals.beat === 'loss' ? 'lost to the bot' : 'tied the bot';
  g.fillText(`${vs}  (${fmtR(totals.bot)})`, W / 2, 1020);
  if (streak > 1) {
    g.fillStyle = P.hotT;
    g.font = `700 56px ${DISP}`;
    g.fillText(`${streak} days in a row`, W / 2, 1110);
  }

  g.fillStyle = P.hotD;
  g.beginPath();
  g.roundRect(W / 2 - 250, 1190, 500, 92, 46);
  g.fill();
  g.fillStyle = P.hot;
  g.beginPath();
  g.roundRect(W / 2 - 250, 1180, 500, 92, 46);
  g.fill();
  g.fillStyle = P.onHot;
  g.font = `700 50px ${DISP}`;
  g.fillText('7tics.com/play', W / 2, 1243);
  return c;
}
