// Text you write again and again. It is put into a message from the menu of the paper, or by its short name.
import { api } from "@akatsuki/convex";
import {
  rankSnippets,
  SNIPPET_NAME_MAX,
  snippetHtmlToText,
  snippetProblems,
  snippetSaveArgs,
} from "@akatsuki/mail-model/snippets";
import { useMutation, useQuery } from "convex/react";
import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { useMail } from "../../src/state/mail";
import { TextAction } from "../kit/Button";
import { Area, Field, FormPage, Group, Page, Question, Thing } from "../kit/Page";
import { Txt } from "../kit/Txt";
import { say } from "../state/actions";
import { tell } from "../state/prefs";
import { SPACE } from "../theme";

type Snippet = (typeof api.snippets.list)["_returnType"][number];
const to = (params: Record<string, string> = {}) =>
  router.push({ pathname: "/settings/[page]", params: { page: "snippet", ...params } });
const back = () => (router.canGoBack() ? router.back() : router.replace("/settings"));

export function SnippetsScreen() {
  const all = useQuery(api.snippets.list, useMail().entitled ? {} : "skip");
  return (
    <Page
      testID="templates"
      title="Templates"
      lead="For text you send often. In a message, press the plus, or type a short name with ; in front."
    >
      <Group>
        {rankSnippets(all ?? []).map((s) => (
          <Thing
            key={s._id}
            title={s.name}
            side={s.shortcut ? `;${s.shortcut}` : undefined}
            line={snippetHtmlToText(s.bodyHtml).replace(/\s+/g, " ")}
            onPress={() => to({ id: s._id })}
          />
        ))}
        {all ? (
          <Question
            testID="add-template"
            q={all.length === 0 ? "Write the first" : "Write another"}
            leads
            onPress={() => to()}
          />
        ) : null}
      </Group>
    </Page>
  );
}

export function SnippetScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const all = useQuery(api.snippets.list, useMail().entitled ? {} : "skip");
  if (!all) return <Page title="" />;
  const s = all.find((x) => x._id === id);
  if (id && !s) return <Page title="This template is gone" />;
  return <SnippetForm key={id ?? "new"} existing={s} />;
}

function SnippetForm({ existing: s }: { existing?: Snippet }) {
  const save = useMutation(api.snippets.save);
  const remove = useMutation(api.snippets.remove);
  const was = {
    name: s?.name ?? "",
    shortcut: s?.shortcut ?? "",
    subject: s?.subject ?? "",
    text: s ? snippetHtmlToText(s.bodyHtml) : "",
  };
  const [d, setD] = useState(was);
  const edit = (k: keyof typeof was) => (v: string) => setD((x) => ({ ...x, [k]: v }));
  const drop = () =>
    void tell(remove({ snippetId: s!._id })).then((ok) => {
      if (!ok) return;
      back();
      const { name, shortcut, subject, bodyHtml, variables } = s!;
      say(
        `Deleted ${name}`,
        () => void tell(save({ name, shortcut, subject, bodyHtml, variables: variables ?? [] })),
      );
    });
  return (
    <FormPage
      title={s ? s.name : "A new template"}
      dirty={JSON.stringify(d) !== JSON.stringify(was)}
      onSave={async () => {
        const wrong = snippetProblems(d)[0];
        if (wrong) return wrong;
        const args = snippetSaveArgs(d);
        await save({
          ...args,
          ...(s ? { snippetId: s._id } : { snippetId: undefined }),
          // Text that was not touched keeps its formatting.
          ...(s && d.text === was.text && { bodyHtml: s.bodyHtml }),
        });
        return null;
      }}
      aside={s ? <TextAction testID="delete-template" label="Delete" tone="alert" onPress={drop} /> : null}
    >
      <Field
        label="Name"
        testID="template-name"
        value={d.name}
        onChangeText={edit("name")}
        maxLength={SNIPPET_NAME_MAX}
      />
      <Field
        label="Short name"
        value={d.shortcut}
        onChangeText={edit("shortcut")}
        autoCapitalize="none"
        placeholder="None"
      />
      <Field
        label="Subject"
        value={d.subject}
        onChangeText={edit("subject")}
        placeholder="Leaves it as it is"
        last
      />
      <Area
        label="Text"
        testID="template-text"
        rows={8}
        autoCorrect
        value={d.text}
        onChangeText={edit("text")}
      />
      <Txt tone="soft" style={{ paddingHorizontal: SPACE.edge, paddingTop: 20 }}>
        {"{{first_name}}, {{name}}, {{email}}, {{day}} and {{date}} are filled in for you."}
      </Txt>
    </FormPage>
  );
}
