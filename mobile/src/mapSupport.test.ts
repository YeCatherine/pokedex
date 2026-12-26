import type { ExpoConfig } from "expo/config";
import { describe, expect, it } from "vitest";
import withMapsKey from "../app.config";
import {
  ANDROID_MAP_KEY_NOTE,
  chooseMap,
  isExpoGo,
  isOsmTileServer,
  MAP_PLAN_NOTE,
  mapTileUrl,
  showsNativeMap,
} from "./mapSupport";

describe("showsNativeMap", () => {
  it("shows the map on iOS without any key (Apple Maps)", () => {
    expect(
      showsNativeMap({ os: "ios", googleMapsKey: false, inExpoGo: false }),
    ).toBe(true);
  });

  it("shows the map on Android when the build has a Google Maps key", () => {
    expect(
      showsNativeMap({ os: "android", googleMapsKey: true, inExpoGo: false }),
    ).toBe(true);
  });

  it("shows the map in Expo Go on Android, which ships its own key", () => {
    expect(
      showsNativeMap({ os: "android", googleMapsKey: false, inExpoGo: true }),
    ).toBe(true);
  });

  it("falls back to the list on an Android build without a key", () => {
    expect(
      showsNativeMap({ os: "android", googleMapsKey: false, inExpoGo: false }),
    ).toBe(false);
  });

  it("says why the map is missing", () => {
    expect(ANDROID_MAP_KEY_NOTE).toMatch(/Google Maps key/);
  });
});

const OSM = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
const OWN = "https://tiles.example.org/osm/{z}/{x}/{y}.png";

describe("chooseMap", () => {
  it("draws the OpenStreetMap tiles on iOS, whose requests name the app", () => {
    expect(
      chooseMap({
        os: "ios",
        googleMapsKey: false,
        inExpoGo: true,
        tileUrl: OSM,
      }),
    ).toEqual({ kind: "tiles" });
  });

  // react-native-maps fetches Android tiles with a bare URLConnection: the
  // platform's default User-Agent, which the OSM tile policy rejects (the
  // server answers with its "Access blocked" picture, seen on the emulator).
  it("draws the plan, not tile.openstreetmap.org, in Expo Go on Android", () => {
    expect(
      chooseMap({
        os: "android",
        googleMapsKey: false,
        inExpoGo: true,
        tileUrl: OSM,
      }),
    ).toEqual({ kind: "plan", reason: "tile-policy" });
  });

  it("draws the plan on an Android build with a key but the OSM tile server", () => {
    expect(
      chooseMap({
        os: "android",
        googleMapsKey: true,
        inExpoGo: false,
        tileUrl: OSM,
      }),
    ).toEqual({ kind: "plan", reason: "tile-policy" });
  });

  it("draws the tiles on Android from a tile server of one's own", () => {
    expect(
      chooseMap({
        os: "android",
        googleMapsKey: true,
        inExpoGo: false,
        tileUrl: OWN,
      }),
    ).toEqual({ kind: "tiles" });
    expect(
      chooseMap({
        os: "android",
        googleMapsKey: false,
        inExpoGo: true,
        tileUrl: OWN,
      }),
    ).toEqual({ kind: "tiles" });
  });

  it("draws the plan on an Android build without a Google Maps key", () => {
    expect(
      chooseMap({
        os: "android",
        googleMapsKey: false,
        inExpoGo: false,
        tileUrl: OWN,
      }),
    ).toEqual({ kind: "plan", reason: "no-key" });
  });

  it("draws the plan everywhere when tiles are switched off", () => {
    for (const os of ["ios", "android"])
      expect(
        chooseMap({ os, googleMapsKey: true, inExpoGo: true, tileUrl: null }),
      ).toEqual({ kind: "plan", reason: "no-tiles" });
  });

  it("explains the plan in words", () => {
    expect(MAP_PLAN_NOTE).toMatch(/north/i);
  });
});

