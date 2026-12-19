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
import * as Location from "expo-location";
import { useRef, useState } from "react";
import {
  AccessibilityInfo,
  Keyboard,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { GRAPHQL_URL, titleCase } from "../src/api";
import { useStore } from "../src/store";

type Drop = NonNullable<DropsNearbyQuery["dropsNearby"]>["drops"][number];
type Place = { lat: number; lng: number };

const DEVICE_KEY = "pokedex-device";

/** This install's random token; only its hash reaches the server's store. */
async function deviceToken() {
  const saved = await AsyncStorage.getItem(DEVICE_KEY);
  if (isDeviceToken(saved)) return saved;
  const token = newDeviceToken();
  await AsyncStorage.setItem(DEVICE_KEY, token).catch(() => undefined);
  return token;
}

/**
 * Drops nearby: creatures that appear for 15 minutes around a place. The
 * location is read only while this screen is open, on request, and never
 * stored; a typed place works the same way.
 */
export default function Nearby() {
  const { saved, catchToggle } = useStore();
  const [place, setPlace] = useState<Place | null>(null);
  const [drops, setDrops] = useState<Drop[] | null>(null);
  // The service's clock (seconds) when the list was read: time left is
  // counted from it, not from this device's clock.
  const [now, setNow] = useState(0);
  const [status, setStatus] = useState("");
  const [typed, setTyped] = useState({ lat: "", lng: "" });
  const [typedError, setTypedError] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const latest = useRef(0);

  const tell = (text: string) => {
    setStatus(text);
    AccessibilityInfo.announceForAccessibility(text);
  };

  const load = async (at: Place) => {
    const ticket = ++latest.current;
    setPlace(at);
    setBusy(true);
    try {
      const { data, errors } = await graphqlRequest(
        GRAPHQL_URL,
        DROPS_NEARBY,
        at,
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

  const useMyLocation = async () => {
    const { status: granted } =
      await Location.requestForegroundPermissionsAsync();
    if (granted !== "granted") {
      tell("Location is off for this app. Type a place instead.");
      return;
    }
    const at = await Location.getCurrentPositionAsync({
      accuracy: Location.Accuracy.Balanced,
    });
    await load({ lat: at.coords.latitude, lng: at.coords.longitude });
  };

  const catchOne = async (drop: Drop) => {
    if (!place) return;
    setBusy(true);
    try {
      const { data } = await graphqlRequest(GRAPHQL_URL, CATCH_DROP, {
        dropId: drop.id,
        ...place,
        device: await deviceToken(),
      });
      const result = data?.catchDrop;
      if (!result) throw new Error("no answer");
      const species = result.species ?? "";
      const name = titleCase(species);
      if (result.caught && species) {
        if (!saved.collection.some((e) => e.name === species))
          catchToggle({ id: result.speciesId ?? undefined, name: species });
        tell(`You caught ${name}. It is in your collection.`);
      } else
        tell(
          REASON_TEXT[result.reason ?? ""] ?? "That did not work. Try again.",
        );
    } catch {
      tell("Drops nearby cannot be reached. Nothing was caught.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={styles.page}
      // One tap on a button while the keyboard is up must act, not only
      // close the keyboard.
      keyboardShouldPersistTaps="handled"
    >
      <FormaText variant="caption">
        Creatures drop around you every 15 minutes. Your location is used for
        this request only and is not stored.
      </FormaText>
      <Button onPress={() => void useMyLocation()} disabled={busy}>
        Use my location
      </Button>
      <Card>
        <FormaText variant="label">Or type a place</FormaText>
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
              // The results appear below the fields: show them, not the keyboard.
              Keyboard.dismiss();
              void load(at);
            }
          }}
        >
          Show drops here
        </Button>
      </Card>
      <FormaText accessibilityLiveRegion="polite" testID="nearby-status">
        {status}
      </FormaText>
      {drops && drops.length === 0 && (
        <EmptyState title="Nothing nearby right now" headingLevel={2} />
      )}
      {drops?.map((d) => {
        const name = titleCase(d.species);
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
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { padding: 16, gap: 12 },
  item: { gap: 6 },
});
