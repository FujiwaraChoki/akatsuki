/** The worker accepts a send before the provider runs it. Only a positive result is success. */
export type SendOutcome = "sent" | "cancelled" | "failed" | "unknown" | "pending";
type SendState = Exclude<SendOutcome, "pending"> | "scheduled" | "due" | "sending";

/** A live sends.status query. A missing row or an interrupted subscription proves nothing. */
export function waitForSendOutcome(
  watch: {
    localQueryResult(): SendState | null | undefined;
    onUpdate(callback: () => void): () => void;
  },
  timeoutMs = 60_000,
): Promise<SendOutcome> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => finish("pending"), timeoutMs);
    let done = false;
    let stop: (() => void) | undefined;
    function finish(outcome: SendOutcome) {
      if (done) return;
      done = true;
      clearTimeout(timer);
      stop?.();
      resolve(outcome);
    }
    function read() {
      try {
        const state = watch.localQueryResult();
        if (state === "sent" || state === "cancelled" || state === "failed" || state === "unknown")
          finish(state);
      } catch {
        finish("pending");
      }
    }
    try {
      stop = watch.onUpdate(read);
      if (done) stop();
      else read();
    } catch {
      finish("pending");
    }
  });
}
