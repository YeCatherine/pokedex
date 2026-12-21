import { describe, expect, test } from 'vitest';
import { retryAfterMs } from './api';
import { MAX_BACKOFF_MS, nextBackoff } from './useOpsSummary';

describe('Retry-After', () => {
  test('reads delay-seconds and HTTP dates, and ignores anything else', () => {
    const now = Date.parse('2026-12-20T12:00:00Z');
    expect(retryAfterMs('30', now)).toBe(30_000);
    expect(retryAfterMs(' 7 ', now)).toBe(7000);
    expect(retryAfterMs('Sun, 20 Dec 2026 12:00:12 GMT', now)).toBe(12_000);
    expect(retryAfterMs('Sun, 20 Dec 2026 11:59:00 GMT', now)).toBe(0);
    expect(retryAfterMs('soon', now)).toBeUndefined();
    expect(retryAfterMs('-5', now)).toBeUndefined();
    expect(retryAfterMs(null, now)).toBeUndefined();
  });
});

describe('nextBackoff', () => {
  test('follows Retry-After, within the interval and the cap', () => {
    expect(nextBackoff(null, 30_000, 5000)).toBe(30_000);
    expect(nextBackoff(null, 1000, 5000)).toBe(5000);
    expect(nextBackoff(null, 600_000, 5000)).toBe(MAX_BACKOFF_MS);
  });

  test('without Retry-After doubles from twice the interval up to 60 s', () => {
    const waits: number[] = [];
    let wait: number | null = null;
    for (let i = 0; i < 6; i++) {
      wait = nextBackoff(wait, undefined, 5000);
      waits.push(wait);
    }
    expect(waits).toEqual([10_000, 20_000, 40_000, 60_000, 60_000, 60_000]);
  });
});
