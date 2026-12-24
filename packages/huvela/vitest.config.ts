import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Pure tests sit beside the code under a module's `domain/` folder
    // (the local loop); database-backed and cross-cutting tests live under `test/`.
    include: ['server/**/domain/**/*.test.ts', 'test/**/*.test.ts'],
    environment: 'node',
    // Suites that boot PGlite (Postgres compiled to wasm) need more than the default five seconds.
    testTimeout: 30_000,
    hookTimeout: 60_000,
  },
});
