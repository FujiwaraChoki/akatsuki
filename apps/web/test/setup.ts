// jsdom gaps that Radix and the app need: matchMedia (reduced motion, colour scheme), ResizeObserver,
// scrollIntoView, pointer capture. Storage and the URL are reset between tests.
import { cleanup, configure } from "@testing-library/react";
import { afterEach, beforeEach } from "vitest";

// The app lazy-loads its shell, which can take more than the default 1 s on a cold CI runner.
configure({ asyncUtilTimeout: 5000 });

const hasDom = typeof window !== "undefined";

beforeEach(() => {
  if (!hasDom) return;
  localStorage.clear();
  window.history.replaceState(null, "", "/");
  document.documentElement.removeAttribute("data-theme");
});

afterEach(() => {
  if (hasDom) cleanup();
});

if (hasDom) {
  // jsdom's user agent names the host OS ("darwin" on a Mac), which would make the app expect ⌘ where the
  // tests press Ctrl. Pin it so the suite behaves the same on every machine.
  Object.defineProperty(window.navigator, "userAgent", {
    configurable: true,
    get: () => "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) jsdom",
  });
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    value: (query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    }),
  });
  class ResizeObserverStub {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  globalThis.ResizeObserver ??= ResizeObserverStub as unknown as typeof ResizeObserver;
  const proto = window.HTMLElement.prototype as unknown as Record<string, unknown>;
  proto.scrollIntoView ??= () => {};
  proto.hasPointerCapture ??= () => false;
  proto.setPointerCapture ??= () => {};
  proto.releasePointerCapture ??= () => {};
  // ProseMirror asks for caret and pointer geometry when updating a selection.
  document.elementFromPoint ??= () => null;
  Range.prototype.getClientRects ??= () => document.body.getClientRects();
  Range.prototype.getBoundingClientRect ??= () => new DOMRect();
  // Fixed geometry so the virtual list renders a window of rows.
  Object.defineProperty(window.HTMLElement.prototype, "clientHeight", { configurable: true, get: () => 800 });
  Object.defineProperty(window.HTMLElement.prototype, "clientWidth", { configurable: true, get: () => 600 });
}
