import { Code } from "../components/ui";
import { REPO } from "../components/Shell";

const SDK = `pip install "blackbox-recorder[sign]"

from blackbox import Recorder

bb = Recorder("ledger.db")          # SQLite, append-only

@bb.record("execute_tool")
def lookup_payee(payee_id: str) -> dict:
    ...

with bb.run("payments-assistant", version="1.4",
            request="Pay INV-2207") as run:
    lookup_payee("P-100")            # recorded with inputs, output, latency
    run.guardrail("amount_limit", result="pass")
    run.approval("payment_approval", approver="ops-07", decision="approved")
    run.decision("paid")`;

const OTEL = `pip install "blackbox-recorder[otel]"

from opentelemetry.sdk.trace import TracerProvider
from opentelemetry.sdk.trace.export import SimpleSpanProcessor
from blackbox import Recorder
from blackbox.otel import BlackboxSpanExporter

provider = TracerProvider()
provider.add_span_processor(
    SimpleSpanProcessor(BlackboxSpanExporter(Recorder("ledger.db"))))
# Any agent framework that emits OpenTelemetry GenAI spans
# (invoke_agent, chat, execute_tool) now writes to the ledger.`;

const MCP = `pip install blackbox-recorder

# In your MCP client config, wrap the server's command:
blackbox proxy --db ledger.db -- npx -y @modelcontextprotocol/server-filesystem /data

# Every tools/call request and its result is recorded.
# Messages pass through unchanged in both directions.`;

const REMOTE = `from blackbox import HttpSink, Recorder

bb = Recorder(HttpSink("https://blackbox.internal", api_key="..."))
# The server re-checks each event's hash and its link to the stored chain,
# and refuses anything that does not fit (409).`;

const CLI = `blackbox demo --db demo.db             # seed 30 days of demo runs
blackbox verify --db ledger.db          # re-check every run, exit 1 if any is broken
blackbox query --db ledger.db 'FROM runs WHERE flags > 0 AND approvals = 0'
blackbox serve --db ledger.db           # the API on :8000`;

const API = [
  ["GET", "/api/v1/runs", "List runs, newest first"],
  ["GET", "/api/v1/runs/{id}", "A run with every event and checkpoint"],
  ["GET", "/api/v1/runs/{id}/verify", "Re-check hashes, links, Merkle roots and signatures"],
  ["GET", "/api/v1/runs/{id}/lineage", "The steps that fed the final decision"],
  ["GET", "/api/v1/runs/{id}/evidence", "Evidence pack mapped to controls"],
  ["GET", "/api/v1/blobs/{hash}", "A full payload by its content hash"],
  ["POST", "/api/v1/query", "Run a query: {\"q\": \"...\"}"],
  ["POST", "/api/v1/verify", "Verify a copy of events you hold"],
  ["POST", "/api/v1/ingest", "Remote recording (needs BLACKBOX_INGEST_KEY)"],
  ["GET", "/api/v1/stats", "Fleet totals, outcomes by day, checks that fired"],
  ["GET", "/api/v1/keys", "Public keys for checkpoint signatures"],
  ["POST", "/api/v1/demo/run", "Run the simulated agent through the recorder"],
  ["GET", "/api/v1/demo/stream", "The same run as server-sent events"],
];

export function Docs() {
  return (
    <div className="mx-auto max-w-[1216px] px-4 py-8 sm:px-8">
      <h1 className="font-serif text-[2.25rem] leading-tight font-semibold sm:text-[2.75rem]">Attach Blackbox to an agent</h1>
      <p className="mt-3 max-w-[70ch] text-md text-ink-2">
        Pick the one that fits how your agent is built. All three write the same events into the same ledger, and none of them adds anything to
        the agent's prompt.
      </p>
      <div className="mt-10 grid gap-10 lg:grid-cols-2">
        <Block title="Python decorator" when="You own the agent's code.">
          <Code>{SDK}</Code>
        </Block>
        <Block title="OpenTelemetry exporter" when="The agent already emits OpenTelemetry GenAI spans.">
          <Code>{OTEL}</Code>
        </Block>
        <Block title="MCP proxy" when="You can't change the agent, but it uses MCP tools.">
          <Code>{MCP}</Code>
        </Block>
        <Block title="Record to a server" when="Many agents, one ledger.">
          <Code>{REMOTE}</Code>
        </Block>
      </div>
      <section className="mt-14">
        <h2 className="font-serif text-2xl font-semibold">Command line</h2>
        <div className="mt-4"><Code>{CLI}</Code></div>
      </section>
      <section className="mt-14">
        <h2 className="font-serif text-2xl font-semibold">HTTP API</h2>
        <p className="mt-2 text-ink-2">
          Interactive reference at <a className="link" href="/api/docs">/api/docs</a>, machine-readable at <a className="link" href="/api/v1/openapi.json">/api/v1/openapi.json</a>.
        </p>
        <div className="mt-4 overflow-x-auto rounded-lg border border-rule bg-sheet">
          <table className="w-full text-left text-[0.9375rem]">
            <tbody>
              {API.map(([m, p, d]) => (
                <tr key={m + p} className="border-b border-rule last:border-0">
                  <td className="px-3 py-2.5 font-mono text-sm text-ink-2 sm:px-4">{m}</td>
                  <td className="px-4 py-2.5 font-mono text-sm [overflow-wrap:anywhere]">{p}</td>
                  <td className="hidden px-4 py-2.5 sm:table-cell">{d}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <section className="mt-14">
        <h2 className="font-serif text-2xl font-semibold">What an event holds</h2>
        <p className="mt-2 max-w-[72ch] text-ink-2">
          About 400 bytes before payloads. Large inputs and outputs are stored once by their SHA-256 and the event keeps the hash plus a 200-character preview.
          Hashing uses canonical JSON with no floats, so a browser and Python produce the same bytes. See{" "}
          <a className="link" href={`${REPO}/blob/main/docs/ARCHITECTURE.md`}>ARCHITECTURE.md</a>.
        </p>
        <div className="mt-4">
          <Code>{`run_id  seq  ts  type  name  actor  parent  uses[]  attrs{}
input_ref  output_ref  input_preview  output_preview  prev_hash  hash

type: invoke_agent | chat | retrieval | execute_tool | guardrail
      | approval | decision | error | note`}</Code>
        </div>
      </section>
    </div>
  );
}

function Block({ title, when, children }: { title: string; when: string; children: React.ReactNode }) {
  return (
    <section className="min-w-0">
      <h2 className="font-serif text-2xl font-semibold">{title}</h2>
      <p className="mt-1 mb-4 text-ink-2">{when}</p>
      {children}
    </section>
  );
}
