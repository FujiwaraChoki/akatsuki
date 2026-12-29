// Opening and adding files: one place for both, with the words for when it does not work.
import type { Id } from "@akatsuki/convex";
import * as Linking from "expo-linking";
import {
  type PickedFile,
  pendingAttachment,
  pickDocuments,
  pickPhotos,
  uploadPicked,
} from "../../src/lib/attachments";
import { requireWorker } from "../../src/lib/clients";
import { errorText } from "../../src/lib/errors";
import { addAttachment, updateAttachment } from "../../src/vm/compose";
import { complain } from "../state/actions";
import { letters } from "../state/stores";

export function openAttachment(messageId: string, partId: string): void {
  Promise.resolve()
    .then(() => requireWorker().createLink(messageId as Id<"messages">, partId))
    .then((r) => Linking.openURL(r.url))
    .catch((e) => complain("attachment", `The file could not be opened. ${errorText(e)}`));
}

async function add(key: string, files: PickedFile[]) {
  for (const f of files) {
    const a = pendingAttachment(f);
    letters.update(key, (s) => addAttachment(s, a));
    if (a.status === "error") continue;
    uploadPicked(f)
      .then((uploadId) =>
        letters.update(key, (s) => updateAttachment(s, a.key, { status: "ready", uploadId }), "app"),
      )
      .catch((e) =>
        letters.update(
          key,
          (s) => updateAttachment(s, a.key, { status: "error", error: errorText(e) }),
          "app",
        ),
      );
  }
}
export const addDocuments = (key: string) =>
  pickDocuments()
    .then((f) => add(key, f))
    .catch((e) => complain("attachment", errorText(e)));
export const addPhotos = (key: string) =>
  pickPhotos()
    .then((f) => add(key, f))
    .catch((e) => complain("attachment", errorText(e)));
