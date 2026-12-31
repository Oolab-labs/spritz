'use strict';

// Download button. Every release so far is a pre-release, so /releases/latest would 404: assets/releases.js finds the
// newest one with a file for this system. On any failure (offline, rate-limited) the button keeps its plain link to the
// download page.
(async () => {
  const button = document.getElementById('dl');
  if (!button) return;
  try {
    const releases = await fetchReleases();
    const mac = newest(releases, 'mac');
    const windows = newest(releases, 'windows');
    const onWindows = visitorSystem(navigator) === 'windows' && windows;
    const file = onWindows ? windows : mac;
    if (!file) return;
    button.href = file.url;
    if (onWindows) {
      // What the top of the page says about the Mac, said about the PC: each such element carries its Windows words.
      button.firstChild.data = 'Download for Windows ';
      document.querySelectorAll('[data-windows]').forEach((el) => { el.textContent = el.dataset.windows; });
    }
    document.getElementById('install-windows').hidden = !windows;
    document.getElementById('dl-size').textContent = file.size;
    document.getElementById('version').textContent = file.version;
  } catch (_) { /* keep the fallback link */ }
})();

// Copy buttons. If the clipboard is refused, select the text so it can be copied by hand.
document.querySelectorAll('[data-copy]').forEach((btn) => {
  const label = btn.textContent;
  let reset = null;
  const flash = () => {
    btn.textContent = 'Copied';
    clearTimeout(reset);
    reset = setTimeout(() => { btn.textContent = label; }, 1600);
  };
  btn.addEventListener('click', () => {
    const el = document.getElementById(btn.dataset.copy);
    navigator.clipboard.writeText(el.textContent).then(flash, () => getSelection().selectAllChildren(el));
  });
});
