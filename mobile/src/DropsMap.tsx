import { FormaText, useFormaTheme } from "@forma/ui/native";
import { useEffect, useRef } from "react";
import { Linking, Platform, Pressable, StyleSheet, View } from "react-native";
import MapView, { Marker, UrlTile } from "react-native-maps";
import {
  OSM_ATTRIBUTION,
  OSM_COPYRIGHT_URL,
  OSM_TILE_URL,
  regionFor,
  type Place,
} from "./geo";

export type MapDrop = { id: string; label: string; lat?: number | null; lng?: number | null };

/**
 * OpenStreetMap around the current place, with the drops that carry
 * coordinates. The map is a picture of the list below it, which stays the
 * accessible primary view: screen readers skip the map and read the list;
 * the attribution stays a reachable link. Tiles replace the platform's own
 * map (Apple's on iOS, Google's on Android), so no key is needed.
 */
export function DropsMap({
  place,
  label,
  drops,
  reduceMotion,
}: {
  place: Place;
  label: string;
  drops: MapDrop[];
  reduceMotion: boolean;
}) {
  const { theme, mode } = useFormaTheme();
  const map = useRef<MapView>(null);

  useEffect(() => {
    map.current?.animateToRegion(regionFor(place), reduceMotion ? 0 : 400);
  }, [place, reduceMotion]);

  return (
    <View style={[styles.frame, { borderColor: theme.color.border }]}>
      <View
        style={StyleSheet.absoluteFill}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        <MapView
          ref={map}
          testID="drops-map"
          style={StyleSheet.absoluteFill}
          initialRegion={regionFor(place)}
          mapType={Platform.OS === "android" ? "none" : "standard"}
          userInterfaceStyle={mode}
          // Only OpenStreetMap's own content: no platform points of interest
          // or buildings drawn over the tiles.
          showsPointsOfInterests={false}
          showsBuildings={false}
          showsIndoors={false}
          rotateEnabled={false}
          pitchEnabled={false}
          toolbarEnabled={false}
        >
          <UrlTile
            urlTemplate={OSM_TILE_URL}
            maximumZ={19}
            shouldReplaceMapContent
            tileCacheMaxAge={7 * 24 * 3600}
          />
          <Marker
            coordinate={{ latitude: place.lat, longitude: place.lng }}
            title={label}
            pinColor={theme.color.accent}
          />
          {drops.map((d) =>
            d.lat != null && d.lng != null ? (
              <Marker
                key={d.id}
                coordinate={{ latitude: d.lat, longitude: d.lng }}
                title={d.label}
                pinColor={theme.color.info}
              />
            ) : null,
          )}
        </MapView>
      </View>
      <Pressable
        accessibilityRole="link"
        accessibilityLabel={`Map data ${OSM_ATTRIBUTION}`}
        accessibilityHint="Opens the OpenStreetMap copyright page"
        onPress={() => void Linking.openURL(OSM_COPYRIGHT_URL)}
        style={[styles.attribution, { backgroundColor: theme.color.surface }]}
        hitSlop={8}
      >
        <FormaText variant="caption">{OSM_ATTRIBUTION}</FormaText>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  frame: {
    height: 220,
    borderRadius: 16,
    borderWidth: 1,
    overflow: "hidden",
  },
  attribution: {
    position: "absolute",
    right: 0,
    bottom: 0,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderTopLeftRadius: 8,
    opacity: 0.92,
  },
});
