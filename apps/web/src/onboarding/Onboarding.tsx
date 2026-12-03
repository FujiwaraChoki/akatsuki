// Onboarding (D-142): Welcome → Trial (hosted only) → Keys → Mailbox → Ready, one step at a time, no skip.
// The server enforces the trial (`profile.onboarding === "checkout"`) and the mailbox (`"connect"` until the worker
// creates the first account, which sets `"done"`); Welcome and Keys are remembered on this device per user, and run
// before the server steps they lead into, so the order holds. There is no skip; "Sign out" is the only way off
// a step. The horizon rises one notch per step.
//
// Gmail and Outlook go through the worker's OAuth start (`POST /v1/connect/{google|microsoft}/start` → provider →
// worker callback → back here with `?status=pending&grant=` or `?status=error&code=`); this page then redeems the
// grant with `POST /v1/connect/complete`, which only the user who started the flow can do (D-395). IMAP posts the
// settings to `/v1/connect/imap`, which tests LOGIN and SMTP AUTH live; host autodetect fills the server fields
// (D-264, D-396). Once onboarded, `/onboarding` is the "add a mailbox" page: the same chooser, no steps.

import type { ShortcutId } from "@akatsuki/shortcuts";
import { Button, errorCopy, eventMatchesShortcut, Heading, Kbd, useUiConfig } from "@akatsuki/ui";
import { type FormEvent, type ReactNode, useCallback, useEffect, useId, useRef, useState } from "react";
import { routeSlot } from "../app/extensions.ts";
import { navigate } from "../app/router.tsx";
import { useBackend } from "../backend/context.tsx";
import type { ImapDiscovery, ImapEndpoint, MailAccountView } from "../backend/types.ts";
import { codeOf } from "../components/ErrorState.tsx";
import { IconArrowRight } from "../components/Icons.tsx";
import { echo } from "../mail/statusEcho.ts";
import { GmailIcon, ImapIcon, OutlookIcon, ProviderIcon } from "./ProviderIcons.tsx";

/** Where the worker sends the browser back after OAuth (must be on its returnTo allow-list, §6.7). */
export function returnToUrl(): string {
  return `${window.location.origin}/onboarding`;
}

type StepId = "welcome" | "trial" | "keys" | "mailbox" | "ready";
const STEP_LABEL: Record<StepId, string> = {
  welcome: "Welcome",
  trial: "Trial",
  keys: "Keys",
  mailbox: "Mailbox",
  ready: "Ready",
};

export function Onboarding({
  step,
  state,
}: {
  step?: "imap" | "ready";
  state: "checkout" | "connect" | "done";
}) {
  const backend = useBackend();
  const me = backend.useMe();
  const flags = useLocalSteps(me?.userId);
  // Coming back from Google or Microsoft: the grant must be redeemed whatever this device remembers.
  const [returning] = useState(() => new URLSearchParams(window.location.search).has("status"));
  const hosted = me?.entitlement.state !== "selfhost";
  const steps: StepId[] = hosted
    ? ["welcome", "trial", "keys", "mailbox", "ready"]
    : ["welcome", "keys", "mailbox", "ready"];

  if (step === "ready")
    return (
      <Shell steps={steps} current="ready">
        <Ready state={state} />
      </Shell>
    );
  // Already onboarded: adding another mailbox, no steps.
  if (state === "done")
    return (
      <Shell>{step === "imap" ? <ImapForm firstRun={false} /> : <ConnectChooser firstRun={false} />}</Shell>
    );
  if (!returning && !flags.welcomed)
    return (
      <Shell steps={steps} current="welcome" aside={<SignOut />}>
        <Welcome onNext={() => flags.mark("welcomed")} steps={steps.length} />
      </Shell>
    );
  if (state === "checkout") {
    const Checkout = routeSlot("checkout");
    return (
      <Shell steps={steps} current="trial" aside={<SignOut />}>
        {Checkout ? <Checkout /> : <CheckoutUnavailable />}
      </Shell>
    );
  }
  if (!returning && !flags.keys)
    return (
      <Shell steps={steps} current="keys" aside={<SignOut />}>
        <Keys onNext={() => flags.mark("keys")} />
      </Shell>
    );
  return (
    <Shell steps={steps} current="mailbox" aside={<SignOut />}>
      {step === "imap" ? <ImapForm firstRun /> : <ConnectChooser firstRun />}
    </Shell>
  );
}

