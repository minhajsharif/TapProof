// Canonical JSON (TAP-11 §6): RFC 8785 plus the values that have no canonical form.
// Repeated names (item 1) can only be seen in the text, so parseJson rejects those.

import { FORBIDDEN_NAMES, type JsonValue } from "./parse";

export class CanonicalJsonError extends Error {
  override name = "CanonicalJsonError";
  constructor(
    message: string,
    /** Where the value is, for example $.items[2].price */
    readonly path: string,
  ) {
    super(`${message} at ${path}`);
  }
}

export function canonicalJson(value: JsonValue, path = "$"): string {
  if (value === null || typeof value === "boolean") return String(value);
  if (typeof value === "string") return canonicalString(value, path);
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new CanonicalJsonError("Number is not finite", path);
    if (Object.is(value, -0)) throw new CanonicalJsonError("Negative zero", path);
    if (Number.isInteger(value) && !Number.isSafeInteger(value)) {
      throw new CanonicalJsonError("Integer is beyond 2^53 - 1 (send it as a string instead)", path);
    }
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item, index) => canonicalJson(item, `${path}[${index}]`)).join(",")}]`;
  }
  // The default sort compares UTF-16 code units, as RFC 8785 requires. Members are
  // written out directly because JS objects always list integer-like names first.
  const members = Object.keys(value)
    .sort()
    .map((name) => {
      const memberPath = `${path}.${name}`;
      if (FORBIDDEN_NAMES.has(name)) throw new CanonicalJsonError("Forbidden member name", memberPath);
      return `${canonicalString(name, memberPath)}:${canonicalJson(value[name]!, memberPath)}`;
    });
  return `{${members.join(",")}}`;
}

function canonicalString(value: string, path: string): string {
  if (!value.isWellFormed()) throw new CanonicalJsonError("Unpaired UTF-16 surrogate", path);
  return JSON.stringify(value);
}
