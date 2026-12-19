"""Append-only SQLite ledger.

SQLite triggers refuse UPDATE and DELETE on events and checkpoints, so the only
way to change history is to drop the triggers first, and the hash chain then
shows exactly which event was touched.
"""

from __future__ import annotations

import json
import sqlite3
import threading
from collections.abc import Iterable
from pathlib import Path
from typing import Any

SCHEMA = """
CREATE TABLE IF NOT EXISTS runs (
  run_id TEXT PRIMARY KEY,
  agent TEXT NOT NULL,
  version TEXT NOT NULL DEFAULT '',
  started_at TEXT NOT NULL,
  ended_at TEXT,
  status TEXT NOT NULL DEFAULT 'running',
  outcome TEXT,
  labels TEXT NOT NULL DEFAULT '{}',
  events INTEGER NOT NULL DEFAULT 0,
  approvals INTEGER NOT NULL DEFAULT 0,
  flags INTEGER NOT NULL DEFAULT 0,
  blocks INTEGER NOT NULL DEFAULT 0,
  errors INTEGER NOT NULL DEFAULT 0,
  tokens INTEGER NOT NULL DEFAULT 0,
  cost_micros INTEGER NOT NULL DEFAULT 0,
  head_hash TEXT
);
CREATE TABLE IF NOT EXISTS events (
  run_id TEXT NOT NULL,
  seq INTEGER NOT NULL,
  ts TEXT NOT NULL,
  type TEXT NOT NULL,
  name TEXT NOT NULL,
  actor TEXT NOT NULL,
  parent INTEGER,
  uses TEXT NOT NULL DEFAULT '[]',
  attrs TEXT NOT NULL DEFAULT '{}',
  input_ref TEXT,
  output_ref TEXT,
  input_preview TEXT,
  output_preview TEXT,
  prev_hash TEXT NOT NULL,
  hash TEXT NOT NULL,
  PRIMARY KEY (run_id, seq)
);
CREATE INDEX IF NOT EXISTS events_type ON events(type, name);
CREATE TABLE IF NOT EXISTS blobs (hash TEXT PRIMARY KEY, body TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS checkpoints (
  run_id TEXT NOT NULL,
  upto_seq INTEGER NOT NULL,
  root TEXT NOT NULL,
  sig TEXT,
  key_id TEXT,
  ts TEXT NOT NULL,
  PRIMARY KEY (run_id, upto_seq)
);
CREATE TABLE IF NOT EXISTS access_log (ts TEXT NOT NULL, who TEXT NOT NULL, action TEXT NOT NULL, target TEXT);
CREATE TRIGGER IF NOT EXISTS events_no_update BEFORE UPDATE ON events
  BEGIN SELECT RAISE(ABORT, 'ledger is append-only'); END;
CREATE TRIGGER IF NOT EXISTS events_no_delete BEFORE DELETE ON events
  BEGIN SELECT RAISE(ABORT, 'ledger is append-only'); END;
CREATE TRIGGER IF NOT EXISTS checkpoints_no_update BEFORE UPDATE ON checkpoints
  BEGIN SELECT RAISE(ABORT, 'ledger is append-only'); END;
CREATE TRIGGER IF NOT EXISTS checkpoints_no_delete BEFORE DELETE ON checkpoints
  BEGIN SELECT RAISE(ABORT, 'ledger is append-only'); END;
"""

EVENT_COLS = (
    "run_id",
    "seq",
    "ts",
    "type",
    "name",
    "actor",
    "parent",
    "uses",
    "attrs",
    "input_ref",
    "output_ref",
    "input_preview",
    "output_preview",
    "prev_hash",
    "hash",
)


