"""Command line: blackbox verify | query | proxy | demo | serve."""

from __future__ import annotations

import argparse
import asyncio
import json
import sys
from typing import Any


def _print(obj: Any) -> None:
    print(json.dumps(obj, indent=2, default=str))


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(prog="blackbox", description="Tamper-evident flight recorder for AI agents.")
    sub = p.add_subparsers(dest="cmd", required=True)

    v = sub.add_parser("verify", help="re-check every hash and link in a ledger")
    v.add_argument("--db", default="blackbox.db")
    v.add_argument("--run", help="one run id (default: all runs)")

    q = sub.add_parser("query", help='run a query, e.g. "FROM runs WHERE flags > 0"')
    q.add_argument("q")
    q.add_argument("--db", default="blackbox.db")

    x = sub.add_parser("proxy", help="record MCP tool calls: blackbox proxy -- <server command>")
    x.add_argument("--db", default="blackbox.db")
    x.add_argument("command", nargs=argparse.REMAINDER)

    d = sub.add_parser("demo", help="seed a ledger with 30 days of simulated payments-agent runs")
    d.add_argument("--db", default="blackbox-demo.db")

    s = sub.add_parser("serve", help="serve the API (needs the api extra)")
    s.add_argument("--db", default="blackbox-demo.db")
    s.add_argument("--port", type=int, default=8000)

    a = p.parse_args(argv)
    from .store import Store

    if a.cmd == "verify":
        from .verify import verify_events

        st = Store(a.db, read_only=True)
        ids = [a.run] if a.run else [r["run_id"] for r in st.runs(limit=10**9)]
        bad = 0
        for rid in ids:
            res = verify_events(rid, st.events(rid), st.checkpoints(rid))
            if not res["ok"]:
                bad += 1
                print(f"{rid}: BROKEN at seq {res['first_bad_seq']}: {res['reason']}")
        print(f"verified {len(ids)} runs, {bad} broken")
        return 1 if bad else 0
    if a.cmd == "query":
        from .query import QueryError, run_query

        try:
            _print(run_query(Store(a.db, read_only=True), a.q))
        except QueryError as e:
            print(f"query error: {e}", file=sys.stderr)
            return 2
        return 0
    if a.cmd == "proxy":
        from .mcp_proxy import run_proxy
        from .recorder import Recorder

        cmd = a.command[1:] if a.command[:1] == ["--"] else a.command
        if not cmd:
            print("usage: blackbox proxy [--db FILE] -- <mcp server command>", file=sys.stderr)
            return 2
        return asyncio.run(run_proxy(cmd, Recorder(a.db)))
    if a.cmd == "demo":
        from .demo.history import build_history

        _print(build_history(a.db))
        return 0
    if a.cmd == "serve":
        import os

        import uvicorn

        os.environ["BLACKBOX_DB"] = a.db
        from .api import app

        uvicorn.run(app, host="127.0.0.1", port=a.port)
        return 0
    return 2


if __name__ == "__main__":
    sys.exit(main())
