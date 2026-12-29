// The synthetic mailbox of the web tests and Playwright runs, with the store and worker both mailboxes share.
export { billingFor, MockExtras, type MockPlan } from "../extras.ts";
export { type MutationName, mutations, type QueryName, queries } from "../functions.ts";
export type * from "../scenario.ts";
export { type AiMode, type DemoStorage, type MockOptions, MockStore } from "../store.ts";
export { base64Bytes } from "../text.ts";
export { createDemoWorker, type DemoWorker } from "../worker.ts";
export { cannedObject, cannedText } from "./ai.ts";
export { MOCK_AVATAR_PHOTO, mockAvatars } from "./avatars.ts";
export {
  buildSeed,
  DEMO_OTP,
  mockAccount,
  mockBody,
  mockLabels,
  mockSplits,
  splitFor,
  VIP_SENDERS,
} from "./data.ts";
export { classicScenario } from "./scenario.ts";
