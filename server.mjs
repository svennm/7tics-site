import 'dotenv/config';
import express from 'express';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const app = express();
const PORT = process.env.PORT || 3000;

const PUBLIC_DIR = join(__dirname, 'public');

// Founder Beta payment settings, read from the environment on every request so a Railway variable change
// (which restarts the service) shows up without a code change. Nothing here is secret: a USDC receiving
// address is public.
// When USDC_ADDRESS is not set at all, the page shows Svenn's public receiving address on Base, Arbitrum or
// Ethereum. USDC_ADDRESS / USDC_NETWORK override those defaults. If USDC_ADDRESS is set but empty or not a
// well-formed address, no address is sent and the page asks the visitor to DM or email for it instead.
const EVM_ADDRESS = /^0x[0-9a-fA-F]{40}$/;
const BASE58_ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/; // Solana and other base58 chains
const DEFAULT_FOUNDER_PRICE = '$19/mo';
export const DEFAULT_USDC_ADDRESS = '0x9608d814683749d3b50F10845fC5578cF05D9A5b';
export const DEFAULT_USDC_NETWORK = 'Base, Arbitrum, or Ethereum';

const wellFormed = (a) => EVM_ADDRESS.test(a) || (!a.startsWith('0x') && BASE58_ADDRESS.test(a));

export function founderOffer(env = process.env) {
  const price = String(env.FOUNDER_BETA_PRICE || '').trim().slice(0, 40) || DEFAULT_FOUNDER_PRICE;
  const addressSet = env.USDC_ADDRESS !== undefined && env.USDC_ADDRESS !== null;
  const address = addressSet ? String(env.USDC_ADDRESS).trim() : DEFAULT_USDC_ADDRESS;
  const valid = wellFormed(address);

  const networkOverride = String(env.USDC_NETWORK ?? '').trim().slice(0, 60);
  let network = null;
  if (valid) {
    if (networkOverride) network = networkOverride;
    else if (address === DEFAULT_USDC_ADDRESS || EVM_ADDRESS.test(address)) network = DEFAULT_USDC_NETWORK;
  }
  return {
    price,
    usdcAddress: valid ? address : null,
    usdcNetwork: network,
  };
}

app.get('/api/founder-offer', (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json(founderOffer());
});

app.use(express.static(PUBLIC_DIR, {
  extensions: ['html'],
  index: 'index.html',
}));

app.get('/work/:name', (req, res) => {
  const name = req.params.name;
  if (!/^[a-z0-9-]+$/.test(name)) return res.status(400).send('bad name');
  res.sendFile(join(PUBLIC_DIR, 'work', `${name}.html`), (err) => {
    if (err) res.status(404).sendFile(join(PUBLIC_DIR, '404.html'));
  });
});

app.get('/api/trace/:name', (req, res) => {
  const name = req.params.name;
  if (!/^[a-z0-9-]+$/.test(name)) return res.status(400).json({ error: 'bad name' });
  res.sendFile(join(PUBLIC_DIR, 'assets', 'trace-data', `${name}.json`), (err) => {
    if (err) res.status(404).json({ error: 'trace not found' });
  });
});

app.use((req, res) => {
  res.status(404).sendFile(join(PUBLIC_DIR, '404.html'));
});

// Listen only when started directly (node server.mjs), so tests can import the app on their own port.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  app.listen(PORT, () => {
    console.log(`[7tics] listening on :${PORT}`);
  });
}

export default app;
