"""Seeds 30 days of demo history: about 260 runs across three agent versions.

Version 1.3 (live for four days) has a bug: when the bank-details check flags
a payee, it pays without asking a person. The query console finds those runs,
and their evidence packs show the human-oversight gap.
"""

from __future__ import annotations

import random
from datetime import UTC, datetime, timedelta
from pathlib import Path

from ..recorder import Recorder
from ..store import Store
from ..verify import Ed25519Signer
from .agent import SCENARIOS, SimClock, simulate

END = datetime(2026, 12, 12, 4, 0, tzinfo=UTC)  # 08:00 in Dubai
DAYS = 30
WEIGHTS = {
    "clean-payment": 46,
    "tool-timeout": 8,
    "duplicate-invoice": 9,
    "changed-bank-details": 14,
    "hidden-instruction": 7,
    "large-payment": 16,
}
REVIEWERS = ["payments-reviewer-02", "payments-reviewer-05", "payments-reviewer-07"]
DEMO_SEED = b"blackbox-demo-signing-key-v1"  # public demo key: fine for a demo, never for production


def version_on(day: int) -> str:
    if day < 17:
        return "1.2"
    if day < 21:
        return "1.3"
    return "1.4"


def demo_signer() -> Ed25519Signer:
    return Ed25519Signer.from_seed(DEMO_SEED, key_id="demo-key-1")


def build_history(db: str | Path, seed: int = 7) -> dict[str, int]:
    db = Path(db)
    if db.exists():
        db.unlink()
    store = Store(db)
    signer = demo_signer()
    rng = random.Random(seed)
    start = END - timedelta(days=DAYS)
    n = 0
    ids = list(WEIGHTS)
    weights = list(WEIGHTS.values())
    for day in range(DAYS):
        day_start = start + timedelta(days=day)
        weekend = day_start.weekday() in (5, 6)  # UAE weekend: Saturday and Sunday
        per_day = rng.randint(4, 7) if weekend else rng.randint(8, 12)
        times = sorted(rng.randint(0, 10 * 3600) for _ in range(per_day))  # 08:00 to 18:00 Dubai
        for t in times:
            n += 1
            sc = rng.choices(ids, weights)[0]
            clock = SimClock(int((day_start + timedelta(seconds=t)).timestamp() * 1000))
            rec = Recorder(store, signer=signer, clock=clock, checkpoint_every=50)
            simulate(
                rec,
                clock,
                sc,
                run_id=f"R-{n:04d}",
                version=version_on(day),
                stop_for_approval=False,
                approver=rng.choice(REVIEWERS),
                seed=rng.randint(0, 2**31),
            )
    store.close()
    return {"runs": n, "scenarios": len(SCENARIOS)}


if __name__ == "__main__":  # pragma: no cover
    import sys

    print(build_history(sys.argv[1] if len(sys.argv) > 1 else "blackbox-demo.db"))
