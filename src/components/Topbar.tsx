import type { RefObject } from "react";
import { EMPTY_FORM, EXAMPLES, type Form } from "../form";
import type { Verification } from "../useVerification";
import { verdictOf } from "./Outcome";

interface Props {
  title: string;
  heading: RefObject<HTMLHeadingElement | null>;
  form: Form;
  verification: Verification;
  onStartOver: (form: Form) => void;
}

export function Topbar({ title, heading, form, verification, onStartOver }: Props) {
  const example = EXAMPLES.findIndex((e) => e.form === form);
  const { text, tone } = verdictOf(verification);
  return (
    <header className="topbar">
      <h1 ref={heading} tabIndex={-1}>
        {title}
      </h1>
      <div className="toolbar">
        <label htmlFor="example">Official example</label>
        <select
          id="example"
          value={example}
          onChange={(event) => {
            const chosen = EXAMPLES[Number(event.target.value)];
            if (chosen) onStartOver(chosen.form);
          }}
        >
          {example === -1 && <option value={-1}>Your own input</option>}
          {EXAMPLES.map(({ name }, index) => (
            <option key={name} value={index}>
              {name}
            </option>
          ))}
        </select>
        <button type="button" onClick={() => onStartOver(EMPTY_FORM)}>
          Clear
        </button>
      </div>
      <a className={`pill ${tone}`} href="#overview">
        {text}
      </a>
    </header>
  );
}
