'use strict';
// Over DLNA the TV reads a .srt or .smi file by itself, so nothing on the Mac decoded it: one saved as UTF-16 went out as
// it was. The whole LAN server runs here, and the file is fetched as a TV fetches it.
const { test } = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path'), http = require('http');
os.networkInterfaces = () => ({ en0: [{ address: '192.168.7.20', family: 'IPv4', internal: false, netmask: '255.255.255.0', mac: '02:00:00:00:00:01', cidr: '192.168.7.20/24' }] });
const createLanServer = require('../src/main/lanserver');

const TEXT = '1\r\n00:00:01,000 --> 00:00:02,000\r\nΚαλημέρα\r\n\r\n2\r\n00:00:03,000 --> 00:00:04,000\r\nשלום\r\n';
const LE = Buffer.concat([Buffer.from([0xFF, 0xFE]), Buffer.from(TEXT, 'utf16le')]);
const get = (u) => new Promise((resolve, reject) => {
  const p = new URL(u);
  http.get({ host: '127.0.0.1', port: p.port, path: p.pathname }, (res) => { const c = []; res.on('data', (d) => c.push(d)); res.on('end', () => resolve(Buffer.concat(c))); }).on('error', reject);
});

test('a subtitle file the TV reads by itself reaches it as UTF-8; any other is sent untouched', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dlna16-')), lan = createLanServer({});
  try {
    const latin = Buffer.from('1\n00:00:01,000 --> 00:00:02,000\ncaf\xe9\n', 'latin1');
    for (const [name, sent, want] of [
      ['le.srt', LE, Buffer.from(TEXT)], ['be.srt', Buffer.from(LE).swap16(), Buffer.from(TEXT)], ['le.smi', LE, Buffer.from(TEXT)],
      ['utf8.srt', Buffer.from(TEXT), Buffer.from(TEXT)], ['latin.srt', latin, latin],
    ]) {
      const f = path.join(dir, name); fs.writeFileSync(f, sent);
      const url = await new Promise((r) => lan.serveSubtitleForDlna(f, r));
      assert.ok(url && url.endsWith(path.extname(name)), name + ' is offered with its own ending: ' + url);
      assert.deepEqual(await get(url), want, name);
      assert.deepEqual(fs.readFileSync(f), sent, name + ' itself is not changed');
    }
  } finally { lan.teardown(); fs.rmSync(dir, { recursive: true, force: true }); }
});
