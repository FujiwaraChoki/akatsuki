# Page for iPhone

Mail as a page that writes itself (docs/redesign/PAGE.md). Routes are in `../app-page`, everything a person sees is here.
Logic comes from `@akatsuki/pilot` and `../src/{vm,lib,state}`; no visual component of the current app is used except
`ThreadBody`, the sanitised WebView.

## Where things are

- `theme.ts`: type scale, inks, spacing, motion. `usePage()` is the only source of colour. Nothing else writes a colour, a font size or a duration.
- `logic/`: no interface.
  - `PageProvider.tsx` reads the mail and writes today (`usePageState()`: page, run, rows, days, people, search).
  - `journal.ts` and `useActs.ts`: every action goes through `useActs()`. It runs at once, writes itself into the journal and leaves its undo in `undoOf`; the page then tells it in the past tense where the sentence stood.
  - `letters.ts`: every letter being written, by key (the thread id, or `letterKey(id)`). Saves on the phone and at the provider, waits for Undo after Send. `useLetter(key)` for a screen, `useSend(acts)` to send, `useWriter()` to write or change by instruction.
  - `useCommand.ts`: the command line's brain. One hook per screen, given what is open there.
  - `terms.ts`: a search as a sentence and back into operators. `rules.ts`: a rule as a sentence and back into what the server runs. `places.ts`, `drafts.ts`, `when.ts`: what stands in the index, where and with which date. `keys.ts`: the hardware keys this version answers; the help lists exactly these.
  - Everything in `logic/` without a hook is pure; the parts that would hurt are tested in `../test/page`.
- `parts/`: the pieces below. `screens/`: one file per screen.
- `settings/`: the pages of `/settings`, chosen by `at` (and `id`). `First.tsx` is the page of sentences.

## Pieces

