// Use the same endpoint parser as the app. No network requests or configuration values in logs.
import { readEnv } from "../src/vm/env.ts";

if (process.env.EAS_BUILD_PROFILE === "production" || process.argv.includes("--production")) {
  const { missing } = readEnv(process.env, true);
  if (missing.length) throw new Error(`Provide production HTTPS origins for ${missing.join(", ")}.`);
  if (!process.env.EAS_PROJECT_ID) console.warn("Push registration is disabled without EAS_PROJECT_ID.");
  if (process.env.EAS_BUILD_PLATFORM === "android" && !process.env.GOOGLE_SERVICES_JSON)
    console.warn("Android push needs GOOGLE_SERVICES_JSON from the Firebase Android app.");
}
