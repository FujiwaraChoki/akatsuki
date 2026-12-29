# Focus for iOS

One conversation at a time, a written reply on a paper under it, Send, and the next person rises. Design: `docs/redesign/FOCUS.md`.
Routes are in `app-focus/`, everything visible is here. Logic comes from `src/{vm,lib,state}` and `@akatsuki/pilot`.

```
AKATSUKI_MOBILE_WEB_PORT=8101 pnpm --filter @akatsuki/mobile web:focus     # fast loop, 402 x 874
scripts/redesign/ios.sh js focus                                           # the simulator: bundle, then photograph
scripts/redesign/ios.sh shot focus "/?show=edit&instant=1" out.png dark 5
node scripts/redesign/shots/focus-ios.mjs /tmp/ak/final/focus-ios              # every screen, light and dark (after `js`)
pnpm --filter @akatsuki/mobile exec vitest run test/focus
```

## Map

| Folder | What |
| --- | --- |
| `theme.ts` | Sizes, spaces, radii, motion, colours by role. `useFocus()` gives `c` for light or dark. |
| `kit/` | Primitives, see below. |
| `logic/` | Pure functions, tested in `test/focus`: what a message shows, sentences and dates, letters and their drafts, sending. |
| `state/` | Stores and hooks: the run, one conversation, the writer, the actions, drafts, connecting a mailbox, consent, preferences, the tally of the finish. |
| `stage/` | The conversation and its reply: `Deck` moves the pages, `Card` is one conversation, `Paper` the reply, `Message` their mail. |
| `mail/` | The parts of All mail: rows, places, selecting several, scheduled letters, search and what it understood. |
| `enter/` | Before there is mail: `SignIn`, `Callback` (the link from a mail), `Welcome` (connect, consent, ready) and its `Connect`. |
| `settings/` | One file per subject. `Index` lists them, `app-focus/(app)/settings/[page].tsx` names them. |
| `screens/` | `Run` (home), `Rest` (set aside and finish), `Read` (nothing asked), `Thread`, `New`, `Mail`. |

## Primitives

- `Txt` for every text: `size` small 13, label 15, body 17, ask 22, title 34; `tone` ink, soft, faint, alert; `chrome` for text in fixed bars, which grows less.
- `GoButton` is the one crimson thing of a screen. `QuietButton` for a second action, `TextAction` for words, `IconButton` for a symbol with a spoken label, `Row` for a line in a list or sheet, `fieldStyle` for inputs. All are 44 pt or more.
- `Glyph` draws SF Symbols by our names; add new ones to `NAMES` in `kit/Glyph.tsx`.
- `TopBar` + `GlassButton` for what floats at the top. `Menu` takes `quick` (up to four symbols) and `groups` of rows; `placesMenu()` in `stage/Card` is the group every menu ends with.
- `Sheet` is the base of every sheet, and `useEdge()` is the text edge inside it (16, because the sheet is inset by 8 itself); `TimeSheet`, `LabelSheet`, `PeopleSheet`, `RunSheet`, `ConsentSheet` are finished.
- `FloatingLine` shows the last event with Undo at the bottom of a screen (`top` when a keyboard or paper is there). In the run the line lies on the desk instead, and nothing covers Send.
- `SwipeRow` swipes a row away to either side and says what will happen.
- `Page` is a screen of settings: `Group`, `Question` (a short question with its answer on the right), `Thing` (a line of a list). An answer opens `ChoiceSheet`; there are no switches.
- `FormPage` with `Field`, `FieldChoice` and `Area` for what is typed: it says why it cannot be saved and asks before typed text is lost.
- `AddSheet` brings photos, files and templates into a letter. A template also comes by typing `;name` and a space.
- `Veil` and `Fade` in `kit/Fade` end their words softly where paper or glass lies on them. Never cut a line in half; `clear(color)` is a colour's transparent end.
- `ask()` in `kit/confirm` asks before something that cannot be undone.

## Rules for new screens

- What is asked for stands at the bottom, on the paper; `AskPage` puts the words right above it. A row with an answer has no chevron.
- After a change by instruction `ReplyText` keeps the new words in ink and greys the rest for 2.6 s, and `Paper` moves to them.
- An end always has one next step: read the people who only wrote, archive the rest, or write to someone.
- `rowWords` gives a list row what somebody waits for (`asks`), drops greetings, and leaves the text out beside a long subject.
- Change mail through `useFocusActions()`: every action is optimistic and has Undo. Talk with `say(text, undo)` and `complain(id, text)`.
- Open a conversation with `act.openThread(id)`, a letter with `/new?letter=<clientDraftId>`, `/new?to=` or `/new?say=`.
- `/mail?place=<inbox|all|starred|sent|drafts|snoozed|spam|trash|scheduled>` is what the hardware keys navigate to.
- `letters` holds who a letter goes to and its files, `replies` its words, both under the same key. Send only through `act.send` or `sendLetter`: they check blanks and recipients, save the draft and use the send queue.
- A draft that only the provider has goes through `state/adopt` before it is edited. `state/drafts` makes one list of the three places a draft can be known.
- Preferences change through `usePrefs()`, which shows the answer at once and takes it back when saving fails.
- The app sells nothing (App Store rule 3.1.1): `planWords` says the state of the plan, never a price, and nothing links to one. A test holds this.
- `Paper` with `fresh` is the editor of a new letter.
- A gesture never sends, and everything a gesture does has a button or a menu row.
- `GestureDetector` around something with the role button loses the pointer in a browser: give the role on native only.
- An iOS text view that is born small stays scrolled down. `Paper` shows plain text until it stands still.

## States that can be photographed

`?demo=`, `theme` and `instant` are described in `packages/demo`. In demo builds `?show=` opens one more thing:

| Where | `show` |
| --- | --- |
| a conversation (`/` or `/thread/<id>`) | `menu` `later` `send-later` `labels` `people` `consent` `edit` `fields` `fill` `byhand` `changed` (asks for a change and keeps the new words marked) `sent` |
| `/` | `list` (who is still to come), `finish` |
| `/new` | `written` (with `say=`), `byhand` |
| `/mail` | `places` `menu` `pick` `search` `ask` `send` |
| `/sign-in` (`demo=signedout`) | `code` `link` |
| `/` (`demo=onboarding`) | `imap` `servers` `ai` (connects a mailbox) `ready` (and agrees) |
| `/settings` | `notifications` `pictures` `plan` (scrolled to the end) |
| `/settings/ai` | `when` `add` |
| `/settings/memory` | `code` |

`/mail` takes `place=` (above, or `l:<label id>`), `account=<id>` and `q=<search>`. The pages of `/settings/<page>` are
`ai` `provider` `tasks` `memory` `know` `snippets` `snippet` `accounts` `account` `address` `add` `other` `photos` `labels`
`label` `rules` `rule` `people` `devices` `name` `help`; `account`, `address`, `label`, `rule` and `snippet` take `id=`,
`rule` also `from=<address>`, `people` `who=<address>`, `know` `what=about|voice|fact`.
