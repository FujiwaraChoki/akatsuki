// One last question before something that cannot be taken back, in the system's own alert.
import { Alert, Platform } from "react-native";

export function ask(
  q: { title: string; text: string; go: string; stay?: string; calm?: boolean },
  then: () => void,
): void {
  if (Platform.OS === "web") {
    if (globalThis.confirm(`${q.title}\n\n${q.text}`)) then();
    return;
  }
  Alert.alert(q.title, q.text, [
    { text: q.stay ?? "Cancel", style: "cancel" },
    { text: q.go, style: q.calm ? "default" : "destructive", onPress: then },
  ]);
}
