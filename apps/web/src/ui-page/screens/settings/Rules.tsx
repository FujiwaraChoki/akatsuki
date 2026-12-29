// What happens to new mail before anyone sees it. A rule is one sentence, and changing it is changing the words.
import { capitalize } from "@akatsuki/pilot";
import { errorMessage } from "@akatsuki/ui";
import { useState } from "react";
import { useBackend } from "../../../backend/context.tsx";
import type { LabelView, MailAccountView, Rule, RuleView } from "../../../backend/types.ts";
import { visibleLabels } from "../../../mail/labels.ts";
import {
  BLOCK_RULE_PREFIX,
  condText,
  defaultCond,
  fromThreadAction,
  MAX_CONDS,
  normaliseRule,
  type RuleCond,
  ruleProblem,
  toThreadAction,
  type UiAction,
  withText,
} from "../../../settings/ruleModel.ts";
import { Choice, Field } from "../../kit/Inline.tsx";
import { DONE, notify } from "../../kit/notices.tsx";
import { Button, Word } from "../../kit/Word.tsx";
import { useMail } from "../../state/mail.tsx";
import { attempt, inView, Line, Note, P, Part } from "./parts.tsx";

interface Ctx {
  labels: readonly LabelView[];
  accounts: readonly MailAccountView[];
}

// ───────────── the words ─────────────

/** What a condition can say. The yes and the no of one field are two entries: a sentence has no switches. */
const WHENS = [
  ["from_email", "it is from"],
  ["from_domain", "it is from anyone at"],
  ["to_email", "it was sent to"],
  ["subject_contains", "the subject has"],
  ["list_id", "it is from the mailing list"],
  ["label", "it has the label"],
  ["vip:yes", "it is from someone who matters"],
  ["vip:no", "it is from someone who does not matter"],
  ["is_bulk:yes", "it went to many people"],
  ["is_bulk:no", "a person wrote it"],
  ["needs_reply:yes", "it waits for an answer"],
  ["needs_reply:no", "it needs no answer"],
  ["triage", "Akatsuki sorts it as"],
  ["account", "it came to"],
] as const;
type When = (typeof WHENS)[number][0];
/** Only offered where a rule already says it. */
const RARE: ReadonlySet<When> = new Set(["account", "vip:no", "needs_reply:no"]);
const PLACEHOLDER: Partial<Record<RuleCond["f"], string>> = {
  from_email: "name@example.com",
  from_domain: "example.com",
  to_email: "team@example.com",
  subject_contains: "a word",
  list_id: "news.example.com",
};
const SORTS = [
  ["important", "important"],
  ["personal", "personal"],
  ["updates", "an update"],
  ["newsletters", "a newsletter"],
  ["promotions", "advertising"],
  ["receipts", "a receipt"],
  ["calendar", "an appointment"],
  ["notifications", "a notification"],
  ["other", "something else"],
] as const;
const THENS: readonly [Exclude<UiAction["type"], "custom">, string][] = [
  ["archive", "archive it"],
  ["read", "mark it as read"],
  ["star", "star it"],
  ["important", "mark it as important"],
  ["label", "label it"],
  ["move", "move it to"],
  ["trash", "move it to the trash"],
  ["spam", "treat it as spam"],
];

const whenOf = (c: RuleCond): When =>
  "eq" in c && typeof c.eq === "boolean" ? (`${c.f}:${c.eq ? "yes" : "no"}` as When) : (c.f as When);
const condOf = (w: When, ctx: Ctx, before?: RuleCond): RuleCond => {
  const [f, yes] = w.split(":") as [RuleCond["f"], string | undefined];
  const c = defaultCond(f, ctx, before);
  return yes === undefined ? c : ({ ...c, eq: yes === "yes" } as RuleCond);
};
const words = <T extends string>(list: readonly (readonly [T, string])[], id: T) =>
  list.find(([x]) => x === id)?.[1] ?? id;
const labelName = (key: string, ctx: Ctx) =>
  key === "sys:starred"
    ? "Starred"
    : key === "sys:important"
      ? "Important"
      : key === "sys:unread"
        ? "Unread"
        : (ctx.labels.find((l) => l.labelKey === key)?.name ?? "a label that is gone");

