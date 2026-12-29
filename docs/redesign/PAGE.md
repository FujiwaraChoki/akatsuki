# Version two: Page

**Idea.** Your mail, written as a page. Akatsuki reads everything and writes you today in plain prose. You read it like a
letter, open any sentence in place, and tell it what to do in one line at the bottom. As you work, the page rewrites
itself in the past tense: "Ravi needs a yes by Thursday" becomes "You told Ravi yes." In the evening it is a record of
your day. Scroll down for yesterday, and the day before.

**Feeling.** A well set book. Literary, flat, still. No cards, no shadows on content, no icons in the text, almost no
lines. Everything is typography, measure and margin.

**Type.** Instrument Serif sets the page (web 32/1.35, iOS 27/1.35; days in the past at 22). Geist sets machinery: margin
notes (13), message bodies and replies (16/1.6), the command line (16). Instrument Serif has one weight: emphasise with
ink level only. Grey text is what you may skip; full ink is what needs you.

## Web layout

```
                    Tuesday
                    23 December

                    Three people need you. Ravi wants a yes on leading the portfolio
  Reply ready       review by Thursday. Lena asks whether four weeks is enough for the
                    migration. Mara is waiting for the signed lease.

                    Worth knowing. Tomas booked the table for Wednesday at 12:30.

                    Set aside. Six newsletters, two receipts and a build report.

                    Yesterday
                    You sent Aiko the budget. Noah confirmed the train.


                 ( Tell Akatsuki what to do                                        🎤 )
```

- One text column, 680 wide, set left of centre; margins carry time and state (left) and file names (right). Margin notes
  align to the baseline of the line they belong to. No header bar: the wordmark dot top left, "Index" and "Settings" as
  plain words top right.
- Each person is one sentence, and the whole sentence is the control. Hover raises it to full ink and dims the rest.
  Opening **unfolds in place**: the paragraph parts, their message sits indented in Geist, your written reply follows,
  then a line of plain word actions: "Send", "Say it differently", "Write it myself", "Later", "Archive". The page
  around it falls to 25% ink and does not move. Escape folds it. Send is the only crimson.
- After an action the sentence rewrites itself in the past tense, in grey, with "Undo" in the margin.
- **The command line is the product.** One persistent line at the bottom that does everything: "tell Ravi yes but after
  the 5th", "archive the newsletters", "find the lease Mara sent", "write to Tomas about moving dinner", "snooze Lena
  until Monday". Anything that changes mail shows a **plan** first, in a sheet growing out of the line: what will happen,
  to which conversations, each removable, one button ("Archive 6"). Reading and finding happen at once. Results are
  written onto the page. It understands the open conversation ("shorter", "add that I'm away Friday").
  `/` or just typing focuses it. Up arrow recalls.
- Alternatives to a reply are phrased as a sentence: "Or [ask for a new date], or [decline]."
- New message: the command line, or "Write" . The letter appears as a new sheet of the page: recipients and subject as a
  sentence ("To Tomas, about Moving dinner"), every part editable in place.
- **Index** (all mail) is a book index: by person A to Z with their conversations as entries, or by date, or by place
  (Sent, Drafts, Snoozed, Scheduled, Starred, Spam, Trash, labels). Entries are one line, dates right aligned in Geist.
- Search results are written, too: "Four conversations from Mara with a file since November.", then entries, then the
  operators used, editable.
- Settings read as sentences with inline controls: "Write in [my own voice], sign as [Sami], and [ask before] archiving in
  bulk." Longer sections (accounts, rules, billing) are plain typographic lists.
- When nothing needs you: "Nobody needs you." and white space.
- Phone web: same model as iOS.

## iOS

- The same page, full screen, scrolled with the thumb. No tab bar, no navigation bar: a small date that condenses at the
  top while scrolling.
- The command line floats at the bottom in Liquid Glass with a mic at its right; tapping it raises the keyboard, holding
  the mic speaks. Plans rise from it.
- Tapping a sentence opens the conversation as a full-screen sheet of the same paper, grown from the sentence, with the
  reply at the thumb and drag down to fold it back.
- Swipe left on a sentence for Later and Archive. Pull down on the page rewrites today.
- Index and Settings sit at the very top right as plain words in the page, not in chrome.
