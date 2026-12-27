import { describe, expect, test, vi } from "vitest";
import type { Hit } from "./nativeSearch";
import { timeSearch } from "./searchBench";

const hit = (name: string): Hit => ({ id: 1, name, score: 1, why: [] });

describe("timeSearch", () => {
  test("times every question once a round, after a warm-up, and keeps the answers", () => {
    let now = 0;
    // The first pass over the questions is slow and must not count.
    let calls = 0;
    const search = vi.fn((q: string, k: number) => {
      now += ++calls <= 2 ? 100 : q === "a" ? 2 : 5;
      return [hit(`${q}${k}`)];
    });
    expect(timeSearch(search, ["a", "b"], 2, 10, () => now)).toEqual({
      ms: [2, 5, 2, 5],
      names: [["a10"], ["b10"]],
    });
    expect(search).toHaveBeenCalledTimes(6);
  });
});
