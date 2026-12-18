/**
 * Fixed-window budgets: each key may spend `limit` units per `windowMs`.
 * Used for the per-client read budget (GraphQL queries are charged their
 * estimated upstream reads, not 1) and for the server-wide upstream budget
 * that keeps this service from being banned by the public API it wraps.
 */
export class WindowBudget {
  private readonly windows = new Map<string, { start: number; spent: number }>();

  constructor(
    readonly limit: number,
    private readonly windowMs: number,
    private readonly now: () => number = Date.now,
    private readonly maxKeys = 10_000
  ) {}

  /**
   * Spends `amount` from `key`'s budget when it fits. Nothing is spent on a
   * refusal, so a client that asks for too much at once is not locked out.
   */
  take(key: string, amount: number): { ok: true; remaining: number } | { ok: false; retryAfterSeconds: number } {
    const now = this.now();
    let window = this.windows.get(key);
    if (!window || now - window.start >= this.windowMs) {
      if (!window && this.windows.size >= this.maxKeys) this.prune(now);
      window = { start: now, spent: 0 };
      this.windows.set(key, window);
    }
    if (window.spent + amount > this.limit) {
      return { ok: false, retryAfterSeconds: Math.max(1, Math.ceil((window.start + this.windowMs - now) / 1000)) };
    }
    window.spent += amount;
    return { ok: true, remaining: this.limit - window.spent };
  }

  private prune(now: number): void {
    for (const [key, window] of this.windows) {
      if (now - window.start >= this.windowMs) this.windows.delete(key);
    }
  }
}
