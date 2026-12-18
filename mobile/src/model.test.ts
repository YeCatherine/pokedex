import { describe, expect, it } from "vitest";
import type { Detail } from "./api";
import {
  compareRows,
  EMPTY,
  readSaved,
  readStoredValue,
  search,
  stackAnimation,
  toggleCaught,
  toggleCompare,
} from "./model";

const detail = (name: string, stats: number[]): Detail => ({
  id: 1,
  name,
  displayName: name,
  types: ["forest"],
  height: 1,
  weight: 1,
  abilities: [],
  stats: ["hp", "attack"].map((n, i) => ({ name: n, baseStat: stats[i] })),
});

describe("what the device keeps", () => {
  it("reads back what it saved, and treats damage as empty", () => {
    const saved = toggleCaught(
      EMPTY,
      { name: "fernlynx", id: 1 },
      new Date("2026-12-16T10:00:00Z")
    );
    expect(readSaved(JSON.stringify(saved)).collection).toEqual([
      { name: "fernlynx", id: 1, capturedAt: "2026-12-16T10:00:00.000Z" },
    ]);
    for (const raw of [
      null,
      "",
      "{",
      "[]",
      '{"version":2}',
      '{"version":1,"collection":"x","compare":7}',
    ]) {
      expect(readSaved(raw).collection, String(raw)).toEqual([]);
    }
  });

  it("locks writing over a value it cannot read instead of treating it as empty", () => {
    for (const raw of ['{"version":2,"collection":[{"name":"x"}]}', "{", "[]", '"x"']) {
      expect(readStoredValue(raw), raw).toEqual({ saved: EMPTY, locked: true });
    }
    for (const raw of [null, ""]) {
      expect(readStoredValue(raw), String(raw)).toEqual({ saved: EMPTY, locked: false });
    }
    const ok = JSON.stringify(toggleCaught(EMPTY, { name: "fernlynx", id: 1 }));
    expect(readStoredValue(ok).locked).toBe(false);
  });

  it("drops malformed and repeated entries with the web rules", () => {
    const raw = JSON.stringify({
      version: 1,
      collection: [
        { name: "fernlynx" },
        { name: "fernlynx" },
        { name: "Bad Name" },
        7,
      ],
      compare: ["a", "a", "b", "c", "d"],
    });
    const s = readSaved(raw);
    expect(s.collection.map((e) => e.name)).toEqual(["fernlynx"]);
    expect(s.compare).toEqual(["a", "b", "c"]);
  });
});

describe("catching and comparing", () => {
  it("catches once and releases", () => {
    const once = toggleCaught(EMPTY, { name: "fernlynx" });
    expect(once.collection).toHaveLength(1);
    expect(toggleCaught(once, { name: "fernlynx" }).collection).toEqual([]);
  });

  it("refuses a fourth comparison instead of dropping one", () => {
    let s = EMPTY;
    for (const n of ["a", "b", "c"]) s = toggleCompare(s, n).saved;
    const fourth = toggleCompare(s, "d");
    expect(fourth.refused).toBe(true);
    expect(fourth.saved.compare).toEqual(["a", "b", "c"]);
    expect(toggleCompare(s, "b").saved.compare).toEqual(["a", "c"]);
  });

  it("marks the highest value per stat, none on a tie", () => {
    const rows = compareRows([detail("a", [50, 70]), detail("b", [80, 70])]);
    expect(rows).toEqual([
      { stat: "hp", values: [50, 80], best: [1] },
      { stat: "attack", values: [70, 70], best: [] },
    ]);
  });
});

describe("discovery and motion", () => {
  it("searches names with spaces or hyphens", () => {
    const e = [{ name: "fern-lynx" }, { name: "cloudseal" }];
    expect(search(e, " Fern Lynx ")).toEqual([{ name: "fern-lynx" }]);
    expect(search(e, "")).toEqual(e);
  });

  it("turns screen slides off when reduced motion is on", () => {
    expect(stackAnimation(true)).toBe("none");
    expect(stackAnimation(false)).toBe("default");
  });
});
