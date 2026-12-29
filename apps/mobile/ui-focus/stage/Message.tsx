// Their side of the screen: who wrote, what they want from you, and their words on the bare page. The latest message
// is open; earlier ones and quoted text are one press away. Mail with a layout of its own keeps it, in the sandboxed
// web view, and scrolls there.
import type { ThreadBrief } from "@akatsuki/ai";
import { LinearGradient } from "expo-linear-gradient";
import * as Linking from "expo-linking";
import { useMemo, useState } from "react";
import { type NativeScrollEvent, type NativeSyntheticEvent, Pressable, ScrollView, View } from "react-native";
import Animated, { FadeIn } from "react-native-reanimated";
import { ThreadBody } from "../../src/components/ThreadBody";
import { ENV } from "../../src/env";
import { useAvatars } from "../../src/lib/avatars";
import { useMail } from "../../src/state/mail";
import type { Theme } from "../../src/theme/theme";
import { displayName, fileSize } from "../../src/vm/format";
import { Avatar } from "../kit/Avatar";
import { TextAction } from "../kit/Button";
import { openAttachment } from "../kit/files";
import { Glyph } from "../kit/Glyph";
import { Txt } from "../kit/Txt";
import { linkPieces, messageDocument, shownAs } from "../logic/message";
import { askSentence, whenWritten } from "../logic/words";
import type { Conversation, Message as Mail } from "../state/conversation";
import { MOTION, SPACE, TYPE, useFocus } from "../theme";

const docTheme = (base: Theme) => {
  const c = base.colors;
  return {
    foreground: c.text,
    muted: c.muted,
    border: c.borderSubtle,
    accent: c.accentText,
    paper: c.paper,
    paperText: c.paperText,
  };
};

/** What this conversation wants, for the second line. The brief on screen knows best, then the run. */
export function askOf(brief: ThreadBrief | null, now: number, timeZone: string): string | null {
  const ask = brief?.asks[0];
  if (!ask) return null;
  const due = brief.deadlines.find((d) => d.due)?.due ?? null;
  return askSentence(ask, due, now, timeZone);
}

export function Head({
  conv,
  ask,
  reading,
  onPeople,
}: {
  conv: Conversation;
  ask: string | null;
  reading: boolean;
  onPeople: () => void;
}) {
  const { timeZone } = useMail();
  const { c } = useFocus();
  const { last, sender, thread, messages } = conv;
  const avatars = useAvatars([sender?.email]);
  const others = new Set(
    messages.map((m) => m.from?.email.toLowerCase()).filter((e) => e && e !== sender?.email.toLowerCase()),
  );
  const them = displayName(sender ?? last?.from);
  // The last word may be yours: then the text below is what you wrote, and the line says so.
  const name = last?.isOutbound ? `You to ${them}` : them;
  const subject = thread?.subject?.trim() || "No subject";
  return (
    <View style={{ paddingHorizontal: SPACE.edge }}>
      <Pressable
        testID="people"
        accessibilityRole="button"
        accessibilityLabel={`${last?.isOutbound ? "" : "From "}${name}${others.size ? ` and ${others.size} more` : ""}. ${last ? whenWritten(last.date, Date.now(), timeZone) : ""}`}
        accessibilityHint="Shows everyone in this conversation"
        onPress={onPeople}
        style={({ pressed }) => ({
          minHeight: SPACE.hit,
          flexDirection: "row",
          alignItems: "center",
          gap: 10,
          opacity: pressed ? 0.5 : 1,
        })}
      >
        <Avatar
          name={them}
          email={sender?.email ?? null}
          data={avatars.get(sender?.email.toLowerCase() ?? "")}
          size={28}
        />
        <Txt medium numberOfLines={1} style={{ flexShrink: 1 }}>
          {name}
        </Txt>
        <View style={{ flex: 1 }} />
        {last ? (
          <Txt chrome tone="faint" numberOfLines={1}>
            {whenWritten(last.date, Date.now(), timeZone)}
          </Txt>
        ) : null}
      </Pressable>
      {reading ? (
        <Animated.View
          entering={FadeIn.delay(200)}
          accessible
          accessibilityLabel="Finding out what this asks of you"
          style={{ marginTop: 8, height: TYPE.ask.lineHeight * 2, paddingTop: 8, gap: 14 }}
        >
          <View style={{ width: "92%", height: 14, borderRadius: 7, backgroundColor: c.well }} />
          <View style={{ width: "46%", height: 14, borderRadius: 7, backgroundColor: c.well }} />
        </Animated.View>
      ) : (
        <Animated.View key={ask ?? "subject"} entering={FadeIn.duration(MOTION.base)}>
          <Txt testID="ask" size="ask" medium accessibilityRole="header" style={{ marginTop: 8 }}>
            {ask ?? subject}
          </Txt>
        </Animated.View>
      )}
      {ask || reading ? (
        <Txt tone="faint" numberOfLines={2} style={{ marginTop: 6 }}>
          {subject}
        </Txt>
      ) : null}
    </View>
  );
}

