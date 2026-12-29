// The stage for a hardware keyboard, with the keys of the web version: j and k through the run, e done, h later,
// 1 2 3 for the three replies, r to edit, Command Return to send, Escape out of the editor.
import { type KeyPressEvent, useKeyEventListener } from "expo-key-event";
import { useIsFocused } from "expo-router";
import { Platform, TextInput } from "react-native";
import { useShortcuts } from "../../src/state/keyboard";
import { toKeyEventLike } from "../../src/vm/keyboard";
import type { CardHandle } from "./Card";

export function useStageKeys(
  card: () => CardHandle | null,
  go: { next?: () => void; previous?: () => void; back?: () => void },
) {
  const focused = useIsFocused();
  useShortcuts("thread", {
    ...(go.next && { "nav.next": go.next }),
    ...(go.previous && { "nav.prev": go.previous }),
    "nav.back": () => {
      if (!card()?.close()) go.back?.();
    },
    "thread.reply": () => card()?.edit(),
    "thread.replyAll": () => card()?.edit(),
    "thread.archive": () => card()?.done(),
    "thread.snooze": () => card()?.later(),
    "thread.remind": () => card()?.remind(),
    "thread.star": () => card()?.star(),
    "thread.label": () => card()?.label(),
    "thread.trash": () => card()?.trash(),
    "thread.toggleRead": () => card()?.unread(),
    "thread.forward": () => card()?.forward(),
    "thread.spam": () => card()?.spam(),
  });
  useKeyEventListener(
    (event) => {
      const e = event as KeyPressEvent;
      if (!focused || e.eventType !== "press") return;
      const k = toKeyEventLike(e);
      const field =
        Platform.OS === "web"
          ? TextInput.State.currentlyFocusedField()
          : TextInput.State.currentlyFocusedInput();
      if (k.key === "Enter" && (k.metaKey || k.ctrlKey)) card()?.send();
      else if (field != null) {
        if (k.key === "Escape") card()?.close();
      } else if (!k.metaKey && !k.ctrlKey && !k.altKey && /^[123]$/.test(k.key))
        card()?.choose(Number(k.key) - 1);
    },
    { captureModifiers: true, preventReload: true },
  );
}
