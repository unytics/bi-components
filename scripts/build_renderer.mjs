// Builds the renderer the Python package carries: `bi-components render` (bin/render.mjs, src/outputs/) with ECharts,
// resvg (WebAssembly) and the Inter font inside (scripts/renderer/entry.mjs).
//
//   node scripts/build_renderer.mjs          build/renderer/bic-render.cjs: one CommonJS file, run by any Node 18+
//                                            (the pure wheel: bi_components/_bin/, with the system's node)
//   node scripts/build_renderer.mjs --sea    and build/renderer/bic-render (bic-render.exe on Windows): a Node single
//                                            executable application, this Node with the file inside, for this
//                                            platform (docs/examples/server/Dockerfile)
//   node scripts/build_renderer.mjs --targets
//                                            and build/renderer/<target>/bic-render (.exe), for every target of
//                                            scripts/node_binaries.json: the official Node of that platform with
//                                            the file inside (a platform wheel: bi_components/_bin/, no Node needed)
//
// --targets builds every executable on one Linux x64 machine (.github/workflows/wheels.yml), as on a base image: the
// official binaries of one pinned Node (scripts/node_binaries.json, sha256 checked; downloaded once into build/node/),
// the same blob in each (built once, without snapshot nor code cache: the only blob Node's docs say runs on another
// platform), injected with postject (ELF, PE, Mach-O), the targets side by side (one process each, as many at once as
// the machine has cores). The macOS ones are signed again, ad hoc, with rcodesign (apple-codesign: RCODESIGN, or the
// official build of its release pinned with its sha256 in scripts/rcodesign.json, downloaded once into build/rcodesign/
// and checked at every build): macOS on arm64 runs no binary without a valid signature, and the injection breaks the
// one of Node. The Windows ones keep the Authenticode signature of node.exe, which the injection
// invalidates (Windows runs it, as an unsigned program). Keep the version line of node_binaries.json the one the tests
// run on: a render in Python and a render in Node cannot differ. Nothing is published here.
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync, chmodSync, rmSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execFile, execFileSync } from 'node:child_process';
import { availableParallelism } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { componentModules, definitionKeysPlugin } from '../bin/define_keys.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'build', 'renderer');
const VERSION = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
// The sentinel of Node's single executable applications (postject), the same in every version
const FUSE = 'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2';
const POSTJECT = 'postject@1.0.0-alpha.6';

// The address of the worker, a text with no file: an absolute path on Windows too, where one needs its drive (createRequire)
export const WORKER_URL = 'file:///C:/dashboard_script_worker.js';

