# Pokédex native app (Expo)

How to run the app, its unit tests and the Maestro flows:
[docs/mobile.md](../docs/mobile.md).

## Map on Android: Google Maps key

The Nearby screen draws an OpenStreetMap map with `react-native-maps`. On iOS
that runs on Apple Maps and needs no key. On Android it runs on the Google
Maps SDK, which needs an API key in dev and store builds, even though the
tiles come from OpenStreetMap. Expo Go ships its own key, so the map works
there without one.

No key is committed. `app.config.ts` reads it from the environment at build
time:

```bash
GOOGLE_MAPS_ANDROID_API_KEY=<your key> npx expo run:android   # or an EAS build
```

With EAS, set `GOOGLE_MAPS_ANDROID_API_KEY` as an EAS environment variable
(or secret) for the build profile.

When the variable is set, `app.config.ts` puts it into
`android.config.googleMaps.apiKey` and sets `extra.googleMapsAndroid` to
`true`. The key itself is not added to `extra`. An Android build without a
key does not draw a blank map. Instead, Nearby shows the note "The map needs
a Google Maps key in Android builds" and keeps the drops list, which is the
accessible primary view either way. The decision is `showsNativeMap` in
`src/mapSupport.ts`, unit-tested in `src/mapSupport.test.ts`. Expo Go is
detected with `isExpoGo` in the same file: Expo Go 58 reports a `bare`
execution environment, so `expoGoConfig` and `appOwnership` count too.

To check what a build will get, run:

```bash
npx expo config --json | grep -E 'googleMaps|googleMapsAndroid'
```
