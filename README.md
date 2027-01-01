# 7tics.com

AI-native quant portfolio. Live trading systems + agent ops.

## Run locally

```bash
npm install
npm run dev
```

Open `http://localhost:3000`.

## Test

```bash
npm test
```

## The daily (`/play`)

A chart game: three real charts a day with the name, the date and the price disguised. Long, short or stay out; an
entry, a stop, a target and a reason; then the chart runs candle by candle (84 of them) while the trade is worked:
hold, move the stop, add, get out and say why. A ghost with the same entry and stop races beside by a rule named
before the start. At the reveal the round is judged on how it was decided, three quarters, and how it came out, one
quarter, and a rating moves. One set for every day of the year, the same for everyone; a day starts at the player's
own midnight.

- `public/play.html`, `public/assets/play/` — the page. `match.mjs` holds the round and every rule of it: the fills,
  the ghosts, the faults, the score, the rating, what the reveal says. They are the rules of the practice match being
  built for voldesk, ported rule for rule from its C++ at `feat/runs` `d69ce98d`; a change to a rule there has to be
  made here too. `engine.mjs` holds what the generator shares with the page (a typical candle, the kind of market,
  where a stop starts, dates and streaks).
- Not on the website, by choice: other timeframes beside the chart, drawings, event days, the options and positions
  background, shuffled charts, boss rounds, lessons, and rounds dealt by what the player got wrong. The website
  adds nothing to the rules; what it adds is pacing around them (a short breath after a trade closes, the clock waits
  while a line is held, a half-played round comes back after a reload).
- `tests/daily-reference.test.mjs` replays 400 scripted rounds and compares every step with what the C++ rules said
  for the same steps (`tests/fixtures/match-reference.json.gz`, on made-up charts). It fails when a rule here is no
  longer the same rule. The fixture was written by compiling the C++ rule files with a small driver and playing the
  same steps through both; to renew it after a rule change, do that again against the new commit.
- `data/daily/<year>/MM-DD.json` — the sets, 366 a year. They are not under `public/`: a day is only served by
  `GET /api/daily/YYYY-MM-DD`, and only once that date has begun somewhere on earth.
- `tools/daily/` — the generator. It downloads Binance's public monthly 15-minute futures candles (checksums
  verified), joins them into 1h and 4h, and picks the year with a seeded rule that reads only the candles a player is
  shown. The same seed and the same history give the same year.
- `tools/daily/lib/lore.mjs` — the dated notes shown at the reveal ("the week ftx collapsed"). Edit freely; they are
  attached after the pick and never change which charts are chosen.
- The markets are the `MARKETS` list in `tools/daily/build.mjs`: BTC, ETH and HYPE, other liquid crypto, and Binance's
  TradFi perpetuals (gold, silver, copper, crude oil, natural gas, QQQ, SPY and large stocks). No meme coins. Each
  has a whole-number `weight`: how often it comes first when a round is picked. A TradFi chart is drawn without
  Saturday and Sunday (UTC), when those contracts barely trade; its `truth.kind` is `tradfi`.
- `public/assets/play/play.css` holds every colour, as tokens, in three skins (`gold`, the default, `ocean`,
  `paper`). The palette button in the top bar cycles them; `/play?skin=ocean` opens one. `theme.mjs` hands the same
  tokens to the chart, the share card and the confetti.
- Records (the rounds, and from them the streak and the rating) are kept in the browser's `localStorage`, on that
  one device. There are no accounts, and the rating is worked out again from the rounds each time, never stored.
- The sets hold the answers (`truth`) and the candles still to come. The API keeps a future day back, but the files
  are in this repository: while it is public, anyone can read ahead. So: no prizes and no rankings on top of this
  game unless the future days are moved somewhere private first.

Build a year (about three minutes the first time; downloads are cached in `tools/daily/.cache`):

```bash
npm run daily:build -- --year 2028 --through 2027-11
```

`--through` is the last month of history to use. A year with no folder of its own is served the newest earlier one,
so the game keeps running if a new year is not built in time. Behind an HTTPS proxy, run it with
`NODE_USE_ENV_PROXY=1`.

## Deploy

Push to `main` → Railway auto-deploys → Cloudflare DNS routes `7tics.com`.
