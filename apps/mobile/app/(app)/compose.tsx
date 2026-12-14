// Compose, reply, forward (§7.3, §10.1–10.3). Autosave every 2 s to the provider draft through the worker; the local
// copy in SQLite lets Undo reopen the composer. Send closes at once with "Sending… Undo"; Send later schedules.
// Writing help (§12): Write with AI and Rewrite stream into the body with Undo; Dictate records and transcribes
// with the user's dictation route; snippets insert from a picker or by typing `;shortcut` (D-295). Each completed edit can be undone.

import { AiFeatureError, writeVars } from "@akatsuki/ai";
import { finishSignOff, senderName } from "@akatsuki/ai/sender";
import type { Id } from "@akatsuki/convex";
import { api } from "@akatsuki/convex";
import { applySnippet, snippetForTrigger, snippetTrigger } from "@akatsuki/mail-model/snippets";
import { formatKeys, getShortcut, keysFor } from "@akatsuki/shortcuts";
import { WireError } from "@akatsuki/wire";
import { useMutation, useQuery } from "convex/react";
import { LinearGradient } from "expo-linear-gradient";
import { router, useLocalSearchParams, usePreventRemove } from "expo-router";
import { type RefObject, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Alert,
  Keyboard,
  type KeyboardEvent,
  type LayoutChangeEvent,
  Platform,
  Pressable,
  ScrollView,
  type ScrollViewInstance,
  StyleSheet,
  type TextInputInstance,
  useWindowDimensions,
  View,
  type ViewInstance,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ActionMenu } from "../../src/components/ActionMenu";
import { ComposeAiSheet } from "../../src/components/ComposeAiSheet";
import { DictationSheet } from "../../src/components/DictationSheet";
import { Glass, GlassGroup } from "../../src/components/Glass";
import { HeaderButton } from "../../src/components/Header";
import { Icon } from "../../src/components/Icon";
import { SenderAvatar } from "../../src/components/SenderAvatar";
import { SheetModal } from "../../src/components/SheetModal";
import { type SnippetRow, SnippetSheet } from "../../src/components/SnippetSheet";
import { TimePicker } from "../../src/components/TimePicker";
import { Toolbar, ToolbarButton } from "../../src/components/Toolbar";
import { AppTextInput, Button, Chip, NO_OUTLINE, Screen, Spinner, Txt } from "../../src/components/ui";
import { aiStatusText, streamTextFeature, useAiEnv } from "../../src/lib/ai";
import {
  type PickedFile,
  pendingAttachment,
  pickDocuments,
  pickPhotos,
  uploadPicked,
} from "../../src/lib/attachments";
import { cachedBody } from "../../src/lib/bodies";
import { convex, requireWorker } from "../../src/lib/clients";
import { kvDelete, kvGet } from "../../src/lib/db";
import { getDeviceId } from "../../src/lib/device";
import { errorText } from "../../src/lib/errors";
import { newClientId } from "../../src/lib/ids";
import { useMemory } from "../../src/lib/memory";
import { useKeyboard, useShortcuts } from "../../src/state/keyboard";
import { useMail } from "../../src/state/mail";
import {
  composeKey,
  reopenCompose,
  saveLocalCompose,
  startSend,
  toDraftContent,
} from "../../src/state/sendQueue";
import { showToast } from "../../src/state/toasts";
import { useTheme } from "../../src/theme/ThemeProvider";
import { correspondentsFor, personOf, threadPeople } from "../../src/vm/assistant";
import {
  type Addr,
  AUTOSAVE_MS,
  addAttachment,
  attachmentsOf,
  type ComposeState,
  commitPending,
  composeFromThread,
  draftSignature,
  editRecipient,
  emptyCompose,
  hasCcOrBcc,
  isBlank,
  parseAddress,
  removeAttachment,
  removeRecipient,
  updateAttachment,
  validateCompose,
} from "../../src/vm/compose";
import {
  type AiEdit,
  bodyWithAi,
  type RewriteStyle,
  rewriteEdit,
  rewriteRange,
  writeEdit,
} from "../../src/vm/composeAi";
import { insertTranscript } from "../../src/vm/dictation";
import {
  completeProviderDraft,
  type DraftProgress,
  draftRevision,
  draftStatusText,
} from "../../src/vm/draftStatus";
import { displayName, fileSize } from "../../src/vm/format";
import { focusedFieldOffset, sheetKeyboardInset } from "../../src/vm/keyboardLayout";
import { sendLaterPresets } from "../../src/vm/snooze";
import { threadForAi } from "../../src/vm/threadAi";

type Field = "to" | "cc" | "bcc";
type ComposeField = Field | "subject" | "body";

// Measure in window coordinates so a centered iPad sheet only moves by the
// overlapping part of the keyboard. Its frame also changes between input types.
function useSheetKeyboard() {
  const frame = useRef<ViewInstance>(null);
  const [overlap, setOverlap] = useState(0);
  const measurement = useRef(0);
  const update = useCallback((event?: KeyboardEvent) => {
    if (Platform.OS !== "ios") return;
    const keyboard = event?.endCoordinates ?? Keyboard.metrics();
    if (!keyboard) return;
    const id = ++measurement.current;
    frame.current?.measureInWindow((_, top, _width, height) => {
      if (id !== measurement.current) return;
      if (event?.duration) Keyboard.scheduleLayoutAnimation(event);
      setOverlap(sheetKeyboardInset({ y: top, height }, keyboard));
    });
  }, []);
  useEffect(() => {
    if (Platform.OS !== "ios") return;
    const show = Keyboard.addListener("keyboardWillShow", update);
    const change = Keyboard.addListener("keyboardWillChangeFrame", update);
    const shown = Keyboard.addListener("keyboardDidShow", () => update());
    const hide = Keyboard.addListener("keyboardWillHide", (event) => {
      measurement.current++;
      Keyboard.scheduleLayoutAnimation(event);
      setOverlap(0);
    });
    return () => {
      show.remove();
      change.remove();
      shown.remove();
      hide.remove();
    };
  }, [update]);
  return { frame, overlap, update };
}

/** Continue the toolbar background behind the rounded corners of the docked keyboard.
 * This layer spans the entire screen, including the Duo's side safe area. */
