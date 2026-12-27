import { exploreSearch, type ExploreEntry } from "@pokedex/core";

/**
 * Search on the device, with no server and no network.
 *
 * NativeSearch is the Rust library (services/search-rs, through
 * services/search-rs-ffi and the pokedex-search-native TurboModule) over the
 * 1,025 species compiled into it. Expo Go, the web build and a build made
 * without Rust do not have the module; there, and when it fails at run time,
 * jsSearch answers from the bundled visual index with the shared explore
 * engine. The two rank differently: jsSearch reads facets and words, the Rust
 * search is the search service's hybrid ranking.
 *
 * This file imports nothing native (see nativeSearchModule.ts), so the choice
 * between the two is unit-tested.
 */

/** One match, the same fields as the search service's hits. */
export type Hit = { id: number; name: string; score: number; why: string[] };

/** What the app uses of the generated bindings. */
export type NativeIndex = { search(query: string, k: number): Hit[]; size(): number };
export type NativeBinding = {
  loadBundled(): NativeIndex;
};

export type NativeSearchApi = {
  /** True when the module is installed and has not failed. */
  isAvailable(): boolean;
  /** Builds the index once (search does it too, on first use); false when it cannot. */
  load(): boolean;
  /** The best `k` matches, best first. Throws when the module is missing or fails. */
  search(query: string, k: number): Hit[];
};

export function createNativeSearch(getBinding: () => NativeBinding | null): NativeSearchApi {
  let binding: NativeBinding | null | undefined;
  let index: NativeIndex | null = null;

  const resolve = () => {
    if (binding === undefined) {
      try {
        binding = getBinding();
      } catch {
        binding = null;
      }
    }
    return binding;
  };
  /** After one failure the module stays off until the app starts again. */
  const turnOff = () => {
    binding = null;
    index = null;
  };
  const load = () => {
    if (index) return true;
    try {
      index = resolve()?.loadBundled() ?? null;
    } catch {
      turnOff();
    }
    return index !== null;
  };

  return {
    isAvailable: () => resolve() !== null,
    load,
    search(query, k) {
      const q = query.trim();
      if (!q) return [];
      if (!load() || !index) throw new Error("The native search is not available.");
      try {
        return index.search(q, Math.max(1, Math.floor(k)));
      } catch (error) {
        turnOff();
        throw error;
      }
    },
  };
}

/** The shared explore engine over the visual index, as hits. */
export function jsSearch(entries: ExploreEntry[], query: string, k: number): Hit[] {
  const q = query.trim();
  if (!q) return [];
  const { interpretation, ranked, results, scores } = exploreSearch(entries, q);
  const understood =
    ranked || interpretation.number !== undefined || interpretation.interpreted.length > 0;
  // With nothing understood the engine lists every species: that is no match.
  if (!understood) return [];
  const why = interpretation.interpreted.map((i) => `${i.kind}: ${i.value}`);
  return results
    .slice(0, k)
    .map(({ id, name }) => ({ id, name, score: scores.get(name) ?? 0, why }));
}

/**
 * The native search when it is there and works, jsSearch otherwise. Only
 * species of the loaded catalogue are returned: the Rust library always knows
 * the real ones, but the app may run on another catalogue (the offline
 * fixtures, or your own), and when that shares nothing with the Rust answer,
 * jsSearch answers from its index.
 */
export function searchOnDevice(
  native: NativeSearchApi,
  entries: () => ExploreEntry[],
  query: string,
  k: number,
  catalogue?: { name: string }[],
): { engine: "native" | "js"; hits: Hit[] } {
  if (native.isAvailable()) {
    try {
      const found = native.search(query, k);
      const hits = inCatalogue(found, catalogue);
      if (hits.length > 0 || found.length === 0) return { engine: "native", hits };
    } catch {
      // Fall through: the JavaScript search answers.
    }
  }
  return { engine: "js", hits: inCatalogue(jsSearch(entries(), query, k), catalogue) };
}

/** The hits the catalogue has; all of them while none was ever loaded. */
export function inCatalogue(hits: Hit[], catalogue: { name: string }[] | undefined): Hit[] {
  if (!catalogue?.length) return hits;
  const names = new Set(catalogue.map((e) => e.name));
  return hits.filter((h) => names.has(h.name));
}
