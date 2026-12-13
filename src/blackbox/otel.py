"""OpenTelemetry span exporter.

Any agent already instrumented with the OpenTelemetry GenAI conventions
(OpenAI Agents SDK, LangGraph, Strands, CrewAI and others) can stream into
Blackbox by adding one exporter:

    from opentelemetry.sdk.trace.export import SimpleSpanProcessor
    from blackbox.otel import BlackboxSpanExporter
    provider.add_span_processor(SimpleSpanProcessor(BlackboxSpanExporter(Recorder("ledger.db"))))

One trace becomes one run. Each span becomes one event when it ends. The GenAI
conventions are still marked Development upstream, so the mapping below is
pinned to the operation names in use as of December 2026.
"""

from __future__ import annotations

from collections.abc import Sequence
from typing import Any

from .recorder import Recorder, Run

OPERATION_TO_TYPE = {
    "invoke_agent": "invoke_agent",
    "create_agent": "note",
    "invoke_workflow": "note",
    "chat": "chat",
    "text_completion": "chat",
    "generate_content": "chat",
    "execute_tool": "execute_tool",
    "retrieval": "retrieval",
    "embeddings": "retrieval",
}

ATTR_MAP = {
    "gen_ai.request.model": "model",
    "gen_ai.response.model": "model",
    "gen_ai.usage.input_tokens": "tokens_in",
    "gen_ai.usage.output_tokens": "tokens_out",
    "gen_ai.tool.name": "tool",
    "gen_ai.agent.name": "agent_name",
    "gen_ai.provider.name": "provider",
    "gen_ai.conversation.id": "conversation",
}

try:  # optional dependency
    from opentelemetry.sdk.trace.export import SpanExporter, SpanExportResult

    _SUCCESS: Any = SpanExportResult.SUCCESS
    _Base: Any = SpanExporter
except ImportError:  # pragma: no cover - exercised only without the otel extra
    _SUCCESS = 0
    _Base = object


class BlackboxSpanExporter(_Base):  # type: ignore[misc]
    def __init__(self, recorder: Recorder, agent: str = "otel-agent", version: str = "") -> None:
        self.rec = recorder
        self.agent = agent
        self.version = version
        self._runs: dict[int, Run] = {}
        self._seq_of: dict[int, int] = {}

    def export(self, spans: Sequence[Any]) -> Any:
        for span in spans:
            self._one(span)
        return _SUCCESS

    def _one(self, span: Any) -> None:
        ctx = span.get_span_context() if hasattr(span, "get_span_context") else span.context
        trace_id, span_id = ctx.trace_id, ctx.span_id
        attrs = dict(span.attributes or {})
        op = str(attrs.get("gen_ai.operation.name", ""))
        run = self._runs.get(trace_id)
        if run is None:
            agent = str(attrs.get("gen_ai.agent.name", self.agent))
            run = self.rec.run(
                agent,
                self.version,
                run_id=f"otel-{trace_id:032x}"[:21],
                labels={"source": "otel", "trace_id": f"{trace_id:032x}"},
            )
            run.start()
            self._runs[trace_id] = run
        mapped = {v: attrs[k] for k, v in ATTR_MAP.items() if k in attrs}
        mapped = {k: (int(v) if isinstance(v, float) else v) for k, v in mapped.items()}
        parent_id = span.parent.span_id if getattr(span, "parent", None) else None
        latency = int((span.end_time - span.start_time) / 1_000_000) if span.end_time and span.start_time else None
        status = getattr(getattr(span, "status", None), "status_code", None)
        etype = OPERATION_TO_TYPE.get(op, "note")
        if status is not None and getattr(status, "name", "") == "ERROR":
            etype = "error"
        seq = run.event(
            etype,
            span.name,
            parent=self._seq_of.get(parent_id) if parent_id else None,
            input=attrs.get("gen_ai.tool.call.arguments") or attrs.get("gen_ai.input.messages"),
            output=attrs.get("gen_ai.tool.call.result") or attrs.get("gen_ai.output.messages"),
            ts=int(span.end_time / 1_000_000) if span.end_time else None,
            latency_ms=latency,
            span_id=f"{span_id:016x}",
            **mapped,
        )
        self._seq_of[span_id] = seq
        if parent_id is None:  # the root span ended: the run is over
            run.close("complete")
            del self._runs[trace_id]

    def shutdown(self) -> None:
        for run in list(self._runs.values()):
            run.close("incomplete")
        self._runs.clear()

    def force_flush(self, timeout_millis: int = 30000) -> bool:
        return True
