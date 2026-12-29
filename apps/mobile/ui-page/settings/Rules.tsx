// Rules, written as the sentences they are. A rule belongs to one mailbox and acts on mail that arrives from now on.
import type { Id } from "@akatsuki/convex";
import { api } from "@akatsuki/convex";
import { matchRule, type Rule, SYS } from "@akatsuki/mail-model";
import { useMutation, useQuery } from "convex/react";
import { useState } from "react";
import { View } from "react-native";
import * as haptics from "../../src/lib/haptics";
import { useMail } from "../../src/state/mail";
import { accountName } from "../logic/accounts";
import { usePageState } from "../logic/PageProvider";
import { capitalize, countOf, nameOf } from "../logic/pilot";
import {
  ACTS,
  type Act,
  BLOCKED,
  CATEGORIES,
  type Cond,
  type CondField,
  categoryWords,
  condText,
  FIELDS,
  fromThreadAction,
  MAX_ACTS,
  MAX_CONDS,
  ruleName,
  sayAct,
  sayCond,
  sayRule,
  textCond,
  textProblem,
  toThreadAction,
} from "../logic/rules";
import { Button } from "../parts/Button";
import { goBack } from "../parts/Chapter";
import { Field } from "../parts/Field";
import { LeafBody, LeafLine, useLeaf } from "../parts/Leaf";
import { Type, Word } from "../parts/Type";
import { Aside, Change, fail, goTo, Line, Section, say } from "./parts";

type Saved = (typeof api.rules.list)["_returnType"][number];

function useWords() {
  const mail = useMail();
  const page = usePageState();
  return {
    labels: mail.labels,
    accounts: mail.accounts,
    nameOf: (email: string) => {
      const who = page.people.find((x) => x.email.toLowerCase() === email.toLowerCase());
      return who ? nameOf(who) : email;
    },
  };
}

export function Rules() {
  const mail = useMail();
  const rules = useQuery(api.rules.list, mail.entitled ? {} : "skip");
  const words = useWords();
  const sorted = [...(rules ?? [])].sort((a, b) => a.order - b.order);
  return (
    <Section
      title="Rules"
      lead="They act on mail as it arrives, never on what is here already."
      right={mail.accounts.length > 0 ? <Word onPress={() => goTo("rule")}>New</Word> : null}
    >
      {rules && sorted.length === 0 ? (
        <Type as="past" ink="faint">
          None yet. Akatsuki sets newsletters and receipts aside without one; a rule is for the rest.
        </Type>
      ) : null}
      {sorted.map((r) => {
        const account =
          mail.accounts.length > 1 && r.accountId ? mail.accountById.get(r.accountId) : undefined;
        const note = [
          account ? `In ${accountName(account, mail.accounts)}` : null,
          r.enabled ? null : account ? "paused" : "Paused",
        ]
          .filter(Boolean)
          .join(", ");
        return (
          <View key={r._id} style={{ paddingBottom: 8 }}>
            <Line
              title={
                r.name.startsWith(BLOCKED)
                  ? `Nothing from ${r.name.slice(BLOCKED.length)} reaches you.`
                  : sayRule(
                      r.rule,
                      r.actions.map((a) => fromThreadAction(a, mail.labels)),
                      words,
                    )
              }
              note={note}
              ink={r.enabled ? "full" : "faint"}
              onPress={() => goTo("rule", r._id)}
            />
          </View>
        );
      })}
    </Section>
  );
}

export function RulePage({ id }: { id: string | null }) {
  const rules = useQuery(api.rules.list, {});
  if (rules === undefined) return <Section title="Rule">{null}</Section>;
  const saved = rules.find((r) => r._id === id) ?? null;
  if (id && !saved)
    return (
      <Section title="Rule">
        <Type ink="faint">This rule is no longer there.</Type>
      </Section>
    );
  return (
    <Form
      key={id ?? "new"}
      saved={saved}
      order={saved?.order ?? Math.max(0, ...rules.map((r) => r.order + 1))}
    />
  );
}

