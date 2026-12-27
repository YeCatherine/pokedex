# Native app (`mobile/`, Expo)

An Expo (SDK 58, Expo Router) app for iOS and Android, kept outside the pnpm
workspace so its React Native dependencies never touch the web app's. It
reuses the web app's typed GraphQL queries and client, the collection
normaliser, the comparison model, the explore engine and the stream reducers
through `@pokedex/core` (Metro watches those folders), and the Forma native
components from `vendor/forma-ui-0.2.0.tgz`, the same release the web app
uses.

- **Search:** one screen (header search icon) with Find (on-device ranking
  with `@pokedex/core` and the on-device search, merged with the search
  service's matches), Ask (the
  streamed answer, with Stop), Describe and Agent (plan, steps and the cited
  answer). Deep links `search?mode=&q=` work also while Search is open.
- **Discover:** a virtualised grid of cards for every species (two columns on
  a phone, up to five on wide screens) with pull to refresh. Cards follow the
  web home page hero: the first type's colour as a gradient, the number large
  and faint behind the artwork, the name in bold italic capitals and the
  types as outlined pills. A ball toggle in the corner catches or releases
  (with a pop and a haptic tap); a caught card gets an accent border and
  "CAUGHT" by its number. Both targets are at least 44 pt and keep their
  screen-reader names ("Pikachu, number 25", "Catch Pikachu").
- **One search box:** a name ("pika", in any app language) matches names; a
  description ("fire dog", "gen 1 water", "electric") is read by the shared
  explore engine in `@pokedex/core`, and the words it understood show as
  "Read as" chips. **Filters** opens a sheet with type, generation, colour
  and caught/not caught, each value with its count. With nothing found, the
  empty state offers to ask the Pokédex about the same words.
