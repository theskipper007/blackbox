"""HTTP API for the ledger, the query console and the live demo.

The hosted demo serves a seeded, read-only history and runs the simulated agent
in memory per request, so a public link costs nothing and accepts no secrets.
Ingest is off unless BLACKBOX_INGEST_KEY is set.
"""

from __future__ import annotations

import asyncio
import hmac
import json
import os
import secrets
from collections.abc import AsyncIterator
from pathlib import Path
from typing import Any, Literal

from fastapi import FastAPI, Header, HTTPException, Request
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from . import __version__
from .controls import CONTROLS, evidence_pack
from .demo.agent import SCENARIOS, SimClock, simulate
from .demo.history import demo_signer
from .events import event_hash, genesis
from .query import QueryError, lineage, run_query
from .recorder import MemorySink, Recorder, now_ms
from .store import Store
from .verify import verify_events

DB_PATH = Path(os.environ.get("BLACKBOX_DB", "blackbox-demo.db"))
INGEST_KEY = os.environ.get("BLACKBOX_INGEST_KEY")

app = FastAPI(
    title="Blackbox",
    version=__version__,
    docs_url="/api/docs",
    openapi_url="/api/v1/openapi.json",
    description="Tamper-evident flight recorder for AI agents.",
)
app.add_middleware(GZipMiddleware, minimum_size=1024)

_SIGNER = demo_signer()
PUBLIC_KEYS = {_SIGNER.key_id: _SIGNER.public_key}


@app.middleware("http")
async def headers(request: Request, call_next: Any) -> Any:
    resp = await call_next(request)
    resp.headers["X-Content-Type-Options"] = "nosniff"
    resp.headers["Referrer-Policy"] = "no-referrer"
    if request.method == "GET" and request.url.path.startswith("/api/v1/") and "stream" not in request.url.path:
        resp.headers.setdefault("Cache-Control", "public, max-age=60")
    return resp


_store_cache: Store | None = None


def store() -> Store:
    global _store_cache
    if _store_cache is None:
        if not DB_PATH.exists():
            raise HTTPException(503, "no ledger yet: run `blackbox demo` to seed one")
        _store_cache = Store(DB_PATH)
    return _store_cache


def _run_or_404(run_id: str) -> dict[str, Any]:
    run = store().run(run_id)
    if run is None:
        raise HTTPException(404, f"no run {run_id}")
    return run


# ---------- reads ----------


@app.get("/api/health")
def health() -> dict[str, str]:
    return {"status": "ok", "version": __version__}


@app.get("/api/v1/keys")
def keys() -> dict[str, Any]:
    return {
        "keys": [
            {
                "key_id": _SIGNER.key_id,
                "alg": "Ed25519",
                "public_hex": _SIGNER.public_hex,
                "note": "demo key; its seed is public in the source, so it proves the mechanism, not identity",
            }
        ]
    }


@app.get("/api/v1/controls")
def controls() -> list[dict[str, str]]:
    return CONTROLS


@app.get("/api/v1/scenarios")
def scenarios() -> list[dict[str, Any]]:
    return [
        {
            "id": s.id,
            "title": s.title,
            "summary": s.summary,
            "amount": s.amount,
            "currency": "AED",
            "needs_approval": s.needs_approval,
        }
        for s in SCENARIOS.values()
    ]