// ───────────── device-local steps ─────────────

type LocalStep = "welcomed" | "keys";

/** Welcome and Keys have no server state; this device remembers them per user. */
function useLocalSteps(userId: string | undefined) {
  const key = `ak:onboarding:${userId ?? "anon"}`;
  const read = useCallback((): Record<LocalStep, boolean> => {
    try {
      const v = JSON.parse(localStorage.getItem(key) ?? "{}");
      return { welcomed: v.welcomed === true, keys: v.keys === true };
    } catch {
      return { welcomed: false, keys: false };
    }
  }, [key]);
  const [value, setValue] = useState(read);
  useEffect(() => setValue(read()), [read]);
  const mark = (s: LocalStep) => {
    const next = { ...value, [s]: true };
    try {
      localStorage.setItem(key, JSON.stringify(next));
    } catch {
      /* private mode: the step still advances for this visit */
    }
    setValue(next);
  };
  return { ...value, mark };
}

// ───────────── the page ─────────────

function Shell({
  steps,
  current,
  aside,
  children,
}: {
  steps?: StepId[];
  current?: StepId;
  aside?: ReactNode;
  children: ReactNode;
}) {
  const at = steps && current ? steps.indexOf(current) : -1;
  const rise = steps && at >= 0 ? at / (steps.length - 1) : 0.15;
  const main = useRef<HTMLElement>(null);
  // A new step starts at the top, whichever box was scrolled (the page on a phone, the shell on a desktop).
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs on every step change.
  useEffect(() => {
    if (main.current) main.current.scrollTop = 0;
    if (document.scrollingElement) document.scrollingElement.scrollTop = 0;
  }, [current]);
  return (
    <main
      ref={main}
      className="ak-onboarding"
      data-step={current ?? "add"}
      style={{ "--ak-rise": rise } as React.CSSProperties}
    >
      <header className="ak-onboarding__top">
        <a className="ak-auth__dot ak-onboarding__dot" href="https://akatsuki.vc">
          <span className="ak-visually-hidden">Akatsuki</span>
        </a>
        {steps && current && (
          <ol className="ak-steps" aria-label="Setup">
            {steps.map((s, i) => {
              const state = i < at ? "done" : i === at ? "current" : "todo";
              return (
                <li
                  key={s}
                  className="ak-steps__item"
                  data-state={state}
                  aria-current={i === at ? "step" : undefined}
                >
                  <span className="ak-steps__bar" />
                  <span className="ak-steps__label">
                    <span className="ak-visually-hidden">
                      Step {i + 1} of {steps.length}:{" "}
                    </span>
                    {STEP_LABEL[s]}
                    {state === "done" && <span className="ak-visually-hidden"> (done)</span>}
                  </span>
                </li>
              );
            })}
          </ol>
        )}
        <div className="ak-onboarding__aside">{aside}</div>
      </header>
      <div className="ak-onboarding__inner" key={current ?? "add"}>
        {children}
      </div>
      <div className="ak-dawn" aria-hidden="true">
        <span className="ak-dawn__sun" />
        <span className="ak-dawn__band" />
        <span className="ak-dawn__line" />
      </div>
    </main>
  );
}

function SignOut() {
  const backend = useBackend();
  return (
    <button type="button" className="ak-auth__text" onClick={() => void backend.auth.signOut()}>
      Sign out
    </button>
  );
}

