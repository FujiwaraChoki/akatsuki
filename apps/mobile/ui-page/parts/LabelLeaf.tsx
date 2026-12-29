// Labels of the mailboxes the chosen conversations are in. The ones they have are in full ink with a word saying so; a
// tap changes it at once. A new one is made where it is missing.
import type { Id } from "@akatsuki/convex";
import { api } from "@akatsuki/convex";
import { useMutation } from "convex/react";
import { useState } from "react";
import { View } from "react-native";
import { errorText } from "../../src/lib/errors";
import * as haptics from "../../src/lib/haptics";
import { newClientId } from "../../src/lib/ids";
import { useMail } from "../../src/state/mail";
import { editableLabels, LABEL_NAME_MAX, labelNameProblem } from "../../src/vm/labels";
import type { Row } from "../logic/PageProvider";
import type { Acts } from "../logic/useActs";
import { Field } from "./Field";
import { LeafBody, LeafLine, useLeaf } from "./Leaf";
import { Type, Word } from "./Type";

/** The rows of each mailbox, in the order the rows have. */
function byAccount(rows: readonly Row[]): { accountId: string; rows: Row[] }[] {
  const map = new Map<string, Row[]>();
  for (const r of rows) map.set(r.accountId, [...(map.get(r.accountId) ?? []), r]);
  return [...map].map(([accountId, list]) => ({ accountId, rows: list }));
}

/** Makes a label in one mailbox; resolves to it, or to what is wrong with the name. */
export function useMakeLabel() {
  const mail = useMail();
  const create = useMutation(api.labels.create);
  return async (
    accountId: string,
    name: string,
  ): Promise<{ labelId: string; labelKey: string; name: string } | { problem: string }> => {
    const siblings = mail.labels.filter((l) => l.accountId === accountId && !l.pendingDelete);
    const problem = labelNameProblem(name, siblings);
    if (problem) return { problem };
    try {
      const made = await create({
        clientOpId: newClientId(),
        accountId: accountId as Id<"mailAccounts">,
        name: name.trim(),
      });
      haptics.success();
      return { ...made, name: name.trim() };
    } catch (e) {
      return { problem: errorText(e) };
    }
  };
}

function NewLabel({
  accountId,
  onMade,
}: {
  accountId: string;
  onMade: (label: { labelId: string; labelKey: string; name: string }) => void;
}) {
  const make = useMakeLabel();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    if (busy) return;
    setBusy(true);
    const made = await make(accountId, name);
    setBusy(false);
    if ("problem" in made) return setProblem(made.problem);
    setOpen(false);
    setName("");
    onMade(made);
  };
  if (!open)
    return (
      <Word ink="soft" onPress={() => setOpen(true)}>
        New label
      </Word>
    );
  return (
    <View style={{ paddingTop: 8 }}>
      <Field
        label="Name of the new label"
        bare
        autoFocus
        autoCapitalize="sentences"
        value={name}
        maxLength={LABEL_NAME_MAX}
        placeholder="Name of the new label"
        returnKeyType="done"
        submitBehavior="submit"
        onChangeText={(t) => {
          setName(t);
          setProblem(null);
        }}
        onSubmitEditing={() => void save()}
        problem={problem}
      />
      <View style={{ flexDirection: "row", gap: 24 }}>
        <Word disabled={busy || !name.trim()} onPress={() => void save()}>
          Make it
        </Word>
        <Word
          ink="faint"
          onPress={() => {
            setOpen(false);
            setProblem(null);
          }}
        >
          Cancel
        </Word>
      </View>
    </View>
  );
}

export function LabelLeaf({ rows, acts }: { rows: readonly Row[]; acts: Acts }) {
  const mail = useMail();
  const groups = byAccount(rows);
  // What a tap changed is shown at once, also before the rows come back with it.
  const [changed, setChanged] = useState<Readonly<Record<string, boolean>>>({});
  return (
    <LeafBody title="Labels">
      {groups.map((g) => {
        const labels = editableLabels(mail.labels.filter((l) => l.accountId === g.accountId));
        const set = (labelId: string, key: string, on: boolean) => {
          haptics.tick();
          acts.label(g.rows, labelId, g.accountId, on);
          setChanged((c) => ({ ...c, [key]: on }));
        };
        return (
          <View key={g.accountId} style={{ paddingBottom: groups.length > 1 ? 14 : 0 }}>
            {groups.length > 1 ? (
              <Type as="note" ink="faint">
                {mail.accountById.get(g.accountId)?.email}
              </Type>
            ) : null}
            {labels.map((l) => {
              const on = changed[l.labelKey] ?? g.rows.every((r) => r.labelKeys.includes(l.labelKey));
              return (
                <LeafLine
                  key={l._id}
                  title={l.name}
                  ink={on ? "full" : "faint"}
                  detail={on ? "Remove" : "Add"}
                  selected={on}
                  onPress={() => set(l._id, l.labelKey, !on)}
                />
              );
            })}
            {labels.length === 0 ? (
              <Type ink="faint" style={{ paddingVertical: 6 }}>
                This mailbox has no labels yet.
              </Type>
            ) : null}
            <NewLabel accountId={g.accountId} onMade={(m) => set(m.labelId, m.labelKey, true)} />
          </View>
        );
      })}
    </LeafBody>
  );
}

/**
 * Where to move it. Folder mailboxes (IMAP, Outlook) really move; Gmail knows labels only, and there "move" is what
 * Gmail means by it: under the label, out of the inbox.
 */
export function MoveLeaf({ rows, acts, onLeft }: { rows: readonly Row[]; acts: Acts; onLeft?: () => void }) {
  const mail = useMail();
  const leaf = useLeaf();
  const groups = byAccount(rows);
  return (
    <LeafBody title={rows.length === 1 ? "Move to" : `Move ${rows.length} to`}>
      {groups.map((g) => {
        const account = mail.accountById.get(g.accountId);
        const folders = mail.actionsFor(g.accountId)?.folders ?? false;
        const own = mail.labels.filter((l) => l.accountId === g.accountId && l.labelKey.startsWith("l:"));
        const places = folders
          ? own
              .filter((l) => (l.exclusive || l.role === "archive") && !l.hidden && !l.pendingDelete)
              .sort((a, b) => Number(!!b.role) - Number(!!a.role) || a.name.localeCompare(b.name))
          : editableLabels(own);
        const go = (key: string, title: string) => {
          leaf.close();
          acts.move(g.rows, { key, title, accountId: g.accountId });
          onLeft?.();
        };
        const away = g.rows.some((r) => !r.labelKeys.includes("sys:inbox"));
        return (
          <View key={g.accountId} style={{ paddingBottom: groups.length > 1 ? 14 : 0 }}>
            {groups.length > 1 ? (
              <Type as="note" ink="faint">
                {account?.email}
              </Type>
            ) : null}
            {away ? <LeafLine title="Inbox" onPress={() => go("sys:inbox", "Inbox")} /> : null}
            {places
              .filter((l) => !g.rows.every((r) => r.labelKeys.includes(l.labelKey) && folders))
              .map((l) => (
                <LeafLine key={l._id} title={l.name} onPress={() => go(l.labelKey, l.name)} />
              ))}
            {folders ? (
              places.length < 2 ? (
                <Type as="note" ink="faint" style={{ paddingVertical: 8 }}>
                  Folders you make at your provider appear here.
                </Type>
              ) : null
            ) : (
              <NewLabel accountId={g.accountId} onMade={(m) => go(m.labelKey, m.name)} />
            )}
          </View>
        );
      })}
    </LeafBody>
  );
}
