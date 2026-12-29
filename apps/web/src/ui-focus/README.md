# Focus, web

The interface described in `docs/redesign/FOCUS.md`: a short run of decisions, one on screen at a time, each already
answered. `mount()` in `index.tsx` is the entry. Start it with
`AKATSUKI_WEB_DEV_PORT=4401 pnpm --filter @akatsuki/web dev:focus` and open `/?demo=ready`.

## Where things are

| Folder | What it holds |
| --- | --- |
| `app/` | `App` (providers, gate, which page an address means, what a signed-in browser owes the account), `Shell` (header, margin, offline line, global keys), `Bare` (the frame without a mailbox), `Help` |
| `kit/` | Primitives. Use these for every new screen |
| `styles/` | `base` (scale, type, reset), `kit`, `stage` (frame and conversation), `sheet` (the paper), `pages` (finish, new message, keys), `enter`, `list`, `settings`. A class belongs to one file |
| `data/` | What the screens read: the mailbox, the run, briefs, letters, consent, dates. No markup |
| `enter/` | `SignIn` (address, code, link, Google and Microsoft), `Setup` (plan, mailbox, name, consent, ready), `ImapForm` |
| `home/` | `Home` (the run), `Finish` ("That’s everyone.", set aside, worth reading) |
| `stage/` | One conversation: `Stage`, `Message`, `People`, its verbs, the motion between people, swipes |
| `reply/` | The paper: `Sheet`, `Editor`, `Say`, `Fields`, `Recipients`, `Format`, `SheetDock` (phone) |
| `letter/` | A new message: one question, then the same `Sheet` |
| `list/` | Every place mail can be in: `places` (names and addresses), `MailPage`, `Rows` (lines, picking, keyboard), `useMany` (what can be done with several), `Scheduled`, `OpenPage` (a conversation opened from anywhere) |
| `search/` | `SearchLine` (the field), `SearchPage`, `terms` (a query as words that can be taken out or changed, and back) |
| `settings/` | `SettingsPage` (the scroll and its index), one file per part, `parts` (`Part`, `Ask`, `Choice`, `Thing`, `Form`), `plan` (the price, said once), `ruleWords` (a rule as a sentence) |

## Rules

- Type is 13, 15, 17, 22 and 34 px in Geist, weights 400 and 500. `.fo-display`, `.fo-title`, `.fo-lead`, `.fo-small`;
  colour with `.fo-soft` and `.fo-faint`. Colours only through the `--fo-*` variables of `base.css`, which come from
  `@akatsuki/tokens` (`test/focus-styles.test.ts` checks this, the class prefix and the sizes).
- One `Button` without `quiet` per screen: the action that moves you forward. Everything else is a `TextAction`. A
  second filled button is `quiet`. The dot in the header is ink while something is left to do and crimson when not.
- The page is flat. Only the paper (`.fo-sheet`) and layers are raised. No cards, chips, badges or icons with labels.
- The left edge of all text is the same: `--fo-inset` inside the 720 px column. Wrap a page in
  `<article className="fo-stage fo-finish">` to get it.
- No em dashes, sentence case, and an error says what happened and what to do.

## Primitives (`kit/`)

- `TextAction`: a word that acts. `small`, `ink`, `underline`, `shortcut` (prints the key after the word and sets
  `aria-keyshortcuts`; bind it with `useKeys`).
- `Button`: filled. `quiet`, `shortcut`, `held` (looks and announces as disabled, but still answers a press, so that
  the screen can say why).
- `IconAction`: 32 px, 44 on a phone. `label` is required; `pressed` for toggles.
- `Layer`, `Menu`, `Dialog`: popover, menu and question. They hold the keyboard, trap Tab, close on Escape or a press
  outside, return the focus, and become bottom sheets under 640 px. Menu entries: `{ label, onSelect, shortcut?, hint?,
  checked?, disabled? }`, `"rule"`, `{ title }`.
