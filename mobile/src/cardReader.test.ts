import { cardNames, type OcrLine } from "@pokedex/core";
import { readFileSync } from "node:fs";
import { describe, expect, test, vi } from "vitest";
import { cardPageOf, readCard, type CardOcr } from "./cardReader";

const line = (text: string, y: number, h: number, confidence = 0.95): OcrLine => ({
  text,
  box: { x: 0.08, y, w: 0.4, h },
  confidence,
});
const card = (name: string) => [
  line(name, 0.05, 0.06),
  line("HP 50", 0.05, 0.04),
  line("No. 007", 0.92, 0.03),
];
const ocr = (lines: OcrLine[]): CardOcr => ({ readText: vi.fn(async () => lines) });

describe("readCard", () => {
  test("a clear name is a match, with the page to open", async () => {
    const engine = ocr(card("Squirtle"));
    expect(await readCard(engine, "file:///card.jpg", "en")).toEqual({
      status: "match",
      species: { id: 7, page: "squirtle", name: "Squirtle" },
    });
    expect(engine.readText).toHaveBeenCalledWith("file:///card.jpg", "en");
  });

  test("a card in another language opens the same species", async () => {
    const read = await readCard(ocr(card("ゼニガメ")), "file:///card.jpg", "ja");
    expect(read).toMatchObject({ status: "match", species: { id: 7, page: "squirtle" } });
  });

  test("a weak read asks instead of opening a guess", async () => {
    const read = await readCard(ocr(card("Squxxle")), "file:///card.jpg", "en");
    expect(read.status).toBe("unsure");
    if (read.status !== "unsure") return;
    expect(read.candidates.length).toBeGreaterThan(0);
    expect(read.candidates.length).toBeLessThanOrEqual(3);
    expect(read.candidates.map((c) => c.page)).toContain("squirtle");
  });

  test("a name at the bottom of the picture is not the card's name", async () => {
    expect(await readCard(ocr([line("Squirtle", 0.85, 0.05)]), "file:///card.jpg", "en")).toEqual({
      status: "none",
    });
  });

  test("nothing readable is none", async () => {
    expect(await readCard(ocr([]), "file:///card.jpg", "en")).toEqual({ status: "none" });
  });

  test("an error of the text reader reaches the screen", async () => {
    const engine: CardOcr = {
      readText: async () => {
        throw new Error("The picture could not be read.");
      },
    };
    await expect(readCard(engine, "file:///card.jpg", "en")).rejects.toThrow("could not be read");
  });
});

describe("cardPageOf", () => {
  test("every species on the card list opens its own page", () => {
    const { entries } = JSON.parse(
      readFileSync(new URL("../assets/visual-index.json", import.meta.url), "utf8"),
    ) as { entries: { id: number; name: string }[] };
    expect(entries).toHaveLength(1025);
    const wrong = entries.filter((e) => cardPageOf(e.id) !== e.name);
    expect(wrong.map((e) => `${e.name}: ${cardPageOf(e.id)}`)).toEqual([]);
    expect(Object.keys(cardNames().names)).toHaveLength(1025);
  });
});