function saysCond(c: RuleCond, ctx: Ctx): string {
  const w = words(WHENS, whenOf(c));
  const text = condText(c);
  if (text !== null) return `${w} ${c.f === "subject_contains" ? `“${text}”` : text}`;
  if (c.f === "label") return `${w} ${labelName(c.key, ctx)}`;
  if (c.f === "triage") return `${w} ${words(SORTS, c.category)}`;
  if (c.f === "account")
    return `${w} ${ctx.accounts.find((a) => a._id === c.accountId)?.email ?? "a mailbox"}`;
  return w;
}
function saysAction(a: UiAction, ctx: Ctx): string {
  if (a.type === "custom") return "do something set up elsewhere";
  if (a.type === "label")
    return `label it ${ctx.labels.find((l) => l._id === a.labelId)?.name ?? "with a label that is gone"}`;
  if (a.type === "move") return `move it to ${labelName(a.folderKey, ctx)}`;
  return words(THENS, a.type);
}
const listed = (list: readonly string[], last: string) =>
  list.length < 2 ? (list[0] ?? "") : `${list.slice(0, -1).join(", ")} ${last} ${list[list.length - 1]}`;

/** "When it is from anyone at sbb.ch, archive it and mark it as read." */
export function saysRule(r: Pick<RuleView, "rule" | "actions">, ctx: Ctx): string {
  const when = listed(
    r.rule.conds.map((c) => saysCond(c, ctx)),
    r.rule.match === "all" ? "and" : "or",
  );
  return `When ${when}, ${listed(
    r.actions.map((a) => saysAction(fromThreadAction(a, ctx.labels), ctx)),
    "and",
  )}.`;
}

/** Rules need a name elsewhere; here the sentence is enough. It never reads as a block. */
const nameOfRule = (says: string) => {
  const s = capitalize(says.replace(/^When /, "").replace(/\.$/, ""));
  return s.length <= 60 ? s : `${s.slice(0, 57).trimEnd()}...`;
};

// ───────────── the page ─────────────

export function Rules() {
  const { labels, accounts, m } = useMail();
  const all = useBackend().useRules();
  const [editing, setEditing] = useState<string | null>(null);
  if (!all) return null;
  const ctx: Ctx = { labels, accounts };
  const rules = all.filter((r) => !r.name.startsWith(BLOCK_RULE_PREFIX)).sort((a, b) => a.order - b.order);
  const live = accounts.filter((a) => a.status !== "removing");
  const save = (r: RuleView, patch: Partial<RuleView>) => {
    const { name, enabled, order, rule, actions, accountId } = { ...r, ...patch };
    return attempt(() =>
      m.saveRule({
        ruleId: r._id,
        ...(accountId && { accountId }),
        name,
        enabled,
        order,
        rule,
        actions: [...actions],
      }),
    );
  };
  const remove = async (r: RuleView) => {
    if (!(await attempt(() => m.removeRule({ ruleId: r._id })))) return;
    const { name, enabled, order, rule, actions, accountId } = r;
    notify({
      id: DONE,
      title: "The rule was deleted.",
      durationMs: 8000,
      action: {
        label: "Undo",
        onAction: () =>
          void attempt(() =>
            m.saveRule({
              ...(accountId && { accountId }),
              name,
              enabled,
              order,
              rule,
              actions: [...actions],
            }),
          ),
      },
    });
  };
  const next = rules.reduce((n, r) => Math.max(n, r.order + 1), 0);
  return (
    <>
      <P>
        {live.length > 0 ? (
          <Word inline aria-expanded={editing === "new"} onClick={() => setEditing("new")}>
            Make a rule
          </Word>
        ) : (
          "A rule is"
        )}{" "}
        for new mail.{" "}
        {rules.length === 0
          ? "Akatsuki already keeps newsletters and notices apart, so you may never need one."
          : "What is already here stays where it is."}
      </P>
      {editing === "new" && (
        <Form ctx={{ labels, accounts: live }} order={next} onDone={() => setEditing(null)} />
      )}
      {rules.length > 0 && (
        <Part>
          <ul className="pa-set__list" aria-label="Rules">
            {rules.map((r) =>
              editing === r._id ? (
                <li key={r._id}>
                  <Form
                    existing={r}
                    ctx={{ labels, accounts: live }}
                    order={r.order}
                    onDone={() => setEditing(null)}
                    onDelete={() => {
                      setEditing(null);
                      void remove(r);
                    }}
                  />
                </li>
              ) : (
                <Line
                  key={r._id}
                  acts={
                    <>
                      <Word
                        aria-label={`${r.enabled ? "Pause" : "Resume"}: ${saysRule(r, ctx)}`}
                        onClick={() => void save(r, { enabled: !r.enabled })}
                      >
                        {r.enabled ? "Pause" : "Resume"}
                      </Word>
                      <Word aria-label={`Change: ${saysRule(r, ctx)}`} onClick={() => setEditing(r._id)}>
                        Change
                      </Word>
                    </>
                  }
                >
                  <span className={r.enabled ? undefined : "pa-ink--faint"}>{saysRule(r, ctx)}</span>
                  {(!r.enabled || (accounts.length > 1 && r.accountId)) && (
                    <Note>
                      {!r.enabled ? "Paused. " : ""}
                      {accounts.length > 1 && r.accountId
                        ? `Only in ${accounts.find((a) => a._id === r.accountId)?.email ?? "one mailbox"}`
                        : ""}
                    </Note>
                  )}
                </Line>
              ),
            )}
          </ul>
        </Part>
      )}
    </>
  );
}

