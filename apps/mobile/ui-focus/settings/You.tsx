// Your name, and the devices that are signed in.
import { senderName } from "@akatsuki/ai/sender";
import { api } from "@akatsuki/convex";
import { useMutation, useQuery } from "convex/react";
import { useEffect, useState } from "react";
import { getDeviceId } from "../../src/lib/device";
import { useMail } from "../../src/state/mail";
import { TextAction } from "../kit/Button";
import { ask } from "../kit/confirm";
import { Field, FormPage, Group, Page, Thing } from "../kit/Page";
import { dayOf } from "../logic/mail";
import { tell } from "../state/prefs";

export function NameScreen() {
  const mail = useMail();
  const update = useMutation(api.me.updateProfile);
  const was = senderName(mail.me?.name);
  const [name, setName] = useState(was);
  return (
    <FormPage
      title="What name do you sign with?"
      lead="Akatsuki signs its drafts with it. The name beside each address is under Mailboxes."
      dirty={name.trim() !== was}
      onSave={async () => {
        if (!senderName(name)) return "Write the name people know you by.";
        await update({ name: senderName(name) });
        return null;
      }}
    >
      <Field
        label="Name"
        testID="name"
        autoFocus={!was}
        value={name}
        onChangeText={setName}
        maxLength={200}
        autoComplete="name"
        autoCapitalize="words"
        last
      />
    </FormPage>
  );
}

const KIND: Record<string, string> = { web: "Browser", desktop: "Computer", mobile: "Phone or tablet" };

export function DevicesScreen() {
  const mail = useMail();
  const devices = useQuery(api.devices.list, {});
  const remove = useMutation(api.devices.remove);
  const [mine, setMine] = useState<string | null>(null);
  useEffect(() => {
    getDeviceId()
      .then(setMine)
      .catch(() => {});
  }, []);
  const seen = (at: number) => {
    const { title, time } = dayOf(at, Date.now(), mail.timeZone);
    return title === "Today" ? `today, ${time}` : title === "Yesterday" ? "yesterday" : title;
  };
  // This one first, then the one used last.
  const sorted = [...(devices ?? [])].sort(
    (a, b) => Number(b.deviceId === mine) - Number(a.deviceId === mine) || b.lastSeenAt - a.lastSeenAt,
  );
  return (
    <Page
      title="Devices"
      lead="Where you use Akatsuki. A device you remove gets no more notifications; to end its session, sign out there."
    >
      <Group>
        {sorted.map((d) => {
          const here = d.deviceId === mine;
          return (
            <Thing
              key={d._id}
              title={d.name}
              line={here ? "This one" : `${KIND[d.kind] ?? "Device"}, last used ${seen(d.lastSeenAt)}`}
              trailing={
                here ? undefined : (
                  <TextAction
                    label="Remove"
                    spoken={`Remove ${d.name}`}
                    onPress={() =>
                      ask(
                        {
                          title: `Remove ${d.name}?`,
                          text: "It gets no more notifications. It is listed again when Akatsuki is opened there.",
                          go: "Remove",
                        },
                        () => void tell(remove({ deviceId: d.deviceId }), `Removed ${d.name}`),
                      )
                    }
                  />
                )
              }
            />
          );
        })}
      </Group>
    </Page>
  );
}
