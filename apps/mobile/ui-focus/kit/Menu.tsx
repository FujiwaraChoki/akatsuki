// The one menu of a screen: a glass button and the panel that grows out of it. A row of four common actions, then
// plain rows. It closes itself before it does what was chosen, so a sheet that follows never stacks on it.
import { type ReactNode, useCallback, useEffect, useState } from "react";
import { Modal, Pressable, ScrollView, useWindowDimensions, View } from "react-native";
import Animated, {
  interpolate,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { scheduleOnRN } from "react-native-worklets";
import { Glass } from "../../src/components/Glass";
import * as haptics from "../../src/lib/haptics";
import { MOTION, RADIUS, SPACE, useFocus } from "../theme";
import { Glyph, type GlyphName } from "./Glyph";
import { Txt } from "./Txt";

export interface MenuItem {
  id: string;
  label: string;
  icon: GlyphName;
  onPress: () => void;
  danger?: boolean;
  /** Already on: "Starred". */
  on?: boolean;
}

/** A round glass button, the only kind of control that floats over content. */
export function GlassButton({
  icon,
  label,
  onPress,
  expanded,
  testID,
}: {
  icon: GlyphName;
  label: string;
  onPress: () => void;
  expanded?: boolean;
  testID?: string;
}) {
  const { c } = useFocus();
  return (
    <Glass interactive style={{ borderRadius: 22 }}>
      <Pressable
        testID={testID}
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={expanded === undefined ? undefined : { expanded }}
        onPress={onPress}
        style={({ pressed }) => ({
          width: SPACE.hit,
          height: SPACE.hit,
          alignItems: "center",
          justifyContent: "center",
          opacity: pressed ? 0.5 : 1,
        })}
      >
        <Glyph name={icon} size={19} color={c.ink} />
      </Pressable>
    </Glass>
  );
}

export function Menu({
  open,
  onClose,
  quick = [],
  groups,
  heading,
}: {
  open: boolean;
  onClose: () => void;
  /** Up to four, side by side. */
  quick?: readonly MenuItem[];
  groups: readonly (readonly MenuItem[])[];
  heading?: ReactNode;
}) {
  const { c } = useFocus();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const reduced = useReducedMotion();
  const [mounted, setMounted] = useState(open);
  const shown = useSharedValue(0);
  if (open && !mounted) setMounted(true);

  const gone = useCallback(() => setMounted(false), []);
  useEffect(() => {
    if (!mounted) return;
    if (open) shown.set(reduced ? withTiming(1, { duration: MOTION.quick }) : withSpring(1, MOTION.spring));
    else
      shown.set(
        withTiming(0, { duration: 130 }, (done) => {
          if (done) scheduleOnRN(gone);
        }),
      );
  }, [open, mounted, reduced, shown, gone]);

  const panel = useAnimatedStyle(() => ({
    opacity: interpolate(shown.get(), [0, 0.6], [0, 1], "clamp"),
    transform: [
      { translateY: reduced ? 0 : interpolate(shown.get(), [0, 1], [-12, 0]) },
      { scale: reduced ? 1 : interpolate(shown.get(), [0, 1], [0.7, 1]) },
    ],
  }));
  const pick = (item: MenuItem) => () => {
    haptics.tick();
    onClose();
    // After the modal has let go of the screen: iOS presents one at a time.
    setTimeout(item.onPress, 180);
  };

  if (!mounted) return null;
  return (
    <Modal transparent visible animationType="none" onRequestClose={onClose} statusBarTranslucent>
      <View style={{ flex: 1 }}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close menu"
          onPress={onClose}
          style={{ position: "absolute", inset: 0 }}
        />
        <Animated.View
          accessibilityViewIsModal
          onAccessibilityEscape={onClose}
          style={[
            {
              position: "absolute",
              top: insets.top + 4,
              right: 12,
              width: 292,
              maxHeight: height - insets.top - insets.bottom - 24,
              transformOrigin: "top right",
              borderRadius: RADIUS.menu + 4,
              boxShadow: c.shadowHigh,
            },
            panel,
          ]}
        >
          {/* Paper, not glass: in a window of its own there is nothing for glass to bend, and rows must stay readable. */}
          <View
            style={{
              borderRadius: RADIUS.menu + 4,
              overflow: "hidden",
              backgroundColor: c.paper,
              borderWidth: 0.5,
              borderColor: c.paperLine,
            }}
          >
            <ScrollView bounces={false} contentContainerStyle={{ paddingVertical: 8 }}>
              {heading}
              {quick.length > 0 ? (
                <View style={{ flexDirection: "row", paddingHorizontal: 8, paddingBottom: 8 }}>
                  {quick.map((item) => (
                    <Pressable
                      key={item.id}
                      testID={`menu-${item.id}`}
                      accessibilityRole="menuitem"
                      accessibilityLabel={item.label}
                      onPress={pick(item)}
                      style={({ pressed }) => ({
                        flex: 1,
                        height: 68,
                        gap: 6,
                        alignItems: "center",
                        justifyContent: "center",
                        borderRadius: 16,
                        backgroundColor: pressed ? c.well : "transparent",
                      })}
                    >
                      <Glyph name={item.icon} size={20} color={c.ink} />
                      <Txt chrome size="small" numberOfLines={1}>
                        {item.label}
                      </Txt>
                    </Pressable>
                  ))}
                </View>
              ) : null}
              {groups
                .filter((g) => g.length > 0)
                .map((group, i) => (
                  <View
                    key={group[0]!.id}
                    style={
                      i > 0 || quick.length > 0
                        ? {
                            borderTopWidth: 0.5,
                            borderTopColor: c.line,
                            paddingTop: 6,
                            marginTop: 2,
                            marginBottom: 6,
                          }
                        : { marginBottom: 6 }
                    }
                  >
                    {group.map((item) => (
                      <Pressable
                        key={item.id}
                        testID={`menu-${item.id}`}
                        accessibilityRole="menuitem"
                        accessibilityLabel={item.label}
                        onPress={pick(item)}
                        style={({ pressed }) => ({
                          minHeight: 46,
                          marginHorizontal: 8,
                          paddingHorizontal: 14,
                          flexDirection: "row",
                          alignItems: "center",
                          gap: 14,
                          borderRadius: 14,
                          backgroundColor: pressed ? c.well : "transparent",
                        })}
                      >
                        <View style={{ width: 22, alignItems: "center" }}>
                          <Glyph name={item.icon} size={18} color={item.danger ? c.alert : c.ink} />
                        </View>
                        <Txt
                          chrome
                          size="body"
                          tone={item.danger ? "alert" : "ink"}
                          numberOfLines={1}
                          style={{ flex: 1 }}
                        >
                          {item.label}
                        </Txt>
                      </Pressable>
                    ))}
                  </View>
                ))}
            </ScrollView>
          </View>
        </Animated.View>
      </View>
    </Modal>
  );
}
