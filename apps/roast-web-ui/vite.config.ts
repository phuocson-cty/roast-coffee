import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

const src = (p: string) => fileURLToPath(new URL(p, import.meta.url));

export default defineConfig({
  plugins: [react()],
  resolve: {
    // An array: a string alias matches as a prefix, so '@roast/protocol/browser' must not be shadowed.
    alias: [
      { find: '@roast/core', replacement: src('../../packages/core/src/index.ts') },
      { find: '@roast/protocol/browser', replacement: src('../../packages/protocol/src/browser.ts') },
      { find: '@roast/client', replacement: src('../../packages/client/src/index.ts') },
      { find: '@roast/i18n', replacement: src('../../packages/i18n/src/index.ts') },
    ],
  },
  build: { outDir: 'dist', emptyOutDir: true },
  server: {
    proxy: {
      '/ws': { target: 'ws://127.0.0.1:8080', ws: true },
      '/api': { target: 'http://127.0.0.1:8080' },
    },
  },
});
