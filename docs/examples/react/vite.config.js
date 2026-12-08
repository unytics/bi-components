import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Where the FastAPI server runs during `npm run dev` (see README.md)
const API = process.env.API || 'http://127.0.0.1:8001';
const server = {
  // The sandboxed dashboard asks ../playground/api/queries, as on unytics.io: here, the FastAPI server
  proxy: { '/playground/api': { target: API, rewrite: (path) => path.replace(/^\/playground/, '') } },
  // A sandboxed frame has no origin: it may load the files of public/bi-components/ only with this header
  // (GitHub Pages sends it for every file)
  headers: { 'access-control-allow-origin': '*' },
};

export default defineConfig({
  plugins: [react()],
  // Relative addresses: the build works in any folder (it is published at /bi-components/examples/react/)
  base: './',
  server: {
    ...server,
    // The sample data of the examples (../data) is outside the app folder
    fs: { allow: ['.', fileURLToPath(new URL('../data', import.meta.url))] },
  },
  preview: server,
});