function KeyboardBackdrop({ height }: { height: number }) {
  const t = useTheme();
  if (!height) return null;
  const base = t.mode === "dark" ? "#25262A" : "#E2E3E9";
  return (
    <View pointerEvents="none" style={{ position: "absolute", left: 0, right: 0, bottom: 0 }}>
      <LinearGradient colors={[t.colors.background, base]} style={{ height: 84 }} />
      <View style={{ height, backgroundColor: base }} />
    </View>
  );
}

function ComposeAction({
  label,
  onPress,
  disabled = false,
  hint,
}: {
  label: "Send" | "Close";
  onPress: () => void;
  disabled?: boolean;
  hint?: string;
}) {
  const t = useTheme();
  const primary = label === "Send" && !disabled;
  return (
    <Glass
      interactive={!disabled}
      tintColor={primary ? t.colors.accent : undefined}
      style={{ borderRadius: 22 }}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityHint={hint}
        accessibilityState={{ disabled }}
        onPress={onPress}
        disabled={disabled}
        style={({ pressed }) => ({
          width: 44,
          height: 44,
          alignItems: "center",
          justifyContent: "center",
          opacity: pressed || disabled ? 0.55 : 1,
        })}
      >
        <Icon
          name={label === "Send" ? "arrow-up" : "close"}
          size={label === "Send" ? 22 : 19}
          strokeWidth={2}
          color={primary ? t.colors.onAccent : t.colors.text}
        />
      </Pressable>
    </Glass>
  );
}

function RecipientField({
  field,
  label,
  state,
  setState,
  onFocus,
  onNext,
  onLayout,
  inputRef,
  autoFocus,
}: {
  field: Field;
  label: string;
  state: ComposeState;
  setState: (f: (s: ComposeState) => ComposeState) => void;
  onFocus: () => void;
  onNext: () => void;
  onLayout: (event: LayoutChangeEvent) => void;
  inputRef: RefObject<TextInputInstance | null>;
  autoFocus?: boolean;
}) {
  const t = useTheme();
  const [checked, setChecked] = useState(false);
  const invalid = checked && !!state.pending[field].trim();
  const commit = () => {
    setChecked(true);
    setState((s) => commitPending(s, field));
  };
  function inspect(a: Addr) {
    const remove = {
      text: "Remove recipient",
      style: "destructive" as const,
      onPress: () => setState((s) => removeRecipient(s, field, a.email)),
    };
    const cancel = { text: "Cancel", style: "cancel" as const };
    if (Platform.OS === "web") {
      if (window.confirm(`Remove ${a.email}?`)) remove.onPress();
      return;
    }
    if (Platform.OS !== "ios") {
      Alert.alert(a.name ?? "Recipient", a.email, [cancel, remove]);
      return;
    }
    Alert.prompt(
      "Edit recipient",
      a.name,
      [
        cancel,
        remove,
        {
          text: "Save",
          onPress: (value) => {
            const address = parseAddress(value ?? "");
            if (!address) {
              showToast({
                id: "recipient-error",
                text: "Invalid email. Kept the original address.",
                tone: "error",
              });
              return;
            }
            setState((s) => editRecipient(s, field, a.email, address));
          },
        },
      ],
      "plain-text",
      a.email,
      "email-address",
    );
  }

  return (
    <View
      onLayout={onLayout}
      style={{
        flexDirection: "row",
        alignItems: "flex-start",
        gap: 6,
        marginHorizontal: 20,
        paddingVertical: 5,
        minHeight: 54,
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: invalid ? t.colors.accentText : t.colors.borderSubtle,
      }}
    >
      <Pressable
        accessible={false}
        hitSlop={6}
        onPress={() => inputRef.current?.focus()}
        style={{ minWidth: 32, minHeight: 44, justifyContent: "center" }}
      >
        <Txt variant="reading" tone="muted">
          {label}
        </Txt>
      </Pressable>
      <View style={{ flex: 1, flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: 4 }}>
        {state[field].map((a) => (
          <Pressable
            key={a.email}
            accessibilityRole="button"
            accessibilityLabel={a.name ? `${a.name}, ${a.email}` : a.email}
            accessibilityHint={Platform.OS === "ios" ? "Edit or remove recipient" : "Review recipient"}
            onPress={() => inspect(a)}
            style={({ pressed }) => ({
              minHeight: 44,
              maxWidth: "86%",
              justifyContent: "center",
              opacity: pressed ? 0.5 : 1,
            })}
          >
            <View
              style={{
                alignItems: "center",
                flexDirection: "row",
                backgroundColor: t.colors.surface,
                borderRadius: t.radius.full,
                padding: 3,
                paddingRight: 9,
                gap: 6,
              }}
            >
              <SenderAvatar name={displayName(a)} email={a.email} size={26} />
              <Txt variant="body" numberOfLines={1} ellipsizeMode="middle" style={{ flexShrink: 1 }}>
                {a.name?.trim() ? displayName(a) : a.email}
              </Txt>
              <Icon name="chevron-down" size={10} color={t.colors.muted} />
            </View>
          </Pressable>
        ))}
        <AppTextInput
          ref={inputRef}
          accessibilityLabel={`${label} recipients`}
          value={state.pending[field]}
          onChangeText={(v) => {
            const separated = /[,;\n]\s*$/.test(v);
            setChecked(separated);
            setState((s) => {
              const next = { ...s, pending: { ...s.pending, [field]: v } };
              return separated ? commitPending(next, field) : next;
            });
          }}
          onBlur={commit}
          onSubmitEditing={() => {
            commit();
            if (!commitPending(state, field).pending[field].trim()) onNext();
          }}
          onFocus={onFocus}
          autoFocus={autoFocus}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="email-address"
          textContentType="emailAddress"
          submitBehavior="submit"
          returnKeyType="next"
          placeholder={field === "to" && !state.to.length ? "Email address" : undefined}
          placeholderTextColor={t.colors.muted}
          selectionColor={t.colors.dawn}
          cursorColor={t.colors.dawn}
          style={[
            t.text.reading,
            { flex: 1, minWidth: state.pending[field] ? 92 : 16, minHeight: 44, color: t.colors.text },
            NO_OUTLINE,
          ]}
        />
        {invalid ? (
          <Txt
            variant="meta"
            tone="error"
            accessibilityRole="alert"
            style={{ width: "100%", paddingBottom: 4 }}
          >
            Enter a valid email address.
          </Txt>
        ) : null}
      </View>
      {field === "to" && !hasCcOrBcc(state) ? (
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: state.showCcBcc }}
          accessibilityLabel={state.showCcBcc ? "Hide Cc and Bcc" : "Show Cc and Bcc"}
          onPress={() => setState((s) => ({ ...s, showCcBcc: !s.showCcBcc }))}
          style={{ minHeight: 44, marginLeft: "auto", flexDirection: "row", alignItems: "center", gap: 5 }}
        >
          <Txt variant="meta" tone="tertiary">
            Cc, Bcc
          </Txt>
          <Icon name={state.showCcBcc ? "chevron-up" : "chevron-down"} size={12} color={t.colors.muted} />
        </Pressable>
      ) : null}
    </View>
  );
}

