// Haptic feedback for gestures and actions. Failures (web, devices without a Taptic Engine) are ignored.
import * as Haptics from "expo-haptics";

/** Browsers (the web preview) refuse to vibrate before the first tap, and log an error for each attempt. */
const refused = (): boolean =>
  typeof document !== "undefined" &&
  (globalThis.navigator as { userActivation?: { hasBeenActive: boolean } } | undefined)?.userActivation
    ?.hasBeenActive === false;

export function tick(): void {
  if (refused()) return;
  Haptics.selectionAsync().catch(() => {});
}

export function impact(): void {
  if (refused()) return;
  Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
}

export function success(): void {
  if (refused()) return;
  Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
}

export function warning(): void {
  if (refused()) return;
  Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
}
