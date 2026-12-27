import { Button, EmptyState, ErrorState, FormaText, LoadingState } from "@forma/ui/native";
import { Image } from "expo-image";
import * as ImagePicker from "expo-image-picker";
import { router } from "expo-router";
import { useRef, useState } from "react";
import { AccessibilityInfo, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { CardOcr } from "../modules/card-ocr";
import { readCard, type CardRead, type CardSpecies } from "../src/cardReader";
import { CreatureImage } from "../src/CreatureImage";
import { useSettings } from "../src/settingsStore";

type State =
  | { status: "idle" }
  | { status: "reading"; uri: string }
  | { status: "done"; uri: string; read: CardRead }
  | { status: "error"; message: string };

const NO_CAMERA = "The app may not use the camera. Allow it in the system settings, or choose a photo.";
const CAMERA_FAILED = "The camera could not be opened. Choose a photo instead.";
const LIBRARY_FAILED = "The photo library could not be opened. Try again.";
const NOT_READ = "That photo could not be read. Try another one.";

/**
 * Camera: "Read my card". A photo of a trading card, taken now or chosen from
 * the library, is read on this phone and opens the creature it names. When
 * the name is not clear, it asks. The photo is not kept or sent.
 * Deep link: pokedex://camera?mode=card (the only mode on the phone; the web
 * app also has mode=who).
 */
export default function Camera() {
  const { settings } = useSettings();
  const [state, setState] = useState<State>({ status: "idle" });
  const latest = useRef(0);

  if (!CardOcr)
    return (
      <EmptyState
        title="Cards cannot be read here"
        description="Reading a card needs the iPhone app. Search finds a creature by its name."
        headingLevel={1}
      />
    );
  const ocr = CardOcr;

  const fail = (message: string) => {
    setState({ status: "error", message });
    AccessibilityInfo.announceForAccessibility(message);
  };

  const read = async (pick: () => Promise<ImagePicker.ImagePickerResult>, notOpened: string) => {
    const run = ++latest.current;
    const picked = await pick().catch(() => null);
    if (run !== latest.current) return;
    if (!picked) return fail(notOpened);
    const uri = picked.assets?.[0]?.uri;
    if (!uri) return; // closed without a photo
    setState({ status: "reading", uri });
    try {
      const result = await readCard(ocr, uri, settings.language);
      if (run !== latest.current) return;
      setState({ status: "done", uri, read: result });
      if (result.status === "match") router.push(`/pokemon/${result.species.page}`);
      else AccessibilityInfo.announceForAccessibility(result.status === "unsure" ? UNSURE : NONE);
    } catch {
      if (run === latest.current) fail(NOT_READ);
    }
  };

  const takePhoto = async () => {
    const permission = await ImagePicker.requestCameraPermissionsAsync();
    if (!permission.granted) return fail(NO_CAMERA);
    await read(() => ImagePicker.launchCameraAsync({ mediaTypes: "images", quality: 1 }), CAMERA_FAILED);
  };
  const choosePhoto = () =>
    read(
      () => ImagePicker.launchImageLibraryAsync({ mediaTypes: "images", quality: 1 }),
      LIBRARY_FAILED,
    );

  return (
    <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={styles.page}>
      <FormaText variant="heading" accessibilityRole="header">
        Read my card
      </FormaText>
      <FormaText>
        Take a straight photo of a trading card with its name in view. It is read on this phone and
        not sent anywhere.
      </FormaText>
      <View style={styles.actions}>
        <Button onPress={() => void takePhoto()}>Take a photo</Button>
        <Button variant="secondary" onPress={() => void choosePhoto()}>
          Choose a photo
        </Button>
      </View>
      {state.status === "error" && <ErrorState title="No card read" description={state.message} />}
      {(state.status === "reading" || state.status === "done") && (
        <Image
          source={{ uri: state.uri }}
          style={styles.photo}
          contentFit="contain"
          accessible
          accessibilityLabel="Your photo"
        />
      )}
      {state.status === "reading" && <LoadingState label="Reading the card" />}
      {state.status === "done" && <Result read={state.read} />}
    </ScrollView>
  );
}

const UNSURE = "Not sure. Is it one of these?";
const NONE = "No creature name found.";

function Result({ read }: { read: CardRead }) {
  if (read.status === "none")
    return (
      <EmptyState
        title={NONE}
        description="Try a sharper, straight photo with the whole top of the card in view."
        headingLevel={2}
      />
    );
  const matches = read.status === "match" ? [read.species] : read.candidates;
  return (
    <View style={styles.group}>
      <FormaText variant="label" accessibilityRole="header">
        {read.status === "match" ? `This card shows ${read.species.name}.` : UNSURE}
      </FormaText>
      {matches.map((species) => (
        <SpeciesRow key={species.id} species={species} />
      ))}
    </View>
  );
}

function SpeciesRow({ species }: { species: CardSpecies }) {
  const number = `#${String(species.id).padStart(3, "0")}`;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${species.name}, ${number}`}
      accessibilityHint="Opens the details"
      onPress={() => router.push(`/pokemon/${species.page}`)}
      style={styles.row}
    >
      <CreatureImage id={species.id} name={species.page} size={44} variant="small" />
      <View style={styles.rowText}>
        <FormaText variant="label">{species.name}</FormaText>
        <FormaText variant="caption">{number}</FormaText>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  page: { padding: 16, gap: 16 },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  photo: { width: "100%", height: 280 },
  group: { gap: 8 },
  row: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 56, paddingVertical: 4 },
  rowText: { flex: 1, gap: 2 },
});
