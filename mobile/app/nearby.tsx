import {
  CATCH_DROP,
  distanceText,
  DROPS_NEARBY,
  graphqlRequest,
  isDeviceToken,
  newDeviceToken,
  parseLatLng,
  REASON_TEXT,
  timeLeftText,
  type DropsNearbyQuery,
} from "@pokedex/core";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { Button, Card, EmptyState, FormaText, Input } from "@forma/ui/native";
import * as Haptics from "expo-haptics";
import * as Location from "expo-location";
import { useEffect, useRef, useState } from "react";
import {
  AccessibilityInfo,
  Keyboard,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { GRAPHQL_URL } from "../src/api";
import { DropsMap } from "../src/DropsMap";
import {
  createPlaceSearch,
  DEFAULT_PLACE,
  NOMINATIM_URL,
  type NamedPlace,
} from "../src/geo";
import { useKeyboardInset } from "../src/useKeyboardInset";
import { useReduceMotion } from "../src/motion";
import { useSettings } from "../src/settingsStore";
import { useStore } from "../src/store";

type Drop = NonNullable<DropsNearbyQuery["dropsNearby"]>["drops"][number];

const DEVICE_KEY = "pokedex-device";

/** One place search for the app: its cache and rate gate outlive the screen. */
const places = createPlaceSearch({
  fetchFn: fetch as unknown as Parameters<
    typeof createPlaceSearch
  >[0]["fetchFn"],
  baseUrl: process.env.EXPO_PUBLIC_NOMINATIM_URL ?? NOMINATIM_URL,
});

/** Drop coordinates when the API sends them (older APIs do not). */
const coordsOf = (d: Drop) => {
  const { lat, lng } = d as Drop & {
    lat?: number | null;
    lng?: number | null;
  };
  return { lat, lng };
};

/** This install's random token; only its hash reaches the server's store. */
async function deviceToken() {
  const saved = await AsyncStorage.getItem(DEVICE_KEY);
  if (isDeviceToken(saved)) return saved;
  const token = newDeviceToken();
  await AsyncStorage.setItem(DEVICE_KEY, token).catch(() => undefined);
  return token;
}

/**
 * Drops nearby: creatures that appear for 15 minutes around a place. It
 * opens on a default place, so nothing asks for permission until "Use my
 * location" is pressed; the location is then read once and never stored.
 * A place can be searched by name (OpenStreetMap's Nominatim) or typed as
 * coordinates. The OpenStreetMap map pictures the list; the list is the
 * accessible primary view.
 */
export default function Nearby() {
  const { saved, catchToggle } = useStore();
  const { settings, nameOf } = useSettings();
  const reduceMotion = useReduceMotion();
  const keyboardInset = useKeyboardInset();
  const [place, setPlace] = useState<NamedPlace>(DEFAULT_PLACE);
  const [drops, setDrops] = useState<Drop[] | null>(null);
  // The service's clock (seconds) when the list was read: time left is
  // counted from it, not from this device's clock.
  const [now, setNow] = useState(0);
  const [status, setStatus] = useState("");
  const [typed, setTyped] = useState({ lat: "", lng: "" });
  const [typedError, setTypedError] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const latest = useRef(0);
  const [placeQuery, setPlaceQuery] = useState("");
  const [placeResults, setPlaceResults] = useState<NamedPlace[] | null>(null);
  const [placeError, setPlaceError] = useState<string | undefined>();
  const [searching, setSearching] = useState(false);
  const placeAbort = useRef<AbortController | null>(null);

  const tell = (text: string) => {
    setStatus(text);
    AccessibilityInfo.announceForAccessibility(text);
  };

  const load = async (at: NamedPlace) => {
    const ticket = ++latest.current;
    setPlace(at);
    setBusy(true);
    try {
      const { data, errors } = await graphqlRequest(
        GRAPHQL_URL,
        DROPS_NEARBY,
        { lat: at.lat, lng: at.lng },
      );
      if (ticket !== latest.current) return;
      if (!data?.dropsNearby) throw new Error(errors[0]?.message ?? "No drops");
      setDrops(data.dropsNearby.drops);
      setNow(data.dropsNearby.now);
      tell(`${data.dropsNearby.drops.length} creatures nearby.`);
    } catch {
      if (ticket === latest.current)
        tell("Drops nearby cannot be reached. Try again.");
    } finally {
      if (ticket === latest.current) setBusy(false);
    }
  };

  // The default place, straight away: no permission prompt on opening.
  useEffect(() => {
    void load(DEFAULT_PLACE);
    return () => placeAbort.current?.abort();
    // Once, on opening.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const locateMe = async () => {
    const { status: granted } =
      await Location.requestForegroundPermissionsAsync();
    if (granted !== "granted") {
      tell("Location is off for this app. Search for a place instead.");
      return;
    }
    const at = await Location.getCurrentPositionAsync({
      accuracy: Location.Accuracy.Balanced,
    });
    await load({
      lat: at.coords.latitude,
      lng: at.coords.longitude,
      label: "your location",
    });
  };

  /**
   * Nominatim on request only: its usage policy forbids search-as-you-type.
   * The client waits a second between requests and remembers answers.
   */
  const findPlace = async () => {
    const q = placeQuery.trim();
    if (q.length < 3) {
      setPlaceError("Type at least 3 letters of a place.");
      return;
    }
    Keyboard.dismiss();
    placeAbort.current?.abort();
    const controller = new AbortController();
    placeAbort.current = controller;
    setPlaceError(undefined);
    setSearching(true);
    try {
      const found = await places.search(
        q,
        settings.language,
        controller.signal,
      );
      if (controller.signal.aborted) return;
      setPlaceResults(found);
      tell(
        found.length === 0
          ? `No place called ${q}.`
          : found.length === 1
            ? "1 place found."
            : `${found.length} places found.`,
      );
    } catch {
      if (controller.signal.aborted) return;
      setPlaceResults(null);
      setPlaceError(
        "Place search cannot be reached. Try again, or enter coordinates below.",
      );
    } finally {
      if (!controller.signal.aborted) setSearching(false);
    }
  };

  const catchOne = async (drop: Drop) => {
    setBusy(true);
    try {
      const { data } = await graphqlRequest(GRAPHQL_URL, CATCH_DROP, {
        dropId: drop.id,
        lat: place.lat,
        lng: place.lng,
        device: await deviceToken(),
      });
      const result = data?.catchDrop;
      if (!result) throw new Error("no answer");
      const species = result.species ?? "";
      const name = nameOf({ id: result.speciesId, name: species });
      if (result.caught && species) {
        if (!saved.collection.some((e) => e.name === species))
          catchToggle({ id: result.speciesId ?? undefined, name: species });
        // Haptics only for the outcome of a catch: the moment that matters.
        void Haptics.notificationAsync(
          Haptics.NotificationFeedbackType.Success,
        ).catch(() => undefined);
        tell(`You caught ${name}. It is in your collection.`);
      } else {
        void Haptics.notificationAsync(
          Haptics.NotificationFeedbackType.Warning,
        ).catch(() => undefined);
        tell(
          REASON_TEXT[result.reason ?? ""] ?? "That did not work. Try again.",
        );
      }
    } catch {
      tell("Drops nearby cannot be reached. Nothing was caught.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={[
        styles.page,
        keyboardInset > 0 && { paddingBottom: 16 + keyboardInset },
      ]}
      // One tap on a button while the keyboard is up must act, not only
      // close the keyboard. "handled" is not enough on Android, where the
      // first tap on "Show drops here" was lost to the focused field; the
      // buttons that submit text close the keyboard themselves.
      keyboardShouldPersistTaps="always"
      // The coordinates are last on the page: scroll them above the keyboard
      // (iOS here; Android pads the content by the keyboard's height).
      automaticallyAdjustKeyboardInsets
    >
      <FormaText variant="caption">
        Creatures drop around you every 15 minutes. Your location is used for
        this request only and is not stored.
      </FormaText>
      <FormaText variant="label" accessibilityRole="header">
        {`Around ${place.label}`}
      </FormaText>
      <DropsMap
        place={place}
        label={place.label}
        reduceMotion={reduceMotion}
        drops={(drops ?? []).map((d) => ({
          id: d.id,
          label: nameOf({ id: d.speciesId, name: d.species }),
          inRange: d.inRange,
          ...coordsOf(d),
        }))}
      />
      <Button onPress={() => void locateMe()} disabled={busy}>
        Use my location
      </Button>
      <Card>
        <View style={styles.group}>
          <Input
            label="Search for a place"
            type="search"
            value={placeQuery}
            onChangeText={setPlaceQuery}
            returnKeyType="search"
            onSubmitEditing={() => void findPlace()}
            error={placeError}
            hint="A street, a park or a town, from OpenStreetMap."
          />
          <Button
            variant="secondary"
            loading={searching}
            disabled={busy}
            onPress={() => void findPlace()}
          >
            Find place
          </Button>
          {placeResults?.length === 0 && (
            <FormaText variant="caption">No place by that name.</FormaText>
          )}
          {placeResults?.map((p) => (
            <Pressable
              key={`${p.lat},${p.lng}`}
              accessibilityRole="button"
              accessibilityLabel={`Show drops at ${p.label}`}
              onPress={() => {
                setPlaceResults(null);
                void load(p);
              }}
              style={styles.place}
            >
              <FormaText variant="label" numberOfLines={2}>
                {p.label}
              </FormaText>
            </Pressable>
          ))}
        </View>
      </Card>
      <FormaText accessibilityLiveRegion="polite" testID="nearby-status">
        {status}
      </FormaText>
      {drops && drops.length === 0 && (
        <EmptyState title="Nothing nearby right now" headingLevel={2} />
      )}
      {drops?.map((d) => {
        const name = nameOf({ id: d.speciesId, name: d.species });
        const left = d.expiresAt - now;
        return (
          <Card key={d.id}>
            <View style={styles.item}>
              <FormaText variant="label">{name}</FormaText>
              <FormaText variant="caption">
                {`${distanceText(d.distanceM)} ${d.direction} · ${timeLeftText(left)}`}
              </FormaText>
              {d.inRange ? (
                <Button
                  size="sm"
                  disabled={busy}
                  onPress={() => void catchOne(d)}
                >
                  {`Catch ${name}`}
                </Button>
              ) : (
                <FormaText variant="caption">
                  Get within 40 m to catch it.
                </FormaText>
              )}
            </View>
          </Card>
        );
      })}
      <Card>
        <View style={styles.group}>
          <FormaText variant="label" accessibilityRole="header">
            Or enter coordinates
          </FormaText>
          <Input
            label="Latitude"
            value={typed.lat}
            onChangeText={(lat) => setTyped((t) => ({ ...t, lat }))}
            keyboardType="numbers-and-punctuation"
          />
          <Input
            label="Longitude"
            value={typed.lng}
            onChangeText={(lng) => setTyped((t) => ({ ...t, lng }))}
            keyboardType="numbers-and-punctuation"
            error={typedError}
          />
          <Button
            variant="secondary"
            disabled={busy}
            onPress={() => {
              const at = parseLatLng(typed.lat, typed.lng);
              setTypedError(
                at
                  ? undefined
                  : "Enter a latitude from -90 to 90 and a longitude from -180 to 180.",
              );
              if (at) {
                Keyboard.dismiss();
                void load({
                  ...at,
                  label: `${at.lat.toFixed(4)}, ${at.lng.toFixed(4)}`,
                });
              }
            }}
          >
            Show drops here
          </Button>
        </View>
      </Card>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { padding: 16, gap: 12 },
  group: { gap: 8 },
  item: { gap: 6 },
  place: { minHeight: 44, justifyContent: "center", paddingVertical: 6 },
});
