import { Dialog, FormaText, useFormaTheme } from "@forma/ui/native";
import { AccessibilityInfo, Pressable, StyleSheet, View } from "react-native";
import { LANGUAGES, THEMES } from "./settings";
import { useSettings } from "./settingsStore";

/**
 * The ⋮ menu: language and theme, kept on the device. A radio group each,
 * so a screen reader says "selected" and the choice applies at once.
 */
export function SettingsSheet({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { settings, setLanguage, setTheme } = useSettings();
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      variant="sheet"
      title="Settings"
      description="Saved on this device."
    >
      <View style={styles.group}>
        <RadioGroup
          label="Language"
          hint="Creature names are shown in this language."
          options={LANGUAGES.map((l) => ({ value: l.code, label: l.label }))}
          value={settings.language}
          onChange={(code) => {
            const choice = LANGUAGES.find((l) => l.code === code);
            if (!choice) return;
            setLanguage(choice.code);
            AccessibilityInfo.announceForAccessibility(
              `Language: ${choice.label}`,
            );
          }}
        />
        <RadioGroup
          label="Theme"
          options={THEMES.map((t) => ({ value: t.code, label: t.label }))}
          value={settings.theme}
          onChange={(code) => {
            const choice = THEMES.find((t) => t.code === code);
            if (!choice) return;
            setTheme(choice.code);
            AccessibilityInfo.announceForAccessibility(`Theme: ${choice.label}`);
          }}
          row
        />
      </View>
    </Dialog>
  );
}

function RadioGroup({
  label,
  hint,
  options,
  value,
  onChange,
  row,
}: {
  label: string;
  hint?: string;
  options: { value: string; label: string }[];
  value: string;
  onChange: (value: string) => void;
  row?: boolean;
}) {
  const { theme } = useFormaTheme();
  const { color } = theme;
  return (
    <View style={styles.group}>
      <FormaText variant="label" accessibilityRole="header">
        {label}
      </FormaText>
      {hint && <FormaText variant="caption">{hint}</FormaText>}
      <View
        accessibilityRole="radiogroup"
        accessibilityLabel={label}
        style={row ? styles.row : styles.column}
      >
        {options.map((option) => {
          const selected = option.value === value;
          return (
            <Pressable
              key={option.value}
              accessibilityRole="radio"
              accessibilityState={{ checked: selected }}
              accessibilityLabel={option.label}
              // Maestro on iOS cannot read a radio's checked state; the id carries it.
              testID={`${label}:${option.value}${selected ? ":selected" : ""}`}
              onPress={() => onChange(option.value)}
              style={({ pressed }) => [
                styles.option,
                row && styles.optionRow,
                {
                  borderColor: selected ? color.accent : color.border,
                  backgroundColor: selected
                    ? color.accentSubtle
                    : pressed
                      ? color.subtle
                      : color.surface,
                },
              ]}
            >
              <View
                style={[
                  styles.dot,
                  { borderColor: selected ? color.accent : color.borderStrong },
                ]}
              >
                {selected && (
                  <View
                    style={[styles.dotFill, { backgroundColor: color.accent }]}
                  />
                )}
              </View>
              <FormaText weight={selected ? "semibold" : "regular"}>
                {option.label}
              </FormaText>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  group: { gap: 8 },
  column: { gap: 6 },
  row: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  option: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    minHeight: 44,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderWidth: 1,
    borderRadius: 12,
  },
  optionRow: { flexGrow: 1 },
  dot: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 2,
    alignItems: "center",
    justifyContent: "center",
  },
  dotFill: { width: 10, height: 10, borderRadius: 5 },
});
