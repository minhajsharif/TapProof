import type { ReactNode } from "react";
import type { Outcome as OutcomeName } from "../engine";
import { formatTime } from "../form";
import type { Verification } from "../useVerification";

export const TONES: Record<OutcomeName, "good" | "warn" | "bad"> = {
  "accepted result": "good",
  "accepted error": "warn",
  "own request malformed": "warn",
  "rate limited": "warn",
  "binding failure": "bad",
  "transport failure": "bad",
};

/** The verdict in a few words, and its tone. */
export function verdictOf(verification: Verification): { text: string; tone: string } {
  if (verification.state === "empty") return { text: "Nothing to check yet", tone: "" };
  if (verification.state === "input-error") return { text: "Check your input", tone: "warn" };
  const { outcome } = verification.report;
  return { text: outcome[0]!.toUpperCase() + outcome.slice(1), tone: TONES[outcome] };
}

export function Outcome({ verification, children }: { verification: Verification; children?: ReactNode }) {
  if (verification.state === "empty") {
    return (
      <section className="outcome" aria-live="polite">
        <h2>Nothing to check yet</h2>
        <p>Paste a TAP-13 response, or pick an official example.</p>
      </section>
    );
  }
  if (verification.state === "input-error") {
    return (
      <section className="outcome warn" aria-live="polite">
        <h2>Check your input</h2>
        <p>{verification.error.message}.</p>
      </section>
    );
  }
  const { report, checkedAt } = verification;
  const { signature } = report;
  return (
    <section className={`outcome ${TONES[report.outcome]}`} aria-live="polite">
      <h2>{report.outcome}</h2>
      <p>{report.reason}.</p>
      <dl>
        <dt>Signature</dt>
        <dd>
          {signature.status === "match" && "Matches the expected signer"}
          {signature.status === "mismatch" && (
            <>
              Recovers to another address, <code>{signature.recovered}</code>
            </>
          )}
          {signature.status === "malformed" && "Malformed"}
          {signature.status === "not computed" && "Not checked"}
        </dd>
        <dt>Checked at</dt>
        <dd>{formatTime(checkedAt) ?? checkedAt}</dd>
      </dl>
      {signature.status === "match" && (
        <p className="limits">
          A match shows which key signed this. It doesn't show that the answer is true, or that TAP‑11 authorizes the
          signer.
        </p>
      )}
      {children && <div className="actions">{children}</div>}
    </section>
  );
}
