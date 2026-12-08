import { fileURLToPath } from 'node:url';
import adapter from '@sveltejs/adapter-static';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vite';

// Where the FastAPI server runs during `npm run dev` (see README.md)
const API = process.env.API || 'http://127.0.0.1:8001';
const server = {
  // The sandboxed dashboard asks ../playground/api/queries, as on unytics.io: here, the FastAPI server
  proxy: { '/playground/api': { target: API, rewrite: (path) => path.replace(/^\/playground/, '') } },
  // A sandboxed frame has no origin: it may load the files of static/bi-components/ only with this header
  // (GitHub Pages sends it for every file)
  headers: { 'access-control-allow-origin': '*' },
};

export default defineConfig({
  plugins: [
    sveltekit({
      // Every page is written to HTML at build time (prerender in src/routes/+layout.js): a folder of static
      // files, for GitHub Pages or any static host. In dist/, as the React and Vue apps
      adapter: adapter({ pages: 'dist', assets: 'dist' }),
      paths: {
        // Where the app is published: /bi-components/examples/svelte on unytics.io (BASE_PATH, set by
        // scripts/build_apps.mjs), the root of the dev server otherwise
        base: process.env.BASE_PATH || '',
      },
    }),
  ],
  build: {
    // The file of measures stays a file, as the measures-file attribute expects, not a data: address
    assetsInlineLimit: 0,
  },
  server: {
    ...server,
    // The sample data (../data) and, in this repository, the library are outside the app folder
    fs: { allow: [fileURLToPath(new URL('../../..', import.meta.url))] },
  },
  preview: server,
});
