import { WindowBudget } from '../src/budget';

describe('WindowBudget', () => {
  it('spends per key until the limit, refuses without spending, and resets with the window', () => {
    let now = 1_000;
    const budget = new WindowBudget(10, 60_000, () => now);
    expect(budget.take('a', 6)).toEqual({ ok: true, remaining: 4 });
    expect(budget.take('a', 5)).toEqual({ ok: false, retryAfterSeconds: 60 });
    expect(budget.take('a', 4)).toEqual({ ok: true, remaining: 0 });
    expect(budget.take('b', 10)).toEqual({ ok: true, remaining: 0 });
    now += 30_000;
    expect(budget.take('a', 1)).toEqual({ ok: false, retryAfterSeconds: 30 });
    now += 30_000;
    expect(budget.take('a', 1)).toEqual({ ok: true, remaining: 9 });
  });

  it('forgets finished windows when it holds too many keys', () => {
    let now = 0;
    const budget = new WindowBudget(1, 1_000, () => now, 2);
    budget.take('a', 1);
    budget.take('b', 1);
    now = 2_000;
    expect(budget.take('c', 1)).toEqual({ ok: true, remaining: 0 });
    expect((budget as unknown as { windows: Map<string, unknown> }).windows.size).toBe(1);
  });
});
