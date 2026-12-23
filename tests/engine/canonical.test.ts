import { describe, expect, it } from "vitest";
import { canonicalJson, CanonicalJsonError, JsonParseError, keccakUtf8, MAX_DEPTH, parseJson } from "../../src/engine";
import tap11 from "../fixtures/tap11/canonical-json.json";
import tap13 from "../fixtures/tap13/canonical-json-extra.json";

interface Case {
  input: string;
  canonical?: string;
  keccak256?: string;
  reject?: string;
}

/** Which rule each official "reject" reason refers to. */
function expectedError(reason: string): { type: typeof JsonParseError | typeof CanonicalJsonError; text: RegExp } {
  if (reason.startsWith("duplicate key")) return { type: JsonParseError, text: /Repeated member name/ };
  if (reason.startsWith("forbidden key")) return { type: JsonParseError, text: /Forbidden member name/ };
  if (reason.startsWith("negative zero")) return { type: CanonicalJsonError, text: /Negative zero/ };
  if (reason.startsWith("integer")) return { type: CanonicalJsonError, text: /beyond 2\^53/ };
  if (reason.startsWith("non-finite")) return { type: CanonicalJsonError, text: /not finite/ };
  if (reason.startsWith("lone UTF-16")) return { type: CanonicalJsonError, text: /surrogate/ };
  throw new Error(`Unmapped fixture reason: ${reason}`);
}

describe.each([
  ["TAP-11 canonical-json.json", tap11.cases as Case[], 13],
  ["TAP-13 canonical-json-extra.json", tap13.cases as Case[], 12],
])("%s", (_name, cases, count) => {
  it("has the expected number of cases", () => expect(cases).toHaveLength(count));

  it.each(cases)("$input", ({ input, canonical, keccak256, reject }) => {
    if (reject !== undefined) {
      const { type, text } = expectedError(reject);
      const run = () => canonicalJson(parseJson(input));
      expect(run).toThrow(type);
      expect(run).toThrow(text);
      return;
    }
    const actual = canonicalJson(parseJson(input));
    expect(actual).toBe(canonical);
    expect(keccakUtf8(actual)).toBe(keccak256);
  });
});

describe("parseJson", () => {
  it.each([
    "null", "true", " false ", "0", "-0", "-1.5e-7", "1E+2", '""', '"\\u00e9\\ud83d\\ude00\\/"', "[]", "{}",
    '[1,[2,{"a":[]}],"x"]', '\t{\r\n"a" : 1 , "toString" : null}\n', '"\u2028\u007f"',
  ])("agrees with JSON.parse on valid text %j", (text) => {
    expect(parseJson(text)).toEqual(JSON.parse(text));
  });

  it.each([
    "", " ", "{", "[", "[1,]", '{"a":1,}', "{a:1}", "{'a':1}", '{"a" 1}', '{"a":}', "[1 2]", "01", "+1", ".5", "1.",
    "1e", "-", "NaN", "Infinity", "undefined", "tru", "nulll", '"', '"\\x"', '"\\u12g4"', '"\\', '"a\nb"', '"\t"',
    "1 2", "{} {}", "// c\n1", "\ufeff{}", "\u00a01", "[,1]",
  ])("rejects invalid text %j, as JSON.parse does", (text) => {
    expect(() => JSON.parse(text)).toThrow();
    expect(() => parseJson(text)).toThrow(JsonParseError);
  });

  it("allows the same name in different objects", () => {
    expect(parseJson('[{"a":1},{"a":{"a":2}}]')).toEqual([{ a: 1 }, { a: { a: 2 } }]);
  });

  it("reports nesting beyond the limit instead of overflowing the stack", () => {
    expect(() => parseJson("[".repeat(MAX_DEPTH) + "]".repeat(MAX_DEPTH))).not.toThrow();
    expect(() => parseJson("[".repeat(100_000))).toThrow(/limit/);
  });

  it("reports where the problem is", () => {
    expect(() => parseJson('{"a":1,"a":2}')).toThrow(/position 7/);
    expect(() => canonicalJson(parseJson('{"a":[0,{"b":-0}]}'))).toThrow(/\$\.a\[1\]\.b/);
  });
});
