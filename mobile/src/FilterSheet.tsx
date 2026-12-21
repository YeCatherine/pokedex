import { Button, Chip, Dialog, FormaText } from "@forma/ui/native";
import type { FacetId, FacetSelection } from "@pokedex/core";
import { ScrollView, StyleSheet, View } from "react-native";
import {
  DISCOVER_FACETS,
  FACET_TITLES,
  facetLabel,
  selectedCount,
  toggleFacet,
} from "./discover";

/**
 * Discover's filters in a bottom sheet: type, generation, colour and the
 * collection, each value with how many species it would show. Choices
 * apply at once (the grid behind updates); "Show n" only closes.
 */
export function FilterSheet({
  open,
  onOpenChange,
  selected,
  onChange,
  counts,
  values,
  shown,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  selected: FacetSelection;
  onChange: (next: FacetSelection) => void;
  counts: Record<FacetId, Record<string, number>>;
  values: Partial<Record<FacetId, string[]>>;
  shown: number;
}) {
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      variant="sheet"
      title="Filters"
      description="Narrow the Pokédex; numbers say how many each choice shows."
    >
      <ScrollView style={styles.scroll} contentContainerStyle={styles.body}>
        {DISCOVER_FACETS.map((facet) => {
          const options = (values[facet] ?? []).filter(
            (v) =>
              (counts[facet]?.[v] ?? 0) > 0 || selected[facet]?.includes(v),
          );
          if (options.length === 0) return null;
          return (
            <View key={facet} style={styles.group} accessibilityRole="none">
              <FormaText variant="label" accessibilityRole="header">
                {FACET_TITLES[facet]}
              </FormaText>
              <View style={styles.chips}>
                {options.map((value) => (
                  <Chip
                    key={value}
                    label={`${facetLabel(facet, value)} ${counts[facet]?.[value] ?? 0}`}
                    selected={selected[facet]?.includes(value) ?? false}
                    onPress={() =>
                      onChange(toggleFacet(selected, facet, value))
                    }
                  />
                ))}
              </View>
            </View>
          );
        })}
      </ScrollView>
      <View style={styles.footer}>
        <Button
          variant="secondary"
          size="sm"
          disabled={selectedCount(selected) === 0}
          onPress={() => onChange({})}
        >
          Clear all
        </Button>
        <Button size="sm" onPress={() => onOpenChange(false)}>
          {`Show ${shown}`}
        </Button>
      </View>
    </Dialog>
  );
}

const styles = StyleSheet.create({
  scroll: { maxHeight: 440 },
  body: { gap: 16, paddingBottom: 8 },
  group: { gap: 8 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  footer: {
    flexDirection: "row",
    justifyContent: "space-between",
    gap: 8,
    paddingTop: 12,
  },
});
