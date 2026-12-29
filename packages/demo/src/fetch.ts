// `fetch` for the managed AI routes of apps/api, answered on the device. Hermes has no constructible streaming
// `Response`, so this returns the parts of one that the clients read: `ok`, `status`, `headers`, `json`, `text`,
// `arrayBuffer`, and a `body` with a reader.
import { encodeAaspEvent, WireError } from "@akatsuki/wire";
import type { MockStore } from "./store.ts";

type Chunk = Uint8Array<ArrayBuffer>;

export interface DemoResponseInit {
  status?: number;
  contentType?: string;
}

export function demoResponse(
  chunks: Iterable<Chunk> | AsyncIterable<Chunk>,
  init: DemoResponseInit = {},
): Response {
  const status = init.status ?? 200;
  const contentType = init.contentType ?? "application/octet-stream";
  const iterator =
    Symbol.asyncIterator in chunks
      ? chunks[Symbol.asyncIterator]()
      : (chunks as Iterable<Chunk>)[Symbol.iterator]();
  const cancel = async () => {
    await iterator.return?.();
  };
  const read = async () => {
    const next = await iterator.next();
    return next.done ? { done: true, value: undefined } : { done: false, value: next.value };
  };
  const all = async (): Promise<Chunk> => {
    const parts: Chunk[] = [];
    for (let r = await read(); !r.done; r = await read()) parts.push(r.value!);
    const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
    let at = 0;
    for (const p of parts) {
      out.set(p, at);
      at += p.length;
    }
    return out;
  };
  const text = async () => new TextDecoder().decode(await all());
  const headers = { get: (name: string) => (name.toLowerCase() === "content-type" ? contentType : null) };
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: "",
    headers,
    body: { getReader: () => ({ read, cancel, releaseLock() {} }), cancel, locked: false },
    text,
    json: async () => JSON.parse(await text()),
    arrayBuffer: async () => (await all()).buffer,
    blob: async () => new Blob([await all()], { type: contentType }),
  } as unknown as Response;
}

const utf8 = (s: string): Chunk => new TextEncoder().encode(s) as Chunk;
const json = (value: unknown, status = 200) =>
  demoResponse([utf8(JSON.stringify(value))], { status, contentType: "application/json" });

const failure = (e: unknown): Response => {
  const error = e instanceof WireError ? e.toPayload() : null;
  if (error?.code === "unreachable") throw new TypeError("Network request failed");
  const code = (e as { code?: string }).code;
  return error
    ? json({ error }, 503)
    : json({ error: WireError.of(code === "not_entitled" ? "not_entitled" : "internal").toPayload() }, 403);
};

/** Answers `/v1/ai/*` and the cancelling of a plan (part of deleting an account); every other request fails like a dead network. */
export function createDemoFetch(store: MockStore) {
  const api = store.extras.api();
  return async (
    input: string | { url: string } | { href: string },
    init: { body?: unknown; signal?: AbortSignal | null } = {},
  ): Promise<Response> => {
    const url = typeof input === "string" ? input : "url" in input ? input.url : input.href;
    const feature = /\/v1\/ai\/([a-z_]+)(?:\?|$)/.exec(url)?.[1];
    if (store.connected && /\/v1\/billing\/cancel$/.test(url)) {
      await api.cancel({ immediately: true });
      return demoResponse([], { status: 204 });
    }
    if (!store.connected || !feature) throw new TypeError("Network request failed");
    try {
      if (feature === "quota") return json(await api.quota());
      if (feature === "transcribe") return json(await api.transcribe({} as never));
      const body = JSON.parse(String(init.body ?? "{}"));
      const events = api.streamFeature(feature as never, body, init.signal ?? undefined);
      const first = await events.next();
      const chunks = async function* () {
        if (!first.done) yield utf8(encodeAaspEvent(first.value));
        for await (const e of events) yield utf8(encodeAaspEvent(e));
      };
      return demoResponse(chunks(), { contentType: "text/event-stream" });
    } catch (e) {
      return failure(e);
    }
  };
}