export default function Compose() {
  const t = useTheme();
  const mail = useMail();
  const keyboard = useKeyboard();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{
    kind?: string;
    threadId?: string;
    restore?: string;
    body?: string;
  }>();
  const kind =
    params.kind === "reply" || params.kind === "replyAll" || params.kind === "forward" ? params.kind : null;
  const thread = useQuery(
    api.mail.getThread,
    kind && params.threadId ? { threadId: params.threadId as Id<"threads"> } : "skip",
  );
  const discardDraft = useMutation(api.drafts.discard);
  const [state, setStateRaw] = useState<ComposeState | null>(null);
  const [focus, setFocus] = useState<ComposeField>("to");
  const to = useRef<TextInputInstance>(null);
  const cc = useRef<TextInputInstance>(null);
  const bcc = useRef<TextInputInstance>(null);
  const subject = useRef<TextInputInstance>(null);
  const body = useRef<TextInputInstance>(null);
  const sheetKeyboard = useSheetKeyboard();
  const { width, height, fontScale } = useWindowDimensions();
  const short = height - sheetKeyboard.overlap < 300;
  const scroll = useRef<ScrollViewInstance>(null);
  const scrollY = useRef(0);
  const [viewportHeight, setViewportHeight] = useState(0);
  const selection = useRef({ start: 0, end: 0 });
  const stateRef = useRef<ComposeState | null>(null);
  const fields = useRef<Partial<Record<ComposeField, { y: number; height: number }>>>({});
  // Changing fields with Next leaves the keyboard open. Scroll only enough to show
  // the focused field, including after recipients wrap or the keyboard resizes.
  const revealField = useCallback(() => {
    const box = fields.current[focus];
    if (!box) return;
    // UIKit reveals the tapped line. Wrapping text earlier in a long draft
    // must not pull the viewport back to the bottom on each layout change.
    if (focus === "body" && selection.current.end < (stateRef.current?.text.length ?? 0)) return;
    const y = focusedFieldOffset(box, scrollY.current, viewportHeight);
    if (Math.abs(y - scrollY.current) > 1) scroll.current?.scrollTo({ y, animated: true });
  }, [focus, viewportHeight]);
  useEffect(revealField, [revealField]);
  const fieldLayout = (field: ComposeField) => (e: LayoutChangeEvent) => {
    fields.current[field] = e.nativeEvent.layout;
    if (field === focus) revealField();
  };
  const [later, setLater] = useState(false);
  const [fromMenu, setFromMenu] = useState(false);
  const [attachMenu, setAttachMenu] = useState(false);
  const [draftProgress, setDraftProgress] = useState<DraftProgress | null>(null);
  const [sheet, setSheet] = useState<null | "more" | "ai" | "snippets" | "dictate">(null);
  const [aiRun, setAiRun] = useState<{ edit: AiEdit; controller: AbortController } | null>(null);
  const [aiUndo, setAiUndo] = useState<string | null>(null);
  const [forcedSelection, setForcedSelection] = useState<{ start: number; end: number } | null>(null);
  const [cursorAt, setCursorAt] = useState(0);
  const ai = useAiEnv();
  const memory = useMemory();
  const snippets = useQuery(api.snippets.list, mail.entitled ? {} : "skip") as SnippetRow[] | undefined;
  const markSnippetUsed = useMutation(api.snippets.markUsed);
  const deviceId = useRef<string | null>(null);
  const savedSig = useRef<string>("");
  const syncingRevision = useRef<string | null>(null);
  const restoredRevision = useRef<string | null>(null);

  const setState = useCallback((f: (s: ComposeState) => ComposeState) => {
    setStateRaw((s) => {
      const next = s ? f(s) : s;
      stateRef.current = next;
      return next;
    });
  }, []);

  useEffect(() => {
    getDeviceId().then((id) => {
      deviceId.current = id;
    });
  }, []);

  // Initial state: a restored local copy, a reply/forward built from the thread, or a new message.
  useEffect(() => {
    if (state) return;
    if (params.restore) {
      kvGet<ComposeState>(composeKey(params.restore)).then((saved) => {
        const s =
          saved ??
          emptyCompose(
            newClientId(),
            mail.defaultIdentity?.accountId ?? null,
            mail.defaultIdentity?.email ?? null,
          );
        stateRef.current = s;
        if (saved) {
          restoredRevision.current = draftRevision(saved);
          setDraftProgress({ revision: restoredRevision.current, phase: "local" });
        }
        setStateRaw(s);
      });
      return;
    }
    if (kind) {
      if (!thread) return;
      const identity =
        mail.identities.find((i) => i.accountId === thread.account._id && i.isDefault) ??
        mail.identities.find((i) => i.accountId === thread.account._id);
      const s = composeFromThread(kind, {
        clientDraftId: newClientId(),
        threadId: params.threadId!,
        subject: thread.thread.subject,
        messages: thread.messages,
        selfEmails: mail.selfEmails,
        identityEmail: identity?.email ?? thread.account.email,
      });
      // A suggested reply (thread AI, D-408) or the text of Home's inline reply ("Open in composer") starts the
      // body; the user edits it before sending.
      if (params.body && kind !== "forward")
        s.text = `${params.body.slice(0, 20_000)}${s.text ? `\n\n${s.text}` : ""}`;
      stateRef.current = s;
      setStateRaw(s);
      setFocus(kind === "forward" ? "to" : "body");
      return;
    }
    const s = emptyCompose(
      newClientId(),
      mail.defaultIdentity?.accountId ?? null,
      mail.defaultIdentity?.email ?? null,
    );
    stateRef.current = s;
    setStateRaw(s);
  }, [
    state,
    params.restore,
    params.threadId,
    params.body,
    kind,
    thread,
    mail.defaultIdentity,
    mail.identities,
    mail.selfEmails,
  ]);

  // A new message opened before the identities query answered (a cold start or a deep link) gets its From once
  // they arrive.
  useEffect(() => {
    const id = mail.defaultIdentity;
    if (!id || !state || state.kind !== "new" || state.accountId) return;
    setState((s) => (s.accountId ? s : { ...s, accountId: id.accountId as string, identityEmail: id.email }));
  }, [mail.defaultIdentity, state, setState]);

  const revision = useMemo(() => (state ? draftRevision(state) : ""), [state]);
  const draftStatus = draftStatusText(revision, draftProgress);

  const save = useCallback(
    async (onStored?: (synced: boolean) => void): Promise<void> => {
      const s = stateRef.current;
      if (!s || isBlank(s)) return;
      const revision = draftRevision(s);
      const finish = (phase: DraftProgress["phase"]) =>
        setDraftProgress((p) => (p?.revision === revision ? { revision, phase } : p));
      setDraftProgress({ revision, phase: "saving" });
      try {
        await saveLocalCompose(s);
      } catch {
        finish("failed");
        return;
      }
      const sig = draftSignature(s);
      const complete = completeProviderDraft(s);
      const synced = sig === savedSig.current;
      // Close after the local write, without waiting on the network or losing newer edits.
      if (onStored && stateRef.current && draftRevision(stateRef.current) === revision)
        onStored(synced && complete);
      if (synced || !s.accountId || !s.identityEmail || !deviceId.current) {
        finish(synced && complete ? "synced" : "local");
        return;
      }
      // Closing during autosave must not submit the same provider version twice.
      if (syncingRevision.current === revision) return;
      syncingRevision.current = revision;
      try {
        const saved = await requireWorker().putDraft(s.clientDraftId, {
          baseVersion: s.baseVersion,
          draft: toDraftContent(s),
          deviceId: deviceId.current,
        });
        savedSig.current = sig;
        setState((cur) => ({ ...cur, baseVersion: saved.version }));
        finish(complete ? "synced" : "local");
      } catch (err) {
        finish("local");
        // Another device saved this draft meanwhile: keep this text and write over it next time (D-336).
        if (
          err instanceof WireError &&
          err.code === "draft_version_conflict" &&
          typeof err.version === "number"
        ) {
          const version = err.version;
          savedSig.current = "";
          setState((cur) => ({ ...cur, baseVersion: version }));
        }
      } finally {
        if (syncingRevision.current === revision) syncingRevision.current = null;
      }
    },
    [setState],
  );

  // Autosave (§10.1): 2 s after the last change.
  useEffect(() => {
    if (revision === restoredRevision.current) return;
    restoredRevision.current = null;
    if (!revision || aiRun) return;
    const id = setTimeout(() => {
      void save();
    }, AUTOSAVE_MS);
    return () => clearTimeout(id);
  }, [revision, save, aiRun]);

  const contactQuery =
    state && (focus === "to" || focus === "cc" || focus === "bcc") ? state.pending[focus].trim() : "";
  const contacts = useQuery(
    api.contacts.search,
    contactQuery.length >= 1 && mail.entitled ? { q: contactQuery, limit: 6 } : "skip",
  );

  const problems = useMemo(() => (state ? validateCompose(state) : { errors: [], warnings: [] }), [state]);

  /** Set before the composer closes itself, so the swipe-down prompt below stays out of the way. */
  const leaving = useRef(false);

  const keepDraft = useCallback(
    (proceed: () => void) => {
      const s = stateRef.current;
      if (!s || isBlank(s)) return proceed();
      void save((synced) => {
        if (leaving.current) return;
        leaving.current = true;
        proceed();
        showToast({
          id: `draft:${s.clientDraftId}`,
          text: synced ? "Draft saved" : "Draft saved on this device",
          actions: synced ? undefined : [{ label: "Reopen", run: () => reopenCompose(s.clientDraftId) }],
        });
      });
    },
    [save],
  );

  const dropDraft = useCallback(() => {
    const s = stateRef.current;
    if (!s) return;
    kvDelete(composeKey(s.clientDraftId)).catch(() => {});
    if (s.baseVersion > 0)
      discardDraft({ clientOpId: newClientId(), clientDraftId: s.clientDraftId }).catch(() => {});
    showToast({ id: `draft:${s.clientDraftId}`, text: "Draft discarded" });
  }, [discardDraft]);

  /** Closes the composer without the prompt (set once the prevention hook below exists). */
  const leaveRef = useRef<() => void>(() => router.back());

  const close = useCallback(() => {
    keepDraft(() => leaveRef.current());
  }, [keepDraft]);

  const discard = useCallback(() => {
    const s = stateRef.current;
    if (!s || isBlank(s)) return leaveRef.current();
    const confirm = () => {
      leaveRef.current();
      dropDraft();
    };
    if (Platform.OS === "web") {
      if (window.confirm("Discard this draft?")) confirm();
      return;
    }
    Alert.alert("Discard this draft?", undefined, [
      { text: "Keep editing", style: "cancel" },
      { text: "Discard", style: "destructive", onPress: confirm },
    ]);
  }, [dropDraft]);

  // Swiping down (iOS) or Back (Android) with something written asks what to do with the draft.
  const dirty = Platform.OS !== "web" && !!state && !isBlank(state);
  const disablePrevention = usePreventRemove(dirty, ({ repeat }) => {
    if (leaving.current) return repeat();
    Alert.alert("Keep this draft?", "You can keep your changes or discard them.", [
      {
        text: "Discard",
        style: "destructive",
        onPress: () => {
          leaving.current = true;
          dropDraft();
          repeat();
        },
      },
      {
        text: "Keep draft",
        onPress: () => keepDraft(repeat),
      },
      { text: "Keep editing", style: "cancel" },
    ]);
  });
  const leave = useCallback(() => {
    leaving.current = true;
    disablePrevention();
    router.back();
  }, [disablePrevention]);
  leaveRef.current = leave;

  const send = useCallback(
    (sendAt?: number) => {
      const s = stateRef.current;
      if (!s || !deviceId.current || aiRun || leaving.current) return;
      const p = validateCompose(s);
      if (p.errors.length > 0) {
        showToast({ id: "compose-error", text: p.errors[0]!, tone: "error" });
        return;
      }
      const go = () => {
        let committed = s;
        for (const f of ["to", "cc", "bcc"] as const) committed = commitPending(committed, f);
        startSend(committed, {
          deviceId: deviceId.current!,
          undoSeconds: mail.prefs?.undoSendSeconds ?? 10,
          timeZone: mail.timeZone,
          ...(sendAt !== undefined ? { sendAt } : {}),
        });
        leaveRef.current();
      };
      if (p.warnings.includes("The subject is empty."))
        Alert.alert("Send without a subject?", undefined, [
          { text: "Cancel", style: "cancel" },
          { text: "Send", onPress: go },
        ]);
      else go();
    },
    [mail.prefs?.undoSendSeconds, mail.timeZone, aiRun],
  );

  // Attachments (§10.4): each picked file shows at once as "Uploading…" and joins the draft once the worker has it.
  const attach = useCallback(
    async (pick: () => Promise<PickedFile[]>) => {
      let picked: PickedFile[];
      try {
        picked = await pick();
      } catch {
        showToast({ id: "attach", text: "Could not open the picker.", tone: "error" });
        return;
      }
      for (const f of picked) {
        const a = pendingAttachment(f);
        setState((s) => addAttachment(s, a));
        if (a.status !== "uploading") continue;
        uploadPicked(f)
          .then((uploadId) => setState((s) => updateAttachment(s, a.key, { status: "ready", uploadId })))
          .catch((err: unknown) =>
            setState((s) =>
              updateAttachment(s, a.key, {
                status: "error",
                error: err instanceof WireError ? err.message : "Upload failed.",
              }),
            ),
          );
      }
    },
    [setState],
  );

  // ───────────── snippets (D-295) ─────────────
  const insertSnippet = useCallback(
    (snippet: SnippetRow, range?: { start: number; end: number }) => {
      const cur = stateRef.current;
      if (!cur) return;
      const at = range ?? selection.current;
      const r = applySnippet(snippet, cur, at, { now: Date.now(), timeZone: mail.timeZone });
      setState((s) => ({ ...s, text: r.text, ...(r.subject ? { subject: r.subject } : {}) }));
      selection.current = { start: r.cursor, end: r.cursor };
      setCursorAt(r.cursor);
      setForcedSelection({ start: r.cursor, end: r.cursor });
      setFocus("body");
      markSnippetUsed({ snippetId: snippet._id as Id<"snippets"> }).catch(() => {});
      if (r.missing.length > 0)
        showToast({
          id: "snippet-vars",
          text: `Fill in ${r.missing.map((v) => `{{${v}}}`).join(", ")}.`,
        });
    },
    [mail.timeZone, setState, markSnippetUsed],
  );

  // ───────────── write with AI, rewrite (§12.1) ─────────────
  const aiProblem = useCallback((problem: string) => {
    showToast({
      id: "compose-ai",
      text: problem,
      tone: "error",
      actions: [{ label: "Open AI settings", run: () => router.push("/settings/ai") }],
    });
  }, []);

  const sender =
    ai.userName ||
    senderName(
      mail.identities.find((i) => i.accountId === state?.accountId && i.email === state?.identityEmail)?.name,
    );
  const runAiEdit = useCallback(
    async (
      feature: "write" | "rewrite",
      edit: AiEdit,
      vars: () => Promise<Record<string, unknown>>,
    ): Promise<void> => {
      let status: Awaited<ReturnType<typeof ai.check>>;
      try {
        status = await ai.check(feature);
      } catch (e) {
        aiProblem(errorText(e));
        return;
      }
      if (status !== "ready") {
        aiProblem(aiStatusText(status));
        return;
      }
      aiRun?.controller.abort();
      const controller = new AbortController();
      setAiRun({ edit, controller });
      setAiUndo(null);
      try {
        const ctx = await ai.context(controller.signal);
        const final = await streamTextFeature(feature, await vars(), ctx, (out) => {
          if (!controller.signal.aborted) setState((s) => ({ ...s, text: bodyWithAi(edit, out) }));
        });
        if (controller.signal.aborted) return;
        const text = feature === "write" ? finishSignOff(final, sender) : final;
        const body = bodyWithAi(edit, text.trim() ? text.trimEnd() : text);
        setState((s) => ({ ...s, text: body }));
        setAiUndo(edit.before);
      } catch (e) {
        if (controller.signal.aborted) return;
        setState((s) => ({ ...s, text: edit.before }));
        aiProblem(e instanceof AiFeatureError ? e.message : errorText(e));
      } finally {
        setAiRun((cur) => (cur?.controller === controller ? null : cur));
      }
    },
    [ai, aiRun, aiProblem, setState, sender],
  );

  /** The conversation a reply answers, as a transcript from bodies already on this phone (else snippets). */
  const replyTranscript = useCallback(async () => {
    const s = stateRef.current;
    if (!s?.threadId || !convex) return null;
    const detail = await convex
      .query(api.mail.getThread, { threadId: s.threadId as Id<"threads"> })
      .catch(() => null);
    if (!detail) return null;
    const msgs = detail.messages.filter((m) => !m.isDraft);
    const persist = mail.prefs?.cacheBodiesOnDevice ?? true;
    const bodies = await Promise.all(msgs.map((m) => cachedBody(m._id as string, persist).catch(() => null)));
    return {
      thread: threadForAi(
        msgs.map((m) => ({ from: m.from ?? null, to: m.to, cc: m.cc, date: m.date, snippet: m.snippet })),
        (i) => bodies[i] ?? null,
        mail.timeZone,
      ),
      people: threadPeople(msgs, mail.selfEmails),
    };
  }, [mail.prefs?.cacheBodiesOnDevice, mail.timeZone, mail.selfEmails]);

  /** The people the message is for, with what the account knows about them (the `<about_user>` block, §12.8). */
  const correspondents = useCallback(
    async (threadPeopleList: { name?: string | null; email: string }[] | null) => {
      const s = stateRef.current;
      const people =
        threadPeopleList && threadPeopleList.length > 0
          ? threadPeopleList
          : threadPeople([{ to: [...(s?.to ?? []), ...(s?.cc ?? [])] }], mail.selfEmails);
      if (people.length === 0 || !convex) return [];
      const rows = await convex
        .query(api.vault.correspondents, { emails: people.map((p) => p.email) })
        .catch(() => null);
      return correspondentsFor(people, rows);
    },
    [mail.selfEmails],
  );

  const write = useCallback(
    (instruction: string) => {
      const s = stateRef.current;
      if (!s) return;
      setSheet(null);
      void runAiEdit("write", writeEdit(s.text), async () => {
        const reply = await replyTranscript();
        return writeVars({
          instruction,
          thread: reply?.thread ?? null,
          draft: s.text.trim() ? s.text : null,
          person: personOf(sender, mail.selfEmails),
          memory: memory.memory,
          correspondents: await correspondents(reply?.people ?? null),
        });
      });
    },
    [runAiEdit, sender, mail.selfEmails, memory.memory, replyTranscript, correspondents],
  );

  const rewrite = useCallback(
    (style: RewriteStyle) => {
      const s = stateRef.current;
      if (!s) return;
      const range = rewriteRange(s.text, selection.current);
      setSheet(null);
      if (!range) return;
      void runAiEdit("rewrite", rewriteEdit(s.text, range), async () => ({
        text: range.text,
        style,
        voice: memory.memory?.voice || null,
      }));
    },
    [runAiEdit, memory.memory?.voice],
  );

  const stopAi = useCallback(() => {
    if (!aiRun) return;
    aiRun.controller.abort();
    setState((s) => ({ ...s, text: aiRun.edit.before }));
    setAiRun(null);
  }, [aiRun, setState]);

  const undoAi = useCallback(() => {
    if (aiUndo === null) return;
    const before = aiUndo;
    setState((s) => ({ ...s, text: before }));
    setAiUndo(null);
  }, [aiUndo, setState]);

  // ───────────── dictation (§12.1) ─────────────
  const insertDictation = useCallback(
    (text: string) => {
      const cur = stateRef.current;
      if (!cur) return;
      const r = insertTranscript(cur.text, selection.current, text);
      setState((s) => ({ ...s, text: r.text }));
      selection.current = { start: r.cursor, end: r.cursor };
      setCursorAt(r.cursor);
      setForcedSelection({ start: r.cursor, end: r.cursor });
      setFocus("body");
    },
    [setState],
  );

  function focusRecipient(field: "cc" | "bcc") {
    setState((s) => ({ ...s, showCcBcc: true }));
    setFocus(field);
    // Already mounted fields need an explicit focus. New ones use autoFocus.
    (field === "cc" ? cc : bcc).current?.focus();
  }

  function openTool(tool: "ai" | "snippets" | "dictate" | "attach" | "later" | "from") {
    if (tool === "later" && aiRun) return;
    Keyboard.dismiss();
    if (tool === "attach") setAttachMenu(true);
    else if (tool === "later") setLater(true);
    else if (tool === "from") setFromMenu(true);
    else setSheet(tool);
  }

  const dialogOpen = later || fromMenu || attachMenu || (sheet && sheet !== "more");
  useShortcuts(
    "compose",
    dialogOpen
      ? {
          "compose.close": () => {
            setLater(false);
            setFromMenu(false);
            setAttachMenu(false);
            setSheet(null);
          },
        }
      : {
          "compose.snippet": () => openTool("snippets"),
          "compose.aiWrite": () => openTool("ai"),
          "compose.rewrite": () => openTool("ai"),
          "compose.dictate": () => openTool("dictate"),
          "compose.attach": () => openTool("attach"),
          "compose.send": () => send(),
          "compose.sendLater": () => openTool("later"),
          "compose.discard": discard,
          "compose.close": () => {
            if (aiRun) stopAi();
            else if (sheet) setSheet(null);
            else close();
          },
          "compose.cc": () => focusRecipient("cc"),
          "compose.bcc": () => focusRecipient("bcc"),
        },
  );

  if (!state)
    return (
      <Screen>
        <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
          <Spinner />
        </View>
      </Screen>
    );

  // `;shortcut` before the cursor names a snippet: offer it above the keyboard (Tab on a hardware keyboard).
  const typed = focus === "body" && !aiRun ? snippetTrigger(state.text, cursorAt) : null;
  const typedSnippet = snippetForTrigger(snippets ?? [], typed);
  const trigger = typed && typedSnippet ? { snippet: typedSnippet, range: typed } : null;

  const title = { new: "New message", reply: "Reply", replyAll: "Reply all", forward: "Forward" }[state.kind];
  const sendKey = keysFor(getShortcut("compose.send"), keyboard.platform, keyboard.keymap)[0];
  const sendHint =
    sendKey && Platform.OS === "ios" && Platform.isPad && width >= 460
      ? formatKeys(sendKey, keyboard.platform)
      : null;
  const actionWidth = sendHint ? 112 : 44;
  // A reply or forward stays in its thread's account; a new message may go out from any identity.
  const accountIdentities =
    state.kind === "new" ? mail.identities : mail.identities.filter((i) => i.accountId === state.accountId);
  const canChangeFrom = accountIdentities.length > 1;
  const showCcBcc = state.showCcBcc || hasCcOrBcc(state);
  const signatureHtml = accountIdentities.find(
    (i) => i.accountId === state.accountId && i.email === state.identityEmail,
  )?.signatureHtml;

  const suggestions = (field: Field) =>
    contacts?.length && focus === field ? (
      <View
        style={{
          marginHorizontal: 20,
          borderBottomWidth: StyleSheet.hairlineWidth,
          borderBottomColor: t.colors.borderSubtle,
        }}
      >
        {contacts.map((c) => (
          <Pressable
            key={c.email}
            accessibilityRole="button"
            onPress={() =>
              setState((s) => ({
                ...s,
                [field]: [...s[field].filter((a) => a.email !== c.email), c],
                pending: { ...s.pending, [field]: "" },
              }))
            }
            style={({ pressed }) => ({
              minHeight: 54,
              flexDirection: "row",
              alignItems: "center",
              gap: 10,
              paddingVertical: t.space[1],
              backgroundColor: pressed ? t.colors.selected : "transparent",
            })}
          >
            <SenderAvatar name={displayName(c)} email={c.email} size={34} />
            <View style={{ flex: 1 }}>
              <Txt variant="body" numberOfLines={1}>
                {c.name ?? c.email}
              </Txt>
              {c.name ? (
                <Txt variant="meta" tone="muted" numberOfLines={1} ellipsizeMode="middle">
                  {c.email}
                </Txt>
              ) : null}
            </View>
          </Pressable>
        ))}
      </View>
    ) : null;

  return (
    <Screen edges={["top", "left", "right"]}>
      <KeyboardBackdrop height={sheetKeyboard.overlap} />
      <View
        ref={sheetKeyboard.frame}
        onLayout={() => sheetKeyboard.update()}
        style={{ flex: 1, paddingBottom: sheetKeyboard.overlap }}
      >
        <GlassGroup
          style={{
            flexDirection: "row",
            alignItems: "center",
            minHeight: short ? 48 : 60,
            paddingHorizontal: t.space[2],
            paddingVertical: short ? 2 : 8,
            gap: t.space[1],
          }}
        >
          <View style={{ width: actionWidth, alignItems: "flex-start" }}>
            <ComposeAction label="Close" onPress={close} hint="Saves the draft" />
          </View>
          <View style={{ flex: 1, alignItems: "center" }}>
            <Txt variant="title" accessibilityRole="header" numberOfLines={1}>
              {title}
            </Txt>
            {draftStatus ? (
              <Txt
                variant="caption"
                numberOfLines={1}
                style={
                  short || fontScale > 1.1
                    ? undefined
                    : { position: "absolute", top: t.text.title.lineHeight }
                }
                tone={draftProgress?.phase === "failed" ? "error" : "muted"}
              >
                {draftStatus}
              </Txt>
            ) : null}
          </View>
          <View
            style={{
              width: actionWidth,
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "flex-end",
              gap: 8,
            }}
          >
            {sendHint ? (
              <Txt variant="code" tone="muted">
                {sendHint}
              </Txt>
            ) : null}
            <ComposeAction
              label="Send"
              hint={sendHint ?? undefined}
              onPress={() => send()}
              disabled={!!aiRun || problems.errors.length > 0}
            />
          </View>
        </GlassGroup>
        <ScrollView
          ref={scroll}
          onLayout={(e) => setViewportHeight(e.nativeEvent.layout.height)}
          onScroll={(e) => {
            scrollY.current = e.nativeEvent.contentOffset.y;
          }}
          scrollEventThrottle={16}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode={Platform.OS === "ios" ? "interactive" : "on-drag"}
          contentContainerStyle={{ flexGrow: 1 }}
        >
          <RecipientField
            field="to"
            label="To"
            inputRef={to}
            state={state}
            setState={setState}
            onFocus={() => setFocus("to")}
            onLayout={fieldLayout("to")}
            onNext={() => (showCcBcc ? cc : subject).current?.focus()}
            autoFocus={focus === "to"}
          />
          {suggestions("to")}
          {canChangeFrom || !state.identityEmail || showCcBcc || mail.accounts.length > 1 ? (
            <Pressable
              accessibilityRole={canChangeFrom ? "button" : undefined}
              accessibilityHint={canChangeFrom ? "Change sender" : undefined}
              onPress={() => openTool("from")}
              disabled={!canChangeFrom}
              style={{
                flexDirection: "row",
                alignItems: "center",
                marginHorizontal: 20,
                minHeight: 54,
                borderBottomWidth: StyleSheet.hairlineWidth,
                borderBottomColor: t.colors.borderSubtle,
              }}
            >
              <Txt variant="reading" tone="muted" style={{ marginRight: t.space["1_5"] }}>
                From
              </Txt>
              <Txt variant="body" tone={state.identityEmail ? "text" : "error"} style={{ flex: 1 }}>
                {state.identityEmail ?? "Connect a mailbox to send"}
              </Txt>
              {canChangeFrom ? <Icon name="chevron-down" size={16} color={t.colors.muted} /> : null}
            </Pressable>
          ) : null}
          {showCcBcc ? (
            <>
              <RecipientField
                field="cc"
                label="Cc"
                state={state}
                setState={setState}
                onFocus={() => setFocus("cc")}
                onLayout={fieldLayout("cc")}
                inputRef={cc}
                autoFocus={focus === "cc"}
                onNext={() => bcc.current?.focus()}
              />
              {suggestions("cc")}
              <RecipientField
                field="bcc"
                label="Bcc"
                state={state}
                setState={setState}
                onFocus={() => setFocus("bcc")}
                onLayout={fieldLayout("bcc")}
                inputRef={bcc}
                autoFocus={focus === "bcc"}
                onNext={() => subject.current?.focus()}
              />
              {suggestions("bcc")}
            </>
          ) : null}
          <AppTextInput
            ref={subject}
            accessibilityLabel="Subject"
            value={state.subject}
            onChangeText={(v) => setState((s) => ({ ...s, subject: v }))}
            onFocus={() => setFocus("subject")}
            onLayout={fieldLayout("subject")}
            onSubmitEditing={() => body.current?.focus()}
            returnKeyType="next"
            submitBehavior="submit"
            placeholder="Subject"
            placeholderTextColor={t.colors.muted}
            selectionColor={t.colors.dawn}
            cursorColor={t.colors.dawn}
            style={[
              t.text.title,
              {
                fontSize: 20,
                letterSpacing: -0.35,
                color: t.colors.text,
                marginHorizontal: 20,
                paddingVertical: 10,
                minHeight: 50,
              },
              NO_OUTLINE,
            ]}
          />
          <AppTextInput
            ref={body}
            accessibilityLabel="Message"
            value={state.text}
            onChangeText={(v) => {
              setAiUndo(null);
              setState((s) => ({ ...s, text: v }));
            }}
            onFocus={() => setFocus("body")}
            onLayout={fieldLayout("body")}
            onSelectionChange={(e) => {
              selection.current = e.nativeEvent.selection;
              setCursorAt(e.nativeEvent.selection.end);
              if (forcedSelection) setForcedSelection(null);
            }}
            {...(forcedSelection ? { selection: forcedSelection } : {})}
            editable={!aiRun}
            autoFocus={focus === "body"}
            multiline
            textAlignVertical="top"
            placeholder={
              state.forwardOfMessageId ? "Add a note. The original message is attached." : "Write a message"
            }
            accessibilityHint="Supports Markdown"
            placeholderTextColor={t.colors.muted}
            selectionColor={t.colors.dawn}
            cursorColor={t.colors.dawn}
            style={[
              t.text.reading,
              {
                flex: 1,
                // Leave room for both the subject and a single recipient row on short phones.
                minHeight: Math.min(96, viewportHeight || 96),
                fontSize: 17,
                lineHeight: 25,
                color: t.colors.text,
                paddingHorizontal: 20,
                paddingVertical: 4,
              },
              NO_OUTLINE,
            ]}
          />
          {attachmentsOf(state).length > 0 ? (
            <View
              accessibilityLabel="Attachments"
              style={{ gap: t.space["0_5"], paddingHorizontal: t.space[2], paddingBottom: t.space[1] }}
            >
              {attachmentsOf(state).map((a) => (
                <View
                  key={a.key}
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    gap: t.space[1],
                    minHeight: 44,
                    paddingHorizontal: t.space["1_5"],
                    borderRadius: t.radius.md,
                    borderWidth: 1,
                    borderColor: a.status === "error" ? t.colors.accentText : t.colors.borderSubtle,
                  }}
                >
                  <View style={{ flex: 1 }}>
                    <Txt variant="body" numberOfLines={1}>
                      {a.filename}
                    </Txt>
                    <Txt variant="meta" tone={a.status === "error" ? "error" : "muted"}>
                      {a.status === "uploading"
                        ? "Uploading…"
                        : a.status === "error"
                          ? (a.error ?? "Upload failed.")
                          : fileSize(a.size)}
                    </Txt>
                  </View>
                  {a.status === "uploading" ? <Spinner /> : null}
                  <HeaderButton
                    label="Remove"
                    hint={`Remove ${a.filename}`}
                    onPress={() => setState((s) => removeAttachment(s, a.key))}
                  />
                </View>
              ))}
            </View>
          ) : null}
          {signatureHtml ? (
            <Txt
              variant="meta"
              tone="muted"
              style={{ paddingHorizontal: t.space[2], paddingBottom: t.space[1] }}
            >
              Your signature will be added when you send.
            </Txt>
          ) : null}
        </ScrollView>
        {trigger && !aiRun && aiUndo === null ? (
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: t.space[1],
              paddingHorizontal: t.space[2],
              paddingVertical: t.space["0_5"],
            }}
          >
            <Chip
              label={`Insert “${trigger.snippet.name}” (;${trigger.snippet.shortcut})`}
              onPress={() => insertSnippet(trigger.snippet, trigger.range)}
              selected
            />
          </View>
        ) : null}
        <View style={{ opacity: sheet === "ai" ? 0 : 1 }}>
          <Toolbar label="Compose" aboveKeyboard={sheetKeyboard.overlap > 0}>
            {aiRun ? (
              <View
                accessibilityLiveRegion="polite"
                style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 10, paddingLeft: 12 }}
              >
                <Spinner />
                <Txt variant="body" style={{ flex: 1 }} numberOfLines={1}>
                  {aiRun.edit.kind === "write" ? "Writing…" : "Rewriting…"}
                </Txt>
                <Button title="Stop" variant="ghost" compact onPress={stopAi} />
              </View>
            ) : aiUndo !== null ? (
              <>
                <Button
                  title="Undo"
                  variant="ghost"
                  icon={<Icon name="undo" size={17} />}
                  compact
                  onPress={undoAi}
                />
                <ToolbarButton label="Write with AI" icon="sparkle" onPress={() => openTool("ai")} />
                <Button
                  title="Keep"
                  variant="primary"
                  compact
                  onPress={() => setAiUndo(null)}
                  style={{ paddingHorizontal: 22, minHeight: 42 }}
                />
              </>
            ) : sheet === "more" ? (
              <>
                <ToolbarButton label="Snippets" icon="bookmark" onPress={() => openTool("snippets")} />
                <ToolbarButton label="Dictate" icon="mic" onPress={() => openTool("dictate")} />
                <ToolbarButton label="Discard" icon="trash" destructive onPress={discard} />
                <ToolbarButton label="Back" icon="chevron-left" onPress={() => setSheet(null)} />
              </>
            ) : (
              <>
                <ToolbarButton label="Attach" icon="paperclip" onPress={() => openTool("attach")} />
                <ToolbarButton label="Send later" icon="clock" onPress={() => openTool("later")} />
                <ToolbarButton label="Write with AI" icon="sparkle" onPress={() => openTool("ai")} />
                <ToolbarButton label="More" icon="more" onPress={() => setSheet("more")} />
              </>
            )}
          </Toolbar>
        </View>
      </View>

      <SheetModal visible={later} transparent onRequestClose={() => setLater(false)}>
        <Pressable
          accessibilityLabel="Close"
          style={{ flex: 1, backgroundColor: t.colors.scrim }}
          onPress={() => setLater(false)}
        />
        <ScrollView
          style={{
            flexGrow: 0,
            maxHeight: "90%",
            backgroundColor: t.colors.background,
            borderTopLeftRadius: t.radius.xl,
            borderTopRightRadius: t.radius.xl,
          }}
          contentContainerStyle={{
            paddingTop: t.space[2],
            paddingBottom: insets.bottom + t.space[2],
          }}
        >
          <Txt variant="title" style={{ paddingHorizontal: t.space[2], paddingBottom: t.space[1] }}>
            Send later
          </Txt>
          <TimePicker
            presets={sendLaterPresets(Date.now(), mail.timeZone)}
            timeZone={mail.timeZone}
            confirmLabel="Schedule"
            onPick={(at) => {
              setLater(false);
              send(at);
            }}
          />
        </ScrollView>
      </SheetModal>

      <ActionMenu
        visible={attachMenu}
        onClose={() => setAttachMenu(false)}
        title="Attach"
        items={[
          { key: "files", label: "Files", onPress: () => void attach(pickDocuments) },
          {
            key: "photos",
            label: "Photos and videos",
            onPress: () => void attach(pickPhotos),
          },
        ]}
      />

      {sheet === "ai" ? (
        <ComposeAiSheet
          isReply={state.kind === "reply" || state.kind === "replyAll"}
          canRewrite={rewriteRange(state.text, selection.current) !== null}
          ai={ai}
          hasSelection={selection.current.end > selection.current.start}
          onWrite={write}
          onRewrite={rewrite}
          onClose={() => setSheet(null)}
        />
      ) : null}
      {sheet === "snippets" ? (
        <SnippetSheet
          snippets={snippets}
          onPick={(sn) => {
            setSheet(null);
            insertSnippet(sn);
          }}
          onClose={() => setSheet(null)}
        />
      ) : null}
      {sheet === "dictate" ? (
        <DictationSheet ai={ai} onText={insertDictation} onClose={() => setSheet(null)} />
      ) : null}

      <ActionMenu
        visible={fromMenu}
        onClose={() => setFromMenu(false)}
        title="Send from"
        items={accountIdentities.map((i) => ({
          key: i._id as string,
          label: i.name ? `${i.name} <${i.email}>` : i.email,
          onPress: () =>
            setState((s) => ({ ...s, accountId: i.accountId as string, identityEmail: i.email })),
        }))}
      />
    </Screen>
  );
}
