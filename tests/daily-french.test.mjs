// The daily in French: /jouer. The page and the code are written in English; French is looked up by the English
// (public/assets/play/fr.mjs), and what a round says has French twins of the rules' sentences (match-fr.mjs). These
// tests are what keeps the two languages together: a sentence added in English and not in French fails here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import vm from 'node:vm';
import * as M from '../public/assets/play/match.mjs';
import * as Fr from '../public/assets/play/match-fr.mjs';
import * as I from '../public/assets/play/i18n.mjs';
import * as More from '../public/assets/play/more.mjs';
import { FR, FR_HTML, FR_HEAD, frFact } from '../public/assets/play/fr.mjs';
import { STEPS } from '../public/assets/play/learn.mjs';
import { LORE, NAMES } from '../tools/daily/lib/lore.mjs';
import { frenchPage } from '../lib/play-fr.mjs';
import { resetMail } from '../lib/account-api.mjs';
import { apply, madeUp } from './lib/reference.mjs';
import { gunzipSync } from 'node:zlib';

const at = (p) => new URL(`../${p}`, import.meta.url);
const read = (p) => readFileSync(at(p), 'utf8');
const PAGE = read('public/play.html');
const norm = (s) => s.replace(/\s+/g, ' ').trim();
const unesc = (s) => s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&nbsp;/g, '\u00a0')
  .replace(/&ldquo;/g, '“').replace(/&rdquo;/g, '”').replace(/&rsquo;/g, '’').replace(/&hellip;/g, '…').replace(/&ndash;/g, '–').replace(/&mdash;/g, '—');
const inFrench = (fn) => {
  I.setLang('fr');
  try {
    return fn();
  } finally {
    I.setLang('en');
  }
};
// The year's rounds, and the chart the lesson is practised on.
const rounds = () => {
  const out = [];
  for (const f of readdirSync(at('data/daily/2027'))) {
    if (!f.endsWith('.json')) continue;
    const d = JSON.parse(read(`data/daily/2027/${f}`));
    if (Array.isArray(d.rounds)) out.push(...d.rounds);
    else if (d.truth && d.bars) out.push(d);
  }
  return out;
};

// ---- which language

test('/jouer is French and /play English; /play goes to /jouer for a device that chose French, or a French browser on a first visit', () => {
  const pick = (path, asked, stored, browser) => I.pickLang({ path, asked, stored, browser });
  assert.deepEqual(pick('/jouer', null, null, 'en-US'), { lang: 'fr', go: null });
  assert.deepEqual(pick('/jouer', null, 'en', 'en-US'), { lang: 'fr', go: null }, 'the address says which');
  assert.deepEqual(pick('/play', null, null, 'en-US'), { lang: 'en', go: null });
  assert.deepEqual(pick('/play', null, null, 'fr-CA'), { lang: 'en', go: '/jouer' }, 'a first visit from a French browser');
  assert.deepEqual(pick('/play', null, 'en', 'fr-FR'), { lang: 'en', go: null }, 'who chose English stays');
  assert.deepEqual(pick('/play', null, 'fr', 'en-US'), { lang: 'en', go: '/jouer' });
  assert.deepEqual(pick('/play/', 'fr', 'en', 'en'), { lang: 'en', go: '/jouer' }, 'asked for in the address');
  assert.deepEqual(pick('/play', 'en', 'fr', 'fr'), { lang: 'en', go: null });
  assert.deepEqual(pick('/somewhere/index.html', null, null, 'fr'), { lang: 'fr', go: null }, 'a copy of the page is one address for both');
  assert.deepEqual(pick('/somewhere/index.html', 'de', 'xx', 'de-DE'), { lang: 'en', go: null });
  assert.deepEqual(pick('/play', null, null, 'frr'), { lang: 'en', go: null }, 'Northern Frisian is not French');
});

