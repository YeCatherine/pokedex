import { TtlCache } from '../src/upstream/ttl-cache';

describe('TtlCache', () => {
  let now = 0;
  const clock = () => now;
  beforeEach(() => {
    now = 1000;
  });

  it('returns stored values until they expire', () => {
    const cache = new TtlCache<string>(100, 10, clock);
    cache.set('a', 'A');
    now += 99;
    expect(cache.get('a')).toBe('A');
    now += 1;
    expect(cache.get('a')).toBeUndefined();
    expect(cache.size).toBe(0);
  });

  it('evicts the least recently used entry when full', () => {
    const cache = new TtlCache<string>(1000, 2, clock);
    cache.set('a', 'A');
    cache.set('b', 'B');
    expect(cache.get('a')).toBe('A'); // a becomes most recent
    cache.set('c', 'C');
    expect(cache.get('b')).toBeUndefined();
    expect(cache.get('a')).toBe('A');
    expect(cache.get('c')).toBe('C');
  });

  it('keeps an expired value available as stale for the stale window only', () => {
    const cache = new TtlCache<string>(100, 10, clock, 50);
    cache.set('a', 'A');
    now += 100;
    expect(cache.get('a')).toBeUndefined();
    expect(cache.getStale('a')).toBe('A');
    now += 49;
    expect(cache.getStale('a')).toBe('A');
    now += 1;
    expect(cache.getStale('a')).toBeUndefined();
    expect(cache.size).toBe(0);
  });

  it('has no stale copies without a stale window', () => {
    const cache = new TtlCache<string>(100, 10, clock);
    cache.set('a', 'A');
    now += 100;
    expect(cache.getStale('a')).toBeUndefined();
  });

  it('stores nothing when ttl or size is zero', () => {
    const noTtl = new TtlCache<string>(0, 10, clock);
    noTtl.set('a', 'A');
    expect(noTtl.get('a')).toBeUndefined();
    const noRoom = new TtlCache<string>(100, 0, clock);
    noRoom.set('a', 'A');
    expect(noRoom.size).toBe(0);
  });
});
