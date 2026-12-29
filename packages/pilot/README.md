# @akatsuki/pilot

The logic both redesigned interfaces share (docs/redesign/SPEC.md): replies that are already written, the Focus run,
the command line, new letters and the written page. Pure TypeScript: no DOM, no Node, no React in the main entry, no
requests of its own. Everything that talks to a server is passed in. Works in browsers and in Hermes.

```ts
import { buildRun, createReplyStore, parseCommand, planCommand } from "@akatsuki/pilot";
import { useReply, useStore } from "@akatsuki/pilot/react"; // React DOM and React Native
```

| Module | For | Main exports |
|---|---|---|
| `blanks` | fill-ins such as `[time]` | `findBlanks` `nextBlank` `fillBlank` `splitBlanks` `missingSentence` |
| `reply` | the reply on every conversation, and new letters | `createReplyStore` `sendProblem` `letterKey` |
| `run` | Focus: who needs you, what is worth reading, what is set aside | `buildRun` `NEW_SESSION` `skip` `jumpTo` `handle` `unhandle` `keepOrder` `asideGroup` |
| `command`, `plan` | one line in, a plan out | `parseCommand` `planCommand` `withoutItem` `planThreadIds` |
| `time` | "until Monday" and back | `parseWhen` `findWhen` `snoozePresets` `untilPhrase` `onPhrase` |
| `letter` | a new message from one sentence | `startLetter` `subjectFor` |
| `page` | Page: today as prose, past tense, earlier days | `buildPage` `pageOrder` `pastTense` `pastObject` `pastDays` `pageDate` |
| `words` | small numbers, plurals, lists, names | `numberWord` `countOf` `listOf` `listSome` `firstNameOf` `clip` |
| `store` | the smallest observable value | `createStore` |

Rows are structural: a web `ThreadRow`, a mobile `ThreadRowLike` with `isBulk`, and a `HomeResult` item all fit
without casts, and `run.current.thread` comes back with your own type. `myEmails` is always lowercased.

## Reply store

One store for the whole app. The key is the thread id; for a new message use `letterKey(id)`.

```tsx
export const replies = createReplyStore();

// Feed the thread brief on every change of the brief store. It is safe to repeat, and it never overwrites text the
// person has touched. A new stamp (a newer message arrived) replaces only a text nobody touched.
replies.begin(threadId); // shows "writing" before the first words
replies.seed(threadId, stamp, briefStore.get(threadId, stamp), { sender: profileName });
replies.turnOff(threadId); // no consent, turned off, no key: same sheet, manual text

const r = useReply(replies, threadId);
r.status; // "writing" | "ready" | "error" | "off"
r.author; // "akatsuki" | "you"  ("Written by you" when a message was written by hand)
r.stances.map((s) => s.label); // the three replies; r.chosen is the index on the sheet
r.text;
r.error; // { code, message, retryable } when status is "error"

replies.choose(threadId, 1); // another stance; an edited stance keeps its edits
replies.edit(threadId, text); // from the editor's input event only
replies.writeMyself(threadId); // clean editor, the written draft is kept (r.hasAkatsuki)
replies.letAkatsukiWrite(threadId); // brings it back
replies.undo(threadId); // versions: r.canUndo, r.canRedo
```

"Say what to change" streams the existing `write` feature into the text:

```ts
const result = await replies.revise(threadId, "shorter", (signal, draft) =>
  ai.run("write", { context, instruction: "shorter", transcript, draft: draft || null }, signal),
); // "done" | "failed" | "stopped" | "replaced"
```

`run` returns an async iterable of `AaspEvent` (`ai.run` of `apps/web/src/ai/useAi.ts`, or the mobile client; the object is the
input of `packages/prompts/features/write`, with `transcript: null` for a new letter). While it runs `r.instruction` and `r.previous` are set, so the change can be animated.
On failure the previous text is back and `r.error` is set: offer `replies.retry(key)`. It returns null when the error
was the brief's; retry that in the brief store. `replies.stop(key)` aborts and restores. The newest call wins.

After sending call `replies.sent(key)`; on undo send or a failed send call `replies.restore(key)`. `discard` works the
same way. Text typed in between is never lost: it stays one `undo` away. Read `r.stance` **before** `sent`: it is the stance name while the text is untouched, for `pastTense`.

`sendProblem(r)` is the sentence that holds Send ("Fill in the time before you send."), or null.

## Blanks