class Store:
    def __init__(self, path: str | Path = "blackbox.db", read_only: bool = False) -> None:
        self.path = str(path)
        uri = f"file:{self.path}?mode=ro" if read_only else f"file:{self.path}"
        self._db = sqlite3.connect(uri, uri=True, check_same_thread=False, isolation_level=None)
        self._db.row_factory = sqlite3.Row
        self._lock = threading.Lock()
        if not read_only:
            self._db.execute("PRAGMA journal_mode=WAL")
            self._db.executescript(SCHEMA)

    # ---- writes (used by the recorder) ----

    def begin_run(self, run: dict[str, Any]) -> None:
        with self._lock:
            self._db.execute(
                "INSERT INTO runs (run_id, agent, version, started_at, labels) VALUES (?,?,?,?,?)",
                (
                    run["run_id"],
                    run["agent"],
                    run.get("version", ""),
                    run["started_at"],
                    json.dumps(run.get("labels", {}), sort_keys=True),
                ),
            )

    def append(self, events: Iterable[dict[str, Any]], blobs: dict[str, str] | None = None) -> None:
        rows = []
        for e in events:
            rows.append(
                tuple(
                    json.dumps(e[c], sort_keys=True, separators=(",", ":")) if c in ("uses", "attrs") else e.get(c)
                    for c in EVENT_COLS
                )
            )
        with self._lock:
            self._db.execute("BEGIN")
            try:
                if blobs:
                    self._db.executemany("INSERT OR IGNORE INTO blobs (hash, body) VALUES (?,?)", blobs.items())
                self._db.executemany(
                    f"INSERT INTO events ({','.join(EVENT_COLS)}) VALUES ({','.join('?' * len(EVENT_COLS))})", rows  # nosec B608
                )
                self._db.execute("COMMIT")
            except Exception:
                self._db.execute("ROLLBACK")
                raise

    def checkpoint(self, cp: dict[str, Any]) -> None:
        with self._lock:
            self._db.execute(
                "INSERT INTO checkpoints (run_id, upto_seq, root, sig, key_id, ts) VALUES (?,?,?,?,?,?)",
                (cp["run_id"], cp["upto_seq"], cp["root"], cp.get("sig"), cp.get("key_id"), cp["ts"]),
            )

    def end_run(self, run_id: str, summary: dict[str, Any]) -> None:
        cols = (
            "ended_at",
            "status",
            "outcome",
            "events",
            "approvals",
            "flags",
            "blocks",
            "errors",
            "tokens",
            "cost_micros",
            "head_hash",
        )
        with self._lock:
            self._db.execute(
                f"UPDATE runs SET {', '.join(c + '=?' for c in cols)} WHERE run_id=?",  # nosec B608
                (*[summary.get(c) for c in cols], run_id),
            )

    def log_access(self, ts: str, who: str, action: str, target: str | None = None) -> None:
        with self._lock:
            self._db.execute("INSERT INTO access_log VALUES (?,?,?,?)", (ts, who, action, target))

    # ---- reads ----

    def run(self, run_id: str) -> dict[str, Any] | None:
        row = self._db.execute("SELECT * FROM runs WHERE run_id=?", (run_id,)).fetchone()
        return _run(row) if row else None

    def runs(self, limit: int = 100, offset: int = 0) -> list[dict[str, Any]]:
        rows = self._db.execute("SELECT * FROM runs ORDER BY started_at DESC LIMIT ? OFFSET ?", (limit, offset))
        return [_run(r) for r in rows]

    def events(self, run_id: str) -> list[dict[str, Any]]:
        rows = self._db.execute("SELECT * FROM events WHERE run_id=? ORDER BY seq", (run_id,))
        return [_event(r) for r in rows]

    def checkpoints(self, run_id: str) -> list[dict[str, Any]]:
        rows = self._db.execute("SELECT * FROM checkpoints WHERE run_id=? ORDER BY upto_seq", (run_id,))
        return [dict(r) for r in rows]

    def blob(self, h: str) -> str | None:
        row = self._db.execute("SELECT body FROM blobs WHERE hash=?", (h,)).fetchone()
        return row["body"] if row else None

    def sql(self, query: str, params: Iterable[Any] = ()) -> list[sqlite3.Row]:
        return self._db.execute(query, tuple(params)).fetchall()

    def close(self) -> None:
        self._db.close()


def _run(row: sqlite3.Row) -> dict[str, Any]:
    d = dict(row)
    d["labels"] = json.loads(d["labels"])
    return d


def _event(row: sqlite3.Row) -> dict[str, Any]:
    d = dict(row)
    d["uses"] = json.loads(d["uses"])
    d["attrs"] = json.loads(d["attrs"])
    return d
