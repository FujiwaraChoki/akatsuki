// A conversation opened on purpose, from a list, a search or a notification: the same stage, alone on the screen.
import { router, useLocalSearchParams } from "expo-router";
import { useRef } from "react";
import { useWindowDimensions, View } from "react-native";
import { useSharedValue } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { FloatingLine } from "../kit/Line";
import { GlassButton } from "../kit/Menu";
import { TopBar } from "../kit/TopBar";
import { Card, type CardHandle } from "../stage/Card";
import { useStageKeys } from "../stage/keys";
import { PEEK } from "../stage/Paper";
import { useFocusActions } from "../state/actions";
import { SPACE, useFocus } from "../theme";

export function ThreadScreen() {
  const { id = "" } = useLocalSearchParams<{ id: string }>();
  const { c } = useFocus();
  const { height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const act = useFocusActions();
  const card = useRef<CardHandle>(null);
  const x = useSharedValue(0);
  const lift = useSharedValue(0);
  const close = () => (router.canGoBack() ? router.back() : router.replace("/"));
  useStageKeys(() => card.current, { back: close });
  return (
    <View style={{ flex: 1, backgroundColor: c.page }}>
      <View style={{ flex: 1 }}>
        <Card
          key={id}
          ref={card}
          threadId={id}
          mode="open"
          front
          height={height}
          strip={0}
          bottom={Math.max(insets.bottom - 8, SPACE.inset)}
          x={x}
          lift={lift}
          // The line with Undo waits on the screen this was opened from.
          onLeave={() => setTimeout(close, 200)}
          onBack={() => !card.current && act.openThread(id)}
          menuGroups={[]}
        />
      </View>
      <TopBar
        left={
          <View style={{ marginLeft: -8 }}>
            <GlassButton testID="back" icon="back" label="Back" onPress={close} />
          </View>
        }
        right={<GlassButton testID="menu" icon="more" label="Menu" onPress={() => card.current?.menu()} />}
      />
      <FloatingLine bottom={PEEK + 8} />
    </View>
  );
}