function Form({ saved, order }: { saved: Saved | null; order: number }) {
  const mail = useMail();
  const page = usePageState();
  const leaf = useLeaf();
  const words = useWords();
  const saveIt = useMutation(api.rules.save);
  const remove = useMutation(api.rules.remove);
  // Null: every mailbox. A rule that came without one keeps it that way.
  const [accountId, setAccount] = useState<string | null>(
    saved ? (saved.accountId ?? null) : (mail.accounts[0]?._id ?? null),
  );
  const [rule, setRule] = useState<Rule>(saved?.rule ?? { match: "all", conds: [] });
  const [acts, setActs] = useState<Act[]>(saved?.actions.map((a) => fromThreadAction(a, mail.labels)) ?? []);
  const [busy, setBusy] = useState(false);
  const account = accountId ? mail.accountById.get(accountId) : undefined;
  const labels = mail.labels.filter((l) => l.accountId === accountId && !l.pendingDelete && !l.hidden);
  const blocked = saved?.name.startsWith(BLOCKED) === true;
  const whole = rule.conds.length > 0 && acts.length > 0;

  const setCond = (at: number | null, c: Cond | null) =>
    setRule((r) => ({
      ...r,
      conds:
        at === null
          ? c
            ? [...r.conds, c]
            : r.conds
          : r.conds.flatMap((x, i) => (i === at ? (c ? [c] : []) : [x])),
    }));
  const setAct = (at: number | null, a: Act | null) =>
    setActs((xs) =>
      at === null ? (a ? [...xs, a] : xs) : xs.flatMap((x, i) => (i === at ? (a ? [a] : []) : [x])),
    );

  // ───────────── what a word of the sentence can be ─────────────
  const cond = (at: number | null) => {
    const now = at === null ? null : (rule.conds[at] ?? null);
    const done = (c: Cond | null) => {
      leaf.close();
      setCond(at, c);
    };
    const field = (f: CondField) => {
      const info = FIELDS.find((x) => x.f === f);
      if (info?.ask)
        return leaf.open(
          <TextLeaf
            field={f}
            title={info.title}
            value={now?.f === f ? (condText(now) ?? "") : ""}
            onDone={done}
          />,
          { label: info.title },
        );
      if (f === "is_bulk" || f === "needs_reply" || f === "vip") return done({ f, eq: true });
      if (f === "triage")
        return leaf.open(
          <LeafBody title="Which kind of mail?">
            {CATEGORIES.map((c) => (
              <LeafLine
                key={c}
                title={capitalize(categoryWords(c))}
                onPress={() => done({ f: "triage", category: c })}
              />
            ))}
          </LeafBody>,
          { label: "Kind of mail" },
        );
      return leaf.open(
        <LeafBody title="Which label?">
          <LeafLine title="A star" onPress={() => done({ f: "label", key: SYS.starred })} />
          {labels
            .filter((l) => l.labelKey.startsWith("l:") && !l.role)
            .map((l) => (
              <LeafLine key={l._id} title={l.name} onPress={() => done({ f: "label", key: l.labelKey })} />
            ))}
        </LeafBody>,
        { label: "Label" },
      );
    };
    leaf.open(
      <LeafBody title={now ? capitalize(sayCond(now, words)) : "When what happens?"}>
        {now && FIELDS.find((x) => x.f === now.f)?.ask ? (
          <LeafLine title="Change it" onPress={() => field(now.f)} />
        ) : null}
        {now && "eq" in now && typeof now.eq === "boolean" ? (
          <LeafLine
            title={capitalize(sayCond({ ...now, eq: !now.eq } as Cond, words))}
            onPress={() => done({ ...now, eq: !now.eq } as Cond)}
          />
        ) : null}
        {now ? <LeafLine title="Leave it out" ink="faint" onPress={() => done(null)} /> : null}
        {now ? null : FIELDS.map((x) => <LeafLine key={x.f} title={x.title} onPress={() => field(x.f)} />)}
      </LeafBody>,
      { label: "Condition" },
    );
  };
  const act = (at: number | null) => {
    const now = at === null ? null : (acts[at] ?? null);
    const done = (a: Act | null) => {
      leaf.close();
      setAct(at, a);
    };
    const folders = labels.filter((l) => l.exclusive && !["drafts", "sent"].includes(l.role ?? ""));
    const own = labels.filter(
      (l) => l.labelKey.startsWith("l:") && !l.exclusive && !l.role && l.kind !== "system",
    );
    const choose = (type: "label" | "move") =>
      leaf.open(
        <LeafBody title={type === "label" ? "Which label?" : "Which folder?"}>
          {(type === "label" ? own : folders).map((l) => (
            <LeafLine
              key={l._id}
              title={l.name}
              onPress={() =>
                done(type === "label" ? { type, labelId: l._id } : { type, folderKey: l.labelKey })
              }
            />
          ))}
        </LeafBody>,
        { label: type === "label" ? "Label" : "Folder" },
      );
    leaf.open(
      <LeafBody title={now ? capitalize(sayAct(now, mail.labels)) : "Then do what?"}>
        {ACTS.filter(
          (x) =>
            x.type !== now?.type &&
            (x.type !== "label" || own.length > 0) &&
            (x.type !== "move" || folders.length > 0) &&
            !acts.some((a) => a.type === x.type && x.type !== "label"),
        ).map((x) => (
          <LeafLine
            key={x.type}
            title={now ? `${x.title} instead` : x.title}
            onPress={() => {
              if (x.type === "label" || x.type === "move") choose(x.type);
              else done({ type: x.type });
            }}
          />
        ))}
        {now ? <LeafLine title="Leave it out" ink="faint" onPress={() => done(null)} /> : null}
      </LeafBody>,
      { label: "Action" },
    );
  };
  const move = (to: string | null) => {
    leaf.close();
    if (to === accountId) return;
    setAccount(to);
    // Labels and folders belong to their mailbox.
    setActs((xs) => xs.filter((x) => x.type !== "label" && x.type !== "move" && x.type !== "custom"));
    setRule((r) => ({ ...r, conds: r.conds.filter((c) => c.f !== "label" || c.key.startsWith("sys:")) }));
  };
  const mailbox = () =>
    leaf.open(
      <LeafBody title="In which mailbox?">
        {mail.accounts.map((a) => (
          <LeafLine
            key={a._id}
            title={accountName(a, mail.accounts)}
            note={accountName(a, mail.accounts) === a.email ? null : a.email}
            ink={a._id === accountId ? "full" : "soft"}
            selected={a._id === accountId}
            onPress={() => move(a._id)}
          />
        ))}
        <LeafLine
          title="In every mailbox"
          ink={accountId === null ? "full" : "soft"}
          selected={accountId === null}
          onPress={() => move(null)}
        />
      </LeafBody>,
      { label: "Mailbox" },
    );

  // ───────────── saving ─────────────
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  const actsKept =
    !!saved &&
    accountId === (saved.accountId ?? null) &&
    same(
      acts,
      saved.actions.map((a) => fromThreadAction(a, mail.labels)),
    );
  const changed = !saved || !actsKept || !same(rule, saved.rule);
  const actions = (): Saved["actions"] => {
    if (saved && actsKept) return saved.actions;
    const each = (account ? [account] : mail.accounts).map((x) =>
      acts.map((a) => toThreadAction(a, x, mail.labels)),
    );
    // Google takes a label away where another provider moves the letter: one rule cannot be both.
    if (each.length === 0 || each.some((x) => !same(x, each[0])))
      throw new Error("Your mailboxes do this in different ways. Choose one of them for this rule.");
    return each[0] as Saved["actions"];
  };
  const build = () => ({
    ...(saved ? { ruleId: saved._id } : {}),
    ...(accountId ? { accountId: accountId as Id<"mailAccounts"> } : {}),
    name: blocked && saved ? saved.name : ruleName(sayRule(rule, acts, words)),
    enabled: saved?.enabled ?? true,
    order,
    rule,
    actions: actions(),
  });
  const save = async (paused?: boolean) => {
    if (busy) return;
    setBusy(true);
    try {
      if (saved && paused !== undefined) {
        const { _id, _creationTime, ...rest } = saved;
        await saveIt({ ...rest, ruleId: _id, enabled: !paused });
      } else await saveIt(build() as Parameters<typeof saveIt>[0]);
      haptics.success();
      say(
        paused
          ? "The rule is paused."
          : saved && paused === undefined
            ? "The rule is saved."
            : "It acts on mail from now on.",
      );
      goBack();
    } catch (e) {
      fail(e instanceof Error && !("data" in e) && e.message.length < 120 ? e.message : e);
    }
    setBusy(false);
  };
  const drop = () => {
    if (!saved) return;
    const { _id, _creationTime, ...rest } = saved;
    void remove({ ruleId: _id })
      .then(() => {
        say(blocked ? "Their mail reaches you again." : "The rule is gone.", {
          label: "Undo",
          run: () => void saveIt(rest).catch(fail),
        });
        goBack();
      })
      .catch(fail);
  };
  const caught = whole
    ? page.rows.filter(
        (r) =>
          (accountId === null || r.accountId === accountId) &&
          matchRule(rule, {
            ...(r.lastFrom && { fromEmail: r.lastFrom.email }),
            participants: r.participants.map((x) => x.email),
            labelKeys: r.labelKeys,
            ...(r.triage && { triage: r.triage }),
            isBulk: r.isBulk,
            subject: r.subject,
            accountId: r.accountId,
            vip: false,
          }),
      ).length
    : 0;

  if (blocked && saved)
    return (
      <Section title="Blocked">
        <Type as="page">{`Nothing from ${saved.name.slice(BLOCKED.length)} reaches your page. It goes to spam.`}</Type>
        <Word style={{ alignSelf: "flex-start", marginTop: 18 }} onPress={drop}>
          Let them write again
        </Word>
      </Section>
    );
  return (
    <Section
      title={saved ? "Rule" : "New rule"}
      right={
        whole && changed ? (
          <Word disabled={busy} onPress={() => void save()}>
            Save
          </Word>
        ) : null
      }
    >
      <Type as="page" ink="soft">
        {"When "}
        {rule.conds.map((c, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: conditions are positional
          <Type as="page" ink="soft" key={i}>
            {i > 0 ? " " : ""}
            {i > 0 ? (
              <Change onPress={() => setRule((r) => ({ ...r, match: r.match === "all" ? "any" : "all" }))}>
                {rule.match === "all" ? "and" : "or"}
              </Change>
            ) : null}
            {i > 0 ? " " : ""}
            <Change onPress={() => cond(i)}>{sayCond(c, words)}</Change>
          </Type>
        ))}
        {rule.conds.length === 0 ? <Change onPress={() => cond(null)}>something happens</Change> : null}
        {", "}
        {acts.map((a, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: actions are positional
          <Type as="page" ink="soft" key={i}>
            {i > 0 ? (i === acts.length - 1 ? " and " : ", ") : ""}
            <Change onPress={() => act(i)}>{sayAct(a, mail.labels)}</Change>
          </Type>
        ))}
        {acts.length === 0 ? <Change onPress={() => act(null)}>do something</Change> : null}.
      </Type>
      {mail.accounts.length > 1 ? (
        <Type as="past" ink="faint" style={{ paddingTop: 14 }}>
          {"It acts in "}
          <Change onPress={mailbox}>{account ? accountName(account, mail.accounts) : "every mailbox"}</Change>
          .
        </Type>
      ) : null}
      {whole ? (
        <Aside>
          {caught === 0
            ? "Nothing in your inbox would have been caught by it."
            : `It would have caught ${countOf(caught, "conversation", "conversations")} in your inbox.`}
        </Aside>
      ) : null}
      <View style={{ alignItems: "flex-start", paddingTop: 22 }}>
        {rule.conds.length > 0 && rule.conds.length < MAX_CONDS ? (
          <Word ink="soft" onPress={() => cond(null)}>
            Add a condition
          </Word>
        ) : null}
        {acts.length > 0 && acts.length < MAX_ACTS ? (
          <Word ink="soft" onPress={() => act(null)}>
            Do something more
          </Word>
        ) : null}
        {saved ? (
          <>
            {changed ? null : (
              <Word ink="soft" onPress={() => void save(saved.enabled)}>
                {saved.enabled ? "Pause it" : "Start it again"}
              </Word>
            )}
            <Word ink="faint" onPress={drop}>
              Delete the rule
            </Word>
          </>
        ) : null}
      </View>
    </Section>
  );
}

