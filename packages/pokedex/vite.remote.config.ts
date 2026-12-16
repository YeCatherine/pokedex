import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { federation } from '@module-federation/vite';
import { version as formaVersion } from '@forma/ui/package.json';

export default defineConfig({
  base: './',
  envPrefix: 'REACT_APP_',
  plugins: [
    react(),
    federation({
      name: 'pokedexCompare',
      filename: 'remoteEntry.js',
      manifest: true,
      dts: false,
      exposes: { './Compare': './src/features/compare/remote.ts' },
      shared: {
        react: { singleton: true, requiredVersion: '^18.2.0' },
        'react-dom': { singleton: true, requiredVersion: '^18.2.0' },
        // The vendored design system: the host's copy, exactly this release.
        '@forma/ui': { singleton: true, requiredVersion: formaVersion }
      }
    })
  ],
  publicDir: false,
  build: {
    outDir: 'build-remote',
    target: 'esnext',
    sourcemap: false,
    emptyOutDir: true,
    rollupOptions: { input: { compare: 'src/features/compare/remote.ts' } }
  }
});
