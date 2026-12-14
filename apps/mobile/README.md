# Akatsuki mobile

The iOS, iPadOS and Android app: Expo SDK 58 (React Native 0.88, React 19.3), Expo Router, Convex live queries with
Better Auth (`@better-auth/expo` + `@convex-dev/better-auth`), message bodies from the sync worker. Contract:
`docs/ARCHITECTURE.md` §6.4 (auth), §16.2 (lists and caches), §14.3 (sandboxed rendering), §14.2 (push privacy).
Decisions D-330 to D-339, D-408, D-418, D-460 to D-472.

## What is in it

- Sign-in: magic link (`akatsuki://auth/callback`), email code, Google / Microsoft when the server has them.
- Split inbox (Inbox, each split, Other) and every mailbox view, swipe right to archive, left to snooze, far left to
  trash, with haptics; instant optimistic actions and instant Undo (10 s, also `z`); durable outbox in SQLite.
- Multi-select: long-press a row (or `x`), tap to add, Shift+J/K, Ctrl/⌘+A; bulk archive, snooze, read/unread,
  trash, star, label, move and spam with one Undo (D-460).
- Thread view in a WebView with JavaScript off, the §14.3 CSP, links opened outside the app, remote images blocked
  until allowed, inline images and attachments through the worker.
- Compose, reply, reply all, forward with 2 s autosave to the provider draft, Send with undo, Send later, and a
  Scheduled screen (change time, cancel, resolve unknown sends). Snippets from a picker or `;shortcut` with
  `{{variables}}` (shared helpers in `@akatsuki/mail-model/snippets`). In Write with AI, tap the microphone to
  dictate, stop to review the transcript, then tap the arrow to generate a draft. Dictate in the More menu
  inserts speech directly into the message. Both use expo-audio and the configured transcription provider
  (managed OpenAI via apps/api, your own OpenAI key, or an OpenAI-compatible Whisper server).
- Snooze and "Remind me if no reply" pickers in the user's time zone.
- Search with the shared grammar (chips, errors), Convex results, then "Search the full mailbox" via the worker.
- Settings: plan status only (the app sells nothing, D-333), mailboxes (Gmail, Outlook, IMAP with host autodetect,
  D-465), labels (rename, delete; folders rename-only, D-464), snippets, per-feature AI routes, notifications
  (`private` by default; `full` explains that sender and subject pass through Expo, Apple and Google), theme,
  keymap, undo-send delay, remote images, on-device body cache, AI providers (Akatsuki AI, BYO key kept only in
  SecureStore, Ollama or an OpenAI-compatible server on the LAN, each with its "where data goes" label and Test
  connection), devices, account deletion.
- AI under an open conversation (D-408): Summarize and Suggest replies (menu, `Shift+S` / `Shift+R`, palette),
  through the same route as web: Akatsuki AI via apps/api, or the user's own provider straight from the device with
  the key from SecureStore. A suggested reply opens the composer with it. Results stay on the screen, with a
  provenance line naming where the thread went. Search with AI turns a sentence into the search grammar. Not on
  mobile yet: BYO auto-triage, Find action items, Open original.
- Hardware keyboards (iPad first): the shared key map from `packages/shortcuts`, `⌘K` command palette with every
  implemented action plus theme, density, settings pages, mailboxes and sign out.

## Run it

Everything public comes from `EXPO_PUBLIC_*` variables at build time (names in `.env.example`; never put secrets
there). Against the local Convex harness (`make convex-up`, `docs/DEV.md`), from a phone or emulator on the same
network use the machine's LAN address:

```bash
cd apps/mobile
EXPO_PUBLIC_CONVEX_URL=http://192.168.1.10:3410 \
EXPO_PUBLIC_CONVEX_SITE_URL=http://192.168.1.10:3411 \
EXPO_PUBLIC_SYNC_URL=http://192.168.1.10:8787 \
EXPO_PUBLIC_API_URL=http://192.168.1.10:8788 \
pnpm start            # Metro for a development build (expo-dev-client)
pnpm android          # build and install a development build locally (Android SDK required)
pnpm ios              # macOS + Xcode only
```

The app uses native modules that Expo Go does not ship (`expo-key-event`), so it runs as a development build.
Without the variables the app shows which ones are missing instead of starting.

