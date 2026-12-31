'use strict';

// The download page. Whoever comes from the README or the website gets the newest file for their system at once, and the
// buttons for when that did not happen. On a phone or on Linux nothing starts by itself: there is no file for those.
(async () => {
  const said = document.getElementById('said');
  try {
    const releases = await fetchReleases();
    const files = { mac: newest(releases, 'mac'), windows: newest(releases, 'windows') };
    for (const system of ['mac', 'windows']) {
      if (!files[system]) continue;
      document.getElementById(system).href = files[system].url;
      document.getElementById(system).hidden = false;
      document.getElementById(system + '-size').textContent = files[system].size;
    }
    document.getElementById('windows-note').hidden = !files.windows;
    const system = visitorSystem(navigator);
    const steps = stepsShown(system, files);
    for (const kind of ['mac', 'windows']) document.getElementById('steps-' + kind).hidden = !steps[kind];
    const mine = files[system];
    document.getElementById('version').textContent = (mine || files.mac || files.windows || { version: 'newest release' }).version;
    if (mine) {
      said.textContent = 'Your download is starting. If it doesn\u2019t, use the button.';
      location.href = mine.url;
    } else if (system === 'windows') {
      said.textContent = 'There is no Windows version to download yet.';
    }
  } catch (_) { /* the buttons still lead to the releases page */ }
})();
