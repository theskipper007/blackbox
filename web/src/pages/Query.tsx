import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ErrorNote } from "../components/ui";
import { api } from "../lib/api";
import type { QueryResult } from "../lib/types";

const SAVED = [
  { q: "FROM runs WHERE outcome = paid AND flags > 0 AND approvals = 0", what: "Payments that went out after a flag, with no person approving" },
  { q: "type = guardrail AND result IN (flag, block) GROUP BY policy", what: "Which safety rules fire most" },
  { q: "type = approval AND decision = rejected", what: "Every payment a person turned down" },
  { q: "FROM runs WHERE scenario = hidden-instruction", what: "Runs where an invoice tried to instruct the agent" },
  { q: "tool = make_payment AND amount > 100000 ORDER BY amount DESC", what: "The largest payments the agent made" },
  { q: "type = error GROUP BY name", what: "What failed, and how often" },
  { q: "FROM runs GROUP BY version", what: "Runs per agent version" },
];

const FIELDS = {
  events: "run seq ts day type name actor agent version scenario tool model policy result approver decision outcome amount currency payee latency tokens cost input output hash",
  runs: "run agent version started day ended status outcome scenario payee events approvals flags blocks errors tokens cost",
};

export function Query() {
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState(params.get("q") ?? SAVED[0].q);
  const [res, setRes] = useState<QueryResult | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const run = async (text = q) => {
    setBusy(true);
    setErr(null);
    try {
      setRes(await api<QueryResult>("/v1/query", { method: "POST", body: JSON.stringify({ q: text }) }));
      setParams({ q: text }, { replace: true });
    } catch (e) {
      setErr((e as Error).message);
      setRes(null);
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => {
    run(q);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const runCol = res?.columns.indexOf("run") ?? -1;
  return (
    <div className="mx-auto max-w-[1216px] px-4 py-8 sm:px-8">
      <h1 className="font-serif text-[2.25rem] leading-tight font-semibold sm:text-[2.75rem]">Ask the ledger a question</h1>
      <p className="mt-3 max-w-[70ch] text-md text-ink-2">
        A small query language over every recorded step. It compiles to SQL with every value passed as a parameter, so it can read the ledger
        and nothing else.
      </p>
      <div className="mt-8 grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              run();
            }}
          >
            <label htmlFor="q" className="text-sm font-medium text-ink-2">Query</label>
            <textarea
              id="q"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                  e.preventDefault();
                  run();
                }
              }}
              rows={3}
              spellCheck={false}
              className="mt-2 block w-full resize-y rounded-md border border-rule-strong bg-sheet p-3 font-mono text-[0.9375rem] focus:border-ink"
            />
            <div className="mt-3 flex flex-wrap items-center gap-3">
              <button className="btn btn-primary" type="submit" disabled={busy}>Run query</button>
              <span className="text-sm text-ink-2">Ctrl or Cmd + Enter</span>
            </div>
          </form>
          {err && <ErrorNote error={err} />}
          {res && (
            <div className="mt-6">
              <p className="text-ink-2" aria-live="polite">{res.count} row{res.count === 1 ? "" : "s"}{res.limit_hit ? " (limit reached)" : ""}</p>
              <div className="mt-2 max-h-[60dvh] overflow-auto rounded-lg border border-rule bg-sheet">
                <table className="w-full text-left text-[0.9375rem]">
                  <thead className="sticky top-0 bg-sheet text-sm text-ink-2">
                    <tr className="border-b border-rule">{res.columns.map((c) => <th key={c} className="px-3 py-2 font-medium whitespace-nowrap">{c}</th>)}</tr>
                  </thead>
                  <tbody>
                    {res.rows.map((r, i) => (
                      <tr key={i} className="border-b border-rule last:border-0 hover:bg-well">
                        {r.map((v, j) => (
                          <td key={j} className="px-3 py-2 font-mono text-sm whitespace-nowrap">
                            {j === runCol && typeof v === "string" ? <Link className="link" to={`/runs/${v}`}>{v}</Link> : v == null ? "" : String(v)}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <details className="mt-3">
                <summary className="inline-flex h-11 cursor-pointer items-center text-sm text-ink-2">Show the SQL it ran</summary>
                <pre className="overflow-x-auto rounded-md bg-well p-3 font-mono text-[0.8125rem] whitespace-pre-wrap">{res.sql}{"\n\n"}params: {JSON.stringify(res.params)}</pre>
              </details>
            </div>
          )}
        </div>
        <aside className="min-w-0">
          <h2 className="font-serif text-xl font-semibold">Saved questions</h2>
          <ul className="mt-3 ruled">
            {SAVED.map((s) => (
              <li key={s.q}>
                <button
                  type="button"
                  className="block w-full py-3 text-left hover:text-signal-ink"
                  onClick={() => {
                    setQ(s.q);
                    run(s.q);
                  }}
                >
                  <span className="block">{s.what}</span>
                  <span className="mt-1 block font-mono text-[0.8125rem] break-words text-ink-2">{s.q}</span>
                </button>
              </li>
            ))}
          </ul>
          <h2 className="mt-8 font-serif text-xl font-semibold">Grammar</h2>
          <pre className="mt-3 rounded-md bg-well p-3 font-mono text-[0.8125rem] leading-relaxed whitespace-pre-wrap">
            {`[FROM events | runs] [WHERE]
  field op value  (op: = != > >= < <= ~)
  field IN (a, b)   field IS [NOT] NULL
  AND  OR  NOT  ( )
[GROUP BY field] [ORDER BY field [DESC]]
[LIMIT n]  (max 500)`}
          </pre>
          <p className="mt-3 text-sm text-ink-2"><span className="font-medium text-ink">events:</span> {FIELDS.events}</p>
          <p className="mt-2 text-sm text-ink-2"><span className="font-medium text-ink">runs:</span> {FIELDS.runs}</p>
        </aside>
      </div>
    </div>
  );
}