- `Picker`: a field over a filtered list (labels, folders, templates). `TimePicker`: later, remind, send later; it
  understands "Friday at 10".
- `useToast()` of `@akatsuki/ui` writes the line at the bottom left (`notices.tsx`). An action with
  `shortcut: "undo"` is what `Z` presses.
- `useKeys({ "thread.archive": fn })`: ids of `@akatsuki/shortcuts`, or `key:ArrowRight` for a plain key. The newest
  registration wins, a falsy handler does not count, nothing fires while a layer is open, and single letters are ignored
  while someone types. `?` lists whatever is registered at that moment; add the words for new ids in `app/Help.tsx`.
- `RowField`, `RowChoice`, `Words` (`Rows.tsx`): a grey word with a field, or two to four words of which one holds.
- `thenFocus(change, find)` (`focus.ts`): changes what is on screen and puts the cursor into it in the same step. Use it
  whenever a press leads to a field; a cursor that arrives one frame later loses the first letters, and single letters
  are shortcuts. `whenThere` waits for a field that needs a page or a file first.
- Key hints stand beside a word without taking room. They show on hover and focus, and all the time once somebody has
  used a shortcut (`data-keys` on `html`, remembered on the device). Menus, `Keys` and filled buttons always show theirs.
- `Avatar`, `Icon`, `usePhone()`, `useMedia()`.

## Settings

A setting is a question (`Ask`) with its answer as a word (`Choice`), and a note only where the answer has a
consequence. No switches. Things with more than one property are lines (`Thing`) that open a `Dialog` with a `Form`;
`onSave` returns what is wrong, and the dialog stays open with what was typed. Whatever can be undone is done at once
with Undo; what cannot is asked first (`Sure`). `/settings/<part>` scrolls to a part, and `ALSO` in `SettingsPage`
keeps the addresses the old settings, the mails and Stripe use.

## Data (`data/`)

- `useMailbox()`: backend, mutations, optimistic `actions` with undo, preferences, AI state, `offline`, `toast`.
- `useRun()`: `run` (decisions, notes to read, set aside), `done(ids, deed)`, `undone(ids)`, `skip`, `jump`. Call
  `done` for anything that leaves the run; an undone mail action calls `undone` by itself.
- `Preparer` (in `App`) keeps the brief and the reply of the conversations it is given ready, in order. A page that
  opens a conversation needs nothing more: the open one comes first.
- `replies` is the reply store of `@akatsuki/pilot` (text, versions, stances, author); `desk` holds the letters around
  them (recipients, files, saving to the device and the server). `useSending()` hands a letter to `compose/sendFlow`.

## Moving between things

Call `leave(way)` from `stage/motion.ts` right before the state changes (`send`, `later`, `done`, `next`, `back`). It
throws a copy of what was on screen; the next page is in place at once and only its appearance takes 280 ms. A page
rises by calling `useRise(ref, key)`. Both do nothing with reduced motion.

## Phone (640 px and less)

`.fo-stage[data-deck]` is a card that fills the screen, its words scroll inside `.fo-stage__words`, and the paper is
docked over them (`SheetDock`: a peek with Send, or all of it). Swipe the card left for Later and right for Done, and
the paper sideways for the other answers. Nothing is ever sent by a swipe.

## Pictures

`node scripts/redesign/shots/focus-web.mjs <folder>` builds the demo, photographs every screen and state in light and
dark at 1440x900 (six of them on a phone too), and writes `shots.json` with a title and a caption for each.
`--only=home,search` takes some of them again, `--no-build` uses the last build. It fails on a state that does not
appear, an error in the console, a page wider than the window or an empty picture. A new screen gets an entry in
`SHOTS`. It serves on port 4401 and refuses to start while something else is there.

Not drawn: a line for commands over several conversations ("archive all newsletters"). FOCUS.md has none; the same work
is `Archive all` at the end of the run and picking several in All mail.
