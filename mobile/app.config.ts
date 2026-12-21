import type { ConfigContext, ExpoConfig } from "expo/config";

/**
 * app.json plus the Google Maps key for Android builds. react-native-maps
 * draws on Android with the Google Maps SDK, which needs a key in dev and
 * store builds (Expo Go ships its own; iOS uses Apple Maps, no key). The key
 * comes from GOOGLE_MAPS_ANDROID_API_KEY at build time and is never
 * committed; without it the app lists the drops and skips the map.
 * `extra.googleMapsAndroid` tells the app whether the build has a key
 * without shipping the key itself as app data.
 */
export default ({ config }: ConfigContext): ExpoConfig => {
  const apiKey = process.env.GOOGLE_MAPS_ANDROID_API_KEY?.trim();
  const android = config.android ?? {};
  return {
    ...(config as ExpoConfig),
    android: apiKey
      ? {
          ...android,
          config: { ...android.config, googleMaps: { apiKey } },
        }
      : android,
    extra: { ...config.extra, googleMapsAndroid: Boolean(apiKey) },
  };
};
