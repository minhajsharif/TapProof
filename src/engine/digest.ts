// The 139-byte preimage and the digests of TAP-13 §5.

import { bytesToHex, concat, hashMessage, hexToBytes, keccak256, type Hex } from "viem";
import { canonicalJson } from "./canonical";
import type { JsonObject, JsonValue } from "./parse";

export const PREFIX = "TAPI-1/resp/v2";
export const PREIMAGE_LENGTH = 139;

/** Byte layout of the preimage. */
export const PREIMAGE_LAYOUT = [
  { field: "prefix", offset: 0, size: 14 },
  { field: "container", offset: 14, size: 20 },
  { field: "idHash", offset: 34, size: 32 },
  { field: "requestHash", offset: 66, size: 32 },
  { field: "ok", offset: 98, size: 1 },
  { field: "bodyHash", offset: 99, size: 32 },
  { field: "ts", offset: 131, size: 8 },
] as const;

export interface DigestInput {
  container: Hex;
  id: string;
  method: string;
  params: JsonObject;
  ok: boolean;
  body: JsonValue;
  ts: number;
}

export interface DigestParts {
  canonicalRequest: string;
  canonicalBody: string;
  idHash: Hex;
  requestHash: Hex;
  bodyHash: Hex;
  preimage: Hex;
  digest: Hex;
  eip191Digest: Hex;
}

const encoder = new TextEncoder();

/** Always hashes text as UTF-8. viem's toBytes would read a string like "0x12" as hex. */
export function keccakUtf8(text: string): Hex {
  return keccak256(encoder.encode(text));
}

export function isAddress(value: unknown): value is Hex {
  return typeof value === "string" && /^0x[0-9a-fA-F]{40}$/.test(value);
}

export function isTimestamp(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

/** Throws CanonicalJsonError when the request or body has no canonical form. */
export function computeDigest(input: DigestInput): DigestParts {
  if (!isAddress(input.container)) throw new TypeError("container must be 0x and 40 hex digits");
  if (!input.id.isWellFormed()) throw new TypeError("id contains an unpaired UTF-16 surrogate");
  if (!isTimestamp(input.ts)) throw new TypeError("ts must be an integer from 0 to 2^53 - 1");

  const canonicalRequest = canonicalJson({ method: input.method, params: input.params });
  const canonicalBody = canonicalJson(input.body);
  const idHash = keccakUtf8(input.id);
  const requestHash = keccakUtf8(canonicalRequest);
  const bodyHash = keccakUtf8(canonicalBody);

  const time = new Uint8Array(8);
  new DataView(time.buffer).setBigUint64(0, BigInt(input.ts));

  const preimage = concat([
    encoder.encode(PREFIX),
    hexToBytes(input.container),
    hexToBytes(idHash),
    hexToBytes(requestHash),
    new Uint8Array([input.ok ? 1 : 0]),
    hexToBytes(bodyHash),
    time,
  ]);
  const digest = keccak256(preimage);

  return {
    canonicalRequest,
    canonicalBody,
    idHash,
    requestHash,
    bodyHash,
    preimage: bytesToHex(preimage),
    digest,
    eip191Digest: hashMessage({ raw: digest }),
  };
}
