// Mail as its sender laid it out, through the app's sandboxed view: no scripts, no network but the picture proxy, and
// no pictures from the web until the person agrees.
import { tokens } from "@akatsuki/tokens";
import { useMemo } from "react";
import { View } from "react-native";
import { ThreadBody } from "../../src/components/ThreadBody";
import { ENV } from "../../src/env";
import { blend } from "../../src/theme/theme";
import { initialsOf } from "../../src/vm/avatar";
import { type DocMessage, threadDocument } from "../../src/vm/bodyDocument";
import { formatAddress, fullDate, listDate } from "../../src/vm/format";
import { nameOf } from "../logic/pilot";
import type { OpenConversation } from "../logic/useConversation";
import { usePage } from "../theme";

const PAPER_MUTED = blend("light", tokens.opacity.foreground.muted);
const PAPER_BORDER = blend("light", tokens.opacity.foreground.border);

export function Reader({ c, timeZone }: { c: OpenConversation; timeZone: string }) {
  const p = usePage();
  const t = p.theme;
  const { messages, bodies, inlineImages, images } = c;
  const html = useMemo(() => {
    const now = Date.now();
    const docs = messages.map((m, i): DocMessage => {
      const b = bodies[m._id as string];
      const short = listDate(m.date, now, timeZone);
      return {
        id: m._id as string,
        from: nameOf(m.from),
        fromEmail: m.from?.email ?? "",
        initials: initialsOf(m.from?.name, m.from?.email),
        avatarKey: (m.from?.email ?? "").toLowerCase(),
        to: `To ${[...m.to, ...m.cc].map(formatAddress).join(", ") || "undisclosed recipients"}`,
        date: fullDate(m.date, now, timeZone),
        time: short.includes(":") ? short : undefined,
        snippet: m.snippet,
        expanded: i === messages.length - 1,
        state: b?.state ?? "loading",
        body: b?.body ?? null,
      };
    });
    const doc = threadDocument(docs, {
      theme: {
        background: p.paper,
        foreground: t.colors.text,
        muted: t.colors.muted,
        border: t.colors.borderSubtle,
        accent: t.colors.accentText,
        paper: t.colors.paper,
        paperText: t.colors.paperText,
        paperMuted: PAPER_MUTED,
        paperBorder: PAPER_BORDER,
        dark: p.mode === "dark",
      },
      imageOrigin: ENV.env?.syncUrl ?? "",
      showImages: images.shown,
      inlineImages,
    });
    // The page above already says who wrote and when; with one letter the document does not repeat it.
    return docs.length === 1
      ? doc.replace("</style>", "summary{display:none!important}details.msg{border:0!important}</style>")
      : doc;
  }, [messages, bodies, inlineImages, images.shown, timeZone, p, t]);
  return (
    <View style={{ flex: 1 }}>
      <ThreadBody html={html} onAttachment={c.openFile} />
    </View>
  );
}
