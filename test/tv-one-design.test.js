'use strict';
// The TV app as one design (approved 2026-12-22, tv-redesign/whole-app). The page had 21 text sizes, five weights, 14
// corners, two ambers and a red, each added with the screen it was for. Now there are four sizes and two weights, one
// button, one panel, and a colour means one thing: white is where you are, blue is progress, amber needs you, green is
// fine. This reads the page's stylesheet, so a new screen that brings its own look fails here.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const html = fs.readFileSync(path.join(__dirname, '../webos-receiver/index.html'), 'utf8');
const css = html.slice(html.indexOf('<style>') + 7, html.indexOf('</style>')).replace(/\/\*[\s\S]*?\*\//g, '');
const markup = html.slice(html.indexOf('</style>', html.indexOf('<style id="cue-style">')), html.indexOf('<script src='));

/* Every rule, those inside @media too, without the keyframes. */
const flat = css.replace(/@keyframes [\w-]+ \{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, '').replace(/@media[^{]*\{((?:[^{}]*\{[^{}]*\})*)\s*\}/g, '$1');
const rules = [...flat.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ sel: m[1].trim().replace(/\s+/g, ' '), body: m[2],
  get: (p) => { const all = [...m[2].matchAll(new RegExp('(?:^|;)\\s*' + p + ':\\s*([^;]+)', 'g'))]; return all.length ? all[all.length - 1][1].trim() : null; } }));
const root = rules.find((r) => r.sel === ':root');
const token = (name) => (root.body.match(new RegExp(name + ':\\s*([^;]+);')) || [])[1];
const real = (v) => v && v.replace(/var\((--[\w-]+)\)/g, (_, n) => token(n) || n);
/* A subtitle sample has the look of the subtitles it stands for. (The debug panel, the one other thing with a look of
 * its own, went with step 5 of the plan: Info has the page's.) */
const others = rules.filter((r) => r !== root && !/\.swatch\b|\.sample\b/.test(r.sel));
const wrong = (check) => others.map((r) => { const v = check(r); return v ? r.sel.slice(0, 60) + ' → ' + v : null; }).filter(Boolean);

test('four text sizes; only the pairing code is bigger', () => {
  const size = (r) => { const f = r.get('font-size') || (r.get('font') || '').match(/[\d.]+px|var\(--t\d\)/)?.[0]; return f ? real(f) : null; };
  assert.deepEqual(['--t1', '--t2', '--t3', '--t4'].map(token), ['64px', '36px', '30px', '26px']);
  assert.deepEqual(wrong((r) => { const s = size(r); return s && s !== 'inherit' && !['64px', '36px', '30px', '26px'].includes(s) && !(r.sel === '.tiles .d' && s === '132px') ? s : null; }), []);
});

test('two weights, no capitals, no spaced letters', () => {
  assert.deepEqual(wrong((r) => { const w = r.get('font-weight') || (r.get('font') || '').match(/^\d{3}/)?.[0]; return w && !['400', '600'].includes(w) ? w : null; }), []);
  assert.deepEqual(wrong((r) => r.get('text-transform')), []);
  assert.deepEqual(wrong((r) => { const l = r.get('letter-spacing'); return l && l !== '-1px' ? l : null; }), [], 'only the 64 px titles are drawn in');
});

test('corners: a pill or a circle, 24 for a panel, 16 for a picture or a row, 4 for a bar', () => {
  assert.deepEqual([token('--r1'), token('--r2')], ['24px', '16px']);
  assert.deepEqual(wrong((r) => { const c = real(r.get('border-radius')); return c && !['50%', '38px', '24px', '16px', '4px'].includes(c) ? c : null; }), []);
});

test('a colour is a token, black or white: no red, one amber, one green', () => {
  assert.deepEqual(['--blue', '--amber', '--green'].map(token), ['#0583ff', '#ffb84d', '#3ddc84']);
  const logo = /^\.pop$|^\.dot\.on$|^#home$/; // the bubble and the glow behind it are the logo's own
  assert.deepEqual(wrong((r) => {
    if (logo.test(r.sel)) return null;
    const bad = (r.body.match(/#[0-9a-f]{3,8}\b|rgba?\([^)]*\)/gi) || []).filter((c) => !/^(#fff|#000|#111|#444|rgba\((0, ?0, ?0|255, ?255, ?255|17, ?17, ?17), ?[\d.]+\))$/i.test(c));
    return bad.length ? bad.join(' ') : null;
  }), []);
});

test('blue is progress and nothing else; the film’s bar has it too', () => {
  const blue = others.filter((r) => /var\(--blue\)/.test(r.body)).map((r) => r.sel).sort();
  assert.deepEqual(blue, ['.bar i', '.play']);
});

test('one button: 76 high, 36 at the sides, 30 px words', () => {
  const b = rules.find((r) => r.sel === 'button');
  assert.deepEqual([b.get('height'), b.get('padding'), b.get('border-radius'), real(b.get('font')), b.get('background')], ['76px', '0 36px', '38px', '600 30px/40px "LG Smart UI", -apple-system, "Helvetica Neue", Arial, sans-serif', 'var(--fill)']);
  const f = rules.find((r) => r.sel === 'button:focus');
  assert.deepEqual([f.get('background'), f.get('color')], ['var(--ink)', 'var(--on-ink)']);
  // A row, an icon and a sample are buttons too. A row and an icon are as high as any other. A film in the row on home is a picture.
  assert.deepEqual(others.filter((r) => /button|#nextep$|\.pp$/.test(r.sel) && !/\.cells|#style-|:focus|\.g|svg|^#rail button$/.test(r.sel) && r.get('height') && r.get('height') !== '76px').map((r) => r.sel + ' ' + r.get('height')), []);
});

test('one panel: every card, the timing and the messages have the same place, width and look', () => {
  const card = rules.find((r) => r.sel === '.card');
  assert.deepEqual(['right', 'top', 'width', 'padding', 'border-radius', 'background'].map((p) => real(card.get(p))), ['128px', '184px', '660px', '28px 32px', '24px', 'rgba(18,19,26,.95)']);
  for (const id of ['track-panel', 'set-panel', 'ep-panel', 'style-panel', 'info-panel', 'nudge', 'note', 'eplist', 'hset', 'hstyle', 'hinfo']) {
    assert.match(markup, new RegExp(`<div id="${id}" class="card[ "]`), id);
    assert.deepEqual(rules.filter((r) => r.sel === '#' + id && /(^|;)\s*(right|left|top|width|padding|border-radius|background):/.test(r.body)).map((r) => r.body), [], id + ' has a look of its own');
  }
});

test('Settings: "Subtitles" stays whole beside a long language, and it is the language that is cut short', () => {
  const label = rules.find((r) => r.sel === '#set-options .track-name'), value = rules.find((r) => r.sel === '#set-options .track-detail');
  assert.equal(label && label.get('flex'), 'none');
  assert.deepEqual(value && ['flex', 'min-width', 'text-align', 'overflow', 'text-overflow'].map((p) => value.get(p)), ['1', '0', 'right', 'hidden', 'ellipsis']);
});
