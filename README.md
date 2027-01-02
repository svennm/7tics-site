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
- `chart.mjs` is looked at as the practice match's chart is (its `match_look` and `match_plan_draw`): the wheel or
  two fingers zoom, a drag on the empty chart moves it, two taps put it back, and nothing right of now can be
  reached. The played chart switches to the longer timeframes the round came with (buttons in its corner, the `,`
  and `.` keys), and on a wide screen up to two of them stand beside it. The plan is one box: a line is dragged
  alone, the inside moves the whole plan. None of this reaches the round.
- Drawing (the match's `match_ink`): a level, a trend line or a box, from the buttons in the chart's corner or the
  V, T and B keys; Z takes the last change back, E cleans the chart. A drawing sits at a candle and a price, so it
  stays put in every timeframe and is shown on the charts beside. These do reach the round, as they do in the
  match: in a trade it slows near them and stops to ask when the price gets to one (`lineGap`, `setLines` and the
  `at_mark` moment in `match.mjs`, from `match_pace.cpp`). The marks are written into the record of a half-played
  round (`lines` steps), so it comes back the same after a reload.
- The reason is a sentence, as in the match: one tap on a reason goes in with it; held down, or with shift, it only
  joins the sentence, up to three. Only the four setups with a fixed definition are offered.
- A round's longer timeframes are in its `wide`: for each, 48 closed candles from before the round's first
  (`older`), the part of the long candle the round begins in that had already passed (`head`), and how the round's
  own candles fall into long ones (`k`, `off`). The page joins everything after that from the candles that have
  ended, so a long candle never holds anything later than now. A round whose market does not reach back far enough
  has fewer timeframes, and the practice match's shorter-than-played timeframes are not there: the sets are built
  from 15-minute candles.
- More (the M key): what a desk would know beside the chart, as the match keeps it (`match_background.cpp`,
  `match_crowd.cpp`, `match_asset.cpp`). A round carries it as `more`, built by `tools/daily/lib/background.mjs`
  from the published history of the round's real dates and the eight weeks before them: who pays funding and whether
  that is more than usual for this market (Binance's settlements), open interest against the price, how many
  accounts are long and who was taking over the last hour (Binance's five-minute positions figures), the volatility
  the options priced in (Deribit's DVOL, Bitcoin and Ethereum only), and for a TradFi market its class and whether
  the market behind it is open (`lib/hours.mjs`: the New York exchange's hours and holidays, and the futures' hours
  for metals and energy). A figure counts only from when it was published and for as long as the match lets it;
  "usual" is always against what had been published before. During the round only general words are shown
  (`more.mjs` makes the sentences), so nothing gives the name or the date away; the numbers are in `truth.facts` for
  the reveal, with `truth.due`: the settlements that fell due, from which the page says what funding would have cost
  the trade. On a wide screen the panel stands under the charts beside; elsewhere it opens as a sheet and the round
  waits. None of it reaches the round or the rating.
- On a narrow screen one longer timeframe can be put under the played chart (the button with two panes), each with
  its own timeframe buttons.
- "Learn to play" (`learn.mjs`): a practice chart with a card for each piece of the game as it first comes up,
  for someone who has never traded. It is `data/daily/<year>/lesson.json`, one 15-minute round on Bitcoin or
  Ethereum shown the right way up, picked after the year from candles none of its rounds uses, served by
  `GET /api/daily/lesson`. Never rated, never recorded. `/play?learn` opens it directly.
- Not on the website yet: the match's other drawing tools (rays, channels, notes), "wrong if", reasons in the
  player's own words, and the reveal's deeper pages. Not in More: scheduled reports and company results (the match
  builds its calendar from the agencies' own pages; nothing here reads them, so the panel says "not stored" rather
  than "none"), and dealer gamma. Not on it by choice: event days, shuffled charts, boss rounds, and rounds dealt
  by what the player got wrong. The website
  adds nothing to the rules; what it adds is pacing around them (a short breath after a trade closes, the clock waits
  while a line is held, a half-played round comes back after a reload).
- `tests/daily-reference.test.mjs` replays 640 scripted rounds (240 of them with marks on the chart) and compares every step with what the C++ rules said
  for the same steps (`tests/fixtures/match-reference.json.gz`, on made-up charts). It fails when a rule here is no
  longer the same rule. The fixture was written by compiling the C++ rule files with a small driver and playing the
  same steps through both; to renew it after a rule change, do that again against the new commit.
- `data/daily/<year>/MM-DD.json` — the sets, 366 a year. They are not under `public/`: a day is only served by
  `GET /api/daily/YYYY-MM-DD`, and only once that date has begun somewhere on earth.
- `tools/daily/` — the generator. It downloads Binance's public monthly 15-minute futures candles (checksums
  verified), joins them into 1h and 4h, and picks the year with a seeded rule that reads only the candles a player is
  shown. The same seed and the same history give the same year. To build the year again from the same months (so
  that no round changes), pass the month the manifest names: `--through 2026-11`.
- `tools/card/play.html` — the picture a chat app or X shows for a link to `/play` (`public/assets/play/og.png`):
  the page at 1200 by 630, photographed in a browser. After changing it, change the `?v=` on the page's `og:image`
  too: those apps keep a picture by its address.
- `tools/daily/lib/lore.mjs` — the dated notes shown at the reveal ("the week ftx collapsed"). Edit freely; they are
  attached after the pick and never change which charts are chosen.
- The markets are the `MARKETS` list in `tools/daily/build.mjs`: BTC, ETH and HYPE, other liquid crypto, and Binance's
  TradFi perpetuals (gold, silver, copper, crude oil, natural gas, QQQ, SPY and large stocks). No meme coins. Each
  has a whole-number `weight`: how often it comes first when a round is picked. A TradFi chart is drawn without
  Saturday and Sunday (UTC), when those contracts barely trade; its `truth.kind` is `tradfi`.
- The daily is in English at `/play` and in French at `/jouer`: the same page, the same game, the same record.
  `play.html` and the code are written in English, once. French is looked up by the English:
  `public/assets/play/fr.mjs` is the dictionary (the page's words, the lesson, More, the account, and what the
  year's files carry in English: market hours, facts, notes, the few market names that are words), and `i18n.mjs`
  puts it in: `t('…')` in the code, and for the page's own markup a walk over its text when it opens. What a round
  says comes from the rules file, `match.mjs`, which is a port and is not touched: `match-fr.mjs` has the same
  sentences in French, chosen by the same conditions. The server writes a French head into `/jouer`
  (`lib/play-fr.mjs`: title, description, address, and its own link picture `og-fr.png`, made by
  `tools/card/play.html?lang=fr`), because what builds a link preview runs no script. A first visit to `/play` from
  a French browser goes to `/jouer`; the FR / EN switch in the top bar goes to the other page and the device keeps
  the choice. The mail to reset a password is in the language of the page it was asked on.
  To add a sentence: write it in English where it is used, and its French in `fr.mjs` (in `match-fr.mjs` for one
  of the round's). `tests/daily-french.test.mjs` fails on any sentence of the page or the code without French, on a
  fact, note or hours phrase of the year's files it cannot say in French, and on a round that says something in one
  language and not the other, or with other numbers.
- `public/assets/play/play.css` holds every colour, as tokens, in three skins (`gold`, the default, `ocean`,
  `paper`). The colours button in the top bar cycles them; `/play?skin=ocean` opens one. `theme.mjs` hands the same
  tokens to the chart, the share card and the confetti. What a colour means is the same in every skin: gold is the
  player and the one main button of a screen, green and red are up and down (long and short, won and lost), and blue
  is the ghost and nothing else.
- The page's three typefaces are its own files in `public/assets/play/fonts/` (each with its Open Font License):
  Anybody for names and numbers, Instrument Sans for sentences, JetBrains Mono for prices. The page asks no other
  site for a font. The plus, minus and times signs of the display face come from Instrument Sans, by a
  `unicode-range` rule at the top of `play.css`, because Anybody draws them small.
- Records (the rounds, and from them the streak and the rating) are kept in the browser's `localStorage`. Everyone
  plays as a guest first, and a guest's record stays on that one device. The rating is worked out again from the
  rounds each time, never stored.
- **Accounts** are optional, and only there when the server has a database (see below). Signing up takes an email,
  a username and a password; from then on the finished rounds are also kept on the server, and are there on every
  device the player logs in on, with the username or the email.
  - `public/assets/play/account.mjs` holds the rules the page and the server share: what an email, a name and a
    password may be, what a record may hold (`clean`), and how the records of two devices become one (`merge`):
    every round of both, and of two plays of one chart the earlier stands, so a chart cannot be played again
    elsewhere for a better result.
  - `lib/account-api.mjs` is `/api/account`: sign up, log in, log out, change password, change email, forgot and
    reset, delete, and the record. Passwords are kept as scrypt hashes with their own salt; a session is 32 random
    bytes in an `HttpOnly`, `SameSite=Lax` cookie (`Secure` over https) and the store holds only its SHA-256. Tries
    are limited per visitor, per name and per email.
  - A forgotten password is reset through a link mailed to the account's email (`lib/mailer.mjs`, see Deploy). The
    link works once, for an hour, and the store holds only the SHA-256 of its token. The token is after a `#`
    (`/play#reset=…`), so it reaches neither the server's log nor any other site. Asking for a link answers the
    same whether or not the email has an account. A new password logs every other device out; a new password or a
    new email ends the links already mailed. The email is not verified at sign-up: a mistyped one cannot be reset
    until the player changes it in the account sheet.
  - `lib/account-store.mjs` keeps players, sessions, resets and records: in Postgres (tables `play_users`,
    `play_sessions`, `play_resets`, `play_records`, made on first use) or in memory for tests.
  - In the browser, `store.owner` says whose rounds it holds. A guest's rounds join the account on sign up or log
    in; logging out leaves the browser an empty guest; another player's rounds are never merged in.
- The sets hold the answers (`truth`) and the candles still to come. The API keeps a future day back, but the files
  are in this repository: while it is public, anyone can read ahead. So: no prizes and no rankings on top of this
  game unless the future days are moved somewhere private first.

Build a year (about twenty minutes the first time, most of it the thirty thousand small files of the rounds'
backgrounds; downloads are cached in `tools/daily/.cache`, and a second run takes a few minutes):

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

Resetting a forgotten password needs a way to send mail. The site uses [Resend](https://resend.com) over its HTTP
API; set both of these on the service:

- `RESEND_API_KEY`: the key of a Resend account.
- `MAIL_FROM`: who the mail is from, for example `7tics <play@7tics.com>`. The domain has to be verified in that
  Resend account first (it gives DNS records to add in Cloudflare).

Without both, accounts still work and the page does not offer "forgot your password?". `SITE_URL` is the address
the mailed link points at (default `https://7tics.com`). `PLAY_MAIL=log` prints each mail to the console instead of
sending it, for trying the site locally only: whoever reads that log can use the link.

With accounts the site holds personal data (each player's email), which it did not before.
