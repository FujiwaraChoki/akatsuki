import { describe, expect, it } from "vitest";
import { initialsOf, rowAvatar } from "../src/vm/avatar.ts";

const ME = new Set(["me@example.com", "alias@example.com"]);
const ana = { name: "Ana Lopez", email: "Ana@Example.com" };
const bob = { email: "bob@x.io" };

describe("initials", () => {
  it("takes the first and last word of a display name", () => {
    expect(initialsOf("Ana Lopez", "ana@x")).toBe("AL");
    expect(initialsOf("ana maria lopez", "ana@x")).toBe("AL");
    expect(initialsOf("  Ana  ", "ana@x")).toBe("A");
    expect(initialsOf('"Bob B"', "bob@x")).toBe("BB");
    expect(initialsOf("(Ana) 2nd Lopez", "ana@x")).toBe("AL");
    expect(initialsOf("Émile Zola", "e@x")).toBe("ÉZ");
  });

  it("falls back to the address's local part", () => {
    expect(initialsOf(undefined, "sam.example@x.com")).toBe("SE");
    expect(initialsOf("", "john_doe99@x.com")).toBe("JD");
    expect(initialsOf(null, "support@x.com")).toBe("S");
    expect(initialsOf("ana.lopez@x.com", "other@y")).toBe("AL");
    expect(initialsOf("1234", "jo@x")).toBe("J");
  });

  it("shows ? when there is no letter", () => {
    expect(initialsOf("123", "456@x")).toBe("?");
    expect(initialsOf(undefined, "")).toBe("?");
  });
});

describe("row avatar", () => {
  it("shows the last sender when it is someone else", () => {
    expect(rowAvatar([bob, ana], ana, ME, "me@example.com")).toEqual({
      name: "Ana Lopez",
      email: "Ana@Example.com",
      key: "ana@example.com",
    });
  });

  it("skips the user for the first other participant", () => {
    const me = { name: "Me", email: "Alias@example.com" };
    expect(rowAvatar([me, bob, ana], me, ME, "me@example.com").email).toBe("bob@x.io");
  });

  it("falls back to the user, keyed by the account address", () => {
    const me = { name: "Me Myself", email: "alias@example.com" };
    expect(rowAvatar([me], me, ME, "Me@Example.com")).toEqual({
      name: "Me Myself",
      email: "alias@example.com",
      key: "me@example.com",
    });
    expect(rowAvatar([], undefined, ME, "me@example.com")).toEqual({
      name: undefined,
      email: "me@example.com",
      key: "me@example.com",
    });
    expect(rowAvatar([], undefined, ME).key).toBe("");
  });
});
