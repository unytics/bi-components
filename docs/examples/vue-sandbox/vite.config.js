import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';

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
  plugins: [vue()],
  // Relative addresses: the build works in any folder
  base: './',
  server,
  preview: server,
});
