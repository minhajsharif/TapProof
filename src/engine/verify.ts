// Client verification: the seven ordered steps of TAP-13 §8.
//
// `outcome` always follows the spec: the first step that decides wins. `signature`
// is extra information for debugging, worked out even when an earlier step has
// already stopped, for example for a genuine answer that is only too old.

import type { Hex } from "viem";
import { canonicalJson, CanonicalJsonError } from "./canonical";
import { computeDigest, isAddress, isTimestamp, type DigestParts } from "./digest";
import { isJsonObject, JsonParseError, member, parseJson, type JsonObject, type JsonValue } from "./parse";
import { parseSignature, recoverSigner, SignatureError, type SignatureErrorKind } from "./signature";

export const MAX_BODY_BYTES = 1_048_576;
export const DEFAULT_MAX_SKEW = 300;

const METHOD = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/;
const ERROR_CODES: ReadonlySet<string> = new Set([
  "PAYMENT_REQUIRED",
  "BAD_VOUCHER",
  "METHOD_NOT_FOUND",
  "BAD_REQUEST",
  "INTERNAL",
  "TOOLS_CHANGED",
]);
const ENVELOPE_MEMBERS: ReadonlySet<string> = new Set([
  "id",
  "ok",
  "result",
  "error",
  "container",
  "ts",
  "block",
  "sig",
]);

export interface VerifyInput {
  /** The service container the client resolved. */
  container: string;
  /** The signer to compare with. TAPProof does not check that TAP-11 authorises it. */
  signer: string;
  /** What the client itself sent. Never copy these from the response. */
  request: {
    id: string;
    method: string;
    /** JSON text, so it goes through the strict parser. Leave out when no params were sent. */
    params?: string | undefined;
  };
  /** The response body, as text. */
  response: string;
  httpStatus?: number | undefined;
  /** Unix time in seconds to check freshness against. Defaults to the current time. */
  now?: number | undefined;
  maxSkew?: number | undefined;
}

export type Outcome =
  | "accepted result"
  | "accepted error"
  | "own request malformed"
  | "binding failure"
  | "transport failure"
  | "rate limited";

export type StepStatus =
  /** The check passed and verification went on. */
  | "passed"
  /** The check could not be made because an optional input was not given. */
  | "skipped"
  /** This step decided the outcome. */
  | "decided"
  | "not reached";

export interface Step {
  number: number;
  title: string;
  status: StepStatus;
  detail: string;
}

export type SignatureCheck =
  | { status: "match"; recovered: Hex; digest: DigestParts }
  | { status: "mismatch"; recovered: Hex; digest: DigestParts }
  | { status: "malformed"; kind: SignatureErrorKind; reason: string; digest: DigestParts }
  | { status: "not computed"; reason: string };

export interface VerifyReport {
  outcome: Outcome;
  reason: string;
  steps: Step[];
  /** Checked against the client's own request values, whatever the outcome. */
  signature: SignatureCheck;
  /** The parsed response, when it is a JSON object with a string `sig`. */
  envelope?: JsonObject;
  /** Things worth knowing that do not change the outcome. */
  notes: string[];
}

/** The caller's own values are unusable, so nothing can be said about the response. */
export class VerifyInputError extends Error {
  override name = "VerifyInputError";
  constructor(
    readonly field: "container" | "signer" | "id" | "method" | "params" | "httpStatus" | "now" | "maxSkew",
    message: string,
  ) {
    super(message);
  }
}

const STEP_TITLES = [
  "Not rate limited",
  "Response is a signed envelope",
  "Not a refusal of a malformed request",
  "Envelope matches the request",
  "Timestamp is fresh",
  "Signature is by the expected signer",
  "Accepted",
] as const;

