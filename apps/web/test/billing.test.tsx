// The reminder URL and cancellation must work before the first successful mailbox connection.
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { App } from "../src/app/App.tsx";
import { createMockBackend, DEMO_OTP } from "../src/backend/mock/index.tsx";
import { registerFeatures } from "../src/features/index.ts";

registerFeatures();

function setup(
  path: string,
  opts: {
    signedIn?: boolean;
    onboarded?: boolean;
    plan?: "trialing" | "none" | "selfhost";
    trialUsed?: boolean;
  } = {},
) {
  const backend = createMockBackend({
    signedIn: opts.signedIn ?? true,
    onboarded: opts.onboarded ?? false,
    plan: opts.plan ?? "trialing",
    persist: false,
    latencyMs: 5,
  });
  if (opts.trialUsed) backend.store.extras.billing.billing.trialUsedAt = 1;
  window.history.replaceState(null, "", path);
  localStorage.setItem(
    "ak:onboarding:mock-user",
    JSON.stringify({ welcomed: true, profile: true, keys: true }),
  );
  const user = userEvent.setup();
  render(<App backend={backend} syncOrigin={null} />);
  return { backend, user };
}

describe("billing and deletion", () => {
  it("allows a trial user with no mailbox to open billing and return to setup", async () => {
    const { user } = setup("/onboarding");
    await user.click(await screen.findByRole("link", { name: "Billing" }));
    expect(await screen.findByRole("button", { name: "Manage billing" })).toBeTruthy();
    await user.click(screen.getByRole("link", { name: "Back to setup" }));
    expect(await screen.findByRole("heading", { name: "Connect your mailbox." })).toBeTruthy();
  });

  it("preserves the reminder link through email sign-in", async () => {
    const { user } = setup("/billing", { signedIn: false });
    await user.type(await screen.findByLabelText("Email"), "you@example.com");
    await user.click(screen.getByRole("button", { name: "Email me a code" }));
    await user.type(await screen.findByLabelText("Code"), DEMO_OTP);
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByRole("button", { name: "Manage billing" })).toBeTruthy();
    expect(window.location.pathname).toBe("/billing");
  });

  it("continues setup instead of showing settings after successful checkout", async () => {
    setup("/billing/done?session_id=cs_1");
    expect(await screen.findByRole("heading", { name: "Connect your mailbox." })).toBeTruthy();
  });

  it("offers billing management while Stripe is confirming the first subscription", async () => {
    const { user } = setup("/billing/done?session_id=cs_1", { plan: "none" });
    expect(await screen.findByRole("button", { name: "Manage billing" })).toBeTruthy();
    await user.click(screen.getByRole("link", { name: "Billing" }));
    expect(await screen.findByText("Confirming subscription")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Manage billing" })).toBeTruthy();
    expect(screen.queryByText(/14-day free trial/)).toBeNull();
  });

  it("shows the monthly charge and no free trial on a returning account", async () => {
    setup("/onboarding", { plan: "none", trialUsed: true });
    expect(await screen.findByRole("button", { name: "Subscribe for $20 a month" })).toBeTruthy();
    expect(screen.queryByText(/14-day free trial/)).toBeNull();
    expect(screen.getByText(/Payment starts when you subscribe/)).toBeTruthy();
  });

  it("does not delete the account or log out when cancellation cannot be confirmed", async () => {
    const { backend, user } = setup("/settings/data", { onboarded: true });
    const cancel = vi.spyOn(backend.api, "cancel").mockRejectedValueOnce(new Error("Stripe unavailable"));
    const remove = vi.spyOn(backend.useMutations(), "deleteAccount");
    const signOut = vi.spyOn(backend.auth, "signOut");
    await user.type(await screen.findByLabelText("Type DELETE to confirm"), "DELETE");
    const button = screen.getByRole("button", { name: "Delete my account" });
    await user.click(button);
    expect(await screen.findByText(/Couldn't confirm cancellation/)).toBeTruthy();
    expect(cancel).toHaveBeenCalledWith({ immediately: true });
    expect(remove).not.toHaveBeenCalled();
    expect(signOut).not.toHaveBeenCalled();
    await user.click(button);
    await waitFor(() => expect(signOut).toHaveBeenCalledOnce());
    expect(remove).toHaveBeenCalledOnce();
    expect(cancel.mock.invocationCallOrder[1]).toBeLessThan(remove.mock.invocationCallOrder[0]!);
  });

  it("deletes a self-hosted account without calling the billing service", async () => {
    const { backend, user } = setup("/settings/data", { onboarded: true, plan: "selfhost" });
    const cancel = vi.spyOn(backend.api, "cancel");
    const remove = vi.spyOn(backend.useMutations(), "deleteAccount");
    await user.type(await screen.findByLabelText("Type DELETE to confirm"), "DELETE");
    await user.click(screen.getByRole("button", { name: "Delete my account" }));
    await waitFor(() => expect(remove).toHaveBeenCalledOnce());
    expect(cancel).not.toHaveBeenCalled();
  });
});
