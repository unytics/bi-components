// The page script on a server: QuickJS, a JavaScript engine compiled to WebAssembly, with nothing of Node in it: no
// file, no network, no process, no clock. It runs in a worker thread (page_script_node.js stops it at its deadline):
// this module is what the thread runs, for one script.
import { parentPort, workerData } from 'node:worker_threads';
import { newQuickJSWASMModuleFromVariant, newVariant, shouldInterruptAfterDeadline } from 'quickjs-emscripten-core';
import { formatValue } from '../format.js';
import { ALLOWED, SOURCE_NAME, failure, tooLong, wrap } from '../page_script.js';

const MEMORY = 32e6;
const STACK = 256 * 1024;
// No code made from a text (as the policy of a frame, without 'unsafe-eval'), and no global but those of ALLOWED
const PREPARE = `for (const make of [function () {}, async function () {}, function* () {}, async function* () {}]) { Object.defineProperty(Object.getPrototypeOf(make), 'constructor', { value: undefined }); }
(() => { const kept = ${JSON.stringify(ALLOWED)}; const all = globalThis; for (const name of Object.getOwnPropertyNames(all)) { if (!kept.includes(name)) { delete all[name]; } } })();`;

// The operations of a script. input: { date, lang, rows, reads }
async function run(QuickJS, code, input, ms) {
  const text = JSON.stringify(input);
  const runtime = QuickJS.newRuntime();
  // (the rows are copied three times: the text, the values, those the script makes)
  runtime.setMemoryLimit(Math.max(MEMORY, text.length * 24));
  runtime.setMaxStackSize(STACK);
  runtime.setInterruptHandler(shouldInterruptAfterDeadline(Date.now() + ms));
  const vm = runtime.newContext();
  const fail = (handle) => {
    const error = vm.dump(handle) ?? {};
    handle.dispose();
    throw error.message === 'interrupted' ? tooLong(ms) : failure(typeof error === 'object' ? error : { message: String(error) });
  };
  const take = (result) => (result.error ? fail(result.error) : result.value);
  take(vm.evalCode(PREPARE)).dispose();
  const script = take(vm.evalCode(wrap(code, ['eval']), SOURCE_NAME));
  const format = vm.newFunction('format', (value, name) => {
    try {
      return vm.newString(String(formatValue(vm.dump(value), vm.dump(name) ?? undefined, { locale: input.lang })));
    }
    catch (error) {
      return { error: vm.newError(error.message) };
    }
  });
  const result = vm.callFunction(script, vm.undefined, vm.newString(text), format, vm.getProp(vm.global, 'Date'), vm.getProp(vm.global, 'Math'));
  return JSON.parse(vm.getString(take(result)));
}

// The thread answers 'ready' once the engine is loaded (the deadline runs from there), then { operations } or { error }.
// Nothing is freed: the thread ends with the script. wasm: the engine, when it is not read from node_modules
export async function serve(variant, wasm = null) {
  const QuickJS = await newQuickJSWASMModuleFromVariant(wasm ? newVariant(variant, { wasmBinary: wasm }) : variant);
  const { code, input, ms } = workerData;
  parentPort.postMessage('ready');
  try {
    parentPort.postMessage({ operations: await run(QuickJS, code, input, ms) });
  }
  catch (error) {
    parentPort.postMessage({ error: error.name === 'PageScriptError' ? error.message : failure(error).message });
  }
}
