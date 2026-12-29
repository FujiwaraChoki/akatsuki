import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { useReply, useStore } from "../src/react.ts";
import { createReplyStore } from "../src/reply.ts";
import { createStore } from "../src/store.ts";

it("the hooks read the stores", () => {
  const count = createStore(1);
  const replies = createReplyStore();
  replies.edit("t", "Hello");
  const View = () => `${useStore(count)} ${useReply(replies, "t").text} ${useReply(replies, "none").status}`;
  expect(renderToString(createElement(View))).toBe("1 Hello off");
  count.set((n) => n + 1);
  expect(renderToString(createElement(View))).toBe("2 Hello off");
});

it("a store tells its listeners about changes only", () => {
  const s = createStore({ a: 1 });
  const listener = vi.fn();
  const off = s.subscribe(listener);
  s.set((v) => v);
  expect(listener).not.toHaveBeenCalled();
  s.set({ a: 2 });
  off();
  s.set({ a: 3 });
  expect(listener).toHaveBeenCalledTimes(1);
  expect(s.get()).toEqual({ a: 3 });
});