```ts
const [blank] = findBlanks("See you at [time] at [your address].");
// { label: "time", start: 11, end: 17 }
nextBlank(text, caret); // the next one, wrapping around: Tab
fillBlank(text, blank, "15:00"); // { text, caret }
splitBlanks(text); // [{ text, blank }] for rendering; joined it is the text again
missingSentence(findBlanks(text)); // "Fill in the time and your address before you send."
```

Markdown links, citations (`[1]`), task boxes, `[sic]`, `[…]`, code and quoted lines are not blanks. When someone means
the brackets, pass `{ ignore: new Set(["label"]) }`.

## Run (Focus)

```ts
const session = createStore(NEW_SESSION); // what was handled on this device since the run was opened

const run = buildRun(
  { items: home.items, inbox }, // mail.home, and the unread inbox: every page loaded so far
  briefs, // Map of finished thread briefs by thread id; only finished ones
  useStore(session),
  { now, timeZone, myEmails, vips },
);
run.current; // { thread, person, reason, needsAnswer, ask, deadline, vip } or null: "That's everyone."
run.position?.text; // "2 of 5"
run.decisions; // everyone still to decide, in order
run.fyi; // from people, nothing asked
run.setAside; // [{ title: "Newsletters", phrase: "six newsletters", line, button: "Archive 6", threadIds }]

session.set((s) => keepOrder(s, run)); // once shown: a brief that arrives late does not reorder people
session.set((s) => handle(s, run, [threadId])); // sent, archived, snoozed: moves on
session.set((s) => unhandle(s, [threadId])); // undo: back on screen, in its old place (also after a snooze)
session.set((s) => skip(s, run)); // skip(s, run, -1) goes back
session.set((s) => jumpTo(s, run, threadId));
```

Every unread inbox conversation is in exactly one of `decisions`, `fyi`, `setAside` and `handled` (property-tested).
Mail that triage left unsorted is set aside as "Lists and services". Order: who needs an answer, by deadline, then VIPs, then who has waited longest. `buildRun` sees only what you pass, so
load all pages before saying that someone is finished.

## Command line

```ts
const intent = parseCommand("archive the newsletters except Stratechery", {
  open: { threadId, people }, // the open conversation without the user, or null
  letter: false, // true while a new letter is open
  people, // everyone who can be named, most written to first
  labels, // with `accountId`, so that a label is only given to mail of its own account
  now, timeZone,
  can: new Set(["block", "unsubscribe", "forward", "then"]), // what this interface can do beyond the basics; see below
});
const plan = await planCommand(intent, rows, {
  ...sameContext,
  myEmails,
  shown: threadIdsOfTheResultsOnScreen, // "archive those", "star the first one": put these rows in `rows` too
  search: (query) => runSearch(query), // the search grammar of mail-model
  nlSearch: aiOn ? (sentence) => runNlSearch(sentence) : undefined, // { query, explanation }
  complete: allRowsLoaded,
});
```

| `plan.kind` | What to do |
|---|---|
| `act` | Show `title`, `items` and one button with `button` ("Archive 6"). Remove one with `withoutItem(plan, threadId)`. Run `plan.params.verb` on `planThreadIds(plan)`; for `label` use `params.labelIds?.[threadId] ?? params.label._id`, because two accounts can have a label of the same name. When `needsConfirm` is false it may run at once (one conversation that was named, never trash or spam). `partial`: say that not everything was looked at. |
| `question` | Show `title` and `choices`; a choice has the finished `intent` to plan again. Without choices, let the person type. |
| `reply` | Open `threadId` and call `replies.revise` with `instruction`. `alternatives` are other conversations with the same person. |
| `revise` | `replies.revise` on what is open. |
| `compose` | A new letter. `unresolved` names need an address. `startLetter(line, …)` gives cc, bcc and subject as well. |
| `forward` | Only with `can: "forward"`. Open `threadId` as a forward to `recipients`; `instruction` is the note that goes with it. `unresolved` names need an address. |
| `find` | `rows`, the `query` (editable) and an `explanation`. `guess`: the line was not understood as anything else. |
| `navigate` `undo` `send` | `to` / undo the last change / move the focus to Send. A command never sends. |
| `nothing` `error` | Show `title`; `error.retryable` offers Try again. |

An `act` intent can carry `rest`: the other thing that was said in the same sentence. "Tell Tom yes and archive the
contract" is planned as the archiving, and its `rest` is "Tell Tom yes": nobody may be told about an instruction that was
meant for Akatsuki. When the action is done, run `rest`, or put it back on the line. "Tell Tom to sign it and archive the
emails" is one thing, asked of Tom.