/** Enter moves on (outside text fields), like everywhere else in Akatsuki. */
function useEnter(run: () => void, enabled = true) {
  const ref = useRef(run);
  ref.current = run;
  useEffect(() => {
    if (!enabled) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Enter" || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || e.repeat) return;
      const t = e.target as HTMLElement | null;
      if (t && /^(INPUT|TEXTAREA|SELECT|BUTTON|A)$/.test(t.tagName)) return;
      e.preventDefault();
      ref.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [enabled]);
}

// ───────────── 1. Welcome ─────────────

const STEP_WORDS: Record<number, string> = { 3: "Three", 4: "Four" };

const PROMISES = [
  {
    title: "Fast by default",
    body: "Every action has a key, and most take one keystroke. The mouse still works when you want it.",
  },
  {
    title: "Private by design",
    body: "Message bodies stay with your provider and on your devices. Our servers keep headers and short previews.",
  },
  {
    title: "Every mailbox, one inbox",
    body: "Gmail, Outlook and any IMAP account side by side, each with its own identity when you write.",
  },
];

function Welcome({ onNext, steps }: { onNext: () => void; steps: number }) {
  useEnter(onNext);
  return (
    <>
      <Heading level={1} variant="display" className="ak-auth__headline ak-onboarding__title">
        Welcome to Akatsuki<span className="ak-auth__period">.</span>
      </Heading>
      <p className="ak-onboarding__lede">
        The keyboard-first inbox. {STEP_WORDS[steps - 1] ?? steps - 1} short steps, about two minutes, and
        your mail is here.
      </p>
      <ol className="ak-promises">
        {PROMISES.map((p, i) => (
          <li key={p.title} className="ak-promises__item" style={{ "--i": i } as React.CSSProperties}>
            <span className="ak-promises__num">{String(i + 1).padStart(2, "0")}</span>
            <span className="ak-promises__text">
              <span className="ak-promises__title">{p.title}</span>
              <span className="ak-promises__body">{p.body}</span>
            </span>
          </li>
        ))}
      </ol>
      <div className="ak-onboarding__actions">
        <Button variant="brand" size="lg" onClick={onNext}>
          Begin
          <Kbd keys="enter" className="ak-button__kbd" />
        </Button>
      </div>
    </>
  );
}

// ───────────── 2. Trial (hosted) ─────────────

function CheckoutUnavailable() {
  return (
    <>
      <Heading level={1} variant="display" className="ak-onboarding__title ak-onboarding__title--step">
        Start your trial.
      </Heading>
      <p className="ak-onboarding__lede">
        Hosted Akatsuki needs a Pro subscription (14 days free). Checkout is not available in this build yet.
      </p>
    </>
  );
}

// ───────────── 3. Keys ─────────────

type Practice = { id: ShortcutId; label: string; does: string };
const PRACTICE: Practice[] = [
  { id: "nav.next", label: "Next", does: "Down the list" },
  { id: "nav.prev", label: "Previous", does: "Up the list" },
  { id: "thread.archive", label: "Archive", does: "Out of the inbox" },
  { id: "thread.reply", label: "Reply", does: "Answer in place" },
  { id: "palette.open", label: "Commands", does: "Every action" },
];

const SAMPLE = [
  { from: "Mina Okafor", subject: "Q3 plan, final draft", time: "9:41" },
  { from: "Linear", subject: "3 issues assigned to you", time: "9:12" },
  { from: "Jonas Weber", subject: "Lunch on Friday?", time: "8:55" },
  { from: "Stripe", subject: "Your receipt from Fieldnotes", time: "Tue" },
  { from: "Ada Lindqvist", subject: "Re: launch checklist", time: "Mon" },
];

function Keys({ onNext }: { onNext: () => void }) {
  const config = useUiConfig();
  const [tried, setTried] = useState<Set<ShortcutId>>(() => new Set());
  const [rows, setRows] = useState(SAMPLE);
  const [cursor, setCursor] = useState(0);
  const [replying, setReplying] = useState(false);
  const [palette, setPalette] = useState(false);
  const [leaving, setLeaving] = useState<string | null>(null);
  const [said, setSaid] = useState("");
  const done = tried.size === PRACTICE.length;

  const act = useRef<(id: ShortcutId) => void>(() => undefined);
  act.current = (id) => {
    setTried((t) => (t.has(id) ? t : new Set(t).add(id)));
    const row = rows[cursor];
    if (id === "nav.next") {
      setPalette(false);
      setReplying(false);
      setCursor((c) => Math.min(c + 1, rows.length - 1));
      setSaid("Moved down");
    } else if (id === "nav.prev") {
      setPalette(false);
      setReplying(false);
      setCursor((c) => Math.max(c - 1, 0));
      setSaid("Moved up");
    } else if (id === "thread.archive" && row && !leaving) {
      setPalette(false);
      setReplying(false);
      setLeaving(row.subject);
      setSaid(`Archived “${row.subject}”`);
      window.setTimeout(() => {
        setRows((r) => {
          const next = r.filter((x) => x.subject !== row.subject);
          return next.length ? next : SAMPLE;
        });
        setCursor((c) => Math.max(0, Math.min(c, rows.length - 2)));
        setLeaving(null);
      }, 220);
    } else if (id === "thread.reply" && row) {
      setPalette(false);
      setReplying(true);
      setSaid(`Replying to ${row.from}`);
    } else if (id === "palette.open") {
      setReplying(false);
      setPalette((p) => !p);
      setSaid("Command palette");
    }
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat) return;
      if (e.key === "Escape") {
        setPalette(false);
        setReplying(false);
        return;
      }
      const hit = PRACTICE.find((p) => eventMatchesShortcut(e, p.id, config));
      if (!hit) return;
      e.preventDefault();
      act.current(hit.id);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [config]);
  useEnter(onNext, done);

  return (
    <>
      <Heading level={1} variant="display" className="ak-onboarding__title ak-onboarding__title--step">
        Five keys, then you fly.
      </Heading>
      <p className="ak-onboarding__lede">
        Try each one on this practice inbox. Nothing here is real mail. Press{" "}
        <Kbd shortcut="help.shortcuts" /> in Akatsuki for the rest.
      </p>
      <section className="ak-practice" aria-label="Practice inbox">
        <ul className="ak-practice__list">
          {rows.map((r, i) => (
            <li
              key={r.subject}
              className="ak-practice__row"
              data-current={i === cursor || undefined}
              data-leaving={leaving === r.subject || undefined}
            >
              <span className="ak-practice__from">{r.from}</span>
              <span className="ak-practice__subject">{r.subject}</span>
              <span className="ak-practice__time">{r.time}</span>
            </li>
          ))}
        </ul>
        {replying && rows[cursor] && (
          <div className="ak-practice__reply">
            <span className="ak-practice__to">To {rows[cursor].from}</span>
            <span className="ak-practice__caret" />
          </div>
        )}
        {palette && (
          <div className="ak-practice__palette">
            <span className="ak-practice__search">Type a command…</span>
            <span className="ak-practice__cmd" data-current>
              Archive <Kbd shortcut="thread.archive" />
            </span>
            <span className="ak-practice__cmd">
              Reply <Kbd shortcut="thread.reply" />
            </span>
            <span className="ak-practice__cmd">
              Snooze <Kbd shortcut="thread.snooze" />
            </span>
          </div>
        )}
        <p className="ak-visually-hidden" aria-live="polite">
          {said}
        </p>
      </section>
      <ul className="ak-keys">
        {PRACTICE.map((p) => (
          <li key={p.id}>
            <button
              type="button"
              className="ak-keys__key"
              data-tried={tried.has(p.id) || undefined}
              onClick={() => act.current(p.id)}
              aria-pressed={tried.has(p.id)}
            >
              <Kbd shortcut={p.id} className="ak-keys__cap" />
              <span className="ak-keys__label">{p.label}</span>
              <span className="ak-keys__does">{p.does}</span>
            </button>
          </li>
        ))}
      </ul>
      <div className="ak-onboarding__actions">
        <Button variant="brand" size="lg" disabled={!done} onClick={onNext}>
          {done ? "Continue" : `Try all five keys (${tried.size}/${PRACTICE.length})`}
          {done && <Kbd keys="enter" className="ak-button__kbd" />}
        </Button>
      </div>
    </>
  );
}

