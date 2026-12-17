// voldesk-download.js — fills /work/voldesk's download box from the newest release of this site's repository.
// A new build needs no change to the page: publish a release whose files are named voldesk-setup.exe (Windows),
// voldesk-mac.dmg or voldesk-mac.zip (Mac), and voldesk-linux-amd64.deb plus voldesk-linux-x86_64.tar.gz (Linux).
// Without this script, or when GitHub does not answer, every button still works (they link to the newest release's
// files).
(function () {
  const API = 'https://api.github.com/repos/svennm/7tics-site/releases/latest';
  const el = (id) => document.getElementById(id);
  const megabytes = (bytes) => ' · ' + (bytes / (1024 * 1024)).toFixed(0) + ' MB';
  const checksum = (asset) =>
    typeof asset.digest === 'string' && asset.digest.startsWith('sha256:') ? 'SHA-256 ' + asset.digest.slice(7) : '';

  // The gold button is the visitor's own system; when that is not known, or has no build, every button is gold.
  const system = (navigator.userAgentData && navigator.userAgentData.platform) || navigator.platform || '';
  const own = {
    win: /win/i.test(system),
    mac: /mac/i.test(system),
    linux: /linux/i.test(system) && !/android/i.test(navigator.userAgent || ''),
  };

  // Mac and Linux turn on when the release has their file and off ("coming soon") when it has not, so a button never
  // leads to a missing download. Every release has the Windows file.
  function offer(key, asset, label, soon) {
    const button = el('dl-' + key);
    if (asset) {
      button.href = asset.browser_download_url;
      button.textContent = label;
      button.classList.remove('off');
      button.removeAttribute('aria-disabled');
      el('dl-' + key + '-size').textContent = megabytes(asset.size);
      el('dl-' + key + '-sum').textContent = checksum(asset);
    } else {
      button.removeAttribute('href');
      button.textContent = soon;
      button.classList.add('off');
      button.setAttribute('aria-disabled', 'true');
    }
    el('dl-' + key + '-note').hidden = Boolean(asset);
    return Boolean(asset);
  }

  function show(release) {
    const assets = Array.isArray(release.assets) ? release.assets : [];
    const find = (pattern) => assets.find((a) => pattern.test(a.name));
    const win = find(/^voldesk-setup\.exe$/);
    const mac = find(/^voldesk-mac\.(dmg|zip)$/);
    const deb = find(/^voldesk-linux-amd64\.deb$/);
    const tar = find(/^voldesk-linux-x86_64\.tar\.gz$/);
    const version = String(release.tag_name || '').replace(/^voldesk-/, '');
    const day = String(release.published_at || '').slice(0, 10);
    if (version) el('dl-version').textContent = 'beta ' + version + (day ? ' · ' + day : '');
    if (win) {
      el('dl-win').href = win.browser_download_url;
      el('dl-win-size').textContent = megabytes(win.size);
      el('dl-win-sum').textContent = checksum(win);
    }
    const present = {
      win: true,
      mac: offer('mac', mac, 'Download for Mac', 'Mac build · coming soon'),
      linux: offer('linux', deb, 'Download for Linux', 'Linux build · coming soon'),
    };
    if (tar) el('dl-linux-tar').href = tar.browser_download_url;
    el('dl-linux-other').hidden = !(deb && tar);
    const ownHasBuild = Object.keys(own).some((key) => own[key] && present[key]);
    for (const key of Object.keys(present)) {
      el('dl-' + key).classList.toggle('primary', present[key] && (!ownHasBuild || own[key]));
    }
  }

  fetch(API, { headers: { Accept: 'application/vnd.github+json' } })
    .then((r) => (r.ok ? r.json() : null))
    .then((release) => { if (release) show(release); })
    .catch(() => {});
})();
