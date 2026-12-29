// Fades in what has just come onto the page. Not Reanimated's `entering`: on iOS that loses its end when the same part
// goes and comes back within one breath (a letter that starts and stops), and the part stays unseen.
import { type ReactNode, useEffect } from "react";
import type { ViewProps } from "react-native";
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { MOTION } from "../theme";

export function Appear({
  children,
  style,
  duration = MOTION.unfold,
  rise = 0,
  ...rest
}: ViewProps & {
  children: ReactNode;
  duration?: number;
  /** Comes up from this many points below, a little smaller, as a plan does out of the line. */
  rise?: number;
}) {
  const reduced = useReducedMotion();
  const lift = reduced ? 0 : rise;
  const seen = useSharedValue(0);
  useEffect(() => {
    seen.value = withTiming(1, { duration: lift ? MOTION.quick : duration });
  }, [seen, duration, lift]);
  const up = useSharedValue(0);
  useEffect(() => {
    up.value = withTiming(1, { duration, easing: MOTION.ease });
  }, [up, duration]);
  const fade = useAnimatedStyle(() => ({
    opacity: seen.value,
    transform: lift ? [{ translateY: (1 - up.value) * lift }, { scale: 0.96 + 0.04 * up.value }] : [],
  }));
  return (
    <Animated.View {...rest} style={[style, fade]}>
      {children}
    </Animated.View>
  );
}