## Mobile interface

Home and Inbox share a floating navigation bar. The mailboxes button opens folders and Settings.
Long-press Search for the command palette. Home shows counts next to its sections and lets you
expand a quick reply into the full composer.

On iOS the app uses SF Symbols, system text, and native Liquid Glass for navigation and actions
when the OS supports it. Reduce Transparency switches these controls to solid surfaces. Other
platforms use the same layout with SVG icons and solid controls. Run `node scripts/icons.mjs` after
changing shared or mobile SVGs. Rebuild the native client after adding or upgrading Expo modules.

On wide screens and in landscape, the system tab bar provides Home, Inbox, Settings and Search.
The compose action moves into the header. Tab history survives resizing.

## iPhone Duo, iPad and foldables

- Wide windows (an open iPhone Duo, iPad, Android foldables; `src/vm/split.ts`) show the list beside the open
  conversation (`src/components/ReadingSplit.tsx`, Inbox and Search). On a Duo the two panes meet at the fold
  reported by UIKit reserved regions (`react-native-reserved-regions`, iOS 27.1 SDK), so nothing sits in the crease;
  elsewhere the list takes about a third behind a hairline. Archive, trash, spam, snooze or move from the pane and it
  shows the next conversation, like the keyboard flow.
- Folding keeps your place: the list is the same element in both layouts, a conversation open in the pane is pushed
  full screen when the Duo closes, and comes back into the pane when it opens (`app/(app)/thread/[threadId].tsx`).
- Toasts, menus, sheets, the command palette and the sign-in form clear the 84pt vertical bar rail and, on an open
  Duo, sit on the right-hand page (`useOverlayFrame` in `src/lib/fold.tsx`). System sheets move off the fold on their
  own.
- Test in Xcode 27.1+ Device Hub with the iPhone Duo simulator: folded, open, partly open (book), landscape, and
  folding with a conversation open.

## Checks

```bash
pnpm --filter @akatsuki/mobile typecheck
pnpm --filter @akatsuki/mobile test          # view-models (src/vm), theme mapping, instant undo
pnpm exec biome check apps/mobile            # from the repo root
pnpm --filter @akatsuki/mobile export:android
pnpm --filter @akatsuki/mobile export:web    # web preview of the same app (development aid, not apps/web)
```

## Local iOS simulator build (macOS)

```sh
cd apps/mobile && npx expo prebuild --platform ios --clean
xcodebuild -workspace ios/Akatsuki.xcworkspace -scheme Akatsuki -configuration Debug \
  -destination 'generic/platform=iOS Simulator' CODE_SIGN_IDENTITY=- DEVELOPMENT_TEAM= build
```

Sign ad hoc (`CODE_SIGN_IDENTITY=-`), not `CODE_SIGNING_ALLOWED=NO`: an unsigned build has no keychain entitlement,
so SecureStore throws as soon as the auth client starts.

## Builds (EAS)

`eas.json` has `development`, `development-simulator`, `preview` and `production` profiles. Nothing has been built in
the cloud yet. Before the first build the owner needs to:

1. `eas init` with the Expo account (sets the project id; export it as `EAS_PROJECT_ID`, owner as `EXPO_OWNER`).
   Push tokens need the project id.
2. Set `EXPO_PUBLIC_CONVEX_URL` and `EXPO_PUBLIC_CONVEX_SITE_URL` (production Convex Cloud) as EAS environment
   variables. `EXPO_PUBLIC_SYNC_URL` and `EXPO_PUBLIC_API_URL` are in `eas.json`.
   The EAS post-install hook builds the shared workspace packages. For production it also checks that
   all four endpoints are public HTTPS origins. Run `node scripts/check-release.mjs --production`
   from `apps/mobile` with the four variables exported to check them locally.
3. iOS: an Apple Developer account, the bundle id `vc.akatsuki.app`, an APNs key for Expo push, and a Mac or EAS
   Build. For Android, register `vc.akatsuki.app` with Firebase and set the EAS file variable
   `GOOGLE_SERVICES_JSON` to its Android client `google-services.json`. Upload the separate FCM v1
   service account through Expo credentials. Keep the service account out of the app and repository.
   Google Play distribution needs the owner's Play developer account.
