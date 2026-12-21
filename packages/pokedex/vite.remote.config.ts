import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { federation } from '@module-federation/vite';
import { version as formaVersion } from '@forma/ui/package.json';
import { legacyEnvNames } from './vite.legacy-env';

export default defineConfig({
  base: './',
  envPrefix: 'VITE_',
  plugins: [
    // REACT_APP_* still accepted for one release (see src/legacyEnv.ts).
    legacyEnvNames(),
    react(),
    federation({
      name: 'pokedexCompare',
      filename: 'remoteEntry.js',
      manifest: true,
      dts: false,
      exposes: { './Compare': './src/features/compare/remote.ts' },
      shared: {
        react: { singleton: true, requiredVersion: '^19.3.0' },
        'react-dom': { singleton: true, requiredVersion: '^19.3.0' },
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
