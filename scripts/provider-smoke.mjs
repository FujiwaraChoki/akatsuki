#!/usr/bin/env node
// Operator-only Gmail ↔ Microsoft Graph round trip. See docs/DEPLOY.md §7.
// No env files, saved credentials, OAuth URLs in logs, or automatic submission retries.
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";
import { setTimeout as sleep } from "node:timers/promises";

class CheckFailed extends Error {}
function check(condition, message) {
  if (!condition) throw new CheckFailed(message);
}

export function settings(env) {
  const address = (key) => {
    const value = env[key]?.trim().toLowerCase();
    check(value && /^[\w.+-]+@[\w.-]+\.[a-z]+$/.test(value), `Set ${key} to one test address.`);
    return value;
  };
  const origin = (key) => {
    const url = URL.parse(env[key]);
    check(
      url?.protocol === "https:" && url.origin === env[key],
      `Set ${key} to an HTTPS origin with no path.`,
    );
    return url.origin;
  };
  const gmail = address("TEST_GMAIL");
  const graph = address("TEST_GRAPH");
  check(gmail !== graph, "Use two distinct test mailboxes.");
  return {
    login: address("TEST_LOGIN"),
    gmail,
    graph,
    app: origin("SITE_URL"),
    auth: origin("VITE_CONVEX_SITE_URL"),
    convex: origin("VITE_CONVEX_URL"),
    sync: origin("VITE_SYNC_URL"),
  };
}

async function askCode() {
  check(process.stdin.isTTY, "Run from an interactive terminal.");
  const mute = new Writable({ write: (_, _encoding, done) => done() });
  const rl = createInterface({ input: process.stdin, output: mute, terminal: true });
  try {
    process.stdout.write("Enter the six-digit Akatsuki code (hidden) > ");
    return await rl.question("", { signal: AbortSignal.timeout(180_000) });
  } finally {
    rl.close();
    process.stdout.write("\n");
  }
}

// Same loopback handoff as desktop. Keep the OAuth state and the one-time grant out of the console.
export async function consent(provider, start, show = console.info) {
  const server = createServer();
  const path = `/${randomUUID()}`;
  const { promise, resolve } = Promise.withResolvers();
  server.listen(0, "127.0.0.1");
  try {
    await once(server, "listening");
    const host = `127.0.0.1:${server.address().port}`;
    const base = `http://${host}${path}`;
    const { authorizeUrl } = await start(`${base}/callback`);
    const expected =
      provider === "gmail" ? "https://accounts.google.com" : "https://login.microsoftonline.com";
    check(URL.parse(authorizeUrl)?.origin === expected, "Unexpected authorization endpoint.");
    server.on("request", (req, res) => {
      res.setHeader("Cache-Control", "no-store");
      res.setHeader("Referrer-Policy", "no-referrer");
      const url = URL.parse(req.url, base);
      if (req.method === "GET" && req.headers.host === host && url?.origin === `http://${host}`) {
        if (url.pathname === path) return res.writeHead(302, { Location: authorizeUrl }).end();
        if (url.pathname === `${path}/callback`) {
          res.end("Return to the terminal. You can close this tab.");
          resolve(url.searchParams.get("status") === "pending" && url.searchParams.get("grant"));
          return;
        }
      }
      res.writeHead(404).end();
    });
    show(`Open this local link on this machine and approve the ${provider} test account\n${base}`);
    const timer = setTimeout(() => resolve(null), 240_000);
    const grant = await promise;
    clearTimeout(timer);
    check(grant, `${provider} consent failed or timed out.`);
    return grant;
  } finally {
    server.close();
  }
}

async function waitFor(label, test, pause) {
  const end = Date.now() + 180_000;
  do {
    if (await test()) return;
    await pause(3000);
  } while (Date.now() < end);
  throw new CheckFailed(`Timed out waiting for ${label}.`);
}

