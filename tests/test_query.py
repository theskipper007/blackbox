import pytest

from blackbox.demo.history import build_history
from blackbox.query import QueryError, compile_query, run_query
from blackbox.store import Store


@pytest.fixture(scope="module")
def store(tmp_path_factory):
    db = tmp_path_factory.mktemp("q") / "d.db"
    build_history(db)
    return Store(db, read_only=True)


def test_oversight_gap_query_finds_only_the_buggy_version(store):
    r = run_query(store, 'FROM runs WHERE outcome = "paid" AND flags > 0 AND approvals = 0')
    assert r["count"] > 0
    assert {row[r["columns"].index("version")] for row in r["rows"]} == {"1.3"}


def test_group_by(store):
    r = run_query(store, "type = guardrail AND result = block GROUP BY policy")
    assert set(r["columns"]) == {"policy", "count", "cost"}
    assert {row[0] for row in r["rows"]} == {"duplicate_invoice", "hidden_instructions"}


def test_values_are_parameters_not_sql(store):
    sql, params, _ = compile_query('name = "x\' OR 1=1 --"')
    assert "OR 1=1" not in sql and params == ["x' OR 1=1 --"]
    assert run_query(store, 'name = "x\' OR 1=1 --"')["count"] == 0


@pytest.mark.parametrize("q", ["password = 1", "FROM users", "type = ", "type = x LIMIT -1", "seq ; DROP"])
def test_bad_queries_are_refused(q):
    with pytest.raises(QueryError):
        compile_query(q)


def test_in_not_and_contains(store):
    assert run_query(store, "FROM runs WHERE outcome IN (paid, held) AND NOT version = 1.3 LIMIT 5")["count"] == 5
    assert run_query(store, 'type = guardrail AND output ~ "sanctions" LIMIT 3')["count"] == 3
