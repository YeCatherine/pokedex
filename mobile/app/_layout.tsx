import { FormaProvider, ToastProvider } from "@forma/ui/native";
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
            <StatusBar style="auto" />
            <Stack screenOptions={{ animation: stackAnimation(reduceMotion) }}>
              <Stack.Screen name="index" options={{ title: "Pokédex" }} />
              <Stack.Screen
                name="pokemon/[name]"
                options={{ title: "Details" }}
              />
              <Stack.Screen
                name="collection"
                options={{ title: "Collection" }}
              />
              <Stack.Screen name="compare" options={{ title: "Compare" }} />
              <Stack.Screen name="nearby" options={{ title: "Drops nearby" }} />
            </Stack>
          </StoreProvider>
        </ToastProvider>
      </FormaProvider>
    </SafeAreaProvider>
  );
}
