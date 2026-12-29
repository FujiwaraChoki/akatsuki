# @akatsuki/demo

A mailbox that runs without a server: the store behind the web mock, a curated showcase, its AI answers, and the
clients both apps need to run on them. Pure TypeScript, no DOM and no Node, so it also runs in Hermes. Production
builds do not contain it.

## Scenarios

- **Classic** (`@akatsuki/demo/classic`): the web mock's data as it always was. The current web UI and its tests use it
  unless a link asks for the showcase. `?demo=classic` returns to it.
- **Showcase**: Sami Brandt, designer in Zurich, two accounts, 71 conversations over about 14 days. The clock starts on
  Wednesday 23 December 2026, 09:12 Europe/Zurich, and runs on from there. Everything is on example.* domains.

| | |
|---|---|
| Work account | `sami@northlight.example.com` ("Northlight", Gmail), also sends as `hello@northlight.example.com` |
| Home account | `sami.brandt@example.org` ("Home", IMAP) |
| Sign-in code | `123456` |

Changes (archive, send, undo, settings) work and last for the tab on the web, for the launch on a phone.

## States

One set of parameters works everywhere: `?demo=<state>&theme=light|dark&now=<time>&instant=1`.

| `demo=` | What it shows |
|---|---|
| (none) or `ready` | the full morning, AI on |
| `signedout` | the sign-in screen; code `123456` leads to the finished mailbox |
| `onboarding` | signed in, no mailbox connected, AI not decided |
| `ai-off` | AI switched off: no brief, no sorting |
| `ai-consent` | AI set up, consent not given yet |
| `ai-error` | the provider refuses every AI request |
| `offline` | no connection; inbox mail is readable, changes wait |
| `loading` | queries never answer |
| `empty` | connected accounts without any mail |
| `done` | nothing left to answer, only the rest of today |

- `now`: `14:30` (on 23 December), `2026-12-24T08:00` (Zurich), an ISO time with a zone, or milliseconds.
- `instant=1`: AI text arrives at once and there is no artificial latency. Without it, answers start after about 0.4 s
  and stream word by word. Use it for screenshots.

## Notable conversations

The id is the thread id. Message ids are `<id>.0`, `<id>.1`, ... (oldest first); attachment parts start at `2`.

**Need an answer today**

| Id | Why it is interesting |
|---|---|
| `ravi-portfolio` | a yes or no with a deadline (Thursday noon) |
| `ines-contract` | clause 7.2 of a contract, PDF attached, quoted history |
| `lena-kickoff` | a scheduling question; the draft has a `[time]` blank |
| `tomas-launch` | six messages between three people, one decision |
| `mara-christmas` | personal, home account |

**For your information**: `noah-demo`, `aiko-budget`, `kwame-lunch` (home), `sofia-photos` (home, two photos).

**Newsletters**: `margins-41` (rich HTML), `onfoot-december` (home, remote images), `typereport-12`, `daybreak-wed`,
`practice-pricing`, `kitchen-eve` (home).

**Receipts**: `rail-basel` (PDF), `harbour-december`. **Notifications**: `boardwalk-comments`, `ledgerly-halden`,
`parcel-pickup` (home).

**Older and special**

| Id | |
|---|---|
| `clara-brief` | the long message; starred, reminder on 6 January |
| `bike-sale` | reminder on 28 December if nobody replies |
| `aiko-offsite`, `ski-weekend` | snoozed until 6 and 4 January |
| `accountant-vat` | German |
| `draft-nils-car` (home), `draft-hello-poster` | drafts |
| `send-mum-birthday`, `send-first-week` | scheduled sends (send ids, not threads): 27 December and 4 January, 08:00 |
| `spam-prize`, `spam-rank`, `spam-account` | spam |
| `trash-boots`, `trash-webinar` | trash |

There are also labels on both accounts, 3 rules, 3 snippets, 2 devices, and photos for some contacts.

## AI

Every conversation has its own summary, points, asks, deadlines and replies in Sami's voice, and every row is sorted.
The AI routes of the api (`thread_brief`, `brief`, `triage`, `nl_search`, `learn`, `voice`, `rewrite`, `write`,
transcription) are answered in `src/showcase/ai.ts`.

