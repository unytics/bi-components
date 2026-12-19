// Writes, from the one list of the data components of the library (src/builtins.js), the files that import them:
//
// - src/definitions/index.js: every declaration, registered (the validator, the outputs, the Host, Node)
// - src/components/index.js: every drawing (the page: dist/bi-components.js)
// - src/outputs/blocks/index.js: every block of the outputs (dist/bi-components-outputs.js, bi-components/render)
// - src/tags/<tag>.js: one component in a page, bi-components/components/<tag> (a bundle of your own)
//
//   node scripts/builtins.mjs     after a change of src/builtins.js; tests/builtins.test.mjs fails until then
import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BUILTINS } from '../src/builtins.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WRITTEN = '// Written by `node scripts/builtins.mjs` from src/builtins.js: change the list there, not this file.';
const unique = (list) => Array.from(new Set(list));

function definitionsIndex() {
  const imports = unique(BUILTINS.map((builtin) => builtin.declaration)).map((file) => {
    const names = BUILTINS.filter((builtin) => builtin.declaration === file).map((builtin) => builtin.name);
    const named = names.filter((name) => name !== 'default');
    const parts = [names.includes('default') ? `${file.replace(/_(\w)/g, (_, letter) => letter.toUpperCase())}` : null, named.length ? `{ ${named.sort().join(', ')} }` : null].filter(Boolean);
    return `import ${parts.join(', ')} from './${file}.js';`;
  });
  const variable = (builtin) => (builtin.name === 'default' ? builtin.declaration.replace(/_(\w)/g, (_, letter) => letter.toUpperCase()) : builtin.name);
  return [
    WRITTEN,
    '//',
    '// The declarations of the data components of the library (src/registry.js), registered once in each realm: the',
    '// manifest (src/manifest.js), the validator, the outputs (src/outputs/) and the Host import this module. A declaration',
    '// says everything but how its component draws: its drawing (src/components/<name>.js) is loaded by the page only, so',
    '// that the Host, the outputs and Node carry no drawing code. Pure: each declaration here runs in Node too.',
    "import { declareBuiltin } from '../registry.js';",
    ...imports,
    '',
    `export const BUILTIN = [${BUILTINS.map(variable).join(', ')}];`,
    'BUILTIN.forEach(declareBuiltin);',
    '',
  ].join('\n');
}

function componentsIndex() {
  return [
    WRITTEN,
    '//',
    '// Every data component of the library in the page: one module each, which registers its component (its declaration',
    '// of src/definitions/ and its drawing, src/registry.js) and imports shared modules only, never another component.',
    '// dist/bi-components.js imports this list; a bundle of your own imports some of them (src/tags/<tag>.js) after',
    '// bi-components/core.',
    ...BUILTINS.map((builtin) => `import './${builtin.drawing}.js';`),
    '',
  ].join('\n');
}

function blocksIndex() {
  return [
    WRITTEN,
    '//',
    '// The blocks of the components of the library in the static outputs (src/outputs/content.js): one module each, which',
    '// adds outputs.block to the declaration of its component (src/registry.js: drawOutputs). Only the outputs load them:',
    '// the validator and the Host read the declarations alone. A component whose outputs.block is a word (\'kpi\',',
    '// \'value\', \'table\') or that has none has no module here.',
    ...unique(BUILTINS.filter((builtin) => builtin.block).map((builtin) => builtin.block)).map((file) => `import './${file}.js';`),
    '',
  ].join('\n');
}

const tagEntry = (builtin) => [
  WRITTEN,
  '//',
  `// <${builtin.tag}> in a bundle of your own: import 'bi-components/components/${builtin.tag}', after 'bi-components/core'`,
  '// (docs/reference/bundle.md). Its declaration and its drawing; its block of the outputs is in bi-components-outputs.js.',
  `import '../components/${builtin.drawing}.js';`,
  '',
].join('\n');

// path (relative to the root) -> its text
export function builtinFiles() {
  return {
    'src/definitions/index.js': definitionsIndex(),
    'src/components/index.js': componentsIndex(),
    'src/outputs/blocks/index.js': blocksIndex(),
    ...Object.fromEntries(BUILTINS.map((builtin) => [`src/tags/${builtin.tag}.js`, tagEntry(builtin)])),
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const tags = path.join(ROOT, 'src', 'tags');
  mkdirSync(tags, { recursive: true });
  for (const file of readdirSync(tags)) {
    rmSync(path.join(tags, file));
  }
  const files = builtinFiles();
  for (const [file, text] of Object.entries(files)) {
    writeFileSync(path.join(ROOT, file), text);
  }
  console.log(`Wrote ${Object.keys(files).length} files from src/builtins.js`);
}
