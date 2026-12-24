import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import app, { founderOffer, DEFAULT_USDC_ADDRESS, DEFAULT_USDC_NETWORK } from '../server.mjs';

// Made-up but well-formed addresses, used only to prove env overrides reach the API. Never real wallets.
const TEST_EVM = '0x' + 'ab'.repeat(20);
const TEST_SOL = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';

const DEFAULTS = { price: '$19/mo', usdcAddress: DEFAULT_USDC_ADDRESS, usdcNetwork: DEFAULT_USDC_NETWORK };

test('defaults are the public receiving address on Base, Arbitrum, or Ethereum', () => {
  assert.equal(DEFAULT_USDC_ADDRESS, '0x9608d814683749d3b50F10845fC5578cF05D9A5b');
  assert.match(DEFAULT_USDC_ADDRESS, /^0x[0-9a-fA-F]{40}$/);
  assert.equal(DEFAULT_USDC_NETWORK, 'Base, Arbitrum, or Ethereum');
});

test('founderOffer: nothing set gives $19/mo and the default address and networks', () => {
  assert.deepEqual(founderOffer({}), DEFAULTS);
});

test('founderOffer: a valid EVM override is used with its network', () => {
  const o = founderOffer({ USDC_ADDRESS: ' ' + TEST_EVM + ' ', USDC_NETWORK: 'Base', FOUNDER_BETA_PRICE: '$19/mo' });
  assert.equal(o.usdcAddress, TEST_EVM);
  assert.equal(o.usdcNetwork, 'Base');
});

test('founderOffer: an EVM override without a network keeps the default EVM networks', () => {
  assert.equal(founderOffer({ USDC_ADDRESS: TEST_EVM }).usdcNetwork, DEFAULT_USDC_NETWORK);
});

test('founderOffer: USDC_NETWORK alone overrides the default networks', () => {
  const o = founderOffer({ USDC_NETWORK: 'Base' });
  assert.equal(o.usdcAddress, DEFAULT_USDC_ADDRESS);
  assert.equal(o.usdcNetwork, 'Base');
});

test('founderOffer: a base58 (Solana) override is used, and gets no EVM network unless one is set', () => {
  const bare = founderOffer({ USDC_ADDRESS: TEST_SOL });
  assert.equal(bare.usdcAddress, TEST_SOL);
  assert.equal(bare.usdcNetwork, null);
  assert.equal(founderOffer({ USDC_ADDRESS: TEST_SOL, USDC_NETWORK: 'Solana' }).usdcNetwork, 'Solana');
});

test('founderOffer: USDC_ADDRESS set to empty or malformed shows no address (DM/email fallback)', () => {
  for (const bad of ['', '   ', '0x...', '0xYOUR_ADDRESS_HERE', '0x1234', 'TBD', '<address>', '0x' + 'zz'.repeat(20)]) {
    const o = founderOffer({ USDC_ADDRESS: bad, USDC_NETWORK: 'Base' });
    assert.equal(o.usdcAddress, null, JSON.stringify(bad));
    assert.equal(o.usdcNetwork, null, JSON.stringify(bad));
  }
});

test('founderOffer: FOUNDER_BETA_PRICE overrides the default', () => {
  assert.equal(founderOffer({ FOUNDER_BETA_PRICE: '$29/mo' }).price, '$29/mo');
  assert.equal(founderOffer({ FOUNDER_BETA_PRICE: '   ' }).price, '$19/mo');
});

let server;
let base;
before(async () => {
  server = app.listen(0);
  await new Promise((r) => server.once('listening', r));
  base = 'http://127.0.0.1:' + server.address().port;
});
after(() => new Promise((r) => server.close(r)));

const saved = {};
function setEnv(vars) {
  for (const k of ['USDC_ADDRESS', 'USDC_NETWORK', 'FOUNDER_BETA_PRICE']) {
    if (!(k in saved)) saved[k] = process.env[k];
    if (vars[k] === undefined) delete process.env[k];
    else process.env[k] = vars[k];
  }
}
after(() => setEnv(saved));

test('GET /api/founder-offer without env vars returns the default address and networks', async () => {
  setEnv({});
  const r = await fetch(base + '/api/founder-offer');
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await r.json(), DEFAULTS);
});

test('GET /api/founder-offer with overrides returns the override address, network and price', async () => {
  setEnv({ USDC_ADDRESS: TEST_EVM, USDC_NETWORK: 'Arbitrum', FOUNDER_BETA_PRICE: '$24/mo' });
  const body = await (await fetch(base + '/api/founder-offer')).json();
  assert.deepEqual(body, { price: '$24/mo', usdcAddress: TEST_EVM, usdcNetwork: 'Arbitrum' });
});

test('GET /api/founder-offer with USDC_ADDRESS="" or malformed returns no address', async () => {
  for (const bad of ['', '0x1234']) {
    setEnv({ USDC_ADDRESS: bad });
    const body = await (await fetch(base + '/api/founder-offer')).json();
    assert.equal(body.usdcAddress, null, JSON.stringify(bad));
  }
});

test('/work/voldesk points to the sventics.tech plans instead of the $19/mo USDC Founder Beta', async () => {
  const r = await fetch(base + '/work/voldesk');
  assert.equal(r.status, 200);
  const html = await r.text();
  assert.match(html, /id="beta-plans"/);
  assert.match(html, /href="https:\/\/sventics\.tech\/#tiers"/);
  assert.match(html, /href="https:\/\/sventics\.tech\/download"/);
  assert.match(html, /voldesk Pro/);
  assert.match(html, /\$39 <span>every 30 days/);
  assert.match(html, /Build seat/);
  assert.match(html, /\$249 <span>every 30 days/);
  assert.match(html, /10 seats/);
  for (const gone of [/Founder Beta/, /\$19/, /data-usdc/, /founder-offer\.js/, /0x[0-9a-fA-F]{40}/, /tx hash/]) {
    assert.doesNotMatch(html, gone);
  }
});

test('the voldesk page carries no wallet address', async () => {
  for (const f of ['public/work/voldesk.html']) {
    const text = await readFile(new URL('../' + f, import.meta.url), 'utf8');
    assert.equal((text.match(/0x[0-9a-fA-F]{40}/g) || []).length, 0, f);
  }
});

test('existing routes still work', async () => {
  assert.equal((await fetch(base + '/')).status, 200);
  assert.equal((await fetch(base + '/work/bridge')).status, 200);
  assert.equal((await fetch(base + '/api/trace/stonedesk-run')).status, 200);
  assert.equal((await fetch(base + '/nope')).status, 404);
});
