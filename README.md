# Blackbox

A flight recorder for AI agents. Blackbox records every step an agent takes (the request, model calls, documents read, tool calls, safety checks, human approvals and the final decision) as a hash-chained, tamper-evident audit trail that you can replay, query and hand to an auditor.

**Live:** landing page at `/`, live demo at `/demo`, 30 days of runs at `/runs`, query console at `/query`, API reference at `/api/docs`.

The demo agent is a seeded, simulated bank payments assistant, so the site needs no API key. The recorder is real: every step on screen is written, hashed and chained by Blackbox, and the demo re-checks the seal in your browser.

## Attach it

```python
from blackbox import Recorder

bb = Recorder("ledger.db")          # SQLite, append-only

@bb.record("execute_tool")
def lookup_payee(payee_id: str) -> dict: ...

with bb.run("payments-assistant", version="1.4", request="Pay INV-2207") as run:
    lookup_payee("P-100")
    run.guardrail("amount_limit", result="pass")
    run.approval("payment_approval", approver="ops-07", decision="approved")
    run.decision("paid")
```

| Way in | When | How |
|---|---|---|
| Decorator and context manager | You own the agent's code | `@bb.record(...)`, `with bb.run(...)` |
| OpenTelemetry span exporter | The agent already emits OTel GenAI spans | `BlackboxSpanExporter(Recorder(...))` |
| MCP stdio proxy | You can't change the agent | `blackbox proxy --db ledger.db -- <mcp server command>` |
| Remote ingest | Many agents, one ledger | `Recorder(HttpSink(url, api_key))` |

None of them adds anything to the model's prompt or tool results, so the recorder costs no context tokens.

## What it guarantees, and how

- **Tamper evidence.** Each event's SHA-256 covers its own canonical JSON plus the previous event's hash. Every 50 events and at run end, a Merkle root of the chain is signed with Ed25519. `blackbox verify` names the first event that was changed, removed or reordered.
- **Append-only storage.** SQLite triggers refuse `UPDATE` and `DELETE` on events and checkpoints.
- **Same bytes everywhere.** No floats in a sealed event (money in whole units, time in milliseconds), keys sorted, no spaces. The browser and Python compute identical hashes; the demo proves it.
- **Small.** The recorder core is about 880 lines of standard-library Python with no dependencies. Measured overhead: about 50 µs per event in memory and 180 µs per event to SQLite (`scripts/bench.py`, median of 5 rounds of 5,000 events).
- **Fail-open by default.** If the store fails, the agent keeps running and events are kept in memory. `strict=True` fails closed instead.
- **Redaction at the edge.** API keys, emails, card numbers and Emirates ID numbers are removed in the agent's process; IBANs keep their last four characters.
- **Read-only queries.** The query language names its fields and binds every value as a parameter.

## Audit standards

Each evidence pack (`/api/v1/runs/{id}/evidence`, printable at `/runs/{id}/evidence`) lists these controls and whether that run's record supports them:

| Framework | Control |
|---|---|
| EU AI Act | Art. 12(1) automatic event logging; Art. 12(2) risk situations; Art. 14 human oversight; Art. 19 and 26(6) six-month retention |
| ISO/IEC 42001 | Annex A, A.6.2.8 AI system recording of event logs |
| SOC 2 | CC6.1 logical access; CC7.2 anomaly monitoring; CC8.1 change tracking |

Event types use the OpenTelemetry GenAI operation names (`invoke_agent`, `chat`, `execute_tool`, `retrieval`). Those conventions are still marked Development upstream, so the exporter pins its mapping. This is evidence mapped to controls, not a certification.

## Query

```
FROM runs WHERE outcome = paid AND flags > 0 AND approvals = 0
type = guardrail AND result IN (flag, block) GROUP BY policy
tool = make_payment AND amount > 100000 ORDER BY amount DESC
```

In the demo history, the first query finds the 4 payments that version 1.3 made after a bank-details flag without asking a person.

## Run it locally

```bash
uv sync --all-extras
uv run blackbox demo --db demo.db       # seed 30 days of runs
uv run blackbox verify --db demo.db     # re-check every run
uv run blackbox serve --db demo.db      # API on :8000
cd web && npm ci && npm run dev         # site on :5173, proxied to the API
uv run pytest -q
```

## Layout

| Path | What |
|---|---|
| `src/blackbox/events.py` | Canonical JSON, event hash, Merkle root |
| `src/blackbox/recorder.py` | `Recorder`, `Run`, decorator, sinks (SQLite, memory, HTTP) |
| `src/blackbox/store.py` | Append-only SQLite ledger |
| `src/blackbox/verify.py` | Chain, checkpoint and signature verification; Ed25519 signer |
| `src/blackbox/query.py` | Query language and lineage |
| `src/blackbox/otel.py`, `mcp_proxy.py` | Attach points |
| `src/blackbox/controls.py` | Control mapping and evidence packs |
| `src/blackbox/api.py` | FastAPI service |
| `src/blackbox/demo/` | Simulated payments agent and seeded history |
| `web/` | React site: landing, live demo, runs, query, docs |
| `docs/` | Architecture, roadmap, design audit |

## What v1 does not claim

- It is not a certification; an auditor decides whether a control is met.
- Tamper-evident, not tamper-proof: someone with full database access can delete a whole ledger. External anchoring is on the roadmap.
- The demo agent is simulated and seeded; its model costs are simulated tokens at an example rate.
- The demo signing key's seed is public in the source. It proves the mechanism, not identity.
- It records what the agent did and saw, not the model's internal reasoning.
- Single server, SQLite storage, not load-tested beyond the demo.

See [docs/ROADMAP.md](docs/ROADMAP.md) for the production path and [docs/DESIGN_AUDIT.md](docs/DESIGN_AUDIT.md) for how the UI was checked.

## Deploy

Vercel, two services (`vercel.json`): the FastAPI app (`vercel_app.py`, which seeds the demo ledger into `/tmp` on cold start) and the Vite site. Free tier.

MIT licence.
