import { useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { Graph } from "../components/Graph";
import { REPO } from "../components/Shell";
import { Code, Eyebrow, Tag, ToneIcon } from "../components/ui";
import { api, useApi } from "../lib/api";
import { int, short } from "../lib/format";
import { title, tone, TONE_WORD } from "../lib/model";
import type { Control, Run, RunDetail, Stats } from "../lib/types";

const DOC = (p: string) => `${REPO}/blob/main/${p}`;
// Measured with scripts/bench.py on the build machine, 13 Dec 2026 (median of 5 rounds of 5,000 events).
const BENCH = { memory: 50, sqlite: 180 };

function useFeatured(): RunDetail | null {
  const [d, set] = useState<RunDetail | null>(null);
  useEffect(() => {
    api<Run[]>("/v1/runs?limit=120")
      .then((runs) => runs.find((r) => r.labels.scenario === "changed-bank-details" && r.version === "1.4" && (r.approvals ?? 0) > 1 && r.outcome === "paid") ?? runs[0])
      .then((r) => (r ? api<RunDetail>(`/v1/runs/${r.run_id}`) : null))
      .then(set)
      .catch(() => set(null));
  }, []);
  return d;
}

export function Landing() {
  const stats = useApi<Stats>("/v1/stats");
  const controls = useApi<Control[]>("/v1/controls");
  const run = useFeatured();
  const s = stats.state === "ready" ? stats.data : null;
  useEffect(() => {
    document.title = "Blackbox: a flight recorder for AI agents";
  }, []);

  return (
    <>
      {/* Hero */}
      <section className="mx-auto grid max-w-[1216px] items-center gap-10 px-4 pt-12 pb-16 sm:px-8 lg:min-h-[calc(100dvh-4rem)] lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:pt-8">
        <div>
          <Eyebrow>Audit trail for AI agents</Eyebrow>
          <h1 className="mt-4 font-serif text-[2.75rem] leading-[1.05] font-semibold sm:text-[3.5rem]">A flight recorder for AI agents</h1>
          <p className="mt-5 max-w-[46ch] text-lg text-ink-2">
            For the agents your business runs: Blackbox writes down every step an agent takes, seals each step to the one before it, and lets anyone replay the run later. When someone
            asks why the agent did that, you show them.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link to="/demo" className="btn btn-primary">Watch an agent run</Link>
            <Link to="/docs" className="btn btn-ghost">Attach it to yours</Link>
          </div>
          <p className="mt-6 font-mono text-sm text-ink-2">
            {s ? `${int(s.totals.runs)} runs · ${int(s.totals.events)} sealed steps · 0 broken links` : "Loading the demo ledger"}
          </p>
        </div>
        <div className="min-w-0 overflow-hidden rounded-xl border border-rule-strong bg-sheet shadow-[0_1px_0_var(--rule)]">
          <div className="flex items-center justify-between gap-3 border-b border-rule px-4 py-3">
            <p className="min-w-0 truncate text-sm">
              <span className="font-medium">Supplier changed bank details</span>
              <span className="text-ink-2"> · {run ? run.run.run_id : "…"} · paid after approval</span>
            </p>
            <Tag tone="pass">seal intact</Tag>
          </div>
          <div className="sm:max-h-[520px] sm:overflow-y-auto" tabIndex={0} aria-label="A recorded run, drawn as a graph">
            {run ? (
              <>
                <div className="hidden sm:block"><Graph events={run.events} selected={null} onSelect={() => undefined} fit compact /></div>
                <ol className="ruled sm:hidden">
                  {run.events.slice(0, 8).map((e) => {
                    const t = tone(e);
                    return (
                      <li key={e.seq} className="flex items-center gap-3 px-4 py-2.5">
                        <span className="w-5 font-mono text-sm text-ink-2">{e.seq}</span>
                        <span className="min-w-0 flex-1">{title(e)}</span>
                        {TONE_WORD[t] && <Tag tone={t}><ToneIcon tone={t} size={12} />{TONE_WORD[t]}</Tag>}
                      </li>
                    );
                  })}
                  <li className="px-4 py-1"><Link className="link tap" to={`/runs/${run.run.run_id}`}>{run.events.length - 8} more steps in this run</Link></li>
                </ol>
              </>
            ) : (
              <div className="h-[520px] animate-pulse bg-well" />
            )}
          </div>
        </div>
      </section>

      {/* Problem */}
      <Band>
        <Eyebrow>Why it exists</Eyebrow>
        <h2 className="mt-3 max-w-[22ch] font-serif text-[2.25rem] leading-tight font-semibold ">A chat transcript is not an audit trail</h2>
        <p className="mt-4 max-w-[62ch] text-md text-ink-2">
          A transcript shows what the agent said. An auditor, a regulator or your own risk team asks five other questions. Each one has a place in the record.
        </p>
        <dl className="mt-10 grid gap-x-10 gap-y-6 md:grid-cols-2">
          {[
            ["Who asked the agent to do this?", "The request is the first step of every run: who asked, what they asked for, and when."],
            ["What did it look at?", "Every document and record it read, stored once by its fingerprint, with a preview on the step."],
            ["Which rules did it check?", "Each safety check is its own step with its result (passed, flagged or blocked) and the reason."],
            ["Did a person sign off?", "Approvals record who decided, what they were shown and how long they took."],
            ["Has anyone changed this since?", "Re-check the seal. Changing any step, even one digit, breaks it at exactly that step."],
          ].map(([q, a]) => (
            <div key={q} className="border-t border-rule pt-4">
              <dt className="font-serif text-xl font-semibold">{q}</dt>
              <dd className="mt-1.5 text-ink-2">{a}</dd>
            </div>
          ))}
        </dl>
      </Band>

      {/* Seal */}
      <Band tint>
        <div className="grid gap-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:items-center">
          <div>
            <Eyebrow>How the seal works</Eyebrow>
            <h2 className="mt-3 font-serif text-[2.25rem] leading-tight font-semibold">Each step carries the fingerprint of the one before it</h2>
            <p className="mt-4 text-md text-ink-2">
              A fingerprint (a SHA-256 hash) changes completely if one character changes. Because each step includes the previous fingerprint, you cannot
              edit, remove or reorder a step without breaking every link after it. Every 50 steps, and at the end, the chain's summary is signed.
            </p>
            <p className="mt-4 text-md text-ink-2">
              The database also refuses edits and deletes outright. The seal is what proves it, to someone who does not trust the database.
            </p>
            <Link to="/demo" className="btn btn-ghost mt-6">Try to tamper with a run</Link>
          </div>
          <ol className="min-w-0 space-y-2">
            {(run?.events.slice(-4) ?? []).map((e) => (
              <li key={e.seq} className="rounded-lg border border-rule bg-sheet p-4">
                <p className="flex items-baseline justify-between gap-3">
                  <span className="font-medium">{e.seq}. {title(e)}</span>
                  <span className="hash shrink-0 text-ink-2">{short(e.hash, 16)}</span>
                </p>
                <p className="mt-1 hash text-ink-2">points to {short(e.prev_hash, 16)}</p>
              </li>
            ))}
          </ol>
        </div>
      </Band>

      {/* Attach */}
      <Band>
        <Eyebrow>Attaching it</Eyebrow>
        <h2 className="mt-3 font-serif text-[2.25rem] leading-tight font-semibold">Three ways in. None of them touch the agent's prompt.</h2>
        <p className="mt-4 max-w-[64ch] text-md text-ink-2">
          The recorder watches; it does not take part. It adds no tokens to the model's context, makes no model calls, and costs about {BENCH.memory} µs a
          step in memory or {BENCH.sqlite} µs written to SQLite.
        </p>
        <div className="mt-10 grid gap-6 lg:grid-cols-3">
          <Way name="Decorator" when="You own the agent's code" code={`@bb.record("execute_tool")\ndef lookup_payee(id): ...\n\nwith bb.run("payments", "1.4"):\n    lookup_payee("P-100")`} />
          <Way name="OpenTelemetry" when="It already emits GenAI spans" code={`provider.add_span_processor(\n  SimpleSpanProcessor(\n    BlackboxSpanExporter(\n      Recorder("ledger.db"))))`} />
          <Way name="MCP proxy" when="You can't change the agent" code={`blackbox proxy --db ledger.db \\\n  -- npx -y @mcp/server-files /data`} />
        </div>
      </Band>

      {/* Story */}
      <Band tint>
        <div className="grid gap-10 lg:grid-cols-2 lg:items-center">
          <div>
            <Eyebrow>What the record is for</Eyebrow>
            <h2 className="mt-3 font-serif text-[2.25rem] leading-tight font-semibold">
              {s ? `It found ${s.oversight_gaps.length} payments that skipped a person` : "It finds the runs that skipped a person"}
            </h2>
            <p className="mt-4 text-md text-ink-2">
              The demo history has three releases of the payments agent. Version 1.3 paid suppliers whose bank details had just changed without asking anyone.
              Nobody noticed in the chat logs. One query over the ledger lists every case, and each evidence pack marks the human-oversight gap.
            </p>
            <div className="mt-6 flex flex-wrap gap-3">
              <Link className="btn btn-primary" to={`/query?q=${encodeURIComponent("FROM runs WHERE outcome = paid AND flags > 0 AND approvals = 0")}`}>Run the query</Link>
              <Link className="btn btn-ghost" to="/runs">See all 30 days</Link>
            </div>
          </div>
          <div className="min-w-0 rounded-lg border border-rule bg-sheet">
            <p className="border-b border-rule p-4 font-mono text-sm break-words">FROM runs WHERE outcome = paid AND flags &gt; 0 AND approvals = 0</p>
            <table className="w-full text-left text-[0.9375rem]">
              <thead className="text-sm text-ink-2"><tr className="border-b border-rule"><th className="px-4 py-2 font-medium">Run</th><th className="px-4 py-2 font-medium">Version</th><th className="px-4 py-2 font-medium">Approvals</th></tr></thead>
              <tbody>
                {(s?.oversight_gaps ?? []).slice(0, 6).map((g) => (
                  <tr key={g.run_id} className="border-b border-rule last:border-0">
                    <td className="px-4 py-2"><Link className="link font-mono text-sm" to={`/runs/${g.run_id}/evidence`}>{g.run_id}</Link></td>
                    <td className="px-4 py-2 font-mono text-sm">{g.version}</td>
                    <td className="px-4 py-2"><Tag tone="block">0, after a flag</Tag></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </Band>

      {/* Use cases */}
      <Band>
        <Eyebrow>Where it fits</Eyebrow>
        <h2 className="mt-3 font-serif text-[2.25rem] leading-tight font-semibold">Anywhere an agent acts and someone will later ask why</h2>
        <ul className="mt-10 grid gap-x-10 gap-y-6 md:grid-cols-2 lg:grid-cols-3">
          {[
            ["Payments and banking", "Money moved by an agent, with the checks, approvals and payee details behind each transfer."],
            ["Customer support", "Refunds, account changes and promises made to customers, not only the conversation."],
            ["Insurance claims", "Which documents a claim decision rested on, and where a person stepped in."],
            ["Hiring", "How a candidate was screened and scored, for fairness reviews."],
            ["Clinical notes", "What a scribe agent heard, wrote and changed before a clinician signed."],
            ["Government services", "Who was told what, under which rules, in which language."],
          ].map(([h, b]) => (
            <li key={h} className="border-t border-rule pt-4">
              <h3 className="font-serif text-xl font-semibold">{h}</h3>
              <p className="mt-1.5 text-ink-2">{b}</p>
            </li>
          ))}
        </ul>
      </Band>

      {/* Standards */}
      <Band tint>
        <Eyebrow>Audit standards</Eyebrow>
        <h2 className="mt-3 font-serif text-[2.25rem] leading-tight font-semibold">Mapped to the rules auditors work from</h2>
        <p className="mt-4 max-w-[64ch] text-md text-ink-2">
          Every evidence pack lists these controls and says, for that run, whether the record supports them. Event names follow the OpenTelemetry GenAI
          conventions, so the record lines up with the tracing you may already have.
        </p>
        <div className="mt-8 overflow-x-auto rounded-lg border border-rule bg-sheet">
          <table className="w-full text-left text-[0.9375rem]">
            <thead className="text-sm text-ink-2"><tr className="border-b border-rule"><th className="px-4 py-3 font-medium">Standard</th><th className="hidden px-4 py-3 font-medium md:table-cell">What it asks</th><th className="px-4 py-3 font-medium">Where the record answers</th></tr></thead>
            <tbody>
              {(controls.state === "ready" ? controls.data : []).map((c) => (
                <tr key={c.id} className="border-b border-rule align-top last:border-0">
                  <td className="px-4 py-3"><span className="font-medium">{c.framework}</span><span className="block text-sm text-ink-2">{c.ref}</span></td>
                  <td className="hidden px-4 py-3 md:table-cell">{c.title}</td>
                  <td className="px-4 py-3 text-ink-2">{c.evidence}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-4 text-sm text-ink-2">
          The EU AI Act's high-risk deadlines moved to December 2027 and August 2028 under the 2026 Digital Omnibus. The logging duty itself did not change.
        </p>
      </Band>

      {/* Why */}
      <Band>
        <Eyebrow>Why it's built this way</Eyebrow>
        <h2 className="mt-3 font-serif text-[2.25rem] leading-tight font-semibold">Small enough to leave switched on</h2>
        <dl className="mt-10 grid gap-x-10 gap-y-8 md:grid-cols-2">
          <Why h="No dependencies in the recorder" b="The core is about 880 lines of standard-library Python: hashlib, sqlite3, json. Signing, OpenTelemetry and the API are optional extras." link={DOC("src/blackbox/recorder.py")} />
          <Why h="No floats in a sealed step" b="Money is in whole units and time in milliseconds, so Python and a browser hash the same bytes. The demo re-checks the seal in your browser." link={DOC("src/blackbox/events.py")} />
          <Why h="The database says no" b="SQLite triggers refuse updates and deletes. Getting past them takes deliberate work, and the hash chain still shows which step was touched." link={DOC("tests/test_core.py")} />
          <Why h="Keeps working when the recorder can't" b="By default a recording failure never stops a payment; events are kept in memory. Strict mode does the opposite for workflows where an unrecorded action must not happen." link={DOC("src/blackbox/recorder.py")} />
          <Why h="Private details stay in the process" b="Keys, emails, card numbers and Emirates ID numbers are removed before anything is stored. Bank accounts keep their last four digits." link={DOC("src/blackbox/redact.py")} />
          <Why h="Queries can only read" b="The query language names its fields and passes every value as a parameter. It can read the ledger and nothing else." link={DOC("src/blackbox/query.py")} />
        </dl>
      </Band>

      {/* Limits */}
      <Band tint>
        <Eyebrow>Honest limits</Eyebrow>
        <h2 className="mt-3 font-serif text-[2.25rem] leading-tight font-semibold">What v1 does not claim</h2>
        <ul className="mt-8 grid gap-x-10 gap-y-4 text-md md:grid-cols-2">
          {[
            "It is not a certification. It gathers evidence mapped to controls; an auditor decides.",
            "Tamper-evident, not tamper-proof. Someone with full database access can delete a whole ledger. Anchoring checkpoints outside it is on the roadmap.",
            "The demo agent is simulated and seeded. It shows the recorder, not a real payments system, and its model costs are simulated tokens at an example rate.",
            "The demo signing key's seed is public in the source. It proves the mechanism, not who signed.",
            "It records what the agent did and saw, not the model's internal reasoning.",
            "One server, SQLite storage. Not load-tested beyond the demo.",
          ].map((t) => (
            <li key={t} className="border-t border-rule pt-3 text-ink-2">{t}</li>
          ))}
        </ul>
        <p className="mt-8 text-ink-2">
          Next: Postgres and object storage, external timestamping, retention locks, single sign-on, a TypeScript SDK and replaying a run against a new model
          version. See the <a className="link" href={DOC("docs/ROADMAP.md")}>roadmap</a>.
        </p>
      </Band>

      {/* Close */}
      <section className="border-t border-rule">
        <div className="mx-auto flex max-w-[1216px] flex-col items-start gap-6 px-4 py-20 sm:px-8 lg:flex-row lg:items-center lg:justify-between">
          <h2 className="max-w-[24ch] font-serif text-[2.25rem] leading-tight font-semibold">Run the agent, approve a payment, then try to change the record</h2>
          <div className="flex flex-wrap gap-3">
            <Link to="/demo" className="btn btn-primary">Open the live demo</Link>
            <a href={REPO} className="btn btn-ghost">Read the source</a>
          </div>
        </div>
      </section>
    </>
  );
}

function Band({ children, tint = false }: { children: ReactNode; tint?: boolean }) {
  return (
    <section className={`border-t border-rule ${tint ? "bg-well/60" : ""}`}>
      <div className="mx-auto max-w-[1216px] px-4 py-20 sm:px-8">{children}</div>
    </section>
  );
}

function Way({ name, when, code }: { name: string; when: string; code: string }) {
  return (
    <div className="min-w-0 rounded-lg border border-rule bg-sheet p-5 transition-transform hover:-translate-y-0.5">
      <h3 className="font-serif text-xl font-semibold">{name}</h3>
      <p className="mt-1 mb-4 text-ink-2">{when}</p>
      <Code>{code}</Code>
    </div>
  );
}

function Why({ h, b, link }: { h: string; b: string; link: string }) {
  return (
    <div className="border-t border-rule pt-4">
      <dt className="font-serif text-xl font-semibold">{h}</dt>
      <dd className="mt-1.5 text-ink-2">{b} <a className="link whitespace-nowrap" href={link}>See the code</a></dd>
    </div>
  );
}
