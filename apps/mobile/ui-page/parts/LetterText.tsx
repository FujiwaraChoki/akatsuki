// The answer, or a new letter: who it goes to, what it says and could say instead, the words, and how it came to be. Send is not
// here: it stands beside the line, under the thumb.
import { api } from "@akatsuki/convex";
import { type AppliedSnippet, rankSnippets } from "@akatsuki/mail-model/snippets";
import { useQuery } from "convex/react";
import { type RefObject, useEffect, useState } from "react";
import { Text, View } from "react-native";
import * as haptics from "../../src/lib/haptics";
import { useMail } from "../../src/state/mail";
import { showToast } from "../../src/state/toasts";
import { fileSize } from "../../src/vm/format";
import { usePageState } from "../logic/PageProvider";
import { firstNameOf, listOf, listSome } from "../logic/pilot";
import { snippetAdded, snippetPreview, snippetTyped } from "../logic/snippet";
import { replies } from "../logic/state";
import { useAiChoice } from "../logic/useAiChoice";
import type { LetterView } from "../logic/useLetter";
import { MOTION, usePage } from "../theme";
import { Appear } from "./Appear";
import { ConsentLeaf } from "./ConsentLeaf";
import { Blanks, Editor, type EditorHandle } from "./Editor";
import { LeafBody, LeafLine, useLeaf } from "./Leaf";
import { PeopleLeaf } from "./PeopleLeaf";
import { Inline, Type, Word } from "./Type";

const NO_SNIPPETS: (typeof api.snippets.list)["_returnType"] = [];

/** "a new date" keeps its case, "Ask for a new date" loses its capital inside a sentence. */
const inside = (label: string): string =>
  /^(?:I\b|[A-Z]{2})/.test(label) ? label : label.charAt(0).toLowerCase() + label.slice(1);
/** "Say no, offer a name" is one choice; between commas it would read as two. */
const whole = (label: string): string =>
  label.replace(/, (?=(?:and|or|but|then)\b)/g, " ").replace(/, /g, " and ");

