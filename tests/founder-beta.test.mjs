import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import app, { founderOffer } from '../server.mjs';

// A made-up but well-formed address, used only to prove the env var reaches the API. Never a real wallet.
const TEST_EVM = '0x' + 'ab'.repeat(20);
const TEST_SOL = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';

test('founderOffer: nothing set gives $19/mo and no address', () => {
  assert.deepEqual(founderOffer({}), { price: '$19/mo', usdcAddress: null, usdcNetwork: null });
});

test('founderOffer: a valid EVM address is passed through with its network', () => {
  const o = founderOffer({ USDC_ADDRESS: ' ' + TEST_EVM + ' ', USDC_NETWORK: 'Base', FOUNDER_BETA_PRICE: '$19/mo' });
  assert.equal(o.usdcAddress, TEST_EVM);
  assert.equal(o.usdcNetwork, 'Base');
});

test('founderOffer: a valid base58 (Solana) address is passed through', () => {
  assert.equal(founderOffer({ USDC_ADDRESS: TEST_SOL, USDC_NETWORK: 'Solana' }).usdcAddress, TEST_SOL);
});

test('founderOffer: malformed or placeholder addresses count as not set', () => {
  for (const bad of ['0x...', '0xYOUR_ADDRESS_HERE', '0x1234', 'TBD', '<address>', '0x' + 'zz'.repeat(20)]) {
    const o = founderOffer({ USDC_ADDRESS: bad, USDC_NETWORK: 'Base' });
    assert.equal(o.usdcAddress, null, bad);
    assert.equal(o.usdcNetwork, null, bad);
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

test('GET /api/founder-offer without USDC_ADDRESS returns no address', async () => {
  setEnv({});
  const r = await fetch(base + '/api/founder-offer');
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await r.json(), { price: '$19/mo', usdcAddress: null, usdcNetwork: null });
});

test('GET /api/founder-offer with USDC_ADDRESS returns the address, network and price', async () => {
  setEnv({ USDC_ADDRESS: TEST_EVM, USDC_NETWORK: 'Arbitrum', FOUNDER_BETA_PRICE: '$24/mo' });
  const body = await (await fetch(base + '/api/founder-offer')).json();
  assert.deepEqual(body, { price: '$24/mo', usdcAddress: TEST_EVM, usdcNetwork: 'Arbitrum' });
});

test('/work/voldesk shows Free Beta and Paid Founder Beta, with the DM/email fallback and no address in the HTML', async () => {
  setEnv({ USDC_ADDRESS: TEST_EVM, USDC_NETWORK: 'Base' });
  const r = await fetch(base + '/work/voldesk');
  assert.equal(r.status, 200);
  const html = await r.text();
  assert.match(html, /id="beta-plans"/);
  assert.match(html, /Free Beta/);
  assert.match(html, /Paid Founder Beta/);
  assert.match(html, /Live updates/);
  assert.match(html, /Direct feature requests/);
  assert.match(html, /Locked-in founder pricing/);
  assert.match(html, /href="#download">Download the free beta/);
  assert.match(html, /data-usdc-unset>Pay in USDC: DM <a href="https:\/\/x\.com\/7tics7y"/);
  assert.match(html, /data-usdc-set hidden/);
  assert.match(html, /founder-offer\.js/);
  // The address is only ever filled in by the browser from the API, never baked into the static page.
  assert.doesNotMatch(html, new RegExp(TEST_EVM));
  assert.doesNotMatch(html, /0x[0-9a-fA-F]{40}/);
});

test('the static pages contain no wallet-looking address', async () => {
  for (const f of ['public/index.html', 'public/work/voldesk.html', 'public/assets/founder-offer.js']) {
    const text = await readFile(new URL('../' + f, import.meta.url), 'utf8');
    assert.doesNotMatch(text, /0x[0-9a-fA-F]{40}/, f);
  }
});

test('existing routes still work', async () => {
  assert.equal((await fetch(base + '/')).status, 200);
  assert.equal((await fetch(base + '/work/bridge')).status, 200);
  assert.equal((await fetch(base + '/api/trace/stonedesk-run')).status, 200);
  assert.equal((await fetch(base + '/nope')).status, 404);
});
