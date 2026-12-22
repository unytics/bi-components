// The dashboard script on a server: QuickJS, a JavaScript engine compiled to WebAssembly, with nothing of Node in it: no
// file, no network, no process. The document is linkedom, loaded in it (dashboard_script_linkedom.js, `library`). It runs in a
// worker thread (dashboard_script_node.js stops it at its deadline): this module is what the thread runs, for one script.
import { parentPort, workerData } from 'node:worker_threads';
import { newQuickJSWASMModuleFromVariant, newVariant, shouldInterruptAfterDeadline } from 'quickjs-emscripten-core';
import { formatValue } from '../format.js';
import { SOURCE_NAME, failure, tooLong, wrap } from '../dashboard_script.js';

const MEMORY = 96e6;
const STACK = 512 * 1024;
// No code made from a text, as in a frame (its policy has no 'unsafe-eval')
const NO_CODE = `for (const make of [function () {}, async function () {}, function* () {}, async function* () {}]) { Object.defineProperty(Object.getPrototypeOf(make), 'constructor', { value: undefined }); } delete globalThis.eval; delete globalThis.Function;`;

async function open(variant, wasm) {
  const { library, input, lang } = workerData;
  const QuickJS = await newQuickJSWASMModuleFromVariant(wasm ? newVariant(variant, { wasmBinary: wasm }) : variant);
  const text = JSON.stringify(input);
  const runtime = QuickJS.newRuntime();
  // (the page and the rows are copied several times: the text, the values, the document, those the script makes)
  runtime.setMemoryLimit(MEMORY + text.length * 24);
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
  return ({ code, ms }) => {
    runtime.setInterruptHandler(shouldInterruptAfterDeadline(Date.now() + ms));
    const script = take(vm.evalCode(wrap(code), SOURCE_NAME), ms);
    return vm.getString(take(vm.callFunction(vm.getProp(vm.global, 'runDashboardScript'), vm.undefined, script, given, format), ms));
  };
}

// The thread answers 'ready' once the engine and the document are loaded (the deadline runs from there), then { html } or
// { error }. Nothing is freed: the thread ends with the script. wasm: the engine, when it is not read from node_modules
export async function serve(variant, wasm = null) {
  try {
    const run = await open(variant, wasm);
    parentPort.postMessage('ready');
    parentPort.postMessage({ html: run(workerData) });
  }
  catch (error) {
    parentPort.postMessage({ error: error.name === 'DashboardScriptError' ? error.message : failure(error).message });
  }
}
