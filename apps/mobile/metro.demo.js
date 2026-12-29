// Demo builds (`EXPO_PUBLIC_DEMO=1`): the app runs offline on @akatsuki/demo. Its network, session and microphone
// modules resolve to the ones in src/demo; every other file of the app is the real one. Without the flag this file is
// not loaded, and nothing in src/demo or @akatsuki/demo is reachable from the app.
const path = require("node:path");

const DEMO = path.join(__dirname, "src", "demo");
const LIB = path.join(__dirname, "src");

/** Packages, by the name they are imported with. */
const PACKAGES = {
  "expo-router/entry-classic": "entry.ts",
  "convex/react": "convexReact.tsx",
  "@convex-dev/better-auth/react": "betterAuthReact.tsx",
  "expo/fetch": "fetch.ts",
  "expo-audio": "audio.ts",
  "expo-network": "network.ts",
  "expo-linking": "linking.ts",
  "expo-web-browser": "webBrowser.ts",
};

/** The app's own modules, by their file without extension. */
const FILES = {
  env: path.join(DEMO, "env.ts"),
  "lib/clients": path.join(DEMO, "clients.ts"),
  "lib/auth": path.join(DEMO, "auth.ts"),
  "lib/secure": path.join(DEMO, "secure.ts"),
  "lib/recordingFile": path.join(DEMO, "recordingFile.ts"),
  // The web preview's versions keep everything in memory and never ask for push permission.
  "lib/db": path.join(LIB, "lib", "db.web.ts"),
  "lib/push": path.join(LIB, "lib", "push.web.ts"),
};

const bare = (file) => file.replace(/(?:\.(?:web|native|ios|android))?\.[jt]sx?$/, "");
const BY_FILE = new Map(
  Object.entries(FILES).map(([name, target]) => [path.join(LIB, ...name.split("/")), target]),
);

/** The file that stands in for an import, or null. The demo's own files see the real modules. */
function demoModule(from, name) {
  if (from.startsWith(DEMO + path.sep)) return null;
  if (Object.hasOwn(PACKAGES, name)) return path.join(DEMO, PACKAGES[name]);
  if (!name.startsWith(".")) return null;
  return BY_FILE.get(bare(path.resolve(path.dirname(from), name))) ?? null;
}

function withDemo(config) {
  const next = config.resolver.resolveRequest;
  config.resolver.resolveRequest = (context, name, platform) => {
    const resolve = next ?? context.resolveRequest;
    return resolve(context, demoModule(context.originModulePath, name) ?? name, platform);
  };
  return config;
}

module.exports = { withDemo, demoModule };
