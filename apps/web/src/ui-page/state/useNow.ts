import { useEffect, useState } from "react";
import { minuteNow } from "../../lib/format.ts";

/** The time, once a minute: words such as "tomorrow" stay true on a page that is left open. */
export function useNow(): number {
  const [now, setNow] = useState(() => minuteNow());
  useEffect(() => {
    const t = setInterval(() => setNow(minuteNow()), 15_000);
    return () => clearInterval(t);
  }, []);
  return now;
}
