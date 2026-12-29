// Who a letter goes to, and from which address. People are lines; the field finds them by name.
import { api } from "@akatsuki/convex";
import { useQuery } from "convex/react";
import { useEffect, useRef, useState } from "react";
import { Platform, type TextInputInstance, View } from "react-native";
import { convex } from "../../src/lib/clients";
import * as haptics from "../../src/lib/haptics";
import { useMail } from "../../src/state/mail";
import { parseAddress } from "../../src/vm/compose";
import { usePageState } from "../logic/PageProvider";
import { type Addr, nameOf } from "../logic/pilot";
import { type Field as Kind, useLetter } from "../logic/useLetter";
import { Field } from "./Field";
import { LeafBody, LeafLine } from "./Leaf";
import { Type, Word } from "./Type";

const NAMES: Record<Kind, string> = { to: "To", cc: "Copy", bcc: "Blind copy" };

export function PeopleLeaf({ letterKey }: { letterKey: string }) {
  const mail = useMail();
  const page = usePageState();
  const { state, add, remove, change } = useLetter(letterKey);
  /** Nobody yet: the first thing to do is to name somebody. */
  const [nobody] = useState(() => !!state && state.to.length + state.cc.length + state.bcc.length === 0);
  const input = useRef<TextInputInstance>(null);
  useEffect(() => {
    // A browser scrolls to a field that is still below the edge: there the leaf arrives first.
    if (!nobody || Platform.OS !== "web") return;
    const t = setTimeout(() => input.current?.focus(), 450);
    return () => clearTimeout(t);
  }, [nobody]);
  const [text, setText] = useState("");
  const [field, setField] = useState<Kind>("to");
  const q = text.trim();
  const contacts = useQuery(api.contacts.search, q ? { q, limit: 5 } : "skip") as Addr[] | undefined;
  if (!state) return null;
  const everyone = (["to", "cc", "bcc"] as const).flatMap((f) => state[f].map((who) => ({ who, f })));
  const has = new Set(everyone.map((x) => x.who.email.toLowerCase()));
  const typed = parseAddress(q);
  const found = (contacts ?? []).filter((c) => !has.has(c.email.toLowerCase()));
  const offers =
    typed && !found.some((c) => c.email.toLowerCase() === typed.email.toLowerCase())
      ? [...found, typed]
      : found;
  const identities = mail.identities.filter((i) => state.kind === "new" || i.accountId === state.accountId);
  const put = (who: Addr) => {
    haptics.tick();
    setText("");
    const email = who.email.toLowerCase();
    const same = (a: Addr) => a.email.toLowerCase() === email && !!a.name;
    // Somebody typed by address has a name when the mailbox knows one: the letter calls them by it everywhere.
    const name = who.name ?? [...(contacts ?? []), ...page.people].find(same)?.name;
    add(field, { email: who.email, ...(name ? { name } : {}) });
    if (name) return;
    void convex
      ?.query(api.contacts.search, { q: who.email, limit: 5 })
      .then((list) => {
        const known = (list as Addr[]).find(same)?.name;
        if (!known) return;
        const call = (a: Addr) => (a.email.toLowerCase() === email && !a.name ? { ...a, name: known } : a);
        change((s) => ({ ...s, to: s.to.map(call), cc: s.cc.map(call), bcc: s.bcc.map(call) }));
      })
      .catch(() => {});
  };
  return (
    <LeafBody title="Who gets it">
      {everyone.map(({ who, f }) => (
        <View key={who.email} style={{ flexDirection: "row", alignItems: "center", minHeight: 54, gap: 16 }}>
          <View style={{ flex: 1 }}>
            <Type as="word" numberOfLines={1}>
              {nameOf(who)}
            </Type>
            <Type as="note" ink="faint" numberOfLines={1}>
              {who.name ? `${NAMES[f]}, ${who.email}` : NAMES[f]}
            </Type>
          </View>
          <Word
            ink="faint"
            accessibilityLabel={`Remove ${nameOf(who)}`}
            onPress={() => {
              haptics.tick();
              remove(f, who.email);
            }}
          >
            Remove
          </Word>
        </View>
      ))}
      <Field
        ref={input}
        label="Add someone"
        bare
        autoFocus={nobody && Platform.OS !== "web"}
        value={text}
        onChangeText={setText}
        placeholder="Add a name or an address"
        keyboardType="email-address"
        returnKeyType="done"
        submitBehavior="submit"
        onSubmitEditing={() => offers[0] && put(offers[0])}
        style={{ marginTop: 4 }}
      />
      <View style={{ flexDirection: "row", gap: 22 }}>
        {(["to", "cc", "bcc"] as const).map((f) => (
          <Word
            key={f}
            ink={field === f ? "full" : "faint"}
            accessibilityState={{ selected: field === f }}
            onPress={() => setField(f)}
          >
            {NAMES[f]}
          </Word>
        ))}
      </View>
      {q
        ? offers.map((c) => (
            <LeafLine
              key={c.email}
              title={nameOf(c)}
              note={c.name ? c.email : "Add this address"}
              onPress={() => put(c)}
            />
          ))
        : null}
      {q && contacts !== undefined && offers.length === 0 ? (
        <Type as="note" ink="faint" style={{ paddingVertical: 12 }}>
          Nobody of that name. A whole address works too.
        </Type>
      ) : null}
      {!q && identities.length > 1 ? (
        <View style={{ paddingTop: 10 }}>
          <Type as="note" ink="faint">
            From
          </Type>
          {identities.map((i) => {
            const on = i.accountId === state.accountId && i.email === state.identityEmail;
            return (
              <LeafLine
                key={`${i.accountId}:${i.email}`}
                title={i.email}
                ink={on ? "full" : "faint"}
                selected={on}
                onPress={() => {
                  haptics.tick();
                  change((s) => ({ ...s, accountId: i.accountId as string, identityEmail: i.email }));
                }}
              />
            );
          })}
        </View>
      ) : null}
    </LeafBody>
  );
}