// ───────────── writing one ─────────────

function Form({
  existing,
  ctx,
  order,
  onDone,
  onDelete,
}: {
  existing?: RuleView;
  ctx: Ctx;
  order: number;
  onDone: () => void;
  onDelete?: () => void;
}) {
  const { m } = useMail();
  const [accountId, setAccountId] = useState(existing?.accountId ?? ctx.accounts[0]!._id);
  const [rule, setRule] = useState<Rule>(
    existing?.rule ?? { match: "all", conds: [defaultCond("from_email", ctx)] },
  );
  const [actions, setActions] = useState<UiAction[]>(
    existing?.actions.map((a) => fromThreadAction(a, ctx.labels)) ?? [{ type: "archive" }],
  );
  const [error, setError] = useState<string | null>(null);
  const own = ctx.labels.filter((l) => l.accountId === accountId);
  const folders = own.filter((l) => l.exclusive && l.role !== "drafts" && l.role !== "sent");
  const tags = visibleLabels(own).filter((l) => !l.exclusive);
  const setCond = (i: number, c: RuleCond) =>
    setRule((r) => ({ ...r, conds: r.conds.map((x, j) => (j === i ? c : x)) }));
  const setAction = (i: number, a: UiAction) => setActions((l) => l.map((x, j) => (j === i ? a : x)));
  const freshAction = (type: Exclude<UiAction["type"], "custom">): UiAction =>
    type === "label"
      ? { type, labelId: tags[0]?._id ?? "" }
      : type === "move"
        ? { type, folderKey: folders[0]?.labelKey ?? "sys:inbox" }
        : { type };
  const thens = THENS.filter(
    ([t]) => (t !== "move" || folders.length > 0) && (t !== "label" || tags.length > 0),
  );
  const save = async () => {
    const account = ctx.accounts.find((a) => a._id === accountId);
    if (!account) return setError("Choose a mailbox.");
    const clean = normaliseRule(rule);
    const problem = ruleProblem("rule", clean);
    if (problem)
      return setError(/^Fill in/.test(problem) ? "Something in the sentence is still empty." : problem);
    if (actions.some((a) => a.type === "label" && !tags.some((l) => l._id === a.labelId)))
      return setError("That label is in another mailbox. Choose one of this mailbox.");
    try {
      const built = actions.map((a) => toThreadAction(a, account, ctx.labels));
      const auto = existing && existing.name === nameOfRule(saysRule(existing, ctx));
      await m.saveRule({
        ...(existing && { ruleId: existing._id }),
        accountId,
        name: existing && !auto ? existing.name : nameOfRule(saysRule({ rule: clean, actions: built }, ctx)),
        enabled: existing?.enabled ?? true,
        order,
        rule: clean,
        actions: built,
      });
      onDone();
    } catch (e) {
      setError(errorMessage(e));
    }
  };
  return (
    <form
      ref={inView}
      className="pa-set__form pa-set__form--open"
      aria-label={existing ? "Change the rule" : "A new rule"}
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <ul className="pa-rule">
        {rule.conds.map((c, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: a condition is its place in the sentence
          <li key={i}>
            <span>
              {i === 0 ? (
                "When "
              ) : i === 1 ? (
                <>
                  <Choice
                    label="And, or"
                    value={rule.match}
                    options={[
                      { value: "all", label: "and" },
                      { value: "any", label: "or" },
                    ]}
                    onChange={(match) => setRule((r) => ({ ...r, match }))}
                  />{" "}
                </>
              ) : rule.match === "all" ? (
                "and "
              ) : (
                "or "
              )}
              <Choice
                label="When"
                value={whenOf(c)}
                options={WHENS.filter(([w]) => !RARE.has(w) || w === whenOf(c)).map(([value, label]) => ({
                  value,
                  label,
                }))}
                onChange={(w) => setCond(i, condOf(w, ctx, c))}
              />{" "}
              {condText(c) !== null && (
                <Field
                  label={words(WHENS, whenOf(c))}
                  autoFocus={condText(c) === ""}
                  placeholder={PLACEHOLDER[c.f]}
                  value={condText(c) ?? ""}
                  onChange={(e) => {
                    setCond(i, withText(c, e.target.value));
                    setError(null);
                  }}
                />
              )}
              {c.f === "label" && (
                <Choice
                  label="Label"
                  value={c.key}
                  options={[
                    { value: "sys:starred", label: "Starred" },
                    { value: "sys:important", label: "Important" },
                    ...tags.map((l) => ({ value: l.labelKey as string, label: l.name })),
                  ]}
                  onChange={(key) => setCond(i, { f: "label", key })}
                />
              )}
              {c.f === "triage" && (
                <Choice
                  label="Sorted as"
                  value={c.category}
                  options={SORTS.map(([value, label]) => ({ value, label }))}
                  onChange={(category) => setCond(i, { f: "triage", category })}
                />
              )}
              {c.f === "account" && ctx.accounts.find((a) => a._id === c.accountId)?.email}
            </span>
            {rule.conds.length > 1 && (
              <Word
                aria-label={`Take out: ${saysCond(c, ctx)}`}
                onClick={() => setRule((r) => ({ ...r, conds: r.conds.filter((_, j) => j !== i) }))}
              >
                Take out
              </Word>
            )}
          </li>
        ))}
        {rule.conds.length < MAX_CONDS && (
          <li>
            <Word
              onClick={() =>
                setRule((r) => ({ ...r, conds: [...r.conds, defaultCond("subject_contains", ctx)] }))
              }
            >
              Another condition
            </Word>
          </li>
        )}
        {actions.map((a, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: as above
          <li key={`a${i}`}>
            <span>
              {i === 0 ? "then " : "and "}
              {a.type === "custom" ? (
                saysAction(a, ctx)
              ) : (
                <Choice
                  label="Then"
                  value={a.type}
                  options={thens.map(([value, label]) => ({ value, label }))}
                  onChange={(t) => setAction(i, freshAction(t))}
                />
              )}{" "}
              {a.type === "label" && (
                <Choice
                  label="Label"
                  value={a.labelId}
                  options={tags.map((l) => ({ value: l._id as string, label: l.name }))}
                  onChange={(labelId) => setAction(i, { type: "label", labelId })}
                />
              )}
              {a.type === "move" && (
                <Choice
                  label="Folder"
                  value={a.folderKey}
                  options={folders.map((l) => ({ value: l.labelKey as string, label: l.name }))}
                  onChange={(folderKey) => setAction(i, { type: "move", folderKey })}
                />
              )}
            </span>
            {actions.length > 1 && (
              <Word
                aria-label={`Take out: ${saysAction(a, ctx)}`}
                onClick={() => setActions((l) => l.filter((_, j) => j !== i))}
              >
                Take out
              </Word>
            )}
          </li>
        ))}
        {actions.length < 5 && (
          <li>
            <Word
              onClick={() =>
                setActions((l) => [
                  ...l,
                  freshAction(thens.find(([t]) => !l.some((x) => x.type === t))?.[0] ?? "read"),
                ])
              }
            >
              And something else
            </Word>
          </li>
        )}
      </ul>
      {ctx.accounts.length > 1 && (
        <p className="pa-quiet">
          It holds for mail to{" "}
          <Choice
            label="Mailbox"
            value={accountId}
            options={ctx.accounts.map((a) => ({ value: a._id, label: a.email }))}
            onChange={(id) => {
              setAccountId(id);
              setError(null);
            }}
          />
          .
        </p>
      )}
      {error && (
        <p className="pa-set__error" role="alert">
          {error}
        </p>
      )}
      <div className="pa-acts">
        <Button type="submit">Keep it</Button>
        <Word onClick={onDone}>Cancel</Word>
        {onDelete && <Word onClick={onDelete}>Delete</Word>}
      </div>
    </form>
  );
}
