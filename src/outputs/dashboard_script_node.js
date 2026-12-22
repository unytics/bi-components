// Runs the dashboard script in Node: a worker thread for each run, ended with the script or at its deadline. The thread is what
// makes the deadline sure: QuickJS looks at its own only every few thousand operations, which may take seconds.
//
// quickjs-emscripten-core and @jitl/quickjs-wasmfile-release-sync are optional dependencies of the npm package, loaded only
// for a page with a script. The renderer of the Python package has the thread in it (__BIC_RENDER_ASSETS__.dashboardScript).
import { readFile } from 'node:fs/promises';
import { DashboardScriptError, SCRIPT_MS, tooLong } from '../dashboard_script.js';

// What the thread has on top of the deadline: QuickJS then says it itself, in most cases
const GRACE_MS = 250;
const START_MS = 15000;

// The document of the script (linkedom), bundled by scripts/build.mjs. (read when it is needed: the executable of the
// Python package has it inside, and no address of its own)
const readLibrary = () => readFile(new URL('../../dist/dashboard-script-vm.js', import.meta.url), 'utf8');

// (code, { html, day, lang, state, answers, errors }) -> { asked, html } with the answers it needs, else { asked, missing }: the
// queries to answer, [{ key, spec }], before it is run again from the start. Throws a DashboardScriptError
export async function runDashboardScript(code, input, { ms = SCRIPT_MS } = {}) {
  const { Worker } = await import('node:worker_threads');
  const bundled = globalThis.__BIC_RENDER_ASSETS__?.dashboardScript;
  const { lang, answers, errors, ...given } = input;
  const library = globalThis.__BIC_RENDER_ASSETS__?.dashboardScriptVm ?? await readLibrary();
  const options = { workerData: { library, code, input: given, answers, errors, lang, ms }, env: {}, resourceLimits: { maxOldGenerationSizeMb: 512 } };
  const worker = bundled ? new Worker(bundled, { ...options, eval: true }) : new Worker(new URL('./dashboard_script_worker.js', import.meta.url), options);
  let timer;
  try {
    return await new Promise((resolve, reject) => {
      const until = (time, error) => {
        clearTimeout(timer);
        timer = setTimeout(() => reject(error), time);
      };
      until(START_MS, new DashboardScriptError(`The dashboard script could not start in ${START_MS / 1000} s.`));
      worker.on('message', (message) => {
        if (message === 'ready') {
          until(ms + GRACE_MS, tooLong(ms));
        }
        else if (message.error) {
          reject(new DashboardScriptError(message.error));
        }
        else {
          resolve(message.result);
        }
      });
      worker.on('error', (error) => reject(error.code === 'ERR_MODULE_NOT_FOUND'
        ? new DashboardScriptError(`A dashboard script needs quickjs-emscripten-core and @jitl/quickjs-wasmfile-release-sync (optional dependencies): npm install quickjs-emscripten-core@0.32.0 @jitl/quickjs-wasmfile-release-sync@0.32.0 (${error.message})`)
        : new DashboardScriptError(`The dashboard script failed: ${error.message}`)));
      worker.on('exit', (exit) => reject(new DashboardScriptError(`The dashboard script stopped (exit ${exit}).`)));
    });
  }
  finally {
    clearTimeout(timer);
    await worker.terminate();
  }
}
