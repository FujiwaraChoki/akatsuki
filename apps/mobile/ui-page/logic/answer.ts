// "I do not know who Zoe is. What is the address?" The next line is the answer, not a new command.
import type { Intent } from "@akatsuki/pilot";

/** The name whose address is asked for, or null when `intent` is about somebody known. */
export const strangerIn = (intent: Intent): string | null =>
  intent.kind === "reply" && intent.to !== "open" && intent.to.matches.length === 0 ? intent.to.text : null;

/** `intent` with the address that was typed, or null when `line` is not one address. */
export function withAddress(intent: Intent, line: string): Intent | null {
  const name = strangerIn(intent);
  const email = line.trim().replace(/^<|>$/g, "");
  if (name === null || !/^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]{2,}$/.test(email)) return null;
  return {
    ...(intent as Extract<Intent, { kind: "reply" }>),
    to: { text: name, matches: [{ name: name.charAt(0).toUpperCase() + name.slice(1), email }] },
  };
}
