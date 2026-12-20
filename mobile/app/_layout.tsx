import { FormaProvider, ToastProvider, useFormaTheme } from "@forma/ui/native";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useColorScheme } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { stackAnimation } from "../src/model";
import { useReduceMotion } from "../src/motion";
import { StoreProvider } from "../src/store";

export default function RootLayout() {
  const scheme = useColorScheme();
  const reduceMotion = useReduceMotion();
  return (
    <SafeAreaProvider>
      <FormaProvider
        brand="pokedex"
        mode={scheme === "dark" ? "dark" : "light"}
      >
        <ToastProvider>
          <StoreProvider>
            <ThemedStack reduceMotion={reduceMotion} />
          </StoreProvider>
        </ToastProvider>
      </FormaProvider>
    </SafeAreaProvider>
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
        <Stack.Screen name="index" options={{ title: "Pokédex" }} />
        <Stack.Screen name="pokemon/[name]" options={{ title: "Details" }} />
        <Stack.Screen name="collection" options={{ title: "Collection" }} />
        <Stack.Screen name="compare" options={{ title: "Compare" }} />
        <Stack.Screen name="nearby" options={{ title: "Drops nearby" }} />
        <Stack.Screen name="ask" options={{ title: "Ask" }} />
      </Stack>
    </>
  );
}
