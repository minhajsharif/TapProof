import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { compareBytes } from "./bytes";
import { Digest } from "./components/Digest";
import { Fields } from "./components/Fields";
import { Overview } from "./components/Overview";
import { PAGES, Sidebar, type PageId } from "./components/Sidebar";
import { Steps } from "./components/Steps";
import { TamperLab } from "./components/TamperLab";
import { Topbar } from "./components/Topbar";
import type { Hex } from "viem";
import { EXAMPLES, type Form } from "./form";
import { changeOneCharacter } from "./tamper";
import { useVerification } from "./useVerification";

function usePage(): PageId {
  const hash = useSyncExternalStore(
    (notify) => {
      addEventListener("hashchange", notify);
      return () => removeEventListener("hashchange", notify);
    },
    () => location.hash.slice(1),
  );
  return PAGES.find(({ id }) => id === hash)?.id ?? "overview";
}

export function App() {
  const [form, setForm] = useState<Form>(EXAMPLES[1]!.form);
  /** The untouched input, while a tampered copy is open. */
  const [tampered, setTampered] = useState<{ form: Form; label: string }>();
  /** The bytes of the last response whose signature matched. */
  const [baseline, setBaseline] = useState<Hex>();
  const page = usePage();
  const heading = useRef<HTMLHeadingElement>(null);
  const lastPage = useRef(page);
  const verification = useVerification(form);

  const report = verification.state === "report" ? verification.report : undefined;
  const signature = report?.signature;
  const preimage = signature === undefined || signature.status === "not computed" ? undefined : signature.digest.preimage;
  const matches = signature?.status === "match";
  const accepted = report?.outcome === "accepted result" || report?.outcome === "accepted error";
  // Bytes with a valid signature are their own baseline.
  const compareWith = matches ? undefined : baseline;
  const data = useMemo(
    () => (preimage === undefined ? undefined : compareBytes(preimage, compareWith)),
    [preimage, compareWith],
  );
  const change = useMemo(() => (accepted ? changeOneCharacter(form) : undefined), [accepted, form]);
  const title = PAGES.find(({ id }) => id === page)!.name;

  useEffect(() => {
    if (matches) setBaseline(preimage);
  }, [matches, preimage]);

  useEffect(() => {
    document.title = page === "overview" ? "TAPProof" : `${title} · TAPProof`;
    if (lastPage.current === page) return;
    lastPage.current = page;
    scrollTo(0, 0);
    heading.current?.focus({ preventScroll: true });
  }, [page, title]);

  const edit = (next: Form) => {
    setForm(next);
    // An emptied response leaves nothing to restore.
    if (next.response === "") setTampered(undefined);
  };
  /** Starts over from an example or an empty form. */
  const startOver = (next: Form) => {
    setForm(next);
    setTampered(undefined);
    setBaseline(undefined);
  };
  const tamper = (next: Form, label: string) => {
    // Changing a copy again still restores to the first original.
    setTampered({ form: tampered?.form ?? form, label });
    setForm(next);
  };
  const restore = () => {
    if (tampered === undefined) return;
    setForm(tampered.form);
    setTampered(undefined);
  };

  return (
    <div className="app">
      <Sidebar page={page} />
      <div className="main">
        <Topbar title={title} heading={heading} form={form} verification={verification} onStartOver={startOver} />
        <main className="page">
          {tampered && page !== "overview" && (
            <div className="tampered">
              <span>You're looking at a tampered copy. {tampered.label}.</span>
              <button type="button" onClick={restore}>
                Restore original
              </button>
            </div>
          )}
          {page === "overview" ? (
            <Overview
              form={form}
              onChange={edit}
              verification={verification}
              data={data}
              compared={compareWith !== undefined}
              tampered={tampered?.label}
              onRestore={restore}
              onChangeCharacter={
                change &&
                (() =>
                  tamper(change.form, `One character changed in ${change.path}: ${change.from} became ${change.to}`))
              }
            />
          ) : page === "lab" ? (
            <TamperLab
              form={form}
              verification={verification}
              onLoad={(next, label) => {
                tamper(next, label);
                location.hash = "overview";
              }}
            />
          ) : report === undefined ? (
            <p className="empty">
              {verification.state === "input-error"
                ? `Check your input: ${verification.error.message}.`
                : "Details appear here once there's a response to check."}
            </p>
          ) : page === "checks" ? (
            <Steps report={report} />
          ) : (
            <>
              <Fields envelope={report.envelope} />
              <Digest signature={report.signature} data={data} />
            </>
          )}
        </main>
        <footer>
          Follows the TAP-13 draft at commit{" "}
          <a href="https://github.com/TapeOutProtocol/TAPs/blob/527477ecb7cf68ee9e86d8292669d57fe1680572/TAPs/TAP-13.md">
            527477e
          </a>
          . Contract signatures (EIP-1271) and TAP-11 authorization aren't checked.
        </footer>
      </div>
    </div>
  );
}
