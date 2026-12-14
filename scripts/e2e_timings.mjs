// Refreshes tests/e2e/timings.json, the durations SHARD shares the browser checks out by (tests/e2e/shards.mjs), from
// the logs of tests/e2e/run.mjs: the line `✔ name (1234 ms)` of each check that passed.
//
//   node scripts/e2e_timings.mjs --run 123456789 [--run ...]   the jobs « browsers (…) » of runs of the Tests workflow
//                                                              (gh api: gh must be signed in; GITHUB_REPOSITORY, else
//                                                              unytics/bi-components)
//   node scripts/e2e_timings.mjs chromium.log webkit.log ...   logs of local runs (`node tests/e2e/run.mjs > x.log`),
//                                                              their browser read on their first line
//
// A browser measured here gets the median of its measures, rounded to 100 ms; its checks that were not measured keep
// their duration (a check only one of the parts ran, ONLY). The other browsers are kept as they are.

import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { TIMINGS_FILE } from '../tests/e2e/shards.mjs';

const BROWSERS = ['chromium', 'firefox', 'webkit'];
const repository = process.env.GITHUB_REPOSITORY || 'unytics/bi-components';
const gh = (address) => execFileSync('gh', ['api', address], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });

// [{ browser, text }]
const logs = [];
const args = process.argv.slice(2);
for (let index = 0; index < args.length; index += 1) {
  if (args[index] === '--run') {
    const run = args[(index += 1)];
    const { jobs } = JSON.parse(gh(`repos/${repository}/actions/runs/${run}/jobs?per_page=100`));
    for (const job of jobs) {
      const browser = job.name.match(/^browsers \((\w+)/)?.[1];
      if (browser && job.conclusion === 'success') {
        logs.push({ browser, text: gh(`repos/${repository}/actions/jobs/${job.id}/logs`) });
      }
    }
  }
  else {
    const text = readFileSync(args[index], 'utf8');
    const browser = text.match(/\b(chromium|firefox|webkit): serving /)?.[1];
    if (!browser) {
      throw new Error(`${args[index]}: no line "<browser>: serving ..." (a log of tests/e2e/run.mjs)`);
    }
    logs.push({ browser, text });
  }
}
if (!logs.length) {
  console.error('No log: give --run <id of a run> or log files (see the head of this script)');
  process.exit(1);
}

// { browser: { name: [ms...] } }
const measures = {};
for (const { browser, text } of logs) {
  for (const [, name, ms] of text.matchAll(/✔ (.+) \((\d+) ms\)\r?$/gm)) {
    ((measures[browser] ||= {})[name] ||= []).push(Number(ms));
  }
}

let timings;
try {
  timings = JSON.parse(readFileSync(TIMINGS_FILE, 'utf8'));
}
catch {
  timings = {};
}
timings.about = 'Durations of the checks of tests/e2e/run.mjs, in ms, by browser: SHARD shares the checks out by them (tests/e2e/shards.mjs). Refreshed by scripts/e2e_timings.mjs.';
timings.browsers ||= {};
for (const browser of BROWSERS.filter((name) => measures[name])) {
  const table = { ...timings.browsers[browser] };
  for (const [name, values] of Object.entries(measures[browser])) {
    const sorted = values.sort((a, b) => a - b);
    table[name] = Math.round(sorted[Math.floor((sorted.length - 1) / 2)] / 100) * 100;
  }
  timings.browsers[browser] = Object.fromEntries(Object.entries(table).sort(([a], [b]) => (a < b ? -1 : 1)));
  console.log(`${browser}: ${Object.keys(measures[browser]).length} checks measured, ${Object.keys(table).length} in all`);
}
writeFileSync(TIMINGS_FILE, `${JSON.stringify(timings, null, 2)}\n`);
