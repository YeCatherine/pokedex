import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, test } from "vitest";
import {
  discoverSearch,
  facetLabel,
  selectedCount,
  toggleFacet,
} from "./discover";

const index = JSON.parse(
  readFileSync(resolve(__dirname, "../assets/visual-index.json"), "utf8"),
).entries;
const names = (r: { results: { name: string }[] }) =>
  r.results.map((e) => e.name);

describe("discoverSearch on the real catalogue", () => {
  test("an empty query lists every species by number", () => {
    const r = discoverSearch(index, "", {});
    expect(r.results).toHaveLength(1025);
    expect(names(r).slice(0, 3)).toEqual(["bulbasaur", "ivysaur", "venusaur"]);
  });

  test("a name prefix is a name search, not a description", () => {
    const r = discoverSearch(index, "pika", {});
    expect(names(r)).toEqual(["pikachu"]);
    expect(r.interpreted).toEqual([]);
  });

  test("a description is read into facets and ranked by looks", () => {
    const r = discoverSearch(index, "fire dog", {});
    expect(r.interpreted.map((i) => [i.kind, i.value])).toContainEqual([
      "type",
      "fire",
    ]);
    expect(names(r).slice(0, 10)).toEqual(
      expect.arrayContaining(["growlithe"]),
    );
    for (const e of r.results.slice(0, 10)) expect(e.types).toContain("fire");
  });

  test("a type word alone filters by that type", () => {
    const r = discoverSearch(index, "electric", {});
    expect(r.results.length).toBeGreaterThan(40);
    for (const e of r.results) expect(e.types).toContain("electric");
  });

  test("ticked filters apply to name searches too", () => {
    const water = discoverSearch(index, "", { type: ["water"], gen: ["1"] });
    expect(water.results.length).toBeGreaterThan(20);
    for (const e of water.results) {
      expect(e.types).toContain("water");
      expect(e.id).toBeLessThanOrEqual(151);
    }
    expect(names(discoverSearch(index, "squ", { type: ["water"] }))).toEqual(
      expect.arrayContaining(["squirtle"]),
    );
    expect(names(discoverSearch(index, "pika", { type: ["water"] }))).toEqual(
      [],
    );
  });

  test("the collection is a facet", () => {
    const caught = new Set(["pikachu", "eevee"]);
    const r = discoverSearch(
      index,
      "",
      { captured: ["yes"] },
      { isCaptured: (n) => caught.has(n) },
    );
    expect(names(r).sort()).toEqual(["eevee", "pikachu"]);
    expect(r.counts.captured.yes).toBe(2);
  });

  test("names in the chosen language are found too", () => {
    const r = discoverSearch(
      index,
      "pikachu-fr",
      {},
      {
        nameOf: (e) => (e.name === "pikachu" ? "pikachu fr" : e.name),
      },
    );
    expect(names(r)).toEqual(["pikachu"]);
  });
});

describe("facets", () => {
  test("labels read as words", () => {
    expect(facetLabel("type", "fire")).toBe("Fire");
    expect(facetLabel("gen", "1")).toBe("Gen 1 · Kanto");
    expect(facetLabel("captured", "yes")).toBe("Caught");
    expect(facetLabel("like", "dog")).toBe("Looks like dog");
  });

  test("toggling adds, removes and drops an emptied facet", () => {
    let s = toggleFacet({}, "type", "fire");
    s = toggleFacet(s, "type", "water");
    expect(s).toEqual({ type: ["fire", "water"] });
    expect(selectedCount(s)).toBe(2);
    s = toggleFacet(toggleFacet(s, "type", "fire"), "type", "water");
    expect(s).toEqual({});
  });
});
