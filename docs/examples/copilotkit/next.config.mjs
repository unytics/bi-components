import path from 'node:path';
import { fileURLToPath } from 'node:url';

// The example imports the library from the repository (../../../src, ../../../dist): the root of the build is the
// repository. In your app, import it from the package: `bi-components`, `bi-components/src/...`.
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

export default {
  turbopack: { root: ROOT },
  outputFileTracingRoot: ROOT,
  // DuckDB is a native module: loaded by Node, not bundled
  serverExternalPackages: ['@duckdb/node-api'],
};