test('the script in the head of the page decides as pickLang does, before anything is painted', () => {
  const src = /\/\/ The language\.[\s\S]*?<\/script>/.exec(PAGE)[0].replace('</script>', '');
  const run = (path, search, stored, browser, lang = 'en') => {
    const went = [], classes = new Set();
    const location = { pathname: path, search, hash: '#reset=abc', replace: (to) => went.push(to) };
    const html = { lang, classList: { add: (c) => classes.add(c), remove: (c) => classes.delete(c) } };
    vm.runInNewContext(src, { location, URLSearchParams, navigator: { language: browser }, document: { documentElement: html },
      localStorage: { getItem: () => stored }, setTimeout: () => 0 });
    return { lang: html.lang, go: went[0] ?? null, waits: classes.has('i18n-wait') };
  };
  for (const path of ['/play', '/play/', '/jouer', '/copy/index.html']) {
    for (const asked of [null, 'fr', 'en', 'de']) {
      for (const stored of [null, 'fr', 'en', 'zz']) {
        for (const browser of ['en-US', 'fr', 'fr-CA', 'de-DE', '']) {
          const want = I.pickLang({ path, asked, stored, browser });
          const got = run(path, asked ? `?lang=${asked}` : '', stored, browser, path === '/jouer' ? 'fr' : 'en');   // the server writes lang="fr" into /jouer
          const what = JSON.stringify({ path, asked, stored, browser });
          assert.equal(got.go === null ? null : got.go.replace(/[?#].*$/, ''), want.go, what);
          if (!want.go) assert.equal(got.lang, want.lang, what);
          assert.equal(got.waits, !want.go && want.lang === 'fr', `a French page waits for its words: ${what}`);
        }
      }
    }
  }
  assert.equal(run('/play', '?learn&lang=fr&skin=ocean', null, 'en').go, '/jouer?learn&skin=ocean#reset=abc', 'what else the address carried goes along');
  assert.equal(run('/play', '?lang=fr', null, 'en').go, '/jouer#reset=abc');
  assert.equal(run('/play', '', 'fr', 'en').go, '/jouer#reset=abc');
});

// ---- every word of the page

// The page's text as a browser has it: what is between the tags, and the attributes a reader meets.
function pageWords(html) {
  const body = html.slice(html.indexOf('<body')).replace(/<script[\s\S]*?<\/script>/g, '').replace(/<!--[\s\S]*?-->/g, '');
  const blocks = [...body.matchAll(/<(\w+)[^>]*\sdata-t="([^"]+)"[^>]*>([\s\S]*?)<\/\1>/g)].map((m) => ({ key: m[2], all: m[0] }));
  let rest = body;
  for (const b of blocks) rest = rest.replace(b.all, '');
  const texts = rest.split(/<[^>]+>/).map((s) => norm(unesc(s))).filter(Boolean);
  const attrs = [...rest.matchAll(/\s(?:aria-label|title|placeholder|alt)="([^"]*)"/g)].map((m) => norm(unesc(m[1]))).filter(Boolean);
  return { texts, attrs, blocks: blocks.map((b) => b.key) };
}
// What is the same in both languages: names, numbers, signs, keys of the keyboard.
const SAME = new Set(['7tics', 'daily', 'FR', 'EN', 'Français', 'Passer en français', 'voldesk', 'TradFi', 'Long', 'Short', 'Stop', 'Auto', 'Funding', 'Options', 'Positions',
  'R', '1R', '2R', '3R', 'M', 'V', 'T', 'B', 'Z', 'E', 'Esc', 'long', 'short', 'Z', 'Ghost', 'OK']);
const same = (s) => SAME.has(s) || !/[A-Za-zÀ-ÿ]{2,}/.test(s.replace(/\b\d+[a-zA-Z]\b/g, ''));

test('every word the page is written with has its French', () => {
  const { texts, attrs, blocks } = pageWords(PAGE);
  assert.ok(texts.length > 150 && attrs.length > 20, `the page was read: ${texts.length} texts, ${attrs.length} attributes`);
  const none = [...new Set([...texts, ...attrs])].filter((s) => !(s in FR) && !same(s));
  assert.deepEqual(none, [], 'in play.html and not in fr.mjs');
  assert.deepEqual(blocks.sort(), Object.keys(FR_HTML).sort(), 'each paragraph marked data-t has its French, and each French paragraph its place');
  assert.ok(FR[norm(unesc(/<title>([^<]*)<\/title>/.exec(PAGE)[1]))], 'the title');
});

// The sentences in the code: what is given to t() and tn() as it is written.
function codeWords(src) {
  const out = [];
  const lit = /'((?:[^'\\\n]|\\.)*)'|"((?:[^"\\\n]|\\.)*)"/y;
  for (const m of src.matchAll(/(?:(?<![\w.$])|(?<=\bI\.))tn?\(/g)) {
    let i = m.index + m[0].length, depth = 1, tick = false;
    while (i < src.length && depth > 0) {
      const ch = src[i];
      if (tick) {
        if (ch === '\\') i++;
        else if (ch === '`') tick = false;
        i++;
        continue;
      }
      if (ch === '`') tick = true;
      else if (ch === '(') depth++;
      else if (ch === ')') depth--;
      else if (ch === "'" || ch === '"') {
        lit.lastIndex = i;
        const got = lit.exec(src);
        if (got) {
          out.push((0, eval)(got[0]));   // the string as the code has it
          i = lit.lastIndex;
          continue;
        }
      }
      i++;
    }
  }
  return out;
}
// In a file that takes t in by that name, a variable called t hides it, and the page stops at the first sentence.
test('nothing else in the code is called t where the sentences are asked for as t()', () => {
  const MAKES_T = [/\b(?:const|let|var)\s+t\b/, /\b(?:const|let|var)\s[^;\n]*?,\s*t\s*=[^=>]/, /\(\s*t\s*(?:,[^()]*)?\)\s*=>/, /\([^()]*,\s*t\s*\)\s*=>/, /(?<![\w.$])t\s*=>/,
    /for\s*\(\s*(?:const|let)\s+t\s+of/, /function\s*\w*\s*\((?:[^)]*,\s*)?t\s*[,)=]/, /^\s+\w+\((?:[^)]*,\s*)?t(?:\s*,[^)]*)?\)\s*\{/];
  let checked = 0;
  for (const f of readdirSync(at('public/assets/play')).filter((n) => n.endsWith('.mjs'))) {
    const src = read(`public/assets/play/${f}`);
    if (!/^(?:import \{[^}]*\bt\b[^}]*\} from '\.\/i18n\.mjs'|const \{[^}]*\bt\b[^}]*\} = I);/m.test(src)) continue;
    checked++;
    src.split('\n').forEach((line, i) => {
      if (/^(?:import|const) \{[^}]*\bt\b/.test(line)) return;
      for (const re of MAKES_T) assert.ok(!re.test(line), `${f}:${i + 1} makes its own t: ${line.trim()}`);
    });
  }
  assert.ok(checked >= 3, `files that take t in: ${checked}`);
  for (const re of MAKES_T.slice(0, 7)) assert.ok(['const t = 1;', 'let a = 1, t = 2;', 'x.map((t) => t.id)', 'x.reduce((a, t) => a + t, 0)', 'x.map(t => t.id)', 'for (const t of x) {}', 'function f(a, t) {}'].some((l) => re.test(l)));
});

