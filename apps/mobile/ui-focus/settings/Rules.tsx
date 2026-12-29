// What happens to new mail by itself, each rule as one sentence; and the page that makes one.
import type { Id } from "@akatsuki/convex";
import { api } from "@akatsuki/convex";
import { useMutation, useQuery } from "convex/react";
import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { View } from "react-native";
import { useMail } from "../../src/state/mail";
import { IconButton, TextAction } from "../kit/Button";
import { ask } from "../kit/confirm";
import {
  type Choice,
  ChoiceSheet,
  Field,
  FieldChoice,
  FormPage,
  Group,
  Page,
  Question,
  Thing,
} from "../kit/Page";
import { Txt } from "../kit/Txt";
import {
  ACTS,
  type Act,
  blockedBy,
  blockName,
  CONDS,
  type Cond,
  condLabel,
  condOf,
  fromAction,
  KINDS,
  MAX_ACTS,
  MAX_CONDS,
  type Rule,
  type RuleView,
  ruleName,
  ruleProblem,
  ruleSentence,
  tidy,
  toAction,
  typedOf,
  withTyped,
} from "../logic/rules";
import { accountName } from "../logic/words";
import { say } from "../state/actions";
import { tell } from "../state/prefs";
import { SPACE } from "../theme";

const to = (params: Record<string, string> = {}) =>
  router.push({ pathname: "/settings/[page]", params: { page: "rule", ...params } });
const back = () => (router.canGoBack() ? router.back() : router.replace("/settings"));

/** A saved rule without what the server adds, to save it again. */
const again = (r: RuleView) => ({
  ...(r.accountId && { accountId: r.accountId }),
  name: r.name,
  enabled: r.enabled,
  order: r.order,
  rule: r.rule,
  actions: r.actions,
});

export function RulesScreen() {
  const mail = useMail();
  const rules = useQuery(api.rules.list, mail.entitled ? {} : "skip");
  const save = useMutation(api.rules.save);
  const mine = rules?.filter((r) => blockedBy(r) === null).sort((a, b) => a.order - b.order);
  const blocked = (rules?.length ?? 0) - (mine?.length ?? 0);
  return (
    <Page
      testID="rules"
      title="Rules for new mail"
      lead="They act the moment a message arrives, and never on mail that is already here."
    >
      <Group>
        {mine?.map((r) => (
          <Thing
            key={r._id}
            long
            title={ruleSentence(r, mail.labels)}
            line={[
              r.enabled ? null : "Paused.",
              mail.accounts.length > 1 && r.accountId && mail.accountById.get(r.accountId)
                ? `Only in ${accountName(mail.accountById.get(r.accountId)!)}.`
                : null,
            ]
              .filter(Boolean)
              .join(" ")}
            onPress={() => to({ id: r._id })}
            trailing={
              <TextAction
                label={r.enabled ? "Pause" : "Resume"}
                spoken={`${r.enabled ? "Pause" : "Resume"} ${r.name}`}
                onPress={() => void tell(save({ ruleId: r._id, ...again(r), enabled: !r.enabled }))}
              />
            }
          />
        ))}
        {mine ? (
          <Question
            testID="add-rule"
            q={mine.length === 0 ? "Make the first rule" : "Make another"}
            leads
            onPress={() => to()}
          />
        ) : null}
      </Group>
      {blocked > 0 ? (
        <Group>
          <Question
            q="Blocked people"
            answer={String(blocked)}
            leads
            onPress={() => router.push({ pathname: "/settings/[page]", params: { page: "people" } })}
          />
        </Group>
      ) : null}
    </Page>
  );
}

export function RuleScreen() {
  const { id, from } = useLocalSearchParams<{ id?: string; from?: string }>();
  const mail = useMail();
  const rules = useQuery(api.rules.list, mail.entitled ? {} : "skip");
  if (!rules || mail.accounts.length === 0) return <Page title="" />;
  const rule = rules.find((r) => r._id === id);
  if (id && !rule) return <Page title="This rule is gone" />;
  return <RuleForm key={id ?? "new"} existing={rule} from={from} order={rules.length} />;
}

type Pick =
  | null
  | "account"
  | { cond: number; what: "f" | "value" }
  | { act: number; what: "type" | "value" };

