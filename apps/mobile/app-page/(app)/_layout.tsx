import { Stack } from "expo-router";
import { Shell } from "../../ui-page/parts/Shell";
import { usePage } from "../../ui-page/theme";

export const unstable_settings = { anchor: "index" };

function Pages() {
  const p = usePage();
  return (
    <Stack
      screenOptions={{
        headerShown: false,
        statusBarStyle: p.mode === "dark" ? "light" : "dark",
        contentStyle: { backgroundColor: p.paper },
      }}
    >
      <Stack.Screen name="index" />
      {/* A conversation is a sheet over the page, and moves itself: it grows from its sentence. */}
      <Stack.Screen
        name="thread/[threadId]"
        options={{
          presentation: "transparentModal",
          animation: "none",
          contentStyle: { backgroundColor: "transparent" },
        }}
      />
      <Stack.Screen
        name="compose"
        options={{
          presentation: "transparentModal",
          animation: "none",
          contentStyle: { backgroundColor: "transparent" },
        }}
      />
    </Stack>
  );
}

export default function AppLayout() {
  return (
    <Shell>
      <Pages />
    </Shell>
  );
}
