// The worker of the dashboard scripts has no file: the address it is given must be a path on every system.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { WORKER_URL } from '../scripts/build_renderer.mjs';

test('the address of the worker is an absolute path on Windows and elsewhere', () => {
  assert.equal(fileURLToPath(WORKER_URL, { windows: true }), 'C:\\dashboard_script_worker.js');
  assert.equal(fileURLToPath(WORKER_URL, { windows: false }), '/C:/dashboard_script_worker.js');
});
