// `expo-web-browser` of a demo build. The address the demo's worker gives out is already the one the provider would
// send the person back to, so signing in there succeeds at once.
import type { WebBrowserAuthSessionResult } from "expo-web-browser";

export * from "expo-web-browser";

export const openAuthSessionAsync = async (url: string): Promise<WebBrowserAuthSessionResult> => ({
  type: "success",
  url,
});
