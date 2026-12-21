import { createSeededRandom, pickRandom } from './Random';

describe('createSeededRandom', () => {
  test('same seed gives the same sequence', () => {
    const a = createSeededRandom(42);
    const b = createSeededRandom(42);
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
  });

  test('values stay in [0, 1)', () => {
    const random = createSeededRandom(7);
    for (let i = 0; i < 1000; i += 1) {
      const value = random();
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
    }
  });
});

describe('pickRandom', () => {
  test('returns undefined for an empty list', () => {
    expect(pickRandom([], () => 0.5)).toBeUndefined();
  });

  test('maps the generator value onto the list', () => {
    expect(pickRandom(['a', 'b', 'c', 'd'], () => 0)).toBe('a');
    expect(pickRandom(['a', 'b', 'c', 'd'], () => 0.99)).toBe('d');
    expect(pickRandom(['a', 'b', 'c', 'd'], () => 0.5)).toBe('c');
  });
});
