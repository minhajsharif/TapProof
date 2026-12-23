import { size, slice, stringToHex, type Hex } from "viem";
import { describe, expect, it } from "vitest";
import {
  computeDigest,
  parseSignature,
  PREFIX,
  PREIMAGE_LAYOUT,
  PREIMAGE_LENGTH,
  recoverSigner,
  verifyResponse,
  type JsonObject,
} from "../../src/engine";
import fixture from "../fixtures/tap13/envelope.json";

const container = fixture.container as Hex;
const signer = fixture.signerAddress;
const base = fixture.cases[0]!;
const baseDigest = base.eip191Digest as Hex;

it("has the expected number of cases", () => {
  expect(fixture.cases).toHaveLength(5);
  expect(fixture.signatureEncoding.cases).toHaveLength(4);
  expect(fixture.bindingNegatives.cases).toHaveLength(7);
});

it("uses the documented prefix and layout", () => {
  expect(PREFIX).toBe(fixture.prefix);
  expect(stringToHex(PREFIX)).toBe(fixture.prefixHex);
  let offset = 0;
  for (const part of PREIMAGE_LAYOUT) {
    expect(part.offset).toBe(offset);
    offset += part.size;
  }
  expect(offset).toBe(PREIMAGE_LENGTH);
});

describe("official envelopes", () => {
  it.each(fixture.cases)("$name", async (c) => {
    const parts = computeDigest({ ...c, container, params: c.params as JsonObject, body: c.body as JsonObject });
    expect(parts.canonicalRequest).toBe(c.canonicalRequest);
    expect(parts.canonicalBody).toBe(c.canonicalBody);
    expect(parts.preimage).toBe(c.preimage);
    expect(size(parts.preimage)).toBe(PREIMAGE_LENGTH);
    expect(slice(parts.preimage, 34, 66)).toBe(parts.idHash);
    expect(slice(parts.preimage, 66, 98)).toBe(parts.requestHash);
    expect(slice(parts.preimage, 99, 131)).toBe(parts.bodyHash);
    expect(parts.digest).toBe(c.digest);
    expect(parts.eip191Digest).toBe(c.eip191Digest);
    expect(await recoverSigner(parts.eip191Digest, c.sig)).toBe(c.recovers);

    // The whole §8 procedure. Case 5 is a refusal bound to id "", whatever id was sent.
    const refusal = c.id === "";
    const report = await verifyResponse({
      container,
      signer,
      request: { id: refusal ? "sent-id" : c.id, method: c.method, params: JSON.stringify(c.params) },
      response: JSON.stringify({ id: c.id, ok: c.ok, [c.ok ? "result" : "error"]: c.body, container, ts: c.ts, sig: c.sig }),
      now: c.ts,
    });
    expect(report.outcome).toBe(refusal ? "own request malformed" : c.ok ? "accepted result" : "accepted error");
  });
});

describe("official signature encodings", () => {
  const errorKinds: Record<string, string> = {
    "rejected: s > n/2": "high-s",
    "rejected: v not in {27, 28} after normalising 0/1": "bad-v",
    "rejected: signature is not 65 bytes": "wrong-length",
  };

  it.each(fixture.signatureEncoding.cases)("$name", async (c) => {
    if (c.expect === "accepted") {
      expect(await recoverSigner(baseDigest, c.sig)).toBe(c.recovers);
    } else {
      const kind = errorKinds[c.expect];
      expect(kind).toBeDefined();
      await expect(recoverSigner(baseDigest, c.sig)).rejects.toMatchObject({ name: "SignatureError", kind });
    }
  });
});

describe("official binding negatives", () => {
  it.each(fixture.bindingNegatives.cases)("$name", async (c) => {
    const v = c.verifierValues;
    const parts = computeDigest({ ...v, container: v.container as Hex, params: v.params as JsonObject });
    expect(parts.digest).toBe(c.digest);
    const recovered = await recoverSigner(parts.eip191Digest, c.sig);
    expect(recovered).toBe(c.recovers);
    expect(recovered).not.toBe(signer);

    const report = await verifyResponse({
      container: v.container,
      signer,
      request: { id: v.id, method: v.method, params: JSON.stringify(v.params) },
      response: JSON.stringify({
        id: v.id, ok: v.ok, [v.ok ? "result" : "error"]: v.body, container: v.container, ts: v.ts, sig: c.sig,
      }),
      now: v.ts,
    });
    expect(report.outcome).toBe("binding failure");
    expect(report.steps[5]!.status).toBe("decided");
    expect(report.signature).toMatchObject({ status: "mismatch", recovered: c.recovers });
  });
});

describe("parseSignature ranges", () => {
  const word = (value: bigint) => value.toString(16).padStart(64, "0");
  const n = 0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141n;
  const sig = (r: bigint, s: bigint) => `0x${word(r)}${word(s)}1b`;

  it("accepts the edges", () => {
    expect(parseSignature(sig(1n, 1n)).v).toBe(27);
    expect(parseSignature(sig(n - 1n, n / 2n)).v).toBe(27);
  });

  it.each([
    ["bad-r", sig(0n, 1n)],
    ["bad-r", sig(n, 1n)],
    ["bad-s", sig(1n, 0n)],
    ["bad-s", sig(1n, n)],
    ["high-s", sig(1n, n / 2n + 1n)],
    ["not-hex", "hello"],
    ["not-hex", `0x${"zz".repeat(65)}`],
    ["wrong-length", "0x"],
  ])("rejects with %s", (kind, value) => {
    expect(() => parseSignature(value)).toThrow(expect.objectContaining({ kind }));
  });

  it("reports an r that is not on the curve", async () => {
    await expect(recoverSigner(baseDigest, sig(5n, 1n))).rejects.toMatchObject({ kind: "unrecoverable" });
  });
});
