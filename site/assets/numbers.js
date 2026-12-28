'use strict';

(async () => {
  const said = document.getElementById('said');
  try {
    const { rows, all } = counts(await fetchReleases());
    const body = document.getElementById('rows');
    const line = (cells) => {
      const tr = body.insertRow();
      for (const c of cells) tr.insertCell().textContent = c === null ? '\u2013' : String(c);
    };
    const kinds = ['mac', 'macZip', 'windows', 'tv', 'total'];
    line(['All versions', '', ...kinds.map((k) => all[k])]);
    for (const r of rows) line([r.version, r.date, ...kinds.map((k) => r[k])]);
    document.getElementById('table').hidden = false;
    said.textContent = `Spritz has been downloaded ${all.total} times: ${all.mac + all.macZip} for Mac, ${all.windows ? all.windows + ' for Windows, ' : ''}and ${all.tv} of the TV app.`;
  } catch (_) {
    said.textContent = 'GitHub did not answer. It allows a limited number of questions an hour from one address, so try again later.';
  }
})();