describe("isOsmTileServer", () => {
  it("knows the OpenStreetMap tile server and its old subdomains", () => {
    expect(isOsmTileServer(OSM)).toBe(true);
    expect(
      isOsmTileServer("https://a.tile.openstreetmap.org/{z}/{x}/{y}.png"),
    ).toBe(true);
    expect(
      isOsmTileServer("HTTPS://TILE.OPENSTREETMAP.ORG/{z}/{x}/{y}.png"),
    ).toBe(true);
  });

  it("does not count other servers, even ones that look alike", () => {
    expect(isOsmTileServer(OWN)).toBe(false);
    expect(
      isOsmTileServer(
        "https://tile.openstreetmap.org.evil.test/{z}/{x}/{y}.png",
      ),
    ).toBe(false);
    expect(
      isOsmTileServer(
        "https://tiles.example.org/tile.openstreetmap.org/{z}.png",
      ),
    ).toBe(false);
  });
});

describe("mapTileUrl", () => {
  it("defaults to the OpenStreetMap tile server", () => {
    expect(mapTileUrl(undefined)).toBe(OSM);
    expect(mapTileUrl("  ")).toBe(OSM);
  });

  it("takes a tile server from the build, or none", () => {
    expect(mapTileUrl(` ${OWN} `)).toBe(OWN);
    expect(mapTileUrl("none")).toBeNull();
  });
});

describe("isExpoGo", () => {
  // Observed on the Android emulator, Expo Go 58.0.7 (see docs/mobile.md):
  // executionEnvironment "bare", appOwnership null, expoGoConfig present.
  it("recognises Expo Go 58, which reports a bare execution environment", () => {
    expect(
      isExpoGo({
        executionEnvironment: "bare",
        appOwnership: null,
        expoGoConfig: { debuggerHost: "127.0.0.1:8093" },
      }),
    ).toBe(true);
  });

  it("recognises older Expo Go by its store client environment", () => {
    expect(
      isExpoGo({ executionEnvironment: "storeClient", appOwnership: "expo" }),
    ).toBe(true);
    expect(
      isExpoGo({ executionEnvironment: "storeClient", appOwnership: null }),
    ).toBe(true);
  });

  it("recognises Expo Go by its ownership alone", () => {
    expect(
      isExpoGo({ executionEnvironment: "bare", appOwnership: "expo" }),
    ).toBe(true);
  });

  it("is false in a dev or store build, which has no Expo Go config", () => {
    expect(
      isExpoGo({
        executionEnvironment: "standalone",
        appOwnership: null,
        expoGoConfig: null,
      }),
    ).toBe(false);
    expect(isExpoGo({ executionEnvironment: "bare", appOwnership: null })).toBe(
      false,
    );
  });
});

describe("app.config", () => {
  const base: ExpoConfig = {
    name: "Pokédex",
    slug: "pokedex-native",
    android: { package: "dev.example.pokedex" },
  };
  const run = (key?: string) => {
    const before = process.env.GOOGLE_MAPS_ANDROID_API_KEY;
    if (key === undefined) delete process.env.GOOGLE_MAPS_ANDROID_API_KEY;
    else process.env.GOOGLE_MAPS_ANDROID_API_KEY = key;
    try {
      return withMapsKey({
        config: base,
        projectRoot: ".",
        staticConfigPath: null,
        packageJsonPath: null,
      });
    } finally {
      if (before === undefined) delete process.env.GOOGLE_MAPS_ANDROID_API_KEY;
      else process.env.GOOGLE_MAPS_ANDROID_API_KEY = before;
    }
  };

  it("puts the key from the environment into the Android config", () => {
    const config = run("test-key");
    expect(config.android?.config?.googleMaps?.apiKey).toBe("test-key");
    expect(config.android?.package).toBe("dev.example.pokedex");
    expect(config.extra?.googleMapsAndroid).toBe(true);
  });

  it("adds no key when the variable is unset or blank", () => {
    for (const key of [undefined, "", "  "]) {
      const config = run(key);
      expect(config.android?.config?.googleMaps).toBeUndefined();
      expect(config.extra?.googleMapsAndroid).toBe(false);
    }
  });
});
