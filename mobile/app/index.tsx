import {
  Button,
  EmptyState,
  FormaText,
  Input,
  LoadingState,
} from "@forma/ui/native";
import { router } from "expo-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import { FlatList, Pressable, StyleSheet, View } from "react-native";
import { loadCatalog } from "../src/api";
import { CreatureImage } from "../src/CreatureImage";
import { findLocal } from "../src/find";
import { isCaught } from "../src/model";
import { useSettings } from "../src/settingsStore";
import { useStore } from "../src/store";

const ROW = 72;

/**
 * Discovery: every species in a virtualised list with search. The
 * catalogue is kept on the device, so it opens offline too.
 * Deep link: pokedex://
 */
export default function Discover() {
  const { saved, ready, update, catchToggle } = useStore();
  const { nameOf } = useSettings();
  const [query, setQuery] = useState("");
  const [state, setState] = useState<"loading" | "online" | "offline">(
    "loading",
  );

  const refresh = useCallback(async () => {
    setState("loading");
    try {
      const entries = await loadCatalog();
      update((s) => ({
        ...s,
        catalog: { savedAt: new Date().toISOString(), entries },
      }));
      setState("online");
    } catch {
      setState("offline");
    }
  }, [update]);

  useEffect(() => {
    if (ready) void refresh();
  }, [ready, refresh]);

  const entries = useMemo(
    () => findLocal(saved.catalog?.entries ?? [], query, nameOf),
    [saved.catalog, query, nameOf],
  );

  if (!ready || (state === "loading" && !saved.catalog))
    return <LoadingState label="Loading the Pokédex" />;

  return (
    <FlatList
      contentInsetAdjustmentBehavior="automatic"
      data={entries}
      keyExtractor={(e) => e.name}
      initialNumToRender={12}
      windowSize={5}
      getItemLayout={(_, index) => ({
        length: ROW,
        offset: ROW * index,
        index,
      })}
      contentContainerStyle={styles.page}
      ListHeaderComponent={
        <View style={styles.header}>
          <Button onPress={() => router.push("/ask")}>Ask the Pokédex</Button>
          <View style={styles.row}>
            <Button
              variant="secondary"
              size="sm"
              onPress={() => router.push("/collection")}
            >
              {`Collection (${saved.collection.length})`}
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onPress={() => router.push("/compare")}
            >
              {`Compare (${saved.compare.length})`}
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onPress={() => router.push("/nearby")}
            >
              Drops nearby
            </Button>
          </View>
          {state === "offline" && (
            <View accessibilityRole="alert" style={styles.offline}>
              <FormaText>
                {saved.catalog
                  ? `Offline: showing the list saved ${new Date(
                      saved.catalog.savedAt,
                    ).toLocaleString("en-GB", {
                      dateStyle: "medium",
                      timeStyle: "short",
                    })}.`
                  : "The Pokédex service cannot be reached."}
              </FormaText>
              {/* A button, not only pull-to-refresh: no gesture is the only way. */}
              <Button variant="secondary" size="sm" onPress={refresh}>
                Try again
              </Button>
            </View>
          )}
          <Input
            label="Search by name"
            type="search"
            value={query}
            onChangeText={setQuery}
          />
          <FormaText variant="caption" accessibilityLiveRegion="polite">
            {`${entries.length} of ${saved.catalog?.entries.length ?? 0} shown`}
          </FormaText>
        </View>
      }
      ListEmptyComponent={
        <EmptyState
          title="Nothing matches"
          description="Try another name."
          headingLevel={2}
        />
      }
      renderItem={({ item }) => {
        const caught = isCaught(saved, item.name);
        const name = nameOf(item);
        return (
          <View style={[styles.item, { height: ROW }]}>
            <CreatureImage
              id={item.id}
              name={item.name}
              size={48}
              variant="small"
            />
            <Pressable
              style={styles.link}
              accessibilityRole="button"
              accessibilityLabel={`${name}, number ${item.id}${
                caught ? ", caught" : ""
              }`}
              accessibilityHint="Opens the details"
              onPress={() => router.push(`/pokemon/${item.name}`)}
            >
              <FormaText variant="label">{name}</FormaText>
              <FormaText variant="caption">{`#${String(item.id).padStart(
                3,
                "0",
              )}${caught ? " · caught" : ""}`}</FormaText>
            </Pressable>
            <Button
              variant={caught ? "secondary" : "primary"}
              size="sm"
              onPress={() => catchToggle(item)}
            >
              {`${caught ? "Release" : "Catch"} ${name}`}
            </Button>
          </View>
        );
      }}
    />
  );
}

const styles = StyleSheet.create({
  page: { padding: 16 },
  header: { gap: 12, marginBottom: 8 },
  row: { flexDirection: "row", gap: 8, flexWrap: "wrap" },
  offline: { gap: 8 },
  item: { flexDirection: "row", alignItems: "center", gap: 8 },
  link: { flex: 1, justifyContent: "center", minHeight: 48 },
});
