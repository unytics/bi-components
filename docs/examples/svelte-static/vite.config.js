import { fileURLToPath } from 'node:url';
import adapter from '@sveltejs/adapter-static';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [
    sveltekit({
      // Every page is written to HTML at build time (prerender in src/routes/+layout.js): a folder of static
      // files, for GitHub Pages or any static host. In dist/, as the React and Vue apps
      adapter: adapter({ pages: 'dist', assets: 'dist' }),
      paths: {
        // Where the app is published: /bi-components/examples/svelte-static on unytics.io (BASE_PATH, set by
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
    // The sample data (../data) and, in this repository, the library are outside the app folder
    fs: { allow: [fileURLToPath(new URL('../../..', import.meta.url))] },
  },
});
