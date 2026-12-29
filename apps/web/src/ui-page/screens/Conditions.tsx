// What is not as it should be, said once at the top of the page: no connection, a mailbox that has to be signed in
// again, Akatsuki switched off.
import { maskAccount } from "@akatsuki/ui";
import { navigate } from "../../app/router.tsx";
import { useOffline } from "../../mail/Banners.tsx";
import { Word } from "../kit/Word.tsx";
import { useMail } from "../state/mail.tsx";
import { Offer } from "./Offer.tsx";

export function Conditions() {
  const { accounts, ai } = useMail();
  // Known at once when the device says so; a slow first connection gets a moment.
  const offline = useOffline(navigator.onLine ? 1200 : 0);
  const again = accounts.filter((a) => a.status === "reauth_required");
  const late = accounts.filter((a) => a.status === "degraded");
  const status = ai.status("write");
  const off = status !== "ready" && status !== "loading";
  if (!offline && again.length + late.length === 0 && !off) return null;
  return (
    <div className="pa-conditions pa-dims">
      {offline && (
        <p role="status">You are offline. What you do here is kept and goes out when you are back.</p>
      )}
      {again.map((a) => (
        <p key={a._id} role="alert">
          {maskAccount(a.email)} has to be signed in again before new mail arrives.{" "}
          <Word inline onClick={() => navigate("/settings/accounts")}>
            Sign in
          </Word>
        </p>
      ))}
      {late.map((a) => (
        <p key={a._id} role="status">
          New mail for {maskAccount(a.email)} is arriving late.
        </p>
      ))}
      {off && !offline && (
        <p>
          <Offer what="Akatsuki can read ahead and have answers ready." />
        </p>
      )}
    </div>
  );
}
