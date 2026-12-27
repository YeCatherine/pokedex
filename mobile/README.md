# Pokédex native app (Expo)

How to run the app, its unit tests and the Maestro flows:
[docs/mobile.md](../docs/mobile.md).

## Dev build (native modules) and Expo Go

The app has native code of its own, which Expo Go cannot load, so it runs as
an Expo dev build (`expo-dev-client`):

- `modules/pokedex-search-native`: the Rust search (`services/search-rs`,
  exported by `services/search-rs-ffi`) as a React Native TurboModule.
  Everything but its configuration is generated and not committed.
- `modules/card-ocr`: text recognition for "Read my card" with Apple Vision.

`ios/` is generated too, by Expo from `app.json`, `app.config.ts` and the
config plugins. On a Mac with Xcode, CocoaPods and Rust
(`rustup target add aarch64-apple-ios aarch64-apple-ios-sim`):

```bash
npm ci
npm run native:ios   # the Rust library and its TurboModule; again after a Rust change
npm run ios          # generate ios/, build, install on the simulator, start Metro
npm start            # later: Metro alone, for the installed build
```

The same build by hand, for one simulator and with the build output where you
want it:

```bash
npx expo prebuild -p ios
xcodebuild -workspace ios/Pokedex.xcworkspace -scheme Pokedex -configuration Debug \
  -sdk iphonesimulator -destination 'generic/platform=iOS Simulator' -derivedDataPath <folder> ARCHS=arm64 build
xcrun simctl install booted <folder>/Build/Products/Debug-iphonesimulator/Pokedex.app
```

Without `npm run native:ios` the app still builds. It then searches in
JavaScript, as it does in Expo Go (`npm run start:go`), on the web and on
Android, where the Rust module is not set up. `src/nativeSearch.ts` makes the
choice, and falls back the same way when the Rust module fails while running.

"Read my card" works on iOS only. Elsewhere the Camera screen says so.
The conversion of Vision's boxes and the reading itself are tested on the Mac,
with cards drawn by the test:

```bash
cd modules/card-ocr/ios && swift test
```

### Rust search against JavaScript search

The JavaScript search is the faster one: on the simulator, about 0.2 ms a
question against about 2 ms, and its index is ready in about 16 ms against
about 250 ms. The Rust module is there for its answers, which are the search
service's own, with no network. Both are quick enough to run on every key.
The module adds 3.8 MB to a release build of the app (1 MB compressed),
measured on a simulator build with the binary stripped.

`bench/native-search.md` has the times and the check against the Python
service's answers, made in the app by `scripts/bench-search.mjs`:

```bash
EXPO_PUBLIC_SEARCH_BENCH_URL=http://127.0.0.1:7240 npx expo run:ios --configuration Release --no-bundler
node scripts/bench-search.mjs "iPhone 17 Pro simulator, iOS 26.4"   # then open the app again
```

## Map on Nearby: tiles or the plan

The Nearby screen draws an OpenStreetMap map with `react-native-maps` where
the [OSM tile usage policy](https://operations.osmfoundation.org/policies/tiles/)
allows it, and its own plan of the drops (north up, the 40 m catch ring, a dot
per drop, no tiles) where it does not. The list below stays the accessible
primary view either way; the plan reads as one sentence to screen readers
("Plan of 9 drops around …, 1 within catch range").

- **iOS**: OpenStreetMap tiles on Apple Maps, no key. The tile requests
  carry the platform's User-Agent, which names the app (CFNetwork), and no
  Referer, as the policy asks (expected from the platform, not captured on
  the wire; the server sends real tiles, not its block notice).
- **Android**: the plan. `react-native-maps` fetches Android tiles with a
  bare `URLConnection`, so every request carries the platform's default
  User-Agent, which the app cannot change. The policy forbids that, and
  `tile.openstreetmap.org` answers with its "Access blocked" picture (seen on
  the emulator, 2026-12-22). With a tile server of your own (see below)
  Android draws tiles again, given a Google Maps key.
- `EXPO_PUBLIC_MAP_TILE_URL=none` draws the plan on both platforms.

The decision is `chooseMap` in `src/mapSupport.ts`, unit-tested in
`src/mapSupport.test.ts`; the plan's geometry is `src/mapPlan.ts`.

### Your own tile server

Set `EXPO_PUBLIC_MAP_TILE_URL` to a `{z}/{x}/{y}` template at build time
(restart Metro after changing it):

```bash
EXPO_PUBLIC_MAP_TILE_URL='https://tiles.example.org/osm/{z}/{x}/{y}.png' npx expo start
```

It can be a self-hosted server (for example
[openstreetmap-tile-server](https://github.com/Overv/openstreetmap-tile-server)
or vector tiles from [OpenMapTiles](https://openmaptiles.org/) rendered to
raster) or a commercial provider whose terms allow mobile apps (MapTiler,
Stadia Maps, Thunderforest and others; most need an API key in the URL). Keep
the "© OpenStreetMap contributors" attribution, which the app draws on every
tile map, and add the provider's own if its terms ask for one. Heavy use and
offline packs need such a server: the OSM tile server allows neither.

### Google Maps key (Android builds)

On Android `react-native-maps` draws tiles with the Google Maps SDK, which
needs an API key in dev and store builds, even though the tiles come from
your tile server. Expo Go ships its own key.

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
key draws the plan and says that the map needs a key. Expo Go is detected
with `isExpoGo` in `src/mapSupport.ts`: Expo Go 58 reports a `bare`
execution environment, so `expoGoConfig` and `appOwnership` count too.

To check what a build will get, run:

```bash
npx expo config --json | grep -E 'googleMaps|googleMapsAndroid'
```
