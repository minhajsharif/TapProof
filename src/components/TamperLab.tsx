import { useEffect, useState } from "react";
import type { VerifyReport } from "../engine";
import { readEnvelope, type Form } from "../form";
import { TAMPER_GROUPS } from "../tamper";
import { verifyForm, type Verification } from "../useVerification";
import { TONES } from "./Outcome";

interface Props {
  form: Form;
  verification: Verification;
  onLoad: (form: Form) => void;
}

interface Row {
  name: string;
  why: string;
  form: Form;
  report: VerifyReport | undefined;
}

export function TamperLab({ form, verification, onLoad }: Props) {
  const accepted =
    verification.state === "report" &&
    (verification.report.outcome === "accepted result" || verification.report.outcome === "accepted error");
  const [groups, setGroups] = useState<{ title: string; rows: Row[] }[]>([]);

  useEffect(() => {
    const envelope = readEnvelope(form.response);
    if (!accepted || envelope === undefined) return;
    let current = true;
    void Promise.all(
      TAMPER_GROUPS.map(async ({ title, tampers }) => ({
        title,
        rows: await Promise.all(
          tampers.map(async ({ name, why, apply }) => {
            const changed = apply(form, envelope);
            const result = await verifyForm(changed);
            return { name, why, form: changed, report: result.state === "report" ? result.report : undefined };
          }),
        ),
      })),
    ).then((next) => {
      if (current) setGroups(next);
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
      <p className="intro">Each row makes one change to your current input and runs the full check again.</p>
      {groups.map(({ title, rows }) => (
        <section key={title}>
          <h3>{title}</h3>
          <ul className="tampers">
            {rows.map(({ name, why, form: changed, report }) => (
              <li key={name}>
                <div>
                  <strong>{name}</strong>
                  <p>{why}</p>
                </div>
                {report && (
                  <div className={`verdict ${TONES[report.outcome]}`}>
                    {report.outcome}
                    <span className="status">at step {report.steps.find((s) => s.status === "decided")?.number}</span>
                  </div>
                )}
                <button type="button" aria-label={`Open: ${name}`} onClick={() => onLoad(changed)}>
                  Open
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </>
  );
}
