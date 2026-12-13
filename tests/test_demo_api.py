import pytest
from fastapi.testclient import TestClient

from blackbox.demo.agent import SCENARIOS


@pytest.fixture(scope="module")
def client(tmp_path_factory):
    import os

    db = tmp_path_factory.mktemp("api") / "demo.db"
    from blackbox.demo.history import build_history

    build_history(db)
    os.environ["BLACKBOX_DB"] = str(db)
    import blackbox.api as api

    api.DB_PATH = db
    api._store_cache = None
    return TestClient(api.app)


def test_every_scenario_runs_and_verifies(client):
    for sc in SCENARIOS:
        r = client.post("/api/v1/demo/run", json={"scenario": sc, "human": "approved"}).json()
        assert r["verification"]["ok"], sc
        assert r["run"]["outcome"] in ("paid", "refused", "held")


def test_approval_pause_then_resume_keeps_the_same_prefix(client):
    first = client.post("/api/v1/demo/run", json={"scenario": "large-payment"}).json()
    assert first["run"]["status"] == "awaiting_approval"
    rid, started = first["run"]["run_id"], first["run"]["started_ms"]
    done = client.post(
        "/api/v1/demo/run",
        json={"scenario": "large-payment", "run_id": rid, "started_ms": started, "human": "rejected"},
    ).json()
    n = len(first["events"])
    assert [e["hash"] for e in done["events"][:n]] == [e["hash"] for e in first["events"]]
    assert done["run"]["outcome"] == "held"


def test_reads_stats_evidence_and_verify(client):
    runs = client.get("/api/v1/runs?limit=5").json()
    rid = runs[0]["run_id"]
    assert client.get(f"/api/v1/runs/{rid}/verify").json()["ok"]
    ev = client.get(f"/api/v1/runs/{rid}/evidence").json()
    assert {c["id"] for c in ev["controls"]} >= {"EU-AIA-12.1", "SOC2-CC7.2"}
    stats = client.get("/api/v1/stats").json()
    assert stats["totals"]["runs"] == 257 and stats["oversight_gaps"]


def test_evidence_shows_the_oversight_gap(client):
    gap = client.get("/api/v1/stats").json()["oversight_gaps"][0]["run_id"]
    ev = client.get(f"/api/v1/runs/{gap}/evidence").json()
    assert next(c for c in ev["controls"] if c["id"] == "EU-AIA-14")["supported"] is False


def test_posted_tampered_copy_fails(client):
    r = client.post("/api/v1/demo/run", json={"scenario": "clean-payment"}).json()
    evs = r["events"]
    evs[4]["attrs"]["result"] = "block"
    out = client.post("/api/v1/verify", json={"run_id": r["run"]["run_id"], "events": evs}).json()
    assert not out["ok"] and out["first_bad_seq"] == 4


def test_query_errors_are_400(client):
    assert client.post("/api/v1/query", json={"q": "nope = 1"}).status_code == 400


def test_ingest_is_off_by_default(client):
    assert client.post("/api/v1/ingest", json={"kind": "begin"}).status_code == 403
