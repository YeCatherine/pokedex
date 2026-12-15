/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  // Served under /pokedex/ (GitHub Pages project site and the e2e fixture server).
  base: '/pokedex/',
  // Build-time settings keep the REACT_APP_ names they had under Create React App;
  // they are read from the environment or .env files into import.meta.env.
  envPrefix: 'REACT_APP_',
  resolve: { alias: { '@': '/src' } },
  plugins: [
    react(),
    VitePWA({
      // Keep the app's own Workbox service worker and registration code.
      strategies: 'injectManifest',
      srcDir: 'src',
      filename: 'service-worker.ts',
      injectRegister: false,
      manifest: false,
      injectManifest: { globPatterns: ['**/*.{js,css,html,svg,png,ico,json}'] }
    })
  ],
  server: { port: Number(process.env.PORT || 3001), strictPort: true },
  preview: { port: Number(process.env.PORT || 3001), strictPort: true },
  build: { outDir: process.env.BUILD_PATH || 'build', sourcemap: process.env.GENERATE_SOURCEMAP !== 'false' },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['src/setupTests.ts'],
    include: ['src/**/*.test.{ts,tsx}'],
    coverage: { provider: 'v8', include: ['src/**'], reportsDirectory: 'coverage' }
  }
});
