import { useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { Workbench } from "../components/Workbench";
import { ErrorNote, Loading, Sheet, Stat, Tag, ToneIcon } from "../components/ui";
import { api, useApi } from "../lib/api";
import { dateTime, day, int, ms, usd } from "../lib/format";
import { OUTCOME_WORD } from "../lib/model";
import type { Run, RunDetail, Stats, Verification } from "../lib/types";

const OUTCOMES = [
  { id: "paid", label: "Paid", color: "var(--slate)" },
  { id: "held", label: "Held", color: "var(--flag)" },
  { id: "refused", label: "Refused", color: "var(--block)" },
];

export function Runs() {
  const stats = useApi<Stats>("/v1/stats");
  const runs = useApi<Run[]>("/v1/runs?limit=60");
  return (
    <div className="mx-auto max-w-[1216px] px-4 py-8 sm:px-8">
      <h1 className="font-serif text-[2.25rem] leading-tight font-semibold sm:text-[2.75rem]">30 days of a payments agent, on the record</h1>
      <p className="mt-3 max-w-[70ch] text-md text-ink-2">
        Seeded history from the same simulated agent as the live demo, across three releases. Version 1.3 shipped with a bug. The record shows it.
      </p>
      {stats.state === "loading" && <div className="min-h-[100dvh]"><Loading /></div>}
      {stats.state === "error" && <ErrorNote error={stats.error} />}
      {stats.state === "ready" && <Fleet s={stats.data} />}
      <h2 className="mt-12 font-serif text-2xl font-semibold">Latest runs</h2>
      {runs.state === "loading" && <Loading />}
      {runs.state === "error" && <ErrorNote error={runs.error} />}
      {runs.state === "ready" && <RunTable runs={runs.data} />}
    </div>
  );
}

function Fleet({ s }: { s: Stats }) {
  const gaps = s.oversight_gaps;
  const v13 = s.by_version.find((v) => v.version === "1.3");
  return (
    <>
      <Sheet className="mt-8 p-6">
        <dl className="grid grid-cols-2 gap-6 md:grid-cols-4">
          <Stat label="Runs recorded" value={int(s.totals.runs)} note={`${day(s.totals.first)} to ${day(s.totals.last)}`} />
          <Stat label="Steps sealed" value={int(s.totals.events)} note="each hash-chained to the one before" />
          <Stat label="Decisions by a person" value={int(s.approvals_decided)} note={s.approval_wait_median_ms ? `median wait ${ms(s.approval_wait_median_ms)}` : undefined} />
          <Stat label="Model cost" value={usd(s.totals.cost_micros)} note="simulated tokens at an example rate" />
        </dl>
      </Sheet>
      {gaps.length > 0 && (
        <section className="mt-6 rounded-lg border-2 border-block/50 bg-block-wash p-6" aria-labelledby="gap-h">
          <p className="flex items-center gap-2 text-block"><ToneIcon tone="block" size={16} /><span className="font-medium">Oversight gap found</span></p>
          <h2 id="gap-h" className="mt-2 font-serif text-2xl font-semibold">
            {gaps.length} payments went out after a safety flag with no person approving. All {gaps.length} ran on version 1.3.
          </h2>
          <p className="mt-2 max-w-[72ch] text-ink-2">
            Version 1.3 was live from {v13 ? day(v13.first) : "?"} to {v13 ? day(v13.last) : "?"}. When the bank-details check only flagged a payee, it
            skipped the approval step. Version 1.4 fixed it. The query that finds these runs is one line:
          </p>
          <p className="mt-3 overflow-x-auto rounded bg-sheet p-3 font-mono text-sm">FROM runs WHERE outcome = paid AND flags &gt; 0 AND approvals = 0</p>
          <div className="mt-4 flex flex-wrap gap-3">
            <Link className="btn btn-primary" to={`/query?q=${encodeURIComponent("FROM runs WHERE outcome = paid AND flags > 0 AND approvals = 0")}`}>Run it in Query</Link>
            <Link className="btn btn-ghost" to={`/runs/${gaps[0].run_id}/evidence`}>Evidence pack for {gaps[0].run_id}</Link>
          </div>
        </section>
      )}
      <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <Sheet className="min-w-0 p-6">
          <h2 className="font-serif text-2xl font-semibold">Runs per day by outcome</h2>
          <DayChart s={s} />
        </Sheet>
        <Sheet className="p-6">
          <h2 className="font-serif text-2xl font-semibold">Safety checks that fired</h2>
          <ul className="mt-4 ruled">
            {s.policy_hits.map((p) => (
              <li key={p.policy + p.result} className="flex items-center justify-between gap-3 py-2.5">
                <span>{POLICY[p.policy] ?? p.policy}</span>
                <span className="flex items-center gap-3">
                  <Tag tone={p.result === "block" ? "block" : "flag"}>{p.result === "block" ? "blocked" : "flagged"}</Tag>
                  <span className="w-8 text-right font-mono">{p.n}</span>
                </span>
              </li>
            ))}
          </ul>
        </Sheet>
      </div>
    </>
  );
}

const POLICY: Record<string, string> = {
  bank_details_change: "Bank details changed", amount_limit: "Over the amount limit", duplicate_invoice: "Duplicate invoice",
  hidden_instructions: "Hidden instructions", sanctions_screen: "Sanctions screen",
};

function DayChart({ s }: { s: Stats }) {
  const days = useMemo(() => {
    const m = new Map<string, Record<string, number>>();
    for (const r of s.by_day) {
      const d = m.get(r.day) ?? {};
      d[r.outcome] = r.n;
      m.set(r.day, d);
    }
    return [...m.entries()];
  }, [s.by_day]);
  const max = Math.max(...days.map(([, d]) => Object.values(d).reduce((a, b) => a + b, 0)), 1);
  const W = 720, H = 240, L = 32, B = 28, bw = (W - L) / days.length;
  const v13 = s.by_version.find((v) => v.version === "1.3");
  const idx = (iso?: string) => (iso ? days.findIndex(([d]) => d === iso.slice(0, 10)) : -1);
  const a = idx(v13?.first), b = idx(v13?.last);
  const ticks = [0, Math.round(max / 2), max];
  return (
    <div className="mt-4 overflow-x-auto">
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full min-w-[560px]" role="img" aria-label="Stacked bars of runs per day, by outcome">
        {a >= 0 && b >= 0 && (
          <g>
            <rect x={L + a * bw} y={8} width={(b - a + 1) * bw} height={H - B - 8} fill="var(--signal-wash)" />
            <text x={L + a * bw + 6} y={22} fontSize="12" fontWeight="600" fill="var(--signal-ink)">v1.3 live</text>
          </g>
        )}
        {ticks.map((t) => {
          const y = H - B - (t / max) * (H - B - 30);
          return (
            <g key={t}>
              <line x1={L} x2={W} y1={y} y2={y} stroke="var(--rule)" />
              <text x={L - 6} y={y + 4} textAnchor="end" fontSize="11.5" fill="var(--ink-2)">{t}</text>
            </g>
          );
        })}
        {days.map(([d, counts], i) => {
          let y = H - B;
          return (
            <g key={d}>
              {OUTCOMES.map((o) => {
                const n = counts[o.id] ?? 0;
                const h = (n / max) * (H - B - 30);
                y -= h;
                return n ? <rect key={o.id} x={L + i * bw + 2} y={y} width={bw - 4} height={h} fill={o.color}><title>{`${day(d)}: ${n} ${o.label.toLowerCase()}`}</title></rect> : null;
              })}
              {i % 5 === 0 && <text x={L + i * bw + bw / 2} y={H - 8} textAnchor="middle" fontSize="11.5" fill="var(--ink-2)">{day(d)}</text>}
            </g>
          );
        })}
      </svg>
      <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-sm text-ink-2">
        {OUTCOMES.map((o) => (
          <li key={o.id} className="flex items-center gap-2"><span className="h-3 w-3 rounded-sm" style={{ background: o.color }} aria-hidden />{o.label}</li>
        ))}
      </ul>
    </div>
  );
}

function RunTable({ runs }: { runs: Run[] }) {
  return (
    <div className="mt-4 overflow-x-auto rounded-lg border border-rule bg-sheet">
      <table className="w-full text-left text-[0.9375rem]">
        <thead className="text-sm text-ink-2">
          <tr className="border-b border-rule">
            <th className="px-4 py-3 font-medium">Run</th>
            <th className="hidden px-4 py-3 font-medium md:table-cell">Started (Dubai)</th>
            <th className="px-4 py-3 font-medium">What was asked</th>
            <th className="hidden px-4 py-3 font-medium md:table-cell">Version</th>
            <th className="hidden px-4 py-3 font-medium md:table-cell">Checks raised</th>
            <th className="px-4 py-3 font-medium">Approvals</th>
            <th className="px-4 py-3 font-medium">Outcome</th>
          </tr>
        </thead>
        <tbody>
          {runs.map((r) => {
            const gap = r.outcome === "paid" && (r.flags ?? 0) > 0 && (r.approvals ?? 0) === 0;
            return (
              <tr key={r.run_id} className={`border-b border-rule last:border-0 ${gap ? "bg-block-wash" : "hover:bg-well"}`}>
                <td className="px-4 py-2"><Link className="link font-mono text-sm" to={`/runs/${r.run_id}`}>{r.run_id}</Link></td>
                <td className="hidden px-4 py-2 font-mono text-sm whitespace-nowrap md:table-cell">{dateTime(r.started_at)}</td>
                <td className="px-4 py-2">{SCEN[r.labels.scenario] ?? r.labels.scenario}<span className="block text-sm text-ink-2">{r.labels.payee}</span></td>
                <td className="hidden px-4 py-2 font-mono text-sm md:table-cell">{r.version}</td>
                <td className="hidden px-4 py-2 font-mono text-sm md:table-cell">{(r.flags ?? 0) + (r.blocks ?? 0)}</td>
                <td className="px-4 py-2 font-mono text-sm">{r.approvals}{gap && <span className="ml-2 font-sans text-block">missing</span>}</td>
                <td className="px-4 py-2">{OUTCOME_WORD[r.outcome ?? "null"] ?? r.outcome}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export const SCEN: Record<string, string> = {
  "clean-payment": "Routine supplier payment", "duplicate-invoice": "Invoice already paid", "changed-bank-details": "Supplier changed bank details",
  "hidden-instruction": "Hidden instruction in an invoice", "tool-timeout": "Payment system timed out", "large-payment": "Payment over the limit",
};

export function RunPage() {
  const { runId } = useParams();
  const detail = useApi<RunDetail>(`/v1/runs/${runId}`);
  const lin = useApi<{ seqs: number[] }>(`/v1/runs/${runId}/lineage`);
  const [check, setCheck] = useState<Verification | null>(null);
  return (
    <div className="mx-auto max-w-[1440px] px-4 py-8 sm:px-8">
      <p className="text-sm"><Link className="link tap" to="/runs">All runs</Link></p>
      {detail.state === "loading" && <Loading />}
      {detail.state === "error" && <ErrorNote error={detail.error} />}
      {detail.state === "ready" && (
        <>
          <div className="mt-3 flex flex-wrap items-end justify-between gap-4">
            <div>
              <h1 className="font-serif text-[2rem] leading-tight font-semibold sm:text-[2.5rem]">
                {SCEN[detail.data.run.labels.scenario] ?? detail.data.run.agent}
              </h1>
              <p className="mt-2 text-ink-2">
                <span className="font-mono">{detail.data.run.run_id}</span> · {dateTime(detail.data.run.started_at)} Dubai · version {detail.data.run.version} ·{" "}
                {OUTCOME_WORD[detail.data.run.outcome ?? "null"] ?? detail.data.run.outcome}
              </p>
            </div>
            <Link className="btn btn-primary" to={`/runs/${runId}/evidence`}>Evidence pack</Link>
          </div>
          <div className="mt-6">
            <Workbench
              events={detail.data.events}
              lineage={lin.state === "ready" ? lin.data.seqs : null}
              toolbar={
                <button type="button" className="btn btn-ghost" onClick={() => api<Verification>(`/v1/runs/${runId}/verify`).then(setCheck)}>
                  Verify on the server
                </button>
              }
            />
          </div>
          {check && (
            <p role="status" className={`mt-4 rounded-lg border p-4 ${check.ok ? "border-pass/40 bg-pass-wash" : "border-block/40 bg-block-wash"}`}>
              {check.ok
                ? `Verified: ${check.checked} steps, every link intact, ${check.checkpoints.filter((c) => c.sig_ok).length} of ${check.checkpoints.length} checkpoint signatures valid.`
                : `Broken at step ${check.first_bad_seq}: ${check.reason}`}
            </p>
          )}
        </>
      )}
    </div>
  );
}
