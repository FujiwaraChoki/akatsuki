// The few drawings Focus needs. 20 px box, 1.5 px line, round ends: the weight of Geist at 15 px.
import type { SVGProps } from "react";

const PATHS = {
  more: "M4.5 10h.01M10 10h.01M15.5 10h.01",
  mic: "M10 2.75a2.5 2.5 0 0 1 2.5 2.5v4.5a2.5 2.5 0 0 1-5 0v-4.5A2.5 2.5 0 0 1 10 2.75ZM4.75 9.5a5.25 5.25 0 0 0 10.5 0M10 14.75v2.5",
  clip: "m16 9.4-5.9 5.9a3.6 3.6 0 0 1-5.1-5.1l6.2-6.2a2.4 2.4 0 0 1 3.4 3.4l-6.2 6.2a1.2 1.2 0 0 1-1.7-1.7l5.6-5.6",
  undo: "M7 4.5 3.5 8 7 11.5M3.75 8H12a4.25 4.25 0 0 1 0 8.5H8.5",
  redo: "M13 4.5 16.5 8 13 11.5M16.25 8H8a4.25 4.25 0 0 0 0 8.5h3.5",
  down: "m6 8 4 4 4-4",
  up: "M10 15.5v-11M5.5 9 10 4.5 14.5 9",
  close: "m5.5 5.5 9 9m0-9-9 9",
  check: "m4.5 10.5 3.75 3.75 7.25-8",
  back: "M12 4.5 6.5 10l5.5 5.5",
  bold: "M6.5 4h4.25a3 3 0 0 1 0 6H6.5zm0 6h5a3 3 0 0 1 0 6h-5z",
  italic: "M8.5 4h6M5.5 16h6M12 4 8 16",
  list: "M8 5.5h8.5M8 10h8.5M8 14.5h8.5M3.75 5.5h.01M3.75 10h.01M3.75 14.5h.01",
  numbers: "M8.5 5.5h8M8.5 10h8M8.5 14.5h8M3.5 4.25l1-.5v3.5M3.5 13a1 1 0 0 1 1.9.4c0 .8-1.9 1.4-1.9 2.6h2",
  quote: "M4 4.5v11M8 6h8.5M8 10h8.5M8 14h5.5",
  link: "m8.25 11.75 3.5-3.5M9 6.25l1.6-1.6a3.36 3.36 0 0 1 4.75 4.75L13.75 11M11 13.75l-1.6 1.6a3.36 3.36 0 0 1-4.75-4.75L6.25 9",
  star: "m10 3 2.1 4.4 4.8.6-3.5 3.3.9 4.8L10 13.8l-4.3 2.3.9-4.8L3.1 8l4.8-.6z",
  stop: "M6 6h8v8H6z",
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, ...rest }: { name: IconName } & SVGProps<SVGSVGElement>) {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 20 20"
      fill={name === "stop" ? "currentColor" : "none"}
      stroke="currentColor"
      strokeWidth={name === "more" ? 2 : 1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...rest}
    >
      <path d={PATHS[name]} />
    </svg>
  );
}