function RuleForm({ existing, from, order }: { existing?: RuleView; from?: string; order: number }) {
  const mail = useMail();
  const save = useMutation(api.rules.save);
  const remove = useMutation(api.rules.remove);
  const boxes = mail.accounts.filter((a) => a.status !== "removing");
  const [accountId, setAccountId] = useState<string>(existing?.accountId ?? boxes[0]?._id ?? "");
  const [rule, setRule] = useState<Rule>(
    existing?.rule ?? { match: "all", conds: [{ f: "from_email", eq: from ?? "" }] },
  );
  const [acts, setActs] = useState<Act[]>(
    existing?.actions.map((a) => fromAction(a, mail.labels)) ?? [{ type: "archive" }],
  );
  const [pick, setPick] = useState<Pick>(null);
  const [touched, setTouched] = useState(false);

  const account = mail.accountById.get(accountId);
  const here = mail.labels.filter(
    (l) => l.accountId === accountId && l.labelKey.startsWith("l:") && !l.hidden && !l.pendingDelete,
  );
  const labels = here.filter((l) => !l.exclusive);
  const folders = here.filter((l) => l.exclusive && l.role !== "drafts" && l.role !== "sent");
  const change = (next: Partial<Rule>) => {
    setTouched(true);
    setRule((r) => ({ ...r, ...next }));
  };
  const setCond = (i: number, c: Cond) => change({ conds: rule.conds.map((x, j) => (j === i ? c : x)) });
  const setAct = (i: number, a: Act) => {
    setTouched(true);
    setActs((all) => all.map((x, j) => (j === i ? a : x)));
  };
  const drop = () =>
    void tell(remove({ ruleId: existing!._id })).then((ok) => {
      if (!ok) return;
      back();
      say("The rule is gone", () => void tell(save(again(existing!))));
    });

  const answerOf = (c: Cond): string => {
    if (c.f === "triage") return KINDS.find((k) => k.id === c.category)?.label ?? c.category;
    if (c.f === "label") return here.find((l) => l.labelKey === c.key)?.name ?? "Starred";
    if (c.f === "account") return mail.accountById.get(c.accountId)?.email ?? "One mailbox";
    return "eq" in c && c.eq === false ? "No" : "Yes";
  };
  /** The sheet for whatever was pressed. */
  const sheet = ((): {
    title: string;
    value: string | null;
    options: readonly Choice<string>[];
    onPick: (id: string) => void;
  } | null => {
    if (pick === null) return null;
    if (pick === "account")
      return {
        title: "In which mailbox?",
        value: accountId,
        options: boxes.map((a) => ({ id: a._id, label: accountName(a), text: a.email })),
        onPick: (id) => {
          setTouched(true);
          setAccountId(id);
          // Labels and folders belong to one mailbox.
          setActs((all) => {
            const left = all.filter((a) => a.type !== "label" && a.type !== "move");
            return left.length > 0 ? left : [{ type: "archive" }];
          });
        },
      };
    if ("cond" in pick) {
      const c = rule.conds[pick.cond];
      if (!c) return null;
      if (pick.what === "f")
        return {
          title: "Which mail?",
          value: c.f,
          options: CONDS.filter((x) => x.f !== "label" || here.length > 0 || c.f === "label").map((x) => ({
            id: x.f,
            label: x.label,
          })),
          onPick: (f) => setCond(pick.cond, condOf(f as Cond["f"], here, c)),
        };
      return {
        title: condLabel(c.f),
        value:
          c.f === "triage"
            ? c.category
            : c.f === "label"
              ? c.key
              : "eq" in c && c.eq === false
                ? "no"
                : "yes",
        options:
          c.f === "triage"
            ? KINDS
            : c.f === "label"
              ? [
                  { id: "sys:starred", label: "Starred" },
                  ...here.map((l) => ({ id: l.labelKey, label: l.name })),
                ]
              : [
                  { id: "yes", label: "Yes" },
                  { id: "no", label: "No" },
                ],
        onPick: (v) =>
          setCond(
            pick.cond,
            c.f === "triage"
              ? { ...c, category: v as (typeof KINDS)[number]["id"] }
              : c.f === "label"
                ? { ...c, key: v }
                : ({ ...c, eq: v === "yes" } as Cond),
          ),
      };
    }
    const a = acts[pick.act];
    if (!a) return null;
    if (pick.what === "type")
      return {
        title: "What happens to it?",
        value: a.type,
        options: ACTS.filter(
          (x) => (x.type !== "label" || labels.length > 0) && (x.type !== "move" || folders.length > 0),
        ).map((x) => ({ id: x.type, label: x.label })),
        onPick: (type) =>
          setAct(
            pick.act,
            type === "label"
              ? { type, labelId: labels[0]!._id }
              : type === "move"
                ? { type, to: folders[0]!.labelKey }
                : ({ type } as Act),
          ),
      };
    return a.type === "move"
      ? {
          title: "To which folder?",
          value: a.to,
          options: folders.map((l) => ({ id: l.labelKey, label: l.name })),
          onPick: (key) => setAct(pick.act, { type: "move", to: key }),
        }
      : {
          title: "Which label?",
          value: a.type === "label" ? a.labelId : null,
          options: labels.map((l) => ({ id: l._id, label: l.name })),
          onPick: (labelId) => setAct(pick.act, { type: "label", labelId }),
        };
  })();

  const submit = async () => {
    const next = tidy(rule);
    const wrong = ruleProblem(next, acts);
    if (wrong) return wrong;
    if (!account) return "Choose a mailbox.";
    let actions: RuleView["actions"];
    try {
      actions = acts.map((a) => toAction(a, account, mail.labels));
    } catch {
      return "This mailbox cannot do one of these. Choose something else to happen.";
    }
    await save({
      ...(existing && { ruleId: existing._id }),
      accountId: account._id as Id<"mailAccounts">,
      name: ruleName(next, acts, mail.labels),
      enabled: existing?.enabled ?? true,
      order: existing?.order ?? order,
      rule: next,
      actions,
    });
    return null;
  };
  const out = (label: string, onPress: () => void) => (
    <IconButton name="close" size={13} label={label} onPress={onPress} style={{ marginRight: -14 }} />
  );
  return (
    <FormPage
      title={existing ? "A rule" : "A new rule"}
      save={existing ? "Save" : "Add it"}
      dirty={touched || (!existing && !!from)}
      onSave={submit}
      aside={existing ? <TextAction testID="delete-rule" label="Delete" tone="alert" onPress={drop} /> : null}
    >
      {boxes.length > 1 ? (
        <View style={{ marginBottom: 24 }}>
          <FieldChoice
            label="Mailbox"
            value={account ? accountName(account) : "Choose"}
            onPress={() => setPick("account")}
            last
          />
        </View>
      ) : null}
      <Group title={rule.conds.length > 1 ? "When a message" : "When a message arrives"}>
        {rule.conds.length > 1 ? (
          <Question
            q={rule.match === "all" ? "Matches all of these" : "Matches any of these"}
            answer="Change"
            onPress={() => change({ match: rule.match === "all" ? "any" : "all" })}
          />
        ) : null}
        {rule.conds.map((c, i) => {
          const typed = typedOf(c);
          const drops =
            rule.conds.length > 1
              ? out(`Take out: ${condLabel(c.f)}`, () =>
                  change({ conds: rule.conds.filter((_, j) => j !== i) }),
                )
              : null;
          return (
            // biome-ignore lint/suspicious/noArrayIndexKey: conditions are positional
            <View key={i} style={{ marginBottom: 8 }}>
              <Question q={condLabel(c.f)} picks onPress={() => setPick({ cond: i, what: "f" })} />
              {typed === null ? (
                <FieldChoice
                  plain
                  label={condLabel(c.f)}
                  value={answerOf(c)}
                  onPress={() => setPick({ cond: i, what: "value" })}
                  after={drops}
                />
              ) : (
                <Field
                  label=""
                  accessibilityLabel={condLabel(c.f)}
                  testID={`cond-${i}`}
                  value={typed}
                  onChangeText={(v) => setCond(i, withTyped(c, v))}
                  placeholder={CONDS.find((x) => x.f === c.f)?.typed}
                  autoCapitalize="none"
                  keyboardType={c.f === "subject_contains" ? "default" : "email-address"}
                  after={drops}
                />
              )}
            </View>
          );
        })}
        {rule.conds.length < MAX_CONDS ? (
          <Question
            q="And something else"
            onPress={() => change({ conds: [...rule.conds, condOf("subject_contains", here)] })}
          />
        ) : null}
      </Group>
      <Group title="Then">
        {acts.map((a, i) => (
          <View
            // biome-ignore lint/suspicious/noArrayIndexKey: actions are positional
            key={i}
            style={{
              flexDirection: "row",
              alignItems: "center",
              // The row has its own margin; what stands after it needs one.
              paddingRight: acts.length > 1 || a.type === "label" || a.type === "move" ? SPACE.edge : 0,
            }}
          >
            <View style={{ flex: 1 }}>
              <Question
                q={a.type === "other" ? "Set up elsewhere" : ACTS.find((x) => x.type === a.type)!.label}
                picks
                onPress={() => setPick({ act: i, what: "type" })}
              />
            </View>
            {a.type === "label" || a.type === "move" ? (
              <TextAction
                size="body"
                underline
                tone="ink"
                label={
                  a.type === "label"
                    ? (labels.find((l) => l._id === a.labelId)?.name ?? "Which")
                    : (folders.find((l) => l.labelKey === a.to)?.name ?? "Which")
                }
                onPress={() => setPick({ act: i, what: "value" })}
              />
            ) : null}
            {acts.length > 1
              ? out("Take this out", () => {
                  setTouched(true);
                  setActs((all) => all.filter((_, j) => j !== i));
                })
              : null}
          </View>
        ))}
        {acts.length < MAX_ACTS ? (
          <Question
            q="And something more"
            onPress={() => {
              setTouched(true);
              setActs((all) => [
                ...all,
                {
                  type:
                    (["read", "star", "important"] as const).find((t) => !all.some((x) => x.type === t)) ??
                    "read",
                },
              ]);
            }}
          />
        ) : null}
      </Group>
      <ChoiceSheet
        open={sheet !== null}
        onClose={() => setPick(null)}
        title={sheet?.title ?? ""}
        value={sheet?.value ?? null}
        options={sheet?.options ?? []}
        onPick={(id) => sheet?.onPick(id)}
      />
    </FormPage>
  );
}

