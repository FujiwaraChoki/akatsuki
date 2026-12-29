// What the settings are written with: a paragraph whose underlined words can be changed, a line of a list, and the
// leaf with the few things a word can be.
import { router } from "expo-router";
import { type ReactNode, useCallback } from "react";
import { Pressable, View } from "react-native";
import { errorText } from "../../src/lib/errors";
import * as haptics from "../../src/lib/haptics";
import { showToast } from "../../src/state/toasts";
import { Chapter } from "../parts/Chapter";
import { LeafBody, LeafLine, useLeaf } from "../parts/Leaf";
import { Inline, Type } from "../parts/Type";

export type SettingsPage =
  | "ai"
  | "provider"
  | "memory"
  | "mailboxes"
  | "mailbox"
  | "address"
  | "labels"
  | "rules"
  | "rule"
  | "snippets"
  | "snippet"
  | "devices"
  | "plan"
  | "help";

export function goTo(at: SettingsPage, id?: string): void {
  router.push({ pathname: "/settings", params: { at, ...(id ? { id } : {}) } });
}

/** A page of the settings under the first one. */
export function Section(props: {
  title: string;
  lead?: ReactNode;
  right?: ReactNode;
  children: ReactNode;
  below?: ReactNode;
}) {
  return <Chapter back="Back" {...props} />;
}

export function say(text: string, action?: { label: string; run: () => void }): void {
  showToast({ id: "settings", text, ...(action ? { actions: [action] } : {}) });
}
/** An error, or the sentence that says it. */
export function fail(e: unknown): void {
  haptics.warning();
  showToast({ id: "settings", text: typeof e === "string" ? e : errorText(e), tone: "error" });
}

export function Para({ children, first = false }: { children: ReactNode; first?: boolean }) {
  return (
    <Type as="past" ink="soft" style={{ marginTop: first ? 0 : 22 }}>
      {children}
    </Type>
  );
}

export function Head({ children }: { children: string }) {
  return (
    <Type as="note" ink="faint" accessibilityRole="header" style={{ marginTop: 40, marginBottom: 6 }}>
      {children}
    </Type>
  );
}

/** Under something, for what has to be known about it. */
export function Aside({ children, tone }: { children: ReactNode; tone?: "accent" }) {
  return (
    <Type as="note" ink={tone ?? "faint"} style={{ marginTop: 8 }}>
      {children}
    </Type>
  );
}

/** A line of a list: a name in the page's own type, what belongs to it under it or at the right. */
export function Line({
  title,
  note,
  detail,
  ink = "full",
  hint,
  onPress,
}: {
  title: string;
  note?: string | null | undefined;
  detail?: string | null | undefined;
  ink?: "full" | "soft" | "faint";
  hint?: string;
  onPress?: () => void;
}) {
  const inside = (
    <>
      <View style={{ flex: 1 }}>
        <Type as="past" ink={ink} numberOfLines={3}>
          {title}
        </Type>
        {note ? (
          <Type as="note" ink="faint" numberOfLines={3} style={{ marginTop: 1 }}>
            {note}
          </Type>
        ) : null}
      </View>
      {detail ? (
        <Type as="note" ink="faint" style={{ fontVariant: ["tabular-nums"] }}>
          {detail}
        </Type>
      ) : null}
    </>
  );
  const shape = {
    minHeight: 48,
    paddingVertical: 9,
    flexDirection: "row",
    alignItems: "baseline",
    gap: 16,
  } as const;
  return onPress ? (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[title, note, detail].filter(Boolean).join(", ")}
      accessibilityHint={hint}
      onPress={onPress}
      style={({ pressed }) => ({ ...shape, opacity: pressed ? 0.45 : 1 })}
    >
      {inside}
    </Pressable>
  ) : (
    <View style={shape}>{inside}</View>
  );
}

export interface Option<T> {
  value: T;
  /** As it stands in the leaf. */
  title: string;
  note?: string;
}

/** A word of a sentence and what else it can be. */
export function usePick() {
  const leaf = useLeaf();
  return useCallback(
    <T,>(title: string, options: readonly Option<T>[], value: T, onPick: (value: T) => void) =>
      leaf.open(
        <LeafBody title={title}>
          {options.map((o) => (
            <LeafLine
              key={o.title}
              title={o.title}
              note={o.note ?? null}
              ink={o.value === value ? "full" : "soft"}
              selected={o.value === value}
              detail={o.value === value ? "now" : null}
              onPress={() => {
                leaf.close();
                if (o.value === value) return;
                haptics.tick();
                onPick(o.value);
              }}
            />
          ))}
        </LeafBody>,
        { label: title },
      ),
    [leaf],
  );
}

/** The changeable word itself. */
export function Change({ children, onPress }: { children: string; onPress: () => void }) {
  return (
    <Inline ink="full" accessibilityRole="button" accessibilityHint="Changes this" onPress={onPress}>
      {children}
    </Inline>
  );
}
