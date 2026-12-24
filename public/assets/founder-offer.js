// founder-offer.js — updates the Paid Founder Beta pane on /work/voldesk from /api/founder-offer, which reads
// FOUNDER_BETA_PRICE, USDC_ADDRESS and USDC_NETWORK from the server's environment.
// The page ships with the defaults: $19/mo, and the public USDC address on Base, Arbitrum, or Ethereum, with a
// Copy button that works even before this request returns. If the server reports no usable address (USDC_ADDRESS
// set to empty or malformed), the address block is swapped for "DM @7tics7y or email for the wallet address".
// If the request fails, the defaults stay.
(function () {
  const pane = document.querySelector('[data-usdc]');
  if (!pane) return;
  const q = (sel) => document.querySelector(sel);

  const copy = q('[data-usdc-copy]');
  copy.addEventListener('click', async () => {
    const address = q('[data-usdc-address]').textContent.trim();
    if (!address) return;
    let ok = false;
    try {
      await navigator.clipboard.writeText(address);
      ok = true;
    } catch {
      const range = document.createRange();
      range.selectNodeContents(q('[data-usdc-address]'));
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
    }
    copy.textContent = ok ? 'Copied' : 'Selected, press Ctrl+C';
    setTimeout(() => { copy.textContent = 'Copy'; }, 2000);
  });

  function show(offer) {
    if (!offer || typeof offer !== 'object') return;
    if (typeof offer.price === 'string' && offer.price.trim()) {
      q('[data-founder-price]').textContent = offer.price.trim();
    }
    if (typeof offer.usdcAddress !== 'string' || !offer.usdcAddress) {
      q('[data-usdc-set]').hidden = true;
      q('[data-usdc-unset]').hidden = false;
      return;
    }
    q('[data-usdc-address]').textContent = offer.usdcAddress;
    const network = typeof offer.usdcNetwork === 'string' && offer.usdcNetwork
      ? offer.usdcNetwork
      : 'Ask me which network before you send.';
    q('[data-usdc-network]').textContent = network;
    q('[data-usdc-network-text]').textContent = network;
    q('[data-usdc-set]').hidden = false;
    q('[data-usdc-unset]').hidden = true;
  }

  fetch('/api/founder-offer', { headers: { Accept: 'application/json' }, cache: 'no-store' })
    .then((r) => (r.ok ? r.json() : null))
    .then(show)
    .catch(() => {});
})();
