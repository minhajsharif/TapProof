import { useRef, useState, type KeyboardEvent } from "react";
import { Digest } from "./components/Digest";
import { Fields } from "./components/Fields";
import { InputPanel } from "./components/InputPanel";
import { Outcome } from "./components/Outcome";
import { Steps } from "./components/Steps";
import { TamperLab } from "./components/TamperLab";
import { EXAMPLES, type Form } from "./form";
import { useVerification } from "./useVerification";

const TABS = ["Steps", "Response fields", "Digest", "Tampering lab"] as const;
type Tab = (typeof TABS)[number];

export function App() {
  const [form, setForm] = useState<Form>(EXAMPLES[1]!.form);
  const [tab, setTab] = useState<Tab>("Steps");
  /** The untouched input, while a tampered copy is open. */
  const [original, setOriginal] = useState<Form>();
  const results = useRef<HTMLDivElement>(null);
  const verification = useVerification(form);
  const report = verification.state === "report" ? verification.report : undefined;

  const change = (next: Form) => {
    setForm(next);
    // Starting over from an example or an empty form leaves nothing to restore.
    if (next.response === "" || EXAMPLES.some((example) => example.form === next)) setOriginal(undefined);
  };
  const show = (next: Form, nextOriginal: Form | undefined, nextTab: Tab) => {
    setForm(next);
    setOriginal(nextOriginal);
    setTab(nextTab);
    results.current?.scrollIntoView({ block: "start" });
  };

  const onTabKey = (event: KeyboardEvent) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
    if (step === undefined) return;
    event.preventDefault();
    const next = (TABS.indexOf(tab) + step + TABS.length) % TABS.length;
    setTab(TABS[next]!);
    document.getElementById(`tab-${next}`)?.focus();
  };

  return (
    <>
      <header>
        <h1>TAPProof</h1>
        <p>Check who signed a TAP-13 response, and whether it answers your request. Nothing you paste leaves this page.</p>
      </header>
      <main>
        <InputPanel
          form={form}
          onChange={change}
          error={verification.state === "input-error" ? verification.error : undefined}
        />
        <div className="results" ref={results}>
          {original && (
            <div className="tampered">
              <span>You're looking at a tampered copy.</span>
              <button type="button" onClick={() => show(original, undefined, "Tampering lab")}>
                Restore original
              </button>
            </div>
          )}
          <Outcome verification={verification} />
          <div role="tablist" aria-label="Details" onKeyDown={onTabKey}>
            {TABS.map((name, index) => (
              <button
                key={name}
                id={`tab-${index}`}
                type="button"
                role="tab"
                aria-selected={tab === name}
                aria-controls="details"
                tabIndex={tab === name ? 0 : -1}
                onClick={() => setTab(name)}
              >
                {name}
              </button>
            ))}
          </div>
          <div role="tabpanel" id="details" aria-labelledby={`tab-${TABS.indexOf(tab)}`} tabIndex={0}>
            {tab === "Tampering lab" ? (
              <TamperLab
                form={form}
                verification={verification}
                onLoad={(next) => show(next, form, "Steps")}
              />
            ) : report === undefined ? (
              <p className="empty">Details appear here once there's a response to check.</p>
            ) : tab === "Steps" ? (
              <Steps report={report} />
            ) : tab === "Response fields" ? (
              <Fields envelope={report.envelope} />
            ) : (
              <Digest signature={report.signature} />
            )}
          </div>
        </div>
      </main>
      <footer>
        Follows the TAP-13 draft at commit{" "}
        <a href="https://github.com/TapeOutProtocol/TAPs/blob/527477ecb7cf68ee9e86d8292669d57fe1680572/TAPs/TAP-13.md">
          527477e
        </a>
        . Contract signatures (EIP-1271) and TAP-11 authorization aren't checked.
      </footer>
    </>
  );
}
