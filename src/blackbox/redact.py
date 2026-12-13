"""Remove secrets and personal data before anything is stored.

Runs inside the agent's process, so redacted values never leave it.
"""

from __future__ import annotations

import re
from typing import Any

PATTERNS: list[tuple[str, re.Pattern[str]]] = [
    ("API_KEY", re.compile(r"\b(sk-[A-Za-z0-9_\-]{16,}|sk-ant-[A-Za-z0-9_\-]{16,}|AKIA[0-9A-Z]{16})\b")),
    ("BEARER", re.compile(r"(?i)bearer\s+[A-Za-z0-9._\-]{16,}")),
    ("EMAIL", re.compile(r"\b[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}\b")),
    ("EMIRATES_ID", re.compile(r"\b784-?\d{4}-?\d{7}-?\d\b")),
    ("CARD", re.compile(r"\b(?:\d[ -]?){13,16}\b")),
]

# IBANs are kept but masked to the last 4 characters: an auditor needs to see
# that the account changed, not the full number.
IBAN = re.compile(r"\b([A-Z]{2}\d{2})((?:\s?[A-Z0-9]{4}){2,7})(\s?[A-Z0-9]{1,4})\b")


def _mask_iban(m: re.Match[str]) -> str:
    tail = m.group(0).replace(" ", "")[-4:]
    return f"{m.group(1)}****{tail}"


def redact_text(text: str) -> str:
    text = IBAN.sub(_mask_iban, text)
    for label, pat in PATTERNS:
        text = pat.sub(f"[{label}]", text)
    return text


def redact(obj: Any) -> Any:
    if isinstance(obj, str):
        return redact_text(obj)
    if isinstance(obj, dict):
        return {k: redact(v) for k, v in obj.items()}
    if isinstance(obj, list | tuple):
        return [redact(v) for v in obj]
    return obj
