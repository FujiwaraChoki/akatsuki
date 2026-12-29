// The first module of a demo build (entry.ts): reads which demo is asked for, sets the fictional clock, and builds
// the store that every other file in this folder answers from. Nothing of the app may load before it.
import {
  createDemoFetch,
  createDemoStore,
  DemoConvexClient,
  demoWorkerClient,
  installDemoClock,
  parseDemoParams,
  withoutDemoParams,
} from "@akatsuki/demo";
import { forceTheme, launchLink, resumed, tabStorage } from "./launch";

const link = launchLink();
const base = parseDemoParams(process.env.EXPO_PUBLIC_DEMO_STATE ?? "");

export const params = link ? parseDemoParams(link, base) : base;
/** The screen to open first ("/thread/ravi-portfolio"), or null for the app's own start. */
export const startPath = link ? withoutDemoParams(link) : null;

installDemoClock(params.now);
if (params.theme === "light" || params.theme === "dark") forceTheme(params.theme);

export const store = createDemoStore(params, {
  storage: tabStorage,
  persist: tabStorage !== null,
  resume: resumed,
  origin: "",
});
export const client = new DemoConvexClient(store);
export const worker = demoWorkerClient(store);
export const demoFetch = createDemoFetch(store);
