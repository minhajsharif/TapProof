import { slice } from "viem";
import type { SignedBytes } from "../bytes";
import { PREIMAGE_LAYOUT, PREIMAGE_LENGTH, type SignatureCheck } from "../engine";

type FieldName = (typeof PREIMAGE_LAYOUT)[number]["field"];

const MEANING: Record<FieldName, { label: string; source: string }> = {
  prefix: { label: "Prefix", source: "The fixed text TAPI-1/resp/v2" },
  container: { label: "Container", source: "The container you expect" },
  idHash: { label: "Id hash", source: "Keccak-256 of the request id" },
  requestHash: { label: "Request hash", source: "Keccak-256 of the canonical request" },
  ok: { label: "Ok", source: "01 for a result, 00 for an error" },
  bodyHash: { label: "Body hash", source: "Keccak-256 of the canonical result or error" },
  ts: { label: "Time", source: "ts as an 8-byte big-endian number" },
};

interface Props {
  signature: SignatureCheck;
  /** Which signed bytes changed. */
  data: SignedBytes | undefined;
}

export function Digest({ signature, data }: Props) {
  if (signature.status === "not computed") {
    return (
      <section className="card">
        <h3>Signed bytes</h3>
        <p className="empty">There's no digest for this response. {signature.reason}.</p>
      </section>
    );
  }
  const { digest } = signature;
  const parts = PREIMAGE_LAYOUT.map((part) => ({
    ...part,
    changed: data?.changed.slice(part.offset, part.offset + part.size).filter(Boolean).length ?? 0,
  }));
  return (
    <>
      <section className="card">
        <h3>1. Put the request and the body in canonical JSON</h3>
        <Value label="Request" value={digest.canonicalRequest} />
        <Value label="Body" value={digest.canonicalBody} />
      </section>
      <section className="card">
        <h3>2. Join the {PREIMAGE_LENGTH} bytes to sign</h3>
        <div className="byte-bar" aria-hidden="true">
          {parts.map(({ field, size, changed }) => (
            <span
              key={field}
              className={changed > 0 ? "changed" : undefined}
              style={{ flexGrow: size }}
              title={`${MEANING[field].label}, ${size === 1 ? "1 byte" : `${size} bytes`}`}
            />
          ))}
        </div>
        <dl className="rows">
          {parts.map(({ field, offset, size, changed }) => (
            <div key={field} className={changed > 0 ? "changed" : undefined}>
              <dt>
                {MEANING[field].label}
                <span className="status">
                  {size === 1 ? `Byte ${offset}` : `Bytes ${offset} to ${offset + size - 1}`}
                </span>
                {changed > 0 && <span className="chip">{changed === 1 ? "1 byte changed" : `${changed} bytes changed`}</span>}
              </dt>
              <dd>
                <code>{slice(digest.preimage, offset, offset + size)}</code>
                <span className="status">{MEANING[field].source}</span>
              </dd>
            </div>
          ))}
        </dl>
        <Value label="Preimage" value={digest.preimage} />
      </section>
      <section className="card">
        <h3>3. Hash it, then hash again as an Ethereum message</h3>
        <p className="hint">Both use Ethereum's Keccak-256, which gives different results from SHA3-256.</p>
        <Value label="Digest" value={digest.digest} />
        <Value label="EIP-191 digest, the value that is signed" value={digest.eip191Digest} />
      </section>
      <section className="card">
        <h3>4. Recover the signer</h3>
        {signature.status === "malformed" ? (
          <p className="problem">{signature.reason}.</p>
        ) : (
          <Value
            label={signature.status === "match" ? "Recovered, the signer you expect" : "Recovered, not the signer you expect"}
            value={signature.recovered}
          />
        )}
      </section>
    </>
  );
}

function Value({ label, value }: { label: string; value: string }) {
  return (
    <div className="value">
      <div>
        <span>{label}</span>
        <button type="button" aria-label={`Copy ${label}`} onClick={() => void navigator.clipboard.writeText(value)}>
          Copy
        </button>
      </div>
      <code>{value}</code>
    </div>
  );
}
