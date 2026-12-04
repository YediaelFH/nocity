import { defineConfig } from 'vitest/config';

export default defineConfig({
  // GitHub Pages serves the project at https://<user>.github.io/nocity/
  base: '/nocity/',
  build: {
    // The PlayCanvas engine alone is about 1.1 MB minified (about 300 kB gzip).
    chunkSizeWarningLimit: 1500,
  },
  test: {
    include: ['src/**/*.test.ts'],
    environment: 'node',
    // Geometry property tests build whole districts; under a parallel full run
    // they exceed the 5 s default without being wrong.
    testTimeout: 120000,
  },
});