export async function verifyResponse(input: VerifyInput): Promise<VerifyReport> {
  const { container, signer, response, httpStatus } = input;
  const { id, method } = input.request;
  const now = input.now ?? Math.floor(Date.now() / 1000);
  const maxSkew = input.maxSkew ?? DEFAULT_MAX_SKEW;

  if (!isAddress(container)) throw new VerifyInputError("container", "Container must be 0x and 40 hex digits");
  if (!isAddress(signer)) throw new VerifyInputError("signer", "Signer must be 0x and 40 hex digits");
  if (!METHOD.test(method)) {
    throw new VerifyInputError("method", "Method must be 1 to 64 letters, digits or _, and not start with a digit");
  }
  if (httpStatus !== undefined && !(Number.isInteger(httpStatus) && httpStatus >= 100 && httpStatus <= 599)) {
    throw new VerifyInputError("httpStatus", "HTTP status must be a whole number from 100 to 599");
  }
  if (!Number.isFinite(now)) throw new VerifyInputError("now", "Time must be a number of seconds");
  if (!Number.isFinite(maxSkew) || maxSkew < 0) {
    throw new VerifyInputError("maxSkew", "Allowed clock difference must be zero or more seconds");
  }

  // A bad id or params is not an error yet: step 3 exists to explain exactly that case.
  const own = readOwnRequest(id, input.request.params);

  const steps: Step[] = [];
  const notes: string[] = [];
  let envelope: JsonObject | undefined;
  let signature: SignatureCheck = { status: "not computed", reason: "There is no envelope to check" };

  const pass = (detail: string, status: StepStatus = "passed"): void => {
    steps.push({ number: steps.length + 1, title: STEP_TITLES[steps.length]!, status, detail });
  };
  const decide = (outcome: Outcome, reason: string): VerifyReport => {
    pass(reason, "decided");
    while (steps.length < STEP_TITLES.length) pass("", "not reached");
    return { outcome, reason, steps, signature, notes, ...(envelope && { envelope }) };
  };

  // Step 1
  if (httpStatus === 429) {
    return decide("rate limited", "HTTP 429 means rate limited, whatever the body says. These answers are never signed");
  }
  if (httpStatus === undefined) pass("No HTTP status given. If it was 429, the outcome is rate limited", "skipped");
  else pass(`HTTP status is ${httpStatus}`);

  // Step 2
  const size = new TextEncoder().encode(response).length;
  if (size > MAX_BODY_BYTES) {
    return decide("transport failure", `Response is ${size} bytes, over the limit of ${MAX_BODY_BYTES}`);
  }
  let parsed: JsonValue;
  try {
    parsed = parseJson(response);
  } catch (error) {
    if (!(error instanceof JsonParseError)) throw error;
    return decide("transport failure", `Response is not acceptable JSON: ${error.message}`);
  }
  if (!isJsonObject(parsed)) return decide("transport failure", "Response is JSON but not an object");
  const sig = member(parsed, "sig");
  if (typeof sig !== "string") {
    return decide("transport failure", "Response has no text member sig, so it is unsigned and nothing in it can be trusted");
  }
  envelope = parsed;
  pass("Response is a JSON object with a sig");

  const ok = member(envelope, "ok");
  const ts = member(envelope, "ts");
  const body = typeof ok === "boolean" ? member(envelope, ok ? "result" : "error") : undefined;
  const checkSignature = (checkId: string, params: JsonObject): Promise<SignatureCheck> =>
    signatureCheck({ container, signer, id: checkId, method, params, ok, body, ts, sig });

  if (own.problem === undefined) signature = await checkSignature(id, own.params);
  else signature = { status: "not computed", reason: own.problem.message };
  addNotes(envelope, sig, notes);

  // Step 3
  const code = isJsonObject(body) ? member(body, "code") : undefined;
  if (ok === false && code === "BAD_REQUEST") {
    // Bound to an empty id (binding rule 1) or to the client's own id (rule 2).
    for (const boundId of new Set(["", id])) {
      if (!boundId.isWellFormed()) continue;
      const refusal = await checkSignature(boundId, {});
      if (refusal.status !== "match") continue;
      signature = refusal;
      if (boundId === "") {
        notes.push(
          "This refusal is signed over an empty id, so it is not tied to your particular request. Anyone on the network path could have swapped it in",
        );
      }
      return decide(
        "own request malformed",
        `The expected signer refused the request as malformed, signed over ${boundId === "" ? "an empty id" : "your id"} and empty params`,
      );
    }
    pass("It is a BAD_REQUEST error, but not one signed as a refusal of a malformed request");
  } else {
    pass("It is not a BAD_REQUEST error");
  }
  if (own.problem !== undefined) throw own.problem;

  // Step 4
  const mismatch = bindingProblem(envelope, id, container);
  if (mismatch !== undefined) return decide("binding failure", mismatch);
  pass("id, ok, result or error, container and ts are all as required");

  // Step 5
  const age = now - (ts as number);
  const skew = `${Math.abs(age)} seconds ${age >= 0 ? "old" : "in the future"}`;
  if (Math.abs(age) > maxSkew) {
    return decide("binding failure", `Response is ${skew}; at most ${maxSkew} is allowed`);
  }
  pass(age === 0 ? "Response time equals the time checked against" : `Response is ${skew}, within ${maxSkew}`);

  // Step 6
  if (signature.status === "not computed" || signature.status === "malformed") {
    return decide("binding failure", signature.reason);
  }
  if (signature.status === "mismatch") {
    return decide(
      "binding failure",
      `Signature recovers to ${signature.recovered}, not the expected signer. Either another key signed it or a signed value differs`,
    );
  }
  pass(`Signature recovers to the expected signer ${signature.recovered}`);

  // Step 7
  return ok === true
    ? decide("accepted result", "The expected signer signed this result for this request")
    : decide("accepted error", "The expected signer signed this error for this request");
}

