# Architecture

Blackbox is one Python package and one static web app. The recorder runs inside the agent's process; the API and the site read the ledger.

```mermaid
flowchart TD
  D["@record decorator / with bb.run()"] --> C
  O["OTel span exporter"] --> C
  M["MCP stdio proxy"] --> C
  C["Recorder core (in process)<br/>redact, hash-chain, sign checkpoints"] --> S
  C -. HttpSink .-> I["POST /api/v1/ingest<br/>re-checks every hash and link"] --> S
  S[("Append-only ledger<br/>SQLite + triggers")] --> A["FastAPI /api/v1"]
  A --> Q["Query console"]
  A --> V["Graph, timeline, ledger views"]
  A --> E["Evidence pack"]
```

## The event

| Field | Meaning |
|---|---|
| `run_id`, `seq` | Which run, and the step's position in it (0, 1, 2, ...) |
| `ts` | ISO 8601, millisecond precision, UTC |
| `type` | `invoke_agent`, `chat`, `retrieval`, `execute_tool`, `guardrail`, `approval`, `decision`, `error`, `note` |
| `name`, `actor` | What the step was, and who acted (user, model, tool, policy, human, agent) |
| `parent`, `uses` | The step that caused this one, and other steps it relied on. Lineage follows both. |
| `attrs` | Small typed facts: model, tokens, cost in micro-dollars, tool, policy and result, approver and decision, amount |
| `input_ref`, `output_ref` | SHA-256 of the full payload, stored once in `blobs` |
| `input_preview`, `output_preview` | First 200 characters, after redaction |
| `prev_hash`, `hash` | The chain |

`hash = SHA-256(canonical JSON of every field above except hash)`. Canonical JSON: keys sorted, separators `,` and `:`, UTF-8, no floats. The first event's `prev_hash` is `SHA-256("blackbox:" + run_id)`.

A checkpoint is written every 50 events and when the run closes: `{run_id, upto_seq, root}` where `root` is the Merkle root of every event hash so far, signed with Ed25519 when a signer is configured.

## Verification

`verify_events` walks the run in order and stops at the first event where the sequence skips, the `prev_hash` does not match the previous event's hash, or the recomputed hash does not match the stored one. It then checks each checkpoint's root and signature. Recomputing one forged event's hash is not enough: the next event's `prev_hash` still points at the original, and the signed root no longer matches.

The web demo runs the same algorithm in the browser with Web Crypto (`web/src/lib/verify.ts`).

## The live demo without state

The API runs the simulated agent in memory per request. Its randomness is seeded by the run id and its clock is simulated from a start time, so calling it again with the same run id, start time and a human decision reproduces the identical prefix (same hashes) and then continues. The browser checks that the prefix matches before it shows the rest. That lets a stateless serverless function serve an interactive approval step.

## Modules

| Module | Job |
|---|---|
| `events.py` | Canonical JSON, hashes, Merkle root |
| `recorder.py` | `Recorder`, `Run`, decorator, `MemorySink`, `HttpSink`, fail-open handling |
| `store.py` | SQLite schema, triggers, reads |
| `verify.py` | Verification, `Ed25519Signer` |
| `query.py` | Tokenizer, recursive-descent parser, SQL compiler, lineage |
| `otel.py` | OpenTelemetry `SpanExporter`: one trace becomes one run |
| `mcp_proxy.py` | JSON-RPC watcher and stdio relay |
| `controls.py` | Control list and evidence pack |
| `api.py` | HTTP API |
| `demo/agent.py`, `demo/history.py` | Simulated payments assistant and 30 days of seeded runs across versions 1.2, 1.3 (with a planted oversight bug) and 1.4 |
