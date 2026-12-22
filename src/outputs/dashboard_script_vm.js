// The dashboard script on a server: QuickJS, a JavaScript engine compiled to WebAssembly, with nothing of Node in it: no
// file, no network, no process. The document is linkedom, loaded in it (dashboard_script_linkedom.js, `library`). It runs in a
// worker thread (dashboard_script_node.js stops it at its deadline): this module is what the thread runs, for one script.
import { parentPort, workerData } from 'node:worker_threads';
import { newQuickJSWASMModuleFromVariant, newVariant, shouldInterruptAfterDeadline } from 'quickjs-emscripten-core';
import { formatValue } from '../format.js';
import { SOURCE_NAME, failure, tooLong, wrap } from '../dashboard_script.js';
import { replay } from './dashboard_script_replay.js';

const MEMORY = 96e6;
const STACK = 512 * 1024;
// No code made from a text, as in a frame (its policy has no 'unsafe-eval')
const NO_CODE = `for (const make of [function () {}, async function () {}, function* () {}, async function* () {}]) { Object.defineProperty(Object.getPrototypeOf(make), 'constructor', { value: undefined }); } delete globalThis.eval; delete globalThis.Function;`;

async function open(variant, wasm) {
  const { library, input, lang } = workerData;
  const QuickJS = await newQuickJSWASMModuleFromVariant(wasm ? newVariant(variant, { wasmBinary: wasm }) : variant);
  const text = JSON.stringify(input);
  const runtime = QuickJS.newRuntime();
  // (the page is copied several times: the text, the document, those the script makes; and the rows)
  runtime.setMemoryLimit(MEMORY + (text.length + JSON.stringify(workerData.answers).length) * 24);
  runtime.setMaxStackSize(STACK);
  const vm = runtime.newContext();
  const take = (result, ms = null) => {
    if (!result.error) {
      return result.value;
    }
    const error = vm.dump(result.error) ?? {};
    throw ms && error.message === 'interrupted' ? tooLong(ms) : failure(error !== null && typeof error === 'object' ? error : { message: String(error) });
  };
  take(vm.evalCode(library, 'document.js'));
  take(vm.evalCode(NO_CODE));
  const format = vm.newFunction('format', (value, name) => {
    try {
      return vm.newString(String(formatValue(vm.dump(value), vm.dump(name) ?? undefined, { locale: lang })));
    }
    catch (error) {
      return { error: vm.newError(error.message) };
    }
  });
  const given = take(vm.evalCode(`(${text.replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029')})`));
  return ({ code, ms, answers, errors }) => {
    runtime.setInterruptHandler(shouldInterruptAfterDeadline(Date.now() + ms));
    const script = take(vm.evalCode(wrap(code), SOURCE_NAME), ms);
    const run = take(vm.callFunction(vm.getProp(vm.global, 'openDashboardScript'), vm.undefined, script, given, format), ms);
    const call = (name, ...args) => vm.dump(take(vm.callFunction(vm.getProp(run, name), run, ...args.map((arg) => vm.newString(arg))), ms));
    const { asked, respond } = replay({ answers, errors, state: input.state });
    for (;;) {
      const jobs = runtime.executePendingJobs();
      if (jobs.error) {
        take(jobs, ms);
      }
      const { done, error } = JSON.parse(call('state'));
      if (error) {
        throw error.message === 'interrupted' ? tooLong(ms) : failure(error);
      }
      if (done) {
        return { asked: asked(), html: call('html') };
      }
      const { missing, results } = respond(JSON.parse(call('take')));
      if (missing) {
        return { asked: asked(), missing };
      }
      call('answer', JSON.stringify(results));
    }
  };
}

// The thread answers 'ready' once the engine and the document are loaded (the deadline runs from there), then { result } or
// { error }. Nothing is freed: the thread ends with the script. wasm: the engine, when it is not read from node_modules
export async function serve(variant, wasm = null) {
  try {
    const run = await open(variant, wasm);
    parentPort.postMessage('ready');
    parentPort.postMessage({ result: run(workerData) });
  }
  catch (error) {
    parentPort.postMessage({ error: error.name === 'DashboardScriptError' ? error.message : failure(error).message });
  }
}
