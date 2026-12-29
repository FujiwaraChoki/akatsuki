// `src/env.ts` of a demo build: configured, with addresses that lead nowhere.
import type { AppEnv } from "../vm/env";

const env: AppEnv = {
  convexUrl: "https://demo.example.com",
  convexSiteUrl: "https://demo.example.com",
  syncUrl: "https://demo.example.com",
  apiUrl: "https://demo.example.com",
  loginProviders: ["google", "microsoft"],
};

export const ENV: { env: AppEnv | null; missing: string[] } = { env, missing: [] };
