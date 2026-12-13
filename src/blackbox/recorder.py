"""The recorder: attach it to an agent and every step becomes a hash-chained event.

    bb = Recorder("ledger.db")

    @bb.record("execute_tool")
    def lookup_payee(payee_id): ...

    with bb.run("payments-assistant", version="1.4", request="Pay INV-2207") as run:
        lookup_payee("P-100")
        run.guardrail("amount_limit", result="pass")
        run.decision("paid")

The recorder never writes into the agent's prompt or tool results: it only
observes, so it adds no tokens to the agent's context.
"""

from __future__ import annotations

import contextvars
import functools
import inspect
import json
import time
import uuid
from collections.abc import Callable
from datetime import UTC, datetime
from pathlib import Path
from typing import Any, Protocol

from .events import TYPES, canonical, event_hash, genesis, merkle_root, sha256
from .redact import redact

PREVIEW = 200


class Sink(Protocol):
    def begin_run(self, run: dict[str, Any]) -> None: ...
    def append(self, events: list[dict[str, Any]], blobs: dict[str, str] | None = None) -> None: ...
    def checkpoint(self, cp: dict[str, Any]) -> None: ...
    def end_run(self, run_id: str, summary: dict[str, Any]) -> None: ...


class Signer(Protocol):
    key_id: str

    def sign(self, data: bytes) -> str: ...


def iso(ms: int) -> str:
    return datetime.fromtimestamp(ms / 1000, UTC).strftime("%Y-%m-%dT%H:%M:%S.") + f"{ms % 1000:03d}Z"


def now_ms() -> int:
    return time.time_ns() // 1_000_000


_current: contextvars.ContextVar[Run | None] = contextvars.ContextVar("blackbox_run", default=None)


class Recorder:
    def __init__(
        self,
        sink: Sink | str | Path | None = None,
        *,
        signer: Signer | None = None,
        redact_payloads: bool = True,
        checkpoint_every: int = 50,
        strict: bool = False,
        clock: Callable[[], int] = now_ms,
        on_event: Callable[[dict[str, Any]], None] | None = None,
    ) -> None:
        if sink is None or isinstance(sink, str | Path):
            from .store import Store

            sink = Store(sink or "blackbox.db")
        self.sink = sink
        self.signer = signer
        self.redact = redact_payloads
        self.checkpoint_every = checkpoint_every
        self.strict = strict
        self.clock = clock
        self.on_event = on_event
        self.dropped: list[dict[str, Any]] = []  # events kept in memory when the sink failed (fail-open)

    def run(
        self,
        agent: str,
        version: str = "",
        *,
        request: Any = None,
        labels: dict[str, str] | None = None,
        run_id: str | None = None,
        actor: str = "user",
    ) -> Run:
        return Run(self, agent, version, request=request, labels=labels or {}, run_id=run_id, actor=actor)

    @staticmethod
    def current() -> Run | None:
        return _current.get()

    def record(
        self, type: str = "execute_tool", name: str | None = None
    ) -> Callable[[Callable[..., Any]], Callable[..., Any]]:
        """Decorator: records the call's arguments, result, latency and any exception as one event."""
        if type not in TYPES:
            raise ValueError(f"unknown event type {type!r}")

        def wrap(fn: Callable[..., Any]) -> Callable[..., Any]:
            label = name or fn.__name__
            sig = inspect.signature(fn)

            def args_of(a: tuple[Any, ...], kw: dict[str, Any]) -> dict[str, Any]:
                try:
                    bound = sig.bind_partial(*a, **kw)
                    return {k: v for k, v in bound.arguments.items() if k != "self"}
                except TypeError:
                    return {"args": list(a), **kw}

            if inspect.iscoroutinefunction(fn):

                @functools.wraps(fn)
                async def awrapper(*a: Any, **kw: Any) -> Any:
                    run = _current.get()
                    if run is None:
                        return await fn(*a, **kw)
                    start = self.clock()
                    try:
                        out = await fn(*a, **kw)
                    except Exception as exc:
                        run.event(
                            "error", label, input=args_of(a, kw), output=repr(exc), latency_ms=self.clock() - start
                        )
                        raise
                    run.event(type, label, input=args_of(a, kw), output=out, latency_ms=self.clock() - start)
                    return out

                return awrapper

            @functools.wraps(fn)
            def wrapper(*a: Any, **kw: Any) -> Any:
                run = _current.get()
                if run is None:
                    return fn(*a, **kw)
                start = self.clock()
                try:
                    out = fn(*a, **kw)
                except Exception as exc:
                    run.event("error", label, input=args_of(a, kw), output=repr(exc), latency_ms=self.clock() - start)
                    raise
                run.event(type, label, input=args_of(a, kw), output=out, latency_ms=self.clock() - start)
                return out

            return wrapper

        return wrap

    # ---- sink calls, fail-open unless strict ----

    def _write(self, fn: Callable[..., None], *args: Any) -> None:
        try:
            fn(*args)
        except Exception:
            if self.strict:
                raise
            self.dropped.append({"call": fn.__name__, "args": args})


