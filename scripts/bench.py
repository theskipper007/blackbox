"""Measures the recorder's overhead per event. Prints JSON used in the README and site."""

import json
import statistics
import tempfile
import time
from pathlib import Path

from blackbox import MemorySink, Recorder


def bench(sink, n=5000, rounds=5):
    per = []
    for _ in range(rounds):
        rec = Recorder(sink() if callable(sink) else sink)
        with rec.run("bench") as run:
            t = time.perf_counter()
            for i in range(n):
                run.tool("lookup", input={"id": i, "q": "customer account"}, output={"ok": True, "balance": 1200})
            per.append((time.perf_counter() - t) / n * 1e6)
    return round(statistics.median(per), 1)


with tempfile.TemporaryDirectory() as d:
    out = {"memory_us_per_event": bench(MemorySink), "sqlite_us_per_event": bench(lambda: str(Path(d) / f"b{time.time_ns()}.db"))}
print(json.dumps(out))