- `write` understands instructions such as "shorter", "warmer", "more formal", "say no", "yes, but after the 5th", "add
  that I am away on Friday", "ask for a call", and new messages such as "invite Kwame to dinner", "introduce Noah to
  Lena", "follow up on the Halden invoice". Anything else gets a careful general answer. A dictated sentence that would
  contradict the draft ("I can only do Wednesday") replaces it; a time fills the `[time]` blank or moves the one there.
  "In German" has a letter of its own for the nine unread people, and a general one elsewhere.
- Search phrases to try: "the contract from Halden", "unread newsletters", "photos from Sofia", "invoices that were paid".
- Dictation returns the five sentences of `DICTATED` in turn. No microphone is used.
- What Akatsuki remembers is learned about 4 seconds after the first signed-in start, through the real encrypted
  vault. Before that the memory screen is empty.

## Run it

From the repository root, after `pnpm install`. Set the port with the variable shown.

### Web

```sh
pnpm --filter @akatsuki/web dev:focus     # http://localhost:5174
pnpm --filter @akatsuki/web dev:page      # http://localhost:5175
pnpm --filter @akatsuki/web exec vite --mode mock   # current UI, http://localhost:5173

AKATSUKI_WEB_DEV_PORT=4400 pnpm --filter @akatsuki/web dev:focus

pnpm --filter @akatsuki/web build:mock:focus   # apps/web/dist-mock-focus
pnpm --filter @akatsuki/web build:mock:page    # apps/web/dist-mock-page
```

Every mock server also takes `?ui=focus|page|current`, remembered in localStorage. A server started for one UI goes
back to its own on the next load without `?ui=`. Production builds take only `VITE_AKATSUKI_UI=focus|page` at build
time and default to the current UI.

Examples: `/?demo=ai-off&theme=dark`, `/?ui=page&demo=done&instant=1`. The demo parameters disappear from the address
once read and stay for the tab. Opening a link with parameters starts that state afresh; a reload goes on.
The current UI opens a conversation at `/inbox/t/<id>`.

### Mobile in a browser

```sh
pnpm --filter @akatsuki/mobile web:focus   # http://localhost:8082
pnpm --filter @akatsuki/mobile web:page    # http://localhost:8083
pnpm --filter @akatsuki/mobile web:demo    # the current app, http://localhost:8084

AKATSUKI_MOBILE_WEB_PORT=8100 pnpm --filter @akatsuki/mobile web:focus
```

The current app has `/home`, `/inbox`, `/thread/<id>`, `/compose`, `/settings`.

### iOS and Android

Build with `AKATSUKI_UI=focus|page` (routes from `app-focus` or `app-page`, own name, id and scheme),
`EXPO_PUBLIC_UI` set to the same value, and `EXPO_PUBLIC_DEMO=1`.

```sh
scripts/redesign/ios.sh native focus       # once, on the Mac
scripts/redesign/ios.sh js focus           # after changes to the JavaScript
scripts/redesign/ios.sh shot focus "/thread/ravi-portfolio?demo=ai-off&instant=1" out.png dark
```

A phone takes the parameters, in this order, from the iOS launch argument `-akDemoPath "<path>?<parameters>"`, from the
deep link that started the app (`akatsuki-focus://thread/ravi-portfolio?demo=offline`), and from
`EXPO_PUBLIC_DEMO_STATE` at build time (`ai-off`, or `demo=ai-off&instant=1`). They are read when the app starts: a
link with other parameters does not change an app that is already running.

## How it is wired

- Web: `apps/web/src/backend/mock/demo.ts` builds the store and passes it to the mock backend. The backend contract is
  the same as in production.
- Mobile: `apps/mobile/metro.demo.js` swaps the network, session, microphone and storage modules for those in
  `apps/mobile/src/demo`, only when `EXPO_PUBLIC_DEMO=1`. App code imports `convex/react`, `src/lib/clients` and so on
  as usual and never knows.
- A new Convex function needs an entry in `src/functions.ts`; `apps/mobile/test/demo.test.ts` fails when the app calls
  one that is missing. Not answered today: `mail:olderMessages`, `snippets:search`, `sync:changes`.
- A new network or native module in the mobile app needs an entry in `metro.demo.js` if it cannot work offline.

## Test

```sh
pnpm --filter @akatsuki/demo test
pnpm --filter @akatsuki/demo typecheck
```
