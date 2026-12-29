// `src/lib/auth.ts` of a demo build. Any address signs in, with the code 123456 or the link; the session is the
// store's, so the state `signedout` opens the finished mailbox after it.
import { DEMO_OTP } from "@akatsuki/demo";
import { setAccessTokenSource } from "@akatsuki/wire";
import { useMemo, useSyncExternalStore } from "react";
import type { AuthClient as RealAuthClient } from "../lib/auth";
import { HANDOFF_CALLBACK } from "../vm/handoff";
import { store } from "./start";

export type AuthClient = RealAuthClient;
export const AUTH_SCHEME = "akatsuki";
export const STORAGE_PREFIX = "akatsuki";
export const MAGIC_LINK_CALLBACK = HANDOFF_CALLBACK;

type Result = { ok: true } | { ok: false; error: string };
const wait = () => new Promise<void>((r) => setTimeout(r, store.instant ? 0 : 400));
const OFFLINE: Result = { ok: false, error: "No connection. Try again when you are back online." };

setAccessTokenSource(async () => "demo-token");

const sessionOf = (email: string | null) => {
  const me = email === null ? null : store.me();
  if (!me) return null;
  const now = new Date();
  return {
    user: {
      id: me.userId,
      email: me.email,
      name: me.name ?? "",
      emailVerified: true,
      createdAt: now,
      updatedAt: now,
    },
    session: { id: "demo-session", userId: me.userId, token: "demo-token", createdAt: now, updatedAt: now },
  };
};

export const authClient = {
  useSession() {
    const email = useSyncExternalStore(
      store.subscribe,
      () => store.session.email,
      () => store.session.email,
    );
    return useMemo(
      () => ({
        data: sessionOf(email),
        isPending: false,
        isRefetching: false,
        error: null,
        refetch: async () => {},
      }),
      [email],
    );
  },
  getSession: async () => ({ data: sessionOf(store.session.email), error: null }),
  signOut: async () => {
    store.signOut();
    return { data: { success: true }, error: null };
  },
} as unknown as AuthClient | null;

export async function sendMagicLink(_email: string): Promise<Result> {
  await wait();
  return store.connected ? { ok: true } : OFFLINE;
}

export async function sendOtp(_email: string): Promise<Result> {
  await wait();
  return store.connected ? { ok: true } : OFFLINE;
}

export async function verifyOtp(email: string, otp: string): Promise<Result> {
  await wait();
  if (!store.connected) return OFFLINE;
  if (otp.trim() !== DEMO_OTP) return { ok: false, error: "That code did not work. Check it and try again." };
  store.verifyOtp(email, otp);
  return { ok: true };
}

export async function signInSocial(_provider: "google" | "microsoft"): Promise<Result> {
  await wait();
  if (!store.connected) return OFFLINE;
  store.signIn(store.scenario.user.email);
  return { ok: true };
}

export async function acceptHandoff(_params: { code?: string; error?: string }): Promise<Result> {
  store.signIn(store.scenario.user.email);
  return { ok: true };
}

export async function signOutSession(): Promise<void> {
  store.signOut();
}
