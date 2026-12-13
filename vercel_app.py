"""Vercel entrypoint for the `api` service.

Serverless instances have no database, so the first request on each instance
seeds the deterministic 30-day demo ledger into /tmp (under a second).
Set BLACKBOX_DB to a real ledger path to serve stored runs instead.
"""

from __future__ import annotations

import os
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT / "src"))

DB = Path(os.environ.setdefault("BLACKBOX_DB", str(Path(tempfile.gettempdir()) / "blackbox-demo.db")))

if not DB.exists():
    from blackbox.demo.history import build_history

    build_history(DB)

from blackbox.api import app  # noqa: E402

__all__ = ["app"]
