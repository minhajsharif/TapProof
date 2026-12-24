// The tampering lab: single changes to a form that is known to pass.

import { isJsonObject, member, parseSignature, type JsonObject, type JsonValue } from "./engine";
import { readEnvelope, type Form } from "./form";

const N = 0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141n;
const OTHER_ADDRESS = `0x${"1".repeat(40)}`;

export interface Tamper {
  name: string;
  why: string;
  apply: (form: Form, envelope: JsonObject) => Form;
}

const write = (form: Form, envelope: JsonObject): Form => ({ ...form, response: JSON.stringify(envelope, null, 2) });
const bodyName = (envelope: JsonObject) => (member(envelope, "ok") === true ? "result" : "error");
const mark = (value: JsonValue): JsonValue =>
  isJsonObject(value) ? { ...value, tampered: member(value, "tampered") !== true } : value === "tampered" ? "changed" : "tampered";
/** Another valid method name, still within 64 characters. */
const otherMethod = (method: string) => method.slice(0, 63) + (method[63] === "_" ? "x" : "_");

/** The same signature with s replaced by n - s and v swapped. */
function highS(sig: string): string {
  const { r, s, v } = parseSignature(sig);
  return `${r}${(N - BigInt(s)).toString(16).padStart(64, "0")}${v === 27 ? "1c" : "1b"}`;
}

export const TAMPER_GROUPS: { title: string; tampers: Tamper[] }[] = [
  {
    title: "Someone changes the response",
    tampers: [
      {
        name: "Change the result or error",
        why: "The body is hashed into the digest.",
        apply: (form, envelope) => {
          const name = bodyName(envelope);
          return write(form, { ...envelope, [name]: mark(envelope[name]!) });
        },
      },
      {
        name: "Swap success and error",
        why: "ok is one of the signed bytes, so a signed error can't be passed off as a result.",
        apply: (form, envelope) => {
          const from = bodyName(envelope);
          const { [from]: body, ...rest } = envelope;
          return write(form, { ...rest, ok: from === "error", [from === "error" ? "result" : "error"]: body! });
        },
      },
      {
        name: "Move the timestamp by one second",
        why: "ts is signed. One second is still fresh, so only the signature catches it.",
        apply: (form, envelope) => {
          const ts = envelope.ts as number;
          return write(form, { ...envelope, ts: ts > 0 ? ts - 1 : 1 });
        },
      },
      {
        name: "Answer with another id",
        why: "The id is compared with yours before the signature is looked at.",
        apply: (form, envelope) => write(form, { ...envelope, id: `${form.id}-other` }),
      },
      {
        name: "Claim another container",
        why: "The container is compared with the one you expect.",
        apply: (form, envelope) => write(form, { ...envelope, container: OTHER_ADDRESS }),
      },
      {
        name: "Repeat a member",
        why: "Two parsers could disagree about which value counts, so the text is refused outright.",
        apply: (form) => ({ ...form, response: form.response.replace("{", '{ "ok": false,') }),
      },
    ],
  },
  {
    title: "Someone changes the signature",
    tampers: [
      {
        name: "Alter one digit",
        why: "It then recovers to a different address, or to none at all.",
        apply: (form, envelope) => {
          const sig = envelope.sig as string;
          return write(form, { ...envelope, sig: sig.slice(0, 65) + (sig[65] === "0" ? "1" : "0") + sig.slice(66) });
        },
      },
      {
        name: "Use the high-s twin",
        why: "It recovers the same address, but TAP-13 allows only one valid form per signature.",
        apply: (form, envelope) => write(form, { ...envelope, sig: highS(envelope.sig as string) }),
      },
      {
        name: "Remove it",
        why: "Without a signature it isn't an envelope. That's a transport failure, not a bad signature.",
        apply: (form, { sig: _sig, ...rest }) => write(form, rest),
      },
    ],
  },
  {
    title: "The answer belongs to something else",
    tampers: [
      {
        name: "You sent other params",
        why: "The request hash is built from what you sent, not from what the provider says.",
        apply: (form) => ({ ...form, params: JSON.stringify(mark(readEnvelope(form.params) ?? {})) }),
      },
      {
        name: "You called another method",
        why: "The method is part of the request hash.",
        apply: (form) => ({ ...form, method: otherMethod(form.method.trim()) }),
      },
      {
        name: "You expected another signer",
        why: "The signature is genuine, but it isn't by the address you trust.",
        apply: (form) => ({ ...form, signer: OTHER_ADDRESS }),
      },
      {
        name: "It arrives 301 seconds late",
        why: "The signature still matches. The default window is 300 seconds.",
        apply: (form, envelope) => ({ ...form, time: String((envelope.ts as number) + 301) }),
      },
    ],
  },
  {
    title: "Changes that still pass",
    tampers: [
      {
        name: "Change block",
        why: "block isn't signed, so nothing detects this. Don't rely on it.",
        apply: (form, envelope) => write(form, { ...envelope, block: envelope.block === 1 ? 2 : 1 }),
      },
      {
        name: "Reorder and reformat",
        why: "Hashes use canonical JSON, so member order and spacing don't matter.",
        apply: (form, envelope) => ({
          ...form,
          response: JSON.stringify(Object.fromEntries(Object.entries(envelope).reverse())),
        }),
      },
    ],
  },
];

export interface CharacterChange {
  form: Form;
  /** Where the character is, such as result.holder. */
  path: string;
  from: string;
  to: string;
}

/** Changes the last letter or digit of the first text or number in the body. Undefined when there is none. */
export function changeOneCharacter(form: Form): CharacterChange | undefined {
  const envelope = readEnvelope(form.response);
  if (envelope === undefined) return undefined;
  const name = bodyName(envelope);
  const body = member(envelope, name);
  const change = body === undefined ? undefined : changeIn(body, name);
  if (change === undefined) return undefined;
  const { value, ...rest } = change;
  return { ...rest, form: write(form, { ...envelope, [name]: value }) };
}

function changeIn(
  value: JsonValue,
  path: string,
): { value: JsonValue; path: string; from: string; to: string } | undefined {
  if (typeof value === "string") {
    const at = value.search(/[0-9a-z][^0-9a-z]*$/i);
    if (at === -1) return undefined;
    const from = value[at]!;
    const to = nextCharacter(from);
    return { value: value.slice(0, at) + to + value.slice(at + 1), path, from, to };
  }
  if (typeof value === "number" && Number.isSafeInteger(value)) {
    const text = String(value);
    const from = text.at(-1)!;
    // Stays within one digit, so 9 becomes 8 and never 10.
    const to = from === "9" ? "8" : String(Number(from) + 1);
    return { value: Number(text.slice(0, -1) + to), path, from, to };
  }
  if (typeof value !== "object" || value === null) return undefined;
  for (const [key, inner] of Object.entries(value)) {
    const change = changeIn(inner, Array.isArray(value) ? `${path}[${key}]` : `${path}.${key}`);
    if (change === undefined) continue;
    return {
      ...change,
      value: Array.isArray(value)
        ? value.map((item, index) => (index === Number(key) ? change.value : item))
        : { ...value, [key]: change.value },
    };
  }
  return undefined;
}

function nextCharacter(character: string): string {
  if (character === "9" || character === "z" || character === "Z") {
    return String.fromCharCode(character.charCodeAt(0) - 1);
  }
  return String.fromCharCode(character.charCodeAt(0) + 1);
}
