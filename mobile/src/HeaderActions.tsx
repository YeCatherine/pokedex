import { IconButton, useFormaTheme } from "@forma/ui/native";
import { router } from "expo-router";
import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { CameraIcon, MoreIcon, SearchIcon } from "./Icons";
import { SettingsSheet } from "./SettingsSheet";

/** Header: one search entry, the camera (read a card) and the ⋮ settings menu. */
export function HeaderActions() {
  const { theme } = useFormaTheme();
  const [open, setOpen] = useState(false);
  return (
    <View style={styles.row}>
      <IconButton
        label="Search"
        variant="ghost"
        size="sm"
        icon={<SearchIcon color={theme.color.text} />}
        onPress={() => router.push("/search")}
      />
      <IconButton
        label="Camera"
        variant="ghost"
        size="sm"
        icon={<CameraIcon color={theme.color.text} />}
        onPress={() => router.push("/camera?mode=card")}
      />
      <IconButton
        label="Settings"
        variant="ghost"
        size="sm"
        icon={<MoreIcon color={theme.color.text} />}
        onPress={() => setOpen(true)}
      />
      <SettingsSheet open={open} onOpenChange={setOpen} />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 4 },
});
