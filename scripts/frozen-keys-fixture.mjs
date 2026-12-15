// Writes tests/fixtures/frozen_keys.json: queries, their canonical JSON and their key (src/outputs/key.js). The
// Python package (bi_components.outputs.query_key) must give the same: tests/outputs.test.mjs and
// python/tests/test_outputs.py read the file.
//
//   node scripts/frozen-keys-fixture.mjs     after a change of the key: then read the diff
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { canonicalJson, queryKey } from '../src/outputs/key.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const FIXTURE = path.join(ROOT, 'tests/fixtures/frozen_keys.json');

export const SPECS = [
  { measures: ['revenue'], dimensions: ['country'] },
  { dimensions: ['country'], measures: ['revenue'] },
  { measures: ['revenue', 'orders'], dimensions: ['day'], filters: { channel: ['Web', 'Store'] }, dateRange: ['2026-11-01', '2026-11-30'] },
  { measures: ['revenue', 'orders'], dimensions: ['day'], filters: { channel: ['Store', 'Web'] }, dateRange: ['2026-11-01', '2026-11-30'] },
  { measures: ['orders', 'revenue'], dimensions: ['day'] },
  { measures: ['revenue'], filters: { year: [2026, 2025, '2024'], amount: { between: [10, 1.5] } } },
  { measures: ['revenue'], dimensions: ['country'], order: [{ field: 'revenue', desc: true }], limit: 10 },
  { table: 'orders', select: [{ expr: 'sum(amount)', as: 'total' }], where: "country = 'Français été'" },
  { measures: ['revenue'], compare: { period: 'previous_period' }, ratio: 0.25, tiny: 1e-7, big: 1e21, negative: -0.5 },
  { measures: ['revenue'], options: { empty: [], none: null, yes: true, no: false } },
];

export const buildFixture = () => ({
  description: 'Queries, their canonical JSON and their key: src/outputs/key.js writes them (node scripts/frozen-keys-fixture.mjs), bi_components.outputs.query_key gives the same.',
  cases: SPECS.map((spec) => ({ spec, canonical: canonicalJson(spec), key: queryKey(spec) })),
});

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  writeFileSync(FIXTURE, `${JSON.stringify(buildFixture(), null, 1)}\n`);
  console.log(`${path.relative(ROOT, FIXTURE)}: ${SPECS.length} cases`);
}
