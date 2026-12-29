// How a demo build on a phone is told what to show: the iOS launch argument (scripts/redesign/ios.sh, `-akDemoPath
// "/thread/abc?demo=ai-off&instant=1"`, which iOS keeps in NSUserDefaults for this run), else the link that opened it.
import { hasDemoParams } from "@akatsuki/demo";
import { getLinkingURL } from "expo-linking";
import { Appearance, Platform, Settings } from "react-native";

/** The link this start was asked to open, with its demo parameters, or null. */
export function launchLink(): string | null {
  const argument: unknown = Platform.OS === "ios" ? Settings.get("akDemoPath") : null;
  if (typeof argument === "string" && argument) return argument;
  const url = getLinkingURL();
  return url && hasDemoParams(url) ? url : null;
}

/** Where the demo's own parameters are kept while the app runs: a phone starts over at every launch. */
export const tabStorage = null;

/** True for a page that was loaded again and goes on with its session. */
export const resumed = false;

/** The screens before sign-in follow the system, so a forced theme is set there. */
export function forceTheme(theme: "light" | "dark"): void {
  Appearance.setColorScheme(theme);
}
