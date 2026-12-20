// --components file.mjs, for validate, reference, manifest and render: a module whose default export defines components
// outside the library, as a page does with window.BIComponents:
//
//   export default ({ define }) => define({ tag: 'acme-gauge', type: 'echarts', summary: '...', attributes: {...}, render(data, ctx) {...} });
//
// Nothing is drawn here: the elements are defined for what the validator, the reference and the outputs read of them.
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { define } from '../src/registry.js';
// (each definition checked: what is wrong is said with what to write)
import '../src/definition_check.js';

// The module of a file. import() first; a Node single executable application (bic-render of the Python package)
// cannot import a file of the disk, it can require one: require() of an ES module, Node 22.12 and later.
async function importFile(file) {
  const absolute = path.resolve(file);
  try {
    return await import(pathToFileURL(absolute).href);
  }
  catch (error) {
    if (!['ERR_UNKNOWN_BUILTIN_MODULE', 'ERR_REQUIRE_ESM', 'ERR_VM_DYNAMIC_IMPORT_CALLBACK_MISSING', 'ERR_VM_DYNAMIC_IMPORT_CALLBACK_MISSING_FLAG'].includes(error?.code) && !/dynamic import|import\(\)/i.test(error?.message || '')) {
      throw error;
    }
    try {
      return createRequire(process.execPath)(absolute);
    }
    catch (required) {
      throw new Error(`${required.message}${required.code === 'ERR_REQUIRE_ESM' ? ' (a module of components needs Node 22.12 or later here)' : ''}`);
    }
  }
}

// Defines the components of each file. Fail: an error of the class given (the usage error of the command)
export async function loadComponents(files, Fail = Error) {
  for (const file of files) {
    let module;
    try {
      module = await importFile(file);
    }
    catch (error) {
      throw new Fail(`--components ${file}: cannot load it: ${error.message}`);
    }
    if (typeof module.default !== 'function') {
      throw new Fail(`--components ${file}: its default export is a function ({ define }) that defines the components, such as export default ({ define }) => define({ tag: 'acme-gauge', type: 'echarts', ... })`);
    }
    await module.default({ define });
  }
}
