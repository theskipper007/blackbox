"""The event record and how it is hashed.

Every event is hashed as canonical JSON: keys sorted, no spaces, UTF-8, and no
floats (money is in micro-units, time in whole milliseconds). Those rules make
the same bytes in Python and in a browser, so anyone can re-check a chain.
"""

from __future__ import annotations

import hashlib
import json
from typing import Any

# Event types follow the OpenTelemetry GenAI operation names where one exists.
TYPES = (
    "invoke_agent",  # the run starts: who asked for what
    "chat",  # a model call
    "retrieval",  # a document or record the agent read
    "execute_tool",  # a tool call and its result
    "guardrail",  # a safety rule and its result
    "approval",  # a person approved or rejected something
    "decision",  # the agent's final outcome
    "error",  # something failed
    "note",  # anything else worth keeping
)

FIELDS = (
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
)


def canonical(obj: Any) -> bytes:
    _check(obj)
    return json.dumps(obj, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode()


def _check(obj: Any) -> None:
    if isinstance(obj, float):
        raise TypeError("floats are not allowed in a hashed event: use integer micro-units or milliseconds")
    if isinstance(obj, dict):
        for k, v in obj.items():
            if not isinstance(k, str):
                raise TypeError("event keys must be strings")
            _check(v)
    elif isinstance(obj, list | tuple):
        for v in obj:
            _check(v)


def sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def genesis(run_id: str) -> str:
    """The prev_hash of a run's first event."""
    return sha256(f"blackbox:{run_id}".encode())


def event_hash(event: dict[str, Any]) -> str:
    body = {k: event.get(k) for k in FIELDS}
    return sha256(canonical(body))


def merkle_root(hashes: list[str]) -> str:
    """Root of a binary Merkle tree over hex digests (last node repeated on odd levels)."""
    if not hashes:
        return sha256(b"")
    level = [bytes.fromhex(h) for h in hashes]
    while len(level) > 1:
        if len(level) % 2:
            level.append(level[-1])
        level = [hashlib.sha256(level[i] + level[i + 1]).digest() for i in range(0, len(level), 2)]
    return level[0].hex()
