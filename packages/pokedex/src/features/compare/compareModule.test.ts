import { vi } from 'vitest';
import { checkCompareModule, CompareLoadError, createCompareLoader } from './compareModule';
import { COMPARE_CONTRACT_VERSION, isCompatibleVersion } from '../../contracts/compare';

const Component = () => null;
const module = (version: unknown = COMPARE_CONTRACT_VERSION) => ({
  default: Component,
  COMPARE_CONTRACT_VERSION: version
});

describe('contract versions', () => {
  test('the same major is compatible, another major or a malformed version is not', () => {
    const [major] = COMPARE_CONTRACT_VERSION.split('.');
    expect(isCompatibleVersion(`${major}.0.0`)).toBe(true);
    expect(isCompatibleVersion(`${major}.99.3`)).toBe(true);
    expect(isCompatibleVersion(`${Number(major) + 1}.0.0`)).toBe(false);
    expect(isCompatibleVersion(`${Number(major) - 1}.9.9`)).toBe(false);
    expect(isCompatibleVersion(`${major}`)).toBe(false);
    expect(isCompatibleVersion(undefined)).toBe(false);
    expect(isCompatibleVersion(1)).toBe(false);
  });

  test('a module without a compatible version or a component is refused as incompatible', () => {
    expect(checkCompareModule(module())).toMatchObject({ default: Component });
    expect(() => checkCompareModule(module('2.0.0'))).toThrow(expect.objectContaining({ kind: 'incompatible' }));
    expect(() => checkCompareModule({ COMPARE_CONTRACT_VERSION })).toThrow(
      expect.objectContaining({ kind: 'incompatible' })
    );
    expect(() => checkCompareModule(null)).toThrow(expect.objectContaining({ kind: 'incompatible' }));
  });
});

describe('createCompareLoader', () => {
  afterEach(() => vi.useRealTimers());

  test('returns a compatible module and passes `fresh` to the source', async () => {
    const source = vi.fn(async () => module());
    await expect(createCompareLoader(source, 1000)({ fresh: true })).resolves.toMatchObject({ default: Component });
    expect(source).toHaveBeenCalledWith({ fresh: true });
  });

  test('a failing source is unavailable', async () => {
    const load = createCompareLoader(async () => {
      throw new TypeError('Failed to fetch dynamically imported module');
    }, 1000);
    await expect(load({ fresh: false })).rejects.toMatchObject({
      name: 'CompareLoadError',
      kind: 'unavailable',
      message: expect.stringContaining('Failed to fetch')
    });
  });

  test('a source that hangs times out', async () => {
    vi.useFakeTimers();
    let outcome: unknown;
    createCompareLoader(() => new Promise(() => undefined), 500)({ fresh: false }).catch((error) => (outcome = error));
    await vi.advanceTimersByTimeAsync(499);
    expect(outcome).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1);
    expect(outcome).toMatchObject({ name: 'CompareLoadError', kind: 'timeout' });
  });

  test('a module of another major version is incompatible, not unavailable', async () => {
    await expect(createCompareLoader(async () => module('9.0.0'), 1000)({ fresh: false })).rejects.toBeInstanceOf(
      CompareLoadError
    );
    await expect(createCompareLoader(async () => module('9.0.0'), 1000)({ fresh: false })).rejects.toMatchObject({
      kind: 'incompatible'
    });
  });
});
