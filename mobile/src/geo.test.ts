import { describe, expect, test, vi } from "vitest";
import {
  createPlaceSearch,
  DEFAULT_PLACE,
  nominatimSearchUrl,
  OSM_ATTRIBUTION,
  OSM_TILE_URL,
  parseNominatim,
  PLACE_MIN_INTERVAL_MS,
  regionFor,
} from "./geo";

const berlin = [
  { display_name: "Alexanderplatz, Mitte, Berlin, Germany", lat: "52.5219", lon: "13.4132" },
  { display_name: "Broken", lat: "north", lon: "13" },
  { display_name: "Far", lat: "95", lon: "13" },
];

const okFetch = (body: unknown = berlin) =>
  vi.fn(async () => ({ ok: true, status: 200, json: async () => body }));

describe("geo", () => {
  test("the default place is the drops fixtures' centre and needs no permission", () => {
    expect(DEFAULT_PLACE).toMatchObject({ lat: 52.52, lng: 13.405 });
    expect(DEFAULT_PLACE.label).toMatch(/Berlin/);
  });

  test("OpenStreetMap tiles and their attribution", () => {
    expect(OSM_TILE_URL).toBe("https://tile.openstreetmap.org/{z}/{x}/{y}.png");
    expect(OSM_ATTRIBUTION).toBe("© OpenStreetMap contributors");
  });

  test("Nominatim's policy limit: at most one request a second", () => {
    expect(PLACE_MIN_INTERVAL_MS).toBeGreaterThanOrEqual(1000);
  });

  test("builds a Nominatim search URL in the person's language", () => {
    const url = new URL(
      nominatimSearchUrl("https://nominatim.openstreetmap.org/", "Café Einstein, Berlin", "de"),
    );
    expect(url.origin + url.pathname).toBe("https://nominatim.openstreetmap.org/search");
    expect(url.searchParams.get("q")).toBe("Café Einstein, Berlin");
    expect(url.searchParams.get("format")).toBe("jsonv2");
    expect(url.searchParams.get("limit")).toBe("5");
    expect(url.searchParams.get("accept-language")).toBe("de");
  });

  test("keeps only places with real coordinates", () => {
    expect(parseNominatim(berlin)).toEqual([
      { label: "Alexanderplatz, Mitte, Berlin, Germany", lat: 52.5219, lng: 13.4132 },
    ]);
    expect(parseNominatim({ error: "x" })).toEqual([]);
  });

  test("a map region around a place", () => {
    expect(regionFor({ lat: 52.52, lng: 13.405 })).toEqual({
      latitude: 52.52,
      longitude: 13.405,
      latitudeDelta: 0.01,
      longitudeDelta: 0.01,
    });
  });

  test("identifies the app and caches answers: the same search is asked once", async () => {
    const fetchFn = okFetch();
    const places = createPlaceSearch({ fetchFn, baseUrl: "https://n.example", now: () => 0, sleep: async () => undefined });
    const first = await places.search("Alexanderplatz", "en");
    const again = await places.search("  alexanderplatz ", "en");
    expect(first).toEqual(again);
    expect(fetchFn).toHaveBeenCalledTimes(1);
    const [, init] = fetchFn.mock.calls[0] as unknown as [string, { headers: Record<string, string> }];
    expect(init.headers["User-Agent"]).toMatch(/Pokedex/);
    await places.search("Alexanderplatz", "de");
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });

  test("waits so that requests are at least a second apart", async () => {
    let clock = 10_000;
    const sleep = vi.fn(async (ms: number) => {
      clock += ms;
    });
    const fetchFn = okFetch();
    const places = createPlaceSearch({ fetchFn, baseUrl: "https://n.example", now: () => clock, sleep });
    await places.search("Mitte", "en");
    clock += 300;
    await places.search("Kreuzberg", "en");
    expect(sleep).toHaveBeenCalledTimes(1);
    expect(sleep).toHaveBeenCalledWith(700);
    clock += 5000;
    await places.search("Wedding", "en");
    expect(sleep).toHaveBeenCalledTimes(1);
  });

  test("short queries ask nothing; a failed answer is an error, not an empty list", async () => {
    const fetchFn = vi.fn(async () => ({ ok: false, status: 429, json: async () => ({}) }));
    const places = createPlaceSearch({ fetchFn, baseUrl: "https://n.example", now: () => 0, sleep: async () => undefined });
    expect(await places.search(" b ", "en")).toEqual([]);
    expect(fetchFn).not.toHaveBeenCalled();
    await expect(places.search("Berlin", "en")).rejects.toThrow(/429/);
  });
});
