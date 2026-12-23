// Signature encoding rules and signer recovery (TAP-13 §5).

import { recoverAddress, type Hex } from "viem";

const N = 0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141n;
const HALF_N = N / 2n;

export type SignatureErrorKind = "not-hex" | "wrong-length" | "bad-v" | "bad-r" | "bad-s" | "high-s" | "unrecoverable";

export class SignatureError extends Error {
  override name = "SignatureError";
  constructor(
    readonly kind: SignatureErrorKind,
    message: string,
  ) {
    super(message);
  }
}

export interface ParsedSignature {
  r: Hex;
  s: Hex;
  /** 27 or 28, after reading 0 and 1 as 27 and 28. */
  v: 27 | 28;
  /** v exactly as it was sent. */
  rawV: number;
}

/** Checks the encoding only. It says nothing about who signed. */
export function parseSignature(sig: string): ParsedSignature {
  if (!/^0x[0-9a-fA-F]*$/.test(sig)) {
    throw new SignatureError("not-hex", "Signature is not 0x followed by hex digits");
  }
  const digits = sig.length - 2;
  if (digits !== 130) {
    throw new SignatureError("wrong-length", `Signature has ${digits} hex digits; it must have 130 (65 bytes)`);
  }
  const r: Hex = `0x${sig.slice(2, 66)}`;
  const s: Hex = `0x${sig.slice(66, 130)}`;
  const rawV = Number.parseInt(sig.slice(130), 16);
  const v = rawV < 2 ? rawV + 27 : rawV;
  if (v !== 27 && v !== 28) {
    throw new SignatureError("bad-v", `Signature v is ${rawV}; it must be 27 or 28 (0 and 1 are also read as those)`);
  }
  const rValue = BigInt(r);
  const sValue = BigInt(s);
  if (rValue < 1n || rValue >= N) throw new SignatureError("bad-r", "Signature r is outside [1, n - 1]");
  if (sValue < 1n || sValue >= N) throw new SignatureError("bad-s", "Signature s is outside [1, n/2]");
  if (sValue > HALF_N) {
    throw new SignatureError(
      "high-s",
      "Signature uses the high-s form (s > n/2). TAP-13 rejects it even though it can recover the same address",
    );
  }
  return { r, s, v, rawV };
}

export async function recoverSigner(eip191Digest: Hex, sig: string): Promise<Hex> {
  const { r, s, v } = parseSignature(sig);
  try {
    return await recoverAddress({ hash: eip191Digest, signature: { r, s, yParity: v - 27 } });
  } catch {
    throw new SignatureError("unrecoverable", "No public key can be recovered from this signature");
  }
}
