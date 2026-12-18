import { act, renderHook, waitFor } from '@testing-library/react';
import { vi } from 'vitest';
import useCompareModule, { resetCompareModuleCache } from './useCompareModule';
import { CompareLoadError } from '../Services/compareModule';
import { COMPARE_CONTRACT_VERSION, CompareModule } from '../contracts/compare';

const MODULE: CompareModule = { default: () => null, COMPARE_CONTRACT_VERSION };
const down = () => new CompareLoadError('unavailable', 'down');

describe('useCompareModule', () => {
  beforeEach(() => {
    resetCompareModuleCache();
  });

  test('loads once and keeps the module for the next visit', async () => {
    const load = vi.fn(async () => MODULE);
    const { result: firstVisit, unmount } = renderHook(() => useCompareModule(load, 0));
    await waitFor(() => expect(firstVisit.current.state).toEqual({ status: 'ready', module: MODULE }));
    unmount();
    const { result: nextVisit } = renderHook(() => useCompareModule(load, 0));
    expect(nextVisit.current.state).toEqual({ status: 'ready', module: MODULE });
    expect(load).toHaveBeenCalledTimes(1);
  });

  test('retries a failed load once on its own, asking for a fresh copy', async () => {
    const load = vi.fn().mockRejectedValueOnce(down()).mockResolvedValueOnce(MODULE);
    const { result } = renderHook(() => useCompareModule(load, 0));
    await waitFor(() => expect(result.current.state.status).toBe('ready'));
    expect(load.mock.calls).toEqual([[{ fresh: false }], [{ fresh: true }]]);
  });

  test('after two failures it reports the error; Try again loads a fresh copy', async () => {
    const load = vi
      .fn()
      .mockRejectedValueOnce(down())
      .mockRejectedValueOnce(new CompareLoadError('timeout', 'slow'))
      .mockResolvedValueOnce(MODULE);
    const { result } = renderHook(() => useCompareModule(load, 0));
    await waitFor(() => expect(result.current.state).toMatchObject({ status: 'error', error: { kind: 'timeout' } }));
    expect(load).toHaveBeenCalledTimes(2);
    act(() => result.current.retry());
    await waitFor(() => expect(result.current.state.status).toBe('ready'));
    expect(load).toHaveBeenLastCalledWith({ fresh: true });
  });

  test('does not retry an incompatible module on its own', async () => {
    const load = vi.fn().mockRejectedValue(new CompareLoadError('incompatible', 'v2'));
    const { result } = renderHook(() => useCompareModule(load, 0));
    await waitFor(() =>
      expect(result.current.state).toMatchObject({ status: 'error', error: { kind: 'incompatible' } })
    );
    expect(load).toHaveBeenCalledTimes(1);
  });

  test('a late answer from an earlier attempt never replaces a newer one, in the page or the cache', async () => {
    const NEWER: CompareModule = { default: () => null, COMPARE_CONTRACT_VERSION };
    let answerFirst: (module: CompareModule) => void = () => undefined;
    const first = vi.fn(() => new Promise<CompareModule>((resolve) => (answerFirst = resolve)));
    const second = vi.fn(async () => NEWER);
    const { result, rerender, unmount } = renderHook(({ load }) => useCompareModule(load, 0), {
      initialProps: { load: first }
    });
    rerender({ load: second });
    await waitFor(() => expect(result.current.state).toEqual({ status: 'ready', module: NEWER }));
    await act(async () => answerFirst(MODULE));
    expect(result.current.state).toEqual({ status: 'ready', module: NEWER });
    unmount();
    expect(renderHook(() => useCompareModule(first, 0)).result.current.state).toEqual({
      status: 'ready',
      module: NEWER
    });
  });

  test('an answer after the page has gone is ignored, and is not retried', async () => {
    let fail: (error: Error) => void = () => undefined;
    const load = vi.fn(() => new Promise<CompareModule>((_, reject) => (fail = reject)));
    const { result, unmount } = renderHook(() => useCompareModule(load, 0));
    unmount();
    await act(async () => fail(down()));
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(load).toHaveBeenCalledTimes(1);
    expect(result.current.state).toEqual({ status: 'loading' });
  });

  test('while an earlier attempt still hangs there is no automatic retry, and Try again reloads the page', async () => {
    const load = vi.fn().mockRejectedValueOnce(new CompareLoadError('timeout', 'slow'));
    const reloadPage = vi.fn();
    const { result } = renderHook(() => useCompareModule(load, 0, { pending: () => true, reloadPage }));
    await waitFor(() => expect(result.current.state).toMatchObject({ status: 'error', error: { kind: 'timeout' } }));
    expect(load).toHaveBeenCalledTimes(1);
    act(() => result.current.retry());
    expect(reloadPage).toHaveBeenCalledTimes(1);
    expect(load).toHaveBeenCalledTimes(1);
  });

  test('a module that breaks while rendering is reported, and Try again loads a fresh copy', async () => {
    const load = vi.fn(async () => MODULE);
    const { result } = renderHook(() => useCompareModule(load, 0));
    await waitFor(() => expect(result.current.state.status).toBe('ready'));
    act(() => result.current.fail(new Error('boom')));
    expect(result.current.state).toMatchObject({ status: 'error', error: { kind: 'unavailable' } });
    act(() => result.current.retry());
    await waitFor(() => expect(result.current.state.status).toBe('ready'));
    expect(load).toHaveBeenLastCalledWith({ fresh: true });
  });
});
