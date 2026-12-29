// What can be put into a letter: a photo, a file, or a text written once for many.
import { api } from "@akatsuki/convex";
import { rankSnippets, snippetHtmlToText } from "@akatsuki/mail-model/snippets";
import { useQuery } from "convex/react";
import { router } from "expo-router";
import { useEffect, useState } from "react";
import { ScrollView, View } from "react-native";
import { useMail } from "../../src/state/mail";
import { SPACE } from "../theme";
import { Row, TextAction } from "./Button";
import { addDocuments, addPhotos } from "./files";
import { Thing } from "./Page";
import { Sheet } from "./Sheet";
import { Txt } from "./Txt";

export type Template = (typeof api.snippets.list)["_returnType"][number];

export function AddSheet({
  id,
  open,
  onClose,
  onTemplate,
}: {
  /** The letter. */
  id: string;
  open: boolean;
  onClose: () => void;
  onTemplate: (t: Template) => void;
}) {
  const mail = useMail();
  const [list, setList] = useState(false);
  useEffect(() => {
    if (open) setList(false);
  }, [open]);
  const all = useQuery(api.snippets.list, open && mail.entitled ? {} : "skip");
  // iOS shows its own picker only once this sheet is gone.
  const after = (then: () => void) => {
    onClose();
    setTimeout(then, 350);
  };
  return (
    <Sheet open={open} onClose={onClose} title={list ? "Which template?" : undefined}>
      {list ? (
        <ScrollView style={{ flexGrow: 0 }} keyboardShouldPersistTaps="handled">
          {rankSnippets(all ?? []).map((s) => (
            <Thing
              key={s._id}
              testID={`template-${s.name}`}
              title={s.name}
              side={s.shortcut ? `;${s.shortcut}` : undefined}
              line={snippetHtmlToText(s.bodyHtml).replace(/\s+/g, " ")}
              onPress={() => {
                onClose();
                onTemplate(s);
              }}
            />
          ))}
          {all?.length === 0 ? (
            <View style={{ paddingHorizontal: SPACE.paper }}>
              <Txt tone="soft">There are none yet. A template is a text you send often, ready to put in.</Txt>
              <TextAction
                label="Write the first"
                tone="ink"
                underline
                onPress={() =>
                  after(() => router.push({ pathname: "/settings/[page]", params: { page: "snippet" } }))
                }
                style={{ alignSelf: "flex-start" }}
              />
            </View>
          ) : null}
        </ScrollView>
      ) : (
        <>
          <Row icon="image" title="Photos" onPress={() => after(() => void addPhotos(id))} />
          <Row
            testID="add-file"
            icon="clip"
            title="A file"
            onPress={() => after(() => void addDocuments(id))}
          />
          <Row testID="add-template" icon="draft" title="A template" last onPress={() => setList(true)} />
        </>
      )}
    </Sheet>
  );
}
