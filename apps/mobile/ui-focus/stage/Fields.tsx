// Who a letter goes to, from whom, and what about. For a reply it is one quiet line until it is opened; a new letter
// shows all of it. Names become people as soon as they are typed; an address nobody knows works as well.
import { api } from "@akatsuki/convex";
import { useStore } from "@akatsuki/pilot/react";
import { useQuery } from "convex/react";
import { type ReactNode, useState } from "react";
import { Pressable, TextInput, View } from "react-native";
import { useMail } from "../../src/state/mail";
import {
  type Addr,
  attachmentsOf,
  type ComposeState,
  commitPending,
  dedupe,
  parseAddressList,
  removeAttachment,
  removeRecipient,
} from "../../src/vm/compose";
import { fileSize } from "../../src/vm/format";
import { fieldStyle, IconButton } from "../kit/Button";
import { Glyph } from "../kit/Glyph";
import { Txt } from "../kit/Txt";
import { recipients } from "../logic/words";
import { letters } from "../state/stores";
import { SPACE, useFocus } from "../theme";

type Field = "to" | "cc" | "bcc";
const NAMES: Record<Field, string> = { to: "To", cc: "Cc", bcc: "Bcc" };

export function useLetter(id: string): ComposeState | undefined {
  return useStore(letters.store).get(id)?.compose;
}

export function Fields({
  id,
  open,
  onToggle,
  problem,
  subject = false,
}: {
  id: string;
  open: boolean;
  /** Closed, but with the subject under the names. */
  subject?: boolean;
  /** Absent for a new letter: there the fields are always shown. */
  onToggle?: () => void;
  /** What keeps the letter from going out, when it is one of these fields. */
  problem?: string | null;
}) {
  const { c } = useFocus();
  const mail = useMail();
  const s = useLetter(id);
  if (!s) return null;
  const everyone = [...s.to, ...s.cc, ...s.bcc];
  if (!open)
    return (
      <Pressable
        testID="fields-open"
        accessibilityRole="button"
        accessibilityLabel={`To ${recipients(everyone) ?? "nobody yet"}. Change who gets this`}
        onPress={onToggle}
        style={({ pressed }) => ({
          minHeight: 40,
          paddingHorizontal: SPACE.paper,
          flexDirection: "row",
          alignItems: "center",
          gap: 6,
          opacity: pressed ? 0.5 : 1,
        })}
      >
        <View style={{ flex: 1 }}>
          <Txt chrome tone="faint" numberOfLines={1}>
            To{" "}
            <Txt chrome tone={subject ? "ink" : "soft"}>
              {recipients(everyone) ?? "nobody yet"}
            </Txt>
          </Txt>
          {subject ? (
            <Txt
              size="body"
              medium={!!s.subject.trim()}
              tone={s.subject.trim() ? "ink" : "faint"}
              numberOfLines={2}
              style={{ marginTop: 6 }}
            >
              {s.subject.trim() || "Subject"}
            </Txt>
          ) : null}
        </View>
      </Pressable>
    );
  const senders = mail.identities.filter((i) => !s.threadId || i.accountId === s.accountId);
  const from = mail.identities.findIndex((i) => i.accountId === s.accountId && i.email === s.identityEmail);
  const nextSender = () => {
    const at = senders.indexOf(mail.identities[from]!);
    const next = senders[(at + 1) % senders.length];
    if (next) letters.update(id, (x) => ({ ...x, accountId: next.accountId, identityEmail: next.email }));
  };
  return (
    <View style={{ paddingHorizontal: SPACE.paper, paddingBottom: 8 }}>
      <People
        id={id}
        field="to"
        state={s}
        problem={everyone.length === 0 ? problem : null}
        trailing={
          onToggle ? (
            <View style={{ transform: [{ rotate: "180deg" }], marginRight: -12 }}>
              <IconButton
                testID="fields-close"
                name="down"
                size={16}
                label="Close these fields"
                onPress={onToggle}
              />
            </View>
          ) : null
        }
      />
      <People id={id} field="cc" state={s} />
      <People id={id} field="bcc" state={s} />
      <Line name="From">
        <Pressable
          testID="field-from"
          accessibilityRole="button"
          accessibilityLabel={`From ${s.identityEmail ?? "no address"}`}
          accessibilityHint={senders.length > 1 ? "Changes to the next address" : undefined}
          disabled={senders.length < 2}
          onPress={nextSender}
          style={({ pressed }) => ({
            flex: 1,
            minHeight: SPACE.hit,
            flexDirection: "row",
            alignItems: "center",
            gap: 6,
            opacity: pressed ? 0.5 : 1,
          })}
        >
          <Txt numberOfLines={1} ellipsizeMode="middle" style={{ flexShrink: 1 }}>
            {s.identityEmail ?? "Choose an address"}
          </Txt>
          {senders.length > 1 ? <Glyph name="down" size={11} color={c.faint} strong /> : null}
        </Pressable>
      </Line>
      <Line name="Subject">
        <TextInput
          testID="field-subject"
          accessibilityLabel="Subject"
          value={s.subject}
          onChangeText={(subject) => letters.update(id, (x) => ({ ...x, subject }))}
          placeholder="What it is about"
          placeholderTextColor={c.faint}
          selectionColor={c.ink}
          returnKeyType="done"
          style={[fieldStyle(c.ink, "label"), { flex: 1, height: SPACE.hit }]}
        />
      </Line>
    </View>
  );
}