- `Screen`: around every screen. Brings the leaf host and the notes. A modal route covers a host at the root, so each screen has its own.
- `Unfold`, `Unfolded`, `useFolding()`: a full-screen sheet that grows from a sentence (`growFrom` in `logic/heading.ts`), or rises when there is none. It folds with `fold()`, a pull down or a swipe from the left edge. Never animate the opacity of a view that holds the command line: Liquid Glass that was once transparent stays invisible.
- `CommandLine`: the line, dictation, examples, plans and questions. `beside` is the crimson button of the screen, `bare` leaves the page unveiled while typing. Keep `LINE_ROOM` free at the end of a scroll view.
- `Type` (`as`: title, page, past, text, word, note; `ink`: full, soft, faint), `Word` (a text action, 44 points high), `Inline` (an underlined word inside a sentence), `Button` (crimson, one per screen), `Glyph` (SF Symbols, only on the line and in plans).
- `Message`: a letter that came in. Over an answer that is already written it is cut to about three lines with "Read on", so that the answer is on the screen.
- `LetterText`: the letter being written, its stances, `ByHand` ("Write it myself") and `History`.
- `Sentence` (tap, swipe, long press, undo) and `Written` (words that change are written one after the other).
- `useLeaf().open(<LeafBody title><LeafLine/></LeafBody>, { label })`: a sheet from below. Ready ones: `ActionLeaf`, `TimeLeaf` (later, remind, send), `LabelLeaf`, `MoveLeaf`, `TermLeaf`, `PlacesLeaf`, `PeopleLeaf`, `PersonLeaf`, `ThreadLeaf`, `ConsentLeaf`.
- `Chapter`: a page with a large title that goes small when it is scrolled (index, settings). `Entry`: a line of the index in the page's own type, darker while unread, with a circle to tick while choosing. `Swipe`: the two words under a sentence or an entry.
- `Step`: one question with its answers at the bottom (sign in, welcome, connecting). `Field`: a line to write on, with its label, problem or note; never a box. `Terms`: what turning Akatsuki on means, a sentence at a time (the server's consent text, unchanged). `AskLeaf`: before something that is hard to take back.
- `settings/parts.tsx`: `Section`, `Para` with `Change` (an underlined word and what else it can be, `usePick`), `Line`, `Head`, `Aside`, `say`, `fail`.
- `ComposeKeys`: the keys of a letter while somebody writes.
- `Appear`: fades something in. Use it instead of Reanimated's `entering`.
- `Editor`: a letter's words. On iOS a text field keeps its height when its words are replaced from outside, so it starts anew then.
- `showToast` (`src/state/toasts`) is drawn by `Notes`. Only for what the page cannot say.

## Rules worth keeping

- One crimson thing per screen, the action that moves you forward. Emphasis is ink, never weight or colour.
- The button beside the line never changes its meaning under the thumb: where Send stood, no Archive appears while a letter is being written, only Send that waits.
- After a failure the button is the way out: "Try again", or "Write it myself" when trying again cannot help.
- "Sending your answer to Ravi." stands until the provider has it. Nothing says "sent" or "You told Ravi yes" before.
- An instruction goes from screen to screen in memory (`logic/handover.ts`), never in a URL. A link must not be able to run a command.
- `curly()` is for what is shown, never for what is sent.
- Mail HTML goes through `Reader` (`ThreadBody`), nothing else.

## Run it

- Browser: `AKATSUKI_MOBILE_WEB_PORT=8102 pnpm --filter @akatsuki/mobile web:page`, 402 by 874. Good for behaviour. It has no glass, no safe areas, no wash under a blank, and no mouse swipes (use touch).
- Simulator: `scripts/redesign/ios.sh js page`, then `scripts/redesign/ios.sh shot page "<path>" out.png [light|dark] [wait]`. This is what it looks like.

### Photographing a state

Demo builds only (`logic/demo.ts`), added to the path next to the demo's own `demo`, `theme`, `now` and `instant`:

| Parameter | On | Shows |
| --- | --- | --- |
| `line=archive the newsletters` | today, `/compose` | types it and runs it |
| `open=<thread id>` | today | taps that sentence, so that the conversation is headed by it; the other parameters go with it |
| `focus=line` | today | the line with the keyboard and its examples |
| `leaf=later`, `more`, `aside`, `consent` | today | that leaf, or the set-aside plan |
| `leaf=later`, `more`, `people`, `person`, `send`, `label` | `/thread/<id>` | that leaf |
| `focus=1` | `/thread/<id>` | the reply being edited, the first blank selected |
| `write=mine` | `/thread/<id>` | Write it myself |
| `send=1` | `/thread/<id>` | Send pressed as soon as the reply is written |
| `read=all` | `/thread/<id>` | the whole letter and the earlier ones |
| `images=1` | `/thread/<id>` | its pictures, as after "Show them" |
| `choose=2` | `/mail` | that many entries chosen |
| `leaf=places` | `/mail` | the places and labels |
| `leaf=term`, `add`, `operators` | `/search?q=` | a term being changed, the narrowing, the operators |
| `step=code`, `link` | `/sign-in?demo=signedout` | that step |
| `step=ai`, `ready` | `/welcome?demo=onboarding` | that step |
| `step=server` | `/connect` | the form for another provider |
| `scroll=600` | both | scrolled by that many points |

All pictures at once, light and dark, each one read back and checked: `node scripts/redesign/shots/page-ios.mjs <outdir>`
(`--only=home,search`, `--theme=dark`). It fails on a missing state, a blank picture or a JavaScript error, and keeps the
picture as `failed-<id>-<theme>.png`. `scripts/redesign/ios.sh errors page` lists what the app logged as an error.

Examples: `/?open=ravi-portfolio`, `/?open=ravi-portfolio&send=1`, `/thread/onfoot-december?images=1`, `/?leaf=aside`, `/thread/lena-kickoff?focus=1`, `/compose?line=Tell Tomas dinner moves to eight`, `/?demo=done`.

## Paths

`/`, `/thread/<id>`, `/compose` (`letter`, `forward`, `to`, `name`), `/mail` (`place`, or `label`), `/search` (`q`),
`/settings` (`at`: `ai`, `provider`, `memory`, `mailboxes`, `mailbox`, `address`, `labels`, `rules`, `rule`,
`snippets`, `snippet`, `devices`, `plan`, `help`; `id`), `/connect`, `/welcome`, `/sign-in`, `/auth/callback`.

## Settings

A choice is a word in a sentence, a list is a list, a form has its own page with Save at the top right. What the page
says is what the server does: `rules.ts` keeps an action it has no words for, and a rule for every mailbox stays one.
Plan says what is so and never a price or a way to pay (App Store 3.1.1).
