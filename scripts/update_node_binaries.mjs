// Pins the official Node binaries the platform wheels are built from (scripts/node_binaries.json), for a person who
// updates Node; the build (scripts/build_renderer.mjs --targets) only checks the sha256 pinned here.
//
//   node scripts/update_node_binaries.mjs 22.24.0
//
// Downloads SHASUMS256.txt of that release from nodejs.org and its signature (SHASUMS256.txt.sig), checks the
// signature with gpgv against the keys of the people who release Node (github.com/nodejs/release-keys,
// gpg-only-active-keys/pubring.kbx), and writes the URL and the sha256 of the binary of each target. Fails, writing
// nothing, when the signature does not check or a binary is missing. Needs curl and gpgv (gnupg). The keys are
// taken from the repository of the keys at the time of the update: check the key that signed (gpgv prints it) is
// listed in the README of github.com/nodejs/node, Release keys.
//
// Keep the version line the tests run on (node-version in .github/workflows/*.yml): a render in Python and a render in
// Node cannot differ. The minimum macOS of the wheels (macosx_11_0) is the one of Node's binaries (BUILDING.md of
// the version: "macOS >= 11.0"); a new line may raise it: then change the tags below and in release.yml.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PINS = path.join(ROOT, 'scripts', 'node_binaries.json');
const KEYS = 'https://raw.githubusercontent.com/nodejs/release-keys/HEAD/gpg-only-active-keys/pubring.kbx';

// The target (Node's name of the platform), the file of the release that holds its node, the node inside it, and the
// platform tag of its wheel
export const TARGETS = {
  'linux-x64': { file: (v) => `node-v${v}-linux-x64.tar.xz`, binary: (v) => `node-v${v}-linux-x64/bin/node`, wheel: 'manylinux_2_28_x86_64' },
  'linux-arm64': { file: (v) => `node-v${v}-linux-arm64.tar.xz`, binary: (v) => `node-v${v}-linux-arm64/bin/node`, wheel: 'manylinux_2_28_aarch64' },
  'darwin-arm64': { file: (v) => `node-v${v}-darwin-arm64.tar.xz`, binary: (v) => `node-v${v}-darwin-arm64/bin/node`, wheel: 'macosx_11_0_arm64' },
  'darwin-x64': { file: (v) => `node-v${v}-darwin-x64.tar.xz`, binary: (v) => `node-v${v}-darwin-x64/bin/node`, wheel: 'macosx_11_0_x86_64' },
  'win-x64': { file: (v) => `node-v${v}-win-x64.zip`, binary: (v) => `node-v${v}-win-x64/node.exe`, wheel: 'win_amd64' },
  'win-arm64': { file: (v) => `node-v${v}-win-arm64.zip`, binary: (v) => `node-v${v}-win-arm64/node.exe`, wheel: 'win_arm64' },
};

function main(version) {
  if (!/^\d+\.\d+\.\d+$/.test(version ?? '')) {
    throw new Error('Usage: node scripts/update_node_binaries.mjs <version>, for instance 22.24.0');
  }
  const base = `https://nodejs.org/dist/v${version}/`;
  const dir = mkdtempSync(path.join(tmpdir(), 'node-shasums-'));
  try {
    const get = (url, name) => execFileSync('curl', ['-fsSL', '--retry', '3', '-o', path.join(dir, name), url], { stdio: 'inherit' });
    get(`${base}SHASUMS256.txt`, 'SHASUMS256.txt');
    get(`${base}SHASUMS256.txt.sig`, 'SHASUMS256.txt.sig');
    get(KEYS, 'pubring.kbx');
    // gpgv exits non-zero unless a key of the keyring made a good signature
    execFileSync('gpgv', ['--keyring', path.join(dir, 'pubring.kbx'), path.join(dir, 'SHASUMS256.txt.sig'), path.join(dir, 'SHASUMS256.txt')], { stdio: 'inherit' });
    const sums = new Map(readFileSync(path.join(dir, 'SHASUMS256.txt'), 'utf8').trim().split('\n').map((line) => line.split(/\s+/).reverse()));
    const targets = {};
    for (const [name, target] of Object.entries(TARGETS)) {
      const file = target.file(version);
      const sha256 = sums.get(file);
      if (!sha256) {
        throw new Error(`SHASUMS256.txt of ${version} has no ${file}`);
      }
      targets[name] = { url: base + file, sha256, binary: target.binary(version), wheel: target.wheel };
    }
    const pins = {
      comment: 'Written by scripts/update_node_binaries.mjs (signature of SHASUMS256.txt checked); read by scripts/build_renderer.mjs --targets',
      version,
      targets,
    };
    writeFileSync(PINS, `${JSON.stringify(pins, null, 2)}\n`);
    console.log(`${path.relative(ROOT, PINS)}: Node ${version}, ${Object.keys(targets).length} targets`);
  }
  finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv[2]);
}