// ───────────── 4. Mailbox ─────────────

type ConnectResult = { status: "pending"; grant: string } | { status: "error"; code: string };

/** Reads and clears `?status=…` left by the worker's OAuth callback (the grant leaves the URL at once). */
function useConnectResult(): ConnectResult | null {
  const [result] = useState((): ConnectResult | null => {
    const p = new URLSearchParams(window.location.search);
    const status = p.get("status");
    const grant = p.get("grant");
    if (status === "pending" && grant) return { status, grant };
    if (status === "error") return { status, code: p.get("code") ?? "internal" };
    return null;
  });
  useEffect(() => {
    if (result) window.history.replaceState(null, "", window.location.pathname);
  }, [result]);
  return result;
}

/** Why a grant could not be redeemed, in words that also make sense to someone sent a stranger's link. */
function completeError(code: string): string {
  if (code === "invalid_argument")
    return "This connection was started from another Akatsuki sign-in, so it was not added. Start again from your own account.";
  if (code === "not_found") return "This connection expired. Start again.";
  return errorCopy(code).title;
}

/** After a mailbox is added: the Ready step during onboarding, the app otherwise. */
async function connected(
  firstRun: boolean,
  m: { updateProfile: (p: { onboarding: "done" }) => Promise<unknown> },
) {
  await m.updateProfile({ onboarding: "done" }).catch(() => undefined);
  navigate(firstRun ? "/onboarding/ready" : "/home", { replace: true });
}

