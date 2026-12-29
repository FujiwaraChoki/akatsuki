// `src/lib/clients.ts` of a demo build: the same exports over the demo store.
import { type ApiClient, createApiClient, type WorkerClient } from "@akatsuki/wire";
import type { ConvexReactClient } from "convex/react";
import { convexReactClient } from "./convexReact";
import { ENV } from "./env";
import { demoFetch, worker as demoWorker } from "./start";

export const convex: ConvexReactClient | null = convexReactClient;
export const worker: WorkerClient | null = demoWorker;
export const api: ApiClient | null = createApiClient({
  baseUrl: ENV.env!.apiUrl,
  fetch: demoFetch as unknown as typeof fetch,
});

export function requireWorker(): WorkerClient {
  return demoWorker;
}
