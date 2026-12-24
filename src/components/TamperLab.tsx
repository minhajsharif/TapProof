import { useEffect, useState } from "react";
import type { VerifyReport } from "../engine";
import { readEnvelope, type Form } from "../form";
import { TAMPER_GROUPS } from "../tamper";
import { verifyForm, type Verification } from "../useVerification";
import { TONES } from "./Outcome";

interface Props {
  form: Form;
  verification: Verification;
  /** The label is the name of the change. */
  onLoad: (form: Form, label: string) => void;
}

interface Result {
  form: Form;
  report: VerifyReport | undefined;
}

export function TamperLab({ form, verification, onLoad }: Props) {
  const accepted =
    verification.state === "report" &&
    (verification.report.outcome === "accepted result" || verification.report.outcome === "accepted error");
  const [checked, setChecked] = useState<{ form: Form; results: Map<string, Result> }>();
  // Results for an earlier input are never shown against this one.
  const results = checked?.form === form ? checked.results : undefined;

  useEffect(() => {
    const envelope = readEnvelope(form.response);
    if (!accepted || envelope === undefined) return;
    let current = true;
    void Promise.all(
      TAMPER_GROUPS.flatMap(({ tampers }) => tampers).map(async ({ name, apply }): Promise<[string, Result]> => {
        const changed = apply(form, envelope);
        const result = await verifyForm(changed);
        return [name, { form: changed, report: result.state === "report" ? result.report : undefined }];
      }),
    ).then((entries) => {
      if (current) setChecked({ form, results: new Map(entries) });
    });
    return () => {
      current = false;
    };
  }, [form, accepted]);

  if (!accepted) {
    return (
      <p className="empty">
        The lab needs a response that is accepted, so that each change is the only thing wrong. Pick an official example,
        or if yours is only too old, use the response time.
      </p>
    );
  }
  return (
    <>
      <p className="intro">Each card makes one change to your current input and runs the full check again.</p>
      {TAMPER_GROUPS.map(({ title, tampers }) => (
        <section key={title}>
          <h3>{title}</h3>
          <ul className="tampers">
            {tampers.map(({ name, why }) => {
              const result = results?.get(name);
              const report = result?.report;
              return (
                <li key={name} className="card">
                  <div>
                    <strong>{name}</strong>
                    <p>{why}</p>
                  </div>
                  {/* Takes the same two lines while the check runs, so nothing moves when the result arrives. */}
                  <div className={report ? `verdict ${TONES[report.outcome]}` : "verdict"}>
                    {report ? report.outcome : result ? "Not checked" : "Checking…"}
                    <span className="status">
                      {report ? `at step ${report.steps.find((s) => s.status === "decided")?.number}` : "\u00a0"}
                    </span>
                  </div>
                  <button
                    type="button"
                    aria-label={`Open: ${name}`}
                    disabled={result === undefined}
                    onClick={() => result && onLoad(result.form, name)}
                  >
                    Open
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </>
  );
}
