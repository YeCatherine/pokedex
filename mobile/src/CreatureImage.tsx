import { FormaText, useFormaTheme } from "@forma/ui/native";
import { artworkSources, type ArtworkSize } from "@pokedex/core";
import { useState } from "react";
import { Image } from "expo-image";
import { StyleSheet, View } from "react-native";
import { SPRITE_BASE_URL, titleCase } from "./api";

type Status = "loading" | "image" | "placeholder";

type Props = {
  id: number;
  name: string;
  size: number;
  variant?: ArtworkSize;
  /**
   * List rows: the name is right beside it, so screen readers skip it.
   * Otherwise it is an image with a label (and the hook tests find by
   * testID: iOS exposes only accessible views to UI tests).
   */
  decorative?: boolean;
  /** No tile behind the picture: the caller already draws one (Discover cards). */
  plain?: boolean;
};

/**
 * A creature's picture: the sources from @pokedex/core in order, then a
 * letter tile in Forma colours when none loads (offline, or a sprite the
 * repository lacks). testID says which one is shown, for the Maestro flows.
 * Keyed by creature and size, so a recycled list row starts over.
 */
export function CreatureImage(props: Props) {
  return <Picture key={`${props.id}-${props.variant ?? "large"}`} {...props} />;
}

function Picture({
  id,
  name,
  size,
  variant = "large",
  decorative = variant === "small",
  plain = false,
}: Props) {
  const { theme } = useFormaTheme();
  const sources = artworkSources(id, SPRITE_BASE_URL, variant);
  const [index, setIndex] = useState(0);
  const [status, setStatus] = useState<Status>(
    sources.length ? "loading" : "placeholder",
  );

  const box = {
    width: size,
    height: size,
    borderRadius: Math.round(size / 6),
    backgroundColor: plain ? "transparent" : theme.color.surfaceRaised,
  };
  const label =
    status === "placeholder"
      ? `${titleCase(name)}, no picture available`
      : `Picture of ${titleCase(name)}`;
  return (
    <View
      testID={`artwork-${status}-${id}`}
      style={[styles.box, box]}
      {...(decorative
        ? {
            accessibilityElementsHidden: true,
            importantForAccessibility: "no-hide-descendants" as const,
          }
        : {
            accessible: true,
            accessibilityRole: "image" as const,
            accessibilityLabel: label,
          })}
    >
      {status === "placeholder" ? (
        <FormaText
          style={{
            fontSize: Math.round(size * 0.45),
            color: theme.color.accentText,
          }}
        >
          {name.charAt(0).toUpperCase()}
        </FormaText>
      ) : (
        <Image
          source={{ uri: sources[index] }}
          style={{ width: size, height: size }}
          contentFit="contain"
          // Memory and disk: artwork seen once shows offline and on fast scrolls.
          cachePolicy="memory-disk"
          transition={120}
          recyclingKey={`${id}-${index}`}
          accessibilityIgnoresInvertColors
          onLoad={() => setStatus("image")}
          onError={() => {
            if (index + 1 < sources.length) setIndex(index + 1);
            else setStatus("placeholder");
          }}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { alignItems: "center", justifyContent: "center", overflow: "hidden" },
});
