// The labels, mailbox by mailbox. Whatever is done to them here is done at the provider too.
import type { Id } from "@akatsuki/convex";
import { api } from "@akatsuki/convex";
import { useMutation } from "convex/react";
import { useState } from "react";
import { View } from "react-native";
import { newClientId } from "../../src/lib/ids";
import { type LabelView, useMail } from "../../src/state/mail";
import { deleteLabelMessage, LABEL_NAME_MAX, labelNameProblem, labelsByAccount } from "../../src/vm/labels";
import { accountName } from "../logic/accounts";
import { AskLeaf } from "../parts/AskLeaf";
import { Button } from "../parts/Button";
import { Field } from "../parts/Field";
import { useMakeLabel } from "../parts/LabelLeaf";
import { LeafBody, LeafLine, useLeaf } from "../parts/Leaf";
import { Type, Word } from "../parts/Type";
import { fail, Head, Line, Section, say } from "./parts";

export function Labels() {
  const mail = useMail();
  const leaf = useLeaf();
  const make = useMakeLabel();
  const remove = useMutation(api.labels.remove).withOptimisticUpdate((store, { labelId }) => {
    const cur = store.getQuery(api.labels.list, {});
    if (cur)
      store.setQuery(
        api.labels.list,
        {},
        cur.filter((l) => l._id !== labelId),
      );
  });
  const rename = useMutation(api.labels.rename).withOptimisticUpdate((store, { labelId, name }) => {
    const cur = store.getQuery(api.labels.list, {});
    if (cur)
      store.setQuery(
        api.labels.list,
        {},
        cur.map((l) => (l._id === labelId ? { ...l, name } : l)),
      );
  });
  const groups = labelsByAccount(
    mail.labels.map((l) => ({ ...l, _id: l._id as string, accountId: l.accountId as string })),
    mail.accounts.map((a) => ({ ...a, _id: a._id as string })),
  );
  const nameLeaf = (o: { title: string; label?: LabelView; accountId: string }) =>
    leaf.open(
      <NameLeaf
        title={o.title}
        name={o.label?.name ?? ""}
        onSave={async (name) => {
          const { label } = o;
          if (!label) {
            const made = await make(o.accountId, name);
            if ("problem" in made) return made.problem;
            say(`“${made.name}” is there.`);
            return null;
          }
          const problem = labelNameProblem(
            name,
            mail.labels.filter((l) => l.accountId === label.accountId),
            label._id,
          );
          if (problem) return problem;
          const to = name.trim();
          if (to !== label.name) {
            void rename({ clientOpId: newClientId(), labelId: label._id, name: to }).catch(fail);
            say(`It is called “${to}” now.`, {
              label: "Undo",
              run: () =>
                void rename({ clientOpId: newClientId(), labelId: label._id, name: label.name }).catch(fail),
            });
          }
          return null;
        }}
      />,
      { label: o.title },
    );
  const edit = (id: string, folder: boolean) => {
    const label = mail.labels.find((l) => l._id === id);
    if (!label) return;
    const what = deleteLabelMessage(label.name);
    leaf.open(
      <LeafBody title={label.name}>
        <LeafLine
          title="Change the name"
          onPress={() => nameLeaf({ title: "Another name", label, accountId: label.accountId })}
        />
        {folder ? (
          <Type as="note" ink="faint" style={{ paddingVertical: 8 }}>
            A folder is deleted at your provider, because the mail in it goes with it.
          </Type>
        ) : (
          <LeafLine
            title="Delete it"
            ink="faint"
            onPress={() =>
              leaf.open(
                <AskLeaf
                  title={what.title}
                  text={what.body}
                  yes="Delete the label"
                  no="Keep it"
                  onYes={() =>
                    void remove({ clientOpId: newClientId(), labelId: label._id as Id<"labels"> })
                      .then(() => say(`“${label.name}” is gone.`))
                      .catch(fail)
                  }
                />,
                { label: what.title },
              )
            }
          />
        )}
      </LeafBody>,
      { label: label.name },
    );
  };
  return (
    <Section title="Labels" lead="They are the same at your provider.">
      {groups.map((g, n) => (
        <View key={g.account._id}>
          {groups.length > 1 ? (
            <View style={n === 0 && { marginTop: -28 }}>
              <Head>{accountName(g.account, mail.accounts)}</Head>
            </View>
          ) : null}
          {g.labels.length + g.folders.length === 0 ? <Type ink="faint">None yet.</Type> : null}
          {g.labels.map((l) => (
            <Line
              key={l._id}
              title={l.name}
              hint="Changes or deletes it"
              onPress={() => edit(l._id, false)}
            />
          ))}
          {g.folders.map((l) => (
            <Line key={l._id} title={l.name} detail="folder" onPress={() => edit(l._id, true)} />
          ))}
          <Word
            ink="soft"
            style={{ alignSelf: "flex-start" }}
            accessibilityLabel={`New label in ${accountName(g.account, mail.accounts)}`}
            onPress={() => nameLeaf({ title: "New label", accountId: g.account._id })}
          >
            New label
          </Word>
        </View>
      ))}
    </Section>
  );
}

/** One name to write, with what is wrong with it. */
function NameLeaf({
  title,
  name,
  onSave,
}: {
  title: string;
  name: string;
  onSave: (name: string) => Promise<string | null>;
}) {
  const leaf = useLeaf();
  const [text, setText] = useState(name);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    if (busy) return;
    setBusy(true);
    const wrong = await onSave(text);
    setBusy(false);
    if (wrong) setProblem(wrong);
    else leaf.close();
  };
  return (
    <LeafBody
      title={title}
      footer={<Button title="Save" disabled={busy || !text.trim()} onPress={() => void save()} />}
    >
      <Field
        label="Name"
        bare
        autoFocus
        autoCapitalize="sentences"
        value={text}
        maxLength={LABEL_NAME_MAX}
        onChangeText={(v) => {
          setText(v);
          setProblem(null);
        }}
        returnKeyType="done"
        submitBehavior="submit"
        onSubmitEditing={() => void save()}
        problem={problem}
      />
    </LeafBody>
  );
}
