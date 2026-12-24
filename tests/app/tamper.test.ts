import { describe, expect, it } from "vitest";
import { EMPTY_FORM, EXAMPLES, readEnvelope, responseTime, toInput } from "../../src/form";
import { TAMPER_GROUPS } from "../../src/tamper";
import { verifyForm } from "../../src/useVerification";

const OUTCOMES = ["accepted result", "accepted result", "accepted error", "accepted result", "own request malformed"];

it.each(EXAMPLES.map((example, index) => ({ ...example, outcome: OUTCOMES[index] })))(
  "example $name gives $outcome",
  async ({ form, outcome }) => {
    expect(await verifyForm(form)).toMatchObject({ state: "report", report: { outcome } });
  },
);

/** Outcome and deciding step for each change. "same" means it is accepted as before. */
const EXPECTED: Record<string, [string, number]> = {
  "Change the result or error": ["binding failure", 6],
  "Swap success and error": ["binding failure", 6],
  "Move the timestamp by one second": ["binding failure", 6],
  "Answer with another id": ["binding failure", 4],
  "Claim another container": ["binding failure", 4],
  "Repeat a member": ["transport failure", 2],
  "Alter one digit": ["binding failure", 6],
  "Use the high-s twin": ["binding failure", 6],
  "Remove it": ["transport failure", 2],
  "You sent other params": ["binding failure", 6],
  "You called another method": ["binding failure", 6],
  "You expected another signer": ["binding failure", 6],
  "It arrives 301 seconds late": ["binding failure", 5],
  "Change block": ["same", 7],
  "Reorder and reformat": ["same", 7],
};
const tampers = TAMPER_GROUPS.flatMap((group) => group.tampers);

describe.each(EXAMPLES.slice(0, 4))("tampering with $name", ({ form }) => {
  it("covers every change", () => expect(tampers.map((t) => t.name)).toEqual(Object.keys(EXPECTED)));

  it.each(tampers)("$name", async ({ name, apply }) => {
    const before = await verifyForm(form);
    const after = await verifyForm(apply(form, readEnvelope(form.response)!));
    if (before.state !== "report" || after.state !== "report") throw new Error("expected reports");
    const [outcome, step] = EXPECTED[name]!;
    expect(after.report.outcome).toBe(outcome === "same" ? before.report.outcome : outcome);
    expect(after.report.steps.find((s) => s.status === "decided")?.number).toBe(step);
    if (name === "Use the high-s twin") expect(after.report.signature).toMatchObject({ kind: "high-s" });
    if (name.startsWith("It arrives")) expect(after.report.signature.status).toBe("match");
  });
});

describe("form", () => {
  it("has nothing to verify while the response is empty", async () => {
    expect(await verifyForm(EMPTY_FORM)).toEqual({ state: "empty" });
  });

  it("trims addresses but never the request id", () => {
    const input = toInput({ ...EXAMPLES[0]!.form, id: " a ", signer: " 0x1 ", params: " " });
    expect(input).toMatchObject({ signer: "0x1", request: { id: " a ", params: undefined } });
  });

  it.each([
    ["httpStatus", { httpStatus: "ok" }],
    ["now", { time: "1e9" }],
  ])("reports a bad %s against its field", async (field, change) => {
    expect(await verifyForm({ ...EXAMPLES[0]!.form, ...change })).toMatchObject({ state: "input-error", error: { field } });
  });

  it("reads the response time only when it is usable", () => {
    expect(responseTime(EXAMPLES[0]!.form.response)).toBe(1_789_000_000);
    expect(responseTime('{"ts":"1"}')).toBeUndefined();
    expect(responseTime("nope")).toBeUndefined();
  });
});
