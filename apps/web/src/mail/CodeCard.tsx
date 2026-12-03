// The "Copy code" card (like Gmail's): sits above a verification email's body when `findVerificationCode`
// (packages/mail-model/src/codes.ts) finds a one-time code in it, so the code never has to be selected by hand.
import { Button } from "@akatsuki/ui";
import { useEffect, useState } from "react";
import { echo } from "./statusEcho.ts";

const COPIED_MS = 2000;

export function CodeCard({ code }: { code: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), COPIED_MS);
    return () => clearTimeout(t);
  }, [copied]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      echo("Copied the verification code");
    } catch {
      echo("Couldn’t copy the code. Select it and copy it instead.");
    }
  };

  return (
    <section className="ak-codecard" aria-label="Verification code">
      <div className="ak-codecard__text">
        <p className="ak-codecard__label">Verification code</p>
        <p className="ak-codecard__code">{code}</p>
      </div>
      <Button
        variant="secondary"
        size="sm"
        className="ak-codecard__copy"
        onClick={() => void copy()}
        aria-label={copied ? "Copied" : `Copy verification code ${[...code].join(" ")}`}
      >
        {copied ? "Copied" : "Copy code"}
      </Button>
    </section>
  );
}
