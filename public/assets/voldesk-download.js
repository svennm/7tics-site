// voldesk-download.js — fills /work/voldesk's download box from the newest release of this site's repository.
// A new build needs no change to the page: publish a release whose files are named voldesk-setup.exe (Windows) and
// voldesk-mac.dmg or voldesk-mac.zip (Mac). Without this script, or when GitHub does not answer, the Windows button
// and the Mac button still work (they link to the newest release's files).
(function () {
  const API = 'https://api.github.com/repos/svennm/7tics-site/releases/latest';
  const el = (id) => document.getElementById(id);
  const megabytes = (bytes) => ' · ' + (bytes / (1024 * 1024)).toFixed(0) + ' MB';
  const checksum = (asset) =>
    typeof asset.digest === 'string' && asset.digest.startsWith('sha256:') ? 'SHA-256 ' + asset.digest.slice(7) : '';

  // Once both builds exist, the gold button is the visitor's own system; on anything else both are gold.
  const system = (navigator.userAgentData && navigator.userAgentData.platform) || navigator.platform || '';
  const onWindows = /win/i.test(system), onMac = /mac/i.test(system);

  function show(release) {
    const assets = Array.isArray(release.assets) ? release.assets : [];
    const win = assets.find((a) => a.name === 'voldesk-setup.exe');
    const mac = assets.find((a) => /^voldesk-mac\.(dmg|zip)$/.test(a.name));
    const version = String(release.tag_name || '').replace(/^voldesk-/, '');
    const day = String(release.published_at || '').slice(0, 10);
    if (version) el('dl-version').textContent = 'beta ' + version + (day ? ' · ' + day : '');
    if (win) {
      el('dl-win').href = win.browser_download_url;
      el('dl-win-size').textContent = megabytes(win.size);
      el('dl-win-sum').textContent = checksum(win);
    }
    if (mac) {
      const button = el('dl-mac');
      button.href = mac.browser_download_url;
      button.textContent = 'Download for Mac';
      button.classList.remove('off');
      button.classList.toggle('primary', !onWindows);
      el('dl-win').classList.toggle('primary', !onMac);
      button.removeAttribute('aria-disabled');
      el('dl-mac-size').textContent = megabytes(mac.size);
      el('dl-mac-sum').textContent = checksum(mac);
      el('dl-mac-note').hidden = true;
    } else {  // a release without the Mac file: the button must not lead to a missing download
      const button = el('dl-mac');
      button.removeAttribute('href');
      button.textContent = 'Mac build · coming soon';
      button.classList.remove('primary');
      button.classList.add('off');
      button.setAttribute('aria-disabled', 'true');
      el('dl-mac-note').hidden = false;
    }
  }

  fetch(API, { headers: { Accept: 'application/vnd.github+json' } })
    .then((r) => (r.ok ? r.json() : null))
    .then((release) => { if (release) show(release); })
    .catch(() => {});
})();
