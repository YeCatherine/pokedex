import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, test } from "vitest";
import { localName, type NamesFile } from "./names";

const FILE: NamesFile = {
  version: 1,
  source: "pokeapi",
  languages: ["en", "de", "fr", "es", "it", "ja", "ko", "zh-Hans"],
  names: {
    "1": ["Bulbasaur", "Bisasam", "Bulbizarre", "Bulbasaur", "Bulbasaur", "フシギダネ", "이상해씨", "妙蛙种子"],
    "29": ["Nidoran♀", "Nidoran♀", "Nidoran♀", "Nidoran♀", "Nidoran♀", "ニドラン♀", "니드런♀", "尼多兰"],
    "122": ["Mr. Mime", "Pantimos", "M. Mime", "Mr. Mime", "Mr. Mime", "バリヤード", "마임맨", "魔墙人偶"],
  },
};

describe("localName", () => {
  test("names a creature in the chosen language", () => {
    expect(localName(FILE, { id: 1, name: "bulbasaur" }, "de")).toBe("Bisasam");
    expect(localName(FILE, { id: 1, name: "bulbasaur" }, "ja")).toBe("フシギダネ");
    expect(localName(FILE, { id: 1, name: "bulbasaur" }, "zh-Hans")).toBe("妙蛙种子");
  });

  test("English keeps the catalogue's own spelling", () => {
    expect(localName(FILE, { id: 122, name: "mr-mime" }, "en")).toBe("Mr. Mime");
    expect(localName(FILE, { id: 7, name: "fern-lynx" }, "en")).toBe("Fern Lynx");
  });

  test("an id that belongs to another creature (offline fixtures) keeps the catalogue name", () => {
    expect(localName(FILE, { id: 1, name: "fern-lynx" }, "de")).toBe("Fern Lynx");
  });

  test("matches catalogue slugs with symbols and dots", () => {
    expect(localName(FILE, { id: 29, name: "nidoran-f" }, "ja")).toBe("ニドラン♀");
    expect(localName(FILE, { id: 122, name: "mr-mime" }, "de")).toBe("Pantimos");
  });

  test("no data, no id or an unknown language: the catalogue name", () => {
    expect(localName(null, { id: 1, name: "bulbasaur" }, "de")).toBe("Bulbasaur");
    expect(localName(FILE, { name: "bulbasaur" }, "de")).toBe("Bulbasaur");
  });

  test("the bundled copy matches the web's species-names.json", () => {
    const web = resolve(__dirname, "../../packages/pokedex/public/species-names.json");
    const bundled = resolve(__dirname, "../assets/species-names.json");
    if (!existsSync(web)) return;
    expect(readFileSync(bundled, "utf8")).toBe(readFileSync(web, "utf8"));
  });
});
