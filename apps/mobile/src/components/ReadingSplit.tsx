// The list beside the open conversation on wide windows (iPhone Duo open, iPad, Android foldables). On a Duo the
// panes meet at the fold, so the list is one page of the book and the conversation the other; elsewhere the list
// takes about a third and a hairline divides them. Compact windows (a folded Duo, any iPhone) keep one column.
//
// Folding and unfolding keep your place: the list is the same element in both layouts (its scroll position and
// selection survive), folding with a conversation open pushes it full screen, and opening the Duo again brings
// it back into the pane (see the thread route).
import { useIsFocused } from "expo-router";
import { Component, type ReactNode, useCallback, useEffect, useMemo, useRef } from "react";
import { useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { errorText } from "../lib/errors";
import { FoldProvider, useFold } from "../lib/fold";
import {
  pushThread,
  type ReadingApi,
  ReadingContext,
  type ReadingOwner,
  reading,
  useReadingId,
} from "../state/reading";
import { useTheme } from "../theme/ThemeProvider";
import { nextAfter, splitLayout } from "../vm/split";
import { EmptyState } from "./EmptyState";
import { ThreadView } from "./ThreadView";
import { Button, Screen, Txt } from "./ui";

export function ReadingSplit({
  owner,
  order,
  children,
}: {
  owner: ReadingOwner;
  /** Thread ids in list order, for moving on after the open conversation leaves the list. */
  order: readonly string[];
  children: ReactNode;
}) {
  return (
    <FoldProvider style={{ flex: 1 }}>
      <Split owner={owner} order={order}>
        {children}
      </Split>
    </FoldProvider>
  );
}

function Split({
  owner,
  order,
  children,
}: {
  owner: ReadingOwner;
  order: readonly string[];
  children: ReactNode;
}) {
  const t = useTheme();
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const fold = useFold();
  const layout = splitLayout(width, fold, insets);
  const split = layout.mode === "split";
  const activeId = useReadingId(owner);
  const focused = useIsFocused();

  const orderRef = useRef(order);
  orderRef.current = order;

  const open = useCallback(
    (id: string) => {
      if (split) reading.set(owner, id);
      else pushThread(id, owner);
    },
    [split, owner],
  );

  // Folded with a conversation in the pane: carry it to a full-screen push. Waits while something covers the list
  // (compose, a sheet), so the push never lands on top of it.
  useEffect(() => {
    if (split || !focused || !activeId) return;
    reading.set(owner, null);
    pushThread(activeId, owner);
  }, [split, focused, activeId, owner]);

  // The open conversation left the list (snoozed from a sheet, moved, archived on another device): move to the
  // next one, as long as that one is still there (switching splits replaces the whole list; keep the pane then).
  const prevOrder = useRef(order);
  useEffect(() => {
    const before = prevOrder.current;
    prevOrder.current = order;
    if (!split || !activeId || order.includes(activeId) || !before.includes(activeId)) return;
    const next = nextAfter(before, activeId);
    if (next && order.includes(next)) reading.set(owner, next);
  }, [order, split, activeId, owner]);

  const pane = useMemo(
    () => ({
      onDone: () => {
        const current = reading.get(owner);
        reading.set(owner, current ? nextAfter(orderRef.current, current) : null);
      },
      onClose: () => reading.set(owner, null),
    }),
    [owner],
  );

  const api = useMemo<ReadingApi>(
    () => ({ split, activeId: split ? activeId : null, open }),
    [split, activeId, open],
  );

  return (
    <ReadingContext.Provider value={api}>
      <View style={{ flex: 1, flexDirection: "row" }}>
        {/* Always the first child, so the list keeps its state across fold and unfold. */}
        <View style={split ? { width: layout.listWidth } : { flex: 1 }}>{children}</View>
        {split ? (
          <>
            {layout.gap > 0 ? (
              <View style={{ width: layout.gap }} accessibilityElementsHidden />
            ) : (
              <View
                style={{ width: 1, backgroundColor: t.colors.borderSubtle }}
                accessibilityElementsHidden
              />
            )}
            <View style={{ flex: 1 }} accessibilityLabel="Conversation">
              {activeId ? (
                <PaneBoundary key={activeId} onClose={pane.onClose}>
                  <ThreadView threadId={activeId} pane={pane} />
                </PaneBoundary>
              ) : (
                <Screen>
                  <EmptyState title="Nothing open" body="Choose a conversation to read it here." />
                </Screen>
              )}
            </View>
          </>
        ) : null}
      </View>
    </ReadingContext.Provider>
  );
}

/** A conversation that fails to load takes down the pane, not the list beside it. */
class PaneBoundary extends Component<{ children: ReactNode; onClose: () => void }, { error: unknown }> {
  override state = { error: null as unknown };
  static getDerivedStateFromError(error: unknown) {
    return { error };
  }
  override render() {
    if (this.state.error === null) return this.props.children;
    return (
      <PaneError
        error={this.state.error}
        retry={() => this.setState({ error: null })}
        onClose={this.props.onClose}
      />
    );
  }
}

function PaneError({ error, retry, onClose }: { error: unknown; retry: () => void; onClose: () => void }) {
  const t = useTheme();
  return (
    <Screen>
      <View style={{ padding: t.space[3], gap: t.space[2] }}>
        <Txt variant="reading">{errorText(error)}</Txt>
        <Button title="Try again" onPress={retry} />
        <Button title="Close" variant="ghost" onPress={onClose} />
      </View>
    </Screen>
  );
}
