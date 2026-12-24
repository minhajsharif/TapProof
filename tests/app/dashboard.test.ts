import { describe, expect, it } from "vitest";
import { compareBytes } from "../../src/bytes";
import { EMPTY_FORM, EXAMPLES, readEnvelope } from "../../src/form";
import { changeOneCharacter } from "../../src/tamper";
import { verifyForm } from "../../src/useVerification";

const preimage = async (form: (typeof EXAMPLES)[number]["form"]) => {
  const result = await verifyForm(form);
  if (result.state !== "report" || result.report.signature.status === "not computed") throw new Error("no digest");
  return result.report.signature.digest.preimage;
};
const withResult = (result: unknown) => ({
  ...EMPTY_FORM,
  response: JSON.stringify({ id: "a", ok: true, result, container: "0x", ts: 1, sig: "0x" }),
});

describe.each(EXAMPLES.slice(0, 4))("changing one character of $name", ({ form }) => {
  it("changes exactly one character and fails at the signature", async () => {
    const change = changeOneCharacter(form)!;
    const before = JSON.stringify(readEnvelope(form.response));
    const after = JSON.stringify(readEnvelope(change.form.response));
    expect(after).toHaveLength(before.length);
    expect([...after].filter((c, i) => c !== before[i])).toEqual([change.to]);
    expect(await verifyForm(change.form)).toMatchObject({
      state: "report",
      report: { outcome: "binding failure", signature: { status: "mismatch" } },
    });
  });

  it("changes only bytes of the body hash", async () => {
    const { changed, changedCount } = compareBytes(await preimage(changeOneCharacter(form)!.form), await preimage(form));
    expect(changed).toHaveLength(139);
    expect(changedCount).toBeGreaterThan(20);
    expect(changed.every((c, i) => !c || (i >= 99 && i < 131))).toBe(true);
  });
});

it.each([
  ["text", "ab9!", "result", "9", "8", "ab8!"],
  ["a number", 129, "result", "9", "8", 128],
  ["zero", 0, "result", "0", "1", 1],
  ["a nested value", { a: true, b: [null, "Z"] }, "result.b[1]", "Z", "Y", { a: true, b: [null, "Y"] }],
])("finds a character in %s", (_, result, path, from, to, expected) => {
  const change = changeOneCharacter(withResult(result))!;
  expect(change).toMatchObject({ path, from, to });
  expect(readEnvelope(change.form.response)!.result).toEqual(expected);
});

it.each([[null], [true], [{}], [""], ["…"], [1.5]])("finds nothing to change in %j", (result) => {
  expect(changeOneCharacter(withResult(result))).toBeUndefined();
});

it("counts nothing as changed without a baseline", () => {
  expect(compareBytes("0x0102", undefined)).toMatchObject({ changed: [false, false], changedCount: 0 });
});
