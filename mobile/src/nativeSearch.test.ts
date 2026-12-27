import type { ExploreEntry } from "@pokedex/core";
import { readFileSync } from "node:fs";
import { describe, expect, test, vi } from "vitest";
import {
  createNativeSearch,
  inCatalogue,
  jsSearch,
  searchOnDevice,
  type Hit,
  type NativeBinding,
} from "./nativeSearch";

const hit: Hit = { id: 7, name: "squirtle", score: 0.0325, why: ["words match"] };

function binding(search: (query: string, k: number) => Hit[] = () => [hit]) {
  const index = { search: vi.fn(search), size: () => 1025 };
  return { index, native: { loadBundled: vi.fn(() => index) } satisfies NativeBinding };
}

const visualIndex = (
  JSON.parse(readFileSync(new URL("../assets/visual-index.json", import.meta.url), "utf8")) as {
    entries: ExploreEntry[];
  }
).entries;

describe("NativeSearch", () => {
  test("absent (Expo Go, web, a build without the module): not available, and search says so", () => {
    const search = createNativeSearch(() => null);
    expect(search.isAvailable()).toBe(false);
    expect(search.load()).toBe(false);
    expect(() => search.search("blue turtle", 5)).toThrow("not available");
  });

  test("a module that fails to install counts as absent", () => {
    const search = createNativeSearch(() => {
      throw new Error("TurboModule PokedexSearchNative not found");
    });
    expect(search.isAvailable()).toBe(false);
    expect(search.load()).toBe(false);
  });

  test("present: builds the bundled index once and returns its hits", () => {
    const { native, index } = binding();
    const search = createNativeSearch(() => native);
    expect(search.isAvailable()).toBe(true);
    expect(native.loadBundled).not.toHaveBeenCalled();
    expect(search.load()).toBe(true);
    expect(search.search("blue turtle", 5)).toEqual([hit]);
    search.search("squirtle", 3);
    expect(native.loadBundled).toHaveBeenCalledTimes(1);
    expect(index.search.mock.calls).toEqual([
      ["blue turtle", 5],
      ["squirtle", 3],
    ]);
  });

  test("search builds the index itself when load was not called", () => {
    const { native } = binding();
    expect(createNativeSearch(() => native).search("blue turtle", 5)).toEqual([hit]);
    expect(native.loadBundled).toHaveBeenCalledTimes(1);
  });

  test("k reaches the module as a whole number of at least one", () => {
    const { native, index } = binding();
    const search = createNativeSearch(() => native);
    for (const k of [5, 0, 2.7]) search.search("x", k);
    expect(index.search.mock.calls.map(([, k]) => k)).toEqual([5, 1, 2]);
  });

  test("an empty query asks nothing", () => {
    const { native } = binding();
    expect(createNativeSearch(() => native).search("   ", 5)).toEqual([]);
    expect(native.loadBundled).not.toHaveBeenCalled();
  });

  test("an index that cannot be built turns the module off", () => {
    const search = createNativeSearch(() => ({
      loadBundled: () => {
        throw new Error("catalogue: broken");
      },
    }));
    expect(search.load()).toBe(false);
    expect(search.isAvailable()).toBe(false);
  });

  test("an error while searching is thrown and turns the module off", () => {
    const { native, index } = binding(() => {
      throw new Error("Rust panicked");
    });
    const search = createNativeSearch(() => native);
    expect(() => search.search("blue turtle", 5)).toThrow("Rust panicked");
    expect(search.isAvailable()).toBe(false);
    expect(() => search.search("blue turtle", 5)).toThrow("not available");
    expect(index.search).toHaveBeenCalledTimes(1);
  });
});

describe("jsSearch: the fallback, over the bundled visual index", () => {
  test("gives hits of the same shape, best first, at most k", () => {
    const hits = jsSearch(visualIndex, "blue turtle", 3);
    expect(hits).toHaveLength(3);
    expect(hits.map((h) => h.name)).toContain("squirtle");
    for (const h of hits)
      expect(h).toEqual({
        id: expect.any(Number),
        name: expect.any(String),
        score: expect.any(Number),
        why: expect.any(Array),
      });
  });

  test("nothing for a question it cannot read, rather than the whole catalogue", () => {
    expect(jsSearch(visualIndex, "zzzzqqqq", 5)).toEqual([]);
    expect(jsSearch(visualIndex, "  ", 5)).toEqual([]);
  });

  test("a type alone lists that type", () => {
    const names = jsSearch(visualIndex, "electric", 5).map((h) => h.name);
    expect(names).toHaveLength(5);
    expect(names).toContain("pikachu");
  });
});

const js = () => visualIndex;

describe("searchOnDevice: native when it is there, JavaScript otherwise", () => {
  test("native", () => {
    const { native } = binding();
    expect(searchOnDevice(createNativeSearch(() => native), js, "blue turtle", 5)).toEqual({
      engine: "native",
      hits: [hit],
    });
  });

  test("no module: the JavaScript search answers", () => {
    const found = searchOnDevice(createNativeSearch(() => null), js, "blue turtle", 5);
    expect(found.engine).toBe("js");
    expect(found.hits.map((h) => h.name)).toContain("squirtle");
  });

  test("a native error at run time: the JavaScript search answers that query and the next", () => {
    const { native, index } = binding(() => {
      throw new Error("Rust panicked");
    });
    const search = createNativeSearch(() => native);
    for (let i = 0; i < 2; i++) {
      const found = searchOnDevice(search, js, "blue turtle", 5);
      expect(found.engine).toBe("js");
      expect(found.hits.map((h) => h.name)).toContain("squirtle");
    }
    expect(index.search).toHaveBeenCalledTimes(1);
  });

  test("an empty native answer is an answer, not a failure", () => {
    const { native } = binding(() => []);
    expect(searchOnDevice(createNativeSearch(() => native), js, "blue turtle", 5)).toEqual({
      engine: "native",
      hits: [],
    });
  });
});

describe("searchOnDevice over another catalogue", () => {
  const invented: ExploreEntry[] = [
    { id: 7, name: "ripplet", types: ["water"], color: "blue", shape: "fish", genus: "Ripple", height: 5 },
    { id: 4, name: "cindercub", types: ["ember"], color: "red", shape: "quadruped", genus: "Cinder", height: 6 },
  ];

  test("the Rust search knows none of its species: the JavaScript search answers from its own index", () => {
    const { native } = binding();
    const found = searchOnDevice(createNativeSearch(() => native), () => invented, "blue", 5, invented);
    expect(found).toMatchObject({ engine: "js", hits: [{ id: 7, name: "ripplet" }] });
  });

  test("a catalogue with some of the real species keeps the Rust answer, without the others", () => {
    const { native } = binding(() => [{ ...hit, id: 8, name: "wartortle" }, hit]);
    const found = searchOnDevice(createNativeSearch(() => native), js, "blue turtle", 5, [{ name: "squirtle" }]);
    expect(found).toEqual({ engine: "native", hits: [hit] });
  });
});

describe("inCatalogue", () => {
  test("drops species the loaded catalogue does not have (the offline fixtures' invented one)", () => {
    expect(inCatalogue([hit], [{ name: "ripplet" }])).toEqual([]);
    expect(inCatalogue([hit], [{ name: "squirtle" }])).toEqual([hit]);
  });

  test("keeps everything when no catalogue was ever loaded (first start with no network)", () => {
    expect(inCatalogue([hit], undefined)).toEqual([hit]);
    expect(inCatalogue([hit], [])).toEqual([hit]);
  });
});