/** Text with its web addresses pressable. */
function Words({ text, tone = "ink" }: { text: string; tone?: "ink" | "soft" }) {
  return (
    <Txt size="body" tone={tone} selectable>
      {linkPieces(text).map((p, i) =>
        p.url ? (
          <Txt
            // biome-ignore lint/suspicious/noArrayIndexKey: pieces of one fixed text
            key={i}
            size="body"
            accessibilityRole="link"
            onPress={() => Linking.openURL(p.url!).catch(() => {})}
            style={{ textDecorationLine: "underline" }}
          >
            {p.text}
          </Txt>
        ) : (
          p.text
        ),
      )}
    </Txt>
  );
}

function Waiting() {
  const { c } = useFocus();
  return (
    <Animated.View
      entering={FadeIn.delay(300)}
      accessibilityLabel="Loading the message"
      style={{ gap: 13, paddingTop: 6 }}
    >
      {["96%", "88%", "92%", "54%"].map((width) => (
        <View
          key={width}
          style={{ height: 12, width: width as `${number}%`, borderRadius: 6, backgroundColor: c.well }}
        />
      ))}
    </Animated.View>
  );
}

/** One message without a name: text, quoted text behind a press, files. */
function Body({ conv, message, tone }: { conv: Conversation; message: Mail; tone?: "ink" | "soft" }) {
  const [quoted, setQuoted] = useState(false);
  const state = conv.bodies[message._id];
  const body = state?.body;
  const shown = useMemo(() => (body ? shownAs(body) : null), [body]);
  if (state?.state === "error")
    return (
      <View>
        <Txt size="body" tone="soft">
          {message.snippet || "This message could not be loaded."}
        </Txt>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 16 }}>
          <Txt tone="faint">Only the beginning is on this device.</Txt>
          <TextAction label="Load it" tone="ink" onPress={conv.retryBodies} />
        </View>
      </View>
    );
  if (!shown || !body) return <Waiting />;
  const text = shown.kind === "text" ? shown.text : message.snippet;
  const files = body.attachments.filter((a) => !a.inline);
  return (
    <View>
      <Words text={text || "This message has no text."} tone={tone} />
      {files.length > 0 ? (
        <View style={{ marginTop: 16 }}>
          <Attachments messageId={message._id} files={files} />
        </View>
      ) : null}
      {shown.kind === "text" && shown.quoted ? (
        <>
          <TextAction
            testID="quoted"
            label={quoted ? "Hide quoted text" : "Show quoted text"}
            onPress={() => setQuoted((q) => !q)}
            style={{ alignSelf: "flex-start", marginTop: 4 }}
          />
          {quoted ? <Words text={shown.quoted} tone="soft" /> : null}
        </>
      ) : null}
      {body.trackersRemoved > 0 ? (
        <Txt size="small" tone="faint" style={{ marginTop: 12 }}>
          {body.trackersRemoved === 1
            ? "One tracker was removed from this message."
            : `${body.trackersRemoved} trackers were removed from this message.`}
        </Txt>
      ) : null}
    </View>
  );
}

function Attachments({
  messageId,
  files,
}: {
  messageId: string;
  files: readonly { partId: string; filename: string; mimeType: string; size: number }[];
}) {
  const { c } = useFocus();
  return (
    <View style={{ borderTopWidth: 0.5, borderTopColor: c.line }}>
      {files.map((f) => (
        <Pressable
          key={f.partId}
          testID={`file-${f.partId}`}
          accessibilityRole="button"
          accessibilityLabel={`${f.filename}, ${fileSize(f.size)}`}
          accessibilityHint="Opens the file"
          onPress={() => openAttachment(messageId, f.partId)}
          style={({ pressed }) => ({
            minHeight: 52,
            flexDirection: "row",
            alignItems: "center",
            gap: 12,
            borderBottomWidth: 0.5,
            borderBottomColor: c.line,
            opacity: pressed ? 0.5 : 1,
          })}
        >
          <Glyph name={f.mimeType.startsWith("image/") ? "image" : "file"} size={18} color={c.soft} />
          <Txt numberOfLines={1} ellipsizeMode="middle" style={{ flex: 1 }}>
            {f.filename}
          </Txt>
          <Txt chrome tone="faint">
            {fileSize(f.size)}
          </Txt>
        </Pressable>
      ))}
    </View>
  );
}

/** The question about remote images: what it means, and the two answers. */
function ImagesAsk({ conv }: { conv: Conversation }) {
  const name = displayName(conv.sender);
  return (
    <View testID="images-ask" style={{ paddingHorizontal: SPACE.edge, paddingBottom: 4 }}>
      <Txt tone="soft">Images are not loaded, so the sender cannot tell that you opened this.</Txt>
      <View style={{ flexDirection: "row", gap: 24 }}>
        <TextAction label="Show images" tone="ink" onPress={() => conv.allowImages(false)} />
        <TextAction
          label={`Always for ${name}`}
          onPress={() => conv.allowImages(true)}
          style={{ flexShrink: 1 }}
        />
      </View>
    </View>
  );
}

