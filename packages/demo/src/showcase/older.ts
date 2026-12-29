// The two weeks before: 10 to 22 December 2026. Most of it is done and archived. What is still in the inbox was
// answered by Sami last, so it waits for the other side.
import type { Conversation } from "./dsl.ts";

export const OLDER: Conversation[] = [
  // ───────────── still in the inbox, waiting for the other side ─────────────
  {
    id: "clara-brief",
    account: 1,
    subject: "The museum guide: everything I know so far",
    at: ["inbox", "starred"],
    category: "important",
    labels: ["Clients"],
    letters: [
      {
        from: "clara",
        at: "21 17:48",
        text: `Dear Sami,

You asked me to write down what the guide has to do, in my own words and without worrying about the order. It has become long. Please read it with a coffee.

The museum first. We are small: seven rooms on two floors, about 90 visitors on a weekday and up to 400 on a rainy Sunday. The building is a former paper mill from 1866, which people love, and which has walls so thick that the mobile network stops at the entrance. The guide has to work without a connection once it is open. I cannot say this strongly enough. The last one did not, and we still get letters about it.

The visitors. I count three kinds. There are the older couples who come for the paper itself and read every label. They have time, they have reading glasses, and they hold the phone at arm's length. Then there are families, who want to know where the workshop is, whether the pushchair fits in the lift, and what a six-year-old may touch. And there are design students, who photograph the watermarks and ask questions we cannot always answer. If the guide serves the first two well, the third group will be fine on its own.

What it should do. Show where you are and what is in the room. Play the recordings we made with the last two workers of the mill, Herr Amsler and Frau Gut, who are 84 and 91. Their voices are the best thing we have. Each recording is between one and three minutes, in dialect, and needs a written version in German, French and English, because many people cannot follow the dialect and some cannot hear it.

What it should not do. No games, no points, no badges. No request to rate us. No account. Our board asked for a newsletter form on the first screen, and I have talked them down to one line at the very end. Please help me hold that position when you present.

The rooms. Rooms 1 to 3 are the history and hardly change. Room 4 is the machine hall, which is loud twice an hour when we run the press, so audio makes no sense there and the texts must carry it. Rooms 5 and 6 are the changing exhibition, and the next one opens on 9 April. Room 7 is the workshop, where people make a sheet of their own. The sheet needs twenty minutes to dry, and it would be lovely if the guide told them when theirs is ready.

Practical things. We have eleven phones to lend, all six years old. The labels in the rooms already have numbers, and I would like to keep them, because they are screwed into oak. Lea at the front desk will look after the content and is quick, but she has two afternoons a week for it. Whatever we build, she must be able to correct a typing error on her own without calling anybody.

Money and dates. The foundation has confirmed the full amount, on the condition that we open together with the exhibition on 9 April. There is no room to move that date. I would like to test with real visitors in February, on a weekday and on a Sunday, and I can offer them free entry and cake.

What worries me. That it becomes too clever. We are a quiet house, and people come to us to look at things slowly. The best compliment for the guide would be that nobody mentions it. The second best would be that somebody's grandmother uses it without asking for help.

I have probably forgotten something. I will be in the office until the 23rd and then again from 6 January. My director joins the demo tomorrow. He is friendly, but he presses everything twice.

With warm regards,
Clara

Clara Weiss
Museum of Paper`,
      },
      {
        from: "me",
        at: "21 19:10",
        text: `Dear Clara,

I read it with a coffee, and then a second time. Thank you, this is the best brief we have had all year.

Working without a connection, the voices of Herr Amsler and Frau Gut, and Lea's typing errors are now the first three lines of our plan. The dates are clear too.

Noah shows you the demo tomorrow. I will come back to you on 6 January with a plan for the two test days in February.

Best,
Sami`,
      },
    ],
    what: "The full brief for the museum guide. You promised a plan for the test days by 6 January.",
    brief: {
      tldr: "Clara describes what the museum guide has to do. It must work without a connection, carry the recordings of two former mill workers, and open with the exhibition on 9 April.",
      points: [
        "Most visitors are older couples and families. No games, no accounts, no ratings.",
        "The recordings need written versions in German, French and English.",
        "Lea at the front desk must be able to correct texts on her own.",
        "You promised a plan for the two test days in February by 6 January.",
      ],
      asks: ["Send Clara the plan for the test days."],
      deadlines: [
        { text: "Plan for the test days", due: "2027-01-06" },
        { text: "The exhibition and the guide open", due: "2027-04-09" },
      ],
    },
  },
  {
    id: "lena-migration",
    account: 1,
    subject: "Which pages move to the new website?",
    at: ["inbox"],
    category: "important",
    labels: ["Clients"],
    letters: [
      {
        from: "lena",
        at: "17 13:25",
        text: `Hello Sami,

I went through the old website with two colleagues. We counted 214 pages, and we think that about 60 of them should move. The recipes and the farm portraits stay, the press releases before 2022 go.

One question: what happens to links from other websites that point to the pages we drop?

Warm regards,
Lena`,
      },
      {
        from: "me",
        at: "17 15:02",
        text: `Hi Lena,

60 out of 214 is a very good result, thank you both for the work.

Old links will not break. Each dropped page sends people to the closest page that remains, and we agree on that list together at the kickoff. If you can mark the ten most visited of the dropped pages, we start with those.

Best,
Sami`,
      },
    ],
    what: "60 of 214 pages move. You asked for the ten most visited of the dropped ones.",
    brief: {
      tldr: "About 60 of Brightwater's 214 pages move to the new website. You explained how old links keep working, and asked Lena to mark the ten most visited of the dropped pages.",
    },
  },
  {
    id: "noah-hiring",
    account: 1,
    subject: "Two good people for the design role",
    at: ["inbox"],
    category: "important",
    letters: [
      {
        from: "noah",
        at: "18 09:14",
        text: `Hi Sami,

We are down to two. Yara has the stronger portfolio and has worked with a museum before. Milo asks the better questions, and Priya enjoyed working with him in the trial session.

I lean towards Yara, but only just. Do you want to meet both, or shall I decide?

Noah`,
      },
      {
        from: "me",
        at: "18 10:31",
        text: `Hi Noah,

You decide, you will work with this person every day. I would only like half an hour with whoever it is before we sign.

One thing to weigh: we have three museum pitches next year.

Best,
Sami`,
      },
    ],
    what: "Yara or Milo for the design role. You left the decision to Noah.",
    brief: {
      tldr: "Noah has two finalists for the design role, Yara and Milo, and leans towards Yara. You left the decision to him and asked for half an hour with the person before signing.",
    },
  },
  {
    id: "jun-feedback",
    account: 1,
    subject: "First sketches for the Small Histories covers",
    at: ["inbox"],
    category: "important",
    labels: ["Clients"],
    letters: [
      {
        from: "jun",
        at: "21 08:55",
        text: `Good morning Sami,

The first three sketches are in the shared folder: salt, thread and glass. Salt is the one I am happiest with. Glass is still too pretty.

Tell me what you think, and be direct. I have time until the middle of January.

Jun`,
      },
      {
        from: "me",
        at: "22 11:20",
        text: `Hi Jun,

Salt is wonderful, please do not touch it. Thread works too, but the needle pulls the eye away from the title. Could you try it without?

You are right about glass. What if it is broken?

Best,
Sami`,
      },
    ],
    what: "You liked salt, asked to lose the needle in thread, and suggested broken glass.",
    brief: {
      tldr: "Jun sent three cover sketches. You approved salt, asked for thread without the needle, and suggested broken glass for the third.",
    },
  },
  {
    id: "hanna-coffee",
    account: 1,
    subject: "Coffee in January?",
    at: ["inbox"],
    category: "personal",
    letters: [
      {
        from: "hanna",
        at: "19 14:06",
        text: `Hi Sami,

I left the agency at the end of November and I am enjoying the quiet more than I expected. From February I want to work on my own, mostly design reviews and teaching.

Would you have an hour in January? I would like to hear how your first year with your own studio was, the honest version.

Hanna`,
      },
      {
        from: "me",
        at: "20 10:45",
        text: `Hi Hanna,

Congratulations, that is a big step and a good one. The honest version needs cake.

How about the week of 11 January? You choose the day, I will come to your side of town.

Best,
Sami`,
      },
    ],
    what: "She works on her own from February. You offered the week of 11 January.",
    brief: {
      tldr: "Hanna is starting on her own in February and would like an hour of your time in January. You offered the week of 11 January and asked her to choose the day.",
    },
  },
  {
    id: "bike-sale",
    account: 2,
    subject: "Your bicycle advert",
    at: ["inbox"],
    category: "personal",
    signOff: "Sami",
    letters: [
      {
        from: "elif",
        at: "21 19:30",
        text: `Good evening,

Is the green touring bicycle still available? I am 1.74 m tall and would use it to ride to work, about eight kilometres each way.

Would you take CHF 380?

Kind regards,
Elif Aydin`,
      },
      {
        from: "me",
        at: "21 20:12",
        text: `Good evening Elif,

Yes, it is still here. The size fits you well, I am 1.76 m.

CHF 420 with the new tyres and the lock, and you can ride it first. I am at home on 29 December from two o'clock, if that suits you.

Sami`,
      },
    ],
    what: "Elif offered CHF 380 for the bicycle. You said 420 and suggested 29 December.",
    brief: {
      tldr: "Elif would like the green bicycle for CHF 380. You asked for 420 with new tyres and a lock, and offered a test ride on 29 December from 14:00.",
    },
  },
  {
    id: "team-yearend",
    account: 1,
    subject: "Last week of the year",
    at: ["archive"],
    category: "important",
    letters: [
      {
        from: "me",
        at: "21 09:00",
        to: ["tomas", "noah", "priya"],
        text: `Good morning all,

Three things for the last week:

The studio is closed from the 24th to 3 January. Please set your away notice before you leave.
Whatever is not finished by Wednesday noon waits until January. Nothing we do is an emergency.
There is a small envelope for each of you in the kitchen, behind the coffee.

Thank you for this year. I know how much of it was you.

Best,
Sami`,
      },
    ],
    what: "Your note to the team: closed from the 24th to 3 January.",
    brief: {
      tldr: "You told the team that the studio is closed from 24 December to 3 January, and that anything unfinished by Wednesday noon waits.",
    },
  },

  // ───────────── snoozed ─────────────
  {
    id: "aiko-offsite",
    account: 1,
    subject: "Would you speak at our team days in March?",
    at: ["snoozed"],
    until: "2027-01-06 09:00",
    category: "important",
    asks: true,
    labels: ["Clients"],
    letters: [
      {
        from: "aiko",
        at: "15 16:33",
        text: `Hi Sami,

One more thing, not urgent at all. Our whole product team meets in Ticino on 11 and 12 March, about forty people. Would you talk to us for half an hour about how you decide what to leave out?

Travel and hotel are on us, of course. If you tell me in January, that is early enough.

Aiko`,
      },
    ],
    what: "Invites you to speak for half an hour in Ticino in March. An answer in January is enough.",
    brief: {
      tldr: "Aiko invites you to speak for half an hour at Kumo's team days in Ticino on 11 and 12 March, about deciding what to leave out. She needs an answer in January.",
      points: ["About forty people. Kumo pays for travel and hotel."],
      asks: ["Say whether you will speak."],
      deadlines: [{ text: "Answer some time in January", due: "2027-01-31" }],
      replies: [
        {
          label: "Say yes",
          kind: "yes",
          say: `I would like that very much. Half an hour about leaving things out is a talk I will have to keep short.

{Is Thursday the 11th or Friday the 12th better for you? Both are free here.}

Please count me in.`,
        },
        {
          label: "Say no",
          kind: "no",
          say: `Thank you for thinking of me. I have to say no: we open the museum guide in April, and March will be full.

{Priya gives a very good talk on the same subject. Shall I ask her?}

I hope you all have two sunny days in Ticino.`,
        },
        {
          label: "Ask for details",
          kind: "other",
          say: `That sounds lovely. Before I promise it: would the talk be on the first or the second day, and is there time for questions afterwards?

{I would rather have twenty minutes to talk and ten to discuss.}

You will have my answer in the first week of January.`,
        },
      ],
    },
  },
  {
    id: "ski-weekend",
    account: 2,
    subject: "Hut booked: 30 and 31 January",
    at: ["snoozed"],
    until: "2027-01-04 09:00",
    category: "personal",
    signOff: "Sami",
    letters: [
      {
        from: "nils",
        at: "14 21:15",
        to: ["me"],
        cc: ["sofia", "kwame"],
        text: `Hello everybody,

It worked, we have the hut from Saturday 30 to Sunday 31 January. Six beds, one stove, no reception.

It is CHF 65 each. I paid the deposit, so please send me your share some time in January. Sofia brings the cheese, Kwame brings the cards. Sami, can you drive again?

Nils`,
      },
    ],
    asks: true,
    what: "The hut is booked for 30 and 31 January. Your share is CHF 65, and he asks if you can drive.",
    brief: {
      tldr: "Nils booked the hut for 30 and 31 January. Your share is CHF 65, some time in January, and he asks if you can drive again.",
      asks: ["Say whether you can drive.", "Send Nils CHF 65."],
      replies: [
        {
          label: "Yes, I will drive",
          kind: "yes",
          say: `Great, thank you for booking it. Yes, I will drive. There is room for four and the skis.

{You will have my 65 francs in the first week of January.}

I am looking forward to it.`,
        },
        {
          label: "Cannot drive",
          kind: "other",
          say: `Great, thank you for booking it. I am in, but I cannot drive this time, the car is with my sister that weekend. The train to the valley leaves every hour, shall we take that?

{You will have my 65 francs in the first week of January.}`,
        },
        {
          label: "Cannot come",
          kind: "no",
          say: `Thank you for organising it. I am sorry, I cannot come this time.

{I will still send you my 65 francs, so that nobody pays more because of me.}

Have a wonderful weekend, and take photos.`,
        },
      ],
    },
  },

  // ───────────── archived: work ─────────────
  {
    id: "aiko-q1-budget",
    account: 1,
    subject: "Estimate for the first quarter",
    at: ["archive"],
    category: "important",
    labels: ["Clients"],
    letters: [
      {
        from: "me",
        at: "16 11:05",
        files: ["estimate"],
        text: `Hi Aiko,

Here is our estimate for January to March: CHF 27,600 for 23 days. I added a second round of testing in February. It costs 7,200, and it is the part I would fight for.

If you need to cut, cut in March.

Best,
Sami`,
      },
      {
        from: "aiko",
        at: "16 14:48",
        text: `Hi Sami,

Thank you, this is easy to defend. I present it next week and will tell you as soon as I know.

Aiko`,
      },
    ],
    what: "Your estimate over CHF 27,600, before it was approved.",
    brief: {
      tldr: "You sent Aiko an estimate of CHF 27,600 for the first quarter, with a second round of testing in February. She presents it internally.",
    },
  },
  {
    id: "halden-invoice",
    account: 1,
    subject: "Invoice 2026-131 needs our order number",
    at: ["archive"],
    category: "important",
    labels: ["Clients", "Receipts"],
    letters: [
      {
        from: "daniel",
        at: "10 10:20",
        text: `Dear Sami,

We cannot process your invoice 2026-131 yet, because the order number is missing. It is HP-4482. Could you send it again with the number on it? Then it is part of this month's payments.

Kind regards,
Daniel Roth
Accounts, Halden Press`,
      },
      {
        from: "me",
        at: "10 11:02",
        files: ["invoice"],
        text: `Dear Daniel,

Of course, here it is with HP-4482 on it. The amount is unchanged.

Best,
Sami`,
      },
      {
        from: "daniel",
        at: "10 13:41",
        text: `Thank you, that was quick. It goes out on the 22nd.

Daniel`,
      },
    ],
    what: "You sent the invoice again with the order number. It was paid on the 22nd.",
    brief: {
      tldr: "Halden Press needed the order number HP-4482 on invoice 2026-131. You sent it again, and Daniel scheduled the payment for 22 December.",
    },
  },
  {
    id: "ines-nda",
    account: 1,
    subject: "Confidentiality agreement, signed",
    at: ["archive"],
    category: "important",
    labels: ["Contracts"],
    letters: [
      {
        from: "ines",
        at: "11 09:33",
        text: `Good morning Sami,

The confidentiality agreement is signed on our side as well, and your copy is in the post. We can now share the texts of the first two titles with you.

The draft of the main agreement follows next week.

Kind regards,
Ines`,
      },
      {
        from: "me",
        at: "11 09:50",
        text: `Good morning Ines,

Thank you. We are looking forward to reading them.

Best,
Sami`,
      },
    ],
    what: "Both sides signed. The main agreement followed later.",
    brief: {
      tldr: "The confidentiality agreement with Halden Press is signed by both sides, so they can share the texts of the first two titles.",
    },
  },
  {
    id: "museum-proposal",
    account: 1,
    subject: "Proposal for the museum guide",
    at: ["archive", "starred"],
    category: "important",
    labels: ["Clients"],
    letters: [
      {
        from: "me",
        at: "10 16:15",
        files: ["proposal"],
        text: `Dear Clara,

Here is our proposal for the guide, two pages and one number. If the board has questions, I am happy to join them for a quarter of an hour.

Best,
Sami`,
      },
      {
        from: "clara",
        at: "14 11:27",
        text: `Dear Sami,

The board said yes on Friday, unanimously, which has not happened since we bought the coffee machine.

Can you show us something small before Christmas? It would help me with the foundation.

With warm regards,
Clara`,
      },
      {
        from: "me",
        at: "14 12:03",
        text: `Dear Clara,

What good news, thank you. Yes: Noah can show you a first version of three rooms on Tuesday the 22nd, at your place.

Best,
Sami`,
      },
    ],
    what: "The board accepted the proposal, and you offered the demo on the 22nd.",
    brief: {
      tldr: "The museum's board accepted your proposal unanimously. You offered a demo of three rooms on 22 December.",
    },
  },
  {
    id: "tomas-copy",
    account: 1,
    subject: "The sentence on the payment page",
    at: ["archive"],
    category: "important",
    labels: ["Clients"],
    letters: [
      {
        from: "tomas",
        at: "16 09:41",
        text: `Sami, I cannot decide:

"Your card is charged when the host confirms."
"You only pay once the host confirms."

Tomas`,
      },
      {
        from: "me",
        at: "16 09:48",
        text: `The second. People want to know when they pay, not what happens to a card.

Sami`,
      },
      {
        from: "tomas",
        at: "16 09:50",
        text: `Taken. Thank you.`,
      },
    ],
    what: "You chose the sentence for the payment page.",
    brief: {
      tldr: "Tomas asked which of two sentences to use on Kumo's payment page. You chose the second: You only pay once the host confirms.",
    },
  },
  {
    id: "printer-cards",
    account: 1,
    subject: "Second proof of your business cards",
    at: ["archive"],
    category: "important",
    letters: [
      {
        from: "marta",
        at: "15 08:20",
        files: ["cards"],
        text: `Hello Sami,

Here is the second proof, with the smaller name and the wider margin. If you approve it today, the cards are ready on Friday.

Marta
Blockdruck`,
      },
      {
        from: "me",
        at: "15 08:52",
        text: `Hi Marta,

Much better, approved. Please make 200 for me and 100 each for Priya and Noah. I will collect them on Friday.

Best,
Sami`,
      },
    ],
    what: "You approved the proof and ordered 400 cards.",
    brief: {
      tldr: "You approved the second proof of the business cards and ordered 200 for yourself and 100 each for Priya and Noah.",
    },
  },
  {
    id: "ravi-intro",
    account: 1,
    subject: "Introducing Oskar",
    at: ["archive"],
    category: "important",
    letters: [
      {
        from: "ravi",
        at: "11 15:10",
        to: ["me", "oskar"],
        text: `Hi Sami, hi Oskar,

You two should know each other. Oskar runs the Form and Field conference in Copenhagen, and he is looking for people who can talk about design without slides full of arrows. Sami is one of them.

I will leave you to it.

Ravi`,
      },
      {
        from: "me",
        at: "11 16:22",
        to: ["oskar"],
        cc: ["ravi"],
        text: `Thank you, Ravi.

Hello Oskar, good to meet you. I was in the audience in 2024 and still quote the talk about bridges. Tell me what you have in mind.

Best,
Sami`,
      },
    ],
    what: "Ravi introduced you to Oskar, who runs a conference in Copenhagen.",
    brief: {
      tldr: "Ravi introduced you to Oskar Lind of the Form and Field conference in Copenhagen. You asked Oskar what he has in mind.",
    },
  },
  {
    id: "conference-talk",
    account: 1,
    subject: "A talk at Form and Field in April",
    at: ["archive"],
    category: "important",
    letters: [
      {
        from: "oskar",
        at: "14 10:05",
        text: `Hello Sami,

Then you know the room. This year's subject is maintenance: what happens to a design in year five. The conference is on 8 and 9 April, and I would love to have you on the first morning.

I need to know by the end of the week.

Oskar`,
      },
      {
        from: "me",
        at: "15 17:36",
        text: `Hi Oskar,

Maintenance is the best subject you could have chosen, which makes this harder: we open an exhibition guide on 9 April and I have to be there. I must say no for this year.

Please ask me again. Until then, Clara Weiss at the Museum of Paper could tell your audience what 160 years of maintenance look like.

Best,
Sami`,
      },
      {
        from: "oskar",
        at: "15 18:02",
        text: `That is the nicest no of the week, and a very good idea. I will write to her. Until next year.

Oskar`,
      },
    ],
    what: "You declined because of the opening on 9 April, and suggested Clara.",
    brief: {
      tldr: "Oskar invited you to speak in Copenhagen on 8 April. You declined because the museum guide opens on 9 April, and suggested Clara Weiss.",
      replies: [
        {
          label: "Offer help next year",
          kind: "yes",
          say: `I am glad it helps. Please put me on the list for next year, I would like to come.`,
        },
        {
          label: "Introduce Clara",
          kind: "other",
          say: `Shall I introduce you to Clara properly? She is at the museum again from 6 January and answers faster when she knows who is writing.`,
        },
        {
          label: "Short thanks",
          kind: "yes",
          say: `Thank you for understanding. I will be there next year.`,
        },
      ],
    },
  },
  {
    id: "accountant-vat",
    account: 1,
    subject: "MWST viertes Quartal: fehlende Belege",
    at: ["archive"],
    category: "important",
    labels: ["Receipts"],
    letters: [
      {
        from: "petra",
        at: "17 08:12",
        text: `Guten Morgen Herr Brandt

Für die Abrechnung des vierten Quartals fehlen mir noch zwei Belege: das Hosting vom Oktober und die Bahnfahrt nach Bern vom 14. Dezember. Können Sie mir beide bis Ende Januar schicken?

Freundliche Grüsse
Petra Lang`,
      },
      {
        from: "me",
        at: "17 09:20",
        text: `Guten Morgen Frau Lang

Beide Belege liegen jetzt im gemeinsamen Ordner. Falls noch etwas fehlt, melden Sie sich bitte.

Ich wünsche Ihnen schöne Festtage.

Freundliche Grüsse
Sami Brandt`,
      },
    ],
    what: "Two receipts for the VAT return were missing. You put both in the shared folder.",
    brief: {
      tldr: "Your accountant needed two receipts for the fourth-quarter VAT return. You put both in the shared folder.",
    },
  },
  {
    id: "workshop-notes",
    account: 1,
    subject: "Notes from the Brightwater workshop",
    at: ["archive"],
    category: "important",
    labels: ["Clients"],
    letters: [
      {
        from: "priya",
        at: "11 17:20",
        text: `Hi Sami,

The short version of today:

They want fewer pages and more farms.
Nobody could find the opening hours, including the person who maintains them.
Lena decides, Theo has to be asked about everything printed.

The long version is in the project folder, with photos of the wall.

Priya`,
      },
      {
        from: "me",
        at: "11 17:55",
        text: `Excellent, thank you. The second line goes on the first page of our plan.

Sami`,
      },
    ],
    what: "Fewer pages, more farms, and nobody can find the opening hours.",
    brief: {
      tldr: "Priya's notes from Brightwater: they want fewer pages and more farm portraits, nobody finds the opening hours, and Lena makes the decisions.",
    },
  },
  {
    id: "noah-laptop",
    account: 1,
    subject: "My laptop is back",
    at: ["archive"],
    category: "personal",
    letters: [
      {
        from: "noah",
        at: "12 12:18",
        text: `The laptop is repaired: new battery, new keyboard, CHF 240. I paid and put the receipt in the folder.

I am returning yours on Monday, cleaned.

Noah`,
      },
    ],
    what: "Repaired for CHF 240. The receipt is in the folder.",
    brief: {
      tldr: "Noah's laptop is repaired for CHF 240, and the receipt is in the folder. He returns yours on Monday.",
    },
  },
  {
    id: "priya-holiday",
    account: 1,
    subject: "Holiday in February",
    at: ["archive"],
    category: "important",
    letters: [
      {
        from: "priya",
        at: "15 10:10",
        text: `Hi Sami,

Could I take 15 to 26 February off? My cousin gets married in Kerala, and it is not a one-day event.

The test days at the museum should be in the first half of the month, so I would be there for them.

Priya`,
      },
      {
        from: "me",
        at: "15 10:24",
        text: `Hi Priya,

Yes, of course. Congratulations to your cousin, and please bring back stories.

Best,
Sami`,
      },
    ],
    what: "You approved 15 to 26 February.",
    brief: {
      tldr: "Priya asked for 15 to 26 February off for a wedding, after the museum's test days. You said yes.",
    },
  },

  // ───────────── archived: home ─────────────
  {
    id: "landlord-lease",
    account: 2,
    subject: "Your lease: two more years",
    at: ["archive", "starred"],
    category: "important",
    labels: ["Flat"],
    signOff: "Sami Brandt",
    letters: [
      {
        from: "albrecht",
        at: "14 09:00",
        files: ["lease"],
        text: `Dear Mr Brandt,

As we discussed on the phone, here is the extension of your lease until 31 March 2029. The rent does not change.

Please send one signed copy back by the end of January.

Kind regards,
Stefan Albrecht`,
      },
      {
        from: "me",
        at: "14 19:22",
        text: `Dear Mr Albrecht,

Thank you, I am glad to stay. The signed copy goes into the post this week.

Kind regards,
Sami Brandt`,
      },
    ],
    what: "Extended until March 2029 at the same rent. You sent the signed copy.",
    brief: {
      tldr: "The lease is extended until 31 March 2029 at the same rent. You said the signed copy would go into the post that week.",
    },
  },
  {
    id: "heating-check",
    account: 2,
    subject: "Heating inspection on 14 January",
    at: ["archive"],
    category: "important",
    labels: ["Flat"],
    signOff: "Sami Brandt",
    letters: [
      {
        from: "albrecht",
        at: "18 11:45",
        text: `Dear tenants,

On Thursday 14 January the heating is inspected in all flats, between 8:00 and 11:00. Somebody needs to be at home for about ten minutes.

If that is not possible, please leave a key with Mrs Huber on the second floor.

Kind regards,
Stefan Albrecht`,
      },
    ],
    what: "14 January between 8:00 and 11:00. Be at home, or leave a key with Mrs Huber.",
    brief: {
      tldr: "The heating is inspected on Thursday 14 January between 8:00 and 11:00. Be at home for ten minutes, or leave a key with Mrs Huber.",
      deadlines: [{ text: "Heating inspection, 8:00 to 11:00", due: "2027-01-14" }],
      replies: [
        { label: "At home", kind: "yes", say: `Thank you for the notice. I will be at home on 14 January.` },
        {
          label: "Leave a key",
          kind: "other",
          say: `Thank you for the notice. I will not be at home on 14 January, so I will leave a key with Mrs Huber the evening before.`,
        },
        {
          label: "Ask for another time",
          kind: "no",
          say: `Thank you for the notice. I am not at home that morning. Would the afternoon of the same day be possible for my flat?`,
        },
      ],
    },
  },
  {
    id: "mum-recipe",
    account: 2,
    subject: "The cinnamon stars",
    at: ["archive", "starred"],
    category: "personal",
    labels: ["Family"],
    greeting: "Hi Mum,",
    signOff: "Sami",
    letters: [
      {
        from: "ruth",
        at: "12 20:03",
        text: `Dear Sami,

You asked for the recipe, so here it is, the way your grandmother told it to me.

3 egg whites, 250 g icing sugar, 350 g ground almonds, 2 heaped teaspoons of cinnamon, a little lemon juice. Beat the egg whites until stiff, add the sugar, and put a small cup of it aside for the top. Mix the rest with the almonds and cinnamon. One hour in the cold. Roll it out on sugar, not on flour. This is the part everybody gets wrong.

Cut the stars, brush them with the white you saved, and bake them for five minutes at 250 degrees. They must stay soft.

Not for this Christmas though, because of Ben's father and the nuts. Make them for yourself.

Love,
Mum`,
      },
      {
        from: "me",
        at: "13 10:17",
        text: `Hi Mum,

Thank you. I have been rolling them on flour for ten years.

See you on the 25th.

Love,
Sami`,
      },
    ],
    what: "Grandma's recipe. Roll the dough on sugar, not on flour.",
    brief: {
      tldr: "Your mother sent the recipe for the cinnamon stars. The trick is to roll the dough on sugar and to bake for five minutes at 250 degrees.",
    },
  },
  {
    id: "mara-birthday",
    account: 2,
    subject: "Mum's birthday on Sunday",
    at: ["archive"],
    category: "personal",
    labels: ["Family"],
    greeting: "Hi Mara,",
    signOff: "Sami",
    letters: [
      {
        from: "mara",
        at: "16 21:40",
        text: `So, Mum turns 65 on the 27th and claims she wants nothing. I suggest we ignore that.

The pottery course in Winterthur has a place from February, ten evenings, CHF 420. Shall we split it?

Mara`,
      },
      {
        from: "me",
        at: "16 21:58",
        text: `Perfect idea. I am in for half. Please book it, and I will write the card.

Sami`,
      },
      {
        from: "mara",
        at: "17 08:11",
        text: `Booked. You owe me 210 and a nice card.

Mara`,
      },
    ],
    what: "The pottery course is booked. You owe Mara CHF 210, and you write the card.",
    brief: {
      tldr: "You and Mara are giving your mother a pottery course for her 65th birthday on 27 December. Mara booked it. You owe her CHF 210 and write the card.",
      asks: ["Send Mara CHF 210.", "Write the birthday card."],
      deadlines: [{ text: "Your mother's birthday", due: "2026-12-27" }],
      replies: [
        {
          label: "Confirm both",
          kind: "yes",
          say: `Thank you for booking it. The 210 francs are on their way today, and the card will be ready on Friday.`,
        },
        {
          label: "Pay on Friday",
          kind: "other",
          say: `Thank you for booking it. I will bring the 210 francs on Friday, together with the card. Will you wrap the voucher?`,
        },
        {
          label: "Ask to share the card",
          kind: "other",
          say: `Thank you for booking it. Shall we write the card together on Friday evening? You always find the better words.`,
        },
      ],
    },
  },
  {
    id: "kwame-keys",
    account: 2,
    subject: "Did I leave my keys at yours?",
    at: ["archive"],
    category: "personal",
    signOff: "Sami",
    letters: [
      {
        from: "me",
        at: "13 09:05",
        text: `Hi Kwame,

Thank you for dinner. Did I leave my keys at your place? Small ring, blue tag.

Sami`,
      },
      {
        from: "kwame",
        at: "13 09:31",
        text: `Under the sofa cushion, together with someone's glove. I am at the office until six if you want to come by.

Kwame`,
      },
      {
        from: "me",
        at: "13 09:33",
        text: `You are my hero. I will be there at five. The glove is Sofia's.

Sami`,
      },
    ],
    what: "Your keys were under the sofa cushion.",
    brief: {
      tldr: "Kwame found your keys under the sofa cushion, and you arranged to collect them at his office at five.",
    },
  },
  {
    id: "sofia-logo",
    account: 2,
    subject: "The sign for the bakery",
    at: ["archive"],
    category: "personal",
    signOff: "Sami",
    letters: [
      {
        from: "sofia",
        at: "12 15:12",
        text: `Ciao Sami,

You know about these things: my aunt's bakery needs a new sign, and the painter offers two versions. One has the name in big letters, one has a loaf and the name underneath, small.

She likes the loaf. What do I tell her?

Sofia`,
      },
      {
        from: "me",
        at: "12 16:40",
        text: `Hi Sofia,

The big letters. The bread is already in the window, and the window does it better.

If she loves the loaf, it can go on the bags.

Sami`,
      },
      {
        from: "sofia",
        at: "12 17:02",
        text: `The loaf goes on the bags! She is happy, I am a diplomat. Thank you.

Sofia`,
      },
    ],
    what: "Big letters for the sign, the loaf for the bags.",
    brief: {
      tldr: "Sofia's aunt was choosing a sign for her bakery. You advised the big letters, and the loaf goes on the bags.",
    },
  },
  {
    id: "neighbour-parcel",
    account: 2,
    subject: "Parcel for you",
    at: ["archive"],
    category: "personal",
    labels: ["Flat"],
    signOff: "Sami",
    letters: [
      {
        from: "vera",
        at: "17 16:55",
        text: `Dear Sami,

I took in a parcel for you. It is heavy and it smells of coffee. I am at home until eight.

Best wishes from the second floor,
Vera Huber`,
      },
      {
        from: "me",
        at: "17 17:30",
        text: `Dear Vera,

Thank you so much. I will be down at seven, and I will bring you some of what is inside.

Sami`,
      },
    ],
    what: "Your neighbour took in a parcel of coffee.",
    brief: {
      tldr: "Vera from the second floor took in a parcel for you, and you arranged to collect it at seven.",
    },
  },

  // ───────────── archived: travel, receipts, updates ─────────────
  {
    id: "flight-lisbon",
    account: 2,
    subject: "Booking confirmed: Zurich to Lisbon, 11 February",
    at: ["archive", "starred"],
    category: "receipts",
    labels: ["Travel"],
    letters: [
      {
        from: "airline",
        at: "13 21:04",
        files: ["itinerary"],
        text: `Your booking NW7K2Q is confirmed.

Out: Thursday 11 February 2027, 09:40, Zurich to Lisbon, NW 418
Back: Monday 15 February 2027, 17:20, Lisbon to Zurich, NW 421
1 traveller, 1 cabin bag

Total: CHF 268.40

Online check-in opens 30 hours before departure.`,
      },
    ],
    what: "11 to 15 February, booking NW7K2Q, CHF 268.40.",
    brief: {
      tldr: "Your flights to Lisbon are booked: out on 11 February at 09:40, back on 15 February at 17:20. CHF 268.40.",
    },
  },
  {
    id: "hotel-lisbon",
    account: 2,
    subject: "Your room at Hotel Miradouro",
    at: ["archive"],
    category: "receipts",
    labels: ["Travel"],
    letters: [
      {
        from: "hotel",
        at: "14 10:32",
        text: `Dear Sami Brandt,

We are happy to confirm your stay: 11 to 15 February 2027, four nights, a double room with a view of the river. EUR 118 per night, breakfast included, paid at the hotel.

You can cancel free of charge until 4 February.

Until soon,
Hotel Miradouro, Lisbon`,
      },
    ],
    what: "Four nights from 11 February at EUR 118. Free cancellation until 4 February.",
    brief: {
      tldr: "Your room in Lisbon is confirmed for 11 to 15 February at EUR 118 a night with breakfast. You can cancel free of charge until 4 February.",
      deadlines: [{ text: "Last day to cancel free of charge", due: "2027-02-04" }],
    },
  },
  {
    id: "rail-bern",
    account: 1,
    subject: "Your ticket: Zurich to Bern, 14 December",
    at: ["archive"],
    category: "receipts",
    labels: ["Travel", "Receipts"],
    letters: [
      {
        from: "rail",
        at: "13 18:20",
        text: `Thank you for your booking.

Zurich HB to Bern and back
Monday 14 December 2026, valid on any train that day
1 traveller, second class, half fare

Total paid: CHF 52.00
Card ending in 4417`,
      },
    ],
    what: "Return ticket to Bern on 14 December, CHF 52.00.",
    brief: { tldr: "A return ticket from Zurich to Bern for 14 December, CHF 52.00." },
  },
  {
    id: "books-order",
    account: 2,
    subject: "Your order at Paper Lantern Books",
    at: ["archive"],
    category: "receipts",
    letters: [
      {
        from: "bookshop",
        at: "18 13:14",
        text: `Thank you for your order.

The Tower Clock Keeper: CHF 32.00
Baking on the Second Day: CHF 39.00
A Child's Map of the Lake: CHF 24.50

Total with postage: CHF 101.50
We pack it by hand and send it on Monday.`,
      },
    ],
    what: "Three books, CHF 101.50.",
    brief: { tldr: "You ordered three books for CHF 101.50. The parcel was sent on Monday." },
  },
  {
    id: "parcel-shipped",
    account: 2,
    subject: "Your parcel is on its way",
    at: ["archive"],
    category: "updates",
    letters: [
      {
        from: "parcel",
        at: "21 18:02",
        text: `Paper Lantern Books sent you a parcel.

Expected: Wednesday 23 December
Delivery to: Kiosk Idaplatz

We write again when it is ready to collect.`,
      },
    ],
    what: "The books arrive on Wednesday 23 December.",
    brief: { tldr: "The parcel from Paper Lantern Books is expected at Kiosk Idaplatz on 23 December." },
  },
  {
    id: "insurance-2027",
    account: 2,
    subject: "Your household insurance for 2027",
    at: ["archive"],
    category: "updates",
    labels: ["Flat"],
    letters: [
      {
        from: "insurance",
        at: "11 07:30",
        files: ["policy"],
        text: `Dear Mr Brandt,

Your household insurance continues in 2027 without changes. The premium is CHF 312.00 and is due on 31 January. Your policy is attached.

You can change or cancel it until 31 December.

Limmat Insurance`,
      },
    ],
    what: "Continues unchanged for CHF 312, due on 31 January.",
    brief: {
      tldr: "Your household insurance continues in 2027 without changes. The premium of CHF 312 is due on 31 January, and you can cancel until 31 December.",
      deadlines: [
        { text: "Last day to change or cancel", due: "2026-12-31" },
        { text: "Premium due", due: "2027-01-31" },
      ],
    },
  },
  {
    id: "ledgerly-sent",
    account: 1,
    subject: "Invoice 2026-134 was sent to Kumo Travel",
    at: ["archive"],
    category: "notifications",
    letters: [
      {
        from: "ledgerly",
        at: "18 15:10",
        text: `Invoice 2026-134 was sent to Kumo Travel.

Amount: CHF 12,400.00
Due: 17 January 2027

You will hear from us when it is paid.`,
      },
    ],
    what: "CHF 12,400, due on 17 January.",
    brief: { tldr: "Invoice 2026-134 over CHF 12,400 was sent to Kumo Travel. It is due on 17 January." },
  },
  {
    id: "boardwalk-weekly",
    account: 1,
    subject: "Your week in Boardwalk",
    at: ["archive"],
    category: "notifications",
    letters: [
      {
        from: "boardwalk",
        at: "21 07:00",
        text: `Last week in your team: 14 files changed, 32 comments, 27 of them resolved.

Most active file: Museum guide.`,
      },
    ],
    what: "14 files changed and 27 of 32 comments resolved.",
    brief: { tldr: "Last week the team changed 14 files and resolved 27 of 32 comments." },
  },
  {
    id: "kickoff-invite",
    account: 1,
    subject: "Invitation: Brightwater kickoff, Tuesday 5 January",
    at: ["archive"],
    category: "calendar",
    labels: ["Clients"],
    letters: [
      {
        from: "calendar",
        at: "18 14:05",
        text: `Lena Fischer invites you to Brightwater kickoff.

When: Tuesday 5 January 2027, time to be confirmed
Where: Brightwater Cooperative, large room, Basel
Guests: Priya Nair, Theo Baumgartner

You accepted this invitation.`,
      },
    ],
    what: "Tuesday 5 January in Basel. The time was still open.",
    brief: {
      tldr: "Lena's calendar invitation for the kickoff in Basel on 5 January, which you accepted. The time was still open.",
    },
  },
  {
    id: "dentist-january",
    account: 2,
    subject: "Reminder: dentist on 12 January, 8:15",
    at: ["archive"],
    category: "calendar",
    letters: [
      {
        from: "calendar",
        at: "20 08:00",
        text: `Dr Steiner's practice sent you an appointment.

When: Tuesday 12 January 2027, 8:15
Where: Badenerstrasse, Zurich, first floor

You accepted this invitation. To move it, please call at least 24 hours before.`,
      },
    ],
    what: "Tuesday 12 January at 8:15.",
    brief: { tldr: "Your dentist appointment is on Tuesday 12 January at 8:15." },
  },

  // ───────────── archived: letters and offers ─────────────
  {
    id: "margins-40",
    account: 1,
    subject: "What a footnote is for",
    at: ["archive"],
    category: "newsletters",
    letters: [
      {
        from: "margins",
        at: "10 06:30",
        text: `Margins, issue 40

A footnote is a promise that you may keep reading. We looked at how eight news sites handle them on phones, where there is no foot of the page.

The best solution was also the oldest: a short note directly under the paragraph, in smaller type, for everybody to see. No tapping, no overlay, and nobody loses their place.

Issue 41 arrives in two weeks.`,
      },
    ],
    what: "Issue 40: how eight news sites handle footnotes on a phone.",
    brief: {
      tldr: "A comparison of footnotes on phones. The best solution was a short note directly under the paragraph.",
    },
  },
  {
    id: "daybreak-mon",
    account: 1,
    subject: "Monday: the shortest day, and what opens this week",
    at: ["archive"],
    category: "newsletters",
    letters: [
      {
        from: "daybreak",
        at: "21 06:00",
        text: `Good morning. It is Monday 21 December, the shortest day of the year: eight hours and 26 minutes of light.

Travel. The night train to Hamburg runs again from January, three times a week.

City. The ice rink at the harbour opens on Tuesday, free for children until noon.

One to read. Why bakers start at two in the morning, and the one who no longer does.`,
      },
    ],
    what: "The night train to Hamburg returns in January.",
    brief: {
      tldr: "The night train to Hamburg returns in January, and the ice rink at the harbour opens on Tuesday.",
    },
  },
  {
    id: "practice-26",
    account: 1,
    subject: "The meeting you can cancel",
    at: ["archive"],
    category: "newsletters",
    letters: [
      {
        from: "practice",
        at: "16 07:15",
        text: `Studio Practice, letter 26

We asked readers which weekly meeting they stopped having, and what happened. Forty wrote back.

The most common answer was the status meeting, replaced by three written lines on Friday. The most common regret was the lunch, which turned out to be the only meeting that worked.

Next letter: how studios charge for the first two weeks.`,
      },
    ],
    what: "Which weekly meetings forty studios stopped having.",
    brief: {
      tldr: "Forty studios on the meeting they cancelled. Most dropped the status meeting, and most missed the shared lunch.",
    },
  },
  {
    id: "onfoot-chocolate",
    account: 2,
    subject: "A walk with four chocolate shops",
    at: ["archive"],
    category: "newsletters",
    letters: [
      {
        from: "onfoot",
        at: "11 07:00",
        text: `Zurich on Foot

Four kilometres, four chocolate shops, and a church tower with a view in the middle, so that it counts as exercise.

Start at Bellevue, and do the shops in the order we give. The third one closes at five.`,
      },
    ],
    what: "Four kilometres past four chocolate shops.",
    brief: {
      tldr: "A four-kilometre walk from Bellevue past four chocolate shops. The third one closes at five.",
    },
  },
  {
    id: "ridgeline-sale",
    account: 2,
    subject: "Winter boots, 30 percent off until Sunday",
    at: ["archive"],
    category: "promotions",
    letters: [
      {
        from: "outdoor",
        at: "18 08:00",
        text: `Until Sunday, all winter boots are 30 percent off, in the shops and online.

Members get free resoling with every pair. You are a member.`,
      },
    ],
    what: "30 percent off winter boots, until 20 December.",
    brief: { tldr: "Winter boots were 30 percent off until Sunday 20 December." },
  },
  {
    id: "playhouse-spring",
    account: 2,
    subject: "The spring programme, two days early for you",
    at: ["archive"],
    category: "promotions",
    letters: [
      {
        from: "opera",
        at: "15 12:00",
        text: `The spring programme is here, and subscribers may book from today.

The Cherry Orchard from 5 February, a new play about the tunnel builders from 12 March, and The Tempest outdoors in May, weather permitting.

General sale starts on Thursday.`,
      },
    ],
    what: "Subscribers may book the spring programme from today.",
    brief: {
      tldr: "Subscribers can book the playhouse's spring programme before the general sale. It opens with The Cherry Orchard on 5 February.",
    },
  },

  // ───────────── drafts ─────────────
  {
    id: "draft-nils-car",
    account: 2,
    subject: "The car on 30 January",
    at: ["drafts"],
    category: "personal",
    letters: [
      {
        from: "me",
        at: "20 22:14",
        to: ["nils"],
        text: `Hi Nils,

About the car for the hut: I can drive, but I need to be back in Zurich by six on Sunday. Does that work for`,
      },
    ],
    what: "Not finished: you can drive, but need to be back by six.",
    brief: { tldr: "Your unfinished message to Nils about driving to the hut." },
  },
  {
    id: "draft-hello-poster",
    account: 1,
    subject: "Poster for the opening on 9 April",
    at: ["drafts"],
    category: "important",
    letters: [
      {
        from: "me",
        at: "22 16:40",
        to: ["jun"],
        text: `Hi Jun,

Would you like to draw the poster for the museum's opening on 9 April? One large sheet, two colours, and the paper is the best part: they make it themselves.

The budget is not fixed yet. I would suggest`,
      },
    ],
    what: "Not finished: asking Jun to draw the museum poster.",
    brief: { tldr: "Your unfinished message to Jun about a poster for the museum's opening on 9 April." },
  },

  // ───────────── spam and trash ─────────────
  {
    id: "spam-prize",
    account: 2,
    subject: "You have been selected: claim within 24 hours",
    at: ["spam"],
    unread: true,
    category: "promotions",
    letters: [
      {
        from: "prize",
        at: "22 03:12",
        text: `Dear winner,

Your address was selected for a voucher worth CHF 1,000. To receive it, confirm your details and pay the handling fee of CHF 4.95.

The offer expires in 24 hours.`,
      },
    ],
    what: "Promises a voucher and asks for a fee.",
    brief: {
      tldr: "A message that promises a voucher and asks for your details and a fee. It looks like fraud.",
    },
  },
  {
    id: "spam-rank",
    account: 1,
    subject: "Re: your website is losing visitors",
    at: ["spam"],
    unread: true,
    category: "promotions",
    letters: [
      {
        from: "seo",
        at: "21 23:51",
        text: `Hello,

I looked at your website and found 47 mistakes. We bring you to the first page in ten days, or you pay nothing.

When can we talk?`,
      },
    ],
    what: "Offers to bring your website to the first page.",
    brief: { tldr: "An unsolicited offer to improve your website's ranking." },
  },
  {
    id: "spam-account",
    account: 2,
    subject: "Unusual activity, your account will be closed",
    at: ["spam"],
    unread: true,
    category: "notifications",
    letters: [
      {
        from: "bank",
        at: "20 02:40",
        text: `We noticed unusual activity. Your account will be closed today unless you confirm your password on the page below.

This message was sent automatically.`,
      },
    ],
    what: "Asks for your password. Looks like fraud.",
    brief: {
      tldr: "A message that threatens to close an account and asks for your password. It looks like fraud.",
    },
  },
  {
    id: "trash-boots",
    account: 2,
    subject: "Last call: gloves and hats, two for one",
    at: ["trash"],
    category: "promotions",
    letters: [
      {
        from: "outdoor",
        at: "20 08:00",
        text: `Only today: buy one pair of gloves or one hat, and take a second one home for free.`,
      },
    ],
    what: "Two for one on gloves and hats, until 20 December.",
    brief: { tldr: "An offer on gloves and hats that ended on 20 December." },
  },
  {
    id: "trash-webinar",
    account: 1,
    subject: "Webinar tomorrow: grow faster in 2027",
    at: ["trash"],
    category: "promotions",
    letters: [
      {
        from: "seo",
        at: "14 09:15",
        text: `Join 2,000 founders tomorrow at 18:00 for a free webinar on growing faster next year. Seats are limited.`,
      },
    ],
    what: "A webinar on 15 December.",
    brief: { tldr: "An invitation to a webinar on 15 December." },
  },
];