function readOwnRequest(
  id: string,
  paramsText: string | undefined,
): { params: JsonObject; problem?: undefined } | { problem: VerifyInputError } {
  if (id.length < 1 || id.length > 128) {
    return { problem: new VerifyInputError("id", "Your request id must be 1 to 128 UTF-16 code units long") };
  }
  if (!id.isWellFormed()) {
    return { problem: new VerifyInputError("id", "Your request id contains an unpaired UTF-16 surrogate") };
  }
  if (paramsText === undefined) return { params: {} };
  try {
    const params = parseJson(paramsText);
    if (!isJsonObject(params)) {
      return { problem: new VerifyInputError("params", "Your request params must be a JSON object") };
    }
    canonicalJson(params, "params");
    return { params };
  } catch (error) {
    if (error instanceof JsonParseError || error instanceof CanonicalJsonError) {
      return { problem: new VerifyInputError("params", `Your request params cannot be used: ${error.message}`) };
    }
    throw error;
  }
}

/** Step 4 of §8. */
function bindingProblem(envelope: JsonObject, id: string, container: string): string | undefined {
  const envelopeId = member(envelope, "id");
  if (envelopeId !== id) {
    return envelopeId === undefined
      ? "Envelope has no id"
      : `Envelope id ${JSON.stringify(envelopeId)} is not the id you sent, ${JSON.stringify(id)}`;
  }
  const ok = member(envelope, "ok");
  if (typeof ok !== "boolean") return "Envelope ok is missing or not true or false";
  // §4: each is present exactly when ok calls for it, so the other must be absent.
  const [required, excluded] = ok ? ["result", "error"] : ["error", "result"];
  if (!Object.hasOwn(envelope, required!)) return `Envelope has ok ${ok} but no ${required}`;
  if (Object.hasOwn(envelope, excluded!)) return `Envelope has ok ${ok} but also carries ${excluded}`;
  const envelopeContainer = member(envelope, "container");
  if (!isAddress(envelopeContainer)) return "Envelope container is missing or not 0x and 40 hex digits";
  if (envelopeContainer.toLowerCase() !== container.toLowerCase()) {
    return `Envelope container ${envelopeContainer} is not the expected ${container}`;
  }
  if (!isTimestamp(member(envelope, "ts"))) return "Envelope ts is missing or not an integer from 0 to 2^53 - 1";
  return undefined;
}

async function signatureCheck(values: {
  container: Hex;
  signer: Hex;
  id: string;
  method: string;
  params: JsonObject;
  ok: JsonValue | undefined;
  body: JsonValue | undefined;
  ts: JsonValue | undefined;
  sig: string;
}): Promise<SignatureCheck> {
  const { container, signer, id, method, params, ok, body, ts, sig } = values;
  if (typeof ok !== "boolean") return { status: "not computed", reason: "Envelope ok is not true or false" };
  if (body === undefined) return { status: "not computed", reason: "Envelope has no body matching ok" };
  if (!isTimestamp(ts)) return { status: "not computed", reason: "Envelope ts is not usable" };

  let digest: DigestParts;
  try {
    digest = computeDigest({ container, id, method, params, ok, body, ts });
  } catch (error) {
    if (!(error instanceof CanonicalJsonError)) throw error;
    return { status: "not computed", reason: `Envelope body has no canonical form: ${error.message}` };
  }
  try {
    const recovered = await recoverSigner(digest.eip191Digest, sig);
    const status = recovered.toLowerCase() === signer.toLowerCase() ? "match" : "mismatch";
    return { status, recovered, digest };
  } catch (error) {
    if (!(error instanceof SignatureError)) throw error;
    return { status: "malformed", kind: error.kind, reason: error.message, digest };
  }
}

function addNotes(envelope: JsonObject, sig: string, notes: string[]): void {
  if (Object.hasOwn(envelope, "block")) {
    notes.push("block is not signed. Anyone on the network path could have changed it");
  }
  const extra = Object.keys(envelope).filter((name) => !ENVELOPE_MEMBERS.has(name));
  if (extra.length > 0) {
    notes.push(`Not part of a TAP-13 envelope and not signed: ${extra.map((name) => JSON.stringify(name)).join(", ")}`);
  }
  if (member(envelope, "ok") === false) {
    const error = member(envelope, "error");
    const code = isJsonObject(error) ? member(error, "code") : undefined;
    if (isJsonObject(error)) {
      const data = member(error, "data");
      if (typeof code !== "string" || typeof member(error, "message") !== "string") {
        notes.push("error should have a text code and a text message (TAP-13 §4)");
      }
      if (data !== undefined && !isJsonObject(data)) notes.push("error.data should be an object (TAP-13 §6)");
    } else if (error !== undefined) {
      notes.push("error should be an object (TAP-13 §4)");
    }
    if (typeof code === "string" && !ERROR_CODES.has(code)) {
      notes.push(`Error code ${JSON.stringify(code)} is not in the TAP-13 list. Treat it as an error, never as a result`);
    }
  }
  try {
    const { rawV, v } = parseSignature(sig);
    if (rawV !== v) notes.push(`Signature v was sent as ${rawV} and read as ${v}. Signers must send 27 or 28`);
  } catch (error) {
    if (!(error instanceof SignatureError)) throw error; // reported by the signature check
  }
}
