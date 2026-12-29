// The canned AI of the classic mailbox: enough to exercise every feature in tests.
import type { StreamedAiFeature } from "@akatsuki/wire";

export function cannedText(feature: StreamedAiFeature, vars: Record<string, unknown>): string | null {
  if (feature === "compose" || feature === "write") {
    const instruction = String(vars.instruction ?? "").toLowerCase();
    if (instruction.includes("decline"))
      return "Thanks for thinking of me. I can't take this on right now, but I'd be glad to help next quarter.";
    return "Thanks for the update. That works for me; let's go ahead as planned and check in on Friday.";
  }
  if (feature === "rewrite") {
    const t = String(vars.text ?? "");
    switch (vars.style) {
      case "shorter":
        return t.split(/(?<=[.!?])\s+/)[0] ?? t;
      case "formal":
        return `Dear colleague,\n\n${t}\n\nKind regards`;
      case "friendlier":
        return `${t} Hope you're having a good week!`;
      default:
        return t.replace(/\bi\b/g, "I").replace(/\s+([,.])/g, "$1");
    }
  }
  return null;
}

export function cannedObject(feature: StreamedAiFeature, vars: Record<string, unknown>): unknown {
  switch (feature) {
    case "summarize":
      return {
        tldr: "They want your review of the attached notes before Friday's meeting.",
        bullets: [
          "The draft agenda is ready.",
          "Two open questions about the budget.",
          "Meeting moved to 10:00.",
        ],
        asks: ["Review the notes and reply with comments."],
        deadlines: [{ text: "Comments before the meeting", due: "Friday" }],
      };
    case "instant_reply":
      return {
        replies: [
          { label: "Sounds good", body: "Sounds good, thanks. I'll take a look before Friday." },
          {
            label: "Need more time",
            body: "Thanks. Could we push this to early next week? I need a bit more time.",
          },
          { label: "Call?", body: "Happy to discuss. Do you have 15 minutes tomorrow for a quick call?" },
        ],
      };
    case "extract_actions":
      return {
        actions: [
          { kind: "todo", title: "Review the meeting notes", due: null, quote: "could you review the notes" },
          { kind: "deadline", title: "Send comments", due: "Friday", quote: "before Friday" },
        ],
      };
    case "nl_search": {
      const q = String(vars.query ?? "").toLowerCase();
      const parts: string[] = [];
      if (q.includes("unread")) parts.push("is:unread");
      if (q.includes("attachment") || q.includes("pdf")) parts.push("has:attachment");
      const from = /from (\w+)/.exec(q);
      if (from) parts.push(`from:${from[1]}`);
      if (q.includes("last week")) parts.push("newer_than:7d");
      return {
        query: parts.join(" ") || q,
        explanation: "Turned your sentence into search operators. Edit them before running.",
      };
    }
    case "triage":
      return { items: [] };
    case "thread_brief":
      return {
        tldr: "They want your review of the attached notes before Friday's meeting.",
        points: ["The draft agenda is ready.", "Meeting moved to 10:00."],
        asks: ["Review the notes and reply with comments."],
        deadlines: [{ text: "Comments before the meeting", due: "Friday" }],
        replies:
          vars.replies === "yes"
            ? [
                { label: "Sounds good", body: "Sounds good, thanks. I'll take a look before Friday." },
                {
                  label: "Need more time",
                  body: "Thanks. Could we push this to early next week? I need a bit more time.",
                },
                {
                  label: "Call?",
                  body: "Happy to discuss. Do you have 15 minutes tomorrow for a quick call?",
                },
              ]
            : [],
      };
    case "learn":
      return {
        about: "Works with a small team; writes in English.",
        voice: "Short, warm sentences. Greets by first name. Signs off with 'Best'.",
        people: [],
        facts: [],
      };
    case "voice_profile":
      return { profile: "Short, warm sentences. Greets by first name. Signs off with 'Best'." };
    case "brief":
      return cannedBrief(String(vars.items ?? ""), String(vars.reasons ?? ""));
  }
  return null;
}

/** A plausible Home brief from the rendered items (first names, the snippet as the "what" line). */
function cannedBrief(itemsText: string, reasonsText: string): unknown {
  const items = itemsText.split("\n\n").map((block) => {
    const f = Object.fromEntries(
      block.split("\n").map((l) => [l.slice(0, l.indexOf(":")), l.slice(l.indexOf(":") + 2)]),
    ) as Record<string, string>;
    const from = f.from ?? "";
    const first = (from.split("<")[0]?.trim() || from.split("@")[0] || "Someone").split(/\s+/)[0]!;
    return { key: f.key ?? "", first, subject: f.subject ?? "", snippet: f.snippet ?? "" };
  });
  const reason = new Map(reasonsText.split("\n").map((l) => [l.split(":")[0]!, l.split(": ")[1] ?? ""]));
  const waiting = items.filter((i) => /^(asked|unanswered)/.test(reason.get(i.key) ?? ""));
  const words = ["No one", "One person", "Two people", "Three people", "Four people", "Five people"];
  const brief: { text: string; key: string | null }[] = [];
  if (waiting.length)
    brief.push({
      text: `${words[waiting.length] ?? `${waiting.length} people`} ${waiting.length === 1 ? "is" : "are"} waiting on you. `,
      key: null,
    });
  const top = items.slice(0, 3);
  top.forEach((i, n) => {
    brief.push({ text: n === 0 ? "" : n === top.length - 1 ? " and " : ", ", key: null });
    brief.push({ text: i.first, key: i.key });
  });
  if (top.length) brief.push({ text: " need you most today.", key: null });
  return {
    brief: brief.filter((b) => b.text !== ""),
    items: items.map((i) => ({
      key: i.key,
      what: `${i.first} writes: ${i.snippet.replace(/\s+/g, " ").slice(0, 120) || i.subject}`,
    })),
  };
}
