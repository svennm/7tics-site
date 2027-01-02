// more.mjs — what was known beside the chart, in the practice match's words (match_background.cpp, match_crowd.cpp,
// match_asset.cpp): who pays funding, how others were placed, what the options priced in, and whether the market
// behind a share or a metal was open. A round carries it as `more` (tools/daily/lib/background.mjs builds it from the
// published history of the round's real dates): lists of what changed and after how many played candles. Here are the
// sentences. General words only: no rate, no name, no date before the reveal. Context, not a signal, and no part of
// the rating. Pure: no page, no clock. The words go through i18n.mjs, so they come in the page's language.
import { t } from './i18n.mjs';

const CLASS = { stocks: 'Stocks', indexes: 'Indexes', metals: 'Metals', energy: 'Energy' };

// What a list says after `k` played candles: the values of its newest entry, or null when there is none.
function at(list, k) {
  let got = null;
  for (const e of list ?? []) {
    if (e[0] > k) break;
    got = e;
  }
  return got ? got.slice(1) : null;
}
const way = (v) => (v > 0 ? 'up' : v < 0 ? 'down' : 'flat');
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

// The kind of market, and its hours when they matter: "Stocks: its stock exchange is closed for the night". Said
// during the round, unlike the name. '' for a coin.
export function assetLine(more, k) {
  const name = CLASS[more?.cls];
  if (!name) return '';
  const why = at(more.hours, k)?.[0] ?? '';
  return why ? t('{name}: {why}', { name: t(name), why: t(why) }) : t(name);
}

function funding(more, k) {
  const f = at(more.fund, k);
  if (!f || f[0] === null) return null;
  if (f[0] === 0) return t('Neither side is paying the other.');
  const much = ['less than usual', 'about as much as usual', 'more than usual', 'far more than usual'][f[1]] ?? 'about as much as usual';
  return t('{who}, {much} for this market.', { who: t(f[0] > 0 ? 'Longs are paying shorts' : 'Shorts are paying longs'), much: t(much) });
}
function options(more, k) {
  const o = at(more.opt, k);
  if (!o || o[0] === null) return null;
  return t('They price in {what} for this market.', { what: t(o[0] > 0 ? 'a bigger move than usual' : o[0] < 0 ? 'a smaller move than usual' : 'about the usual move') });
}
function positions(more, k) {
  const p = at(more.pos, k);
  if (!p || p[0] === null) return null;
  const said = [];
  if (p[0] !== 2) said.push(t('open interest {oi}, price {px}', { oi: t(way(p[0])), px: t(way(p[1])) }));
  if (p[2] !== 2) said.push(t(p[2] > 0 ? 'more accounts long than usual' : p[2] < 0 ? 'fewer accounts long than usual' : 'about as many accounts long as usual'));
  return said.length ? `${cap(said.join(t('; ')))}.` : null;
}
function taking(more, k) {
  const b = at(more.take, k);
  if (!b || b[0] === null) return null;
  return t('Over the last hour {what} at the market.', { what: t(b[0] > 0 ? 'more was bought than sold' : b[0] < 0 ? 'more was sold than bought' : 'about as much was bought as sold') });
}

// The lines after `k` played candles: [{ key, label, text, none }]. `none`: nothing was published for it there.
export function lines(more, k) {
  if (!more) return [];
  const out = [], say = (key, label, text) => out.push({ key, label: t(label), text: text ?? t('Not stored for this stretch.'), none: text == null });
  const asset = assetLine(more, k);
  if (asset) say('market', 'Market', `${asset}.${more.cls === 'stocks' ? t(' Its company\u2019s report dates are not stored.') : ''}`);
  say('funding', 'Funding', funding(more, k));
  say('positions', 'Positions', positions(more, k));
  const flow = taking(more, k);
  if (flow) say('flow', 'Flow', flow);
  say('options', 'Options', options(more, k));
  say('reports', 'Reports', null);   // no schedule of reports is stored on the website: said, so nobody takes silence for "none"
  return out;
}

// Whether anything there is to read: a round from before the figures were published has only "not stored".
export const any = (more, k) => lines(more, k).some((l) => !l.none);

// The keys of the lines that read differently after `k` candles than after `was`.
export function changed(more, was, k) {
  const a = new Map(lines(more, was).map((l) => [l.key, l.text]));
  return lines(more, k).filter((l) => a.get(l.key) !== l.text).map((l) => l.key);
}

// At the reveal: what the funding that fell due would have done to the result. Arithmetic, never whether the player
// had it in mind. `due`: [candles played, who paid as shown, the share of the position's value]; `marks`: the round's
// fills, each { kind, side, at, px, qty } with `at` counted from the first candle of the history.
export function fundingTold(due, marks, hist) {
  if (!due) return '';
  let cost = 0, qty = 0, px = 0, from = 0, n = 0, traded = false;
  for (const m of marks ?? []) {
    if (m.kind === 'ghost_out') continue;
    const k = m.at - hist;
    if (qty > 0) {
      const side = m.side === 'long' ? 1 : -1;
      for (const [at2, pays, paid] of due) {
        if (at2 > from && at2 <= k) cost += pays * side * paid * px * qty, n += 1;
      }
    }
    qty = m.kind === 'out' ? 0 : qty + m.qty;
    px = m.px;
    from = k;
    traded = true;
  }
  if (!traded) return '';
  if (n === 0) return t('No funding fell due while you were in.');
  if (Math.abs(cost) < 0.05) return t('The funding due while you were in was under 0.05R: it did not matter.');
  return t(cost > 0 ? 'The funding due while you were in would have cost you {r}R; your result leaves it out.' : 'The funding due while you were in would have earned you {r}R; your result leaves it out.', { r: Math.abs(cost).toFixed(2) });
}
