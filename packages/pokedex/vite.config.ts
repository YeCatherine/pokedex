/// <reference types="vitest/config" />
import { copyFileSync } from 'fs';
import { join } from 'path';
import { defineConfig, Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { legacyEnvNames } from './vite.legacy-env';

/**
 * GitHub Pages (the deploy target) has no SPA fallback: a first visit to
 * /pokedex/pokemon/<name> gets the site's 404.html with status 404. Making
 * 404.html a copy of index.html lets the app boot there and route on the
 * URL, so every deep link works on a first visit and on reload.
 */
const spaFallbackFor404 = (): Plugin => {
  let outDir = 'build';
  return {
    name: 'pokedex-404-fallback',
    apply: 'build',
    configResolved(config) {
      outDir = config.build.outDir;
    },
    writeBundle() {
      copyFileSync(join(outDir, 'index.html'), join(outDir, '404.html'));
    }
  };
};

export default defineConfig({
  // Served under /pokedex/ (GitHub Pages project site and the e2e fixture server);
  // the desktop app serves the build from its root (PUBLIC_BASE=/).
  base: process.env.PUBLIC_BASE || '/pokedex/',
  // Build-time settings (VITE_*), read from the environment or .env files into
  // import.meta.env. The REACT_APP_* names from Create React App still work for
  // one release through legacyEnvNames() below.
  envPrefix: 'VITE_',
  resolve: { alias: { '@': '/src' } },
  plugins: [
    legacyEnvNames(),
    react(),
    spaFallbackFor404(),
    VitePWA({
      // Keep the app's own Workbox service worker and registration code.
      strategies: 'injectManifest',
      srcDir: 'src',
      filename: 'service-worker.ts',
      injectRegister: false,
      manifest: false,
      // 404.html is the host's fallback page, not part of the app shell.
      // The in-browser model's worker is not precached: it downloads only after the
      // user opts in (Describe page) and is then cached at runtime (service-worker.ts).
      injectManifest: {
        globPatterns: ['**/*.{js,css,html,svg,png,ico,json}'],
        globIgnores: [
          '404.html',
          'assets/semantic.worker-*.js',
          // The Camera page's opt-in downloads (see src/features/camera/cachePolicy.ts).
          'assets/clip.worker-*.js',
          'assets/worker.min-*.js',
          'assets/tesseract-core*.js'
        ]
      }
    })
  ],
  server: { port: Number(process.env.PORT || 3001), strictPort: true },
  preview: { port: Number(process.env.PORT || 3001), strictPort: true },
  build: {
    outDir: process.env.BUILD_PATH || 'build',
    sourcemap: process.env.GENERATE_SOURCEMAP !== 'false',
    rollupOptions: {
      output: {
        // The Compare feature (a dynamic import) is its own chunk, named
        // compare-<hash>.js and loaded on first visit to /compare: the unit
        // measured against a remote build. Shared code stays in the main chunk.
        chunkFileNames: (chunk) =>
          chunk.facadeModuleId?.includes('/src/features/compare/')
            ? 'assets/compare-[hash].js'
            : 'assets/[name]-[hash].js'
      }
    }
  },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['src/setupTests.ts'],
    include: ['src/**/*.test.{ts,tsx}'],
    coverage: {
      provider: 'v8',
      include: ['src/**'],
      reportsDirectory: 'coverage',
      // The measured level rounded down: coverage may rise, never fall. Raise these with it.
      thresholds: { statements: 92, branches: 85, functions: 88, lines: 92 }
    }
  }
});
