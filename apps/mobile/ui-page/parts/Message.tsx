// A letter you received, as text: who, when, the words, and the files. What a sender laid out (tables, pictures) is shown by
// Reader through the sandboxed view; nothing here ever renders mail HTML.
import * as Linking from "expo-linking";
import { Fragment, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { fileSize } from "../../src/vm/format";
import { type Addr, firstNameOf, listSome, nameOf } from "../logic/pilot";
import { letterText, opening, paragraphs, pieces, quotedText, withoutGreeting } from "../logic/plainText";
import type { OpenConversation } from "../logic/useConversation";
import { rowDate } from "../logic/when";
import { usePage } from "../theme";
import { Inline, Type, Word } from "./Type";

export function Message({
  c,
  message,
  now,
  timeZone,
  mine,
  cut = false,
  quoted = false,
  onPerson,
}: {
  c: OpenConversation;
  message: OpenConversation["messages"][number];
  now: number;
  timeZone: string;
  mine: ReadonlySet<string>;
  /** Only its beginning while an answer waits under it. */
  cut?: boolean;
  /** Offer what was quoted under it. */
  quoted?: boolean;
  onPerson: (who: Addr) => void;
}) {
  const p = usePage();
  const [whole, setWhole] = useState(!cut);
  const [history, setHistory] = useState(false);
  const id = message._id as string;
  const b = c.bodies[id];
  const own = message.isOutbound || (!!message.from && mine.has(message.from.email.toLowerCase()));
  const to = [...message.to, ...message.cc].filter((a) => !mine.has(a.email.toLowerCase()));
  const audience = own
    ? `to ${listSome(to.map(firstNameOf), 3) || "yourself"}`
    : to.length > 0
      ? `to you and ${listSome(to.map(firstNameOf), 2)}`
      : null;
  const text = letterText(b?.body, b?.state === "ready" ? "" : message.snippet);
  // The page has said what they want, and the answer has to be in sight: three lines, and the rest one tap away.
  const start = whole ? null : opening(withoutGreeting(text), 160);
  const old = quoted && b?.body ? quotedText(b.body) : "";
  const files = (b?.body?.attachments ?? []).filter((a) => !a.inline);

  return (
    <View>
      <View style={{ flexDirection: "row", alignItems: "baseline", gap: 8 }}>
        <Pressable
          accessibilityRole="button"
          accessibilityHint="Shows this person"
          disabled={!message.from}
          hitSlop={{ top: 12, bottom: 12 }}
          onPress={() => message.from && onPerson(message.from)}
          style={({ pressed }) => ({ flexShrink: 1, opacity: pressed ? 0.45 : 1 })}
        >
          <Type as="word" style={{ fontSize: 15 }} numberOfLines={1}>
            {own ? "You" : nameOf(message.from)}
          </Type>
        </Pressable>
        <Type as="note" ink="faint" numberOfLines={1} style={{ flex: 1 }}>
          {audience ?? ""}
        </Type>
        <Type as="note" ink="faint" style={{ fontVariant: ["tabular-nums"] }}>
          {rowDate(message.date, now, timeZone)}
        </Type>
      </View>
      {b?.state === "error" ? (
        <View style={{ paddingTop: 6 }}>
          <Type ink="faint">The rest of this letter could not be loaded.</Type>
          <Word onPress={c.retryBodies}>Try again</Word>
        </View>
      ) : (
        <View style={{ paddingTop: 6 }}>
          <Type ink="soft" selectable>
            {paragraphs(start ?? text).map((words, n) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: parts of one text have no other name
              <Fragment key={n}>
                {/* Half a line between paragraphs, in one text, so that all of it can be copied. */}
                {n > 0 ? <Text style={{ fontSize: 8, lineHeight: 12 }}>{"\n\n"}</Text> : null}
                {pieces(words).map((x, i) =>
                  x.url ? (
                    <Type
                      // biome-ignore lint/suspicious/noArrayIndexKey: parts of one text have no other name
                      key={i}
                      ink="full"
                      accessibilityRole="link"
                      onPress={() => void Linking.openURL(x.url ?? "").catch(() => {})}
                      style={{ textDecorationLine: "underline", textDecorationColor: p.thread }}
                    >
                      {x.text}
                    </Type>
                  ) : (
                    x.text
                  ),
                )}
              </Fragment>
            ))}
            {start !== null ? (
              <>
                {" "}
                <Inline ink="full" onPress={() => setWhole(true)}>
                  {"Read\u00a0on"}
                </Inline>
              </>
            ) : null}
          </Type>
        </View>
      )}
      {files.map((f) => (
        <Pressable
          key={f.partId}
          accessibilityRole="button"
          accessibilityLabel={`Open ${f.filename}, ${fileSize(f.size)}`}
          onPress={() => c.openFile(id, f.partId)}
          style={({ pressed }) => ({
            flexDirection: "row",
            alignItems: "center",
            gap: 14,
            minHeight: 44,
            opacity: pressed ? 0.45 : 1,
          })}
        >
          <Type
            as="note"
            numberOfLines={1}
            ellipsizeMode="middle"
            style={{ flexShrink: 1, textDecorationLine: "underline", textDecorationColor: p.thread }}
          >
            {f.filename ?? "File"}
          </Type>
          <Type as="note" ink="faint">
            {fileSize(f.size)}
          </Type>
        </Pressable>
      ))}
      {old && start === null ? (
        <View>
          <Word as="note" ink="faint" onPress={() => setHistory((x) => !x)}>
            {history ? "Hide what was quoted" : "Show what was quoted"}
          </Word>
          {history ? (
            <Type ink="faint" selectable>
              {old}
            </Type>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}
