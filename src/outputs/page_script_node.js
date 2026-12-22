// Runs the page script in Node: a worker thread for each run, ended with the script or at its deadline. The thread is what
// makes the deadline sure: QuickJS looks at its own only every few thousand operations, which may take seconds.
//
// quickjs-emscripten-core and @jitl/quickjs-wasmfile-release-sync are optional dependencies of the npm package, loaded only
// for a page with a script. The renderer of the Python package has the thread in it (__BIC_RENDER_ASSETS__.pageScript).
import { PageScriptError, SCRIPT_MS, tooLong } from '../page_script.js';

// What the thread has on top of the deadline: QuickJS then says it itself, in most cases
const GRACE_MS = 250;
const START_MS = 15000;

// (code, { date, lang, rows, reads }) -> its operations; throws a PageScriptError
export async function runPageScript(code, input, { ms = SCRIPT_MS } = {}) {
  const { Worker } = await import('node:worker_threads');
  const bundled = globalThis.__BIC_RENDER_ASSETS__?.pageScript;
  const options = { workerData: { code, input, ms }, env: {}, resourceLimits: { maxOldGenerationSizeMb: 512 } };
  const worker = bundled ? new Worker(bundled, { ...options, eval: true }) : new Worker(new URL('./page_script_worker.js', import.meta.url), options);
  let timer;
  try {
    return await new Promise((resolve, reject) => {
      const until = (time, error) => {
        clearTimeout(timer);
        timer = setTimeout(() => reject(error), time);
      };
      until(START_MS, new PageScriptError(`The page script could not start in ${START_MS / 1000} s.`));
      worker.on('message', (message) => {
        if (message === 'ready') {
          until(ms + GRACE_MS, tooLong(ms));
        }
        else if (message.error) {
          reject(new PageScriptError(message.error));
        }
        else {
          resolve(message.operations);
        }
      });
      worker.on('error', (error) => reject(error.code === 'ERR_MODULE_NOT_FOUND'
        ? new PageScriptError(`A page script needs quickjs-emscripten-core and @jitl/quickjs-wasmfile-release-sync (optional dependencies): npm install quickjs-emscripten-core@0.32.0 @jitl/quickjs-wasmfile-release-sync@0.32.0 (${error.message})`)
        : new PageScriptError(`The page script failed: ${error.message}`)));
      worker.on('exit', (exit) => reject(new PageScriptError(`The page script stopped (exit ${exit}).`)));
    });
  }
  finally {
    clearTimeout(timer);
    await worker.terminate();
  }
}
