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

The account store's Postgres tests are skipped unless `TEST_DATABASE_URL` names an empty database:

```bash
TEST_DATABASE_URL=postgres://user@localhost:5432/play_test npm test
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
- Records (the rounds, and from them the streak and the rating) are kept in the browser's `localStorage`. Everyone
  plays as a guest first, and a guest's record stays on that one device. The rating is worked out again from the
  rounds each time, never stored.
- **Accounts** are optional, and only there when the server has a database (see below). Signing up takes a username
  and a password, nothing else; from then on the finished rounds are also kept on the server, and are there on
  every device the player logs in on.
  - `public/assets/play/account.mjs` holds the rules the page and the server share: what a name and a password may
    be, what a record may hold (`clean`), and how the records of two devices become one (`merge`): every round of
    both, and of two plays of one chart the earlier stands, so a chart cannot be played again elsewhere for a
    better result.
  - `lib/account-api.mjs` is `/api/account`: sign up, log in, log out, change password, delete, and the record.
    Passwords are kept as scrypt hashes with their own salt; a session is 32 random bytes in an `HttpOnly`,
    `SameSite=Lax` cookie (`Secure` over https) and the store holds only its SHA-256. Tries are limited per visitor
    and per name. There is no email, so a forgotten password cannot be reset.
  - `lib/account-store.mjs` keeps players, sessions and records: in Postgres (tables `play_users`,
    `play_sessions`, `play_records`, made on first use) or in memory for tests.
  - In the browser, `store.owner` says whose rounds it holds. A guest's rounds join the account on sign up or log
    in; logging out leaves the browser an empty guest; another player's rounds are never merged in.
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

Accounts for the daily need a Postgres database: add one to the Railway project and give this service its
connection string as `DATABASE_URL`. Without `DATABASE_URL` the site runs as before: no accounts are offered and
everyone plays as a guest. `PLAY_ACCOUNTS=memory` keeps accounts in memory instead, for trying the site locally
(they are gone when the server stops).
