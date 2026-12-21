import {
  Button,
  Chip,
  EmptyState,
  FormaText,
  Input,
  LoadingState,
} from "@forma/ui/native";
import type { ExploreEntry, FacetSelection } from "@pokedex/core";
import { router } from "expo-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  FlatList,
  RefreshControl,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native";
import { loadCatalog } from "../src/api";
import { CARD_HEIGHT, CreatureCard } from "../src/CreatureCard";
import { useReduceMotion } from "../src/motion";
import {
  discoverSearch,
  facetLabel,
  selectedCount,
  toggleFacet,
} from "../src/discover";
import { FilterSheet } from "../src/FilterSheet";
import { gridColumns } from "../src/grid";
import { isCaught } from "../src/model";
import { useSettings } from "../src/settingsStore";
import { useStore } from "../src/store";
import { joinIndex, loadVisualIndex } from "../src/visualIndex";

/**
 * Discovery: every species in a virtualised grid of cards. One search
 * field: a name filters by name, a description ("fire dog", "gen 1 water")
 * is read into filters by the shared explore engine, and "Ask the Pokédex"
 * hands the words to Search. Filters (type, generation, colour, caught)
 * sit in a sheet. The catalogue is kept on the device, so it opens offline.
 * Deep link: pokedex://
 */
export default function Discover() {
  const reduceMotion = useReduceMotion();
  const { saved, ready, update, catchToggle } = useStore();
  const { nameOf } = useSettings();
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<FacetSelection>({});
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [index, setIndex] = useState<ExploreEntry[]>([]);
  const { width } = useWindowDimensions();
  const columns = gridColumns(width);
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

  // Types and looks for chips and filters; without them the grid still works.
  useEffect(() => {
    loadVisualIndex().then(setIndex, () => setIndex([]));
  }, []);

  const catalog = useMemo(
    () => joinIndex(saved.catalog?.entries ?? [], index),
    [saved.catalog, index],
  );
  const found = useMemo(
    () =>
      discoverSearch(catalog, query, selected, {
        nameOf,
        isCaptured: (name) => isCaught(saved, name),
      }),
    [catalog, query, selected, nameOf, saved],
  );
  const filters = selectedCount(selected);
  const asked = query.trim();

  if (!ready || (state === "loading" && !saved.catalog))
    return <LoadingState label="Loading the Pokédex" />;

  return (
    <>
      <FlatList
        // A new column count is a new layout: remount instead of reflowing rows.
        key={`grid-${columns}`}
        numColumns={columns}
        contentInsetAdjustmentBehavior="automatic"
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        data={found.results}
        keyExtractor={(e) => e.name}
        initialNumToRender={columns * 4}
        maxToRenderPerBatch={columns * 4}
        windowSize={7}
        getItemLayout={(_, i) => ({
          length: CARD_HEIGHT + 12,
          offset: (CARD_HEIGHT + 12) * i,
          index: i,
        })}
        refreshControl={
          <RefreshControl
            refreshing={state === "loading" && !!saved.catalog}
            onRefresh={refresh}
          />
        }
        contentContainerStyle={styles.page}
        ListHeaderComponent={
          <View style={styles.header}>
            <Input
              label="Search by name"
              type="search"
              placeholder='Name, or "fire dog", "gen 1 water"'
              value={query}
              onChangeText={setQuery}
            />
            <View style={styles.row}>
              <Button
                variant={filters ? "primary" : "secondary"}
                size="sm"
                onPress={() => setFiltersOpen(true)}
              >
                {filters ? `Filters (${filters})` : "Filters"}
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onPress={() =>
                  asked
                    ? router.push({
                        pathname: "/search",
                        params: { mode: "ask", q: asked },
                      })
                    : router.push("/ask")
                }
              >
                Ask the Pokédex
              </Button>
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
            {(found.interpreted.length > 0 || filters > 0) && (
              <View style={styles.row} accessibilityLabel="Active filters">
                {found.interpreted.map((i) => (
                  <Chip
                    key={`read-${i.kind}-${i.value}`}
                    label={`Read as: ${facetLabel(i.kind, i.value)}`}
                  />
                ))}
                {Object.entries(selected).flatMap(([facet, values]) =>
                  (values ?? []).map((value) => (
                    <Chip
                      key={`${facet}-${value}`}
                      label={facetLabel(facet as never, value)}
                      selected
                      onRemove={() =>
                        setSelected((s) =>
                          toggleFacet(s, facet as never, value),
                        )
                      }
                    />
                  )),
                )}
              </View>
            )}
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
            <FormaText variant="caption" accessibilityLiveRegion="polite">
              {`${found.results.length} of ${catalog.length} shown`}
            </FormaText>
          </View>
        }
        ListEmptyComponent={
          <View style={styles.empty}>
            <EmptyState
              title="Nothing matches"
              description={
                asked
                  ? "No name or description matches. The Pokédex can still answer it."
                  : "No species has every filter you chose."
              }
              headingLevel={2}
            />
            {asked ? (
              <Button
                onPress={() =>
                  router.push({
                    pathname: "/search",
                    params: { mode: "ask", q: asked },
                  })
                }
              >
                {`Ask the Pokédex about “${asked}”`}
              </Button>
            ) : (
              <Button variant="secondary" onPress={() => setSelected({})}>
                Clear filters
              </Button>
            )}
          </View>
        }
        renderItem={({ item, index: position }) => (
          <CreatureCard
            columns={columns}
            index={position}
            reduceMotion={reduceMotion}
            id={item.id}
            name={item.name}
            displayName={nameOf(item)}
            types={item.types}
            caught={isCaught(saved, item.name)}
            onOpen={() => router.push(`/pokemon/${item.name}`)}
            onToggle={() => catchToggle(item)}
          />
        )}
      />
      <FilterSheet
        open={filtersOpen}
        onOpenChange={setFiltersOpen}
        selected={selected}
        onChange={setSelected}
        counts={found.counts}
        values={found.values}
        shown={found.results.length}
      />
    </>
  );
}

const styles = StyleSheet.create({
  page: { padding: 10, paddingBottom: 32 },
  header: { gap: 12, marginBottom: 4, paddingHorizontal: 6 },
  row: { flexDirection: "row", gap: 8, flexWrap: "wrap" },
  offline: { gap: 8 },
  empty: { gap: 12, paddingHorizontal: 6 },
});
