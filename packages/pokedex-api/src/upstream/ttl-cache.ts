/**
 * Small in-memory cache with a time-to-live and a size bound.
 * Map insertion order doubles as recency order (least recent first).
 *
 * An expired entry is kept for `staleMs` more, so callers can fall back to it
 * when a refresh fails (stale-if-error, RFC 5861); `get` never returns it.
 */
export class TtlCache<V> {
  private readonly entries = new Map<string, { value: V; expiresAt: number }>();

  constructor(
    private readonly ttlMs: number,
    private readonly maxEntries: number,
    private readonly now: () => number = Date.now,
    private readonly staleMs: number = 0
  ) {}

  /** Fresh value, or undefined when missing or expired. */
  get(key: string): V | undefined {
    const entry = this.live(key);
    if (!entry || entry.expiresAt <= this.now()) return undefined;
    this.entries.delete(key);
    this.entries.set(key, entry);
    return entry.value;
  }

  /** Value that is fresh or still inside the stale window. */
  getStale(key: string): V | undefined {
    return this.live(key)?.value;
  }

  /** Like getStale, with how long ago the value was stored. */
  getStaleEntry(key: string): { value: V; ageMs: number } | undefined {
    const entry = this.live(key);
    return entry && { value: entry.value, ageMs: this.now() - (entry.expiresAt - this.ttlMs) };
  }

  set(key: string, value: V): void {
    if (this.ttlMs <= 0 || this.maxEntries <= 0) return;
    this.entries.delete(key);
    this.entries.set(key, { value, expiresAt: this.now() + this.ttlMs });
    while (this.entries.size > this.maxEntries) {
      const oldest = this.entries.keys().next().value as string;
      this.entries.delete(oldest);
    }
  }

  get size(): number {
    return this.entries.size;
  }

  /** Entry unless it is past its stale window, which also removes it. */
  private live(key: string): { value: V; expiresAt: number } | undefined {
    const entry = this.entries.get(key);
    if (entry && entry.expiresAt + this.staleMs <= this.now()) {
      this.entries.delete(key);
      return undefined;
    }
    return entry;
  }
}
