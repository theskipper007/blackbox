import json
from types import SimpleNamespace

from blackbox import MemorySink, Recorder, verify_events
from blackbox.mcp_proxy import ProxyRecorder
from blackbox.otel import BlackboxSpanExporter


def span(name, sid, parent=None, attrs=None, start=1_000_000_000, end=1_500_000_000):
    return SimpleNamespace(
        name=name,
        attributes=attrs or {},
        start_time=start,
        end_time=end,
        status=None,
        context=SimpleNamespace(trace_id=0xABC, span_id=sid),
        parent=SimpleNamespace(span_id=parent) if parent else None,
    )


def test_otel_trace_becomes_one_verified_run():
    sink = MemorySink()
    exp = BlackboxSpanExporter(Recorder(sink))
    exp.export(
        [
            span(
                "chat gpt",
                2,
                1,
                {
                    "gen_ai.operation.name": "chat",
                    "gen_ai.request.model": "m",
                    "gen_ai.usage.input_tokens": 10,
                    "gen_ai.usage.output_tokens": 5,
                },
            ),
            span("execute_tool lookup", 3, 1, {"gen_ai.operation.name": "execute_tool", "gen_ai.tool.name": "lookup"}),
            span(
                "invoke_agent support",
                1,
                None,
                {"gen_ai.operation.name": "invoke_agent", "gen_ai.agent.name": "support"},
            ),
        ]
    )
    types = [e["type"] for e in sink.events]
    assert types == ["invoke_agent", "chat", "execute_tool", "invoke_agent"]
    run_id = sink.events[0]["run_id"]
    assert sink.runs[run_id]["status"] == "complete" and sink.runs[run_id]["tokens"] == 15
    assert verify_events(run_id, sink.events, sink.checkpoints)["ok"]


def test_mcp_proxy_records_tool_calls_without_changing_messages():
    sink = MemorySink()
    w = ProxyRecorder(Recorder(sink), "fs-server")
    w.from_client(
        json.dumps(
            {"jsonrpc": "2.0", "id": 0, "method": "initialize", "params": {"clientInfo": {"name": "desktop-agent"}}}
        )
    )
    w.from_client(
        json.dumps(
            {
                "jsonrpc": "2.0",
                "id": 1,
                "method": "tools/call",
                "params": {"name": "read_file", "arguments": {"path": "/a"}},
            }
        )
    )
    w.from_server(json.dumps({"jsonrpc": "2.0", "id": 1, "result": {"content": [{"type": "text", "text": "hi"}]}}))
    w.from_client(json.dumps({"jsonrpc": "2.0", "id": 2, "method": "tools/call", "params": {"name": "rm"}}))
    w.from_server(json.dumps({"jsonrpc": "2.0", "id": 2, "error": {"code": -1, "message": "denied"}}))
    w.from_server("not json")
    w.close()
    names = [(e["type"], e["name"]) for e in sink.events]
    assert names == [("invoke_agent", "desktop-agent"), ("execute_tool", "read_file"), ("error", "rm")]