export function LetterText({
  letter,
  editor,
  byline = true,
  placeholder,
  egress,
  onRetry,
  onFocusChange,
  onCaret,
  words,
  room,
}: {
  letter: LetterView;
  editor: RefObject<EditorHandle | null>;
  /** "To Ravi". A new letter has its own. */
  byline?: boolean;
  placeholder: string;
  egress: string | null;
  /** Writes it again after a failure. */
  onRetry: () => void;
  onFocusChange?: (focused: boolean) => void;
  onCaret?: (bottom: number) => void;
  /** More words after "Attach". */
  words?: { title: string; onPress: () => void }[];
  /** Height kept while nothing is written yet, so that nothing jumps when it is. */
  room?: number;
}) {
  const leaf = useLeaf();
  const ai = useAiChoice();
  const [why, setWhy] = useState(false);
  const { key, state, reply: r, files } = letter;
  const mine = r.author === "you";
  const writing = r.status === "writing";
  const empty = !r.text.trim();
  const everyone = state ? [...state.to, ...state.cc, ...state.bcc] : [];
  const to = listSome(everyone.map(firstNameOf), 3);

  // What was asked for is said as long as it runs, and a moment longer would only be noise.
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!writing) return setSlow(false);
    const t = setTimeout(() => setSlow(true), 250);
    return () => clearTimeout(t);
  }, [writing]);

  const { offline } = usePageState();
  const mail = useMail();
  const snippets = useQuery(api.snippets.list, mail.entitled ? {} : "skip") ?? NO_SNIPPETS;
  const put = (a: AppliedSnippet | null) => {
    if (!a) return;
    replies.edit(key, a.text);
    if (a.subject && state?.kind === "new") letter.change((s) => ({ ...s, subject: a.subject ?? s.subject }));
    if (a.missing.length > 0)
      showToast({ id: "snippet", text: `Still to fill in: ${listOf(a.missing.map((m) => `{{${m}}}`))}.` });
  };
  const draft = { subject: state?.subject ?? "", to: state?.to ?? [] };
  const when = () => ({ now: Date.now(), timeZone: mail.timeZone });
  const typed = (t: string) => {
    const a = snippetTyped(r.text, t, snippets, draft, when());
    if (a) put(a);
    else replies.edit(key, t);
  };
  const choose = () =>
    leaf.open(
      <LeafBody title="Which snippet?">
        {rankSnippets(snippets).map((x) => (
          <LeafLine
            key={x._id}
            title={x.name}
            note={snippetPreview(x.bodyHtml)}
            detail={x.shortcut ? `;${x.shortcut}` : null}
            onPress={() => {
              leaf.close();
              put(snippetAdded(r.text, x, draft, when()));
            }}
          />
        ))}
      </LeafBody>,
      { label: "Snippets" },
    );
  const people = () => leaf.open(<PeopleLeaf letterKey={key} />, { label: "Who gets it" });
  const attach = () =>
    leaf.open(
      <LeafBody title="Attach">
        <LeafLine
          title="A photo or video"
          onPress={() => {
            leaf.close();
            void letter.attach("photos");
          }}
        />
        <LeafLine
          title="A file"
          onPress={() => {
            leaf.close();
            void letter.attach("files");
          }}
        />
        {snippets.length > 0 ? <LeafLine title="A snippet" onPress={choose} /> : null}
      </LeafBody>,
      { label: "Attach" },
    );

  return (
    <View>
      {byline ? (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 20 }}>
          <Word
            as="note"
            ink="faint"
            onPress={people}
            accessibilityLabel={to ? `To ${to}. Change who gets it` : "Choose who gets it"}
            style={{ flex: 1 }}
          >
            {mine && !empty
              ? to
                ? `Written by you, to ${to}`
                : "Written by you"
              : to
                ? `To ${to}`
                : "To nobody yet"}
          </Word>
          <History letterKey={key} canUndo={r.canUndo} canRedo={r.canRedo} />
          <ByHand letter={letter} editor={editor} beside={!offline && !!r.error?.retryable} />
        </View>
      ) : null}
      {byline ? <Stances letterKey={key} reply={r} /> : null}

      <View style={{ minHeight: writing && empty ? room : undefined }}>
        {writing ? (
          <Type
            accessibilityLiveRegion="none"
            accessibilityLabel={empty ? "Writing" : r.text}
            ink={r.previous === r.text ? "faint" : "full"}
          >
            {empty ? slow ? <Type ink="faint">Writing.</Type> : " " : <Blanks text={r.text} />}
          </Type>
        ) : r.error && empty && !mine ? null : (
          <Editor
            ref={editor}
            text={r.text}
            onChange={typed}
            held={!mine}
            onFocusChange={onFocusChange}
            onCaret={onCaret}
            placeholder={placeholder}
            label={to ? `Letter to ${to}` : "Letter"}
          />
        )}
      </View>

      {files.map((f) => (
        <View key={f.key} style={{ flexDirection: "row", alignItems: "center", gap: 14, marginTop: 6 }}>
          <Type
            as="note"
            numberOfLines={1}
            style={{ flex: 1 }}
            ink={f.status === "error" ? "accent" : "soft"}
          >
            {f.filename}
          </Type>
          <Type as="note" ink="faint">
            {f.status === "uploading"
              ? "Attaching"
              : f.status === "error"
                ? (f.error ?? "Not attached")
                : fileSize(f.size)}
          </Type>
          <Word
            as="note"
            ink="faint"
            accessibilityLabel={`Remove ${f.filename}`}
            onPress={() => letter.detach(f.key)}
          >
            Remove
          </Word>
        </View>
      ))}

      {r.instruction ? (
        <Type
          as="note"
          ink="faint"
          numberOfLines={1}
          accessibilityLiveRegion="polite"
          style={{ marginTop: 14 }}
        >
          {`Changing it: ${r.instruction}`}
          {"  "}
          <Inline ink="full" onPress={() => replies.stop(key)}>
            Stop
          </Inline>
        </Type>
      ) : null}

      {r.error && !writing ? (
        <Appear duration={MOTION.turn} style={{ marginTop: 14 }}>
          <Type as="past" accessibilityLiveRegion="polite">
            {offline
              ? `There is no connection, so ${empty ? "nothing is written yet" : "the change could not be made"}. `
              : `${empty ? "This could not be written" : "The change could not be made"}. ${r.error.message.replace(/([^.!?])$/, "$1.")} `}
            {r.error.retryable && !empty ? (
              <>
                <Inline
                  onPress={() => {
                    haptics.tick();
                    onRetry();
                  }}
                >
                  Try again
                </Inline>
                .
              </>
            ) : null}
          </Type>
        </Appear>
      ) : null}

      {writing ? null : (
        <Appear style={{ flexDirection: "row", flexWrap: "wrap", columnGap: 24, marginTop: 14 }}>
          {!empty || files.length > 0 || mine ? (
            <Word ink="soft" onPress={attach}>
              Attach
            </Word>
          ) : null}
          {words?.map((w) => (
            <Word key={w.title} ink="soft" onPress={w.onPress}>
              {w.title}
            </Word>
          ))}
        </Appear>
      )}

      {ai.why && ai.offer && !mine ? (
        <Type as="note" ink="faint" style={{ marginTop: 8 }}>
          {"Akatsuki can write the answer for you. "}
          <Inline ink="full" onPress={() => leaf.open(<ConsentLeaf />, { label: "Turn on Akatsuki" })}>
            {ai.offer}
          </Inline>
        </Type>
      ) : null}
      {!mine && !empty && !writing && egress && r.status !== "off" ? (
        <Type as="note" ink="faint" style={{ marginTop: 8 }} onPress={() => setWhy((x) => !x)}>
          {why
            ? `${egress}. Akatsuki wrote this from the conversation, from how you write, and from what it remembers about you.`
            : `${egress}.`}
        </Type>
      ) : null}
    </View>
  );
}