function TextLeaf({
  field,
  title,
  value,
  onDone,
}: {
  field: CondField;
  title: string;
  value: string;
  onDone: (c: Cond) => void;
}) {
  const page = usePageState();
  const info = FIELDS.find((x) => x.f === field);
  const [text, setText] = useState(value);
  const [asked, setAsked] = useState(false);
  const problem = textProblem(field, text);
  const c = textCond(field, text);
  const typed = text.trim().toLowerCase();
  const people =
    field === "from_email"
      ? page.people
          .filter((a) => !typed || `${a.name ?? ""} ${a.email}`.toLowerCase().includes(typed))
          .filter((a) => a.email.toLowerCase() !== typed)
          .slice(0, 3)
      : [];
  const done = () => {
    setAsked(true);
    if (c && !problem) onDone(c);
  };
  return (
    <LeafBody title={title} footer={<Button title="Done" disabled={!c} onPress={done} />}>
      <Field
        label={info?.ask ?? "Words"}
        value={text}
        onChangeText={setText}
        autoFocus
        placeholder={info?.example}
        keyboardType={field.endsWith("email") ? "email-address" : "default"}
        returnKeyType="done"
        submitBehavior="submit"
        onSubmitEditing={done}
        problem={asked ? problem : null}
      />
      {people.map((a) => (
        <LeafLine
          key={a.email}
          title={nameOf(a)}
          note={a.name ? a.email : null}
          onPress={() => onDone({ f: "from_email", eq: a.email.toLowerCase() })}
        />
      ))}
    </LeafBody>
  );
}
