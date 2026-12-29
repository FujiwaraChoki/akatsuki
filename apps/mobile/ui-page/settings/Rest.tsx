// Two short pages: the devices that are signed in, and the plan.
import { api } from "@akatsuki/convex";
import { useMutation, useQuery } from "convex/react";
import { useEffect, useState } from "react";
import { getDeviceId } from "../../src/lib/device";
import { useMail } from "../../src/state/mail";
import { planStatus } from "../../src/vm/plan";
import { curly } from "../logic/journal";
import { usePageState } from "../logic/PageProvider";
import { dayAndMonth } from "../logic/pilot";
import { ago } from "../logic/when";
import { AskLeaf } from "../parts/AskLeaf";
import { useLeaf } from "../parts/Leaf";
import { Type } from "../parts/Type";
import { fail, Line, Para, Section, say } from "./parts";

const KIND = { web: "A browser", desktop: "A computer", mobile: "A phone" } as const;

export function Devices() {
  const mail = useMail();
  const page = usePageState();
  const leaf = useLeaf();
  const devices = useQuery(api.devices.list, {});
  const remove = useMutation(api.devices.remove);
  const [here, setHere] = useState<string | null>(null);
  useEffect(() => {
    void getDeviceId().then(setHere);
  }, []);
  const sorted = [...(devices ?? [])].sort(
    (a, b) => Number(b.deviceId === here) - Number(a.deviceId === here) || b.lastSeenAt - a.lastSeenAt,
  );
  return (
    <Section title="Devices" lead="Where this account is open.">
      {sorted.map((d) => (
        <Line
          key={d._id}
          title={curly(d.name)}
          note={
            d.deviceId === here
              ? "This one"
              : `${KIND[d.kind]}, last used ${ago(d.lastSeenAt, page.now, mail.timeZone)}`
          }
          {...(d.deviceId !== here && {
            hint: "Removes this device",
            onPress: () =>
              leaf.open(
                <AskLeaf
                  title={`Remove ${curly(d.name)}?`}
                  text="It gets no more notifications and loses its place in this list. To sign it out, sign out on the device itself."
                  yes="Remove it"
                  no="Keep it"
                  onYes={() =>
                    void remove({ deviceId: d.deviceId })
                      .then(() => say(`${curly(d.name)} is removed.`))
                      .catch(fail)
                  }
                />,
                { label: `Remove ${d.name}` },
              ),
          })}
        />
      ))}
    </Section>
  );
}

/** What is so, never a price or a way to pay: this app sells nothing. */
export function Plan() {
  const mail = useMail();
  const page = usePageState();
  const plan = planStatus(mail.me?.entitlement, mail.me?.billing, Date.now(), mail.timeZone);
  // The day is enough, written as everywhere else on the page.
  const { entitlement, billing } = mail.me ?? {};
  const end =
    entitlement?.state === "trialing" ? (billing?.trialEnd ?? entitlement.until) : billing?.currentPeriodEnd;
  const day = end ? dayAndMonth(end, page.now, mail.timeZone) : null;
  const detail =
    day && entitlement?.state === "active"
      ? billing?.cancelAtPeriodEnd
        ? `It ends on ${day} and does not renew.`
        : `It renews on ${day}.`
      : day && entitlement?.state === "trialing"
        ? `The trial ends on ${day}.`
        : plan.detail;
  return (
    <Section title={plan.title}>
      {detail ? <Para first>{detail}</Para> : null}
      <Para first={!detail}>
        {plan.mailAvailable
          ? plan.managedAi
            ? "It brings in your mail, reads it and writes your answers."
            : "It brings in your mail."
          : "No mail comes in at the moment."}
        {plan.managedAi ? "" : " Reading and writing needs your own key, or a model on your network."}
      </Para>
      <Type as="note" ink="faint" style={{ marginTop: 22 }}>
        Akatsuki is open source, and free for personal use.
      </Type>
    </Section>
  );
}
