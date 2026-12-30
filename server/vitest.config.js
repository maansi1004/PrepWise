import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.js'],
    globalSetup: process.env.SKIP_DB_SETUP ? [] : ['tests/globalSetup.js'],
    setupFiles: ['tests/setup.js'],
    fileParallelism: false, // integration tests share one database
    testTimeout: 20000,
  },
});
