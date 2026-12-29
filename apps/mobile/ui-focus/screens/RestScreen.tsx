// The same as the finish, looked at before the run is over.
import { router } from "expo-router";
import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { FloatingLine } from "../kit/Line";
import { GlassButton } from "../kit/Menu";
import { TopBar } from "../kit/TopBar";
import { useRun } from "../state/run";
import { SPACE, useFocus } from "../theme";
import { Rest } from "./Rest";

export function RestScreen() {
  const { c } = useFocus();
  const { run } = useRun();
  const insets = useSafeAreaInsets();
  return (
    <View style={{ flex: 1, backgroundColor: c.page }}>
      {run ? <Rest run={run} finished={false} bottom={Math.max(insets.bottom - 8, SPACE.inset)} /> : null}
      <TopBar
        left={
          <View style={{ marginLeft: -8 }}>
            <GlassButton
              testID="back"
              icon="back"
              label="Back"
              onPress={() => (router.canGoBack() ? router.back() : router.replace("/"))}
            />
          </View>
        }
      />
      <FloatingLine bottom={run?.fyi.length ? 96 : 0} />
    </View>
  );
}
