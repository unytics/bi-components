import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';

export default defineConfig({
  plugins: [vue()],
  // Relative addresses: the build works in any folder (it is published at /bi-components/examples/vue-static/)
  base: './',
  server: {
    // The sample data of the examples (../data) is outside the app folder
    fs: { allow: ['.', fileURLToPath(new URL('../data', import.meta.url))] },
  },
});
