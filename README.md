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

A chart game: three real charts a day with the name, the date and the price disguised. Long, short or skip, set a
stop and a target, watch 60 candles play out, then the reveal. One set for every day of the year, the same for
everyone; a day starts at the player's own midnight.

- `public/play.html`, `public/assets/play/` — the page. `engine.mjs` holds every rule (fills, the bot, scoring,
  streaks) and is shared by the page, the generator and the tests.
- `data/daily/<year>/MM-DD.json` — the sets, 366 a year. They are not under `public/`: a day is only served by
  `GET /api/daily/YYYY-MM-DD`, and only once that date has begun somewhere on earth.
- `tools/daily/` — the generator. It downloads Binance's public monthly 15-minute futures candles (checksums
  verified), joins them into 1h and 4h, and picks the year with a seeded rule that reads only the candles a player is
  shown. The same seed and the same history give the same year.
- `tools/daily/lib/lore.mjs` — the dated notes shown at the reveal ("the week ftx collapsed"). Edit freely; they are
  attached after the pick and never change which charts are chosen.
- Records (streak, results) are kept in the browser's `localStorage`. There are no accounts.

Build a year (about three minutes the first time; downloads are cached in `tools/daily/.cache`):

```bash
npm run daily:build -- --year 2028 --through 2027-11
```

`--through` is the last month of history to use. A year with no folder of its own is served the newest earlier one,
so the game keeps running if a new year is not built in time. Behind an HTTPS proxy, run it with
`NODE_USE_ENV_PROXY=1`.

## Deploy

Push to `main` → Railway auto-deploys → Cloudflare DNS routes `7tics.com`.