/**
 * What this answer says and what it could say instead, as one sentence over the letter: the chosen one in full ink, the
 * others underlined. It keeps its place and its order, so that choosing moves nothing but the words of the letter.
 */
function Stances({ letterKey, reply: r }: { letterKey: string; reply: LetterView["reply"] }) {
  const p = usePage();
  if (r.author === "you" || r.stances.length < 2 || (r.error && !r.text.trim())) return null;
  const last = r.stances.length - 1;
  return (
    <Appear style={{ paddingTop: 2, paddingBottom: 16 }}>
      <Type as="past" ink="faint">
        {r.stances.map((s, i) => {
          const on = i === r.chosen;
          return (
            <Type as="past" ink="faint" key={s.label}>
              {i === 0 ? "" : i === last ? (last === 1 ? " or " : ", or ") : ", "}
              <Text
                accessibilityRole="button"
                accessibilityState={{ selected: on }}
                accessibilityHint={on ? undefined : "Changes the letter to this"}
                onPress={() => {
                  if (on || r.status === "writing") return;
                  haptics.tick();
                  replies.choose(letterKey, i);
                }}
                style={
                  on
                    ? { color: p.ink.full }
                    : {
                        color: p.ink.faint,
                        textDecorationLine: "underline",
                        textDecorationColor: p.thread,
                      }
                }
              >
                {whole(i === 0 ? s.label : inside(s.label))}
              </Text>
            </Type>
          );
        })}
        .
      </Type>
    </Appear>
  );
}

/** The visible second choice of every letter Akatsuki writes, always at the top right of it. */
export function ByHand({
  letter,
  editor,
  beside = true,
}: {
  letter: LetterView;
  editor: RefObject<EditorHandle | null>;
  /** After a failure that trying again cannot help, the crimson button says this already. */
  beside?: boolean;
}) {
  const { key, reply: r } = letter;
  const mine = r.author === "you";
  const failed = !mine && r.status === "error" && !r.text.trim();
  if (failed && !beside) return null;
  if (!failed && !r.hasAkatsuki && (mine || r.status === "off")) return null;
  return (
    <Word
      as="note"
      ink="full"
      onPress={() => {
        haptics.tick();
        if (mine) return replies.letAkatsukiWrite(key);
        replies.writeMyself(key);
        setTimeout(() => editor.current?.focus(), 60);
      }}
    >
      {mine ? "Let Akatsuki write it" : "Write it myself"}
    </Word>
  );
}

export function History({
  letterKey,
  canUndo,
  canRedo,
}: {
  letterKey: string;
  canUndo: boolean;
  canRedo: boolean;
}) {
  return (
    <>
      {canUndo ? (
        <Word as="note" onPress={() => replies.undo(letterKey)}>
          Undo
        </Word>
      ) : null}
      {canRedo ? (
        <Word as="note" onPress={() => replies.redo(letterKey)}>
          Redo
        </Word>
      ) : null}
    </>
  );
}
