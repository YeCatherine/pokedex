# Native app (`mobile/`, Expo)

An Expo (SDK 58, Expo Router) app for iOS and Android, kept outside the pnpm
workspace so its React Native dependencies never touch the web app's. It
reuses the web app's typed GraphQL queries and client, the collection
normaliser, the comparison model, the explore engine and the stream reducers
through `@pokedex/core` (Metro watches those folders), and the Forma native
components from `vendor/forma-ui-0.2.0.tgz`, the same release the web app
uses.

- **Search:** one screen (header search icon) with Find (on-device ranking
  with `@pokedex/core`, merged with the search service's matches), Ask (the
  streamed answer, with Stop), Describe and Agent (plan, steps and the cited
  answer). Deep links `search?mode=&q=` work also while Search is open.
- **Discover:** a virtualised list of every species with search; each row
  opens the creature and has its own Catch/Release button.
- **Details:** types, size, abilities and base stats; add to or remove from
  the comparison (a fourth is refused with a message, not dropped).
- **Collection and comparison** are kept on the device (AsyncStorage) and
  survive the app being closed. A caught creature's details are saved too,
  so the collection, its pages and the comparison open with no connection.
- **Settings** (header ⋮): language (8) and theme, persisted on the device.
- **Reduced motion:** with the system setting on, screens appear without
  sliding.
- Deep links: `pokedex://pokemon/<name>`, `pokedex://collection`,
  `pokedex://compare` (in Expo Go: `exp://<host>:<port>/--/pokemon/<name>`).

Run it against the offline fixtures (no PokeAPI):

```bash
pnpm --filter @monorepo/pokedex-api run build            # once
bash mobile/scripts/serve-fixtures.sh       # fixtures :5231, GraphQL :5232
cd mobile && npm ci && npm test             # unit tests (vitest)
EXPO_PUBLIC_POKEDEX_GRAPHQL_URL=http://127.0.0.1:5232/graphql \
  EXPO_PUBLIC_POKEDEX_SPRITE_BASE_URL=http://127.0.0.1:5231/sprites/pokemon \
  npx expo start --port 8092
```

Pictures: list rows show each creature's 96 px sprite, the detail page its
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

End-to-end flows (Maestro, Expo Go; `ios/` and `android/` differ only in
the app id, the steps are shared in `mobile/maestro/steps/`):

```bash
F="maestro test -e APP_URL=exp://127.0.0.1:8092"
$F mobile/maestro/ios/4-cleanup.yaml mobile/maestro/ios/1-discover.yaml mobile/maestro/ios/2-collect.yaml
xcrun simctl terminate booted host.exp.Exponent   # end the process (Android: adb shell am force-stop host.exp.exponent)
$F mobile/maestro/ios/2b-restart.yaml
# stop serve-fixtures.sh, end the process again, then:
$F mobile/maestro/ios/3-offline.yaml
# start serve-fixtures.sh again (the app stays open), then:
$F mobile/maestro/ios/3b-reconnect.yaml
# upgrade: restart Metro with "version": "1.0.1" in app.json, end the process, then:
$F mobile/maestro/ios/5-upgrade.yaml
$F mobile/maestro/ios/4-cleanup.yaml   # and set the version back
```

Drops nearby (type a place, catch a drop, refused second catch, catch in
the collection) runs against the Rust drops service with a pinned clock.
The service remembers catches, so start it fresh for each run, and end
Expo Go first: it keeps the last bundle across Maestro's `stopApp`, so a run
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
xcrun simctl terminate booted host.exp.Exponent   # Android: adb shell am force-stop host.exp.exponent
maestro test -e APP_URL=exp://127.0.0.1:8092 mobile/maestro/ios/6-nearby.yaml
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

Ask (a question, the grounded answer and its sources, removing a part of
how it was understood, narrowing by a type, a catch from the results):

```bash
pnpm stack                                     # terminal 1
cd mobile && EXPO_PUBLIC_POKEDEX_GRAPHQL_URL=http://127.0.0.1:5204/graphql npx expo start --port 8092
xcrun simctl terminate booted host.exp.Exponent   # Android: adb shell am force-stop host.exp.exponent
maestro test -e APP_URL=exp://127.0.0.1:8092 mobile/maestro/ios/7-ask.yaml
```

Results (simulator/emulator only): iOS simulator 3/3, Android emulator 3/3.
With "Remove" made a no-op the flow fails at "12 matches".

"Upgrade" is a new JavaScript bundle (1.0.0 → 1.0.1, shown as "Version …"
under the collection) opening over the data 1.0.0 kept, in Expo Go; installing
a newer native binary over an older one was not tried.

Verified on the iOS simulator and the Android emulator only, not on physical
devices.
