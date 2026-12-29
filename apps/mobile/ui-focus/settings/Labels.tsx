// The labels and folders you made, by mailbox. What changes here changes at the provider too.
import type { Id } from "@akatsuki/convex";
import { api } from "@akatsuki/convex";
import { useMutation } from "convex/react";
import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { newClientId } from "../../src/lib/ids";
import { useMail } from "../../src/state/mail";
import {
  deleteLabelMessage,
  LABEL_NAME_MAX,
  labelNameProblem,
  labelsByAccount,
  renamableFolders,
} from "../../src/vm/labels";
import { TextAction } from "../kit/Button";
import { ask } from "../kit/confirm";
import { Field, FormPage, Group, Page, Question } from "../kit/Page";
import { accountName } from "../logic/words";
import { tell } from "../state/prefs";

const to = (params: Record<string, string>) =>
  router.push({ pathname: "/settings/[page]", params: { page: "label", ...params } });
const back = () => (router.canGoBack() ? router.back() : router.replace("/settings"));

export function LabelsScreen() {
  const mail = useMail();
  const groups = labelsByAccount(mail.labels, mail.accounts);
  return (
    <Page title="Labels" lead="Changes are made at your provider too.">
      {mail.labelsReady
        ? groups.map(({ account, labels, folders }) => (
            <Group key={account._id} title={groups.length > 1 ? accountName(account) : undefined}>
              {[...labels, ...folders].map((l) => (
                <Question
                  key={l._id}
                  q={l.name}
                  answer={l.exclusive ? "Folder" : undefined}
                  leads
                  onPress={() => to({ id: l._id })}
                />
              ))}
              <Question
                testID={`add-label-${account.email}`}
                q={labels.length + folders.length === 0 ? "Add the first label" : "Add a label"}
                onPress={() => to({ account: account._id })}
              />
            </Group>
          ))
        : null}
    </Page>
  );
}

export function LabelScreen() {
  const { id, account } = useLocalSearchParams<{ id?: string; account?: string }>();
  const mail = useMail();
  const label = mail.labels.find((l) => l._id === id);
  const accountId = label?.accountId ?? account;
  const create = useMutation(api.labels.create);
  const rename = useMutation(api.labels.rename);
  const remove = useMutation(api.labels.remove);
  const [name, setName] = useState(label?.name ?? "");
  if (!accountId || (id && !label)) return <Page title="This label is gone" />;
  // Deleting a folder deletes the mail in it, so that stays something to do at the provider.
  const folder = !!label && renamableFolders([label]).length > 0;
  const drop = () => {
    const q = deleteLabelMessage(label!.name);
    ask(
      { title: `Delete ${label!.name}?`, text: q.body, go: "Delete it" },
      () =>
        void tell(remove({ clientOpId: newClientId(), labelId: label!._id }), `Deleted ${label!.name}`).then(
          (ok) => ok && back(),
        ),
    );
  };
  return (
    <FormPage
      title={label ? label.name : "A new label"}
      lead={
        folder
          ? "This is a folder. Delete it at your provider, because the mail in it would go too."
          : undefined
      }
      save={label ? "Rename" : "Add"}
      dirty={!!name.trim() && name.trim() !== label?.name}
      onSave={async () => {
        const wrong = labelNameProblem(
          name,
          mail.labels.filter((l) => l.accountId === accountId && l.labelKey.startsWith("l:")),
          label?._id,
        );
        if (wrong) return wrong;
        const op = { clientOpId: newClientId(), name: name.trim() };
        if (label) await rename({ ...op, labelId: label._id });
        else await create({ ...op, accountId: accountId as Id<"mailAccounts"> });
        return null;
      }}
      aside={label && !folder ? <TextAction label="Delete" tone="alert" onPress={drop} /> : null}
    >
      <Field
        label="Name"
        testID="label-name"
        autoFocus={!label}
        value={name}
        onChangeText={setName}
        maxLength={LABEL_NAME_MAX}
        last
      />
    </FormPage>
  );
}