function Line({ name, children, bad }: { name: string; children: ReactNode; bad?: boolean }) {
  const { c } = useFocus();
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "flex-start",
        borderBottomWidth: 0.5,
        borderBottomColor: bad ? c.alert : c.line,
      }}
    >
      <View style={{ width: 72, minHeight: SPACE.hit, justifyContent: "center" }}>
        <Txt chrome tone="faint">
          {name}
        </Txt>
      </View>
      {children}
    </View>
  );
}

function People({
  id,
  field,
  state,
  problem,
  trailing,
}: {
  id: string;
  field: Field;
  state: ComposeState;
  problem?: string | null;
  trailing?: ReactNode;
}) {
  const { c } = useFocus();
  const mail = useMail();
  const [focused, setFocused] = useState(false);
  const typed = state.pending[field];
  const q = typed.trim();
  const found = useQuery(
    api.contacts.search,
    focused && q.length > 0 && mail.entitled ? { q, limit: 4 } : "skip",
  );
  const taken = new Set([...state.to, ...state.cc, ...state.bcc].map((a) => a.email.toLowerCase()));
  const suggestions = (found ?? []).filter((a) => !taken.has(a.email.toLowerCase()));
  const bad = !focused && parseAddressList(typed).invalid.length > 0;

  const type = (v: string) =>
    letters.update(id, (s) => {
      const next = { ...s, pending: { ...s.pending, [field]: v } };
      return /[,;\n]\s*$/.test(v) ? commitPending(next, field) : next;
    });
  const add = (a: Addr) =>
    letters.update(id, (s) => ({
      ...s,
      [field]: dedupe([...s[field], a]),
      pending: { ...s.pending, [field]: "" },
    }));
  const enter = () => {
    if (suggestions[0] && !q.includes("@")) add(suggestions[0]);
    else letters.update(id, (s) => commitPending(s, field));
  };
  return (
    <Line name={NAMES[field]} bad={bad || !!problem}>
      <View style={{ flex: 1 }}>
        <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: 6 }}>
          {state[field].map((a) => (
            <Pressable
              key={a.email}
              testID={`person-${a.email}`}
              accessibilityRole="button"
              accessibilityLabel={`${a.name ? `${a.name}, ` : ""}${a.email}`}
              accessibilityHint="Removes this person"
              onPress={() => letters.update(id, (s) => removeRecipient(s, field, a.email))}
              style={({ pressed }) => ({
                minHeight: SPACE.hit,
                justifyContent: "center",
                opacity: pressed ? 0.5 : 1,
              })}
            >
              <View
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 8,
                  height: 32,
                  paddingLeft: 12,
                  paddingRight: 10,
                  borderRadius: 16,
                  backgroundColor: c.well,
                }}
              >
                <Txt chrome numberOfLines={1} style={{ maxWidth: 200 }}>
                  {a.name?.trim() || a.email}
                </Txt>
                <Glyph name="close" size={10} color={c.faint} strong />
              </View>
            </Pressable>
          ))}
          <TextInput
            testID={`field-${field}`}
            accessibilityLabel={`${NAMES[field]}: name or address`}
            // A letter for nobody has one question first.
            autoFocus={field === "to" && !taken.size && !q}
            value={typed}
            onChangeText={type}
            onFocus={() => setFocused(true)}
            onBlur={() => {
              setFocused(false);
              letters.update(id, (s) => commitPending(s, field));
            }}
            onSubmitEditing={enter}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="email-address"
            submitBehavior="submit"
            returnKeyType="next"
            placeholder={field === "to" && state.to.length === 0 ? "Name or address" : undefined}
            placeholderTextColor={problem ? c.alert : c.faint}
            selectionColor={c.ink}
            style={[fieldStyle(c.ink, "label"), { flexGrow: 1, flexBasis: 96, width: 96, height: SPACE.hit }]}
          />
        </View>
        {bad ? (
          <Txt size="small" tone="alert" accessibilityRole="alert" style={{ paddingBottom: 8 }}>
            {`“${parseAddressList(typed).invalid[0]}” is not an email address.`}
          </Txt>
        ) : null}
        {focused && q
          ? suggestions.map((a) => (
              <Pressable
                key={a.email}
                testID={`suggest-${a.email}`}
                accessibilityRole="button"
                accessibilityLabel={`${a.name ?? ""} ${a.email}`}
                // Before the field loses the focus and commits what is typed.
                onPressIn={() => add(a)}
                style={({ pressed }) => ({
                  minHeight: SPACE.hit,
                  justifyContent: "center",
                  opacity: pressed ? 0.5 : 1,
                })}
              >
                <Txt numberOfLines={1}>
                  {a.name ?? a.email}
                  {a.name ? <Txt tone="faint">{`  ${a.email}`}</Txt> : null}
                </Txt>
              </Pressable>
            ))
          : null}
      </View>
      {trailing}
    </Line>
  );
}

