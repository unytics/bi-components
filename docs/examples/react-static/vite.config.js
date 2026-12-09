import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  // Relative addresses: the build works in any folder
  base: './',
  server: {
    // The sample data of the examples (../data) is outside the app folder
    fs: { allow: ['.', fileURLToPath(new URL('../data', import.meta.url))] },
  },
});
