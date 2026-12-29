// Metro config for the pnpm monorepo. Expo's default config already watches the workspace root and resolves
// symlinked workspace packages (`@akatsuki/*`), which ship TypeScript sources with `.ts` import extensions.
const { getDefaultConfig } = require("expo/metro-config");

const config = getDefaultConfig(__dirname);

const ui = process.env.AKATSUKI_UI;
const demo = process.env.EXPO_PUBLIC_DEMO === "1";
// EXPO_PUBLIC_* values are compiled into the transformed files, so each combination has a cache of its own.
if (ui || demo) config.cacheVersion = [config.cacheVersion, ui, demo && "demo"].filter(Boolean).join("-");

module.exports = demo ? require("./metro.demo.js").withDemo(config) : config;
