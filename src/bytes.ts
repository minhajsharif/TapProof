// The signed bytes as numbers, and which of them differ from an earlier response.

import { hexToBytes, type Hex } from "viem";

export interface SignedBytes {
  bytes: Uint8Array;
  /** One entry per byte. */
  changed: boolean[];
  changedCount: number;
}

/** Without a baseline nothing counts as changed. */
export function compareBytes(preimage: Hex, baseline: Hex | undefined): SignedBytes {
  const bytes = hexToBytes(preimage);
  const before = baseline === undefined ? bytes : hexToBytes(baseline);
  const changed = Array.from(bytes, (byte, index) => byte !== before[index]);
  return { bytes, changed, changedCount: changed.filter(Boolean).length };
}