function ConnectChooser({ firstRun }: { firstRun: boolean }) {
  const backend = useBackend();
  const m = backend.useMutations();
  const result = useConnectResult();
  const [busy, setBusy] = useState<null | "google" | "microsoft" | "finishing">(
    result?.status === "pending" ? "finishing" : null,
  );
  const [error, setError] = useState<string | null>(
    result?.status === "error" ? errorCopy(result.code).title : null,
  );
  const handled = useRef(false);

  useEffect(() => {
    if (result?.status !== "pending" || handled.current) return;
    handled.current = true;
    backend.worker
      .connectComplete(result.grant)
      .then(async (r) => {
        // The status bar says it (SPEC §3.9: no persistent "connected" toast).
        echo(r.reconnected ? "Mailbox reconnected" : "Mailbox connected · syncing");
        await connected(firstRun, m);
      })
      .catch((e) => {
        setError(completeError(codeOf(e)));
        setBusy(null);
      });
  }, [result, m, backend.worker, firstRun]);

  const start = async (provider: "google" | "microsoft") => {
    setBusy(provider);
    setError(null);
    try {
      const url = await backend.worker.connectStart(provider, { returnTo: returnToUrl() });
      window.location.assign(url);
    } catch (e) {
      setError(errorCopy(codeOf(e)).title);
      setBusy(null);
    }
  };

  // 1, 2, 3 choose a provider (SPEC §3.2).
  const choose = useRef<(n: number) => void>(() => undefined);
  choose.current = (n) => {
    if (busy) return;
    if (n === 1) void start("google");
    else if (n === 2) void start("microsoft");
    else if (n === 3) navigate("/onboarding/imap");
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || !/^[123]$/.test(e.key)) return;
      const t = e.target as HTMLElement | null;
      if (t && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) return;
      e.preventDefault();
      choose.current(Number(e.key));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <>
      <Heading level={1} variant="display" className="ak-onboarding__title ak-onboarding__title--step">
        {firstRun ? "Bring your inbox." : "Add a mailbox."}
      </Heading>
      <p className="ak-onboarding__lede">
        Akatsuki syncs headers and short previews. Message bodies stay with your provider and on this device.
      </p>
      <ul className="ak-connect">
        <ConnectCard
          icon={<GmailIcon size={30} />}
          title="Gmail"
          detail="Google Workspace and gmail.com"
          n={1}
          busy={busy === "google"}
          onClick={() => start("google")}
        />
        <ConnectCard
          icon={<OutlookIcon size={30} />}
          title="Outlook"
          detail="Microsoft 365, outlook.com and hotmail.com"
          n={2}
          busy={busy === "microsoft"}
          onClick={() => start("microsoft")}
        />
        <ConnectCard
          icon={<ImapIcon size={30} />}
          title="IMAP and SMTP"
          detail="iCloud, Fastmail, Yahoo, Proton Bridge or your own server"
          n={3}
          onClick={() => navigate("/onboarding/imap")}
        />
      </ul>
      {busy === "finishing" && (
        <p className="ak-onboarding__status" role="status">
          <span className="ak-onboarding__pulse" />
          Adding your mailbox…
        </p>
      )}
      {error && (
        <p className="ak-onboarding__error" role="alert">
          {error}
        </p>
      )}
      <p className="ak-onboarding__fine">
        Gmail and Outlook open Google's or Microsoft's own sign-in, where you approve access. Akatsuki never
        sees that password, and you can disconnect any time in Settings.
      </p>
      {!firstRun && (
        <div className="ak-onboarding__actions">
          <button type="button" className="ak-auth__text" onClick={() => navigate("/home")}>
            Back to Akatsuki
          </button>
        </div>
      )}
    </>
  );
}

function ConnectCard({
  icon,
  title,
  detail,
  n,
  busy,
  onClick,
}: {
  icon: ReactNode;
  title: string;
  detail: string;
  n: number;
  busy?: boolean;
  onClick: () => void;
}) {
  return (
    <li style={{ "--i": n - 1 } as React.CSSProperties}>
      <button
        type="button"
        className="ak-connect__card"
        onClick={onClick}
        aria-busy={busy || undefined}
        disabled={busy}
      >
        <span className="ak-connect__icon">{icon}</span>
        <span className="ak-connect__text">
          <span className="ak-connect__title">{title}</span>
          <span className="ak-connect__detail">{detail}</span>
        </span>
        <Kbd keys={String(n)} className="ak-connect__key" />
        <IconArrowRight className="ak-connect__arrow" />
      </button>
    </li>
  );
}