"Tell Tomas and Aiko dinner is at eight" is a `reply` with `people` when there is a conversation all of them take part in
(just the named ones first, then the newest): answer everyone there. Without one it is a `compose` to all of them.

`can` lists what only some interfaces do, so that a new plan is never lost in one that does not know it:

| `can` | Then |
|---|---|
| `block` `unsubscribe` | `act` plans with these verbs: one item per sender with `sender`, always `needsConfirm`, `consequence` says what else happens. Without it the plan is `nothing` and says to open the conversation. |
| `forward` | the `forward` plan above; without it `nothing` |
| `then` | a `reply` intent can carry `rest` too ("tell Tom yes and tell Lena no") |

"Mute" does not exist in Akatsuki, so it is a `question` with what does: archive, unsubscribe, block. Trash and spam come only from explicit words, always with `needsConfirm`. A name that means two people is a
question. An exception that cannot be found stops the plan. Bulk mail without triage counts as a newsletter only when
nothing better fits, and the title does not call it one. English only.

## Time

```ts
parseWhen("the 5th", now, timeZone); // ms at 08:00, or null (also when it has passed)
findWhen("snooze Lena until Monday morning", now, timeZone); // { rest: "snooze Lena", at, phrase }
snoozePresets(now, timeZone); // the rows of the snooze picker
untilPhrase(at, now, timeZone); // "Monday", "tomorrow", "this evening", "5 January at 14:30"
onPhrase(at, now, timeZone); // "on Monday", "at 15:00"
```

`parseSnoozeInput` and `snoozePresets` have the semantics of `apps/web/src/mail/snoozeTimes.ts`; a test runs both side by
side.

## Letter

```ts
const letter = await startLetter("tell Tomas dinner moves to eight, cc Lena", {
  people,
  lookup: (name) => searchContacts(name), // asked only for names `people` does not have
});
// { to: [Tomas], cc: [Lena], bcc: [], unresolved: [], instruction: "dinner moves to eight", subject: "" }

const key = letterKey(clientDraftId);
await replies.revise(key, letter.instruction, run);
const subject = letter.subject || subjectFor(letter.instruction, replies.get(key).text); // "Dinner moves to eight"
```

`unresolved` holds names that are nobody (`choices: []`) or several people. An empty `instruction` means only people were
named: ask what to say. **The subject is a heuristic**, because `write` returns only a body: what the instruction says it
is about, then "Thank you for …", then the first real sentence of the text. It can be "". Keep it editable, and stop
updating it once the person has changed it.

## Page

```ts
const page = buildPage({
  run, // from buildRun
  brief, // the `brief` feature's result (briefResult), also while it streams; null when AI is off
  threadBriefs, // finished thread briefs, for what the page brief leaves out
  events, // PastEvent[] of today, oldest first, without undone ones
  order, // pageOrder(the page on screen): a sentence is rewritten where it stood
  judged, // false when AI is off: "Nine people wrote to you", since nobody knows who needs an answer
  now, timeZone,
});
// [{ kind: "needs" | "knowing" | "aside", sentences: [{ id, role, ink, threadIds, segments: [{ text, threadIds }] }] }]
```

Join sentences with a space. The first sentence of a paragraph has `role: "lead"` ("Three people need you."). `ink` is
`full` (needs you), `soft` (worth reading) or `faint` (may be skipped). A segment with `threadIds` stands for those
conversations. Without AI the sentences come from sender, subject, reason and whole sentences of the snippet, and
say no more than those do.

```ts
pastTense({ kind: "replied", ...pastObject([row], myEmails), stance: "Accept" }, { now, timeZone }); // "You told Ravi yes."
pastTense({ kind: "archived", ...pastObject(rows, myEmails) }, { now, timeZone }); // "You archived six newsletters."
pastTense({ kind: "snoozed", ...pastObject([row], myEmails), until }, { now, timeZone }); // "You put Lena off until Monday."
pastDays(rows, { now, timeZone, myEmails }); // [{ id, title: "Yesterday", paragraph }], newest first
pageDate(now, timeZone); // { weekday: "Tuesday", date: "23 December" }
```

A past day flows as one sentence ("You wrote to Aiko about “Budget”, to Noah about “Demo”, and to Mara."), but each
person is still a `PageSentence` with its own id, so it can be opened on its own. Join them with a space.

Call `pastTense` after the action succeeded: it states a fact.

## Checks

```
pnpm --filter @akatsuki/pilot typecheck
pnpm --filter @akatsuki/pilot test
pnpm exec biome check packages/pilot
```
