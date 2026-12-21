import { renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import useAsk from './useAsk';

vi.mock('../../../config', () => ({ DESKTOP: true, ASK_AVAILABLE: true, GRAPHQL_URL: '' }));
const askLocal = vi.fn();
vi.mock('../../../desktop/localSearch', () => ({ askLocal: (...args: unknown[]) => askLocal(...args) }));

const answer = {
  hits: [{ name: 'ripplet', why: ['name'] }],
  filter: {
    names: ['ripplet'],
    types: [],
    move: null,
    ability: null,
    minStats: [],
    sortBy: null,
    evolvesFrom: null,
    evolvesInto: null,
    evolvesWithItem: false
  },
  traceId: 'a'.repeat(32)
};

describe('useAsk on desktop', () => {
  it('answers from the engine in the app, without the API', async () => {
    askLocal.mockResolvedValueOnce(answer);
    const { result } = renderHook(() => useAsk('ripplet'));
    await waitFor(() => expect(result.current.status).toBe('done'));
    expect(askLocal).toHaveBeenCalledWith('ripplet', 12);
    expect(result.current).toEqual({ status: 'done', answer });
  });

  it('says the search failed when the engine errors', async () => {
    askLocal.mockRejectedValueOnce(new Error('boom'));
    const { result } = renderHook(() => useAsk('ripplet'));
    await waitFor(() => expect(result.current.status).toBe('error'));
    expect(result.current).toEqual({ status: 'error', key: 'ask.desktopFailed', message: 'Search failed in the app.' });
  });

  it('keeps only the newest question when an older answer arrives late', async () => {
    let finishOld: (v: typeof answer) => void = () => undefined;
    askLocal.mockReturnValueOnce(new Promise((resolve) => (finishOld = resolve)));
    const newer = { ...answer, hits: [{ name: 'shadewisp', why: [] }] };
    askLocal.mockResolvedValueOnce(newer);
    const { result, rerender } = renderHook(({ q }) => useAsk(q), { initialProps: { q: 'old' } });
    rerender({ q: 'new' });
    await waitFor(() => expect(result.current.status).toBe('done'));
    finishOld(answer);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(result.current).toEqual({ status: 'done', answer: newer });
  });
});
