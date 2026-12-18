import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { vi } from 'vitest';
import ComparePage from './ComparePage';
import { COMPARE_CONTRACT_VERSION } from '../../contracts/compare';

const fail = vi.fn();
const Broken = () => {
  throw new Error('remote render failure');
};

vi.mock('../../Hooks/useCatalog', () => ({ default: () => ({ pokemons: [] }) }));
vi.mock('../../Hooks/useCompareModule', () => ({
  default: () => ({
    state: { status: 'ready', module: { default: Broken, COMPARE_CONTRACT_VERSION } },
    retry: vi.fn(),
    fail
  })
}));

describe('ComparePage with a Compare module that throws while rendering', () => {
  test('keeps the page (and the app around it) and reports the failure', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    render(
      <MemoryRouter initialEntries={['/compare?names=ripplet']}>
        <ComparePage />
      </MemoryRouter>
    );
    expect(screen.getByRole('heading', { level: 1, name: 'Compare' })).toBeTruthy();
    expect(fail).toHaveBeenCalledTimes(1);
    expect(String(fail.mock.calls[0][0])).toContain('remote render failure');
  });
});
