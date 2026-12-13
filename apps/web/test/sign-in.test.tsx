import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { App } from "../src/app/App.tsx";
import { createConvexBackend } from "../src/backend/convex.tsx";
import { readEnv } from "../src/env.ts";

afterEach(() => {
  vi.unstubAllGlobals();
});

it("keeps the code field and partial input when returning from the email tab", async () => {
  let finishRefresh: () => void;
  const checkSession = vi
    .fn()
    .mockResolvedValueOnce(Response.json(null))
    .mockImplementationOnce(
      () =>
        new Promise<Response>((resolve) => {
          finishRefresh = () => resolve(Response.json(null));
        }),
    );
  vi.stubGlobal("fetch", async (url: string) => {
    if (String(url).endsWith("/get-session")) return checkSession();
    if (String(url).endsWith("/send-verification-otp")) return Response.json({ success: true });
    throw new Error(`Unexpected request: ${url}`);
  });
  const backend = createConvexBackend(readEnv({ DEV: true }));
  const user = userEvent.setup();
  render(<App backend={backend} syncOrigin={null} />);
  expect(screen.queryByLabelText("Email")).toBeNull();
  await user.type(await screen.findByLabelText("Email"), "you@example.com");
  await user.click(screen.getByRole("button", { name: "Email me a code" }));
  const code = await screen.findByLabelText("Code");
  await user.type(code, "123");

  // Better Auth rechecks the session when the tab becomes visible.
  await act(async () => {
    document.dispatchEvent(new Event("visibilitychange"));
  });
  expect(checkSession).toHaveBeenCalledTimes(2);
  expect(screen.queryByLabelText("Code")).toBe(code);
  await act(async () => finishRefresh());
  expect(screen.getByDisplayValue("123")).toBe(code);
  expect(document.activeElement).toBe(code);
  expect(screen.getByText("you@example.com")).toBeTruthy();
});
