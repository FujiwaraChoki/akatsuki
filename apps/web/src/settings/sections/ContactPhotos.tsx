// Settings › Accounts › Contact photos (D-140). Off by default. Turning it on shows, per mailbox, what the
// provider will be asked for; "Allow" runs an incremental OAuth consent for that mailbox only (the first
// sign-in stays mail-only). Turning it off stops photo lookups at once (the worker re-checks the setting on
// every image) and forgets cached photos on this device; the provider grant itself stays until removed in the
// provider's account settings. Company logos do not need any permission.
import { Button, errorCopy, errorMessage, useToast } from "@akatsuki/ui";
import { useEffect, useRef, useState } from "react";
import { useAvatarCache } from "../../avatars/useAvatars.ts";
import { useBackend } from "../../backend/context.tsx";
import type { MailAccountView } from "../../backend/types.ts";
import { codeOf } from "../../components/ErrorState.tsx";
import { Row, Section, Switch } from "../ui.tsx";

/** What each provider is asked for, in words, with the permission names a careful reader can look up. */
export const CONTACT_PHOTO_COPY: Record<MailAccountView["provider"], string> = {
  gmail:
    "Google: read-only access to your contacts and “Other contacts” (people you have emailed): their email " +
    "addresses and photos are matched against senders. Permissions contacts.readonly and contacts.other.readonly.",
  graph:
    "Microsoft: read-only access to your Outlook contacts’ email addresses and photos (Contacts.Read), and for " +
    "work or school accounts the basic profiles and photos of people in your organisation (User.ReadBasic.All).",
  imap: "IMAP mailboxes have no contacts to read; senders get a company logo or initials.",
};

const PROVIDER_NAME: Record<MailAccountView["provider"], string> = {
  gmail: "Google",
  graph: "Microsoft",
  imap: "IMAP",
};

export const CONTACT_PHOTOS_RETURN = "/settings/accounts";

function hasGrant(a: MailAccountView): boolean {
  return (a.grantedScopes?.length ?? 0) > 0;
}

/** Finishes a consent that came back to this page (`?status=pending&grant=…`). */
function useGrantReturn(onDone: () => void) {
  const backend = useBackend();
  const { toast } = useToast();
  const handled = useRef(false);
  useEffect(() => {
    if (handled.current) return;
    handled.current = true;
    const p = new URLSearchParams(window.location.search);
    const status = p.get("status");
    const grant = p.get("grant");
    if (status !== "pending" && status !== "error") return;
    window.history.replaceState(null, "", window.location.pathname);
    if (status === "error") {
      toast({ title: errorCopy(p.get("code") ?? "internal").title, tone: "error" });
      return;
    }
    if (!grant) return;
    backend.worker
      .connectComplete(grant)
      .then(() => {
        onDone();
        toast({ title: "Contact photos allowed." });
      })
      .catch((e) => toast({ title: errorCopy(codeOf(e)).title, tone: "error" }));
  }, [backend.worker, toast, onDone]);
}

export function ContactPhotosSection() {
  const backend = useBackend();
  const me = backend.useMe();
  const accounts = backend.useAccounts() ?? [];
  const m = backend.useMutations();
  const cache = useAvatarCache();
  const { toast } = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const fail = (e: unknown) => toast({ title: errorMessage(e), tone: "error" });
  useGrantReturn(() => void cache.clear());
  const on = me?.profile.prefs.contactPhotos === true;

  const toggle = (v: boolean) => {
    void m
      .updatePrefs({ patch: { contactPhotos: v } })
      .then(() => (v ? undefined : cache.forgetPhotos()))
      .catch(fail);
  };

  const allow = async (a: MailAccountView) => {
    const provider = a.provider === "gmail" ? "google" : a.provider === "graph" ? "microsoft" : null;
    if (!provider) return;
    setBusy(a._id);
    try {
      window.location.assign(
        await backend.worker.connectStart(provider, {
          returnTo: `${window.location.origin}${CONTACT_PHOTOS_RETURN}`,
          loginHint: a.email,
          accountId: a._id,
          extraScopes: ["contact_photos"],
        }),
      );
    } catch (e) {
      setBusy(null);
      fail(e);
    }
  };

  return (
    <Section
      title="Contact photos"
      description="Company logos come from the sender's domain (its BIMI logo or website icon), never for personal addresses such as Gmail or iCloud, and need no permission. Everyone else gets initials."
    >
      <Row
        label="Show contact photos"
        hint="Off by default. When on, Akatsuki's sync server looks up senders in the contacts of the mailboxes you allow below and shows their photo. Photos are fetched by the sync server, shrunk, kept in its memory for up to 6 hours, and never stored in Akatsuki's database."
      >
        <Switch checked={on} onChange={toggle} label="Show contact photos" />
      </Row>
      {on &&
        accounts
          .filter((a) => a.status !== "removing")
          .map((a) => (
            <Row key={a._id} label={a.email} hint={CONTACT_PHOTO_COPY[a.provider]}>
              {a.provider === "imap" ? (
                <span className="ak-settings__hint">Not available</span>
              ) : hasGrant(a) ? (
                <span className="ak-settings__hint">Allowed</span>
              ) : (
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={busy !== null}
                  onClick={() => void allow(a)}
                  aria-label={`Allow contact photos for ${a.email} with ${PROVIDER_NAME[a.provider]}`}
                >
                  Allow…
                </Button>
              )}
            </Row>
          ))}
    </Section>
  );
}