function EndpointFields({
  legend,
  value,
  onChange,
}: {
  legend: string;
  value: ImapEndpoint;
  onChange: (v: ImapEndpoint) => void;
}) {
  const id = useId();
  return (
    <fieldset className="ak-endpoint">
      <legend className="ak-field__label">{legend}</legend>
      <div className="ak-endpoint__row">
        <label htmlFor={`${id}-host`} className="ak-visually-hidden">
          {legend} host
        </label>
        <input
          id={`${id}-host`}
          className="ak-input"
          value={value.host}
          onChange={(e) => onChange({ ...value, host: e.target.value.trim() })}
          placeholder="imap.example.com"
          autoComplete="off"
          spellCheck={false}
        />
        <label htmlFor={`${id}-port`} className="ak-visually-hidden">
          {legend} port
        </label>
        <input
          id={`${id}-port`}
          className="ak-input ak-input--port"
          inputMode="numeric"
          value={String(value.port)}
          onChange={(e) => onChange({ ...value, port: Number(e.target.value.replace(/\D/g, "")) || 0 })}
        />
        <label htmlFor={`${id}-tls`} className="ak-visually-hidden">
          {legend} security
        </label>
        <select
          id={`${id}-tls`}
          className="ak-input ak-input--select"
          value={value.tls}
          onChange={(e) => onChange({ ...value, tls: e.target.value as ImapEndpoint["tls"] })}
        >
          <option value="implicit">SSL/TLS</option>
          <option value="starttls">STARTTLS</option>
        </select>
      </div>
    </fieldset>
  );
}

const SOURCE_NOTE: Record<ImapDiscovery["source"], string> = {
  well_known: "Settings found for this provider.",
  autoconfig: "Settings found in your domain's configuration.",
  ispdb: "Settings found in the Thunderbird provider database.",
  guess: "We guessed these settings. Check them with your provider.",
};

