import { isTimestamp, type JsonObject } from "../engine";
import { formatTime } from "../form";

const COVERAGE: Record<string, string> = {
  id: "Signed, using the id you sent",
  ok: "Signed",
  result: "Signed",
  error: "Signed",
  container: "Signed, using the container you expect",
  ts: "Signed",
  sig: "The signature itself",
};

export function Fields({ envelope }: { envelope: JsonObject | undefined }) {
  if (envelope === undefined) {
    return (
      <section className="card">
        <h3>Response fields</h3>
        <p className="empty">The response isn't a signed envelope, so none of its fields can be relied on.</p>
      </section>
    );
  }
  return (
    <section className="card">
      <h3>Response fields</h3>
      <p className="intro">
        “Signed” means the signature covers this field. Whether the signature is valid is shown in the overview.
      </p>
      <dl className="rows">
        {Object.entries(envelope).map(([name, value]) => {
          const coverage = Object.hasOwn(COVERAGE, name) ? COVERAGE[name] : undefined;
          const time = name === "ts" && isTimestamp(value) ? formatTime(value) : undefined;
          return (
            <div key={name}>
              <dt>
                <code>{name}</code>
                <span className={coverage === undefined ? "unsigned" : "status"}>{coverage ?? "Not signed"}</span>
              </dt>
              <dd>
                <pre>{JSON.stringify(value, null, 2)}</pre>
                {time !== undefined && <span className="status">{time}</span>}
              </dd>
            </div>
          );
        })}
      </dl>
    </section>
  );
}
