import { act, renderHook, waitFor } from '@testing-library/react';
import useCardReader, { INSTALLED_KEY } from './useCardReader';
import type { CardEngine } from './engine';
import type { Language } from '../../../i18n';

/** An engine double whose start the test controls. */
const engines = () => {
  const started: { language: Language; stop: ReturnType<typeof vi.fn>; ready: () => void; fail: (e: Error) => void }[] =
    [];
  const createEngine = vi.fn(
    (language: Language) =>
      new Promise<CardEngine>((resolve, reject) => {
        const stop = vi.fn();
        const read = vi.fn(async () => [
          { text: 'Pikachu', confidence: 0.95, box: { x: 0.1, y: 0.05, w: 0.4, h: 0.05 } }
        ]);
        started.push({ language, stop, ready: () => resolve({ read, stop }), fail: reject });
      })
  );
  return { started, createEngine };
};
const photo = new File([new Uint8Array([1])], 'card.jpg', { type: 'image/jpeg' });
const installed = () => JSON.parse(window.localStorage.getItem(INSTALLED_KEY) ?? '[]');

beforeEach(() => window.localStorage.clear());

const hook = (engine: ReturnType<typeof engines>, language: Language = 'en') =>
  renderHook(
    (props: { language: Language }) =>
      useCardReader({ language: props.language, createEngine: engine.createEngine, forget: async () => undefined }),
    { initialProps: { language } }
  );

test('loads nothing until install, then reads a card with the shared matcher', async () => {
  const e = engines();
  const { result } = hook(e);
  expect(result.current.state).toEqual({ status: 'off' });
  expect(e.createEngine).not.toHaveBeenCalled();

  act(() => result.current.install());
  expect(result.current.state).toEqual({ status: 'loading' });
  await act(async () => e.started[0].ready());
  expect(result.current.state).toEqual({ status: 'ready' });
  expect(installed()).toEqual(['en']);

  const read = await result.current.read(photo);
  expect(read.match).toMatchObject({
    status: 'match',
    candidates: expect.arrayContaining([expect.objectContaining({ speciesId: 25, name: 'Pikachu', locale: 'en' })])
  });
  expect(read.match.candidates[0].speciesId).toBe(25);
  expect(read.lines).toHaveLength(1);
  expect(read.ms).toBeGreaterThanOrEqual(0);
});

test('a failed download is not remembered as installed, and can be tried again', async () => {
  const e = engines();
  const { result } = hook(e);
  act(() => result.current.install());
  await act(async () => e.started[0].fail(new Error('no network')));
  expect(result.current.state).toEqual({ status: 'error', message: 'no network' });
  expect(installed()).toEqual([]);
  act(() => result.current.install());
  await act(async () => e.started[1].ready());
  expect(result.current.state).toEqual({ status: 'ready' });
});

test('starts by itself for a language installed earlier; another language asks first', async () => {
  window.localStorage.setItem(INSTALLED_KEY, '["ja"]');
  const e = engines();
  const { result, rerender } = hook(e, 'ja');
  expect(e.started.map((s) => s.language)).toEqual(['ja']);
  await act(async () => e.started[0].ready());

  rerender({ language: 'de' });
  expect(e.started[0].stop).toHaveBeenCalled();
  expect(result.current.state).toEqual({ status: 'off' });
  expect(e.started).toHaveLength(1);

  rerender({ language: 'ja' });
  expect(e.started).toHaveLength(2);
});

test('an engine that finishes loading after the language changed is stopped, not used', async () => {
  const e = engines();
  const { result, rerender } = hook(e);
  act(() => result.current.install());
  rerender({ language: 'fr' });
  await act(async () => e.started[0].ready());
  expect(e.started[0].stop).toHaveBeenCalled();
  expect(result.current.state).toEqual({ status: 'off' });
  await expect(result.current.read(photo)).rejects.toThrow(/not ready/);
});

test('remove stops the engine, forgets every language and deletes the files', async () => {
  const e = engines();
  const forget = vi.fn(async () => undefined);
  const { result } = renderHook(() => useCardReader({ language: 'en', createEngine: e.createEngine, forget }));
  act(() => result.current.install());
  await act(async () => e.started[0].ready());
  await act(() => result.current.remove());
  expect(e.started[0].stop).toHaveBeenCalled();
  expect(forget).toHaveBeenCalled();
  expect(installed()).toEqual([]);
  await waitFor(() => expect(result.current.state).toEqual({ status: 'off' }));
});

test('a damaged installed list counts as nothing installed', () => {
  window.localStorage.setItem(INSTALLED_KEY, '{oops');
  const e = engines();
  expect(hook(e).result.current.state).toEqual({ status: 'off' });
});
