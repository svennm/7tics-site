// learn.mjs — "Learn to play": a practice chart for someone who has never traded, with each piece of the game
// explained when it first comes up. Nothing here is a script to follow: the player trades the chart as they like, and
// a card says what the thing in front of them is. A step is shown once, when its moment is there. Pure: no page.
//
// A step: { id, at(c), on, title, text, go }. `c` is what the page knows: { view, m } with `view` one of choose, aim,
// play, why, result and `m` the round. `on` is what the card points at (a CSS selector). `go`: the word on its button.

const inTrade = (c) => c.view === 'play' && c.m.in;

export const STEPS = [
  { id: 'candles', at: (c) => c.view === 'choose', on: '#stage', title: 'This is a price chart',
    text: 'Each bar is a candle: what the price did in one stretch of time, here 15 minutes. One in the colour of the “Go long” button ended higher than it began; one in the colour of “Go short” ended lower. The thin lines show how far the price reached on the way.' },
  { id: 'now', at: (c) => c.view === 'choose', on: '#stage', title: 'The chart stops at now',
    text: 'It is a real market, but you are not told which, or when. The right edge is the present: what comes after it, nobody at the time knew either. You decide with what you can see.' },
  { id: 'sides', at: (c) => c.view === 'choose', on: '#p-choose .three', title: 'Your first decision', go: 'Got it',
    text: 'Go long if you think the price will rise from here. Go short if you think it will fall. Stay out is a real answer too: nobody has to trade every chart. Pick one to go on.' },

  { id: 'plan', at: (c) => c.view === 'aim', on: '#stage', title: 'A trade is a plan of three lines',
    text: '“In here” is your entry: where you get in. “Wrong here” is your stop: the price at which you admit you were wrong and get out. “Target” is where you take the win. Drag any of them on the chart.' },
  { id: 'r', at: (c) => c.view === 'aim', on: '.planrow', title: 'What 1R means',
    text: 'R is how this game counts. 1R is what you lose when the stop is hit, however far away you put it. A target at 2R pays twice what you risked. You are scored in R, never in money.' },
  { id: 'why', at: (c) => c.view === 'aim', on: '#reasons', title: 'Say why, and you are in', go: 'Got it',
    text: 'Tap what you see. Breakout: the price pushes through a level. Pullback: a dip inside a move. Range edge: the price is at the edge of a sideways stretch. False break: it broke a level and came straight back. A reason the chart does not show is marked down; “Go in, no reason” is allowed.' },

  { id: 'waiting', at: (c) => c.view === 'play' && c.m.waiting, on: '#say', title: 'Your order waits', go: 'Got it',
    text: 'Your entry is away from the price, so the order waits for the price to come to it. If it never does, nothing is lost and nothing is judged.' },
  { id: 'live', at: inTrade, on: '.livebar', title: 'You are in',
    text: 'The candles now run on their own. The number on the left is your result so far, in R: it moves with every candle. The round slows down when the price comes near one of your lines.' },
  { id: 'ghost', at: inTrade, on: '#race', title: 'The ghost',
    text: 'A ghost took the same trade and follows one fixed rule. You are compared with it, so a lucky chart does not make you look good and an unlucky one does not make you look bad.' },
  { id: 'acts', at: inTrade, on: '#acts-trade', title: 'You can act at any time', go: 'Got it',
    text: 'Pause to think. Get out ends the trade now. Add to it puts more on, which only makes sense while the trade is working. You can also drag the stop on the chart: closer to keep a gain is fine, further away is marked down.' },
  { id: 'pause', at: (c) => c.view === 'play' && c.m.stage === 'paused', on: '#say', title: 'The round stops and asks', go: 'Got it',
    text: 'A few times the round stops: still the plan? Hold keeps everything as it is. It is a moment to think, not a sign that something is wrong.' },
  { id: 'out', at: (c) => c.view === 'play' && !c.m.in && !c.m.waiting && c.m.tries.length > 0 && c.m.stage !== 'paused', on: '#acts-out', title: 'You are out', go: 'Got it',
    text: 'That trade is over. You can try again on this chart or see the result. A third try at the same idea is marked down.' },
  { id: 'whyout', at: (c) => c.view === 'why', on: '#whys', title: 'Why did you get out?', go: 'Got it',
    text: 'You left by hand, so say why. The chart is checked for it: “at the target” with the price nowhere near it is marked down. “For comfort” is honest, and costs a little.' },

  { id: 'passed', at: (c) => c.view === 'result' && c.m.result?.passed, on: '.verdict', title: 'You stayed out',
    text: 'That is a real decision, and the game says whether there was something to take. To see the rest of the lesson, replay this chart and take a trade.' },
  { id: 'result', at: (c) => c.view === 'result' && !c.m.result?.passed, on: '.verdict', title: 'The result',
    text: 'This is what your trade made, in R, and under it what the ghost made from the same entry. “What mattered most” is about your decisions, not about the money.' },
  { id: 'rating', at: (c) => c.view === 'result', on: '#res-rating', title: 'Your rating',
    text: 'You start at 1200. The rating goes up for sound decisions and down for the mistakes the game names, whether or not the trade made money. This practice chart is not rated.' },
  { id: 'name', at: (c) => c.view === 'result', on: '.reveal', title: 'What it was',
    text: 'Only now are you told the market and the dates. Every day has three new charts, the same for everyone who plays.' },
  { id: 'done', at: (c) => c.view === 'result', on: '#p-result .two', title: 'That is the game', go: 'Done',
    text: 'The timeframe buttons, the drawing tools and More are there when you want them, and “How?” explains each. You do not need them to start.' },
];

// The step to show now: the first one not yet seen whose moment is there. null: nothing to say.
export function next(seen, c) {
  if (!c?.m) return null;
  return STEPS.find((s) => !seen.has(s.id) && s.at(c)) ?? null;
}
// Whether the step after `step` belongs to the same moment: its card says "Next" rather than its own word.
export const more = (seen, c, step) => !!next(new Set([...seen, step.id]), c);
