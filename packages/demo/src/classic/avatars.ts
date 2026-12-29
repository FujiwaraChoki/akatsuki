// The mock `POST /v1/avatars` (D-140): one contact photo (only with "Show contact photos" on) and two company
// logos, as data: URLs so demos and tests never touch the network. The real worker serves PNGs only.
import type { Avatar } from "@akatsuki/wire";

const svg = (body: string) =>
  `data:image/svg+xml;utf8,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96">${body}</svg>`,
  )}`;

/** A neutral, monochrome portrait placeholder (a head and shoulders). */
const PHOTO = svg(
  '<rect width="96" height="96" fill="#d4d4d4"/><circle cx="48" cy="38" r="18" fill="#737373"/>' +
    '<path d="M14 96c4-22 18-32 34-32s30 10 34 32z" fill="#737373"/>',
);
/** Monochrome logos (D-480: nothing tinted). */
const LOGOS: Record<string, string> = {
  "builds.example.org": svg(
    '<rect width="96" height="96" rx="20" fill="#171717"/><path d="M28 64V32h24a12 12 0 0 1 0 24H40v8z" fill="#fff"/>',
  ),
  "shop.example.net": svg(
    '<rect width="96" height="96" rx="20" fill="#404040"/><circle cx="48" cy="48" r="20" fill="none" stroke="#fff" stroke-width="8"/>',
  ),
};
const PHOTOS = new Set(["mara@example.com", "ravi@example.com"]);

export const MOCK_AVATAR_PHOTO = PHOTO;

export function mockAvatars(emails: string[], contactPhotos: boolean): Record<string, Avatar | null> {
  const out: Record<string, Avatar | null> = {};
  for (const e of emails) {
    const email = e.trim().toLowerCase();
    const domain = email.split("@")[1] ?? "";
    out[e] =
      contactPhotos && PHOTOS.has(email)
        ? { kind: "photo", url: PHOTO }
        : LOGOS[domain]
          ? { kind: "logo", url: LOGOS[domain] }
          : null;
  }
  return out;
}
