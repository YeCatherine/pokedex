import type { ExploreEntry } from "@pokedex/core";
import { jsSearch, type Hit, type NativeBinding, type NativeIndex } from "./nativeSearch";

/**
 * Measures the Rust search against the JavaScript one inside the running app,
 * for scripts/bench-search.mjs, which serves the questions and writes the
 * result. Only a build made with EXPO_PUBLIC_SEARCH_BENCH_URL runs it.
 */

type Search = (query: string, k: number) => Hit[];
type Job = {
  /** Questions over the 1,025 species. */
  real: string[];
  /** Questions over the offline fixtures, and that catalogue (JSON). */
  fixtures: string[];
  fixtureCatalogue: string;
  rounds: number;
  k: number;
};
type Timed = { ms: number[]; names: string[][] };

export function timeSearch(
  search: Search,
  questions: string[],
  rounds: number,
  k: number,
  now: () => number,
): Timed {
  const names = questions.map((q) => search(q, k).map((h) => h.name));
  const ms: number[] = [];
  for (let round = 0; round < rounds; round++)
    for (const q of questions) {
      const start = now();
      search(q, k);
      ms.push(now() - start);
    }
  return { ms, names };
}

export async function runSearchBench(
  url: string,
  native: NativeBinding & { load(catalogue: string): NativeIndex },
  entries: () => Promise<ExploreEntry[]>,
) {
  const job = (await (await fetch(`${url}/job`)).json()) as Job;
  const now = () => performance.now();

  let start = now();
  const index = native.loadBundled();
  const nativeLoadMs = now() - start;
  const nativeSearch: Search = (q, k) => index.search(q, k);

  const visualIndex = await entries();
  start = now();
  jsSearch(visualIndex, "a", 1); // the first search prepares the engine
  const jsLoadMs = now() - start;

  const fixtureIndex = native.load(job.fixtureCatalogue);
  const result = {
    hermes: "HermesInternal" in globalThis,
    dev: __DEV__,
    species: { native: index.size(), js: visualIndex.length },
    native: { loadMs: nativeLoadMs, ...timeSearch(nativeSearch, job.real, job.rounds, job.k, now) },
    js: {
      loadMs: jsLoadMs,
      ...timeSearch((q, k) => jsSearch(visualIndex, q, k), job.real, job.rounds, job.k, now),
    },
    fixtureNames: job.fixtures.map((q) => fixtureIndex.search(q, job.k).map((h) => h.name)),
  };
  await fetch(`${url}/result`, { method: "POST", body: JSON.stringify(result) });
}
