// Profile names may be empty after email-code sign-in. Never infer a signature from an address.
export function senderName(value: string | null | undefined): string {
  const name = value?.trim().replace(/\s+/g, " ") ?? "";
  return !name || name.includes("@") || /^(?:you|unknown|\[.*\])$/i.test(name) ? "" : name;
}

// Only repair a standalone sender placeholder at the end of generated mail. Keep recipient names,
// other missing details and bracketed text in the message intact.
export function finishSignOff(body: string, name: string): string {
  const match = /(?:^|\n)[ \t]*\[\s*(?:(?:your|sender'?s?)\s+)?(?:(?:first|full)\s+)?name\s*\]\s*$/i.exec(
    body,
  );
  if (!match) return body;
  const before = body.slice(0, match.index).trimEnd();
  const sender = senderName(name);
  if (sender) return before ? `${before}\n${sender}` : sender;
  return before.replace(/,$/, ".");
}
