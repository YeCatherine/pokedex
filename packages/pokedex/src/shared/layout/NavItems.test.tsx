import { afterEach, expect, test, vi } from 'vitest';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

/** The sections of a build with the given setting. */
const sections = async (desktop: string) => {
  vi.stubEnv('VITE_DESKTOP', desktop);
  vi.resetModules();
  return (await import('./NavItems')).SECTIONS.map((s) => s.to);
};

test('the web app has the camera section', async () => {
  expect(await sections('')).toContain('/camera');
});

// Its content policy allows neither the model's host nor the text data's.
test('the desktop app does not offer the camera, whose downloads it blocks', async () => {
  expect(await sections('1')).not.toContain('/camera');
});
