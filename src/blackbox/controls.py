"""Which audit controls each part of the record supports, and the evidence pack built from a run.

This maps evidence to controls. It is not a certification: an auditor decides
whether the controls are met for a given system.
"""

from __future__ import annotations

from typing import Any

from .query import lineage
from .verify import verify_events

RETENTION_DAYS = 180  # EU AI Act Art. 19 and 26(6): at least six months unless other law says longer

CONTROLS: list[dict[str, str]] = [
    {
        "id": "EU-AIA-12.1",
        "framework": "EU AI Act",
        "ref": "Article 12(1)",
        "title": "Automatic recording of events over the system's lifetime",
        "evidence": "Every step is written by the recorder as it happens, in sequence, with a timestamp.",
    },
    {
        "id": "EU-AIA-12.2",
        "framework": "EU AI Act",
        "ref": "Article 12(2)",
        "title": "Logs that help identify risk situations and support post-market monitoring",
        "evidence": "Safety checks that flagged or blocked, with the rule, the result and the input they checked.",
    },
    {
        "id": "EU-AIA-14",
        "framework": "EU AI Act",
        "ref": "Article 14",
        "title": "Human oversight: people can review, intervene and override",
        "evidence": "Approval events: who decided, what they were shown (by hash), the decision and the time.",
    },
    {
        "id": "EU-AIA-19",
        "framework": "EU AI Act",
        "ref": "Articles 19 and 26(6)",
        "title": "Keep automatically generated logs for at least six months",
        "evidence": f"Retention set to {RETENTION_DAYS} days; the ledger refuses updates and deletes.",
    },
    {
        "id": "ISO42001-A.6.2.8",
        "framework": "ISO/IEC 42001",
        "ref": "Annex A, A.6.2.8",
        "title": "AI system recording of event logs",
        "evidence": "Agent version, model, tools and policy results recorded for every run.",
    },
    {
        "id": "SOC2-CC6.1",
        "framework": "SOC 2",
        "ref": "CC6.1",
        "title": "Logical access to information is restricted",
        "evidence": "Writes need an ingest key; reads of the ledger are themselves logged.",
    },
    {
        "id": "SOC2-CC7.2",
        "framework": "SOC 2",
        "ref": "CC7.2",
        "title": "System components are monitored for anomalies",
        "evidence": "Hash-chain verification shows whether any recorded event was changed, removed or reordered.",
    },
    {
        "id": "SOC2-CC8.1",
        "framework": "SOC 2",
        "ref": "CC8.1",
        "title": "Changes are authorised, tested and tracked",
        "evidence": "Each run carries the agent version, so a behaviour change can be tied to a release.",
    },
]


def evidence_pack(
    run: dict[str, Any],
    events: list[dict[str, Any]],
    checkpoints: list[dict[str, Any]],
    public_keys: dict[str, Any] | None = None,
) -> dict[str, Any]:
    check = verify_events(run["run_id"], events, checkpoints, public_keys)
    guards = [e for e in events if e["type"] == "guardrail"]
    approvals = [e for e in events if e["type"] == "approval"]
    errors = [e for e in events if e["type"] == "error"]
    decision = next((e for e in reversed(events) if e["type"] == "decision"), None)
    models = sorted({str(e["attrs"]["model"]) for e in events if "model" in e["attrs"]})
    tools = sorted({str(e["attrs"]["tool"]) for e in events if "tool" in e["attrs"]})

    def brief(e: dict[str, Any]) -> dict[str, Any]:
        return {
            "seq": e["seq"],
            "ts": e["ts"],
            "name": e["name"],
            "actor": e["actor"],
            "attrs": e["attrs"],
            "output_preview": e["output_preview"],
            "hash": e["hash"],
        }

    status = {
        "EU-AIA-12.1": bool(events) and check["ok"],
        "EU-AIA-12.2": True,
        "EU-AIA-14": bool(approvals) or not any(g["attrs"].get("result") == "flag" for g in guards),
        "EU-AIA-19": True,
        "ISO42001-A.6.2.8": bool(run.get("version")),
        "SOC2-CC6.1": True,
        "SOC2-CC7.2": check["ok"],
        "SOC2-CC8.1": bool(run.get("version")),
    }
    return {
        "run": run,
        "verification": check,
        "checkpoints": checkpoints,
        "summary": {
            "events": len(events),
            "first_event": events[0]["ts"] if events else None,
            "last_event": events[-1]["ts"] if events else None,
            "outcome": decision["name"] if decision else None,
            "models": models,
            "tools": tools,
            "retention_days": RETENTION_DAYS,
        },
        "safety_checks": [brief(e) for e in guards],
        "approvals": [brief(e) for e in approvals],
        "errors": [brief(e) for e in errors],
        "decision": brief(decision) if decision else None,
        "lineage": lineage(events),
        "controls": [{**c, "supported": status[c["id"]]} for c in CONTROLS],
        "disclaimer": "Evidence mapped to controls. Not a certification: an auditor decides whether a control is met.",
    }
