// How SHARD shares the checks of tests/e2e/run.mjs out: by their duration, measured (tests/e2e/timings.json), so that
// the jobs of a browser end together. One check in two put the three slowest checks in the same half.
//
// Greedy, longest first (LPT): each check, from the longest, goes to the part that has the least to do so far. A check
// the file of durations does not know (a new one, a renamed one) weighs the median of those it knows. Every job
// computes the same split: it depends only on the names, in the order of the file, and on timings.json.

import { readFileSync } from 'node:fs';

export const TIMINGS_FILE = new URL('./timings.json', import.meta.url);

// The durations of a browser, { name: ms }: those of chromium when the browser has none
export function readTimings(browser, file = TIMINGS_FILE) {
  let all;
  try {
    all = JSON.parse(readFileSync(file, 'utf8'));
  }
  catch {
    return {};
  }
  return all.browsers?.[browser] || all.browsers?.chromium || {};
}

const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted.length ? sorted[Math.floor((sorted.length - 1) / 2)] : 1000;
};

// The part (0 to shards - 1) of each name, in the order given, and the expected load of each part (ms)
export function assignShards(names, timings, shards) {
  const known = names.filter((name) => Number.isFinite(timings[name])).map((name) => timings[name]);
  const fallback = median(known);
  const weight = (name) => (Number.isFinite(timings[name]) ? timings[name] : fallback);
  const order = names.map((name, index) => index).sort((a, b) => weight(names[b]) - weight(names[a]) || a - b);
  const loads = new Array(shards).fill(0);
  const parts = new Array(names.length);
  for (const index of order) {
    let lightest = 0;
    for (let part = 1; part < shards; part += 1) {
      if (loads[part] < loads[lightest]) {
        lightest = part;
      }
    }
    parts[index] = lightest;
    loads[lightest] += weight(names[index]);
  }
  return { parts, loads, fallback };
}