function Earlier({ conv }: { conv: Conversation }) {
  const { timeZone } = useMail();
  const { c } = useFocus();
  const [open, setOpen] = useState(false);
  const earlier = conv.messages.slice(0, -1);
  if (earlier.length === 0) return null;
  const words = earlier.length === 1 ? "1 earlier message" : `${earlier.length} earlier messages`;
  return (
    <View style={{ paddingHorizontal: SPACE.edge, marginTop: 8 }}>
      <TextAction
        testID="earlier"
        label={open ? "Hide earlier messages" : words}
        onPress={() => setOpen((o) => !o)}
        style={{ alignSelf: "flex-start" }}
      />
      {open
        ? [...earlier].reverse().map((m) => (
            <View
              key={m._id}
              testID="earlier-message"
              style={{ paddingTop: 16, paddingBottom: 20, borderTopWidth: 0.5, borderTopColor: c.line }}
            >
              <View style={{ flexDirection: "row", gap: 12, marginBottom: 8 }}>
                <Txt medium numberOfLines={1} style={{ flex: 1 }}>
                  {m.isOutbound ? "You" : displayName(m.from)}
                </Txt>
                <Txt chrome tone="faint">
                  {whenWritten(m.date, Date.now(), timeZone)}
                </Txt>
              </View>
              <Body conv={conv} message={m} tone="soft" />
            </View>
          ))
        : null}
    </View>
  );
}

/** The whole message side. `top` and `bottom` are what the bar and the paper cover. */
export function MessagePage({
  conv,
  ask,
  reading,
  top,
  bottom,
  onPeople,
  onScroll,
}: {
  conv: Conversation;
  ask: string | null;
  /** The ask is being found: its place is kept, so that nothing below moves when it is there. */
  reading: boolean;
  top: number;
  bottom: number;
  onPeople: () => void;
  onScroll?: (e: NativeSyntheticEvent<NativeScrollEvent>) => void;
}) {
  const { c, base, dark } = useFocus();
  const { last } = conv;
  const body = last ? conv.bodyOf(last._id) : null;
  const html = useMemo(() => {
    if (!last || !body || shownAs(body).kind !== "html" || !ENV.env) return null;
    return messageDocument(last._id, body, {
      theme: {
        ...docTheme(base),
        background: c.page,
        dark,
      },
      imageOrigin: ENV.env.syncUrl,
      showImages: conv.showImages,
      inlineImages: conv.inlineImages,
      bottom,
    });
  }, [last, body, base, c.page, dark, conv.showImages, conv.inlineImages, bottom]);
  const askImages = !!body && body.remoteImageCount > 0 && !conv.showImages;
  const fade = (
    <LinearGradient
      pointerEvents="none"
      colors={[c.page, c.page, `${c.page}00`]}
      locations={[0, 0.72, 1]}
      style={{ position: "absolute", top: 0, left: 0, right: 0, height: top + 8 }}
    />
  );
  const head = <Head conv={conv} ask={ask} reading={reading} onPeople={onPeople} />;
  if (html)
    return (
      <View style={{ flex: 1, paddingTop: top }}>
        {head}
        <View style={{ height: 16 }} />
        {askImages ? <ImagesAsk conv={conv} /> : null}
        <Files conv={conv} />
        <ThreadBody html={html} onAttachment={openAttachment} />
      </View>
    );
  return (
    <View style={{ flex: 1 }}>
      <ScrollView
        testID="message"
        onScroll={onScroll}
        scrollEventThrottle={16}
        keyboardDismissMode="on-drag"
        contentInsetAdjustmentBehavior="never"
        automaticallyAdjustsScrollIndicatorInsets={false}
        scrollIndicatorInsets={{ top, bottom }}
        contentContainerStyle={{ paddingTop: top, paddingBottom: bottom + 24 }}
      >
        {conv.missing ? (
          <Txt size="body" tone="soft" style={{ paddingHorizontal: SPACE.edge, paddingTop: 12 }}>
            This conversation no longer exists.
          </Txt>
        ) : conv.loading ? (
          <View style={{ paddingHorizontal: SPACE.edge, paddingTop: 12 }}>
            <Waiting />
          </View>
        ) : (
          <>
            {head}
            <View style={{ paddingHorizontal: SPACE.edge, paddingTop: 20 }}>
              {last ? <Body conv={conv} message={last} /> : null}
            </View>
            {askImages ? (
              <View style={{ marginTop: 16 }}>
                <ImagesAsk conv={conv} />
              </View>
            ) : null}
            <Earlier conv={conv} />
          </>
        )}
      </ScrollView>
      {fade}
    </View>
  );
}

/** The files of an HTML message, above it: its own page scrolls away under the paper. */
function Files({ conv }: { conv: Conversation }) {
  const { last } = conv;
  const files = last ? (conv.bodyOf(last._id)?.attachments.filter((a) => !a.inline) ?? []) : [];
  if (!last || files.length === 0) return null;
  return (
    <View style={{ paddingHorizontal: SPACE.edge, paddingBottom: 12 }}>
      <Attachments messageId={last._id} files={files} />
    </View>
  );
}
