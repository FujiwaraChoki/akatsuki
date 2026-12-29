// The words read before Akatsuki is turned on: the app's own consent text, and where dictated sound goes.
import { consentText } from "../../src/vm/aiSettings";

const DICTATION = "What you dictate goes to OpenAI, which may keep the sound for up to 30 days.";

export function termsFor(profile: Parameters<typeof consentText>[0]): string {
  return profile.kind === "akatsuki" ? `${consentText(profile)} ${DICTATION}` : consentText(profile);
}
