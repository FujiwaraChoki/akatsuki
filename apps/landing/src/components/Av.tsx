// A sender avatar for the static mocks (D-147): the same markup as `avatarHtml` in lib/inbox-render.ts, which the
// interactive demo re-renders as strings.
import { avatarIndex } from "@akatsuki/tokens";
import { initials } from "@/lib/inbox-render";

export function Av({ name, email, className = "" }: { name: string; email: string; className?: string }) {
  return (
    <span className={`av av-${avatarIndex(email)} ${className}`.trim()} aria-hidden="true">
      {initials(name)}
    </span>
  );
}
