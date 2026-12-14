// How SHARD shares the browser checks out (tests/e2e/shards.mjs), and the file of durations it reads
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { assignShards, readTimings, TIMINGS_FILE } from './e2e/shards.mjs';

test('the longest checks go to different parts, and the parts end together', () => {
  // One check in two put 40 s, 30 s and 21 s in the same half
  const timings = { a: 40000, b: 1000, c: 30000, d: 1000, e: 21000, f: 1000, g: 5000, h: 5000 };
  const names = Object.keys(timings);
  const { parts, loads } = assignShards(names, timings, 2);
  assert.notEqual(parts[names.indexOf('a')], parts[names.indexOf('c')]);
  assert.deepEqual(loads, [52000, 52000]);
  assert.equal(loads.reduce((sum, load) => sum + load, 0), Object.values(timings).reduce((sum, ms) => sum + ms, 0));
});

test('every check is in exactly one part, the same split whatever the part asking', () => {
  const names = Array.from({ length: 37 }, (item, index) => `check ${index}`);
  const timings = Object.fromEntries(names.map((name, index) => [name, ((index * 7919) % 97) * 100]));
  const first = assignShards(names, timings, 3);
  assert.deepEqual(assignShards(names, timings, 3), first);
  assert.equal(first.parts.length, names.length);
  assert.ok(first.parts.every((part) => part >= 0 && part < 3));
  // Greedy, longest first: no part has more than the others plus the longest check
  assert.ok(Math.max(...first.loads) - Math.min(...first.loads) <= Math.max(...Object.values(timings)));
});

test('a check the durations do not know weighs their median; with none known, the split still covers every check', () => {
  const timings = { a: 1000, b: 3000, c: 9000 };
  const { fallback, loads } = assignShards(['a', 'b', 'c', 'new one'], timings, 2);
  assert.equal(fallback, 3000);
  assert.equal(loads[0] + loads[1], 16000);
  const blind = assignShards(['x', 'y', 'z'], {}, 2);
  assert.deepEqual(blind.parts, [0, 1, 0]);
  // A single part runs everything
  assert.deepEqual(assignShards(['a', 'b', 'new'], timings, 1).parts, [0, 0, 0]);
});

test('timings.json gives a duration in ms to the checks of each browser', () => {
  const file = JSON.parse(readFileSync(TIMINGS_FILE, 'utf8'));
  for (const browser of ['chromium', 'firefox', 'webkit']) {
    const timings = readTimings(browser);
    assert.ok(Object.keys(timings).length > 50, browser);
    assert.ok(Object.values(timings).every((ms) => Number.isInteger(ms) && ms >= 0), browser);
    assert.deepEqual(timings, file.browsers[browser]);
  }
  // An unknown browser takes those of chromium
  assert.deepEqual(readTimings('other'), file.browsers.chromium);
});
