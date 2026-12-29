// Takes a part of the screen away from VoiceOver, TalkBack and browsers, each in its own words.
import { Platform, type ViewProps } from "react-native";

export const unread = (hidden = true): ViewProps =>
  Platform.OS === "web"
    ? { "aria-hidden": hidden }
    : {
        accessibilityElementsHidden: hidden,
        importantForAccessibility: hidden ? "no-hide-descendants" : "auto",
      };
