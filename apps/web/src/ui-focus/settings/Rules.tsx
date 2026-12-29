// What happens to new mail by itself. A rule is read and written as a sentence: when this, then that.
import { errorMessage } from "@akatsuki/ui";
import { useState } from "react";
import type { MailAccountView, Rule, RuleView } from "../../backend/types.ts";
import {
  BLOCK_RULE_PREFIX,
  type CondField,
  condText,
  defaultCond,
  fromThreadAction,
  MAX_CONDS,
  normaliseRule,
  type RuleCond,
  ruleProblem,
  TRIAGE_CATEGORIES,
  toThreadAction,
  type UiAction,
  withText,
} from "../../settings/ruleModel.ts";
import { ownLabels, useMailbox } from "../data/mailbox.tsx";
import { IconAction, TextAction } from "../kit/controls.tsx";
import { Dialog } from "../kit/Layer.tsx";
import { RowField, Words } from "../kit/Rows.tsx";
import { accountName } from "../list/places.ts";
import { Choice, Form, Part, Thing, useTell } from "./parts.tsx";
import { actionWords, FIELDS, KINDS, type RuleContext, ruleWords, SYSTEM_LABELS } from "./ruleWords.ts";

export function Rules() {
  const { backend, m, labels, accounts } = useMailbox();
  const tell = useTell();
  const all = backend.useRules();
  const [open, setOpen] = useState<RuleView | "new" | null>(null);
  const close = () => setOpen(null);
  // Blocked senders are rules as well; they are under People.
  const rules = (all ?? [])
    .filter((r) => !r.name.startsWith(BLOCK_RULE_PREFIX))
    .sort((a, b) => a.order - b.order);
  const ctx = { labels, accounts };
  return (
    <Part id="rules" title="Rules" lead="They act on new mail as it arrives, never on what is already there.">
      <ul className="fo-things fo-things--long">
        {rules.map((r) => (
          <Thing
            key={r._id}
            title={r.name}
            side={r.enabled ? undefined : "Paused"}
            line={ruleWords(
              r.rule,
              r.actions.map((a) => fromThreadAction(a, labels)),
              ctx,
            )}
            onOpen={() => setOpen(r)}
          />
        ))}
      </ul>
      {accounts.length > 0 && (
        <p className="fo-part__acts">
          <TextAction aria-haspopup="dialog" onClick={() => setOpen("new")}>
            {rules.length === 0 ? "Make the first" : "Make another"}
          </TextAction>
        </p>
      )}
      <Dialog
        open={open !== null}
        onClose={close}
        title={open && open !== "new" ? open.name : "A new rule"}
        wide
      >
        {open && (
          <RuleForm
            existing={open === "new" ? undefined : open}
            order={rules.length}
            ctx={ctx}
            onClose={close}
            onPause={(r) => {
              close();
              const { _id: ruleId, accountId, name, order, rule, actions } = r;
              void tell(
                m.saveRule({
                  ruleId,
                  ...(accountId && { accountId }),
                  name,
                  order,
                  rule,
                  actions,
                  enabled: !r.enabled,
                }),
                r.enabled ? `Paused ${name}` : `${name} works again`,
              );
            }}
            onRemove={(r) => {
              close();
              void tell(m.removeRule({ ruleId: r._id }), `Deleted ${r.name}`);
            }}
          />
        )}
      </Dialog>
    </Part>
  );
}

