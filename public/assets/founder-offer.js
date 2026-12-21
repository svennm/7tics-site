// founder-offer.js — fills the Paid Founder Beta pane on /work/voldesk from /api/founder-offer, which reads
// FOUNDER_BETA_PRICE, USDC_ADDRESS and USDC_NETWORK from the server's environment.
// The page ships with the honest fallback: $19/mo, and "DM @7tics7y or email for the wallet address".
// The address block only appears when the server returns a well-formed USDC_ADDRESS. If the request fails,
// the fallback stays.
(function () {
  const pane = document.querySelector('[data-usdc]');
  if (!pane) return;
  const q = (sel) => document.querySelector(sel);

  function show(offer) {
    if (!offer || typeof offer !== 'object') return;
    if (typeof offer.price === 'string' && offer.price.trim()) {
      q('[data-founder-price]').textContent = offer.price.trim();
    }
    if (typeof offer.usdcAddress !== 'string' || !offer.usdcAddress) return;
    const address = offer.usdcAddress;
    q('[data-usdc-address]').textContent = address;
    const network = q('[data-usdc-network]');
    if (typeof offer.usdcNetwork === 'string' && offer.usdcNetwork) {
      network.textContent = offer.usdcNetwork;
    } else {
      network.textContent = 'Ask me which network before you send.';
    }
    q('[data-usdc-set]').hidden = false;
    q('[data-usdc-unset]').hidden = true;

    const copy = q('[data-usdc-copy]');
    copy.addEventListener('click', async () => {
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
  }

  fetch('/api/founder-offer', { headers: { Accept: 'application/json' }, cache: 'no-store' })
    .then((r) => (r.ok ? r.json() : null))
    .then(show)
    .catch(() => {});
})();
