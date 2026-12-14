import { describe, expect, it } from "vitest";
import { briefStamp } from "../src/brief.ts";
import { writeVars } from "../src/features.ts";
import { EMPTY_MEMORY, editMemory, normalizeMemory } from "../src/memory.ts";
import { finishSignOff, senderName } from "../src/sender.ts";

describe("sender details", () => {
  it("uses the profile and the user's own writing preferences in new messages", () => {
    const vars = writeVars({
      instruction: "say yes",
      person: { name: " Ana María ", addresses: ["work@example.com"] },
      memory: { ...EMPTY_MEMORY, about: "I run a studio.", voice: "Short and warm." },
    });
    expect(vars.context).toBe(
      "Name: Ana María\nAddresses: work@example.com\nAbout: I run a studio.\nWriting style: Short and warm.",
    );
  });

  it("keeps user-entered details when learning from sent mail, until cleared", () => {
    const edited = editMemory(EMPTY_MEMORY, { about: "Designer", voice: "Warm" });
    const synced = normalizeMemory(JSON.parse(JSON.stringify(edited)));
    const learned = normalizeMemory({ about: "Other", voice: "Formal", facts: ["New"] }, synced);
    expect(learned).toMatchObject({ about: "Designer", voice: "Warm", facts: ["New"] });
    const cleared = editMemory(learned, { voice: "" });
    expect(normalizeMemory({ voice: "Brief" }, cleared).voice).toBe("Brief");
  });

  it("expires cached suggestions signed with a previous name", () => {
    const thread = { lastMessageId: "m", messageCount: 2 };
    expect(briefStamp(thread, true, "Ari")).not.toBe(briefStamp(thread, true, "Sam"));
    expect(briefStamp(thread, false, "Ari")).toBe(briefStamp(thread, false, "Sam"));
  });

  it("repairs only the final sender placeholder, preserving other details", () => {
    const text = "Hi [Name],\nSee you on [date].\n\nThanks,";
    for (const placeholder of ["[Name]", "[Your Name]", "[First Name]", "[your full name]"]) {
      expect(finishSignOff(`${text}\n${placeholder}\n`, "Zoë")).toBe(`${text}\nZoë`);
    }
    expect(finishSignOff(`${text}\nSam`, "Zoë")).toBe(`${text}\nSam`);
    expect(finishSignOff("See [Name] for details.", "Zoë")).toBe("See [Name] for details.");
  });

  it("never substitutes an address or a fictitious name for an unknown sender", () => {
    for (const name of ["", "   ", "you@example.com", "[Name]", "You", "unknown"]) {
      expect(senderName(name)).toBe("");
      expect(finishSignOff("Yes.\n\nThanks,\n[Name]", name)).toBe("Yes.\n\nThanks.");
    }
  });
});
