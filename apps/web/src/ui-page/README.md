# Page, on the web

Mail as a page that writes itself, with one line at the bottom that does everything. The design is in
`docs/redesign/PAGE.md`; this file is for whoever adds the next screen.

Run it with `AKATSUKI_WEB_DEV_PORT=4402 pnpm --filter @akatsuki/web dev:page`, states with `?demo=` (see
`packages/demo/README.md`). Tests are `test/ui-page.test.tsx` (the page, replies, the
command line, the keys), `test/ui-page-more.test.tsx` (signing in, index, search, settings) and `test/ui-page-styles.test.ts`.

`node scripts/redesign/shots/page-web.mjs <outdir>` builds the demo and photographs every screen from the built output,
light, dark and on a phone (`--only=home,search` for some, `--no-build` to keep the last build). A new screen gets an
entry there. Look at the pictures: a fault has once existed only in the build.

## Where things are

- `App.tsx`: providers, `Gate` (signed out, loading), `SignedIn` (onboarding), `Shell` (top words, global keys, the
  command line, scroll memory) and `Screen`, the one switch from a route to a screen. `forget()` empties every store when this device is wiped; add new stores to it.
- `kit/`: primitives without any mail in them.
- `state/`: what is shared between screens. No JSX except the two providers.
- `screens/`: what is seen. `screens/settings/` has one file per page of Settings, listed in `Settings.tsx`.
- `styles/`: `base` (tokens, type, words, buttons, menus, sheets, notices), then one file per part of the page.

## Primitives

| | |
| --- | --- |
| `Word` | A text action. `full` is the one to press first, `inline` sits inside a sentence and wraps with it. |
| `Button` | `send` is the only crimson thing on a screen. `held` looks held but stays pressable, to say why. |
| `useMenu`, `Menu`, `Item` | A menu at its trigger; arrows, Escape, focus back to the trigger. |
| `Sheet` | A dialog; from the bottom on a phone. Holds Tab, hands the focus back. |
| `Unfold` | Opens in place by height. |
| `notify`, `DONE` | One quiet line above the command line. `DONE` is the id for "what was just done", so Undo replaces it. |
| `When`, `Labels` | Pick a time, pick labels (in `screens/`). |
| `kit/text.ts` | All dates and times, and `typeset()` for curly quotes. Never format a date elsewhere. |
| `Choice`, `Field`, `Saved` | Controls inside a sentence: a word that can be another one, a place to type, one that saves when it is left. |
| `Contents` | The table of contents in the left margin; the title itself becomes the menu where there is no margin. |
| `Entries` | Rows of conversations: who, what, when. Use it for the index and for search. |

Style rules: every class starts with `pa-`, every colour is a variable from `@akatsuki/tokens` (a test checks both).
Put `pa-page` on `<main>` for the column, `pa-row` for a block with notes left and right of it, `pa-dims` on whatever
rests when something else is open. Type sizes are `--pa-*` in `base.css`: 32 serif for the page, 22 for past days, 16
to read, 13 for notes. There is no other size to pick from.

## Doing something to mail

`useMail().act(rows, build, did)` is the only way. It changes the screen at once, writes the past-tense sentence where
the old one stood, and can be undone from the margin, by Ctrl Z and by saying "undo". `snooze` and `remind` are next
to it. Replies and letters live in `state/desk.ts`, keyed by conversation id or letter key: the draft is saved as it
is typed, and `flushDraft` writes it out before anything leaves the screen.

## Keys

Nothing chosen: whatever is typed goes to the command line. Something chosen with Tab or the arrows: single keys act
on it. A letter waits 240 ms before it acts: when another one follows it was the start of a word, and both go to the
line (`state/keys.ts`). An element takes part with `data-pa-nav`, and `data-pa-stop` makes it a stop for the arrows. A screen adds its
keys with `useKeys(handlers, level)`: 0 the shell, 1 a page, 2 a conversation; the highest level that knows a key wins.

`useStops.ts` holds what keeps the page calm: the focus stays when a sentence is rewritten (`useKeepFocus`), a press
beside an opened conversation folds it (`useFoldOutside`), and what opens is scrolled into sight.

## The reply

`Reply.tsx`: the text, then the other answers as one sentence ("Or say no, offer a name, or offer one day."), then the
actions. On a screen wider than 720px the actions stay in sight above the command line, so Send never has to be looked for;
the line publishes its height as `--pa-line`. "Write it myself" moves the focus in the same tick: whatever is typed next
belongs to the letter. Anything that swaps the editor has to do it like that (`flushSync`, then `focus()`).

## The command line

`parseCommand` and `planCommand` from `@akatsuki/pilot` decide; `screens/CommandLine.tsx` shows and does. Whatever
changes mail shows a plan first. A screen tells the line what is open with `open.set()` and what is listed with
`onScreen.set()`, so that "archive those" means what is on the screen. `line.want("talk", text)` puts words on it.

When the words could have been meant for another place, it does the likeliest thing and says so: "Reply to Tomas. Not
this conversation?", with the others and a new letter. Choosing one takes the words back where they went first.

## The index and search

`state/places.ts` lists the places and turns an address into one; `useList` gives a list its keys, choosing and menus.
What is chosen lives in `state/chosen.ts`, its bar grows out of the command line (`Chosen.tsx`), and `useMany` does one
thing to all of them with one Undo. A conversation that is only a draft opens as the letter it is (`state/drafts.ts`).
`state/terms.ts` turns a query into the parts of a sentence and back; the grammar itself is in `@akatsuki/mail-model`.

## Settings

A setting is a sentence with a `Choice` in it, not a row with a switch. Everything saves by itself through `attempt()`
(`screens/settings/parts.tsx`), which says what went wrong. What can be brought back is done at once and offers Undo;
what cannot asks first with `Sure`. Deleting the account ends the subscription first and stops when that fails.
Split inbox tabs, list density and the unified inbox preference have no meaning here and are left to the other
interfaces; the stored values are not touched.
