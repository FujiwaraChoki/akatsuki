# Version one: Focus

**Idea.** You do not have an inbox. You have a short run of decisions, one on screen at a time, each already answered.
Read, press Send, next. When it is empty you are finished, and the app says so and gets out of the way.

**Feeling.** A clean desk. Quiet, fast, physical. White space, one sheet of paper, one red button.

**Type.** Geist only. Web scale 13 / 15 / 17 / 22 / 34, weights 400 and 500, tight tracking on 22 and up. No serif
anywhere in the product UI. Hierarchy comes from size and grey level.

## Web layout

```
 ●                                                       All mail   New message   (avatar)

 Mara          Ravi Menon                                             Tuesday, 09:12
 Ravi  <-      Can you lead the portfolio review? He needs a yes by Thursday.
 Lena
 Tomas         <their latest message, on the bare page, 15/1.6, clamped with "Read the rest">
 Aiko          3 earlier messages    proposal.pdf

               ┌───────────────────────────────────────────────────────────────┐
               │ Hi Ravi,                                                      │
               │ Yes, happy to take the portfolio review. ...                  │
               │ Best, Sami                                                    │
               │                                                               │
               │ Accept    Ask for a new date    Decline                       │
               │ [ Say what to change                                      🎤 ]│
               │ Write it myself                        Later   Done   ( Send )│
               └───────────────────────────────────────────────────────────────┘
```

- **Their words sit on the page. Yours sit on paper**: the reply sheet is the only raised surface (radius 24, one soft
  neutral shadow, a hairline in dark). Reply text is directly editable.
- Centre column 720 max. The left margin holds the run as plain names: current in full ink, the rest grey, handled ones
  gone. Click a name to jump. Below 1100 px it becomes "2 of 5" in the header. No sidebar, no folder list, no counters
  shouting.
- The ask (22, second line) is the most important sentence on screen: what this person wants from you, by when.
- The three replies are stances, shown by name as plain text buttons; the chosen one is in full ink with an underline.
  Switching crossfades the text. Keys 1 2 3.
- "Say what to change" rewrites the sheet in place; the changed words settle in. Undo steps back through versions.
- Send, Later (snooze picker), Done (archive without replying), and `S`kip via arrows. After an action the sheet lifts
  away and the next person rises in, 280 ms. An undo line replaces the toast at the bottom left.
- **Write it myself** turns the same sheet into a plain rich-text editor in place. "Let Akatsuki write it" is there to go
  back.
- Mail that needs no answer never enters the run. At the end: a calm finish ("That's everyone.") and below it what was
  set aside: groups by kind (newsletters, receipts, notifications) with one line each and "Archive 6". Then FYI mail
  from people, readable one at a time with a single "Done".
- **New message** opens the same sheet, empty of fields, with one 22 px question. Answer it, and the sheet fills with
  recipient, subject and text.
- **All mail** is a full page, not a panel: search in plain language on top, then a dense, beautiful two-line list with
  places (Inbox, Sent, Drafts, Snoozed, Scheduled, Starred, Spam, Trash, labels) as a text menu. Opening something uses
  the same Focus stage.
- Settings: one centred column of short questions with controls on the right, sections by scroll with a small index.
- Phone web: same model as iOS.

## iOS

- The run is a deck: one full-screen conversation, the next one's edge just visible under it. Their message scrolls; your
  reply is a paper sheet docked in the thumb zone with a grabber (peek with first lines and Send, or full height to
  edit).
- Swipe the card left for Later, right for Done, with the label and haptic revealed under the finger; both also exist as
  buttons. Send is a large crimson button at the bottom right. Never send by swipe.
- Stances are a horizontally swipeable reply: swipe the paper to see the other two, page position shown by their names.
- Hold-to-speak mic for "say what to change".
- Top bar: "2 of 5" at left, a single menu at right (All mail, New message, Settings). No tab bar.
- Finish screen, set-aside groups with swipe, new message by question, all mail as a native large-title list with
  search.
