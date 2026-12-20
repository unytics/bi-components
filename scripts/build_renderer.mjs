// Builds the renderer the Python package carries: `bi-components render` (bin/render.mjs, src/outputs/) with ECharts,
// resvg (WebAssembly) and the Inter font inside (scripts/renderer/entry.mjs).
//
//   node scripts/build_renderer.mjs          build/renderer/bic-render.cjs: one CommonJS file, run by any Node 18+
//                                            (the pure wheel: bi_components/_bin/, with the system's node)
//   node scripts/build_renderer.mjs --sea    and build/renderer/bic-render (bic-render.exe on Windows): a Node single
//                                            executable application, this Node with the file inside (a platform
//                                            wheel: bi_components/_bin/, no Node needed)
//
// The executable is built on the platform it runs on (the job wheels of .github/workflows/tests.yml), with the Node
// the tests run on: a render in Python and a render in Node cannot differ. Nothing is published here.
import { copyFileSync, mkdirSync, readFileSync, writeFileSync, chmodSync, rmSync, statSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { componentModules, definitionKeysPlugin } from '../bin/define_keys.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'build', 'renderer');
const VERSION = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
// The sentinel of Node's single executable applications (postject), the same in every version
const FUSE = 'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2';
const POSTJECT = 'postject@1.0.0-alpha.6';

export async function buildBundle() {
  mkdirSync(OUT, { recursive: true });
  const file = path.join(OUT, 'bic-render.cjs');
  await build({
    entryPoints: [path.join(ROOT, 'scripts/renderer/entry.mjs')],
    outfile: file,
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node18',
    minify: true,
    legalComments: 'eof',
    loader: { '.wasm': 'binary', '.otf': 'binary' },
    // The components of the library without what draws in the page (bin/define_keys.mjs)
    plugins: [definitionKeysPlugin('outputs', { filter: componentModules(ROOT), prune: true })],
    define: { __BIC_VERSION__: JSON.stringify(VERSION) },
    // png_node.js reads its files from import.meta.url only without the assets the entry gives it
    logOverride: { 'empty-import-meta': 'silent' },
  });
  return file;
}

function run(command, args, options = {}) {
  execFileSync(command, args, { stdio: 'inherit', cwd: OUT, ...options });
}

export function buildExecutable(bundle) {
  const windows = process.platform === 'win32';
  const executable = path.join(OUT, windows ? 'bic-render.exe' : 'bic-render');
  const blob = path.join(OUT, 'sea-prep.blob');
  writeFileSync(path.join(OUT, 'sea-config.json'), JSON.stringify({ main: bundle, output: blob, disableExperimentalSEAWarning: true, useSnapshot: false, useCodeCache: false }));
  run(process.execPath, ['--experimental-sea-config', 'sea-config.json']);
  rmSync(executable, { force: true });
  copyFileSync(process.execPath, executable);
  chmodSync(executable, 0o755);
  const npx = windows ? 'npx.cmd' : 'npx';
  if (process.platform === 'darwin') {
    run('codesign', ['--remove-signature', executable]);
    run(npx, ['--yes', POSTJECT, executable, 'NODE_SEA_BLOB', blob, '--sentinel-fuse', FUSE, '--macho-segment-name', 'NODE_SEA'], { shell: windows });
    run('codesign', ['--sign', '-', executable]);
  }
  else {
    run(npx, ['--yes', POSTJECT, executable, 'NODE_SEA_BLOB', blob, '--sentinel-fuse', FUSE], { shell: windows });
  }
  rmSync(blob, { force: true });
  const version = execFileSync(executable, ['--version'], { encoding: 'utf8' }).trim();
  if (version !== VERSION) {
    throw new Error(`${executable} --version said "${version}", not ${VERSION}`);
  }
  return executable;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const bundle = await buildBundle();
  const mb = (file) => `${(statSync(file).size / 1e6).toFixed(1)} MB`;
  console.log(`${path.relative(ROOT, bundle)}: ${mb(bundle)}`);
  if (process.argv.includes('--sea')) {
    const executable = buildExecutable(bundle);
    console.log(`${path.relative(ROOT, executable)}: ${mb(executable)}`);
  }
}
