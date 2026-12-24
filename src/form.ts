// The form as the user types it, and how it becomes engine input.

import { cases, container, signerAddress } from "../tests/fixtures/tap13/envelope.json";
import { isJsonObject, isTimestamp, member, parseJson, type JsonObject, type VerifyInput } from "./engine";

export interface Form {
  id: string;
  method: string;
  params: string;
  container: string;
  signer: string;
  response: string;
  httpStatus: string;
  /** Unix seconds, or empty for the current time. */
  time: string;
}

export const EMPTY_FORM: Form = {
  id: "",
  method: "",
  params: "",
  container: "",
  signer: "",
  response: "",
  httpStatus: "",
  time: "",
};

const EXAMPLE_NAMES = [
  "Result, no params",
  "Result, with params",
  "Signed error",
  "Params in another order",
  "Refusal of a malformed request",
];

/** The five official TAP-13 envelopes, checked at the time each one was signed. */
export const EXAMPLES: { name: string; form: Form }[] = cases.map((c, index) => ({
  name: EXAMPLE_NAMES[index] ?? c.name,
  form: {
    // The last case is signed over an empty id because the request was unreadable. The sender still had an id.
    id: c.id || "req-5",
    method: c.method,
    params: JSON.stringify(c.params),
    container,
    signer: signerAddress,
    response: JSON.stringify(
      { id: c.id, ok: c.ok, [c.ok ? "result" : "error"]: c.body, container, ts: c.ts, sig: c.sig },
      null,
      2,
    ),
    httpStatus: "",
    time: String(c.ts),
  },
}));

/** Text that is not a whole number becomes NaN, which the engine reports against the right field. */
function wholeNumber(text: string): number | undefined {
  const trimmed = text.trim();
  if (trimmed === "") return undefined;
  return /^\d+$/.test(trimmed) ? Number(trimmed) : Number.NaN;
}

export function toInput(form: Form): VerifyInput {
  return {
    container: form.container.trim(),
    signer: form.signer.trim(),
    request: {
      id: form.id,
      method: form.method.trim(),
      params: form.params.trim() === "" ? undefined : form.params,
    },
    response: form.response,
    httpStatus: wholeNumber(form.httpStatus),
    now: wholeNumber(form.time),
  };
}

export function readEnvelope(response: string): JsonObject | undefined {
  try {
    const value = parseJson(response);
    return isJsonObject(value) ? value : undefined;
  } catch {
    return undefined;
  }
}

export function responseTime(response: string): number | undefined {
  const envelope = readEnvelope(response);
  const ts = envelope && member(envelope, "ts");
  return isTimestamp(ts) ? ts : undefined;
}

export function formatTime(seconds: number): string | undefined {
  const date = new Date(seconds * 1000);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString().replace("T", " ").replace(".000Z", " UTC");
}
