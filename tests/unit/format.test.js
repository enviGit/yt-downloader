import assert from 'node:assert/strict';
import { test } from 'node:test';

import { detectLanguage, LANGUAGES, pick, QUALITIES, THEMES } from '../../src/js/catalog.js';
import { fileName, formatDuration, formatSpeed, interpolate } from '../../src/js/format.js';
import { isNewer } from '../../src/js/version.js';

test('formatSpeed scales units and hides meaningless values', () => {
  assert.equal(formatSpeed(0.5), '1 B/s');
  assert.equal(formatSpeed(900), '900 B/s');
  assert.equal(formatSpeed(1536), '2 KB/s');
  assert.equal(formatSpeed(2.5 * 1024 ** 2), '2.5 MB/s');
  assert.equal(formatSpeed(3 * 1024 ** 4), '3072.0 GB/s');
  for (const value of [0, -1, null, undefined, NaN, Infinity]) assert.equal(formatSpeed(value), '');
});

test('formatDuration handles minutes, hours and bad input', () => {
  assert.equal(formatDuration(0), '00:00');
  assert.equal(formatDuration(59.6), '01:00');
  assert.equal(formatDuration(75), '01:15');
  assert.equal(formatDuration(3605), '1:00:05');
  assert.equal(formatDuration(36_000), '10:00:00');
  for (const value of [-1, null, undefined, NaN]) assert.equal(formatDuration(value), '');
});

test('fileName understands both path separators', () => {
  assert.equal(fileName('C:\\Users\\Paweł\\a [x].mp3'), 'a [x].mp3');
  assert.equal(fileName('/home/p/a.mp4'), 'a.mp4');
});

test('interpolate keeps zeros and unknown placeholders', () => {
  assert.equal(interpolate('{done}/{total} {x}', { done: 0, total: 3 }), '0/3 {x}');
});

test('isNewer compares numerically and ignores malformed tags', () => {
  assert.ok(isNewer('v0.10.0', '0.9.9'));
  assert.ok(isNewer('v1.0.0', '0.99.99'));
  assert.ok(!isNewer('v0.2.2', '0.2.3'));
  assert.ok(!isNewer('v0.2.3', '0.2.3'));
  for (const tag of [undefined, null, '', 'nightly', 'v1']) assert.ok(!isNewer(tag, '0.2.3'));
});

test('detectLanguage picks the first supported locale', () => {
  assert.equal(detectLanguage(['pl-PL', 'en-US']), 'pl');
  assert.equal(detectLanguage(['cs', 'de-AT']), 'de');
  assert.equal(detectLanguage(['cs']), 'en');
  assert.equal(detectLanguage([]), 'en');
});

test('pick replaces stale saved values with the default', () => {
  assert.equal(pick(THEMES, 'theme-removed'), THEMES[0].value);
  assert.equal(pick(LANGUAGES, 'pl'), 'pl');
  assert.equal(pick(QUALITIES.video, null), 'best');
});
