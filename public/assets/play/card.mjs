// card.mjs — the day's result as a picture to post: 1080 x 1350, drawn on a canvas from the same numbers the page shows,
// in the page's own faces and colours: the gold day badge, the three squares, and the day's R as the one big thing.
import { fmtR, markOf, ratingMove } from './match.mjs';
import { alpha, palette } from './theme.mjs';
import { t } from './i18n.mjs';

const DISP = '"Anybody", "Instrument Sans", system-ui, sans-serif';
const BODY = '"Instrument Sans", system-ui, -apple-system, "Segoe UI", sans-serif';
const SIGN = { win: t('W'), loss: t('L'), flat: '=', skip: '–' };

// `rounds`: the day's three finished rounds; `from`, `to`: the rating before the first and after the last.
export async function shareCard({ n, rounds, total, streak, from, to }) {
  try {
    await Promise.all([document.fonts.load(`900 expanded 100px ${DISP}`), document.fonts.load(`600 40px ${BODY}`), document.fonts.ready]);
  } catch {}
  const W = 1080, H = 1350, M = 88, c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d');
  // The card wears the skin that is on.
  const P = palette();
  const FILL = { win: P.up, loss: P.down, flat: P.hot, skip: P.cream };
  const EDGE = { win: P.upD, loss: P.downD, flat: P.hotD, skip: P.creamD };
  const ON = { win: P.onUp, loss: P.onDown, flat: P.onHot, skip: P.ink };
  const TEXT = { win: P.upT, loss: P.downT, skip: P.neutral };
  // The widest a line of text may be: it is made smaller until it fits.
  const fit = (text, font, size, max) => {
    for (; size > 20; size -= 4) {
      g.font = font(size);
      if (g.measureText(text).width <= max) break;
    }
    return size;
  };
  g.fillStyle = P.bg;
  g.fillRect(0, 0, W, H);

  g.textBaseline = 'alphabetic';
  g.textAlign = 'left';
  g.fillStyle = P.text;
  g.font = `900 expanded 84px ${DISP}`;
  g.fillText('7tics', M, 176);
  const bw = g.measureText('7tics').width;
  g.fillStyle = alpha(P.text, 0.7);
  g.font = `500 44px ${BODY}`;
  g.fillText('daily', M + bw + 22, 176);

  // The day: the lobby's gold key cap, lit from the upper left, and the one thing on the card that is turned.
  const B = 250, bx = W - M - B + 6, by = 84;
  g.save();
  g.translate(bx + B / 2, by + B / 2);
  g.rotate(-0.105);
  g.fillStyle = P.hotD;
  g.beginPath();
  g.roundRect(-B / 2, -B / 2 + 16, B, B, B * 0.3);
  g.fill();
  const gold = g.createLinearGradient(-B / 2, -B / 2, B / 2, B / 2);
  gold.addColorStop(0, P.hotHi);
  gold.addColorStop(0.52, P.hot);
  gold.addColorStop(1, P.hotLo);
  g.fillStyle = gold;
  g.beginPath();
  g.roundRect(-B / 2, -B / 2, B, B, B * 0.3);
  g.fill();
  g.fillStyle = P.onHot;
  g.textAlign = 'center';
  g.font = `700 36px ${DISP}`;
  g.fillText(t('Day'), 0, -52);
  g.font = `900 expanded 96px ${DISP}`;
  g.fillText(String(n).padStart(3, '0'), 0, 42);
  g.restore();

  // The three rounds, left to right.
  const size = 176, gap = 24, y0 = 470;
  g.textAlign = 'center';
  rounds.forEach((r, i) => {
    const m = markOf(r), x = M + i * (size + gap);
    g.fillStyle = EDGE[m];
    g.beginPath();
    g.roundRect(x, y0 + 12, size, size, 40);
    g.fill();
    g.fillStyle = FILL[m];
    g.beginPath();
    g.roundRect(x, y0, size, size, 40);
    g.fill();
    g.fillStyle = ON[m];
    g.font = `900 expanded 96px ${DISP}`;
    g.fillText(SIGN[m], x + size / 2, y0 + size / 2 + 34);
  });

  // The day's R: as wide as the card lets it be.
  const mark = total > 0.0049 ? 'win' : total < -0.0049 ? 'loss' : 'skip';
  const big = (s) => `900 expanded ${s}px ${DISP}`;
  g.textAlign = 'left';
  g.font = big(fit(fmtR(total), big, 300, W - 2 * M));
  g.fillStyle = TEXT[mark];
  g.fillText(fmtR(total), M - 8, 944);

  g.fillStyle = P.text;
  g.font = `800 56px ${DISP}`;
  g.fillText(t('Rating {move}', { move: ratingMove(from, to) }), M, 1050);
  if (streak > 1) {
    g.fillStyle = P.hotT;
    g.font = `800 44px ${DISP}`;
    g.fillText(t('{n} days in a row', { n: streak }), M, 1114);
  }

  g.fillStyle = alpha(P.text, 0.16);
  g.fillRect(M, 1160, W - 2 * M, 2);
  g.fillStyle = alpha(P.text, 0.7);
  g.font = `500 38px ${BODY}`;
  g.fillText(t('3 charts a day. No ticker, no date.'), M, 1222);
  g.fillStyle = P.hotT;
  g.font = `800 44px ${DISP}`;
  g.fillText(t('7tics.com/play'), M, 1282);
  return c;
}
