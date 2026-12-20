import { StyleSheet, View } from "react-native";

/**
 * Two header glyphs drawn with views, so they follow the theme colour and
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

const styles = StyleSheet.create({
  handle: {
    position: "absolute",
    height: 2,
    borderRadius: 1,
    transform: [{ rotate: "45deg" }],
  },
  more: { alignItems: "center", justifyContent: "space-evenly" },
});
