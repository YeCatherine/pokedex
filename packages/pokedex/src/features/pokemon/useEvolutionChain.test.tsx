import { act, renderHook, waitFor } from '@testing-library/react';
import { vi } from 'vitest';
import PokemonListService from '../../shared/data/PokemonListService';
import { useEvolutionChain } from './useEvolutionChain';

vi.mock('../../shared/data/PokemonListService', () => ({ default: { getEvolutionChain: vi.fn() } }));
const get = PokemonListService.getEvolutionChain as unknown as ReturnType<typeof vi.fn>;

const chain = (name: string) => ({
  data: { chain: { species: { name, url: '/api/v2/pokemon-species/1/' }, evolves_to: [] } }
});

describe('useEvolutionChain', () => {
  beforeEach(() => {
    get.mockReset();
  });

  test('loads the chain named by the species', async () => {
    get.mockResolvedValue(chain('ripplet'));
    const { result } = renderHook(() => useEvolutionChain('/api/v2/evolution-chain/3/'));
    expect(result.current.status).toBe('loading');
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(get).toHaveBeenCalledWith(3, { signal: expect.any(AbortSignal) });
    expect(result.current).toMatchObject({ stages: [{ name: 'ripplet', depth: 0 }] });
  });

  test('cancels the previous request, so a late answer never shows another chain', async () => {
    const pending: Array<{ resolve: (v: unknown) => void; signal: AbortSignal }> = [];
    get.mockImplementation(
      (_id: number, { signal }: { signal: AbortSignal }) => new Promise((resolve) => pending.push({ resolve, signal }))
    );
    const { result, rerender } = renderHook(({ url }) => useEvolutionChain(url), {
      initialProps: { url: '/api/v2/evolution-chain/1/' }
    });
    rerender({ url: '/api/v2/evolution-chain/3/' });
    expect(pending[0].signal.aborted).toBe(true);
    await act(async () => pending[1].resolve(chain('ripplet')));
    await act(async () => pending[0].resolve(chain('fernlynx')));
    expect(result.current).toMatchObject({ status: 'ready', stages: [{ name: 'ripplet' }] });
  });

  test('reports a failure and loads again on retry', async () => {
    get.mockRejectedValueOnce(new Error('down')).mockResolvedValueOnce(chain('ripplet'));
    const { result } = renderHook(() => useEvolutionChain('/api/v2/evolution-chain/3/'));
    await waitFor(() => expect(result.current.status).toBe('error'));
    act(() => result.current.retry());
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(get).toHaveBeenCalledTimes(2);
  });

  test('does nothing without a chain', () => {
    const { result } = renderHook(() => useEvolutionChain(undefined));
    expect(result.current.status).toBe('none');
    expect(get).not.toHaveBeenCalled();
  });
});
