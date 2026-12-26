import { OSM_TILE_URL } from "./geo";

/**
 * Whether the native map can be drawn. iOS uses Apple Maps (no key). Android
 * uses the Google Maps SDK: Expo Go ships its own key, but a dev or store
 * build needs GOOGLE_MAPS_ANDROID_API_KEY at build time (see app.config.ts),
 * or the map is blank. Without one the screen keeps the drops list, which is
 * the accessible primary view anyway, and says why the map is missing.
 */
export function showsNativeMap({
  os,
  googleMapsKey,
  inExpoGo,
}: {
  os: string;
  googleMapsKey: boolean;
  inExpoGo: boolean;
}): boolean {
  if (os !== "android") return true;
  return googleMapsKey || inExpoGo;
}

type ExpoGoSignals = {
  executionEnvironment?: string | null;
  appOwnership?: string | null;
  expoGoConfig?: object | null;
};

/**
 * Whether the app runs inside Expo Go. The execution environment alone is not
 * enough: Expo Go 58 reports "bare" there (observed on the Android emulator,
 * Expo Go 58.0.7), where older versions reported "storeClient". Only Expo Go
 * carries `expoGoConfig`, and `appOwnership` is "expo" in some versions, so
 * all three count. A dev or store build has none of them.
 */
export function isExpoGo({
  executionEnvironment,
  appOwnership,
  expoGoConfig,
}: ExpoGoSignals): boolean {
  return (
    executionEnvironment === "storeClient" ||
    appOwnership === "expo" ||
    (expoGoConfig !== undefined && expoGoConfig !== null)
  );
}

export const ANDROID_MAP_KEY_NOTE =
  "The map needs a Google Maps key in Android builds. The drops are listed below.";

/**
 * The tile template for this build: EXPO_PUBLIC_MAP_TILE_URL, "none" for no
 * tiles at all, or OpenStreetMap's own server when unset. A tile server of
 * one's own (or a commercial one) is the way to draw tiles on Android, and
 * the way to grow past the OSM server's light-use policy.
 */
export function mapTileUrl(setting: string | undefined): string | null {
  const raw = setting?.trim();
  if (raw === "none") return null;
  return raw || OSM_TILE_URL;
}

/** True for tile.openstreetmap.org (and its retired a/b/c subdomains). */
export function isOsmTileServer(template: string): boolean {
  const host = /^https?:\/\/([^/?#]+)/i.exec(template.trim())?.[1];
  if (!host) return false;
  const name = host.toLowerCase().replace(/:\d+$/, "");
  return (
    name === "tile.openstreetmap.org" ||
    name.endsWith(".tile.openstreetmap.org")
  );
}

export type MapChoice =
  | { kind: "tiles" }
  | { kind: "plan"; reason: "no-key" | "tile-policy" | "no-tiles" };

/**
 * What the Nearby screen draws above the list: the native map with tiles, or
 * a plan of the drops drawn by the app itself (north up, no tiles).
 *
 * The OSM tile policy needs a User-Agent that names the app. iOS sends one
 * (the app's name, from CFNetwork). On Android, react-native-maps fetches
 * tiles with a bare URLConnection, so every request carries the platform's
 * default User-Agent and no way to change it: tile.openstreetmap.org answers
 * with its "Access blocked" picture. So Android draws tiles only from a
 * server of one's own (EXPO_PUBLIC_MAP_TILE_URL), and only when the Google
 * Maps SDK has a key (Expo Go ships one).
 */
export function chooseMap({
  os,
  googleMapsKey,
  inExpoGo,
  tileUrl,
}: {
  os: string;
  googleMapsKey: boolean;
  inExpoGo: boolean;
  tileUrl: string | null;
}): MapChoice {
  if (tileUrl === null) return { kind: "plan", reason: "no-tiles" };
  if (os !== "android") return { kind: "tiles" };
  if (isOsmTileServer(tileUrl)) return { kind: "plan", reason: "tile-policy" };
  if (!showsNativeMap({ os, googleMapsKey, inExpoGo }))
    return { kind: "plan", reason: "no-key" };
  return { kind: "tiles" };
}

export const MAP_PLAN_NOTE =
  "Plan of the drops, north up. The ring is the 40 m catch range.";
