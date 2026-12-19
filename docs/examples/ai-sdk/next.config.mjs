import path from 'node:path';
import { fileURLToPath } from 'node:url';

// The example imports the library from the repository (../../../src, ../../../dist): the root of the build is the
// repository. In your app, import it from the package: `bi-components`, `bi-components/dashboard`... (the entries of its package.json).
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
// The path the app is served under, given at build time: '' locally, /bi-components/examples/<name>/live in the
// image of the site (Dockerfile). The pages read it too, for the addresses they fetch.
const BASE_PATH = process.env.BASE_PATH || '';

export default {
  basePath: BASE_PATH,
  env: { BASE_PATH },
  // A server of its own and the files it needs (.next/standalone), for the image (Dockerfile)
  output: 'standalone',
  turbopack: { root: ROOT },
  outputFileTracingRoot: ROOT,
  // DuckDB is a native module: loaded by Node, not bundled
  serverExternalPackages: ['@duckdb/node-api'],
};
