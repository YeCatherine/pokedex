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

export const ANDROID_MAP_KEY_NOTE =
  "The map needs a Google Maps key in Android builds. The drops are listed below.";
