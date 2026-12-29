// `expo-linking` of a demo build. The router asks it which link opened the app: the demo's start path, without the
// demo's own parameters.
import * as Linking from "expo-linking";
import { startPath } from "./start";

export * from "expo-linking";

function startUrl(): string | null {
  if (startPath === null) return Linking.getLinkingURL();
  if (/^[a-z][\w+.-]*:/i.test(startPath)) return startPath;
  const [path = "/", query] = startPath.split("?", 2);
  const url = Linking.createURL(path);
  return query ? `${url}?${query}` : url;
}

export const getLinkingURL = (): string | null => startUrl();
export const getInitialURL = async (): Promise<string | null> => startUrl();
