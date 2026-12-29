// Why Akatsuki is not writing here, in one line, and the one thing that changes it.
import { navigate } from "../../app/router.tsx";
import { turnOn } from "../data/consent.ts";
import type { Mailbox } from "../data/mailbox.tsx";
import { want } from "../data/stores.ts";

export interface Offer {
  text: string;
  action?: string;
  run?: () => void;
}

export function offerFor(mb: Mailbox, threadId: string | null): Offer | null {
  const { ai, offline } = mb;
  if (offline) return { text: "Akatsuki writes again when you are back online." };
  const feature = threadId ? "thread_brief" : "write";
  const settings = () => navigate("/settings/ai");
  switch (ai.status(feature)) {
    case "loading":
      return null;
    case "ready":
      // Consent is there, but not for reading ahead: write this one on request.
      return threadId && !ai.ai?.proactiveAllowed(ai.settings.consent as never)
        ? {
            text: "Akatsuki writes here when you ask.",
            action: "Write this reply",
            run: () => want(threadId),
          }
        : null;
    case "consent":
      return {
        text: "Akatsuki can have a reply waiting when you open a conversation.",
        action: "Turn it on",
        run: () => void turnOn(mb),
      };
    case "off":
      return { text: "Written replies are turned off.", action: "Open settings", run: settings };
    case "no_model":
      return {
        text: "Choose who writes for you to have replies waiting.",
        action: "Open settings",
        run: settings,
      };
    case "no_key":
      return {
        text: "Your key is not on this device, so nothing is written here.",
        action: "Add it",
        run: settings,
      };
    case "not_entitled":
      return {
        text: "Written replies are part of Pro.",
        action: "See Pro",
        run: () => navigate("/settings/billing"),
      };
    case "no_api":
      return { text: "Written replies are not available in this build." };
    case "unreachable":
      return { text: "Akatsuki's writing could not be loaded. It is tried again by itself." };
  }
}
