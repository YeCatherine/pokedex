// Shared ESLint block: which projects may import which, by Nx tags. Spread it
// into each project's flat config. The same rules are checked on the whole
// Nx graph by scripts/workspace.test.mjs; this catches a bad import in the
// editor and in `nx lint`. The name matches the Nx lint cache input
// {workspaceRoot}/eslint.config.*, so changing it re-runs every lint.
import nx from '@nx/eslint-plugin';

/** Tag rules, the same as scripts/workspace.test.mjs. */
export const depConstraints = [
  // Libraries depend only on libraries.
  { sourceTag: 'type:lib', onlyDependOnLibsWithTags: ['type:lib'] },
  // Services never depend on apps.
  { sourceTag: 'type:service', onlyDependOnLibsWithTags: ['type:lib', 'type:service'] },
  // Apps are peers: an app uses libraries and services, never another app...
  { allSourceTags: ['type:app', '/^platform:(?!desktop$)/'], onlyDependOnLibsWithTags: ['type:lib', 'type:service'] },
  // ...except the desktop shell, which embeds the web build.
  { allSourceTags: ['type:app', 'platform:desktop'], onlyDependOnLibsWithTags: ['type:lib', 'type:service', 'platform:web'] }
];

/**
 * The block for one project. `allow` lists imports exempt from the rule
 * (Nx matches each as a glob or a regular expression); keep it short and
 * say why next to each entry.
 */
export const moduleBoundaries = (allow = []) => ({
  files: ['**/*.{ts,tsx,js,jsx,mjs,cjs}'],
  // The flat config itself imports this shared file from the workspace root.
  ignores: ['eslint.config.mjs'],
  plugins: { '@nx': nx },
  rules: {
    '@nx/enforce-module-boundaries': ['error', { allow, depConstraints }]
  }
});

export default moduleBoundaries();
