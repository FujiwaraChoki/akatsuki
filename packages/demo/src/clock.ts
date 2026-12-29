// The demo's clock. Everything in the apps reads the time from `Date`, so the fictional day is made there: from the
// moment this is installed, "now" starts at the given time and runs on normally (Undo, timers and "sent just now"
// work). Dates of mail are absolute and do not move. Install it before the app's own modules load.

const RealDate = globalThis.Date;
let offset = 0;

/** Makes `now` the current time. Returns the function that brings the real time back. */
export function installDemoClock(now: number): () => void {
  offset = now - RealDate.now();
  if (globalThis.Date === RealDate) {
    const current = () => RealDate.now() + offset;
    globalThis.Date = new Proxy(RealDate, {
      construct: (target, args, self) =>
        Reflect.construct(target, args.length === 0 ? [current()] : args, self) as object,
      apply: () => new RealDate(current()).toString(),
      get: (target, key, self) => (key === "now" ? current : Reflect.get(target, key, self)),
    });
  }
  return () => {
    offset = 0;
    globalThis.Date = RealDate;
  };
}
