// bots-pay.js — the "Pay in USDC" panel on /work/bots.
// Nothing is sent anywhere: the page only works out the amount to send. The cents come from the
// name the visitor types, so two payments on the same day can be told apart on the public ledger.
(function () {
  // Prices in whole US dollars. null = not set yet (the panel then says so instead of an amount).
  // first = the setup with the first month included. Keep in step with the prices written in bots.html.
  const PRICE = { first: 500, monthly: 100 };

  const handle = document.getElementById('pay-handle');
  const amount = document.getElementById('pay-amount');
  const note = document.getElementById('pay-amount-note');
  const addr = document.getElementById('pay-addr');
  const copy = document.getElementById('pay-copy');
  const mail = document.getElementById('pay-mail');
  if (!handle || !amount || !addr) return;

  // "@Name " and "name" are the same person.
  function normal(s) {
    return s.trim().toLowerCase().replace(/^@+/, '');
  }

  // 1..99 from the name (FNV-1a), never 0 so the amount always differs from the round price.
  function cents(name) {
    let h = 0x811c9dc5;
    for (let i = 0; i < name.length; i++) {
      h ^= name.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    return (h % 99) + 1;
  }

  function render() {
    const name = normal(handle.value);
    const what = document.querySelector('input[name="pay-what"]:checked').value;
    if (PRICE.first === null || PRICE.monthly === null) {
      amount.textContent = 'Price not set yet';
      note.hidden = true;
      return;
    }
    if (!name) {
      amount.textContent = 'Type your name above';
      note.hidden = true;
      return;
    }
    const dollars = what === 'first' ? PRICE.first : PRICE.monthly;
    const c = cents(name);
    const text = dollars + '.' + String(c).padStart(2, '0') + ' USDC';
    amount.textContent = text;
    note.hidden = false;
    if (mail) {
      mail.href = 'mailto:svennmivedor@gmail.com?subject=' +
        encodeURIComponent('[7tics] bot setup') +
        '&body=' + encodeURIComponent('Name: ' + name + '\nSent: ' + text + '\n');
    }
  }

  handle.addEventListener('input', render);
  document.querySelectorAll('input[name="pay-what"]').forEach((r) => r.addEventListener('change', render));
  render();

  if (copy) {
    copy.addEventListener('click', async () => {
      const text = addr.textContent.trim();
      try {
        await navigator.clipboard.writeText(text);
      } catch (e) {
        const sel = window.getSelection();
        const range = document.createRange();
        range.selectNodeContents(addr);
        sel.removeAllRanges();
        sel.addRange(range);
        try { document.execCommand('copy'); } catch (e2) { return; }
      }
      copy.textContent = 'Copied';
      setTimeout(() => { copy.textContent = 'Copy'; }, 1500);
    });
  }
})();
