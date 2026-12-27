import { FormaProvider, ToastProvider, useFormaTheme } from "@forma/ui/native";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import type { ReactNode } from "react";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { HeaderActions } from "../src/HeaderActions";
import { stackAnimation } from "../src/model";
import { useReduceMotion } from "../src/motion";
import { nativeBinding } from "../src/nativeSearchModule";
import { runSearchBench } from "../src/searchBench";
import { SettingsProvider, useSettings } from "../src/settingsStore";
import { StoreProvider } from "../src/store";
import { loadVisualIndex } from "../src/visualIndex";

// Only builds made for scripts/bench-search.mjs set this; see docs/mobile.md.
const benchUrl = process.env.EXPO_PUBLIC_SEARCH_BENCH_URL;
if (benchUrl) {
  const native = nativeBinding();
  if (native)
    runSearchBench(benchUrl, native as Parameters<typeof runSearchBench>[1], loadVisualIndex).catch(
      (error) => console.error("search bench", error),
    );
}

export default function RootLayout() {
  const reduceMotion = useReduceMotion();
  return (
    <SafeAreaProvider>
      <SettingsProvider>
        <ThemedForma>
          <ToastProvider>
            <StoreProvider>
              <ThemedStack reduceMotion={reduceMotion} />
            </StoreProvider>
          </ToastProvider>
        </ThemedForma>
      </SettingsProvider>
    </SafeAreaProvider>
  );
}

/** Forma in the theme chosen in Settings (Dark, Light, or the system's). */
function ThemedForma({ children }: { children: ReactNode }) {
  const { mode } = useSettings();
  return (
    <FormaProvider brand="pokedex" mode={mode}>
      {children}
    </FormaProvider>
  );
}

/**
 * Screens and header painted from the Forma theme. Without this the
 * navigator keeps its light default background in dark mode while Forma
 * text turns light, and text on every screen becomes unreadable.
 */
function ThemedStack({ reduceMotion }: { reduceMotion: boolean }) {
  const { theme, mode } = useFormaTheme();
  const { color } = theme;
  return (
    <>
      <StatusBar style={mode === "dark" ? "light" : "dark"} />
      <Stack
        screenOptions={{
          animation: stackAnimation(reduceMotion),
          contentStyle: { backgroundColor: color.canvas },
          headerStyle: { backgroundColor: color.surface },
          headerTintColor: color.text,
          headerTitleStyle: { color: color.text },
        }}
      >
        <Stack.Screen
          name="index"
          options={{ title: "Pokédex", headerRight: () => <HeaderActions /> }}
        />
        <Stack.Screen name="search" options={{ title: "Search" }} />
        <Stack.Screen name="pokemon/[name]" options={{ title: "Details" }} />
        <Stack.Screen name="collection" options={{ title: "Collection" }} />
        <Stack.Screen name="compare" options={{ title: "Compare" }} />
        <Stack.Screen name="nearby" options={{ title: "Drops nearby" }} />
        <Stack.Screen name="ask" options={{ title: "Ask" }} />
        <Stack.Screen name="camera" options={{ title: "Camera" }} />
      </Stack>
    </>
  );
}
