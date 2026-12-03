// mail.home (D-140): Home over the inbox, with the user's own addresses and VIPs; the rules themselves are
// covered by packages/mail-model fixtures/home.json.
import { beforeEach, describe, expect, it } from "vitest";
import { api } from "../_generated/api";
import { asUser, connectGmail, entitledUser, makeTest, message, seedThread, setEnv } from "./setup.helpers";

const DAY = 1_760_000_000_000;

describe("mail.home", () => {
  beforeEach(() => setEnv());

  it("lists direct unread mail and VIPs, leaves out what the user answered, and counts the rest", async () => {
    const t = makeTest();
    await entitledUser(t, "u-home");
    const { accountId } = await connectGmail(t, "u-home", "me@gmail.com");
    const direct = await seedThread(t, accountId, "t-direct", [message({ date: DAY + 1000 })]);
    await seedThread(t, accountId, "t-answered", [
      message({ date: DAY + 2000 }),
      message({
        date: DAY + 3000,
        from: { email: "me@gmail.com" },
        to: [{ email: "ada@example.com" }],
        labelKeys: ["sys:inbox", "sys:sent"],
        isUnread: false,
        isOutbound: true,
      }),
    ]);
    const vip = await seedThread(t, accountId, "t-vip", [
      message({
        date: DAY + 4000,
        from: { name: "Board", email: "chair@board.example" },
        isUnread: false,
        labelKeys: ["sys:inbox"],
      }),
    ]);
    await seedThread(t, accountId, "t-news", [
      message({ date: DAY + 5000, from: { email: "news@letters.example" }, listId: "letters.example" }),
    ]);
    const user = asUser(t, "u-home");
    await user.mutation(api.senderPrefs.set, { sender: "@board.example", vip: true });

    const view = await user.query(api.mail.home, { dayStart: DAY });
    expect(view.items.map((i) => [i.thread._id, i.section, i.reason])).toEqual([
      [direct, "reply", "unanswered"],
      [vip, "important", "vip"],
    ]);
    expect(view.rest).toEqual({ other: 1 });
  });

  it("scopes to one account and refuses someone else's", async () => {
    const t = makeTest();
    await entitledUser(t, "u-a");
    await entitledUser(t, "u-b");
    const { accountId } = await connectGmail(t, "u-a");
    await seedThread(t, accountId, "t1", [message({ date: DAY + 1000 })]);
    expect((await asUser(t, "u-a").query(api.mail.home, { dayStart: DAY, accountId })).items).toHaveLength(1);
    await expect(asUser(t, "u-b").query(api.mail.home, { dayStart: DAY, accountId })).rejects.toThrow();
  });
});
