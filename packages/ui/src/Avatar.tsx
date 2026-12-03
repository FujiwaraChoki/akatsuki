// Avatars: an image when one is given (proxied by the caller; never a raw remote URL from mail), otherwise the
// initials on a tinted circle. The tint is the only colour the mail views carry besides the accent: one hue per
// person from the shared avatar palette (`avatarIndex` in @akatsuki/tokens, the same on web, mobile and desktop).
import { avatarIndex } from "@akatsuki/tokens";
import { type HTMLAttributes, useState } from "react";
import { cx } from "./config.tsx";

export interface AvatarProps extends HTMLAttributes<HTMLSpanElement> {
  name?: string;
  email: string;
  src?: string;
  /** xs 16, sm 20, md 24, lg 32, xl 36 px. */
  size?: "xs" | "sm" | "md" | "lg" | "xl";
  /** Hidden from assistive tech when the name is already printed next to it. */
  decorative?: boolean;
}

/** Up to two initials from a display name, else from the address's local part. */
export function initialsOf(name: string | undefined, email: string): string {
  const source = name?.trim() || email.split("@")[0] || "?";
  const words = source
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter(Boolean);
  const letters = words.length >= 2 ? [words[0]!, words[words.length - 1]!] : [words[0] ?? "?"];
  return letters
    .map((w) => Array.from(w)[0] ?? "")
    .join("")
    .slice(0, 4)
    .toLocaleUpperCase();
}

/** A person's palette step (0..7), stable across clients. */
export function tintOf(email: string): number {
  return avatarIndex(email);
}

export function Avatar({
  name,
  email,
  src,
  size = "md",
  decorative = false,
  className,
  ...rest
}: AvatarProps) {
  const [failed, setFailed] = useState(false);
  const label = name?.trim() || email;
  return (
    <span
      {...(decorative ? { "aria-hidden": true } : { role: "img", "aria-label": label })}
      className={cx("ak-avatar", `ak-avatar--${size}`, `ak-avatar--tint-${tintOf(email)}`, className)}
      {...rest}
    >
      {src && !failed ? (
        <img className="ak-avatar__img" src={src} alt="" onError={() => setFailed(true)} />
      ) : (
        <span className="ak-avatar__initials" aria-hidden="true">
          {initialsOf(name, email)}
        </span>
      )}
    </span>
  );
}

/** Up to `max` overlapping avatars, e.g. the senders hidden behind "3 earlier messages". */
export function AvatarStack({
  people,
  max = 3,
  size = "sm",
  className,
}: {
  people: readonly { name?: string; email: string }[];
  max?: number;
  size?: AvatarProps["size"];
  className?: string;
}) {
  if (people.length === 0) return null;
  return (
    <span className={cx("ak-avatar-stack", className)} aria-hidden="true">
      {people.slice(0, max).map((p) => (
        <Avatar key={p.email.toLowerCase()} name={p.name} email={p.email} size={size} decorative />
      ))}
    </span>
  );
}
