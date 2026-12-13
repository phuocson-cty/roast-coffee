import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';

const src = (p: string) => fileURLToPath(new URL(p, import.meta.url));

export default defineConfig({
  resolve: {
    // An array, not an object: a string alias matches as a prefix, so the longer
    // '@roast/protocol/browser' must come before '@roast/protocol'.
    alias: [
      { find: '@roast/core', replacement: src('./packages/core/src/index.ts') },
      { find: '@roast/protocol/browser', replacement: src('./packages/protocol/src/browser.ts') },
      { find: '@roast/protocol', replacement: src('./packages/protocol/src/index.ts') },
      { find: '@roast/export', replacement: src('./packages/export/src/index.ts') },
      { find: '@roast/client', replacement: src('./packages/client/src/index.ts') },
      { find: '@roast/i18n', replacement: src('./packages/i18n/src/index.ts') },
      { find: '@roast/drivers', replacement: src('./packages/drivers/src/index.ts') },
    ],
  },
  test: {
    include: ['packages/*/test/**/*.test.ts', 'apps/*/test/**/*.test.ts', 'apps/*/test/**/*.test.tsx'],
  },
});