function ImapForm({ firstRun }: { firstRun: boolean }) {
  const backend = useBackend();
  const m = backend.useMutations();
  const ids = { email: useId(), user: useId(), pass: useId() };
  const [email, setEmail] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [found, setFound] = useState<ImapDiscovery | null>(null);
  const [imap, setImap] = useState<ImapEndpoint>({ host: "", port: 993, tls: "implicit" });
  const [smtp, setSmtp] = useState<ImapEndpoint>({ host: "", port: 587, tls: "starttls" });
  const [showServers, setShowServers] = useState(false);
  const [detecting, setDetecting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const lastLookup = useRef("");

  const detect = async () => {
    const addr = email.trim();
    if (!addr.includes("@") || addr === lastLookup.current) return;
    lastLookup.current = addr;
    setDetecting(true);
    const d = await backend.worker.discoverImap(addr);
    setDetecting(false);
    if (lastLookup.current !== addr) return;
    setFound(d);
    if (d) {
      setImap(d.imap);
      setSmtp(d.smtp);
      setUsername((u) => u || d.username || addr);
      if (d.source === "guess") setShowServers(true);
    } else setShowServers(true);
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!email.includes("@") || !password || !imap.host || !smtp.host || !imap.port || !smtp.port) {
      setError("Fill in your address, password and both servers.");
      setShowServers(true);
      return;
    }
    setBusy(true);
    try {
      await backend.worker.connectImap({
        email: email.trim(),
        username: username.trim() || email.trim(),
        password,
        imap,
        smtp,
      });
      setPassword("");
      echo("Mailbox connected · syncing");
      await connected(firstRun, m);
    } catch (err) {
      setError(errorCopy(codeOf(err)).title);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div className="ak-onboarding__mark">
        <ImapIcon size={36} />
      </div>
      <Heading level={1} variant="display" className="ak-onboarding__title ak-onboarding__title--step">
        Any mailbox, one inbox.
      </Heading>
      <p className="ak-onboarding__lede">
        Incoming mail over IMAP, outgoing over SMTP. Enter your address and we look up the servers.
      </p>
      <form className="ak-imap" onSubmit={submit} noValidate>
        <label htmlFor={ids.email} className="ak-field__label">
          Email address
        </label>
        <input
          id={ids.email}
          className="ak-input"
          type="email"
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          onBlur={detect}
          placeholder="you@example.com"
          // biome-ignore lint/a11y/noAutofocus: first field of a dedicated form page
          autoFocus
        />
        <label htmlFor={ids.pass} className="ak-field__label">
          Password
        </label>
        <input
          id={ids.pass}
          className="ak-input"
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          onFocus={detect}
        />
        <p className="ak-imap__status" aria-live="polite">
          {detecting
            ? "Looking up your server settings…"
            : found
              ? `${SOURCE_NOTE[found.source]}${found.appPasswordRequired ? " This provider needs an app password, not your normal one." : ""}`
              : ""}
        </p>
        <button
          type="button"
          className="ak-imap__toggle"
          aria-expanded={showServers}
          onClick={() => setShowServers((s) => !s)}
        >
          {showServers ? "Hide server settings" : "Server settings"}
        </button>
        {showServers && (
          <div className="ak-imap__servers">
            <label htmlFor={ids.user} className="ak-field__label">
              Username
            </label>
            <input
              id={ids.user}
              className="ak-input"
              autoComplete="username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder={email || "you@example.com"}
            />
            <EndpointFields legend="Incoming (IMAP)" value={imap} onChange={setImap} />
            <EndpointFields legend="Outgoing (SMTP)" value={smtp} onChange={setSmtp} />
          </div>
        )}
        {error && (
          <p className="ak-onboarding__error" role="alert">
            {error}
          </p>
        )}
        <div className="ak-auth__actions">
          <Button type="submit" variant="brand" size="lg" loading={busy}>
            Connect
          </Button>
          <button type="button" className="ak-auth__text" onClick={() => navigate("/onboarding")}>
            Back
          </button>
        </div>
        <p className="ak-imap__privacy">
          Your password is sent once over TLS to the Akatsuki sync service, which tests it and stores it
          encrypted.
        </p>
      </form>
    </>
  );
}

// ───────────── 5. Ready ─────────────

const SYNC_STATE: Record<MailAccountView["status"], string> = {
  connecting: "Connecting",
  initial_sync: "Syncing your newest mail",
  live: "Up to date",
  degraded: "Syncing, with retries",
  reauth_required: "Needs you to sign in again",
  paused: "Paused",
  removing: "Removing",
};

function Ready({ state }: { state: "checkout" | "connect" | "done" }) {
  const backend = useBackend();
  const m = backend.useMutations();
  const accounts = backend.useAccounts();
  const [busy, setBusy] = useState(false);
  // No mailbox yet: this step cannot be reached by URL alone.
  useEffect(() => {
    if (state !== "done" && accounts && accounts.length === 0) navigate("/onboarding", { replace: true });
  }, [state, accounts]);
  const open = async () => {
    if (busy) return;
    setBusy(true);
    await m.updateProfile({ onboarding: "done" }).catch(() => undefined);
    navigate("/home", { replace: true });
  };
  useEnter(() => void open());
  return (
    <>
      <Heading level={1} variant="display" className="ak-auth__headline ak-onboarding__title">
        Good morning<span className="ak-auth__period">.</span>
      </Heading>
      <p className="ak-onboarding__lede">
        Your newest mail comes in first, and the rest keeps syncing in the background. You can start right
        away.
      </p>
      <ul className="ak-ready">
        {(accounts ?? []).map((a) => (
          <li key={a._id} className="ak-ready__row" data-status={a.status}>
            <ProviderIcon provider={a.provider} size={24} className="ak-ready__icon" />
            <span className="ak-ready__email">{a.email}</span>
            <span className="ak-ready__state">
              {(a.status === "initial_sync" || a.status === "connecting") && (
                <span className="ak-onboarding__pulse" />
              )}
              {SYNC_STATE[a.status]}
            </span>
          </li>
        ))}
      </ul>
      <p className="ak-onboarding__fine">
        <Kbd shortcut="palette.open" /> opens every command, <Kbd shortcut="help.shortcuts" /> lists every
        key, and you can add more mailboxes in Settings.
      </p>
      <div className="ak-onboarding__actions">
        <Button variant="brand" size="lg" loading={busy} onClick={() => void open()}>
          Open Akatsuki
          <Kbd keys="enter" className="ak-button__kbd" />
        </Button>
      </div>
    </>
  );
}
