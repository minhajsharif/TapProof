import type { Step, VerifyReport } from "../engine";
import { TONES } from "./Outcome";

const MARKS: Record<Step["status"], string> = { passed: "✓", skipped: "–", decided: "●", "not reached": "" };

export function Steps({ report }: { report: VerifyReport }) {
  return (
    <>
      <section className="card">
        <ol className="steps">
          {report.steps.map((step) => (
            <li
              key={step.number}
              className={`${step.status.replace(" ", "-")} ${step.status === "decided" ? TONES[report.outcome] : ""}`}
            >
              <span className="mark" aria-hidden="true">
                {MARKS[step.status]}
              </span>
              <div>
                <h3>
                  {step.number}. {step.title}
                  <span className="status">{step.status === "decided" ? "decided the outcome" : step.status}</span>
                </h3>
                {step.detail !== "" && <p>{step.detail}.</p>}
              </div>
            </li>
          ))}
        </ol>
      </section>
      {report.notes.length > 0 && (
        <section className="card notes">
          <h3>Worth knowing</h3>
          <ul>
            {report.notes.map((note) => (
              <li key={note}>{note}.</li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