export async function smoke(
  config,
  { request = fetch, approve = consent, code = askCode, pause = sleep, log = console.info } = {},
) {
  async function call(url, body, token, status = 200) {
    const response = await request(url, {
      method: body === undefined ? "GET" : "POST",
      redirect: "error",
      signal: AbortSignal.timeout(30_000),
      headers: {
        origin: config.app,
        ...(body !== undefined && { "content-type": "application/json" }),
        ...(token && { authorization: `Bearer ${token}` }),
      },
      body: JSON.stringify(body),
    });
    check(response.status === status, `${new URL(url).pathname} returned HTTP ${response.status}.`);
    return response;
  }
  const auth = (path, body, token) => call(`${config.auth}/api/auth/${path}`, body, token);
  await auth("email-otp/send-verification-otp", { email: config.login, type: "sign-in" });
  const otp = await code();
  check(/^\d{6}$/.test(otp), "Invalid sign-in code.");
  const signed = await auth("sign-in/email-otp", { email: config.login, otp });
  const session = signed.headers.get("set-auth-token") ?? (await signed.json()).token;
  check(session, "No session received.");
  try {
    const mint = async () => {
      const { token } = await (await auth("convex/token", undefined, session)).json();
      check(token, "No Convex token received.");
      return token;
    };
    let jwt = await mint();
    const query = async (path, args = {}) => {
      const result = await (
        await call(`${config.convex}/api/query`, { path, args, format: "json" }, jwt)
      ).json();
      check(result.status === "success", `${path} failed.`);
      return result.value;
    };
    const worker = async (path, body, status) =>
      (await call(`${config.sync}/v1/${path}`, body, jwt, status)).json();
    const me = await query("me:get");
    check(
      me?.email?.toLowerCase() === config.login && me.entitlement?.hostedSync,
      "Wrong or unentitled test login.",
    );
    const pair = (rows) =>
      ["gmail", "graph"].map((provider) => {
        const matches = rows.filter(
          (a) => a.provider === provider && a.email.toLowerCase() === config[provider],
        );
        check(
          matches.length === 1 && matches[0].status !== "removing",
          `Connect the designated ${provider} account first.`,
        );
        return matches[0];
      });
    const accounts = pair(await query("accounts:list"));
    for (const a of accounts) {
      const provider = a.provider === "gmail" ? "google" : "microsoft";
      const grant = await approve(a.provider, (returnTo) =>
        worker(`connect/${provider}/start`, { returnTo, loginHint: a.email, accountId: a._id }),
      );
      jwt = await mint();
      const result = await worker("connect/complete", { grant }, 201);
      check(result.reconnected && result.accountId === a._id, "Reconnected a different account.");
      log(`${a.provider} authorization completed.`);
    }
    await waitFor(
      "both test accounts to sync",
      async () => {
        const rows = pair(await query("accounts:list"));
        return rows.every((a, i) => a._id === accounts[i]._id && a.status === "live");
      },
      pause,
    );
    for (const [from, to] of [accounts, accounts.toReversed()]) {
      jwt = await mint();
      const clientSendId = randomUUID();
      const subject = `Akatsuki delivery check ${clientSendId}`;
      const text = `Delivery marker ${randomUUID()}`;
      log(`Checking ${from.provider} to ${to.provider}. Run ID ${clientSendId}`);
      const accepted = await worker(
        "send",
        {
          clientSendId,
          clientDraftId: randomUUID(),
          deviceId: "provider-smoke",
          baseVersion: 0,
          undoSeconds: 0,
          draft: {
            accountId: from._id,
            identityEmail: from.email,
            to: [{ email: to.email }],
            cc: [],
            bcc: [],
            subject,
            text,
            html: null,
            attachments: [],
            readReceipt: false,
          },
        },
        202,
      );
      check(accepted.sendId && ["due", "scheduled"].includes(accepted.state), "Send was not queued.");
      await waitFor(
        "provider confirmation",
        async () => {
          const state = await query("sends:status", { clientSendId });
          check(
            ["due", "scheduled", "sending", "sent"].includes(state),
            "Send failed, cancelled or unconfirmed.",
          );
          return state === "sent";
        },
        pause,
      );
      await waitFor(
        "delivery to the other inbox",
        async () => {
          const { page } = await query("mail:listThreads", {
            view: { accountId: to._id, labelKey: "sys:inbox" },
            paginationOpts: { cursor: null, numItems: 50 },
          });
          const threads = page.filter((row) => row.accountId === to._id && row.subject === subject);
          if (!threads.length) return false;
          check(threads.length === 1, "Duplicate test threads in the destination inbox.");
          const { messages } = await query("mail:getThread", { threadId: threads[0]._id });
          const matches = messages.filter(
            (m) => m.from?.email?.toLowerCase() === from.email.toLowerCase() && !m.isDraft,
          );
          check(matches.length === 1, "Missing or duplicate test message in the destination thread.");
          const body = await worker(`messages/${matches[0]._id}`);
          check(body.text?.includes(text) || body.html?.includes(text), "Received a different message body.");
          return true;
        },
        pause,
      );
      log(`${from.provider} send confirmed and received in ${to.provider}.`);
    }
  } finally {
    await auth("sign-out", {}, session);
  }
}

if (import.meta.main) {
  if (process.argv.length !== 3 || process.argv[2] !== "--live") {
    console.info(
      "No network requests made. See docs/DEPLOY.md §7 before using --live to send two test messages.",
    );
    if (process.argv.length > 2) process.exitCode = 1;
  } else {
    try {
      check(process.stdin.isTTY, "Run from an interactive terminal.");
      await smoke(settings(process.env));
    } catch (error) {
      console.error(
        error instanceof CheckFailed ? error.message : "Provider check interrupted or unavailable.",
      );
      console.error("Check provider Sent folders and Akatsuki send status before starting another run.");
      process.exitCode = 1;
    }
  }
}
