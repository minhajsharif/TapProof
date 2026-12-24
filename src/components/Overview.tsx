import type { ReactNode } from "react";
import type { SignedBytes } from "../bytes";
import { DEFAULT_MAX_SKEW, isTimestamp, member, type VerifyReport } from "../engine";
import type { Form } from "../form";
import type { Verification } from "../useVerification";
import { InputPanel } from "./InputPanel";
import { Outcome, TONES, verdictOf } from "./Outcome";
import { Ring } from "./Ring";

interface Props {
  form: Form;
  onChange: (form: Form) => void;
  verification: Verification;
  data: SignedBytes | undefined;
  /** Whether the bytes were compared with an earlier valid signature. */
  compared: boolean;
  /** What was changed, while a tampered copy is open. */
  tampered: string | undefined;
  onRestore: () => void;
  /** Missing when there is no accepted response, or no character to change. */
  onChangeCharacter: (() => void) | undefined;
}

export function Overview({
  form,
  onChange,
  verification,
  data,
  compared,
  tampered,
  onRestore,
  onChangeCharacter,
}: Props) {
  // One button that switches, so it stays in place and keeps the keyboard focus.
  const action = tampered === undefined ? onChangeCharacter : onRestore;
  return (
    <>
      <div className={`hero ${verdictOf(verification).tone}`}>
        <Outcome verification={verification}>
          {action && (
            <>
              <button type="button" className="primary" onClick={action}>
                {tampered === undefined ? "Change one character" : "Restore original"}
              </button>
              {tampered !== undefined && <p className="change-note">Tampered copy. {tampered}.</p>}
            </>
          )}
        </Outcome>
        <div className="ring-wrap">
          <Ring data={data} />
          <p className="ring-note">{ringNote(data)}</p>
        </div>
      </div>
      <div className="stats">
        {verification.state === "report" ? (
          <>
            <SignerStat report={verification.report} />
            <ChecksStat report={verification.report} />
            <BytesStat report={verification.report} data={data} compared={compared} />
            <AgeStat report={verification.report} checkedAt={verification.checkedAt} />
          </>
        ) : (
          ["Signer", "Checks", "Signed bytes", "Response age"].map((label) => (
            <Stat key={label} label={label} value="–">
              {verification.state === "empty" ? "Waiting for a response" : "Waiting for valid input"}
            </Stat>
          ))
        )}
      </div>
      <InputPanel
        form={form}
        onChange={onChange}
        error={verification.state === "input-error" ? verification.error : undefined}
      />
    </>
  );
}

function ringNote(data: SignedBytes | undefined): string {
  if (data === undefined) return "The signed bytes appear here once there's a signature to check.";
  if (data.changedCount > 0) return "Red columns changed since the last valid signature. Drag to turn.";
  return "Each column is one signed byte. Drag to turn.";
}

interface StatProps {
  label: string;
  value: ReactNode;
  tone?: string;
  extra?: ReactNode;
  children: ReactNode;
}

function Stat({ label, value, tone = "", extra, children }: StatProps) {
  return (
    <section className="card stat">
      <h3>{label}</h3>
      <div className={`stat-value ${tone}`}>{value}</div>
      {extra}
      <p className="status">{children}</p>
    </section>
  );
}

const short = (address: string) => `${address.slice(0, 8)}…${address.slice(-6)}`;

function SignerStat({ report: { signature } }: { report: VerifyReport }) {
  switch (signature.status) {
    case "match":
      return (
        <Stat label="Signer" value="Expected" tone="good">
          Signed by <code title={signature.recovered}>{short(signature.recovered)}</code>
        </Stat>
      );
    case "mismatch":
      return (
        <Stat label="Signer" value="Not expected" tone="bad">
          Recovers to <code title={signature.recovered}>{short(signature.recovered)}</code>
        </Stat>
      );
    case "malformed":
      return (
        <Stat label="Signer" value="Malformed" tone="bad">
          {signature.reason}
        </Stat>
      );
    case "not computed":
      return (
        <Stat label="Signer" value="Not checked">
          {signature.reason}
        </Stat>
      );
  }
}

function ChecksStat({ report }: { report: VerifyReport }) {
  const count = (status: string) => report.steps.filter((step) => step.status === status).length;
  const decided = report.steps.find((step) => step.status === "decided");
  const skipped = count("skipped");
  const tone = TONES[report.outcome];
  return (
    <Stat
      label="Checks"
      value={`${count("passed")} passed`}
      tone={tone}
      extra={
        <div className="segments" aria-hidden="true">
          {report.steps.map((step) => (
            <span
              key={step.number}
              className={`${step.status.replace(" ", "-")} ${step.status === "decided" ? tone : ""}`}
              title={`${step.number}. ${step.title}: ${step.status}`}
            />
          ))}
        </div>
      }
    >
      {decided && `Check ${decided.number} of ${report.steps.length} decided the outcome`}
      {skipped > 0 && `, ${skipped} skipped`}
    </Stat>
  );
}

function BytesStat({ report, data, compared }: { report: VerifyReport; data: SignedBytes | undefined; compared: boolean }) {
  if (data === undefined) {
    return (
      <Stat label="Signed bytes" value="Not computed">
        There's nothing to hash for this response
      </Stat>
    );
  }
  const total = data.bytes.length;
  if (report.signature.status === "match") {
    return (
      <Stat label="Signed bytes" value={`${total} covered`} tone="good">
        The signature fits all of them
      </Stat>
    );
  }
  if (!compared) {
    return (
      <Stat label="Signed bytes" value={`${total} bytes`}>
        No earlier valid signature to compare with
      </Stat>
    );
  }
  return (
    <Stat label="Signed bytes" value={`${data.changedCount} changed`} tone={data.changedCount > 0 ? "bad" : ""}>
      Of {total}, compared with the last valid signature
    </Stat>
  );
}

function AgeStat({ report, checkedAt }: { report: VerifyReport; checkedAt: number }) {
  const ts = report.envelope && member(report.envelope, "ts");
  if (!isTimestamp(ts)) {
    return (
      <Stat label="Response age" value="Unknown">
        The response has no usable timestamp
      </Stat>
    );
  }
  const age = checkedAt - ts;
  const fresh = Math.abs(age) <= DEFAULT_MAX_SKEW;
  return (
    <Stat label="Response age" value={age < 0 ? `${duration(-age)} ahead` : duration(age)} tone={fresh ? "good" : "bad"}>
      {fresh ? "Within" : "Outside"} the {DEFAULT_MAX_SKEW} second limit, by its own timestamp
    </Stat>
  );
}

function duration(seconds: number): string {
  if (seconds < 1000) return `${seconds} s`;
  if (seconds < 2 * 3600) return `${Math.floor(seconds / 60)} min`;
  if (seconds < 2 * 86400) return `${Math.floor(seconds / 3600)} h`;
  return `${Math.floor(seconds / 86400).toLocaleString("en")} days`;
}