class Run:
    def __init__(
        self,
        rec: Recorder,
        agent: str,
        version: str,
        *,
        request: Any,
        labels: dict[str, str],
        run_id: str | None,
        actor: str,
    ) -> None:
        self.rec = rec
        self.run_id = run_id or f"R-{uuid.uuid4().hex[:10]}"
        self.agent = agent
        self.version = version
        self.labels = labels
        self.request = request
        self.actor = actor
        self.seq = -1
        self.head = genesis(self.run_id)
        self.hashes: list[str] = []
        self.counts = {"approvals": 0, "flags": 0, "blocks": 0, "errors": 0, "tokens": 0, "cost_micros": 0}
        self.outcome: str | None = None
        self._token: contextvars.Token[Run | None] | None = None
        self._closed = False
        self._last_cp = -1

    # ---- lifecycle ----

    def __enter__(self) -> Run:
        self.start()
        return self

    def __exit__(self, exc_type: Any, exc: Any, tb: Any) -> None:
        if exc is not None:
            self.event("error", "run_failed", output=repr(exc))
        self.close("failed" if exc is not None else "complete")

    def start(self) -> None:
        self._token = _current.set(self)
        started = iso(self.rec.clock())
        self.rec._write(
            self.rec.sink.begin_run,
            {
                "run_id": self.run_id,
                "agent": self.agent,
                "version": self.version,
                "started_at": started,
                "labels": self.labels,
            },
        )
        self.event(
            "invoke_agent",
            self.agent,
            actor=self.actor,
            input=self.request,
            agent_version=self.version,
            **{f"label_{k}": v for k, v in self.labels.items()},
        )

    def close(self, status: str = "complete") -> None:
        if self._closed:
            return
        self._closed = True
        self._checkpoint()
        summary = {
            "ended_at": iso(self.rec.clock()),
            "status": status,
            "outcome": self.outcome,
            "events": self.seq + 1,
            "head_hash": self.head,
            **self.counts,
        }
        self.rec._write(self.rec.sink.end_run, self.run_id, summary)
        if self._token is not None:
            try:
                _current.reset(self._token)
            except ValueError:  # closed from another context
                _current.set(None)

    # ---- events ----

    def event(
        self,
        type: str,
        name: str,
        *,
        actor: str | None = None,
        parent: int | None = None,
        uses: list[int] | None = None,
        input: Any = None,
        output: Any = None,
        ts: int | None = None,
        **attrs: Any,
    ) -> int:
        if type not in TYPES:
            raise ValueError(f"unknown event type {type!r}")
        if self._closed:
            raise RuntimeError("run is closed")
        attrs = {k: v for k, v in attrs.items() if v is not None}
        blobs: dict[str, str] = {}
        in_ref, in_prev = self._payload(input, blobs)
        out_ref, out_prev = self._payload(output, blobs)
        self.seq += 1
        ev = {
            "run_id": self.run_id,
            "seq": self.seq,
            "ts": iso(ts if ts is not None else self.rec.clock()),
            "type": type,
            "name": name,
            "actor": actor or _default_actor(type),
            "parent": parent if parent is not None else (0 if self.seq > 0 else None),
            "uses": list(uses or []),
            "attrs": attrs,
            "input_ref": in_ref,
            "output_ref": out_ref,
            "input_preview": in_prev,
            "output_preview": out_prev,
            "prev_hash": self.head,
        }
        canonical(ev)  # fails fast on floats and non-string keys
        ev["hash"] = event_hash(ev)
        self.head = ev["hash"]
        self.hashes.append(ev["hash"])
        self._count(ev)
        self.rec._write(self.rec.sink.append, [ev], blobs)
        if self.rec.on_event:
            self.rec.on_event(ev)
        if (self.seq + 1) % self.rec.checkpoint_every == 0:
            self._checkpoint()
        return self.seq

    def _payload(self, value: Any, blobs: dict[str, str]) -> tuple[str | None, str | None]:
        if value is None:
            return None, None
        if self.rec.redact:
            value = redact(value)
        text = value if isinstance(value, str) else json.dumps(value, sort_keys=True, ensure_ascii=False, default=str)
        h = sha256(text.encode())
        blobs[h] = text
        return h, text[:PREVIEW]

    def _count(self, ev: dict[str, Any]) -> None:
        a = ev["attrs"]
        if ev["type"] == "approval":
            self.counts["approvals"] += 1
        if ev["type"] == "guardrail":
            if a.get("result") == "flag":
                self.counts["flags"] += 1
            if a.get("result") == "block":
                self.counts["blocks"] += 1
        if ev["type"] == "error":
            self.counts["errors"] += 1
        self.counts["tokens"] += int(a.get("tokens_in", 0)) + int(a.get("tokens_out", 0))
        self.counts["cost_micros"] += int(a.get("cost_micros", 0))

    def _checkpoint(self) -> None:
        if not self.hashes or self._last_cp == self.seq:
            return
        self._last_cp = self.seq
        body = {"run_id": self.run_id, "upto_seq": self.seq, "root": merkle_root(self.hashes)}
        cp = {**body, "ts": iso(self.rec.clock())}
        if self.rec.signer:
            cp["sig"] = self.rec.signer.sign(canonical(body))
            cp["key_id"] = self.rec.signer.key_id
        self.rec._write(self.rec.sink.checkpoint, cp)

    # ---- helpers with names auditors look for ----

    def chat(self, name: str, *, model: str, input: Any = None, output: Any = None, **attrs: Any) -> int:
        return self.event("chat", name, input=input, output=output, model=model, **attrs)

    def tool(self, name: str, *, input: Any = None, output: Any = None, **attrs: Any) -> int:
        return self.event("execute_tool", name, input=input, output=output, tool=name, **attrs)

    def retrieval(self, name: str, *, output: Any = None, **attrs: Any) -> int:
        return self.event("retrieval", name, output=output, **attrs)

    def guardrail(self, policy: str, *, result: str, reason: str | None = None, **attrs: Any) -> int:
        if result not in ("pass", "flag", "block"):
            raise ValueError("guardrail result must be pass, flag or block")
        return self.event("guardrail", policy, policy=policy, result=result, output=reason, **attrs)

    def approval(self, name: str, *, approver: str, decision: str, shown: Any = None, **attrs: Any) -> int:
        if decision not in ("approved", "rejected", "requested"):
            raise ValueError("approval decision must be approved, rejected or requested")
        return self.event(
            "approval",
            name,
            actor="human" if decision != "requested" else "agent",
            approver=approver,
            decision=decision,
            input=shown,
            **attrs,
        )

    def decision(self, outcome: str, *, reason: Any = None, **attrs: Any) -> int:
        self.outcome = outcome
        return self.event("decision", outcome, output=reason, outcome=outcome, **attrs)