- **Types on cards** come from the visual index (`assets/visual-index.json`,
  a copy of the web app's `public/visual-index.json`, checked by a test). To
  use another index, such as the fixture catalogue's, set
  `EXPO_PUBLIC_POKEDEX_VISUAL_INDEX_URL` (for example
  `http://127.0.0.1:8080/fixtures/visual-index.json`).
- **Images** load through `expo-image` with a memory and disk cache, so
  scrolling back and reopening the app does not refetch the artwork.
- **Details:** a hero in the same style (number, name, types, artwork) that
  fades and lifts in, height, weight and abilities as tiles, and base stats
  whose bars grow in the type's colour; add to or remove from the comparison
  (a fourth is refused with a message, not dropped).
- **Motion:** cards cascade in on first show (first eight only), sink a
  little while pressed, and the detail page eases in. All of it is skipped
  when the system asks for reduced motion.
- **Search with no network:** Find's on-device matches come from the Rust
  search compiled into the iOS app (all 1,025 species), or from the JavaScript
  explore engine where that module is missing or fails, or the loaded
  catalogue is not the real one. Species that catalogue lacks are left out.
- **Camera (iOS):** "Read my card" reads the name on a photo of a trading card
  with Apple Vision, on the phone, and opens that creature; when the name is
  not clear it offers up to three. Deep link `pokedex://camera?mode=card`.
- **Collection and comparison** are kept on the device (AsyncStorage) and
  survive the app being closed. A caught creature's details are saved too,
  so the collection, its pages and the comparison open with no connection.
- **Settings** (header ⋮): language (8) and theme, persisted on the device.
- **Reduced motion:** with the system setting on, screens appear without
  sliding.
- Deep links: `pokedex://pokemon/<name>`, `pokedex://collection`,
  `pokedex://compare` (in Expo Go: `exp://<host>:<port>/--/pokemon/<name>`).

## Configuration (EXPO_PUBLIC_* variables)

Expo inlines these into the bundle when Metro builds it, so set them on the
`expo start` command line and restart Metro after changing one (with Metro
in CI mode, `CI=1`, it does not reload by itself). Then end the
app (`xcrun simctl terminate booted dev.example.pokedex`, or
`adb shell am force-stop dev.example.pokedex`) so it fetches the new bundle.

| Variable                               | Used for                                                                                    | Default                                                                              |
| -------------------------------------- | ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| `EXPO_PUBLIC_POKEDEX_GRAPHQL_URL`      | The GraphQL endpoint of pokedex-api for every screen, Drops nearby included (`src/api.ts`). | `http://10.0.2.2:5232/graphql` on Android, `http://127.0.0.1:5232/graphql` elsewhere |
| `EXPO_PUBLIC_POKEDEX_SPRITE_BASE_URL`  | Where artwork comes from.                                                                   | PokeAPI's sprite repository                                                          |
| `EXPO_PUBLIC_POKEDEX_VISUAL_INDEX_URL` | Visual index for another catalogue.                                                         | The bundled `assets/visual-index.json`                                               |
| `EXPO_PUBLIC_NOMINATIM_URL`            | Place search on Drops nearby.                                                               | `https://nominatim.openstreetmap.org`                                                |
| `EXPO_PUBLIC_MAP_TILE_URL`             | Map tiles on Drops nearby; `none` draws the plan instead (see `mobile/README.md`).          | `https://tile.openstreetmap.org/{z}/{x}/{y}.png` (iOS only; Android draws the plan)   |

Drops nearby has no endpoint of its own: the app asks pokedex-api, which
relays to the drops service (`DROPS_SERVICE_URL`). A trailing slash on the
URL is ignored.

Against the Docker stack ([runbook](runbook.md)) the gateway answers on the
web port, so point the app at it. On the Android emulator, `127.0.0.1` is the
emulator itself, so either forward the port or use the host alias:

```bash
adb reverse tcp:8080 tcp:8080 && adb reverse tcp:8093 tcp:8093
cd mobile && EXPO_PUBLIC_POKEDEX_GRAPHQL_URL=http://127.0.0.1:8080/graphql npx expo start --port 8093
# or, without adb reverse: EXPO_PUBLIC_POKEDEX_GRAPHQL_URL=http://10.0.2.2:8080/graphql
```

**"Drops nearby cannot be reached" while the other screens load.** The app
reached the API, which could not reach drops. Ask the API:

```bash
curl -s http://127.0.0.1:3100/health/ready   # "drops":{"configured":true,"ok":false,"error":"unreachable"}
```

The drops container lives in the api container's network namespace, so after
the api is recreated it can stay healthy in its own, stale one. Recreate it
(`docker compose -p <project> -f deploy/compose.yaml --env-file deploy/.env up -d --force-recreate --wait drops`,
the fix in the [runbook](runbook.md#common-failures)). It is not the
app's URL: with the URL wrong, every screen fails, not only this one.

Run it against the offline fixtures (no PokeAPI):

```bash
pnpm --filter @monorepo/pokedex-api run build            # once
bash mobile/scripts/serve-fixtures.sh       # fixtures :5231, GraphQL :5232
cd mobile && npm ci && npm test             # unit tests (vitest)
EXPO_PUBLIC_POKEDEX_GRAPHQL_URL=http://127.0.0.1:5232/graphql \
  EXPO_PUBLIC_POKEDEX_SPRITE_BASE_URL=http://127.0.0.1:5231/sprites/pokemon \
  npx expo start --port 8092
```

Run it on real Pokémon: point the GraphQL gateway at PokéAPI and leave the
sprite variable unset, so pictures come from PokeAPI's sprite repository:

```bash
POKEAPI_UPSTREAM_URL=https://pokeapi.co/api/v2/ PORT=5232 HOST=127.0.0.1 \
  node packages/pokedex-api/dist/main.js
EXPO_PUBLIC_POKEDEX_GRAPHQL_URL=http://127.0.0.1:5232/graphql npx expo start --port 8092
```

Pictures: Discover cards and the detail page show each creature's
official artwork, from PokeAPI's sprite repository by default
(`@pokedex/core` `artworkSources`, shared with the web app). The fixtures
mirror its paths and answer clients that cannot draw SVG (React Native)
with a generated PNG. When no picture loads, a letter tile in Forma colours
takes its place. Row pictures are decorative (the name is beside them);
the detail picture is labelled "Picture of <name>" for screen readers.
`8-images.yaml` checks the detail artwork is an image, not the letter tile
(simulator/emulator only: iOS simulator 3/3, Android emulator 3/3; with
the sprite host unreachable it fails, as it should).

Expo Go on Android caches pictures by URL. After the fixture artwork changes
(`pnpm --filter @monorepo/pokemon-app run fixtures:sprites`), start Metro once
with `EXPO_PUBLIC_POKEDEX_SPRITE_BASE_URL=http://localhost:5231/sprites/pokemon`
(a new cache key), or the emulator keeps showing the old pictures.

The Android emulator reaches the host at `10.0.2.2` by default; with
`adb reverse tcp:5232 tcp:5232` and `adb reverse tcp:8092 tcp:8092` the
same `127.0.0.1` URL works.

End-to-end flows (Maestro, against the dev build, see
[mobile/README.md](../mobile/README.md#dev-build-native-modules-and-expo-go);
the steps are shared in `mobile/maestro/steps/`). `OPEN_URL` opens the app on
Metro's bundle and `LINK` starts a deep link:

```bash
OPEN_URL='pokedex://expo-development-client/?url=http%3A%2F%2F127.0.0.1%3A8092&__expo_disable_onboarding=1&__expo_disable_auto_launch=1&__expo_disable_fab=1'
MAESTRO="maestro test -e OPEN_URL=$OPEN_URL -e LINK=pokedex://"
$MAESTRO mobile/maestro/ios/4-cleanup.yaml mobile/maestro/ios/1-discover.yaml mobile/maestro/ios/2-collect.yaml
xcrun simctl terminate booted dev.example.pokedex   # end the process (Android: adb shell am force-stop dev.example.pokedex)
$MAESTRO mobile/maestro/ios/2b-restart.yaml
# stop serve-fixtures.sh, end the process again, then:
$MAESTRO mobile/maestro/ios/3-offline.yaml
# start serve-fixtures.sh again (the app stays open), then:
$MAESTRO mobile/maestro/ios/3b-reconnect.yaml
# upgrade: restart Metro with "version": "1.0.1" in app.json, end the process, then:
$MAESTRO mobile/maestro/ios/5-upgrade.yaml
$MAESTRO mobile/maestro/ios/4-cleanup.yaml   # and set the version back
# with the API stopped, on its own (it clears the app's data):
$MAESTRO mobile/maestro/ios/12-offline-search.yaml
```

The flows were moved from Expo Go to the dev build on 2026-12-27 and have
**not been run since**: that machine had no Maestro. Every result below is from
before, in Expo Go. `12-offline-search` is new and has never been run.

Drops nearby (the map or plan, use my location, type a place, catch a drop,
refused second catch, catch in the collection) runs against the Rust drops service with a pinned clock.
The service remembers catches, so start it fresh for each run, and end
the app first: it can keep the last bundle across Maestro's `stopApp`, so a run
could otherwise test old code.

```bash
# terminal 1: drops-rs, pinned (ripplet drops within 40 m of 52.52, 13.405)
PORT=5222 DROPS_FIXED_NOW=1800000000 DROPS_SEED=e2e DROPS_DB=:memory: cargo run --release --manifest-path services/drops-rs/Cargo.toml
# terminal 2: fixtures + API with drops (pokedex-api reads DROPS_SERVICE_URL)
PORT=5203 BUILD_DIR=build-e2e-adapter node packages/pokedex/e2e/fixtures/server.js &
POKEAPI_UPSTREAM_URL=http://127.0.0.1:5203/api/v2/ DROPS_SERVICE_URL=http://127.0.0.1:5222 PORT=5204 HOST=127.0.0.1 node packages/pokedex-api/dist/main.js
# terminal 3
cd mobile && EXPO_PUBLIC_POKEDEX_GRAPHQL_URL=http://127.0.0.1:5204/graphql npx expo start --port 8092
# then
xcrun simctl terminate booted dev.example.pokedex   # Android: adb shell am force-stop dev.example.pokedex
$MAESTRO mobile/maestro/ios/6-nearby.yaml
```

Results (simulator/emulator only, not physical devices): iOS simulator
(iPhone 18 Pro, iOS 27.2) 3/3 and Android emulator (Medium_Phone) 3/3, each
run on a freshly fetched bundle. With the catch not saved to the collection
the flow fails at "Release Ripplet".

The flow taps "Show drops here" with the keyboard still up, as a person
would. That first failed on iOS: the tap only closed the keyboard. The
screen now keeps taps while the keyboard is open and closes the keyboard
when it loads drops, so the list is not hidden under it. After that fix:
iOS simulator 3/3, Android emulator 3/3 (each run on a freshly started,
pinned drops service: `DROPS_FIXED_NOW=1800000000 DROPS_SEED=e2e pnpm stack`).

Rerun on 2026-12-21, after the Android map key and the list fallback were
added: on the Android emulator (Expo Go 58.0.7) the flow failed 0/2 at
"Map data © OpenStreetMap contributors". The app showed its fallback note
("The map needs a Google Maps key in Android builds") instead of the map.
The earlier Android 3/3 above predates that change. `11-place-search`
passed 2/2 on the Android emulator the same day.

Cause, found on 2026-12-22 (a temporary log of `expo-constants` in
`DropsMap.tsx`, not committed): Expo Go 58.0.7 on Android reports
`Constants.executionEnvironment === "bare"` and `Constants.appOwnership ===
null`, not `"storeClient"`, so the old Expo Go check was false and the
fallback note was shown. `Constants.expoGoConfig` is present in Expo Go and
only there, so `isExpoGo` (`src/mapSupport.ts`) now also looks at it and at
`appOwnership`. Expo Go does still ship its own Google Maps key: with the
fallback bypassed, the map drew with the Google logo, the drop markers and no
authorization error, so the fallback stays right for dev and store builds
without a key and the flow's map assertion stays. The unit test for
`isExpoGo` failed before the change (4 failed, 7 passed) and passes after
(11 passed).

Reruns on 2026-12-22 with the fix (Android emulator, Expo Go 58.0.7): the map
and its attribution now show and the flow gets past "Map data © OpenStreetMap
contributors", but it does not yet pass: 0/3 complete runs. The first run
failed at "Longitude": the bare `scroll` after the Latitude field overshoots
on Android, where the keyboard covers the coordinates form without moving
it. The step file now centres the field with `scrollUntilVisible` and, on
Android only, closes the keyboard before tapping "Show drops here" (iOS keeps
the `scroll` and the tap with the keyboard up). With that the third run taps
"Show drops here" but "Around 52.5200, 13.4050" never appears, so the
coordinates were not applied; why is not found yet. So the Android result
for this flow is open, not 3/3. iOS simulator (iPhone 18 Pro, iOS 27.2) on
the same step file: 1/1 passed.

One more finding from the screenshots: the OpenStreetMap tile server answers
the Expo Go emulator's tile requests with its "Access blocked, app is not
following the tile usage policy" image (HTTP 403 text drawn as the tiles),
so on that run the map shows markers over a block notice rather than streets.
The assertion only checks the attribution text, which is drawn by the app, so
it does not catch this. Not investigated on iOS and not fixed here.

Fixed on 2026-12-25. Two causes, both on Android:

- **Tiles.** `react-native-maps` fetches Android tiles with a bare
  `URLConnection`, so the requests carry the platform's default User-Agent,
  which the OSM tile policy forbids and the app cannot change. Android now
  draws the app's own plan of the drops (no tiles) unless
  `EXPO_PUBLIC_MAP_TILE_URL` names another tile server (`chooseMap`,
  `src/mapSupport.ts`; see `mobile/README.md`). iOS still draws the OSM tiles
  (its requests name the app); a screenshot shows streets, not the block
  notice. The flow asserts the attribution on iOS and the plan, without the
  attribution, on Android. The unit tests for `chooseMap` and the plan failed
  first (11 failed, 11 passed) and pass after.
- **Coordinates.** Android draws edge to edge, so the keyboard covered the
  coordinates form and the page could not scroll it into view; and with
  `keyboardShouldPersistTaps="handled"` the first tap on "Show drops here"
  with a field focused was lost. The page now pads its content by the
  keyboard's height on Android (`src/useKeyboardInset.ts`) and keeps every
  tap (`"always"`; the buttons that submit text close the keyboard). The
  step file taps the button with the keyboard up on both platforms. With
  `"handled"` put back, the flow fails again at "Around 52.5200, 13.4050".

The flow also covers "Use my location": Maestro's `setLocation` sets the
emulator's or simulator's position to the fixtures' centre, the flow accepts
the permission prompt when it appears and waits for "Around your location".

Results on 2026-12-25 (simulator/emulator only, Expo Go, each run on a
freshly started pinned stack, `DROPS_FIXED_NOW=1800000000 DROPS_SEED=e2e pnpm
stack`): Android emulator (`pokedex_api37`, Expo Go 58.0.7) 3/3, iOS simulator
(iPhone 18 Pro, iOS 27.2) 3/3.

Ask (a question, the grounded answer and its sources, removing a part of
how it was understood, narrowing by a type, a catch from the results):

```bash
pnpm stack                                     # terminal 1
cd mobile && EXPO_PUBLIC_POKEDEX_GRAPHQL_URL=http://127.0.0.1:5204/graphql npx expo start --port 8092
xcrun simctl terminate booted dev.example.pokedex   # Android: adb shell am force-stop dev.example.pokedex
$MAESTRO mobile/maestro/ios/7-ask.yaml
```

Results (simulator/emulator only): iOS simulator 3/3, Android emulator 3/3.
With "Remove" made a no-op the flow fails at "12 matches".

"Upgrade" is a new JavaScript bundle (1.0.0 → 1.0.1, shown as "Version …"
under the collection) opening over the data 1.0.0 kept, in Expo Go; installing
a newer native binary over an older one was not tried.

Verified on the iOS simulator and the Android emulator only, not on physical
devices.
