import { describe, expect, test } from "vitest";
import {
  DEFAULT_SETTINGS,
  LANGUAGES,
  matchLanguage,
  readSettings,
  resolveMode,
} from "./settings";

describe("settings", () => {
  test("offers the eight languages the names data has", () => {
    expect(LANGUAGES.map((l) => l.code)).toEqual([
      "en",
      "de",
      "fr",
      "es",
      "it",
      "ja",
      "ko",
      "zh-Hans",
    ]);
  });

  test("nothing stored: English and the system theme", () => {
    expect(readSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(DEFAULT_SETTINGS).toEqual({ version: 1, language: "en", theme: "system" });
  });

  test("reads what was stored and drops what it cannot use", () => {
    expect(
      readSettings(JSON.stringify({ version: 1, language: "ja", theme: "dark" })),
    ).toEqual({ version: 1, language: "ja", theme: "dark" });
    expect(
      readSettings(JSON.stringify({ version: 1, language: "xx", theme: "neon" })),
    ).toEqual(DEFAULT_SETTINGS);
    expect(readSettings("{not json")).toEqual(DEFAULT_SETTINGS);
    expect(readSettings(JSON.stringify([1]))).toEqual(DEFAULT_SETTINGS);
  });

  test("system theme follows the device; a chosen one wins", () => {
    expect(resolveMode("system", "dark")).toBe("dark");
    expect(resolveMode("system", "light")).toBe("light");
    expect(resolveMode("system", null)).toBe("light");
    expect(resolveMode("dark", "light")).toBe("dark");
    expect(resolveMode("light", "dark")).toBe("light");
  });

  test("a device locale picks the closest language", () => {
    expect(matchLanguage("de-AT")).toBe("de");
    expect(matchLanguage("zh-Hans-CN")).toBe("zh-Hans");
    expect(matchLanguage("zh-CN")).toBe("zh-Hans");
    expect(matchLanguage("ja")).toBe("ja");
    expect(matchLanguage("pt-BR")).toBe("en");
    expect(matchLanguage(undefined)).toBe("en");
  });
});
