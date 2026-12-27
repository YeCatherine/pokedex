import { StyleSheet, View } from "react-native";

/**
 * Header glyphs drawn with views, so they follow the theme colour and
 * need no icon font. Decorative: the buttons that hold them carry the name.
 */
export function SearchIcon({ color, size = 20 }: { color: string; size?: number }) {
  const ring = size * 0.68;
  return (
    <View style={{ width: size, height: size }} importantForAccessibility="no">
      <View
        style={{
          width: ring,
          height: ring,
          borderRadius: ring / 2,
          borderWidth: 2,
          borderColor: color,
        }}
      />
      <View
        style={[
          styles.handle,
          {
            backgroundColor: color,
            width: size * 0.38,
            left: ring * 0.78,
            top: ring * 0.92,
          },
        ]}
      />
    </View>
  );
}

export function CameraIcon({ color, size = 20 }: { color: string; size?: number }) {
  const lens = size * 0.36;
  return (
    <View style={{ width: size, height: size }} importantForAccessibility="no">
      <View
        style={{
          position: "absolute",
          top: size * 0.08,
          left: size * 0.32,
          width: size * 0.36,
          height: size * 0.14,
          borderTopLeftRadius: 2,
          borderTopRightRadius: 2,
          backgroundColor: color,
        }}
      />
      <View
        style={{
          position: "absolute",
          top: size * 0.2,
          width: size,
          height: size * 0.68,
          borderWidth: 2,
          borderRadius: 4,
          borderColor: color,
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <View
          style={{ width: lens, height: lens, borderRadius: lens / 2, borderWidth: 2, borderColor: color }}
        />
      </View>
    </View>
  );
}

export function MoreIcon({ color, size = 20 }: { color: string; size?: number }) {
  const dot = Math.max(3, size * 0.18);
  return (
    <View
      style={[styles.more, { width: size, height: size }]}
      importantForAccessibility="no"
    >
      {[0, 1, 2].map((i) => (
        <View
          key={i}
          style={{ width: dot, height: dot, borderRadius: dot / 2, backgroundColor: color }}
        />
      ))}
    </View>
  );
}

/**
 * A ball outline that fills when the creature is caught: the catch toggle on
 * each Discover card. Decorative; the button holding it says Catch / Release.
 */
export function BallIcon({
  color,
  fill,
  caught,
  size = 22,
}: {
  color: string;
  fill: string;
  caught: boolean;
  size?: number;
}) {
  const band = 2;
  const dot = size * 0.34;
  return (
    <View
      importantForAccessibility="no"
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        borderWidth: 2,
        borderColor: color,
        overflow: "hidden",
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      {caught && (
        <View
          style={[styles.top, { height: size / 2 - band, backgroundColor: fill }]}
        />
      )}
      <View style={[styles.band, { height: band, backgroundColor: color }]} />
      <View
        style={{
          width: dot,
          height: dot,
          borderRadius: dot / 2,
          borderWidth: 2,
          borderColor: color,
          backgroundColor: caught ? fill : "transparent",
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  top: { position: "absolute", top: 0, left: 0, right: 0 },
  band: { position: "absolute", left: 0, right: 0 },
  handle: {
    position: "absolute",
    height: 2,
    borderRadius: 1,
    transform: [{ rotate: "45deg" }],
  },
  more: { alignItems: "center", justifyContent: "space-evenly" },
});
