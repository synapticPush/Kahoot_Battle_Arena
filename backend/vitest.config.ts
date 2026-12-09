import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    fileParallelism: false,
    testTimeout: 120000,
    hookTimeout: 120000,
    env: {
      MONGOMS_VERSION: '7.0.14',
    },
  },
});
