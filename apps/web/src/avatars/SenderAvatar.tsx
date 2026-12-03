// A sender's avatar (D-140, D-147): their contact photo or their company's logo when the worker has one, else
// their initials on their avatar hue (the shared palette in @akatsuki/tokens, the same on every client). Built on
// `packages/ui` Avatar; `unread` adds a small ink dot.
import { Avatar, type AvatarProps } from "@akatsuki/ui";
import { normalizeEmail } from "./cache.ts";
import { useAvatars } from "./useAvatars.ts";
import "./avatars.css";

export interface SenderAvatarProps {
  name?: string;
  email: string;
  size?: AvatarProps["size"];
  unread?: boolean;
  /** Hidden from assistive tech when the name is printed beside it. */
  decorative?: boolean;
  className?: string;
}

export function SenderAvatar({ name, email, size = "md", unread, decorative, className }: SenderAvatarProps) {
  const avatars = useAvatars([email]);
  const key = normalizeEmail(email);
  const avatar = key ? avatars.get(key) : null;
  return (
    <span
      className={className ? `ak-sender-avatar ${className}` : "ak-sender-avatar"}
      data-kind={avatar?.kind ?? "initials"}
      data-unread={unread ? "" : undefined}
    >
      {/* Remount when the URL changes so a failed image does not keep the next one from loading. */}
      <Avatar
        key={avatar?.url ?? "initials"}
        name={name}
        email={email}
        src={avatar?.url}
        size={size}
        decorative={decorative}
      />
      {unread && <span className="ak-sender-avatar__unread" aria-hidden="true" />}
    </span>
  );
}