// ───────────── people ─────────────

const SENDER = /^([^\s@]+@[^\s@]+\.[^\s@]+|@[^\s@]+\.[^\s@]+)$/;

/** Exceptions for one person or a whole company: who is important, whose pictures show, who is blocked. */
export function PeopleScreen() {
  const mail = useMail();
  const rules = useQuery(api.rules.list, mail.entitled ? {} : "skip") ?? [];
  const save = useMutation(api.rules.save);
  const remove = useMutation(api.rules.remove);
  const setPref = useMutation(api.senderPrefs.set);
  const { who: asked } = useLocalSearchParams<{ who?: string }>();
  const [typed, setTyped] = useState(asked ?? "");
  const who = typed.trim().toLowerCase();
  const valid = SENDER.test(who);
  const pref = useQuery(api.senderPrefs.get, valid ? { sender: who } : "skip");
  const blocked = rules.flatMap((r) => {
    const sender = blockedBy(r);
    return sender ? [{ id: r._id, sender }] : [];
  });
  const isBlocked = blocked.some((b) => b.sender === who);

  const unblock = async (sender: string) => {
    await setPref({ sender, blocked: false });
    for (const b of blocked) if (b.sender === sender) await remove({ ruleId: b.id });
  };
  const block = async (sender: string) => {
    await setPref({ sender, blocked: true });
    if (blocked.some((b) => b.sender === sender)) return;
    await save({
      name: blockName(sender),
      enabled: true,
      order: -1,
      rule: {
        match: "all",
        conds: [
          sender.startsWith("@")
            ? { f: "from_domain", eq: sender.slice(1) }
            : { f: "from_email", eq: sender },
        ],
      },
      actions: [{ kind: "trash" }],
    });
  };
  return (
    <Page title="People" lead="Decide about one person, or about a whole company with @ and its domain.">
      <Group>
        <Field
          label="Who"
          testID="who"
          value={typed}
          onChangeText={setTyped}
          placeholder="mara@example.com"
          keyboardType="email-address"
          autoCapitalize="none"
          last={!valid}
        />
        {valid && pref !== undefined ? (
          <View style={{ paddingTop: 8 }}>
            <Question
              q="Important to you?"
              answer={pref?.vip ? "Yes" : "No"}
              onPress={() => void tell(setPref({ sender: who, vip: !pref?.vip }))}
            />
            <Question
              q="Always show their pictures?"
              answer={pref?.allowRemoteImages ? "Yes" : "No"}
              onPress={() => void tell(setPref({ sender: who, allowRemoteImages: !pref?.allowRemoteImages }))}
            />
            <Question
              testID="block"
              q="Where does their new mail go?"
              answer={isBlocked ? "To Trash" : "To the inbox"}
              onPress={() =>
                isBlocked
                  ? void tell(unblock(who), `${who} can write to you again`)
                  : ask(
                      { title: `Block ${who}?`, text: "New mail from there goes to Trash.", go: "Block" },
                      () => void tell(block(who), `Blocked ${who}`),
                    )
              }
            />
          </View>
        ) : null}
      </Group>
      {blocked.length > 0 ? (
        <Group title="Blocked">
          {blocked.map((b) => (
            <Thing
              key={b.id}
              title={b.sender}
              trailing={
                <TextAction
                  label="Unblock"
                  spoken={`Unblock ${b.sender}`}
                  onPress={() => void tell(unblock(b.sender), `${b.sender} can write to you again`)}
                />
              }
            />
          ))}
        </Group>
      ) : (
        <Txt tone="soft" style={{ paddingHorizontal: SPACE.edge }}>
          Nobody is blocked.
        </Txt>
      )}
    </Page>
  );
}