test('every sentence the code says has its French', () => {
  let all = 0;
  for (const f of ['app.mjs', 'more.mjs', 'chart.mjs', 'card.mjs']) {
    const said = codeWords(read(`public/assets/play/${f}`));
    all += said.length;
    assert.deepEqual([...new Set(said)].filter((s) => !(s in FR) && !same(s)), [], `in ${f} and not in fr.mjs`);
  }
  assert.ok(all > 200, `the code was read: ${all}`);
  for (const s of STEPS) for (const w of [s.title, s.text, s.go ?? 'Got it']) assert.ok(w in FR, `the lesson: ${w}`);
  for (const w of ['Next', 'Got it', 'breakout', 'pullback', 'range edge', 'false break', 'long', 'short']) assert.ok(w in FR, w);
});

test('a French sentence takes the same things in as its English, and is set as French is', () => {
  const holes = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
  for (const [en, fr] of [...Object.entries(FR), ...Object.entries(FR_HTML)]) {
    if (!(en in FR_HTML)) assert.deepEqual(holes(fr), holes(en), en);
    assert.ok(!/[A-Za-zÀ-ÿ]'[A-Za-zÀ-ÿ]/.test(fr), `a typewriter apostrophe: ${fr}`);
    assert.ok(!/[^\u00a0][;?!»]/.test(fr.replace(/^[;?!]/, '')), `no space that holds before ; ? ! »: ${fr}`);
    assert.ok(!/[^\u00a0\d]:(?!\d)/.test(fr.replace(/^:/, '')), `no space that holds before a colon: ${fr}`);
    assert.ok(!/«[^\u00a0]/.test(fr), `no space that holds after «: ${fr}`);
    assert.ok(!/"/.test(fr.replace(/<[^>]*>/g, '')), `typewriter quotes: ${fr}`);
    assert.equal(fr, fr.trim() === fr || /^[\u00a0 ]/.test(fr) || en !== en.trim() ? fr : null, en);
  }
  assert.equal(I.tn(0, '{n} round saved to your account.', '{n} rounds saved to your account.'), '0 rounds saved to your account.');
  inFrench(() => {
    assert.equal(I.tn(0, '{n} round saved to your account.', '{n} rounds saved to your account.'), '0 manche enregistrée sur votre compte.', 'none is singular in French');
    assert.equal(I.tn(1, '{n} round saved to your account.', '{n} rounds saved to your account.'), '1 manche enregistrée sur votre compte.');
    assert.equal(I.tn(2, '{n} round saved to your account.', '{n} rounds saved to your account.'), '2 manches enregistrées sur votre compte.');
    assert.equal(I.t('{side} because of {list}', { side: 'Long', list: I.list(['cassure', 'repli', 'bord de range']) }), 'Long sur cassure, repli et bord de range');
    assert.equal(I.t('not a sentence of the game'), 'not a sentence of the game', 'what has no French is said in English');
    assert.ok(I.missing.has('not a sentence of the game'), 'and is noted');
    I.missing.delete('not a sentence of the game');
  });
});

test('dates and timeframes are written the French way', () => {
  assert.equal(I.prettyDay('2027-01-02'), 'Saturday, Jan 2, 2027');
  assert.equal(I.shortDay('2027-03-01'), 'Mar 1');
  assert.equal(I.prettyRange('2024-03-05T00:00:00Z', '2024-03-08T12:00:00Z'), 'Mar 5 – Mar 8, 2024');
  assert.equal(I.tfCandles('15m'), '15m candles');
  inFrench(() => {
    assert.equal(I.prettyDay('2027-01-02'), 'Samedi 2 janv. 2027');
    assert.equal(I.prettyDay('2027-08-01'), 'Dimanche 1er août 2027');
    assert.equal(I.shortDay('2027-03-01'), '1er mars');
    assert.equal(I.prettyRange('2024-03-05T00:00:00Z', '2024-03-08T12:00:00Z'), '5 mars – 8 mars 2024');
    assert.equal(I.prettyRange('2023-12-30T00:00:00Z', '2024-01-02T00:00:00Z'), '30 déc. 2023 – 1er janv. 2024');
    assert.equal(I.prettyRange('2024-03-05T00:00:00Z', '2024-03-05T21:00:00Z'), '5 mars 2024');
    assert.deepEqual(['15m', '1h', '4h', '1d'].map(I.tfCandles), ['bougies 15\u00a0min', 'bougies 1\u00a0h', 'bougies 4\u00a0h', 'bougies 1\u00a0j']);
    for (const tf of ['15m', '1h', '4h']) assert.equal(I.t(`${tf} candles`), I.tfCandles(tf), 'as the page has it before a day is loaded');
    assert.deepEqual(['15m', '1h', '4h', '1d'].map(I.tfShort), ['15m', '1h', '4h', '1j']);
  });
});

// ---- what the year's files carry in English

test('every fact, every note and every name of the year is said in French', () => {
  const all = rounds();
  assert.ok(all.length > 1000, `the year was read: ${all.length}`);
  const facts = new Set(), notes = new Set(), names = new Set();
  for (const r of all) {
    for (const f of r.truth.facts ?? []) facts.add(f);
    if (r.truth.note) notes.add(r.truth.note);
    names.add(r.truth.name);
  }
  assert.ok(facts.size > 500);
  const digits = (s) => (s.match(/\d+(?:\.\d+)?/g) ?? []).sort();
  for (const f of facts) {
    const fr = frFact(f);
    assert.ok(fr, `no French for: ${f}`);
    assert.deepEqual(digits(fr), digits(f), `the same numbers: ${f}`);
    assert.ok(!/\b(the|at|of|paid|for|each|more than|days|before|hour|year|candles|bought|sold)\b/.test(fr), `English left in: ${fr}`);
  }
  assert.equal(frFact('Something else.'), null);
  assert.equal(inFrench(() => I.fact('Something else.')), 'Something else.', 'a sentence it does not know is left as it is');
  for (const n of new Set([...notes, ...LORE.map((l) => l.text)])) assert.ok(n in FR, `no French for the note: ${n}`);
  // A name that is an English word has a French one; a name that is a name stays. A new market is one or the other.
  const KEPT = ['Bitcoin', 'Ethereum', 'Hyperliquid', 'Solana', 'XRP', 'BNB', 'Chainlink', 'Avalanche', 'Litecoin', 'Cardano', 'Sui', 'Toncoin', 'Aave', 'Uniswap', 'Bitcoin Cash',
    'Nasdaq 100', 'S&P 500', 'Nvidia', 'Tesla', 'Apple', 'Microsoft', 'Alphabet', 'Amazon', 'Meta', 'Strategy', 'Coinbase', 'AMD', 'Micron', 'Palantir', 'Intel', 'Broadcom', 'TSMC'];
  for (const n of ['Gold', 'Silver', 'Copper', 'Crude oil', 'Natural gas']) assert.ok(n in FR, n);
  assert.deepEqual([...new Set([...names, ...Object.values(NAMES)])].filter((n) => !(n in FR) && !KEPT.includes(n)), [], 'a market with neither a French name nor a place among the names that stay');
  assert.deepEqual(KEPT.filter((n) => n in FR), [], 'a name that stays is not a word of the page');
  assert.deepEqual(inFrench(() => ['Gold', 'Crude oil', 'Nvidia'].map(I.known)), ['Or', 'Pétrole brut', 'Nvidia']);
  assert.deepEqual(['Gold', 'Nvidia'].map(I.known), ['Gold', 'Nvidia']);
});

test('More says in French everything it says in English, candle by candle through the year', () => {
  const all = rounds().filter((r) => r.more);
  assert.ok(all.length > 1000);
  I.missing.clear();
  let said = 0;
  for (const r of all) {
    const total = r.bars.length - r.hist;
    for (let k = 0; k <= total; k += 7) {
      const en = More.lines(r.more, k), fr = inFrench(() => More.lines(r.more, k));
      assert.equal(fr.length, en.length);
      for (let i = 0; i < en.length; i++) {
        assert.equal(fr[i].key, en[i].key);
        assert.equal(fr[i].none, en[i].none);
        if (en[i].text !== fr[i].text) said++;
        else assert.fail(`the same in both languages: ${en[i].text}`);
      }
    }
    const marks = [[0, 1], [Math.floor(total / 2), -1]];
    const en = More.fundingTold(r.truth.due, marks, r.hist), fr = inFrench(() => More.fundingTold(r.truth.due, marks, r.hist));
    assert.equal(Boolean(fr), Boolean(en));
    if (en) assert.notEqual(fr, en);
  }
  assert.ok(said > 10000, `lines compared: ${said}`);
  assert.deepEqual([...I.missing], [], 'asked for in French and not in fr.mjs');
});

// ---- what a round says: the French twins of the rules' sentences

const ENGLISH = /\b(the|you|your|and|was|were|with|not|for|of|is|it|that|this|out|what|did|held|stayed|round|chart|candles?|rating|ghost|added?|again|because)\b/i;
const digits = (s) => (String(s).replace(/−/g, '-').match(/-?\d+(?:\.\d+)?/g) ?? []).sort();
// The same sentence in both: said or not said together, with the same numbers, and no English in the French.
function twin(en, fr, what) {
  assert.equal(typeof fr, 'string', what);
  assert.equal(Boolean(fr), Boolean(en), `${what}: “${en}” / “${fr}”`);
  if (!en) return;
  assert.deepEqual(digits(fr), digits(en), `${what}: the numbers of “${en}” / “${fr}”`);
  assert.ok(!ENGLISH.test(fr), `${what}: English left in “${fr}”`);
  assert.ok(!/undefined|null|NaN/.test(fr), `${what}: ${fr}`);
}

test('the round says in French what it says in English: 400 rounds of every kind, step by step', () => {
  const fx = JSON.parse(gunzipSync(readFileSync(at('tests/fixtures/match-reference.json.gz'))));
  let rounds_ = 0, lines = 0, t = 1_800_000_000_000;
  const seen = { mattered: new Set(), reason: new Set(), prompt: new Set() };
  for (const player of fx.players) {
    const entries = [];
    let rating = M.newRating();
    for (const c of player) {
      const r = new M.Round(madeUp(c.seed), c.ghost, c.habits);
      const both = () => {
        const en = M.prompt(r), fr = Fr.prompt(r);
        twin(en.title, fr.title, 'the line over the buttons');
        twin(en.detail, fr.detail, 'the line under it');
        seen.prompt.add(en.title);
      };
      both();
      for (const op of c.ops) {
        apply(r, op);
        both();
      }
      twin(M.ghostRule(c.ghost, c.habits), Fr.ghostRule(c.ghost, c.habits), 'the ghost’s rule');
      twin(M.ghostName(c.ghost), Fr.ghostName(c.ghost), 'the ghost’s name');
      if (r.stage !== 'reveal') continue;
      rounds_++;
      const o = r.result;
      twin(M.race(r), Fr.race(r), 'the race');
      twin(M.mattered(r), Fr.mattered(r), 'what mattered');
      twin(M.well(r), Fr.well(r), 'what went well');
      twin(M.after(r), Fr.after(r), 'after the way out');
      twin(M.wonAnyway(r), Fr.wonAnyway(r), 'won anyway');
      seen.mattered.add(M.mattered(r).replace(/[+−-]?\d+(\.\d+)?R?/g, '#'));
      const said = M.reasonSaid(r), en = M.reasonLines(said, o.youR), fr = Fr.reasonLines(said, o.youR);
      assert.equal(fr.length, en.length);
      en.forEach((line, i) => twin(line, fr[i], 'a reason'));
      for (const s of said) {
        assert.ok(Fr.reasonFact(s.fact), `no French for what the chart showed: ${s.fact}`);
        seen.reason.add(s.fact.replace(/\d+/g, '#'));
      }
      const e = M.entryOf(r, (t += 61_000));
      if (!e) continue;
      twin(M.roundLine(e, entries.length % 3), Fr.roundLine(e, entries.length % 3), 'the line of the day');
      entries.push(e);
      const before = rating;
      rating = M.ratingOf(entries);
      twin(M.ratingLine(r, before, rating), Fr.ratingLine(r, before, rating), 'why the rating moved');
      twin(M.ratingText(rating), Fr.ratingText(rating), 'the rating');
      const fe = M.focus(entries), ff = Fr.focus(entries);
      assert.equal(ff.fault, fe.fault);
      twin(fe.text, ff.text, 'the one thing to take along');
      twin(fe.why, ff.why, 'and why');
      lines += 9 + en.length;
    }
    for (let i = 0; i + 3 <= entries.length; i += 30) {
      const day = { n: 7 + i, rounds: entries.slice(i, i + 3), streak: i % 4, from: { r: 1200, rd: 250, rounds: 0 }, to: rating };
      const en = M.shareText(day).split('\n'), fr = Fr.shareText(day).split('\n');
      assert.equal(fr.length, en.length);
      assert.equal(fr[1], en[1], 'the squares and the day’s R are the same');
      assert.ok(fr[0].includes('jour') && fr.at(-1) === '7tics.com/jouer' && en.at(-1) === '7tics.com/play');
    }
  }
  assert.ok(rounds_ >= 300, `rounds that reached the reveal: ${rounds_}`);
  assert.ok(seen.mattered.size >= 12, `kinds of “what mattered” met: ${seen.mattered.size}`);
  assert.ok(seen.reason.size >= 6, `kinds of checked reason met: ${seen.reason.size}`);
  assert.ok(seen.prompt.size >= 6, `kinds of prompt met: ${seen.prompt.size}`);
  assert.ok(lines > 2000);
});

test('every fault, every way out and every setup has its French words', () => {
  const FAULTS = ['doubled_down', 'add_off_plan', 'over_risk', 'widened_stop', 'no_reason', 'too_many_tries', 'stop_too_tight', 'stop_too_wide', 'against_chart', 'wrong_setup'];
  for (const f of FAULTS) {
    twin(M.faultWords(f), Fr.faultWords(f), f);
    twin(M.faultFix(f), Fr.faultFix(f), f);
  }
  for (const e of ['none', 'stop', 'target', 'trend_break', 'time', 'comfort', 'skipped']) twin(M.exitWords(e), Fr.exitWords(e), e);
  for (const m of ['near_stop', 'near_target', 'at_mark', 'none']) twin(M.momentWords(m), Fr.momentWords(m), m);
  for (const s of M.SETUPS) twin(M.setupName(s), Fr.setupName(s), s);
  const add = { working: true, inRisk: true, ownStop: true, level: true, room: true };
  for (const k of [null, ...Object.keys(add)]) twin(M.addWhy({ ...add, ...(k ? { [k]: false } : {}) }), Fr.addWhy({ ...add, ...(k ? { [k]: false } : {}) }), `an add: ${k}`);
  for (const g of ['no_add', 'patient', 'best_self']) twin(M.ghostRule(g, { takeR: 1.6, hold: 31, rounds: 9 }), Fr.ghostRule(g, { takeR: 1.6, hold: 31, rounds: 9 }), g);
  assert.equal(Fr.ratingText({ r: 1200, rd: 250, rounds: 0 }), FR['1200 give or take 500, provisional (0 of 50 rounds)'], 'as the page has it before a round is played');
});

// ---- the page at /jouer, and the mail

test('/jouer is the page with a French head: its own title, address, picture, and the way to the other language', () => {
  const { html, missed } = frenchPage(PAGE);
  assert.deepEqual(missed, [], 'looked for in play.html and not found');
  assert.ok(html.startsWith('<!DOCTYPE html>\n<html lang="fr">'));
  const head = html.slice(0, html.indexOf('</head>'));
  for (const [en, fr] of FR_HEAD.slice(0, 5)) {
    assert.ok(head.includes(fr), `in the head: ${fr}`);
    assert.ok(!head.includes(`>${en}<`) && !head.includes(`"${en}"`), `not in the head any more: ${en}`);
  }
  assert.ok(!/content="[^"]*\b(charts|ticker|rating|ghost)\b/.test(head), 'no English left for a link preview');
  assert.ok(head.includes('<link rel="canonical" href="https://7tics.com/jouer">'));
  assert.ok(head.includes('property="og:url" content="https://7tics.com/jouer"'));
  assert.ok(head.includes('property="og:locale" content="fr_FR"') && head.includes('property="og:locale:alternate" content="en_US"'));
  assert.equal((head.match(/\/assets\/play\/og-fr\.png\?v=/g) ?? []).length, 2, 'the picture, for both kinds of preview');
  assert.ok(existsSync(at('public/assets/play/og-fr.png')), 'and the picture is there');
  for (const page of [PAGE, html]) {
    assert.ok(page.includes('<link rel="alternate" hreflang="en" href="https://7tics.com/play">'));
    assert.ok(page.includes('<link rel="alternate" hreflang="fr" href="https://7tics.com/jouer">'));
  }
  assert.ok(PAGE.includes('<link rel="canonical" href="https://7tics.com/play">'));
  assert.ok(/<a class="lang" id="lang" href="\/jouer" hreflang="fr"[^>]*>FR<\/a>/.test(PAGE), 'the English page links to the French one');
  assert.ok(/<a class="lang" id="lang" href="\/play" hreflang="en"[^>]*>EN<\/a>/.test(html), 'and the French page back');
  assert.ok(html.includes(`<noscript><p class="noscript">${FR['The daily needs JavaScript to draw its charts.']}</p></noscript>`));
  assert.equal(html.slice(html.indexOf('<main')).replace(/<noscript>.*<\/noscript>/, ''), PAGE.slice(PAGE.indexOf('<main')).replace(/<noscript>.*<\/noscript>/, ''), 'the game itself is the same page');
});

test('the mail to reset a password is in the language it was asked in', () => {
  const link = 'https://7tics.com/jouer#reset=abc';
  const fr = resetMail('Sam <b>', link, 'fr'), en = resetMail('Sam', 'https://7tics.com/play#reset=abc');
  assert.equal(en.subject, 'Reset your 7tics password');
  assert.equal(fr.subject, 'Réinitialisez votre mot de passe 7tics');
  assert.ok(fr.text.includes(link) && fr.text.startsWith('Bonjour Sam <b>,'));
  assert.ok(fr.html.includes(`href="${link}"`) && fr.html.includes('Bonjour Sam &#60;b&#62;'), 'a name is text, not markup');
  assert.ok(!ENGLISH.test(fr.text.replace(link, '')), fr.text);
  assert.deepEqual(resetMail('Sam', link, 'de'), resetMail('Sam', link), 'any other language is English');
});
