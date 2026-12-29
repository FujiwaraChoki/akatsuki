// A person as a small round: their picture when there is one, else initials on a tint that is always theirs.
import { initialsOf, tintOf } from "@akatsuki/ui";
import { useState } from "react";
import { useAvatar } from "../../avatars/useAvatars.ts";

export function Avatar({ name, email, size = 28 }: { name?: string; email: string; size?: 28 | 32 }) {
  const url = useAvatar(email)?.url;
  const [broken, setBroken] = useState<string | null>(null);
  const tint = tintOf(email);
  const src = url === broken ? undefined : url;
  return (
    <span
      className="fo-avatar"
      data-size={size}
      style={src ? undefined : { background: `var(--avatar-${tint}-bg)`, color: `var(--avatar-${tint}-fg)` }}
      aria-hidden="true"
    >
      {src ? <img src={src} alt="" onError={() => setBroken(src)} /> : initialsOf(name, email)}
    </span>
  );
}
