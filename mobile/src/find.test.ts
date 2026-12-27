import { describe, expect, test } from "vitest";
import { findLocal, mergeFind } from "./find";

const entries = [
  { id: 4, name: "cinder-cub" },
  { id: 1, name: "fern-lynx" },
  { id: 7, name: "ripplet" },
  { id: 9, name: "lynx" },
  { id: 12, name: "big-ripple" },
];
const german: Record<number, string> = { 7: "Plätscher", 1: "Farnluchs" };
const nameOf = (e: { id: number; name: string }) => german[e.id] ?? e.name;

describe("findLocal", () => {
  test("no query: every entry in catalogue order", () => {
    expect(findLocal(entries, "  ").map((e) => e.id)).toEqual([4, 1, 7, 9, 12]);
  });

  test("exact, then starts with, then a word starts with, then contains", () => {
    expect(findLocal(entries, "lynx").map((e) => e.name)).toEqual(["lynx", "fern-lynx"]);
    expect(findLocal(entries, "rip").map((e) => e.name)).toEqual(["ripplet", "big-ripple"]);
    expect(findLocal(entries, "ipp").map((e) => e.name)).toEqual(["ripplet", "big-ripple"]);
  });

  test("spaces and case do not matter", () => {
    expect(findLocal(entries, "Fern Lynx").map((e) => e.name)).toEqual(["fern-lynx"]);
  });

  test("the name in the chosen language finds it too", () => {
    expect(findLocal(entries, "plätsch", nameOf).map((e) => e.name)).toEqual(["ripplet"]);
    expect(findLocal(entries, "luchs", nameOf).map((e) => e.name)).toEqual(["fern-lynx"]);
  });
});

describe("mergeFind", () => {
  test("on-device matches first, then the server's new ones with their reasons", () => {
    const merged = mergeFind(
      [entries[2]],
      [
        { id: 7, name: "ripplet", why: ["type: water"] },
        { id: 30, name: "reefray", why: ["type: water", "speed 110"] },
      ],
    );
    expect(merged).toEqual([
      { id: 7, name: "ripplet", why: [], source: "device" },
      { id: 30, name: "reefray", why: ["type: water", "speed 110"], source: "server" },
    ]);
  });

  test("the device search's matches keep their reasons and come before the server's", () => {
    const merged = mergeFind(
      [entries[2], { id: 7, name: "ripplet", why: ["words match"] }, { id: 12, name: "big-ripple", why: ["words match"] }],
      [{ id: 12, name: "big-ripple", why: ["type: water"] }],
    );
    expect(merged).toEqual([
      { id: 7, name: "ripplet", why: [], source: "device" },
      { id: 12, name: "big-ripple", why: ["words match"], source: "device" },
    ]);
  });

  test("caps the list", () => {
    expect(mergeFind(entries, [], 2)).toHaveLength(2);
  });
});
