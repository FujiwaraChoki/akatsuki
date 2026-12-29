# Akatsuki redesign: two versions

The owner wants the UI and UX remade from scratch, same colours, simple, refined, premium, far better than Gmail, and
AI-native. Two completely different, fully built versions, each on **web** and **iOS**, to compare:

- **Focus** (`FOCUS.md`): one conversation at a time, already answered. You approve.
- **Page** (`PAGE.md`): your mail written as a page you read. You tell it what to do.

They share data, actions and AI plumbing. They share no layout, no components, no navigation model and no typography.
If a screen in one could be mistaken for the other, it is wrong. Neither may resemble the current app (sidebar + list
+ reading pane) or Gmail/Superhuman.

## The rule that makes it AI-native

Other clients make you press a button to use AI. Here you press a button **not** to use it.

1. A conversation that wants an answer opens with the answer already written, in an editable reply. No blank composer
   appears unless the person asked for one.
2. A new message starts from one question ("What do you want to say, and to whom?"), never from To/Subject/Body fields.
   The fields appear filled in, afterwards, and are editable.
3. To change a reply you say what to change. You can also click into the text and type.
4. `Write it myself` is the single opt-out: a visible, quiet, secondary button on every AI-written message. It gives a
   clean manual editor (the draft is kept and one press brings it back). Settings has the permanent version:
   "Start with a blank message".
5. AI-written is the default, so it is never labelled, badged or decorated. The exception is labelled instead: a message
   written by hand says "Written by you".
6. Nothing is sent, archived in bulk, or deleted without the person pressing the button. Sends have Undo. Never claim the
   app did something it did not do.
7. Drafts can contain blanks such as `[time]` (the prompt pack asks for them). Show each as a fill-in in the text. Send
   is held until every blank is filled, and the UI says which one is missing.
8. AI has five states and each is designed: writing (text arrives), ready, failed (what happened, Try again, Write it
   myself), off (no consent, turned off, no key, not entitled), and offline. With AI off the app is still a complete,
   good mail client: same layout, manual reply in the same place, one line offering to turn it on.
9. Privacy guarantees in README.md stay true. Nothing runs before consent, consent is one onboarding step whose primary
   button turns AI on and whose secondary is "Use Akatsuki without AI", and the egress sentence is reachable from every
   AI-written message (one quiet line: "Sent to Akatsuki for processing, not stored").

## Colour (unchanged)

Only `@akatsuki/tokens`: accent `#C1272D` light / `#800000` dark (`accentText` for text on dark), background `#FFFFFF` /
`#0A0A0A`, foreground `#171717` / `#EDEDED` at the token opacities, and the avatar tints for people. No other hue, no
gradient, no glow. One crimson thing per screen: the action that moves you forward. Dark mode is designed, not inverted.
Never hard-code a colour.

## Craft bar

- Bundled fonts only (Geist, Geist Mono, Instrument Serif), used as each version's file says.
- No: uppercase tracked eyebrow labels, sparkle or robot icons, mascot, "AI" badges, pulsing dots, coloured left borders on
  cards, cards inside cards, pill chips for everything, three equal cards in a row, decorative gradients or orbs, emoji,
  hero-style marketing copy, middle-dot separated metadata strings, tooltips needed to understand a control.
- A strict type scale and an 8 px spacing base. Text contrast at least 4.5:1. Hit targets 44 pt on iOS, 32 px on web.
- Every control has hover, pressed, focus-visible and disabled states. Focus rings are visible and on-palette.
- Motion explains a change of state, 140 to 320 ms, interruptible, `prefers-reduced-motion` / Reduce Motion honoured.
- Copy: sentence case, short, plain, specific verbs. The button says what happens ("Send", "Archive 6"). Errors say what
  happened and what to do. Never "Oops". No em dashes.
- Web: works from 360 px to 1920 px, keyboard for everything through `packages/shortcuts`, correct landmarks and labels.
- iOS: feels native. Safe areas, Dynamic Type, haptics, system keyboard behaviour, swipe back, SF Symbols, Liquid Glass
  only for floating controls and only through the existing Glass helper, VoiceOver labels.

## What "fully built" means

Real, working, on the existing backend contract. Not a click-dummy. Each version on each platform has:

sign in (email code, link, Google, Microsoft); onboarding (connect a mailbox incl. IMAP, turn on AI, ready); the version's
home; a conversation with the reply ready; alternatives; changing a reply by instruction; writing by hand; new message
from an instruction; recipients, cc/bcc, from, attachments, send later; undo send; archive, trash, spam, star, mark
unread, label, snooze, remind, block and unsubscribe; undo for all of them; bulk set-aside of newsletters and the like;
all mail, sent, drafts, snoozed, scheduled, trash, spam, labels; search in plain language that shows the operators it
used; settings (general, AI and consent, what Akatsuki remembers, accounts, labels, rules, snippets, contact photos,
devices, billing); keyboard help (web); loading, empty, error, offline and AI-off states; light and dark.

Email HTML stays hostile: use the existing sanitised frame/WebView renderers (`apps/web/src/mail/MessageFrame.tsx`,
`bodyHtml.ts`; `apps/mobile/src/components/ThreadBody.tsx`). Never render mail HTML any other way.

Reuse logic freely (hooks, stores, view models, sendFlow, saver, dictation, sanitiser, key store). Do not reuse the
existing visual components, their class names or their layouts, and do not import `@akatsuki/ui/styles.css` or
`src/styles/*.css`. Radix behaviour is fine.

## Where code goes

The current UI stays intact and stays the default build; its tests keep passing.

| What | Where |
|---|---|
| Shared AI-native logic, no UI | `packages/pilot` |
| Demo mailbox, shared by web and mobile | `packages/demo` |
| Focus web / Page web | `apps/web/src/ui-focus` / `apps/web/src/ui-page` |
| Focus iOS / Page iOS | `apps/mobile/ui-focus` + routes `apps/mobile/app-focus` / `apps/mobile/ui-page` + `apps/mobile/app-page` |
