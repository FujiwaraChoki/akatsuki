// Where the paper lies. On a desk it follows the message. On a phone it is docked in reach of the thumb: a peek with
// the first lines and Send, and pulled up it is the whole letter.
import { type PointerEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { usePhone } from "../kit/phone.ts";

export function SheetDock({ children }: { children: ReactNode }) {
  const phone = usePhone();
  const [full, setFull] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const drag = useRef<{ y: number; id: number } | null>(null);
  useEffect(() => {
    if (!phone) setFull(false);
  }, [phone]);
  // The conversation ends above the peek, whatever its height.
  useEffect(() => {
    const el = box.current;
    if (!phone || !el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => {
      if (!el.dataset.full) document.documentElement.style.setProperty("--fo-dock", `${el.offsetHeight}px`);
    });
    ro.observe(el);
    return () => {
      ro.disconnect();
      document.documentElement.style.removeProperty("--fo-dock");
    };
  }, [phone]);
  if (!phone) return <div className="fo-dock">{children}</div>;

  const start = (e: PointerEvent<HTMLButtonElement>) => {
    drag.current = { y: e.clientY, id: e.pointerId };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const move = (e: PointerEvent) => {
    if (!drag.current || !box.current) return;
    const by = e.clientY - drag.current.y;
    box.current.style.transform = `translateY(${full ? Math.max(0, by) : by / 3}px)`;
  };
  const end = (e: PointerEvent) => {
    if (!drag.current || !box.current) return;
    const by = e.clientY - drag.current.y;
    drag.current = null;
    box.current.style.transform = "";
    if (Math.abs(by) > 32) setFull(by < 0);
  };
  return (
    <>
      {full && <div className="fo-dock__veil" aria-hidden="true" onPointerDown={() => setFull(false)} />}
      {/* biome-ignore lint/a11y/noStaticElementInteractions: it only watches where the focus goes */}
      <div
        ref={box}
        className="fo-dock"
        data-full={full || undefined}
        onFocus={(e) => {
          // Writing needs the room; pressing Send does not.
          if ((e.target as HTMLElement).matches(".fo-editor, input")) setFull(true);
        }}
      >
        <button
          type="button"
          className="fo-dock__grab"
          aria-label={full ? "Show the message again" : "Show the whole reply"}
          aria-expanded={full}
          onClick={() => setFull((f) => !f)}
          onPointerDown={start}
          onPointerMove={move}
          onPointerUp={end}
          onPointerCancel={end}
        />
        {children}
      </div>
    </>
  );
}
