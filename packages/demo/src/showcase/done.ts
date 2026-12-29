// When Sami answered each of the five on the finished morning (`demo=done`), and what he said.
import type { Conversation } from "./dsl.ts";
import { compose, greetingFor, say, signOffFor } from "./letter.ts";

export const DONE_REPLIES: Readonly<Record<string, string>> = {
  "mara-christmas": "23 08:58",
  "tomas-launch": "23 09:00",
  "lena-kickoff": "23 09:03",
  "ines-contract": "23 09:06",
  "ravi-portfolio": "23 09:09",
};

export function firstReply(c: Conversation): string {
  const body = say(c.brief.replies![0].say).replace("[time]", "10:30");
  return compose({
    greeting: greetingFor(c),
    paragraphs: body.split("\n\n"),
    close: signOffFor(c, "Sami Brandt"),
  });
}
