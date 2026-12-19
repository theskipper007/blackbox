"""A small query language for the ledger, compiled to parameterised SQL.

    FROM runs WHERE outcome = "paid" AND flags > 0 AND approvals = 0
    type = guardrail AND result = block GROUP BY policy
    FROM events WHERE tool = "make_payment" ORDER BY amount DESC LIMIT 10

Only named fields can be used and every value is a bound parameter, so a query
can read the ledger but never change it or reach other tables.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Any

from .store import Store


class QueryError(ValueError):
    pass


def _attr(name: str) -> str:
    return f"json_extract(e.attrs, '$.{name}')"


EVENT_FIELDS: dict[str, str] = {
    "run": "e.run_id",
    "seq": "e.seq",
    "ts": "e.ts",
    "day": "substr(e.ts, 1, 10)",
    "type": "e.type",
    "name": "e.name",
    "actor": "e.actor",
    "agent": "r.agent",
    "version": "r.version",
    "scenario": "json_extract(r.labels, '$.scenario')",
    "hash": "e.hash",
    "tool": _attr("tool"),
    "model": _attr("model"),
    "policy": _attr("policy"),
    "result": _attr("result"),
    "approver": _attr("approver"),
    "decision": _attr("decision"),
    "outcome": _attr("outcome"),
    "amount": _attr("amount"),
    "currency": _attr("currency"),
    "payee": _attr("payee"),
    "latency": _attr("latency_ms"),
    "tokens": f"(coalesce({_attr('tokens_in')}, 0) + coalesce({_attr('tokens_out')}, 0))",
    "cost": f"(coalesce({_attr('cost_micros')}, 0) / 1000000.0)",
    "output": "e.output_preview",
    "input": "e.input_preview",
}
EVENT_DEFAULT = ["run", "seq", "ts", "type", "name", "actor", "version", "result", "amount"]

RUN_FIELDS: dict[str, str] = {
    "run": "r.run_id",
    "agent": "r.agent",
    "version": "r.version",
    "started": "r.started_at",
    "day": "substr(r.started_at, 1, 10)",
    "ended": "r.ended_at",
    "status": "r.status",
    "outcome": "r.outcome",
    "scenario": "json_extract(r.labels, '$.scenario')",
    "payee": "json_extract(r.labels, '$.payee')",
    "events": "r.events",
    "approvals": "r.approvals",
    "flags": "r.flags",
    "blocks": "r.blocks",
    "errors": "r.errors",
    "tokens": "r.tokens",
    "cost": "(r.cost_micros / 1000000.0)",
}
RUN_DEFAULT = ["run", "started", "version", "scenario", "outcome", "approvals", "flags", "blocks", "errors", "cost"]

TOKEN = re.compile(
    r"""\s*(?:(?P<num>-?\d+(?:\.\d+)?)|(?P<str>"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')|(?P<op>!=|>=|<=|=|>|<|~|\(|\)|,)|(?P<word>[A-Za-z_][A-Za-z0-9_.\-]*))"""
)
KEYWORDS = {
    "FROM",
    "WHERE",
    "AND",
    "OR",
    "NOT",
    "IS",
    "NULL",
    "IN",
    "GROUP",
    "BY",
    "ORDER",
    "ASC",
    "DESC",
    "LIMIT",
    "TRUE",
    "FALSE",
}
MAX_LIMIT = 500


@dataclass
class Tok:
    kind: str
    value: Any


def tokenize(src: str) -> list[Tok]:
    out: list[Tok] = []
    pos = 0
    src = src.strip()
    while pos < len(src):
        m = TOKEN.match(src, pos)
        if not m or m.end() == pos:
            raise QueryError(f"could not read the query at character {pos + 1}: {src[pos : pos + 12]!r}")
        pos = m.end()
        if m.group("num") is not None:
            n = m.group("num")
            out.append(Tok("val", float(n) if "." in n else int(n)))
        elif m.group("str") is not None:
            s = m.group("str")[1:-1]
            out.append(Tok("val", re.sub(r"\\(.)", r"\1", s)))
        elif m.group("op") is not None:
            out.append(Tok("op", m.group("op")))
        else:
            w = m.group("word")
            out.append(Tok("kw", w.upper()) if w.upper() in KEYWORDS else Tok("word", w))
    return out


class Parser:
    def __init__(self, toks: list[Tok], fields: dict[str, str]) -> None:
        self.t = toks
        self.i = 0
        self.fields = fields
        self.params: list[Any] = []

    def peek(self, kind: str | None = None, value: Any = None) -> bool:
        if self.i >= len(self.t):
            return False
        tok = self.t[self.i]
        return (kind is None or tok.kind == kind) and (value is None or tok.value == value)

    def take(self, kind: str | None = None, value: Any = None) -> Tok:
        if not self.peek(kind, value):
            got = self.t[self.i].value if self.i < len(self.t) else "the end of the query"
            want = value or kind
            raise QueryError(f"expected {want}, found {got}")
        self.i += 1
        return self.t[self.i - 1]

    def field(self) -> str:
        tok = self.take("word")
        name = tok.value.lower()
        if name not in self.fields:
            raise QueryError(f"unknown field {tok.value!r}. Fields: {', '.join(sorted(self.fields))}")
        return self.fields[name]

    def value(self) -> Any:
        if self.peek("val"):
            return self.take().value
        if self.peek("kw", "TRUE"):
            self.take()
            return 1
        if self.peek("kw", "FALSE"):
            self.take()
            return 0
        if self.peek("word"):
            return self.take().value  # bare word: guardrail, block, paid
        raise QueryError("expected a value")

    def expr(self) -> str:
        parts = [self.term()]
        while self.peek("kw", "OR"):
            self.take()
            parts.append(self.term())
        return parts[0] if len(parts) == 1 else "(" + " OR ".join(parts) + ")"

    def term(self) -> str:
        parts = [self.factor()]
        while self.peek("kw", "AND"):
            self.take()
            parts.append(self.factor())
        return parts[0] if len(parts) == 1 else "(" + " AND ".join(parts) + ")"

    def factor(self) -> str:
        if self.peek("kw", "NOT"):
            self.take()
            return f"NOT {self.factor()}"
        if self.peek("op", "("):
            self.take()
            inner = self.expr()
            self.take("op", ")")
            return f"({inner})"
        col = self.field()
        if self.peek("kw", "IS"):
            self.take()
            neg = self.peek("kw", "NOT")
            if neg:
                self.take()
            self.take("kw", "NULL")
            return f"{col} IS {'NOT ' if neg else ''}NULL"
        if self.peek("kw", "IN"):
            self.take()
            self.take("op", "(")
            vals = [self.value()]
            while self.peek("op", ","):
                self.take()
                vals.append(self.value())
            self.take("op", ")")
            self.params.extend(vals)
            return f"{col} IN ({','.join('?' * len(vals))})"
        op = self.take("op").value
        if op not in ("=", "!=", ">", ">=", "<", "<="):
            if op != "~":
                raise QueryError(f"unexpected {op!r}")
            self.params.append(f"%{self.value()}%")
            return f"{col} LIKE ?"
        self.params.append(self.value())
        return f"{col} {op} ?"


def compile_query(src: str) -> tuple[str, list[Any], list[str]]:
    toks = tokenize(src)
    table = "events"
    if toks and toks[0].kind == "kw" and toks[0].value == "FROM":
        if len(toks) < 2 or toks[1].value not in ("events", "runs"):
            raise QueryError("FROM must be followed by events or runs")
        table = toks[1].value
        toks = toks[2:]
    fields = EVENT_FIELDS if table == "events" else RUN_FIELDS
    p = Parser(toks, fields)
    if p.peek("kw", "WHERE"):
        p.take()
    where = None
    if p.i < len(p.t) and not (p.peek("kw", "GROUP") or p.peek("kw", "ORDER") or p.peek("kw", "LIMIT")):
        where = p.expr()
    group = order = None
    desc = False
    limit = 100
    if p.peek("kw", "GROUP"):
        p.take()
        p.take("kw", "BY")
        gname = p.take("word").value.lower()
        if gname not in fields:
            raise QueryError(f"unknown field {gname!r}")
        group = gname
    if p.peek("kw", "ORDER"):
        p.take()
        p.take("kw", "BY")
        oname = p.take("word").value.lower()
        if oname not in fields and oname != "count":
            raise QueryError(f"unknown field {oname!r}")
        order = oname
        if p.peek("kw", "DESC"):
            p.take()
            desc = True
        elif p.peek("kw", "ASC"):
            p.take()
    if p.peek("kw", "LIMIT"):
        p.take()
        n = p.take("val").value
        if not isinstance(n, int) or n < 1:
            raise QueryError("LIMIT needs a whole number")
        limit = min(n, MAX_LIMIT)
    if p.i < len(p.t):
        raise QueryError(f"unexpected {p.t[p.i].value!r}")

    src_sql = "events e JOIN runs r ON r.run_id = e.run_id" if table == "events" else "runs r"
    if group:
        cols = [group, "count"]
        cost = fields["cost"]
        select = f'{fields[group]} AS "{group}", COUNT(*) AS "count", ROUND(SUM({cost}), 4) AS "cost"'
        cols.append("cost")
        sql = f"SELECT {select} FROM {src_sql}"  # nosec B608
        if where:
            sql += f" WHERE {where}"
        sql += f" GROUP BY {fields[group]}"
        order_sql = f'"{order}"' if order == "count" else (fields[order] if order else '"count"')
        sql += f" ORDER BY {order_sql} {'DESC' if desc or not order else 'ASC'}"
    else:
        cols = EVENT_DEFAULT if table == "events" else RUN_DEFAULT
        select = ", ".join(f'{fields[c]} AS "{c}"' for c in cols)
        sql = f"SELECT {select} FROM {src_sql}"  # nosec B608
        if where:
            sql += f" WHERE {where}"
        if order and order != "count":
            sql += f" ORDER BY {fields[order]} {'DESC' if desc else 'ASC'}"
        else:
            sql += " ORDER BY " + ("r.started_at DESC, e.seq" if table == "events" else "r.started_at DESC")
    sql += f" LIMIT {limit}"
    return sql, p.params, cols


def run_query(store: Store, src: str) -> dict[str, Any]:
    sql, params, cols = compile_query(src)
    rows = store.sql(sql, params)
    return {
        "columns": cols,
        "rows": [[r[c] for c in cols] for r in rows],
        "sql": sql,
        "params": params,
        "count": len(rows),
        "limit_hit": len(rows) >= MAX_LIMIT,
    }


def lineage(events: list[dict[str, Any]], seq: int | None = None) -> list[int]:
    """Every event that fed the given one (default: the final decision), by parent and `uses` links."""
    by_seq = {e["seq"]: e for e in events}
    if seq is None:
        decisions = [e["seq"] for e in events if e["type"] == "decision"]
        if not decisions:
            return []
        seq = decisions[-1]
    seen: set[int] = set()
    stack = [seq]
    while stack:
        s = stack.pop()
        if s in seen or s not in by_seq:
            continue
        seen.add(s)
        e = by_seq[s]
        if e["parent"] is not None:
            stack.append(e["parent"])
        stack.extend(e["uses"])
    return sorted(seen)
