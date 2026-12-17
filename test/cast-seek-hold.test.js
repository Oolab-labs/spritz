'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createSeekHold } = require('../src/main/cast-seek-hold');

test('no seek: every report is accepted', () => {
  const h = createSeekHold();
  assert.equal(h.accept(10), true);
  assert.equal(h.target(), null);
});

test('a held seek refuses reports far from its target and releases at the target', () => {
  const h = createSeekHold({ nearSec: 10 });
  h.set(700);
  assert.equal(h.accept(162), false);
  assert.equal(h.accept(689), false);
  assert.equal(h.target(), 700);
  assert.equal(h.accept(695), true);   // within 10 s: the TV got there
  assert.equal(h.target(), null);
  assert.equal(h.accept(162), true);   // released: the TV is trusted again
});

test('the hold expires', () => {
  let t = 1000;
  const h = createSeekHold({ ttlMs: 30000, now: () => t });
  h.set(700);
  t = 30999; assert.equal(h.accept(162), false);
  t = 31001; assert.equal(h.accept(162), true);
  assert.equal(h.target(), null);
});

test('a newer seek replaces the target; clear() drops it', () => {
  const h = createSeekHold();
  h.set(700); h.set(1200);
  assert.equal(h.accept(700), false);
  assert.equal(h.accept(1201), true);
  h.set(50); h.clear();
  assert.equal(h.accept(900), true);
});

test('a target that is not a position holds nothing; a report that is not a number is refused while holding', () => {
  const h = createSeekHold();
  h.set(NaN); assert.equal(h.target(), null);
  h.set(-1); assert.equal(h.target(), null);
  h.set(0); assert.equal(h.target(), 0);
  assert.equal(h.accept(undefined), false);
  assert.equal(h.accept(3), true);
});
