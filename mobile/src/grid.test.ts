import { describe, expect, it } from "vitest";
import { dexNumber, ghostNumber, gridColumns, heroGradient } from "./grid";

describe("gridColumns", () => {
  it("keeps two columns on every phone width", () => {
    for (const w of [320, 360, 390, 430, 559]) expect(gridColumns(w)).toBe(2);
  });
  it("adds columns on small tablets, tablets and wide windows", () => {
    expect(gridColumns(560)).toBe(3);
    expect(gridColumns(768)).toBe(4);
    expect(gridColumns(1024)).toBe(5);
  });
});

describe("dexNumber", () => {
  it("pads to three digits and keeps longer numbers whole", () => {
    expect(dexNumber(1)).toBe("#001");
    expect(dexNumber(25)).toBe("#025");
    expect(dexNumber(1025)).toBe("#1025");
  });
});

describe("ghostNumber", () => {
  it("pads like the dex number, without the hash", () => {
    expect(ghostNumber(7)).toBe("007");
    expect(ghostNumber(1025)).toBe("1025");
  });
});

describe("heroGradient", () => {
  it("fades the type hue from strong to faint", () => {
    expect(heroGradient("#EE8130", false, "#eee")).toEqual([
      "#EE813047",
      "#EE813014",
    ]);
  });
  it("uses less hue in dark mode", () => {
    expect(heroGradient("#EE8130", true, "#111")).toEqual([
      "#EE813040",
      "#EE81300D",
    ]);
  });
  it("falls back to a flat colour for an unknown type", () => {
    expect(heroGradient(undefined, true, "#111")).toEqual(["#111", "#111"]);
  });
});
