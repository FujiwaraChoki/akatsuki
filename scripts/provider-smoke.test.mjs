import assert from "node:assert/strict";
import { test } from "node:test";
import { consent, settings, smoke } from "./provider-smoke.mjs";

const env = {
  SITE_URL: "https://app.example.org",
  VITE_CONVEX_SITE_URL: "https://auth.example.org",
  VITE_CONVEX_URL: "https://convex.example.org",
  VITE_SYNC_URL: "https://sync.example.org",
  TEST_LOGIN: "operator@example.org",
  TEST_GMAIL: "google@example.org",
  TEST_GRAPH: "ms@example.org",
};
const config = settings(env);

test("only accepts explicit HTTPS origins and two separate test mailboxes", () => {
  assert.throws(() => settings({}), /TEST_GMAIL/);
  assert.throws(() => settings({ ...env, TEST_GRAPH: "GOOGLE@example.org" }), /distinct/);
  assert.throws(() => settings({ ...env, TEST_GRAPH: "one@example.org,two@example.org" }), /TEST_GRAPH/);
  assert.throws(() => settings({ ...env, VITE_SYNC_URL: "http://example.org" }), /VITE_SYNC_URL/);
  assert.throws(() => settings({ ...env, SITE_URL: "https://name@example.org" }), /SITE_URL/);
});

test("the loopback page hands off a single grant and conceals provider state", async () => {
  const local = Promise.withResolvers();
  const authorizeUrl = "https://accounts.google.com/authorize?state=private";
  let callback;
  const result = consent(
    "gmail",
    (returnTo) => {
      callback = returnTo;
      return { authorizeUrl };
    },
    local.resolve,
  );
  const prompt = await local.promise;
  assert.doesNotMatch(prompt, /private/);
  const link = prompt.split("\n").at(-1);
  assert.equal(new URL(link).hostname, "127.0.0.1");
  assert.equal(callback, `${link}/callback`);
  const page = await fetch(link, { redirect: "manual" });
  assert.equal(page.status, 302);
  assert.equal(page.headers.get("location"), authorizeUrl);
  const reply = await fetch(`${callback}?status=pending&grant=once`);
  assert.equal(reply.status, 200);
  assert.equal(await result, "once");
  await assert.rejects(
    consent("graph", () => ({ authorizeUrl })),
    /Unexpected authorization/,
  );
});

// In-memory HTTP fixtures only. No app login, provider calls or mail sent.
function fixture({ state = "sent", wrongMailbox, wrongBody, wrongGrant } = {}) {
  const accounts = [
    { _id: "g", provider: "gmail", email: config.gmail, status: "live" },
    { _id: "m", provider: "graph", email: wrongMailbox ? "other@example.org" : config.graph, status: "live" },
  ];
  const sent = [];
  const approvals = [];
  let loggedOut = false;
  let pending = false;
  const success = (value) => Response.json({ status: "success", value });
  const request = async (url, init) => {
    const { pathname } = new URL(url);
    const body = init.body && JSON.parse(init.body);
    const latest = sent.at(-1);
    assert.equal(init.redirect, "error");
    switch (pathname) {
      case "/api/auth/email-otp/send-verification-otp":
        assert.equal(body.email, config.login);
        return Response.json({});
      case "/api/auth/sign-in/email-otp":
        assert.equal(body.otp, "123456");
        return Response.json({ token: "session" });
      case "/api/auth/convex/token":
        assert.equal(init.headers.authorization, "Bearer session");
        return Response.json({ token: "jwt" });
      case "/api/auth/sign-out":
        loggedOut = true;
        return Response.json({});
      case "/v1/connect/google/start":
      case "/v1/connect/microsoft/start": {
        const account = accounts[approvals.length];
        assert.equal(body.accountId, account._id);
        assert.equal(body.loginHint, account.email);
        return Response.json({ authorizeUrl: body.accountId });
      }
      case "/v1/connect/complete":
        return Response.json(
          { accountId: wrongGrant ? "another" : body.grant, reconnected: true },
          { status: 201 },
        );
      case "/v1/send":
        assert.deepEqual(approvals, ["gmail", "graph"]);
        assert.deepEqual(body.draft.cc, []);
        assert.deepEqual(body.draft.bcc, []);
        sent.push(body);
        pending = true;
        return Response.json({ sendId: body.clientSendId, state: "due" }, { status: 202 });
      case "/v1/messages/received":
        return Response.json({ text: wrongBody ? "different" : latest.draft.text });
      case "/api/query":
        assert.equal(init.headers.authorization, "Bearer jwt");
        switch (body.path) {
          case "me:get":
            return success({ email: config.login, entitlement: { hostedSync: true } });
          case "accounts:list":
            return success(accounts);
          case "sends:status":
            assert.equal(body.args.clientSendId, latest.clientSendId);
            if (!pending) return success(state);
            pending = false;
            return success("sending");
          case "mail:listThreads": {
            const accountId = latest.draft.accountId === "g" ? "m" : "g";
            assert.deepEqual(body.args.view, { accountId, labelKey: "sys:inbox" });
            return success({ page: [{ _id: "thread", accountId, subject: latest.draft.subject }] });
          }
          case "mail:getThread":
            assert.equal(body.args.threadId, "thread");
            return success({
              messages: [{ _id: "received", from: { email: latest.draft.identityEmail }, isDraft: false }],
            });
        }
    }
    assert.fail(`Unexpected request to ${pathname}`);
  };
  return {
    sent,
    approvals,
    loggedOut: () => loggedOut,
    run: () =>
      smoke(config, {
        request,
        code: () => "123456",
        approve: async (provider, start) => {
          const { authorizeUrl } = await start("http://127.0.0.1:12345/callback");
          approvals.push(provider);
          return authorizeUrl;
        },
        log: () => {},
        pause: () => {},
      }),
  };
}

test("checks both OAuth grants, confirmations and inbound bodies for distinct runs", async () => {
  const { run, sent, loggedOut } = fixture();
  await run();
  assert.deepEqual(
    sent.map(({ draft }) => [draft.accountId, draft.identityEmail, draft.to]),
    [
      ["g", config.gmail, [{ email: config.graph }]],
      ["m", config.graph, [{ email: config.gmail }]],
    ],
  );
  assert.notEqual(sent[0].clientSendId, sent[1].clientSendId);
  assert.notEqual(sent[0].draft.text, sent[1].draft.text);
  assert.ok(loggedOut());
});

test("stops before sending when the expected linked account or reauthorization is missing", async () => {
  const unlinked = fixture({ wrongMailbox: true });
  await assert.rejects(unlinked.run(), /Connect the designated/);
  assert.deepEqual(unlinked.approvals, []);
  const other = fixture({ wrongGrant: true });
  await assert.rejects(other.run(), /different account/);
  assert.deepEqual(other.sent, []);
});

test("never submits again on missing or unsuccessful status or a mismatched receipt", async () => {
  for (const state of ["failed", "unknown", "cancelled", null]) {
    const { run, sent, loggedOut } = fixture({ state });
    await assert.rejects(run(), /unconfirmed/);
    assert.equal(sent.length, 1);
    assert.ok(loggedOut());
  }
  const mismatch = fixture({ wrongBody: true });
  await assert.rejects(mismatch.run(), /different message body/);
  assert.equal(mismatch.sent.length, 1);
});