const YES_NO = [
  { id: "yes", label: "Yes" },
  { id: "no", label: "No" },
] as const;
const ACTIONS = ["archive", "read", "star", "important", "label", "move", "trash", "spam"] as const;
const upper = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function RuleForm({
  existing,
  order,
  ctx,
  onPause,
  onRemove,
  onClose,
}: {
  existing?: RuleView;
  order: number;
  ctx: RuleContext;
  onPause: (r: RuleView) => void;
  onRemove: (r: RuleView) => void;
  onClose: () => void;
}) {
  const { m } = useMailbox();
  const [name, setName] = useState(existing?.name ?? "");
  const [accountId, setAccountId] = useState<string>(existing?.accountId ?? ctx.accounts[0]!._id);
  const [rule, setRule] = useState<Rule>(
    existing?.rule ?? { match: "all", conds: [defaultCond("from_email", ctx)] },
  );
  const [actions, setActions] = useState<UiAction[]>(
    existing?.actions.map((a) => fromThreadAction(a, ctx.labels)) ?? [{ type: "archive" }],
  );
  const account = ctx.accounts.find((a) => a._id === accountId);
  const here = ctx.labels.filter((l) => l.accountId === accountId);
  const folders = here.filter((l) => l.exclusive && l.role !== "drafts" && l.role !== "sent");
  const mine = ownLabels(here).filter((l) => !l.exclusive);
  const setCond = (i: number, c: RuleCond) =>
    setRule({ ...rule, conds: rule.conds.map((x, j) => (j === i ? c : x)) });
  const setAction = (i: number, a: UiAction) => setActions(actions.map((x, j) => (j === i ? a : x)));

  const save = async () => {
    const wrong = ruleProblem(name, rule);
    if (wrong) return wrong;
    if (actions.length === 0) return "Say what happens to the mail.";
    if (!account) return "Choose a mailbox.";
    let built: RuleView["actions"];
    try {
      built = actions.map((a) => toThreadAction(a, account, ctx.labels));
    } catch (e) {
      return errorMessage(e);
    }
    await m.saveRule({
      ...(existing && { ruleId: existing._id }),
      accountId: accountId as MailAccountView["_id"],
      name: name.trim(),
      enabled: existing?.enabled ?? true,
      order: existing?.order ?? order,
      rule: normaliseRule(rule),
      actions: built,
    });
  };

  return (
    <Form
      onClose={onClose}
      onSave={save}
      aside={
        existing && (
          <>
            <TextAction onClick={() => onRemove(existing)}>Delete</TextAction>
            <TextAction onClick={() => onPause(existing)}>{existing.enabled ? "Pause" : "Resume"}</TextAction>
          </>
        )
      }
    >
      <div className="fo-rows">
        <RowField data-autofocus label="Name" maxLength={60} value={name} onText={setName} />
        {ctx.accounts.length > 1 && (
          <div className="fo-row">
            <span className="fo-row__label">Mailbox</span>
            <Words
              label="Mailbox"
              value={accountId}
              options={ctx.accounts.map((a) => ({ id: a._id as string, label: accountName(a) }))}
              onPick={(id) => {
                setAccountId(id);
                // Labels and folders belong to one mailbox.
                setActions(actions.filter((a) => a.type !== "label" && a.type !== "move"));
              }}
            />
          </div>
        )}
      </div>

      <div className="fo-clause">
        <div className="fo-clause__head">
          <h3 className="fo-said__title">When</h3>
          {rule.conds.length > 1 && (
            <Words
              label="How many of these must be true"
              value={rule.match}
              options={[
                { id: "all", label: "All of this" },
                { id: "any", label: "Any of this" },
              ]}
              onPick={(match) => setRule({ ...rule, match })}
            />
          )}
        </div>
        {rule.conds.map((c, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: conditions have no identity but their place
          <div key={i} className="fo-clause__row">
            <Choice<CondField>
              label={`Condition ${i + 1}`}
              value={c.f}
              options={FIELDS}
              onPick={(f) => setCond(i, defaultCond(f, ctx, c))}
            />
            <CondValue cond={c} n={i + 1} ctx={ctx} onChange={(next) => setCond(i, next)} />
            {rule.conds.length > 1 && (
              <IconAction
                icon="close"
                label={`Leave out condition ${i + 1}`}
                onClick={() => setRule({ ...rule, conds: rule.conds.filter((_, j) => j !== i) })}
              />
            )}
          </div>
        ))}
        {rule.conds.length < MAX_CONDS && (
          <TextAction
            onClick={() => setRule({ ...rule, conds: [...rule.conds, defaultCond("subject_contains", ctx)] })}
          >
            {rule.conds.length > 1 ? "Add another" : "And something else"}
          </TextAction>
        )}
      </div>

      <div className="fo-clause">
        <div className="fo-clause__head">
          <h3 className="fo-said__title">Then</h3>
        </div>
        {actions.map((a, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: actions happen in this order
          <div key={i} className="fo-clause__row">
            <Choice
              label={`Action ${i + 1}`}
              value={a.type}
              options={[
                ...ACTIONS.filter(
                  (t) => (t !== "label" || mine.length > 0) && (t !== "move" || folders.length > 0),
                ).map((t) => ({
                  id: t as UiAction["type"],
                  label:
                    t === "label"
                      ? "Label it"
                      : t === "move"
                        ? "Move it to"
                        : upper(actionWords({ type: t }, [])),
                })),
                ...(a.type === "custom" ? [{ id: "custom" as const, label: upper(actionWords(a, [])) }] : []),
              ]}
              onPick={(type) => {
                if (type === "label") setAction(i, { type, labelId: mine[0]!._id });
                else if (type === "move") setAction(i, { type, folderKey: folders[0]!.labelKey });
                else if (type !== "custom") setAction(i, { type });
              }}
            />
            {a.type === "label" && (
              <Choice
                label={`Label of action ${i + 1}`}
                value={a.labelId}
                options={mine.map((l) => ({ id: l._id as string, label: l.name }))}
                onPick={(labelId) => setAction(i, { type: "label", labelId })}
              />
            )}
            {a.type === "move" && (
              <Choice
                label={`Folder of action ${i + 1}`}
                value={a.folderKey}
                options={folders.map((l) => ({ id: l.labelKey, label: l.name }))}
                onPick={(folderKey) => setAction(i, { type: "move", folderKey })}
              />
            )}
            {actions.length > 1 && (
              <IconAction
                icon="close"
                label={`Leave out action ${i + 1}`}
                onClick={() => setActions(actions.filter((_, j) => j !== i))}
              />
            )}
          </div>
        ))}
        {actions.length < 5 && (
          <TextAction
            onClick={() =>
              setActions([...actions, { type: actions.some((a) => a.type === "read") ? "star" : "read" }])
            }
          >
            {actions.length === 0 ? "Choose what happens" : "And something else"}
          </TextAction>
        )}
      </div>
    </Form>
  );
}

