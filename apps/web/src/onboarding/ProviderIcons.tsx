// Provider marks for onboarding and account lists. Gmail and Outlook keep their own colours: a logo is an image,
// the one place literal colours are allowed (D-142). The IMAP/SMTP mark is ours and draws in currentColor.
import { type SVGProps, useId } from "react";

type IconProps = SVGProps<SVGSVGElement> & { size?: number };

function svgProps({ size = 28, ...rest }: IconProps) {
  return {
    width: size,
    height: size,
    viewBox: "0 0 48 48",
    "aria-hidden": true,
    focusable: false,
    ...rest,
  } as const;
}

/** The Gmail "M" envelope. */
export function GmailIcon(props: IconProps) {
  return (
    <svg {...svgProps(props)} aria-hidden="true">
      <path fill="#4caf50" d="M45 16.2l-5 2.75-5 4.75V40h7a3 3 0 0 0 3-3V16.2z" />
      <path fill="#1e88e5" d="M3 16.2l3.614 1.71L13 23.7V40H6a3 3 0 0 1-3-3V16.2z" />
      <path fill="#e53935" d="M35 11.2L24 19.45 13 11.2l-1 5.8 1 6.7 11 8.25 11-8.25 1-6.7z" />
      <path
        fill="#c62828"
        d="M3 12.298V16.2l10 7.5V11.2L9.876 8.859A4.298 4.298 0 0 0 7.298 8 4.298 4.298 0 0 0 3 12.298z"
      />
      <path
        fill="#fbc02d"
        d="M45 12.298V16.2l-10 7.5V11.2l3.124-2.341A4.298 4.298 0 0 1 40.702 8 4.298 4.298 0 0 1 45 12.298z"
      />
    </svg>
  );
}

/** Outlook: the "O" tile in front of the envelope and calendar grid. */
export function OutlookIcon(props: IconProps) {
  // Unique ids: several Outlook marks can be on one page.
  const id = useId().replace(/:/g, "");
  return (
    <svg {...svgProps(props)} aria-hidden="true">
      <defs>
        <clipPath id={`${id}b`}>
          <rect x="15" y="7" width="29" height="34" rx="3.5" />
        </clipPath>
        <linearGradient id={`${id}f`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#1784d9" />
          <stop offset="1" stopColor="#0358a7" />
        </linearGradient>
      </defs>
      <g clipPath={`url(#${id}b)`}>
        <rect x="15" y="7" width="15" height="9" fill="#0364b8" />
        <rect x="30" y="7" width="14" height="9" fill="#28a8ea" />
        <rect x="15" y="16" width="15" height="9" fill="#0078d4" />
        <rect x="30" y="16" width="14" height="9" fill="#50d9ff" />
        <rect x="15" y="22" width="29" height="19" fill="#1490df" />
        <path d="M15 23.5l14.5 9 14.5-9V41H15z" fill="#28a8ea" />
        <path d="M15 41l14.5-9.2L44 41z" fill="#35b8f1" />
      </g>
      <rect x="4" y="13" width="23" height="23" rx="3.5" fill={`url(#${id}f)`} />
      <ellipse cx="15.5" cy="24.5" rx="5.1" ry="6.3" fill="none" stroke="#fff" strokeWidth="3" />
    </svg>
  );
}

/** Any other mailbox: an envelope with mail coming in (IMAP) and going out (SMTP). */
export function ImapIcon(props: IconProps) {
  return (
    <svg
      {...svgProps(props)}
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
    >
      <rect x="4" y="9" width="32" height="24" rx="4" strokeLinejoin="round" />
      <path d="M5.5 11.5L20 22.5l14.5-11" strokeLinejoin="round" />
      <circle cx="36.5" cy="34.5" r="10" fill="var(--background)" stroke="currentColor" />
      <path d="M33 29.5v10M33 39.5l-2.8-2.8M33 39.5l2.8-2.8" strokeLinejoin="round" />
      <path d="M40 39.5v-10M40 29.5l-2.8 2.8M40 29.5l2.8 2.8" strokeLinejoin="round" />
    </svg>
  );
}

/** The mark for a connected account's provider. */
export function ProviderIcon({ provider, ...rest }: IconProps & { provider: "gmail" | "graph" | "imap" }) {
  if (provider === "gmail") return <GmailIcon {...rest} />;
  if (provider === "graph") return <OutlookIcon {...rest} />;
  return <ImapIcon {...rest} />;
}