/** The files that go with the letter. */
export function Files({ id }: { id: string }) {
  const { c } = useFocus();
  const s = useLetter(id);
  const files = s ? attachmentsOf(s) : [];
  const forwards = !!s?.forwardOfMessageId;
  if (files.length === 0 && !forwards) return null;
  return (
    <View style={{ paddingHorizontal: SPACE.paper, paddingTop: 4 }}>
      {forwards ? (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 12, minHeight: SPACE.hit }}>
          <Glyph name="read" size={17} color={c.soft} />
          <Txt testID="forwards" style={{ flex: 1 }}>
            The message you forward goes with it, files included.
          </Txt>
        </View>
      ) : null}
      {files.map((f) => (
        <View
          key={f.key}
          style={{ flexDirection: "row", alignItems: "center", gap: 12, minHeight: SPACE.hit }}
        >
          <Glyph name={f.mimeType.startsWith("image/") ? "image" : "file"} size={17} color={c.soft} />
          <Txt numberOfLines={1} ellipsizeMode="middle" style={{ flexShrink: 1 }}>
            {f.filename}
          </Txt>
          <Txt
            size="small"
            tone={f.status === "error" ? "alert" : "faint"}
            style={{ flex: 1 }}
            numberOfLines={1}
          >
            {f.status === "uploading"
              ? "Uploading"
              : f.status === "error"
                ? (f.error ?? "Upload failed.")
                : fileSize(f.size)}
          </Txt>
          <IconButton
            name="close"
            size={13}
            label={`Remove ${f.filename}`}
            onPress={() => letters.update(id, (x) => removeAttachment(x, f.key))}
            style={{ marginRight: -14 }}
          />
        </View>
      ))}
    </View>
  );
}
