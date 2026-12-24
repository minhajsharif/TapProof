import type { ReactNode } from "react";
import type { VerifyInputError } from "../engine";
import { formatTime, responseTime, type Form } from "../form";

interface Props {
  form: Form;
  onChange: (form: Form) => void;
  error: VerifyInputError | undefined;
}

export function InputPanel({ form, onChange, error }: Props) {
  const set = (name: keyof Form) => (value: string) => onChange({ ...form, [name]: value });
  const problem = (field: VerifyInputError["field"]) => (error?.field === field ? error.message : undefined);
  const ts = responseTime(form.response);
  const time = /^\d+$/.test(form.time.trim()) ? formatTime(Number(form.time)) : undefined;

  return (
    <form className="inputs" onSubmit={(event) => event.preventDefault()}>
      <fieldset className="card">
        <legend>Response you got</legend>
        <Field name="response" label="Response body" value={form.response} onChange={set("response")} rows={12} />
        <Field
          name="httpStatus"
          label="HTTP status"
          optional
          value={form.httpStatus}
          onChange={set("httpStatus")}
          problem={problem("httpStatus")}
          placeholder="200"
        />
      </fieldset>

      <fieldset className="card">
        <legend>Request you sent</legend>
        <p className="hint">Use your own records. Copying these from the response would defeat the check.</p>
        <div className="pair">
          <Field name="id" label="Request id" value={form.id} onChange={set("id")} problem={problem("id")} />
          <Field name="method" label="Method" value={form.method} onChange={set("method")} problem={problem("method")} />
        </div>
        <Field
          name="params"
          label="Params"
          optional
          value={form.params}
          onChange={set("params")}
          problem={problem("params")}
          rows={3}
          placeholder="{}"
        />
      </fieldset>

      <fieldset className="card">
        <legend>Who you expect</legend>
        <Field
          name="container"
          label="Service container"
          value={form.container}
          onChange={set("container")}
          problem={problem("container")}
          placeholder="0x…"
          rows={1}
        />
        <Field
          name="signer"
          label="Signer"
          value={form.signer}
          onChange={set("signer")}
          problem={problem("signer")}
          placeholder="0x…"
          rows={1}
          hint="The address TAP-11 gives for this service. TAPProof doesn't look it up."
        />
      </fieldset>

      <fieldset className="card">
        <legend>When to check</legend>
        <Field
          name="time"
          label="Unix time in seconds"
          optional
          value={form.time}
          onChange={set("time")}
          problem={problem("now")}
          placeholder="Current time"
          hint={time ?? "Leave empty to use the current time."}
        >
          <button type="button" disabled={ts === undefined} onClick={() => set("time")(String(ts))}>
            Use response time
          </button>
        </Field>
        {ts !== undefined && form.time.trim() === String(ts) && (
          <p className="hint">This is the response's own time, so the freshness check will always pass.</p>
        )}
      </fieldset>
    </form>
  );
}

interface FieldProps {
  name: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  optional?: boolean;
  problem?: string | undefined;
  hint?: string;
  placeholder?: string;
  /** Makes it a text area. */
  rows?: number;
  children?: ReactNode;
}

function Field({ name, label, value, onChange, optional, problem, hint, placeholder, rows, children }: FieldProps) {
  const note = problem ?? hint;
  const shared = {
    id: name,
    value,
    placeholder,
    spellCheck: false,
    autoComplete: "off",
    "aria-invalid": problem !== undefined,
    "aria-describedby": note === undefined ? undefined : `${name}-note`,
  };
  return (
    <div className="field">
      <label htmlFor={name}>
        {label}
        {optional && <span className="optional"> optional</span>}
      </label>
      <div className="control">
        {rows === undefined ? (
          <input type="text" {...shared} onChange={(event) => onChange(event.target.value)} />
        ) : (
          <textarea rows={rows} {...shared} onChange={(event) => onChange(event.target.value)} />
        )}
        {children}
      </div>
      {note !== undefined && (
        <p id={`${name}-note`} className={problem === undefined ? "hint" : "problem"}>
          {note}
        </p>
      )}
    </div>
  );
}
