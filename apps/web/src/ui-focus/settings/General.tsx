// How mail leaves, what is shown of it, and how Akatsuki looks. Every answer is one `me.updatePrefs` patch.
import { senderName } from "@akatsuki/ai/sender";
import { useState } from "react";
import type { Prefs } from "../../backend/types.ts";
import { setAppearance } from "../../lib/theme.ts";
import { useMailbox } from "../data/mailbox.tsx";
import { Button, TextAction } from "../kit/controls.tsx";
import { Dialog } from "../kit/Layer.tsx";
import { usePhone } from "../kit/phone.ts";
import { RowField } from "../kit/Rows.tsx";
import { Ask, Choice, Form, Part, useTell } from "./parts.tsx";

export function General() {
  const { me, m, prefs } = useMailbox();
  const tell = useTell();
  const phone = usePhone();
  const [open, setOpen] = useState<null | "name" | "receipts">(null);
  const close = () => setOpen(null);
  const set = (patch: Partial<Prefs>) => tell(m.updatePrefs({ patch }));
  const receipts = prefs.readReceipts.enabled;
  return (
    <Part id="general" title="General">
      <Ask q="What name do you sign with?">
        <TextAction ink className="fo-choose" aria-haspopup="dialog" onClick={() => setOpen("name")}>
          {senderName(me.name) || "No name yet"}
        </TextAction>
      </Ask>
      <Ask q="How long can you take back a message?">
        <Choice
          label="Taking back"
          value={prefs.undoSendSeconds}
          options={([0, 5, 10, 20, 30] as const).map((id) => ({
            id: id as Prefs["undoSendSeconds"],
            label: id === 0 ? "Not at all" : `${id} seconds`,
          }))}
          onPick={(undoSendSeconds) => set({ undoSendSeconds })}
        />
      </Ask>
      <Ask
        q="Do messages show their pictures?"
        note={
          prefs.remoteImages === "block"
            ? "A picture can tell the sender that you opened the message, so you decide each time."
            : "They are loaded through Akatsuki. The sender may see that the message was opened, but not from where."
        }
      >
        <Choice
          label="Pictures"
          value={prefs.remoteImages}
          options={[
            { id: "block", label: "When I ask" },
            { id: "proxy", label: "Always" },
          ]}
          onPick={(remoteImages) => set({ remoteImages })}
        />
      </Ask>
      <Ask q="Can you ask for a read receipt?">
        <Choice
          label="Read receipts"
          value={receipts ? "on" : "off"}
          options={[
            { id: "off", label: "No" },
            { id: "on", label: "Yes, for single messages" },
          ]}
          onPick={(v) =>
            v === "on"
              ? setOpen("receipts")
              : set({ readReceipts: { ...prefs.readReceipts, enabled: false } })
          }
        />
      </Ask>
      <Ask
        q="Do messages you opened stay on this device?"
        note={prefs.cacheBodiesOnDevice ? "The newest, up to 250 MB. They open at once." : undefined}
      >
        <Choice
          label="On this device"
          value={prefs.cacheBodiesOnDevice ? "yes" : "no"}
          options={[
            { id: "yes", label: "Yes" },
            { id: "no", label: "No" },
          ]}
          onPick={(v) => set({ cacheBodiesOnDevice: v === "yes" })}
        />
      </Ask>
      <Ask
        q="What does your phone show when mail arrives?"
        note={
          prefs.notifications === "full"
            ? "Sender and subject pass through Expo and Apple or Google, and stand on your lock screen."
            : undefined
        }
      >
        <Choice
          label="Notifications"
          value={prefs.notifications}
          options={[
            { id: "off", label: "Nothing" },
            { id: "private", label: "How many" },
            { id: "full", label: "Sender and subject" },
          ]}
          onPick={(notifications) => set({ notifications })}
        />
      </Ask>
      <Ask q="Light or dark?">
        <Choice
          label="Appearance"
          value={prefs.theme}
          options={[
            { id: "system", label: "Like this device" },
            { id: "light", label: "Light" },
            { id: "dark", label: "Dark" },
          ]}
          onPick={(theme) => tell(setAppearance({ theme }, (patch) => m.updatePrefs({ patch })))}
        />
      </Ask>
      {!phone && (
        <Ask q="Which keys do you know by heart?" note="Press ? anywhere to see the ones that work there.">
          <Choice
            label="Keys"
            value={prefs.keymap}
            options={[
              { id: "superhuman", label: "Superhuman’s" },
              { id: "gmail", label: "Gmail’s" },
            ]}
            onPick={(keymap) => set({ keymap })}
          />
        </Ask>
      )}

      <Dialog open={open === "name"} onClose={close} title="What name do you sign with?">
        <Name onClose={close} />
      </Dialog>
      <Dialog
        open={open === "receipts"}
        onClose={close}
        title="Read receipts are often wrong"
        actions={
          <>
            <TextAction onClick={close}>Leave them off</TextAction>
            <Button
              quiet
              onClick={() => {
                close();
                void set({ readReceipts: { enabled: true, warningAcknowledgedAt: Date.now() } });
              }}
            >
              I understand, turn them on
            </Button>
          </>
        }
      >
        <p className="fo-dialog__text">
          Akatsuki adds a tiny picture to the messages you choose. Many mail apps block it, and Apple Mail
          loads every picture ahead of time, so a message can look opened when nobody read it, or never look
          opened at all. The people you write to are not told. Take it as a hint, never as proof.
        </p>
      </Dialog>
    </Part>
  );
}

function Name({ onClose }: { onClose: () => void }) {
  const { me, m } = useMailbox();
  const [name, setName] = useState(senderName(me.name));
  return (
    <Form
      onClose={onClose}
      onSave={async () => {
        if (!senderName(name)) return "Write the name people know you by.";
        await m.updateProfile({ name: senderName(name) });
      }}
    >
      <p className="fo-dialog__text">
        Akatsuki signs its drafts with it. The name beside each address is under Accounts.
      </p>
      <div className="fo-rows">
        <RowField
          data-autofocus
          label="Name"
          autoComplete="name"
          maxLength={200}
          value={name}
          onText={setName}
        />
      </div>
    </Form>
  );
}
