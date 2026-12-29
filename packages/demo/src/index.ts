// @akatsuki/demo: the showcase mailbox and everything needed to run a client on it. Only mock builds of the web app
// and demo builds of the mobile app may import this package.

export { DEMO_OTP } from "./classic/data.ts";
export { DemoConvexClient } from "./client.ts";
export { installDemoClock } from "./clock.ts";
export { createDemoFetch, demoResponse } from "./fetch.ts";
export { type MutationName, mutations, type QueryName, queries } from "./functions.ts";
export type { Scenario } from "./scenario.ts";
export { DICTATED, showcaseAi } from "./showcase/ai.ts";
export { type Conversation, SHOWCASE_NOW, zurich } from "./showcase/dsl.ts";
export { DONE_MAILBOX, READY_MAILBOX } from "./showcase/mailbox.ts";
export { HELLO_EMAIL, HOME_EMAIL, PEOPLE, SAMI, SENDERS, WORK_EMAIL } from "./showcase/people.ts";
export { doneScenario, showcaseAiSettings, showcaseScenario } from "./showcase/scenario.ts";
export {
  createDemoStore,
  DEFAULT_PARAMS,
  DEMO_PARAM_NAMES,
  DEMO_STATES,
  type DemoParams,
  type DemoState,
  type DemoStoreOptions,
  type DemoTheme,
  demoOptions,
  hasDemoParams,
  parseDemoParams,
  parseNow,
  withoutDemoParams,
} from "./states.ts";
export { type AiMode, type DemoStorage, type MockOptions, MockStore } from "./store.ts";
export { base64Bytes } from "./text.ts";
export { createDemoWorker, demoWorkerClient } from "./worker.ts";
