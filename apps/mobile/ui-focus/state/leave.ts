// Leaving: signing out of this phone, and deleting the account. Both ask first and say what is gone afterwards.
import { api } from "@akatsuki/convex";
import { router } from "expo-router";
import { api as apiClient, convex } from "../../src/lib/clients";
import { errorText } from "../../src/lib/errors";
import { signOutEverywhereOnDevice } from "../../src/lib/session";
import { ask } from "../kit/confirm";
import { complain } from "./actions";

const gone = () =>
  signOutEverywhereOnDevice()
    .catch(() => {})
    .then(() => router.replace("/sign-in"));

export function signOut(): void {
  ask(
    {
      title: "Sign out?",
      text: "Mail kept on this phone, letters you have not sent and AI keys on this phone are removed. Your mail itself stays with your provider.",
      go: "Sign out",
    },
    () => void gone(),
  );
}

/** Billing ends first: an account that is gone could no longer be asked to stop paying. */
export async function deleteAccount(selfhost: boolean): Promise<void> {
  if (!selfhost) {
    try {
      if (!apiClient) throw new Error("no billing service");
      await apiClient.cancel({ immediately: true });
    } catch {
      complain(
        "delete",
        "Your plan could not be ended, so your account is still there. Try again in a moment.",
      );
      return;
    }
  }
  try {
    if (!convex) throw new Error("no connection");
    await convex.mutation(api.me.deleteAccount, { confirm: "DELETE" });
  } catch (e) {
    complain("delete", errorText(e));
    return;
  }
  await gone();
}
