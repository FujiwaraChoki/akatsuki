// One letter on screen: its words from the reply store, what surrounds them from the letters, and the changes a person
// makes to either.
import { useReply } from "@akatsuki/pilot/react";
import { useCallback, useMemo, useSyncExternalStore } from "react";
import {
  type PickedFile,
  pendingAttachment,
  pickDocuments,
  pickPhotos,
  uploadPicked,
} from "../../src/lib/attachments";
import { errorText } from "../../src/lib/errors";
import { showToast } from "../../src/state/toasts";
import {
  addAttachment,
  attachmentsOf,
  type ComposeState,
  dedupe,
  removeAttachment,
  removeRecipient,
  updateAttachment,
} from "../../src/vm/compose";
import type { Addr } from "./pilot";
import { letters, replies } from "./state";

const same = (a: Addr, b: Addr) => a.email.toLowerCase() === b.email.toLowerCase();

export type Field = "to" | "cc" | "bcc";

export function useLetter(key: string) {
  const state = useSyncExternalStore(
    letters.subscribe,
    () => letters.get(key),
    () => null,
  );
  const reply = useReply(replies, key);

  const change = useCallback((f: (s: ComposeState) => ComposeState) => letters.change(key, f), [key]);
  const add = useCallback(
    (field: Field, who: Addr) =>
      change((s) => ({
        ...s,
        // A person is in one place only, however the address was typed.
        to: s.to.filter((a) => !same(a, who)),
        cc: s.cc.filter((a) => !same(a, who)),
        bcc: s.bcc.filter((a) => !same(a, who)),
        [field]: dedupe([...s[field].filter((a) => !same(a, who)), who]),
      })),
    [change],
  );
  const remove = useCallback(
    (field: Field, email: string) => change((s) => removeRecipient(s, field, email)),
    [change],
  );

  const attach = useCallback(
    async (from: "files" | "photos") => {
      let picked: PickedFile[];
      try {
        picked = await (from === "files" ? pickDocuments() : pickPhotos());
      } catch {
        showToast({ id: "attach", text: "Could not open your files.", tone: "error" });
        return;
      }
      for (const f of picked) {
        const a = pendingAttachment(f);
        change((s) => addAttachment(s, a));
        if (a.status !== "uploading") continue;
        uploadPicked(f)
          .then((uploadId) => change((s) => updateAttachment(s, a.key, { status: "ready", uploadId })))
          .catch((e) => change((s) => updateAttachment(s, a.key, { status: "error", error: errorText(e) })));
      }
    },
    [change],
  );
  const detach = useCallback((file: string) => change((s) => removeAttachment(s, file)), [change]);

  return useMemo(
    () => ({
      key,
      state,
      reply,
      files: state ? attachmentsOf(state) : [],
      change,
      add,
      remove,
      attach,
      detach,
    }),
    [key, state, reply, change, add, remove, attach, detach],
  );
}
export type LetterView = ReturnType<typeof useLetter>;