@app.get("/api/v1/stats")
def stats() -> dict[str, Any]:
    s = store()
    totals = dict(
        s.sql(
            "SELECT COUNT(*) AS runs, SUM(events) AS events, SUM(cost_micros) AS cost_micros, "
            "SUM(tokens) AS tokens, SUM(approvals) AS approvals, MIN(started_at) AS first, "
            "MAX(started_at) AS last FROM runs"
        )[0]
    )
    by_day = [
        dict(r)
        for r in s.sql(
            "SELECT substr(started_at,1,10) AS day, outcome, COUNT(*) AS n FROM runs GROUP BY day, outcome ORDER BY day"
        )
    ]
    by_outcome = [dict(r) for r in s.sql("SELECT outcome, COUNT(*) AS n FROM runs GROUP BY outcome ORDER BY n DESC")]
    by_version = [
        dict(r)
        for r in s.sql(
            "SELECT version, COUNT(*) AS runs, MIN(started_at) AS first, MAX(started_at) AS last FROM runs "
            "GROUP BY version ORDER BY version"
        )
    ]
    policy = [
        dict(r)
        for r in s.sql(
            "SELECT name AS policy, json_extract(attrs,'$.result') AS result, COUNT(*) AS n FROM events "
            "WHERE type='guardrail' AND json_extract(attrs,'$.result') != 'pass' GROUP BY name, result ORDER BY n DESC"
        )
    ]
    gap = [
        dict(r)
        for r in s.sql(
            "SELECT run_id, version, started_at FROM runs WHERE outcome='paid' AND flags > 0 AND approvals = 0 "
            "ORDER BY started_at"
        )
    ]
    waits = [
        r["ms"]
        for r in s.sql(
            "SELECT (julianday(b.ts) - julianday(a.ts)) * 86400000 AS ms FROM events a JOIN events b "
            "ON a.run_id=b.run_id AND b.parent=a.seq WHERE a.type='approval' AND b.type='approval'"
        )
    ]
    waits.sort()
    median_wait = int(waits[len(waits) // 2]) if waits else None
    return {
        "totals": totals,
        "by_day": by_day,
        "by_outcome": by_outcome,
        "by_version": by_version,
        "policy_hits": policy,
        "oversight_gaps": gap,
        "approval_wait_median_ms": median_wait,
        "approvals_decided": len(waits),
    }


@app.get("/api/v1/runs")
def runs(limit: int = 50, offset: int = 0) -> list[dict[str, Any]]:
    return store().runs(min(max(limit, 1), 500), max(offset, 0))


@app.get("/api/v1/runs/{run_id}")
def run_detail(run_id: str) -> dict[str, Any]:
    run = _run_or_404(run_id)
    s = store()
    s.log_access(_iso_now(), "anonymous", "read_run", run_id)
    return {"run": run, "events": s.events(run_id), "checkpoints": s.checkpoints(run_id)}


@app.get("/api/v1/runs/{run_id}/verify")
def run_verify(run_id: str) -> dict[str, Any]:
    _run_or_404(run_id)
    s = store()
    return verify_events(run_id, s.events(run_id), s.checkpoints(run_id), PUBLIC_KEYS)


@app.get("/api/v1/runs/{run_id}/lineage")
def run_lineage(run_id: str, seq: int | None = None) -> dict[str, Any]:
    _run_or_404(run_id)
    return {"run_id": run_id, "seqs": lineage(store().events(run_id), seq)}


@app.get("/api/v1/runs/{run_id}/evidence")
def run_evidence(run_id: str) -> dict[str, Any]:
    run = _run_or_404(run_id)
    s = store()
    s.log_access(_iso_now(), "anonymous", "evidence_pack", run_id)
    return evidence_pack(run, s.events(run_id), s.checkpoints(run_id), PUBLIC_KEYS)


@app.get("/api/v1/blobs/{h}")
def blob(h: str) -> dict[str, str]:
    body = store().blob(h)
    if body is None:
        raise HTTPException(404, "no such payload")
    return {"hash": h, "body": body}


class QueryIn(BaseModel):
    q: str = Field(max_length=2000)


@app.post("/api/v1/query")
def query(body: QueryIn) -> dict[str, Any]:
    try:
        return run_query(store(), body.q)
    except QueryError as e:
        raise HTTPException(400, str(e)) from e


class VerifyIn(BaseModel):
    run_id: str
    events: list[dict[str, Any]] = Field(max_length=2000)
    checkpoints: list[dict[str, Any]] = Field(default_factory=list, max_length=200)


@app.post("/api/v1/verify")
def verify_posted(body: VerifyIn) -> dict[str, Any]:
    """Verify events you hold yourself, for example a copy someone edited."""
    return verify_events(body.run_id, body.events, body.checkpoints, PUBLIC_KEYS)


# ---------- live demo ----------


class DemoIn(BaseModel):
    scenario: str
    run_id: str | None = Field(default=None, pattern=r"^D-[a-f0-9]{8}$")
    started_ms: int | None = None
    human: Literal["approved", "rejected"] | None = None


def _demo(body: DemoIn) -> tuple[dict[str, Any], MemorySink]:
    if body.scenario not in SCENARIOS:
        raise HTTPException(404, f"no scenario {body.scenario}")
    run_id = body.run_id or f"D-{secrets.token_hex(4)}"
    started = body.started_ms or now_ms()
    if abs(now_ms() - started) > 6 * 3600 * 1000:
        raise HTTPException(400, "started_ms is too far from now")
    sink = MemorySink()
    clock = SimClock(started)
    rec = Recorder(sink, signer=_SIGNER, clock=clock)
    simulate(rec, clock, body.scenario, run_id=run_id, human=body.human, approver="you (demo visitor)")
    run = sink.runs[run_id]
    return {
        "run": {**run, "started_ms": started},
        "events": sink.events,
        "checkpoints": sink.checkpoints,
        "verification": verify_events(run_id, sink.events, sink.checkpoints, PUBLIC_KEYS),
    }, sink


@app.post("/api/v1/demo/run")
def demo_run(body: DemoIn) -> dict[str, Any]:
    """Run the simulated agent through the real recorder. Stops at an approval request until `human` is sent."""
    out, _ = _demo(body)
    return out


@app.get("/api/v1/demo/stream")
async def demo_stream(
    scenario: str,
    run_id: str | None = None,
    started_ms: int | None = None,
    human: Literal["approved", "rejected"] | None = None,
) -> StreamingResponse:
    """The same run as server-sent events, one event per recorded step, paced so a person can follow it."""
    out, _ = _demo(DemoIn(scenario=scenario, run_id=run_id, started_ms=started_ms, human=human))

    async def gen() -> AsyncIterator[bytes]:
        yield f"event: run\ndata: {json.dumps(out['run'])}\n\n".encode()
        for ev in out["events"]:
            yield f"event: step\ndata: {json.dumps(ev)}\n\n".encode()
            await asyncio.sleep(0.35)
        tail = {"checkpoints": out["checkpoints"], "verification": out["verification"]}
        yield f"event: end\ndata: {json.dumps(tail)}\n\n".encode()

    return StreamingResponse(gen(), media_type="text/event-stream", headers={"Cache-Control": "no-store"})


# ---------- ingest (off unless a key is configured) ----------


class IngestIn(BaseModel):
    kind: Literal["begin", "events", "checkpoint", "end"]
    run: dict[str, Any] | None = None
    events: list[dict[str, Any]] | None = Field(default=None, max_length=1000)
    checkpoint: dict[str, Any] | None = None
    run_id: str | None = None
    summary: dict[str, Any] | None = None


@app.post("/api/v1/ingest")
def ingest(body: IngestIn, authorization: str | None = Header(default=None)) -> dict[str, Any]:
    if not INGEST_KEY:
        raise HTTPException(403, "ingest is disabled on this server")
    if not authorization or not hmac.compare_digest(authorization, f"Bearer {INGEST_KEY}"):
        raise HTTPException(401, "bad ingest key")
    s = store()
    if body.kind == "begin" and body.run:
        s.begin_run(body.run)
    elif body.kind == "events" and body.events:
        for ev in body.events:  # refuse anything that does not chain onto what is stored
            blobs = ev.pop("_blobs", {})
            prior = s.events(ev["run_id"])
            expected_prev = prior[-1]["hash"] if prior else genesis(ev["run_id"])
            if ev["prev_hash"] != expected_prev or event_hash(ev) != ev["hash"] or ev["seq"] != len(prior):
                raise HTTPException(409, f"event {ev['run_id']}#{ev['seq']} does not chain onto the ledger")
            s.append([ev], blobs)
    elif body.kind == "checkpoint" and body.checkpoint:
        s.checkpoint(body.checkpoint)
    elif body.kind == "end" and body.run_id and body.summary:
        s.end_run(body.run_id, body.summary)
    return {"ok": True}


def _iso_now() -> str:
    from .recorder import iso

    return iso(now_ms())
