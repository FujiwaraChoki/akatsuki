// Wednesday 23 December 2026, before 09:12: five conversations that want an answer, four from people who only
// tell Sami something, six newsletters, two receipts and three notifications.
import type { Conversation } from "./dsl.ts";
import { MARGINS_HTML, ON_FOOT_HTML } from "./newsletters.ts";

export const TODAY: Conversation[] = [
  // ───────────── wants an answer ─────────────
  {
    id: "ravi-portfolio",
    account: 1,
    subject: "Leading the portfolio review in January",
    at: ["inbox"],
    unread: true,
    category: "important",
    asks: true,
    labels: ["Clients"],
    letters: [
      {
        from: "ravi",
        at: "23 07:05",
        text: `Hi Sami,

We are putting together the design review for our portfolio companies: ten teams, two days, 20 and 21 January, here at our office in Zurich. Each team gets forty minutes and leaves with three things to fix.

I would like you to lead it. You would run both days, and I would sit in and take the notes. We can pay CHF 6,400 for the two days, and you would have the ten decks a week before.

The programme goes to the printer tomorrow, so I need a yes or a no by noon on Thursday. If it is a no, that is completely fine, and I would be grateful for a name.

Best,
Ravi

Ravi Menon
Partner, Larkfield Capital`,
      },
    ],
    what: "Asks you to lead a two-day design review on 20 and 21 January, for CHF 6,400.",
    page: "{Ravi} would like you to lead Larkfield's design review on 20 and 21 January, and needs a yes or a no by noon tomorrow.",
    brief: {
      tldr: "Ravi asks you to lead a design review of ten portfolio companies on 20 and 21 January. He needs a yes or a no by noon on Thursday.",
      points: [
        "Ten teams over two days, forty minutes each, at Larkfield's office in Zurich.",
        "The fee is CHF 6,400, and you get the decks a week before.",
        "If you say no, he would like a name.",
      ],
      asks: ["Say yes or no to leading the review."],
      deadlines: [{ text: "Yes or no, before the programme is printed", due: "2026-12-24" }],
      replies: [
        {
          label: "Say yes",
          kind: "yes",
          say: `Yes, I would like to lead it. Both days work for me, and so does the fee.

{Forty minutes per team is good. If you can, put the two youngest companies first on Wednesday, they usually need the most time.}

Please send me the decks by 13 January, so that I can read all ten properly.`,
        },
        {
          label: "Say no, offer a name",
          kind: "no",
          say: `Thank you for asking me. I have to say no this time: we start a large project in January, and I could not give ten teams the attention they deserve.

{Hanna Keller would be very good at this. She has run reviews like it before, and I am happy to introduce you today.}

I would like to come by for the closing round on the second day, if there is a chair free.`,
        },
        {
          label: "Offer one day",
          kind: "other",
          say: `I would like to do this, but I can only manage one of the two days. Would it work if I lead Wednesday the 20th and Hanna Keller leads Thursday?

{She has run reviews like this before, and we would agree on the format together, so the teams get the same treatment.}

If you need one person for both days, then please take her and not me.`,
        },
      ],
    },
    write: {
      call: `I am interested, and I have two questions about the format that are quicker to talk through. Could we speak for ten minutes today? I am free at [time].

You will have my yes or no right after, well before noon tomorrow.`,
      time: `Thank you for asking me, I am interested. I need to check one date with a client first, and I will know this evening.

You will have a clear yes or no from me tonight, in good time for the printer.`,
      question: `This sounds good, and I am leaning towards yes. Before I say it: do the teams know each other's work already, and do you want written notes from me afterwards or only the conversation on the day?

I will give you my answer today, as soon as I have yours.`,
      after: `Yes, I would like to lead it, and both days work for me. I cannot start on the preparation until after <date>, though.

{If the decks reach me by 13 January, that leaves me a full week to read all ten properly.}

If the printer needs anything else from me by noon tomorrow, please tell me today.`,
      german: `Ja, ich übernehme die Leitung gern. Beide Tage passen mir, und das Honorar ist in Ordnung.

Kannst du mir die Unterlagen bis zum 13. Januar schicken? Dann kann ich alle zehn in Ruhe lesen.`,
    },
  },
  {
    id: "ines-contract",
    account: 1,
    subject: "Halden Press agreement, final version",
    at: ["inbox"],
    unread: true,
    category: "important",
    asks: true,
    labels: ["Contracts", "Clients"],
    letters: [
      {
        from: "me",
        at: "18 16:20",
        text: `Hi Ines,

Thank you for the quick turnaround. Everything in the second draft works for us, including the payment plan: a third at the start, a third with the first proofs, a third on completion.

If nothing else changes on your side, please send me the final version and I will sign it before the holidays.

Best,
Sami`,
      },
      {
        from: "ines",
        at: "23 07:38",
        quotes: true,
        files: ["agreement"],
        text: `Good morning Sami,

Here is the final version. Our legal team made one change, in clause 7.2: the rights to the designs now pass to Halden Press on delivery. In the last draft they passed on final payment.

They tell me it is our standard wording. Since the last third is only due on completion, I wanted to point it out rather than let you find it.

Is 7.2 all right with you as it stands? If yes, I will send it for signature today. We close at four and are back on 4 January.

Kind regards,
Ines

Ines Duarte
Contracts, Halden Press`,
      },
    ],
    what: "Clause 7.2 changed: the rights now pass on delivery, not on final payment. She asks if you agree.",
    page: "{Ines} sent the final Halden contract with one change you should look at: in clause 7.2 the rights now pass before the last payment.",
    brief: {
      tldr: "The final Halden Press agreement has one change. In clause 7.2 the rights to the designs now pass on delivery, before the last third is paid. Ines asks if you accept it.",
      points: [
        "The last draft said the rights pass on final payment.",
        "The last third of the fee is only due on completion.",
        "Halden Press closes at 16:00 today and is back on 4 January.",
      ],
      asks: ["Say whether clause 7.2 is acceptable as it stands."],
      deadlines: [{ text: "Answer before Halden Press closes at 16:00", due: "2026-12-23" }],
      replies: [
        {
          label: "Keep the old wording",
          kind: "no",
          say: `Thank you for pointing it out. I cannot agree to 7.2 as it stands: the rights should pass on final payment, as in the last draft.

{I am glad to give Halden Press a licence to use the designs from delivery until then, so that production does not have to wait.}

If legal can put the earlier sentence back, I will sign the same day. Everything else is fine.`,
        },
        {
          label: "Accept 7.2",
          kind: "yes",
          say: `Thank you for pointing it out. 7.2 is all right with me as it stands.

Please send the agreement for signature today, and I will sign it before you close.

{I hope you have a good break.}`,
        },
        {
          label: "Decide in January",
          kind: "other",
          say: `Thank you for pointing it out. I would like to have 7.2 read properly before I agree to it, and that will not happen before you close today.

{Could we leave the agreement open until you are back on 4 January? The project starts on the 11th, so we would not lose any time.}

You will have a clear answer from me in your first week back.`,
        },
      ],
    },
    write: {
      call: `Thank you for pointing it out. 7.2 is the one clause I would rather talk through than write about. Could we speak for ten minutes before you close at four? I am free at [time].`,
      question: `Thank you for pointing it out. One question before I decide: would legal accept a licence from delivery, with the rights passing on final payment? That would let production start and keep the last payment tied to the rights.`,
      time: `Thank you for pointing it out. I would like to have 7.2 read before I agree to it, and that will not happen before you close today. Could we leave the agreement open until you are back on 4 January?`,
      after: `Thank you for pointing it out. I can agree to the rights passing on delivery, but I would like to sign after <date> rather than today.

{The project starts on the 11th, so that still leaves us time.}

Could you send the agreement for signature then?`,
      german: `Vielen Dank für den Hinweis. Mit 7.2 bin ich so leider nicht einverstanden: Die Rechte sollten wie im letzten Entwurf erst mit der letzten Zahlung übergehen.

Wenn der frühere Satz wieder drinsteht, unterschreibe ich noch am selben Tag. Alles andere ist in Ordnung.`,
    },
  },
  {
    id: "lena-kickoff",
    account: 1,
    subject: "Kickoff on Tuesday 5 January: which time?",
    at: ["inbox"],
    unread: true,
    category: "important",
    asks: true,
    labels: ["Clients"],
    letters: [
      {
        from: "lena",
        at: "23 08:02",
        text: `Hello Sami,

We are looking forward to the kickoff on Tuesday 5 January. What time suits you? We have the large room here in Basel from ten until four, and people are flexible except for lunch between twelve and one.

We need about two hours. Theo from the printing side joins for the first half hour, so it helps if he knows by tomorrow.

Should I order lunch for you and Priya as well?

Warm regards,
Lena

Lena Fischer
Brightwater Cooperative`,
      },
    ],
    what: "Asks what time on Tuesday 5 January suits you for the kickoff in Basel, and about lunch.",
    page: "{Lena} needs a time for the kickoff in Basel on 5 January.",
    brief: {
      tldr: "Lena asks what time suits you for the kickoff in Basel on Tuesday 5 January. The room is free from 10:00 to 16:00, and she needs about two hours.",
      points: [
        "Lunch between 12:00 and 13:00 does not work for a meeting.",
        "Theo from printing joins for the first half hour.",
        "She asks whether to order lunch for you and Priya.",
      ],
      asks: ["Give a start time on 5 January.", "Say whether you and Priya want lunch."],
      deadlines: [{ text: "Theo needs to know the time", due: "2026-12-24" }],
      replies: [
        {
          label: "Give a time",
          kind: "yes",
          say: `[time] on Tuesday 5 January works well for Priya and me, and two hours should be enough.

{We will bring printed sketches, so a large table would help.}

Lunch for both of us would be lovely, thank you. Priya is vegetarian.`,
        },
        {
          label: "Let her choose",
          kind: "other",
          say: `We are in Basel all day on Tuesday 5 January, so please take the time that suits Theo best. Before or after lunch are both fine for us.

{We will bring printed sketches, so a large table would help.}

Yes please to lunch for Priya and me. Priya is vegetarian.`,
        },
        {
          label: "Ask for another day",
          kind: "no",
          say: `I am sorry, Tuesday 5 January has become difficult on our side. Would Thursday 7 January work for you instead, at any time?

{If the room is not free then, we would gladly host you here in Zurich.}

Please pass my apologies to Theo as well.`,
        },
      ],
    },
    write: {
      call: `Could we settle this quickly on the phone? I am free at [time] today, and then Theo knows by tomorrow.`,
      after: `We are looking forward to it too, but it has to be after <date> on our side. Which day that week is the large room free?

{If it is taken, we would gladly host you here in Zurich.}

Please pass my apologies to Theo as well.`,
      german: `Dienstag, der 5. Januar, passt uns sehr gut. Um [time] wäre ideal, und zwei Stunden reichen bestimmt.

Ein Mittagessen für Priya und mich wäre schön, danke. Priya isst vegetarisch.`,
    },
  },
  {
    id: "tomas-launch",
    account: 1,
    subject: "Kumo launch: 11 or 18 January",
    at: ["inbox"],
    unread: true,
    category: "important",
    asks: true,
    labels: ["Clients"],
    letters: [
      {
        from: "aiko",
        at: "21 10:12",
        to: ["me", "tomas"],
        text: `Hi both,

The booking flow passed our last test round on Friday. From our side the app can launch on 11 January as planned.

One open point: the translations. Where do we stand?

Aiko`,
      },
      {
        from: "tomas",
        at: "21 11:47",
        to: ["aiko", "me"],
        text: `Hi Aiko,

German and English are finished and checked in the app. French and Italian are translated, but nobody has read them in context yet. The Italian buttons in the payment step run over two lines.

I can have both ready by 15 January, not by the 11th.

Tomas`,
      },
      {
        from: "aiko",
        at: "21 15:30",
        to: ["tomas", "me"],
        text: `Thank you, that is clear.

About a third of our bookings come from French and Italian speakers. If we launch in two languages, they see English for a week. If we wait a week, we miss the first days of the January booking peak.

Aiko`,
      },
      {
        from: "me",
        at: "22 09:05",
        to: ["aiko", "tomas"],
        text: `Good points from both of you. Aiko, do you know how many of the French and Italian speakers already book in English today?

Best,
Sami`,
      },
      {
        from: "aiko",
        at: "22 17:58",
        to: ["me", "tomas"],
        text: `I looked it up. Roughly half of them book in English already. The other half would probably wait or call us, and our phones are staffed.

So both dates are possible for us. The press note is written for either.

Aiko`,
      },
      {
        from: "tomas",
        at: "23 08:21",
        quotes: true,
        to: ["me"],
        cc: ["aiko"],
        text: `Morning Sami,

So it comes down to this: launch on the 11th in two languages and add the other two on the 18th, or launch everything on the 18th.

I can work with either, but the store submission needs a date, and I would like to send it before I leave at noon. Which one do we take?

Tomas`,
      },
    ],
    what: "Needs a launch date before noon: 11 January in two languages, or 18 January in four.",
    page: "{Tomas} is waiting for a launch date for Kumo before he leaves at noon: the 11th in two languages, or the 18th in four.",
    greeting: "Hi both,",
    brief: {
      tldr: "The Kumo app is ready, but French and Italian need until 15 January. Tomas asks you to choose: launch on the 11th in two languages, or on the 18th in all four.",
      points: [
        "German and English are finished and checked.",
        "A third of the bookings come from French and Italian speakers. About half of them already book in English.",
        "Waiting until the 18th misses the first days of the January booking peak.",
        "Aiko can work with both dates.",
      ],
      asks: ["Choose 11 or 18 January."],
      deadlines: [{ text: "Tomas submits to the store before he leaves at noon", due: "2026-12-23" }],
      replies: [
        {
          label: "Launch on the 11th",
          kind: "yes",
          say: `Let us launch on 11 January in German and English, and add French and Italian on the 18th.

{Half of those customers book in English already, and we do not miss the start of the booking peak. Aiko, could the phone team know about the week in between?}

Tomas, please submit with the 11th. Thank you both for laying it out so clearly.`,
        },
        {
          label: "Wait for the 18th",
          kind: "other",
          say: `Let us wait and launch on 18 January in all four languages.

{A third of the bookings is too many people to greet in the wrong language, and one week of the peak is a fair price. Aiko, is the press note fine with that date?}

Tomas, please submit with the 18th. Thank you both for laying it out so clearly.`,
        },
        {
          label: "Ask for French first",
          kind: "no",
          say: `Before we choose, one question for Tomas: could French alone be ready by the 11th, if we leave Italian for the 18th?

{French has no layout problem, as far as I can see, and it would cover the larger group.}

If that is not realistic, I will decide between the two dates before you leave at noon.`,
        },
      ],
    },
    write: {
      call: `Let us decide this together in ten minutes rather than by mail. Could you both join a call at [time]? Tomas can then submit before he leaves at noon.`,
      time: `I would like one more hour with this. You will have a date from me before eleven, so that Tomas can submit before he leaves.`,
      after: `Let us take 18 January and launch in all four languages. Tomas, please submit with that date.`,
      german: `Wir starten am 11. Januar auf Deutsch und Englisch, Französisch und Italienisch kommen am 18. dazu.

Tomas, reich die App bitte mit dem 11. ein. Danke euch beiden, dass ihr das so klar aufgeschrieben habt.`,
    },
  },
  {
    id: "mara-christmas",
    account: 2,
    subject: "Friday, Grandma and dessert",
    at: ["inbox"],
    unread: true,
    category: "personal",
    asks: true,
    labels: ["Family"],
    greeting: "Hi Mara,",
    signOff: "Sami",
    letters: [
      {
        from: "mara",
        at: "23 08:49",
        text: `Hey you,

Almost there. Two things for Friday:

Could you pick up Grandma on your way? She does not want to take the train alone with her hip, and she will be ready from ten. Lunch is at half past twelve, so there is no rush.

And would you bring a dessert? We are eight now, because Ben's parents are coming too. No nuts please, his father is allergic.

Mum asks every day whether you are really staying until Sunday. I told her yes. Please do not make me a liar.

Big hug
Mara`,
      },
    ],
    what: "Asks you to pick up Grandma on Friday from ten, and to bring a dessert for eight without nuts.",
    page: "Your sister {Mara} asks if you can pick up Grandma on Friday and bring a dessert for eight, without nuts.",
    brief: {
      tldr: "Mara asks you to pick up Grandma on Friday, any time from ten, and to bring a dessert for eight people without nuts. Lunch is at 12:30.",
      points: [
        "Grandma does not want to take the train alone.",
        "Ben's father has a nut allergy.",
        "Your mother hopes you are staying until Sunday.",
      ],
      asks: ["Pick up Grandma on Friday from ten.", "Bring a dessert for eight, without nuts."],
      deadlines: [{ text: "Lunch at 12:30 on Friday", due: "2026-12-25" }],
      replies: [
        {
          label: "Yes to both",
          kind: "yes",
          say: `Of course, I will pick up Grandma. {Tell her I will be there at half past ten, so she has time for her coffee.}

I will make the lemon tart from last year, and I promise there is not a single nut near it.

{And yes, I am staying until Sunday. You are not a liar.}`,
        },
        {
          label: "Grandma yes, dessert no",
          kind: "other",
          say: `I will pick up Grandma, no question. Tell her half past ten.

{Dessert is harder this year, the shops close early tomorrow and I have no time to bake. Could you or Mum take it over? I will bring the wine and the cheese instead.}

And yes, I am staying until Sunday.`,
        },
        {
          label: "Not on Friday morning",
          kind: "no",
          say: `I am sorry, I cannot manage Grandma on Friday morning. Could Ben fetch her while the food is in the oven? I will drive her home on Sunday, whenever she likes.

Dessert is on me: lemon tart, no nuts, enough for eight.

{And yes, I am staying until Sunday. You can tell Mum.}`,
        },
      ],
    },
    write: {
      call: `Shall we talk quickly instead of writing? I can ring you at [time] tonight, once the kitchen is quiet.`,
      time: `Let me look at tomorrow first, and I will tell you tonight whether I can fetch Grandma. Dessert is a yes either way: lemon tart, no nuts.`,
      question: `One question before I promise anything: does Grandma need her walking frame? If so, I will borrow a bigger car from Nils.`,
      after: `I would love to, but I can only leave after <date>. Could Ben fetch Grandma instead, while the food is in the oven?

Dessert is a yes either way: lemon tart, no nuts, enough for eight.`,
      german: `Klar, ich hole Grandma ab. Sag ihr bitte halb elf, dann hat sie noch Zeit für ihren Kaffee.

Ich bringe die Zitronentarte vom letzten Jahr mit, ganz ohne Nüsse. Und ja, ich bleibe bis Sonntag.`,
    },
  },

  // ───────────── good to know ─────────────
  {
    id: "noah-demo",
    account: 1,
    subject: "Demo went well",
    at: ["inbox"],
    unread: true,
    category: "personal",
    letters: [
      {
        from: "noah",
        at: "23 08:34",
        text: `Morning,

Writing from a very full train, so only the short version: the demo at the museum went well yesterday. Clara's director clicked through the whole exhibition guide on his own and only got stuck once, at the audio button. I have already moved it.

Nothing for you to do. I am offline from this afternoon and back on 4 January.

Have a good Christmas,
Noah`,
      },
    ],
    what: "The museum demo went well. He is away from this afternoon until 4 January.",
    page: "{Noah} says the demo at the museum went well, and that he is away until 4 January.",
    brief: {
      tldr: "The demo at the museum went well. The director only got stuck at the audio button, and Noah has already moved it.",
      points: ["Noah is away from this afternoon and back on 4 January."],
      replies: [
        {
          label: "Say well done",
          kind: "yes",
          say: `That is very good news, well done. Moving the audio button was the right call.

{Now put the laptop away and enjoy the train.}

Have a good Christmas, see you on the 4th.`,
        },
        {
          label: "Ask for the notes",
          kind: "other",
          say: `Wonderful, thank you for doing this right before the break.

{When you are back, could you put the director's comments in the project folder? Clara and I speak on the 6th.}

Have a good Christmas.`,
        },
        {
          label: "Short thanks",
          kind: "yes",
          say: `Great work, thank you. Enjoy the break, see you on 4 January.`,
        },
      ],
    },
    write: {
      german: `Das sind sehr gute Neuigkeiten, gut gemacht. Den Audioknopf zu verschieben war genau richtig.

Jetzt klapp den Laptop zu und geniess die Zugfahrt. Schöne Weihnachten, wir sehen uns am 4.`,
    },
  },
  {
    id: "aiko-budget",
    account: 1,
    subject: "Budget for the first quarter is approved",
    at: ["inbox"],
    unread: true,
    category: "personal",
    labels: ["Clients"],
    letters: [
      {
        from: "aiko",
        at: "23 08:12",
        text: `Hi Sami,

Good news before the break: the budget for the first quarter was approved this morning, in full. That includes the extra round of testing you suggested.

You do not need to do anything. The purchase order comes from finance in the first week of January.

Thank you for the clear numbers, they made this easy.

Aiko`,
      },
    ],
    what: "Kumo approved the full budget for the first quarter. The order follows in January.",
    page: "{Aiko} has the full budget for the first quarter, including the extra round of testing.",
    brief: {
      tldr: "Kumo approved the first-quarter budget in full, including the extra round of testing.",
      points: ["The purchase order comes from finance in the first week of January."],
      replies: [
        {
          label: "Say thank you",
          kind: "yes",
          say: `That is a lovely way to end the year, thank you for carrying it through.

{We will plan the extra round of testing for the first week of February and send you dates in January.}

Enjoy the holidays.`,
        },
        {
          label: "Propose a start",
          kind: "other",
          say: `Wonderful, thank you. Shall we use the first call in January to fix the dates for the testing round?

{Any morning from the 6th works for me.}

Enjoy the holidays.`,
        },
        {
          label: "Short thanks",
          kind: "yes",
          say: `Great news, thank you for letting me know straight away. Enjoy the holidays.`,
        },
      ],
    },
    write: {
      german: `Das ist ein schöner Abschluss für dieses Jahr, danke für deinen Einsatz.

Wir planen die zusätzliche Testrunde für die erste Februarwoche und schicken dir im Januar Termine. Schöne Feiertage.`,
    },
  },
  {
    id: "kwame-lunch",
    account: 2,
    subject: "Table at 12:30",
    at: ["inbox"],
    unread: true,
    category: "personal",
    signOff: "Sami",
    letters: [
      {
        from: "me",
        at: "22 18:40",
        text: `Hi Kwame,

Lunch tomorrow would be good, I am in the city until three. You choose the place.

Sami`,
      },
      {
        from: "kwame",
        at: "23 08:57",
        text: `Booked: 12:30 at the little Ethiopian place behind the station, table by the window, under my name.

They only take cash, so I have you covered if you forget. See you there.

Kwame`,
      },
    ],
    what: "Lunch today is booked: 12:30 at the Ethiopian place behind the station. Cash only.",
    page: "{Kwame} booked your lunch today, 12:30 at the Ethiopian place behind the station.",
    brief: {
      tldr: "Lunch with Kwame is booked for 12:30 today at the Ethiopian place behind the station. They only take cash.",
      points: ["The table is under his name."],
      replies: [
        {
          label: "See you there",
          kind: "yes",
          say: `Perfect, see you at 12:30. I will bring cash, so you are safe.`,
        },
        {
          label: "A little later",
          kind: "other",
          say: `Perfect, thank you. I may be ten minutes late, my last call ends at 12:15. Please order bread.`,
        },
        {
          label: "Cancel",
          kind: "no",
          say: `I am really sorry, today has just filled up and I cannot make it. Could we do the first week of January instead? Lunch is on me.`,
        },
      ],
    },
    write: {
      german: `Perfekt, wir sehen uns um 12:30. Ich bringe Bargeld mit, du bist also auf der sicheren Seite.`,
    },
  },
  {
    id: "sofia-photos",
    account: 2,
    subject: "Photos from Saturday",
    at: ["inbox"],
    unread: true,
    category: "personal",
    signOff: "Sami",
    letters: [
      {
        from: "sofia",
        at: "23 07:51",
        files: ["party", "ridge"],
        text: `Ciao Sami,

Two photos from the weekend. The first is the party just before the cake came out, the second is the view from the hut on Sunday morning, which you missed because you were asleep.

The rest are on my camera, I will bring them in January.

Buon Natale to all of you
Sofia`,
      },
    ],
    what: "Two photos from the weekend: the party, and the view from the hut.",
    page: "{Sofia} sent two photos from the weekend.",
    brief: {
      tldr: "Sofia sent two photos from the weekend: the party on Saturday, and the view from the hut on Sunday morning.",
      points: ["She brings the rest in January."],
      replies: [
        {
          label: "Say thank you",
          kind: "yes",
          say: `These are beautiful, thank you. I regret nothing about sleeping in, but that view makes it close.

{Bring the camera in January, and I will cook.}

Buon Natale to you and your family.`,
        },
        {
          label: "Ask to share them",
          kind: "other",
          say: `These are beautiful, thank you. May I send the one from the party to my mother? She has been asking for a photo since Sunday.

Buon Natale to you all.`,
        },
        {
          label: "Short thanks",
          kind: "yes",
          say: `Lovely photos, thank you. Buon Natale, and see you in January.`,
        },
      ],
    },
    write: {
      german: `Die Fotos sind wunderschön, danke. Ich bereue es nicht, ausgeschlafen zu haben, aber bei dieser Aussicht wird es knapp.

Bring im Januar die Kamera mit, ich koche. Buon Natale dir und deiner Familie.`,
    },
  },

  // ───────────── newsletters ─────────────
  {
    id: "margins-41",
    account: 1,
    subject: "The case for a slower homepage",
    at: ["inbox"],
    unread: true,
    category: "newsletters",
    letters: [{ from: "margins", at: "23 06:30", html: MARGINS_HTML }],
    what: "Issue 41: why three publishers took the carousel off their homepage, and what happened.",
    brief: {
      tldr: "Three publishers replaced a busy homepage with one story a day. Visits fell slightly, and reading time rose by about a third.",
      points: [
        "One of the three went back to its old front page.",
        "Editors said the hardest part was choosing.",
      ],
    },
  },
  {
    id: "onfoot-december",
    account: 2,
    subject: "Five walks for the quiet week",
    at: ["inbox"],
    unread: true,
    category: "newsletters",
    letters: [{ from: "onfoot", at: "23 07:00", html: ON_FOOT_HTML }],
    what: "Five easy walks between Christmas and New Year, all reachable by tram.",
    brief: {
      tldr: "Five easy winter walks around Zurich for the days between Christmas and New Year, all reachable by tram.",
      points: ["The lake path from Tiefenbrunnen is the shortest, at fifty minutes."],
    },
  },
  {
    id: "typereport-12",
    account: 1,
    subject: "Three typefaces for long reading",
    at: ["inbox"],
    unread: true,
    category: "newsletters",
    letters: [
      {
        from: "typereport",
        at: "23 05:45",
        text: `The Type Report, December

We set the same 4,000 words in three new text faces and asked twelve people to read them on paper and on a phone.

Alder is the most comfortable at small sizes. Its lowercase is large, so 9 point looks like 10. Give it more line spacing than you expect.

Castell Text is the quiet one. Nobody noticed it, which in a book is a compliment. The italic is worth the licence on its own.

Rue Neuve looks wonderful in headlines and tires the eye after two pages. Keep it for titles.

The full table with sizes, spacing and paper is in the archive. The next report, in January, is about numerals.`,
      },
    ],
    what: "Three new text typefaces, tested by twelve readers on paper and on a phone.",
    brief: {
      tldr: "A reading test of three text typefaces. Alder works best at small sizes, Castell Text disappears in a good way, and Rue Neuve is better kept for titles.",
    },
  },
  {
    id: "daybreak-wed",
    account: 1,
    subject: "Wednesday: snow on the passes, trains as planned",
    at: ["inbox"],
    unread: true,
    category: "newsletters",
    letters: [
      {
        from: "daybreak",
        at: "23 06:00",
        text: `Good morning. It is Wednesday 23 December. Here is what matters in three minutes.

Travel. Snow above 900 metres until noon. The passes are open with winter tyres. The railways are running 140 extra trains until Sunday and expect the fullest day tomorrow.

Money. The central bank left its rate unchanged. Most banks expect no move before the summer.

City. The Christmas market at the opera house closes tonight at nine. The libraries are closed from tomorrow until 3 January.

One to read. A long portrait of the woman who has repaired the city's tower clocks for thirty years.

We are back on 4 January. Thank you for reading this year.`,
      },
    ],
    what: "Snow above 900 metres until noon, extra trains until Sunday, and a last issue before the break.",
    brief: {
      tldr: "Snow above 900 metres until noon and 140 extra trains until Sunday. The briefing pauses until 4 January.",
    },
  },
  {
    id: "practice-pricing",
    account: 1,
    subject: "How four studios price the first two weeks",
    at: ["inbox"],
    unread: true,
    category: "newsletters",
    letters: [
      {
        from: "practice",
        at: "23 07:15",
        text: `Studio Practice, letter 27

The first two weeks of a project are the ones nobody knows how to charge for. We asked four small studios how they do it.

One charges a fixed price and keeps it when the client leaves afterwards. One includes the weeks in the project and regrets it about once a year. One charges by the day with a cap. The last sells the two weeks as a product of its own, with a written report, and a third of its clients never buy anything else.

What they agree on: put a price on it, write down what the client gets, and never call it a workshop.

Next letter: how to end a project well.`,
      },
    ],
    what: "Four small studios explain how they charge for the first two weeks of a project.",
    brief: {
      tldr: "Four studios describe how they charge for the start of a project. All of them put a price on it and write down what the client receives.",
    },
  },
  {
    id: "kitchen-eve",
    account: 2,
    subject: "A Christmas Eve menu you make today",
    at: ["inbox"],
    unread: true,
    category: "newsletters",
    letters: [
      {
        from: "kitchen",
        at: "23 05:30",
        text: `Field Kitchen

Tomorrow evening should not be spent at the stove, so this menu is made today and only warmed tomorrow.

To start: beetroot, roasted whole today, sliced tomorrow, with horseradish cream.

Then: beef cheeks in red wine. Three hours this afternoon, one hour tomorrow. They are better on the second day.

And: a lemon tart. Bake it tonight, keep it out of the fridge, dust it with sugar at the table.

Shopping list and timings are below. If you only do one thing, do the tart.`,
      },
    ],
    what: "A menu for tomorrow evening that is cooked today: beetroot, beef cheeks and a lemon tart.",
    brief: {
      tldr: "A Christmas Eve menu that is prepared today and only warmed tomorrow: beetroot, beef cheeks in red wine, and a lemon tart.",
    },
  },

  // ───────────── receipts ─────────────
  {
    id: "rail-basel",
    account: 1,
    subject: "Your tickets: Zurich to Basel, 5 January",
    at: ["inbox"],
    unread: true,
    category: "receipts",
    labels: ["Travel", "Receipts"],
    letters: [
      {
        from: "rail",
        at: "23 08:05",
        files: ["ticket"],
        text: `Thank you for your booking.

Zurich HB to Basel SBB and back
Tuesday 5 January 2027, valid on any train that day
2 travellers, second class, half fare

Total paid: CHF 71.20
Card ending in 4417

Your tickets are attached. You do not need to print them.`,
      },
    ],
    what: "Two return tickets to Basel on 5 January, CHF 71.20.",
    brief: {
      tldr: "Two return tickets from Zurich to Basel on 5 January, valid on any train that day. CHF 71.20.",
    },
  },
  {
    id: "harbour-december",
    account: 1,
    subject: "Receipt for December, CHF 48.00",
    at: ["inbox"],
    unread: true,
    category: "receipts",
    labels: ["Receipts"],
    letters: [
      {
        from: "harbour",
        at: "23 04:10",
        text: `Receipt HC-20931

Northlight Studio
Standard plan, 1 to 31 December 2026: CHF 48.00
Paid by card ending in 4417

You do not need to do anything. The next payment is on 23 January 2027.`,
      },
    ],
    what: "Hosting for December, CHF 48.00, paid by card.",
    brief: { tldr: "Hosting for December was paid by card: CHF 48.00. The next payment is on 23 January." },
  },

  // ───────────── notifications ─────────────
  {
    id: "boardwalk-comments",
    account: 1,
    subject: "Noah left 3 comments on Museum guide",
    at: ["inbox"],
    unread: true,
    category: "notifications",
    letters: [
      {
        from: "boardwalk",
        at: "23 08:36",
        text: `Noah Becker left 3 comments on Museum guide.

"Moved the audio button above the caption."
"Director liked the large room numbers. Keep."
"Check contrast on the night map in January."

You receive this because you own the file.`,
      },
    ],
    what: "Noah commented on the museum guide after yesterday's demo.",
    brief: {
      tldr: "Noah left three comments on the museum guide. One is for January: check the contrast of the night map.",
    },
  },
  {
    id: "ledgerly-halden",
    account: 1,
    subject: "Invoice 2026-131 was paid",
    at: ["inbox"],
    unread: true,
    category: "notifications",
    letters: [
      {
        from: "ledgerly",
        at: "23 07:20",
        text: `Halden Press paid invoice 2026-131.

Amount: CHF 8,150.00
Received: 22 December 2026

The invoice is now closed. There are 2 open invoices, none of them overdue.`,
      },
    ],
    what: "Halden Press paid CHF 8,150. Nothing is overdue.",
    brief: {
      tldr: "Halden Press paid invoice 2026-131, CHF 8,150. Two invoices are open and none is overdue.",
    },
  },
  {
    id: "parcel-pickup",
    account: 2,
    subject: "Your parcel is ready to collect",
    at: ["inbox"],
    unread: true,
    category: "notifications",
    letters: [
      {
        from: "parcel",
        at: "23 08:15",
        text: `Your parcel from Paper Lantern Books is ready.

Pick-up point: Kiosk Idaplatz, open today until 20:00 and tomorrow until 16:00
Code: 7 3 1 8

We keep it for seven days.`,
      },
    ],
    what: "Books ready to collect at Kiosk Idaplatz, until 20:00 today or 16:00 tomorrow.",
    brief: {
      tldr: "Your parcel from Paper Lantern Books is at Kiosk Idaplatz, open until 20:00 today and 16:00 tomorrow.",
    },
  },
];
