'use strict';
// rc.19 audit #9 (measured on the LG 2026-12-08): quitting Spritz mid-film showed "Spritz disconnected — playback
// continues", then 2.5 s later "CAN'T PLAY … Playback error 4 — MEDIA_ELEMENT_ERROR: Format error", with the
// badge still up. The film was fine: the Mac had taken its media server with it. The message blamed the file and
// offered nothing to do, and the reconnect loop kept redrawing "playback continues" over a film that had stopped.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm');
const source = fs.readFileSync(path.join(__dirname, '../webos-receiver/index.html'), 'utf8');

function body(name) {
  const start = source.indexOf('function ' + name + '(');
  assert.notEqual(start, -1, name + ' exists');
  let depth = 0, i = source.indexOf('{', start);
  for (; i < source.length; i++) { if (source[i] === '{') depth++; else if (source[i] === '}' && --depth === 0) break; }
  return source.slice(start, i + 1);
}

function page({ media = { id: 'film', title: 'Show.S01E01.mkv' } } = {}) {
  const els = {}, notes = {}; // notes: what each part of the page has to say (messages.js)
  const el = (id) => (els[id] = els[id] || { id, textContent: '', hidden: id === 'fail', className: '' });
  const ctx = { el, media, SpritzCantPlay: require('../webos-receiver/cant-play'), refusal: null, macSearch: null, hideUi() {}, window: {}, connMoment: null, macNameText: () => null, filmStill: false, note(kind, v) { notes[kind] = v; } };
  vm.createContext(ctx);
  const linked = source.match(/\nvar macLinked\b[^\n]*/);
  vm.runInContext((linked ? linked[0] : '') + body('setConn') + body('paintBadge') + body('connectedMoment') + body('showFailure') + body('showPlaybackError'), ctx);
  return { ctx, el, notes };
}

test('when the Mac has gone, a media error says so instead of blaming the file', () => {
  const p = page();
  p.ctx.setConn(true);
  p.ctx.setConn(false, 'Reconnecting…');                       // Spritz quit: the socket closed first
  p.ctx.showPlaybackError('Show.S01E01.mkv', { code: 4, message: 'MEDIA_ELEMENT_ERROR: Format error' });
  assert.equal(p.el('fail').hidden, false);
  assert.match(p.el('fail-code').textContent, /Spritz on your Mac stopped\. Play it again from Spritz\./);
  assert.doesNotMatch(p.el('fail-code').textContent, /Format error|Playback error/);
  assert.doesNotMatch(p.el('fail-eyebrow').textContent, /Can.t play/i);
});

test('with the Mac still connected, a media error is still the file\'s problem', () => {
  const p = page();
  p.ctx.setConn(true);
  p.ctx.showPlaybackError('Show.S01E01.mkv', { code: 4, message: 'MEDIA_ELEMENT_ERROR: Format error' });
  assert.match(p.el('fail-code').textContent, /format this TV doesn’t support/);
  assert.match(p.el('fail-eyebrow').textContent, /This TV can’t play it/);
});

test('no "playback continues" once nothing is playing', () => {
  const p = page();
  p.ctx.setConn(false, 'Reconnecting…');
  assert.equal(p.notes.away.h, 'Playback continues', 'mid-film the message is right');
  p.ctx.media = { id: null, url: null, title: null };            // the error path releases the film
  p.ctx.setConn(false, 'Connecting to 192.168.1.6…');            // the reconnect loop runs again
  assert.equal(p.notes.away, null, 'the message came back over the error screen');
});

test('the error screen tells the remote how to leave it', () => {
  const fail = source.slice(source.indexOf('<div id="fail"'), source.indexOf('</div></div>', source.indexOf('<div id="fail"')) + 12);
  assert.match(fail, /id="fail-eyebrow"/);
  assert.match(fail, /Back/);
});