export async function buildBundle() {
  mkdirSync(OUT, { recursive: true });
  const file = path.join(OUT, 'bic-render.cjs');
  // The thread of the dashboard script, with QuickJS in it: a text of the renderer, which starts it (src/outputs/dashboard_script_node.js)
  const worker = path.join(OUT, 'dashboard_script_worker.txt');
  await build({
    entryPoints: [path.join(ROOT, 'scripts/renderer/dashboard_script_worker.mjs')],
    outfile: worker, bundle: true, platform: 'node', format: 'cjs', target: 'node18', minify: true, legalComments: 'none',
    loader: { '.wasm': 'binary' },
    define: { 'import.meta.url': JSON.stringify(WORKER_URL) },
  });
  copyFileSync(path.join(ROOT, 'dist', 'dashboard-script-vm.js'), path.join(OUT, 'dashboard_script_vm.txt'));
  await build({
    entryPoints: [path.join(ROOT, 'scripts/renderer/entry.mjs')],
    outfile: file,
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node18',
    minify: true,
    legalComments: 'eof',
    loader: { '.wasm': 'binary', '.otf': 'binary', '.txt': 'text' },
    alias: { 'bic:dashboard-script-worker': worker, 'bic:dashboard-script-vm': path.join(OUT, 'dashboard_script_vm.txt') },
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

const execFileAsync = promisify(execFile);
const sha256 = (file) => createHash('sha256').update(readFileSync(file)).digest('hex');

// A pinned download (url, sha256), kept in `dir` and checked against its sha256 at every build, from the cache or not
function pinnedDownload(dir, url, pinned, pins) {
  mkdirSync(dir, { recursive: true });
  const archive = path.join(dir, path.basename(new URL(url).pathname));
  if (!existsSync(archive) || sha256(archive) !== pinned) {
    execFileSync('curl', ['-fsSL', '--retry', '3', '-o', `${archive}.part`, url], { stdio: 'inherit' });
    const got = sha256(`${archive}.part`);
    if (got !== pinned) {
      rmSync(`${archive}.part`, { force: true });
      throw new Error(`${url}: sha256 ${got}, not the ${pinned} pinned in ${pins}`);
    }
    renameSync(`${archive}.part`, archive);
  }
  return archive;
}

// The official Node of a target (scripts/node_binaries.json): the archive of the release, downloaded once into
// build/node/<version>/ (the cache of wheels.yml), checked against its pinned sha256 at every build, and its node
// unpacked into build/node-unpacked/<version>/<target>/ (asynchronously: the targets unpack side by side)
export async function officialNode(pins, target) {
  const pin = pins.targets[target];
  const archive = pinnedDownload(path.join(ROOT, 'build', 'node', pins.version), pin.url, pin.sha256, 'scripts/node_binaries.json');
  const unpacked = path.join(ROOT, 'build', 'node-unpacked', pins.version, target);
  rmSync(unpacked, { recursive: true, force: true });
  mkdirSync(unpacked, { recursive: true });
  if (archive.endsWith('.zip')) {
    await execFileAsync('unzip', ['-q', '-j', archive, pin.binary, '-d', unpacked]);
  }
  else {
    await execFileAsync('tar', ['-xJf', archive, '--no-same-owner', '-C', unpacked, '--strip-components', String(pin.binary.split('/').length - 1), pin.binary]);
  }
  return path.join(unpacked, path.basename(pin.binary));
}

// rcodesign: RCODESIGN when set; otherwise, on a machine scripts/rcodesign.json pins a build for, the official build of
// the release of apple-codesign (github.com/indygreg/apple-platform-rs), its sha256 checked as for Node (the
// SHA256SUMS of the release lists the same), downloaded once into build/rcodesign/<version>/ (the cache of wheels.yml)
export function rcodesign(host) {
  if (process.env.RCODESIGN) {
    try {
      execFileSync(process.env.RCODESIGN, ['--version'], { stdio: 'ignore' });
    }
    catch {
      throw new Error(`RCODESIGN=${process.env.RCODESIGN} does not run`);
    }
    return process.env.RCODESIGN;
  }
  const pins = JSON.parse(readFileSync(path.join(ROOT, 'scripts', 'rcodesign.json'), 'utf8'));
  const pin = pins.targets[host];
  if (!pin) {
    throw new Error(`No rcodesign pinned for ${host} in scripts/rcodesign.json (${Object.keys(pins.targets).join(', ')}): the macOS executables are signed with rcodesign (apple-codesign ${pins.version}); set RCODESIGN`);
  }
  const dir = path.join(ROOT, 'build', 'rcodesign', pins.version);
  const archive = pinnedDownload(dir, pin.url, pin.sha256, 'scripts/rcodesign.json');
  const unpacked = path.join(dir, host);
  rmSync(unpacked, { recursive: true, force: true });
  mkdirSync(unpacked, { recursive: true });
  execFileSync('tar', ['-xzf', archive, '--no-same-owner', '-C', unpacked, '--strip-components', String(pin.binary.split('/').length - 1), pin.binary]);
  const signer = path.join(unpacked, path.basename(pin.binary));
  const version = execFileSync(signer, ['--version'], { encoding: 'utf8' }).trim();
  if (version !== `apple-codesign ${pins.version}`) {
    throw new Error(`${signer} --version said "${version}", not apple-codesign ${pins.version}`);
  }
  return signer;
}

// Runs `tasks` (functions returning a promise), `limit` at a time
async function pool(tasks, limit) {
  const results = new Array(tasks.length);
  let next = 0;
  const worker = async () => {
    while (next < tasks.length) {
      const index = next++;
      results[index] = await tasks[index]();
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, tasks.length) }, worker));
  return results;
}

// One command of one target, its output printed at once when it ends (the targets run side by side)
async function step(target, label, command, args) {
  try {
    const { stdout, stderr } = await execFileAsync(command, args, { cwd: OUT, maxBuffer: 64 * 1024 * 1024 });
    const output = `${stdout}${stderr}`.trim();
    console.log(`[${target}] ${label}${output ? `\n${output.replace(/^/gm, `[${target}]   `)}` : ''}`);
  }
  catch (error) {
    throw new Error(`[${target}] ${command} ${args.join(' ')} failed:\n${error.stdout ?? ''}${error.stderr ?? ''}${error.message}`);
  }
}

export async function buildTargets(bundle, only = null) {
  const pins = JSON.parse(readFileSync(path.join(ROOT, 'scripts', 'node_binaries.json'), 'utf8'));
  const host = `${process.platform === 'win32' ? 'win' : process.platform}-${process.arch}`;
  if (!pins.targets[host]) {
    throw new Error(`--targets runs on one of ${Object.keys(pins.targets).join(', ')}, not ${host}`);
  }
  const targets = only ?? Object.keys(pins.targets);
  const signer = targets.some((target) => target.startsWith('darwin-')) ? rcodesign(host) : null;
  // The blob is made by the Node it goes into, at the same version: the pinned one of this machine
  const blob = path.join(OUT, 'sea-prep.blob');
  writeFileSync(path.join(OUT, 'sea-config.json'), JSON.stringify({ main: bundle, output: blob, disableExperimentalSEAWarning: true, useSnapshot: false, useCodeCache: false }));
  const hostNode = await officialNode(pins, host);
  run(hostNode, ['--experimental-sea-config', 'sea-config.json']);
  // postject installed once by npx, before the targets each run it at the same time
  run('npx', ['--yes', POSTJECT, '--help'], { stdio: 'ignore' });
  const inject = (target) => async () => {
    const node = target === host ? hostNode : await officialNode(pins, target);
    const dir = path.join(OUT, target);
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(dir, { recursive: true });
    const executable = path.join(dir, target.startsWith('win-') ? 'bic-render.exe' : 'bic-render');
    copyFileSync(node, executable);
    chmodSync(executable, 0o755);
    const macho = target.startsWith('darwin-') ? ['--macho-segment-name', 'NODE_SEA'] : [];
    await step(target, 'postject', 'npx', ['--yes', POSTJECT, executable, 'NODE_SEA_BLOB', blob, '--sentinel-fuse', FUSE, ...macho]);
    if (macho.length) {
      // Ad hoc (no identity): what codesign --sign - does on a Mac, and what the linker gives a binary built there
      await step(target, 'rcodesign sign', signer, ['sign', executable]);
    }
    if (target === host) {
      const version = execFileSync(executable, ['--version'], { encoding: 'utf8' }).trim();
      if (version !== VERSION) {
        throw new Error(`${executable} --version said "${version}", not ${VERSION}`);
      }
    }
    return executable;
  };
  const executables = await pool(targets.map(inject), availableParallelism());
  const built = Object.fromEntries(targets.map((target, index) => [target, executables[index]]));
  rmSync(blob, { force: true });
  writeFileSync(path.join(OUT, 'targets.json'), `${JSON.stringify({ node: pins.version, targets: Object.fromEntries(Object.entries(built).map(([target, file]) => [target, { executable: path.relative(OUT, file), wheel: pins.targets[target].wheel }])) }, null, 2)}\n`);
  return built;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const bundle = await buildBundle();
  const mb = (file) => `${(statSync(file).size / 1e6).toFixed(1)} MB`;
  console.log(`${path.relative(ROOT, bundle)}: ${mb(bundle)}`);
  if (process.argv.includes('--sea')) {
    const executable = buildExecutable(bundle);
    console.log(`${path.relative(ROOT, executable)}: ${mb(executable)}`);
  }
  if (process.argv.includes('--targets')) {
    for (const executable of Object.values(await buildTargets(bundle))) {
      console.log(`${path.relative(ROOT, executable)}: ${mb(executable)}`);
    }
  }
}
