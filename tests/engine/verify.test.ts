import { keccak256, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { describe, expect, it } from "vitest";
import {
  computeDigest,
  MAX_BODY_BYTES,
  verifyResponse,
  type JsonObject,
  type JsonValue,
  type VerifyInput,
  type VerifyReport,
} from "../../src/engine";
import fixture from "../fixtures/tap13/envelope.json";

// The fixture's published test key. It has no other use.
const account = privateKeyToAccount(fixture.signerKey as Hex);
const container = fixture.container as Hex;
const other = "0x1111111111111111111111111111111111111111";
const now = 1_789_000_000;

interface Signed {
  id: string;
  method: string;
  params: JsonObject;
  ok: boolean;
  body: JsonValue;
  ts: number;
}
const request = { id: "req-1", method: "getPrice", params: { token: "TAPE" } };
const good: Signed = { ...request, ok: true, body: { price: "10" }, ts: now };

/** Signs `signed`, then builds the envelope a provider would send. `change` alters it afterwards. */
async function envelope(signed: Partial<Signed> = {}, change: Record<string, unknown> = {}): Promise<string> {
  const s = { ...good, ...signed };
  const sig = await account.signMessage({ message: { raw: computeDigest({ ...s, container }).digest } });
  return JSON.stringify({ id: s.id, ok: s.ok, [s.ok ? "result" : "error"]: s.body, container, ts: s.ts, sig, ...change });
}

function verify(response: string, change: Partial<VerifyInput> = {}): Promise<VerifyReport> {
  return verifyResponse({
    container,
    signer: account.address,
    request: { id: request.id, method: request.method, params: JSON.stringify(request.params) },
    response,
    httpStatus: 200,
    now,
    ...change,
  });
}

function expectDecided(report: VerifyReport, outcome: string, step: number): void {
  expect(report.outcome).toBe(outcome);
  expect(report.steps.map((s) => s.number)).toEqual([1, 2, 3, 4, 5, 6, 7]);
  expect(report.steps.findIndex((s) => s.status === "decided") + 1).toBe(step);
  expect(report.steps.slice(step).every((s) => s.status === "not reached")).toBe(true);
}

describe("step 1: rate limiting", () => {
  it("treats 429 as rate limited even with a valid envelope", async () => {
    const report = await verify(await envelope(), { httpStatus: 429 });
    expectDecided(report, "rate limited", 1);
    expect(report.signature.status).toBe("not computed");
  });

  it("marks the step skipped when no status is given", async () => {
    const report = await verify(await envelope(), { httpStatus: undefined });
    expectDecided(report, "accepted result", 7);
    expect(report.steps[0]!.status).toBe("skipped");
  });
});

describe("step 2: transport", () => {
  it.each([
    ["an HTML page", "<html>502</html>"],
    ["an array", "[]"],
    ["no sig", '{"ok":true}'],
    ["a sig that is not text", '{"sig":1}'],
    ["a repeated name", '{"sig":"0x","ok":true,"ok":false}'],
    ["a forbidden name", '{"sig":"0x","result":{"__proto__":1}}'],
  ])("%s is a transport failure", async (_name, text) => {
    expectDecided(await verify(text), "transport failure", 2);
  });

  it("measures the 1 MiB limit in UTF-8 bytes", async () => {
    const text = await envelope();
    const room = MAX_BODY_BYTES - text.length;
    expectDecided(await verify(text + " ".repeat(room)), "accepted result", 7);
    expectDecided(await verify(text + " ".repeat(room + 1)), "transport failure", 2);
    const wide = `"${"é".repeat(MAX_BODY_BYTES / 2)}"`;
    expect(wide.length).toBeLessThan(MAX_BODY_BYTES);
    expect((await verify(wide)).reason).toMatch(/over the limit/);
  });
});

describe("step 3: refusals of a malformed request", () => {
  const refusal = { ok: false, body: { code: "BAD_REQUEST", message: "no" }, params: {} };

  it("recognises one signed over an empty id, without checking its age", async () => {
    const report = await verify(await envelope({ ...refusal, id: "", ts: 5 }));
    expectDecided(report, "own request malformed", 3);
    expect(report.signature.status).toBe("match");
    expect(report.notes.join()).toMatch(/not tied to your particular request/);
  });

  it("recognises one signed over the client's id and empty params", async () => {
    expectDecided(await verify(await envelope(refusal)), "own request malformed", 3);
  });

  it("treats BAD_REQUEST signed over the real params as an accepted error", async () => {
    expectDecided(await verify(await envelope({ ...refusal, params: request.params })), "accepted error", 7);
  });

  it("does not trust a refusal from another signer", async () => {
    expectDecided(await verify(await envelope(refusal), { signer: other }), "binding failure", 6);
  });

  it("does not apply to other error codes", async () => {
    const report = await verify(await envelope({ ...refusal, body: { code: "INTERNAL", message: "x" } }));
    expectDecided(report, "binding failure", 6);
  });

  it.each([
    ["repeated names in params", { ...request, params: '{"a":1,"a":2}' }],
    ["params that are not an object", { ...request, params: "[1]" }],
    ["an empty id", { ...request, id: "", params: "{}" }],
    ["an id with an unpaired surrogate", { ...request, id: "\ud800", params: "{}" }],
  ])("explains a refusal of %s", async (_name, sent) => {
    expectDecided(await verify(await envelope({ ...refusal, id: "" }), { request: sent }), "own request malformed", 3);
  });
});

describe("step 4: binding", () => {
  it.each<[string, Record<string, unknown>, RegExp]>([
    ["another id", { id: "req-2" }, /not the id you sent/],
    ["no id", { id: undefined }, /no id/],
    ["ok as text", { ok: "true" }, /ok is missing/],
    ["no result", { result: undefined }, /no result/],
    ["both result and error", { error: { code: "INTERNAL", message: "" } }, /also carries error/],
    ["another container", { container: other }, /not the expected/],
    ["a malformed container", { container: "0x12" }, /container is missing/],
    ["ts as text", { ts: String(now) }, /ts is missing/],
    ["a fractional ts", { ts: now + 0.5 }, /ts is missing/],
    ["a negative ts", { ts: -1 }, /ts is missing/],
    ["a ts beyond 2^53 - 1", { ts: 2 ** 53 }, /ts is missing/],
  ])("%s is a binding failure", async (_name, change, reason) => {
    const report = await verify(await envelope({}, change));
    expectDecided(report, "binding failure", 4);
    expect(report.reason).toMatch(reason);
  });

  it("compares containers without regard to case", async () => {
    const text = await envelope({}, { container: container.toLowerCase() });
    expectDecided(await verify(text), "accepted result", 7);
  });

  it("accepts a null result as present", async () => {
    expectDecided(await verify(await envelope({ body: null })), "accepted result", 7);
  });
});

describe("step 5: freshness", () => {
  it.each([
    [300, "accepted result", 7],
    [-300, "accepted result", 7],
    [301, "binding failure", 5],
    [-301, "binding failure", 5],
  ])("a difference of %i seconds gives %s", async (difference, outcome, step) => {
    expectDecided(await verify(await envelope(), { now: now + difference }), outcome, step);
  });

  it("still reports a matching signature on an old response", async () => {
    const report = await verify(await envelope(), { now: now + 86_400 });
    expectDecided(report, "binding failure", 5);
    expect(report.signature.status).toBe("match");
  });

  it("honours a custom window", async () => {
    expectDecided(await verify(await envelope(), { now: now + 86_400, maxSkew: 86_400 }), "accepted result", 7);
  });
});

describe("step 6: signature", () => {
  it("rejects a changed result", async () => {
    const report = await verify(await envelope({}, { result: { price: "11" } }));
    expectDecided(report, "binding failure", 6);
    expect(report.signature.status).toBe("mismatch");
  });

  it("rejects a result with no canonical form", async () => {
    const text = (await envelope()).replace('{"price":"10"}', '{"price":-0}');
    const report = await verify(text);
    expectDecided(report, "binding failure", 6);
    expect(report.reason).toMatch(/no canonical form/);
  });

  it("reports a malformed signature as malformed, not as a wrong signer", async () => {
    const report = await verify(await envelope({}, { sig: "0x1234" }));
    expectDecided(report, "binding failure", 6);
    expect(report.signature).toMatchObject({ status: "malformed", kind: "wrong-length" });
  });

  it("uses the params the client sent", async () => {
    const report = await verify(await envelope(), { request: { ...request, params: '{"token":"OTHER"}' } });
    expectDecided(report, "binding failure", 6);
  });

  it("does not depend on formatting or member order", async () => {
    const parsed = JSON.parse(await envelope({ body: { a: 1, b: [2] } }));
    parsed.result = { b: [2], a: 1 };
    expectDecided(await verify(JSON.stringify(parsed, null, 2)), "accepted result", 7);
  });

  it("hashes an id that looks like hex as text", async () => {
    const text = await envelope({ id: "0x12" });
    const report = await verify(text, { request: { ...request, id: "0x12", params: JSON.stringify(request.params) } });
    expectDecided(report, "accepted result", 7);
    // 0x30783132 is the ASCII text "0x12"; hashing the single byte 0x12 would be wrong.
    expect(report.signature).toMatchObject({ digest: { idHash: keccak256("0x30783132") } });
    expect(keccak256("0x30783132")).not.toBe(keccak256("0x12"));
  });
});

describe("requests and notes", () => {
  it("reads missing params as an empty object", async () => {
    const text = await envelope({ params: {} });
    expectDecided(await verify(text, { request: { id: request.id, method: request.method } }), "accepted result", 7);
  });

  it("says that block and unknown members are unsigned", async () => {
    const report = await verify(await envelope({}, { block: 1, extra: true }));
    expectDecided(report, "accepted result", 7);
    expect(report.notes).toEqual([expect.stringMatching(/^block is not signed/), expect.stringMatching(/"extra"/)]);
  });

  it("accepts an unknown error code as an error, with a note", async () => {
    const report = await verify(await envelope({ ok: false, body: { code: "NEW", message: "" } }));
    expectDecided(report, "accepted error", 7);
    expect(report.notes.join()).toMatch(/never as a result/);
  });

  it.each<[string, Partial<VerifyInput>]>([
    ["container", { container: "0x12" }],
    ["signer", { signer: "" }],
    ["method", { request: { ...request, method: "a/b", params: "{}" } }],
    ["id", { request: { ...request, id: "x".repeat(129), params: "{}" } }],
    ["params", { request: { ...request, params: "{bad" } }],
    ["params", { request: { ...request, params: '{"a":-0}' } }],
    ["httpStatus", { httpStatus: 20 }],
    ["now", { now: Number.NaN }],
    ["maxSkew", { maxSkew: -1 }],
  ])("reports an unusable %s as an input error, not an outcome", async (field, change) => {
    await expect(verify(await envelope(), change)).rejects.toMatchObject({ name: "VerifyInputError", field });
  });
});