function CondValue({
  cond: c,
  n,
  ctx,
  onChange,
}: {
  cond: RuleCond;
  n: number;
  ctx: RuleContext;
  onChange: (c: RuleCond) => void;
}) {
  const label = `Value of condition ${n}`;
  const text = condText(c);
  if (text !== null)
    return (
      <input
        className="fo-field"
        aria-label={label}
        autoComplete="off"
        spellCheck={false}
        placeholder={FIELDS.find((f) => f.id === c.f)?.example}
        value={text}
        onChange={(e) => onChange(withText(c, e.target.value))}
      />
    );
  if (c.f === "label")
    return (
      <Choice
        label={label}
        value={c.key}
        options={[
          ...SYSTEM_LABELS.map((l) => ({ id: l.key, label: l.name })),
          ...ownLabels(ctx.labels).map((l) => {
            const a = ctx.accounts.length > 1 && ctx.accounts.find((x) => x._id === l.accountId);
            return { id: l.labelKey, label: l.name, hint: a ? accountName(a) : undefined };
          }),
        ]}
        onPick={(key) => onChange({ f: "label", key })}
      />
    );
  if (c.f === "triage")
    return (
      <Choice
        label={label}
        value={c.category}
        options={TRIAGE_CATEGORIES.map((t) => ({ id: t, label: upper(KINDS[t] ?? t) }))}
        onPick={(category) => onChange({ f: "triage", category } as RuleCond)}
      />
    );
  if (c.f === "account")
    return (
      <Choice
        label={label}
        value={c.accountId as string}
        options={ctx.accounts.map((a) => ({ id: a._id as string, label: accountName(a), hint: a.email }))}
        onPick={(accountId) => onChange({ f: "account", accountId } as RuleCond)}
      />
    );
  return (
    <Choice
      label={label}
      value={"eq" in c && c.eq === false ? "no" : "yes"}
      options={YES_NO}
      onPick={(v) => onChange({ ...c, eq: v === "yes" } as RuleCond)}
    />
  );
}
