"""MCP stdio proxy: records every tool call between an MCP client and server.

    blackbox proxy --db ledger.db -- npx -y @modelcontextprotocol/server-filesystem /data

Point the MCP client at this command instead of the server's own command. The
proxy passes every message through unchanged, in both directions, and records
`tools/call` requests with their results. The agent and the server need no
code change, and nothing is added to the messages they exchange.
"""

from __future__ import annotations

import asyncio
import json
import sys
from typing import Any

from .recorder import Recorder, Run


class ProxyRecorder:
    """Watches JSON-RPC messages and turns tool calls into events. Separate from I/O so it is easy to test."""

    def __init__(self, recorder: Recorder, server: str) -> None:
        self.rec = recorder
        self.server = server
        self.run: Run | None = None
        self.pending: dict[Any, tuple[str, Any, int]] = {}

    def _ensure_run(self, client: str = "mcp-client") -> Run:
        if self.run is None:
            self.run = self.rec.run(client, labels={"source": "mcp-proxy", "server": self.server})
            self.run.start()
        return self.run

    def from_client(self, line: str) -> None:
        msg = _parse(line)
        if msg is None:
            return
        if msg.get("method") == "initialize":
            info = (msg.get("params") or {}).get("clientInfo") or {}
            self._ensure_run(str(info.get("name", "mcp-client")))
        elif msg.get("method") == "tools/call" and "id" in msg:
            params = msg.get("params") or {}
            self._ensure_run()
            self.pending[msg["id"]] = (str(params.get("name", "?")), params.get("arguments"), self.rec.clock())

    def from_server(self, line: str) -> None:
        msg = _parse(line)
        if msg is None or "id" not in msg or msg["id"] not in self.pending:
            return
        name, args, start = self.pending.pop(msg["id"])
        run = self._ensure_run()
        latency = self.rec.clock() - start
        if "error" in msg:
            run.event("error", name, input=args, output=msg["error"], tool=name, latency_ms=latency, server=self.server)
            return
        result = msg.get("result") or {}
        etype = "error" if result.get("isError") else "execute_tool"
        run.event(
            etype,
            name,
            input=args,
            output=result.get("content", result),
            tool=name,
            latency_ms=latency,
            server=self.server,
        )

    def close(self) -> None:
        if self.run is not None:
            self.run.close("complete")


def _parse(line: str) -> dict[str, Any] | None:
    try:
        msg = json.loads(line)
    except (json.JSONDecodeError, UnicodeDecodeError):
        return None
    return msg if isinstance(msg, dict) else None


async def run_proxy(cmd: list[str], recorder: Recorder) -> int:
    proc = await asyncio.create_subprocess_exec(*cmd, stdin=asyncio.subprocess.PIPE, stdout=asyncio.subprocess.PIPE)
    watcher = ProxyRecorder(recorder, " ".join(cmd)[:200])
    loop = asyncio.get_running_loop()
    reader = asyncio.StreamReader()
    await loop.connect_read_pipe(lambda: asyncio.StreamReaderProtocol(reader), sys.stdin)

    async def client_to_server() -> None:
        assert proc.stdin is not None
        while line := await reader.readline():
            proc.stdin.write(line)  # pass through first, then record
            await proc.stdin.drain()
            watcher.from_client(line.decode(errors="replace"))
        proc.stdin.close()

    async def server_to_client() -> None:
        assert proc.stdout is not None
        while line := await proc.stdout.readline():
            sys.stdout.buffer.write(line)
            sys.stdout.buffer.flush()
            watcher.from_server(line.decode(errors="replace"))

    await asyncio.gather(client_to_server(), server_to_client())
    code = await proc.wait()
    watcher.close()
    return code