def _default_actor(type: str) -> str:
    return {
        "chat": "model",
        "execute_tool": "tool",
        "retrieval": "data",
        "guardrail": "policy",
        "approval": "human",
        "invoke_agent": "user",
    }.get(type, "agent")


class MemorySink:
    """Keeps everything in memory. Used by tests and the hosted demo."""

    def __init__(self) -> None:
        self.runs: dict[str, dict[str, Any]] = {}
        self.events: list[dict[str, Any]] = []
        self.blobs: dict[str, str] = {}
        self.checkpoints: list[dict[str, Any]] = []

    def begin_run(self, run: dict[str, Any]) -> None:
        self.runs[run["run_id"]] = dict(run)

    def append(self, events: list[dict[str, Any]], blobs: dict[str, str] | None = None) -> None:
        self.events.extend(events)
        self.blobs.update(blobs or {})

    def checkpoint(self, cp: dict[str, Any]) -> None:
        self.checkpoints.append(cp)

    def end_run(self, run_id: str, summary: dict[str, Any]) -> None:
        self.runs[run_id].update(summary)


class HttpSink:
    """Sends events to a Blackbox API (`POST /api/v1/ingest`) in batches. Standard library only."""

    def __init__(self, url: str, api_key: str, batch: int = 50) -> None:
        self.url = url.rstrip("/")
        self.key = api_key
        self.batch = batch
        self._buf: list[dict[str, Any]] = []

    def _post(self, body: dict[str, Any]) -> None:
        import urllib.request

        if not self.url.startswith(("https://", "http://")):
            raise ValueError("HttpSink url must be http(s)")
        req = urllib.request.Request(  # noqa: S310 - scheme checked above
            
            f"{self.url}/api/v1/ingest",
            data=json.dumps(body).encode(),
            method="POST",
            headers={"content-type": "application/json", "authorization": f"Bearer {self.key}"},
        )
        with urllib.request.urlopen(req, timeout=5) as resp:  # noqa: S310 - URL is configured by the operator
            resp.read()

    def begin_run(self, run: dict[str, Any]) -> None:
        self._post({"kind": "begin", "run": run})

    def append(self, events: list[dict[str, Any]], blobs: dict[str, str] | None = None) -> None:
        self._buf.extend(
            {**e, "_blobs": {k: v for k, v in (blobs or {}).items() if k in (e.get("input_ref"), e.get("output_ref"))}}
            for e in events
        )
        if len(self._buf) >= self.batch:
            self.flush()

    def flush(self) -> None:
        if self._buf:
            self._post({"kind": "events", "events": self._buf})
            self._buf = []

    def checkpoint(self, cp: dict[str, Any]) -> None:
        self.flush()
        self._post({"kind": "checkpoint", "checkpoint": cp})

    def end_run(self, run_id: str, summary: dict[str, Any]) -> None:
        self.flush()
        self._post({"kind": "end", "run_id": run_id, "summary": summary})
