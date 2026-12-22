import { FormaText, useFormaTheme } from "@forma/ui/native";
import Constants from "expo-constants";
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
import { ANDROID_MAP_KEY_NOTE, isExpoGo, showsNativeMap } from "./mapSupport";

export type MapDrop = {
  id: string;
  label: string;
  lat?: number | null;
  lng?: number | null;
};

/**
 * OpenStreetMap around the current place, with the drops that carry
 * coordinates. The map is a picture of the list below it, which stays the
 * accessible primary view: screen readers skip the map and read the list;
 * the attribution stays a reachable link. Tiles replace the platform's own
 * map (Apple's on iOS, Google's on Android). Android still draws them with
 * the Google Maps SDK, so a dev or store build needs a key (app.config.ts);
 * without one this shows a short note instead and the list carries on.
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

  if (!MAP_AVAILABLE) {
    return (
      <View
        testID="drops-map-unavailable"
        style={[styles.note, { borderColor: theme.color.border }]}
      >
        <FormaText variant="caption">{ANDROID_MAP_KEY_NOTE}</FormaText>
      </View>
    );
  }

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

/** Fixed for the life of the build, so decided once. */
const MAP_AVAILABLE = showsNativeMap({
  os: Platform.OS,
  googleMapsKey: Constants.expoConfig?.extra?.googleMapsAndroid === true,
  inExpoGo: isExpoGo({
    executionEnvironment: Constants.executionEnvironment,
    appOwnership: Constants.appOwnership,
    expoGoConfig: Constants.expoGoConfig,
  }),
});

const styles = StyleSheet.create({
  note: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 12,
  },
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
