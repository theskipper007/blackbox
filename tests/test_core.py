import sqlite3
import time

import pytest

from blackbox import MemorySink, Recorder, Store, verify_events
from blackbox.events import canonical, event_hash
from blackbox.redact import redact_text


def make(tmp_path, n=5):
    db = tmp_path / "l.db"
    rec = Recorder(db)
    with rec.run("agent", "1.0", request="do it") as run:
        for i in range(n):
            run.tool("t", input={"i": i}, output={"ok": True})
        run.decision("done")
    return db, run.run_id


def test_chain_verifies(tmp_path):
    db, rid = make(tmp_path)
    st = Store(db)
    res = verify_events(rid, st.events(rid), st.checkpoints(rid))
    assert res["ok"] and res["checked"] == 7
    assert all(c["root_ok"] for c in res["checkpoints"])


def test_ledger_refuses_update_and_delete(tmp_path):
    db, rid = make(tmp_path)
    con = sqlite3.connect(db)
    with pytest.raises(sqlite3.IntegrityError, match="append-only"):
        con.execute("UPDATE events SET name='x' WHERE seq=1")
    with pytest.raises(sqlite3.IntegrityError, match="append-only"):
        con.execute("DELETE FROM events WHERE seq=1")


def test_tamper_is_found_at_the_exact_event(tmp_path):
    db, rid = make(tmp_path)
    con = sqlite3.connect(db)
    con.execute("DROP TRIGGER events_no_update")
    con.execute("UPDATE events SET output_preview='{\"ok\": false}' WHERE seq=3")
    con.commit()
    st = Store(db, read_only=True)
    res = verify_events(rid, st.events(rid), st.checkpoints(rid))
    assert not res["ok"] and res["first_bad_seq"] == 3 and "content changed" in res["reason"]


def test_deleted_event_is_found(tmp_path):
    db, rid = make(tmp_path)
    con = sqlite3.connect(db)
    con.execute("DROP TRIGGER events_no_delete")
    con.execute("DELETE FROM events WHERE seq=2")
    con.commit()
    st = Store(db, read_only=True)
    res = verify_events(rid, st.events(rid), st.checkpoints(rid))
    assert not res["ok"] and res["first_bad_seq"] == 2


def test_rehashing_a_changed_event_still_breaks_the_next_link(tmp_path):
    sink = MemorySink()
    rec = Recorder(sink)
    with rec.run("a") as run:
        run.tool("x", output="1")
        run.tool("y", output="2")
    evs = [dict(e) for e in sink.events]
    evs[1]["name"] = "forged"
    evs[1]["hash"] = event_hash(evs[1])  # attacker recomputes this one hash
    res = verify_events(run.run_id, evs, sink.checkpoints)
    assert not res["ok"] and res["first_bad_seq"] == 2


def test_signed_checkpoints(tmp_path):
    from blackbox.verify import Ed25519Signer

    s = Ed25519Signer()
    sink = MemorySink()
    with Recorder(sink, signer=s, checkpoint_every=2).run("a") as run:
        for _ in range(5):
            run.tool("t")
    res = verify_events(run.run_id, sink.events, sink.checkpoints, {s.key_id: s.public_key})
    assert res["ok"] and len(res["checkpoints"]) == 3 and all(c["sig_ok"] for c in res["checkpoints"])
    bad = [dict(c) for c in sink.checkpoints]
    bad[0]["root"] = "00" * 32
    assert not verify_events(run.run_id, sink.events, bad, {s.key_id: s.public_key})["ok"]


def test_decorator_records_calls_and_errors():
    sink = MemorySink()
    rec = Recorder(sink)

    @rec.record("execute_tool")
    def add(a, b):
        return a + b

    @rec.record("execute_tool")
    def boom():
        raise RuntimeError("nope")

    assert add(1, 2) == 3  # outside a run: no event, no change in behaviour
    with rec.run("a"):
        add(2, 3)
        with pytest.raises(RuntimeError):
            boom()
    names = [(e["type"], e["name"]) for e in sink.events]
    assert ("execute_tool", "add") in names and ("error", "boom") in names


def test_no_floats_in_hashed_events():
    with pytest.raises(TypeError):
        canonical({"cost": 0.1})


def test_fail_open_keeps_the_agent_running():
    class Broken(MemorySink):
        def append(self, *a, **k):
            raise OSError("disk full")

    rec = Recorder(Broken())
    with rec.run("a") as run:
        run.tool("t")
    assert rec.dropped  # kept, not lost silently
    strict = Recorder(Broken(), strict=True)
    with pytest.raises(OSError):
        with strict.run("a"):
            pass


def test_redaction():
    out = redact_text("mail a@b.com key sk-ant-abcdefghijklmnopqrstu iban AE07 0331 2345 6789 0123 456")
    assert "a@b.com" not in out and "sk-ant" not in out
    assert "AE07****3456" in out


def test_overhead_is_small():
    rec = Recorder(MemorySink())
    with rec.run("a") as run:
        t = time.perf_counter()
        for i in range(2000):
            run.tool("t", input={"i": i}, output={"ok": True})
        per = (time.perf_counter() - t) / 2000
    assert per < 0.001, f"{per * 1e6:.0f} µs per event"
