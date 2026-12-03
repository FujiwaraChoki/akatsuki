// A sender's avatar (D-140): their contact photo or their company's logo when the worker has one, else
// monochrome initials (D-480). Built on `packages/ui` Avatar; `unread` adds a small ink dot.
import { Avatar } from "@akatsuki/ui";
import { normalizeEmail } from "./cache.ts";
import { useAvatars } from "./useAvatars.ts";
import "./avatars.css";

export interface SenderAvatarProps {
  name?: string;
  email: string;
  size?: "sm" | "md" | "lg";
  unread?: boolean;
}

export function SenderAvatar({ name, email, size = "md", unread }: SenderAvatarProps) {
  const avatars = useAvatars([email]);
  const key = normalizeEmail(email);
  const avatar = key ? avatars.get(key) : null;
  return (
    <span
      className="ak-sender-avatar"
      data-kind={avatar?.kind ?? "initials"}
      data-unread={unread ? "" : undefined}
    >
      {/* Remount when the URL changes so a failed image does not keep the next one from loading. */}
      <Avatar key={avatar?.url ?? "initials"} name={name} email={email} src={avatar?.url} size={size} />
      {unread && <span className="ak-sender-avatar__unread" aria-hidden="true" />}
    </span>
  );
}
