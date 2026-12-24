// Strict JSON parser (TAP-13 §2). Accepts only RFC 8259 text and rejects, while
// parsing, repeated member names and the names __proto__, constructor and
// prototype. JSON.parse cannot be used: it silently keeps the last duplicate.

export type JsonValue = null | boolean | number | string | JsonValue[] | JsonObject;
export type JsonObject = { [name: string]: JsonValue };

export const FORBIDDEN_NAMES: ReadonlySet<string> = new Set(["__proto__", "constructor", "prototype"]);

/** Our own limit, not a protocol rule: it keeps hostile input from overflowing the stack. */
export const MAX_DEPTH = 500;

export type ParseErrorKind = "syntax" | "duplicate-name" | "forbidden-name" | "too-deep";

export class JsonParseError extends Error {
  override name = "JsonParseError";
  constructor(
    readonly kind: ParseErrorKind,
    message: string,
    /** Position in the text, in UTF-16 code units. */
    readonly offset: number,
  ) {
    super(`${message} (at position ${offset})`);
  }
}

const NUMBER = /-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?/y;
const HEX4 = /[0-9a-fA-F]{4}/y;
const ESCAPES: Readonly<Record<string, string>> = {
  '"': '"',
  "\\": "\\",
  "/": "/",
  b: "\b",
  f: "\f",
  n: "\n",
  r: "\r",
  t: "\t",
};

export function parseJson(text: string): JsonValue {
  let pos = 0;

  function fail(message: string, at = pos): never {
    throw new JsonParseError("syntax", message, at);
  }

  function unexpected(expected: string): never {
    return fail(
      pos >= text.length
        ? `Unexpected end of text, expected ${expected}`
        : `Unexpected ${JSON.stringify(text[pos])}, expected ${expected}`,
    );
  }

  function skipWhitespace(): void {
    while (text[pos] === " " || text[pos] === "\t" || text[pos] === "\n" || text[pos] === "\r") pos++;
  }

  function parseString(): string {
    const start = pos;
    pos++; // opening quote
    let out = "";
    for (;;) {
      const char = text[pos];
      if (char === undefined) return fail("Unterminated string", start);
      if (char === '"') {
        pos++;
        return out;
      }
      if (char < " ") return fail("Unescaped control character in string");
      if (char !== "\\") {
        out += char;
        pos++;
        continue;
      }
      const escape = text[pos + 1] ?? "";
      if (escape === "u") {
        HEX4.lastIndex = pos + 2;
        const hex = HEX4.exec(text)?.[0];
        if (hex === undefined) return fail("Invalid \\u escape in string");
        out += String.fromCharCode(Number.parseInt(hex, 16));
        pos += 6;
        continue;
      }
      const plain = ESCAPES[escape];
      if (plain === undefined) return fail("Invalid escape in string");
      out += plain;
      pos += 2;
    }
  }

  function parseArray(depth: number): JsonValue[] {
    const out: JsonValue[] = [];
    pos++; // [
    skipWhitespace();
    if (text[pos] === "]") {
      pos++;
      return out;
    }
    for (;;) {
      out.push(parseValue(depth));
      skipWhitespace();
      if (text[pos] === "]") {
        pos++;
        return out;
      }
      if (text[pos] !== ",") return unexpected('"," or "]"');
      pos++;
    }
  }

  function parseObject(depth: number): JsonObject {
    const out: JsonObject = {};
    const seen = new Set<string>();
    pos++; // {
    skipWhitespace();
    if (text[pos] === "}") {
      pos++;
      return out;
    }
    for (;;) {
      skipWhitespace();
      if (text[pos] !== '"') return unexpected("a member name in double quotes");
      const nameAt = pos;
      const name = parseString();
      if (FORBIDDEN_NAMES.has(name)) {
        throw new JsonParseError("forbidden-name", `Forbidden member name ${JSON.stringify(name)}`, nameAt);
      }
      if (seen.has(name)) {
        throw new JsonParseError("duplicate-name", `Repeated member name ${JSON.stringify(name)}`, nameAt);
      }
      seen.add(name);
      skipWhitespace();
      if (text[pos] !== ":") return unexpected('":"');
      pos++;
      out[name] = parseValue(depth);
      skipWhitespace();
      if (text[pos] === "}") {
        pos++;
        return out;
      }
      if (text[pos] !== ",") return unexpected('"," or "}"');
      pos++;
    }
  }

  function parseValue(depth: number): JsonValue {
    skipWhitespace();
    const char = text[pos];
    if (char === "{" || char === "[") {
      if (depth >= MAX_DEPTH) {
        throw new JsonParseError("too-deep", `Nested deeper than TAPProof's limit of ${MAX_DEPTH} levels`, pos);
      }
      return char === "{" ? parseObject(depth + 1) : parseArray(depth + 1);
    }
    if (char === '"') return parseString();
    if (text.startsWith("true", pos)) {
      pos += 4;
      return true;
    }
    if (text.startsWith("false", pos)) {
      pos += 5;
      return false;
    }
    if (text.startsWith("null", pos)) {
      pos += 4;
      return null;
    }
    NUMBER.lastIndex = pos;
    const number = NUMBER.exec(text)?.[0];
    if (number === undefined) return unexpected("a JSON value");
    pos += number.length;
    // Infinity and -0 are kept on purpose: canonicalJson rejects them (TAP-13 §2).
    return Number(number);
  }

  const value = parseValue(0);
  skipWhitespace();
  if (pos < text.length) return unexpected("end of text");
  return value;
}

export function isJsonObject(value: JsonValue | undefined): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Reads an own member only, so names like "toString" never reach Object.prototype. */
export function member(object: JsonObject, name: string): JsonValue | undefined {
  return Object.hasOwn(object, name) ? object[name] : undefined;
}
