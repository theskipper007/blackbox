import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Workbench } from "../components/Workbench";
import { ToneIcon, ErrorNote, Loading } from "../components/ui";
import { api, useApi } from "../lib/api";
import { aed, usd } from "../lib/format";
import { OUTCOME_WORD, title } from "../lib/model";
import type { LedgerEvent, RunDetail, Scenario } from "../lib/types";
import { verifyInBrowser, type BrowserCheck } from "../lib/verify";

type Phase = "idle" | "starting" | "playing" | "waiting" | "deciding" | "done";
const STEP_MS = 420;

function lineageOf(events: LedgerEvent[]): number[] {
  const by = new Map(events.map((e) => [e.seq, e]));
  const d = [...events].reverse().find((e) => e.type === "decision");
  if (!d) return [];
  const seen = new Set<number>();
  const stack = [d.seq];
  while (stack.length) {
    const s = stack.pop()!;
    if (seen.has(s) || !by.has(s)) continue;
    seen.add(s);
    const e = by.get(s)!;
    if (e.parent != null) stack.push(e.parent);
    stack.push(...e.uses);
  }
  return [...seen].sort((a, b) => a - b);
}

export function Demo() {
  const scenarios = useApi<Scenario[]>("/v1/scenarios");
  const [pick, setPick] = useState("changed-bank-details");
  const [phase, setPhase] = useState<Phase>("idle");
  const [run, setRun] = useState<RunDetail | null>(null);
  const [shown, setShown] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [check, setCheck] = useState<BrowserCheck | null>(null);
  const [tampered, setTampered] = useState<LedgerEvent[] | null>(null);
  const timer = useRef<number | null>(null);
  const reduce = useMemo(() => matchMedia("(prefers-reduced-motion: reduce)").matches, []);

  useEffect(() => () => void (timer.current && clearInterval(timer.current)), []);

  const play = (data: RunDetail, from: number) => {
    setRun(data);
    setCheck(null);
    setTampered(null);
    if (timer.current) clearInterval(timer.current);
    const total = data.events.length;
    const finish = () => setPhase(data.run.status === "awaiting_approval" ? "waiting" : "done");
    if (reduce) {
      setShown(total);
      return finish();
    }
    setPhase("playing");
    let n = from;
    setShown(n);
    timer.current = window.setInterval(() => {
      n += 1;
      setShown(n);
      if (n >= total) {
        clearInterval(timer.current!);
        finish();
      }
    }, STEP_MS);
  };

  const start = async () => {
    setError(null);
    setPhase("starting");
    try {
      play(await api<RunDetail>("/v1/demo/run", { method: "POST", body: JSON.stringify({ scenario: pick }) }), 0);
    } catch (e) {
      setError((e as Error).message);
      setPhase("idle");
    }
  };

  const decide = async (human: "approved" | "rejected") => {
    if (!run) return;
    setPhase("deciding");
    try {
      const next = await api<RunDetail>("/v1/demo/run", {
        method: "POST",
        body: JSON.stringify({ scenario: pick, run_id: run.run.run_id, started_ms: run.run.started_ms, human }),
      });
      const same = run.events.every((e, i) => next.events[i]?.hash === e.hash);
      if (!same) throw new Error("the server's record did not match what you already saw");
      play(next, run.events.length);
    } catch (e) {
      setError((e as Error).message);
      setPhase("waiting");
    }
  };

  const events = run ? (tampered ?? run.events).slice(0, shown) : [];
  const finished = phase === "done" && run;
  const target = run?.events.find((e) => e.name === "make_payment" && e.type === "execute_tool") ?? run?.events.find((e) => e.type === "decision");

  const verify = async (evs: LedgerEvent[]) => {
    if (!run) return;
    setCheck(await verifyInBrowser(run.run.run_id, evs, run.checkpoints));
  };
  const tamper = async () => {
    if (!run || !target) return;
    const copy = run.events.map((e) => (e.seq === target.seq ? { ...e, attrs: { ...e.attrs, amount: Number(e.attrs.amount ?? 0) + 90_000 } } : e));
    setTampered(copy);
    await verify(copy);
  };
  const undo = async () => {
    setTampered(null);
    if (run) await verify(run.events);
  };

  const busy = phase === "starting" || phase === "playing" || phase === "deciding";
  const waitingEvent = phase === "waiting" ? run?.events[run.events.length - 1] : undefined;

  return (
    <div className="mx-auto max-w-[1440px] px-4 py-8 sm:px-8">
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-end">
        <div>
          <h1 className="font-serif text-[2.25rem] leading-tight font-semibold sm:text-[2.75rem]">Watch a payments agent leave its record</h1>
          <p className="mt-3 max-w-[68ch] text-md text-ink-2">
            The agent below is simulated, so it needs no API key, but the recorder is real: every step you see is written, hashed and chained by
            Blackbox as it happens. When a rule needs a person, you are that person.
          </p>
        </div>
      </div>

      {scenarios.state === "loading" && <div className="min-h-[100dvh] lg:min-h-[316px]"><Loading label="Loading scenarios" /></div>}
      {scenarios.state === "error" && <ErrorNote error={scenarios.error} />}
      {scenarios.state === "ready" && (
        <fieldset className="mt-8" disabled={busy}>
          <legend className="text-sm font-medium text-ink-2">1. Pick what the customer asks for</legend>
          <div className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
            {scenarios.data.map((s) => (
              <label
                key={s.id}
                className={`flex cursor-pointer gap-3 rounded-lg border p-4 transition-[border-color,background-color] ${
                  pick === s.id ? "border-ink bg-sheet" : "border-rule bg-sheet/60 hover:border-rule-strong"
                }`}
              >
                <input type="radio" name="scenario" value={s.id} checked={pick === s.id} onChange={() => setPick(s.id)} className="mt-1 h-4 w-4 accent-[var(--signal)]" />
                <span className="min-w-0">
                  <span className="block font-medium">{s.title}</span>
                  <span className="mt-0.5 block text-[0.9375rem] text-ink-2">{s.summary}</span>
                  <span className="mt-1.5 block font-mono text-sm text-ink-2">{aed(s.amount)}{s.needs_approval ? " · needs you" : ""}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
      )}

      <div className="mt-6 flex flex-wrap items-center gap-3">
        <span className="text-sm font-medium text-ink-2">2.</span>
        <button type="button" className="btn btn-primary" onClick={start} disabled={busy || scenarios.state !== "ready"}>
          {phase === "idle" ? "Run the agent" : busy ? "Running" : "Run it again"}
        </button>
        {run && (
          <p className="text-[0.9375rem] text-ink-2" aria-live="polite">
            Run <span className="font-mono">{run.run.run_id}</span> · {Math.min(shown, run.events.length)} of {run.events.length} steps recorded
            {finished && run.run.outcome ? ` · ${OUTCOME_WORD[run.run.outcome] ?? run.run.outcome}` : ""}
          </p>
        )}
      </div>
      {error && <ErrorNote error={error} />}

      {waitingEvent && (
        <div role="region" aria-label="Approval needed" className="mt-6 rounded-lg border-2 border-signal bg-signal-wash p-5">
          <p className="font-serif text-xl font-semibold">The agent is waiting for you</p>
          <p className="mt-1 text-ink-2">{waitingEvent.input_preview ? describeApproval(waitingEvent) : title(waitingEvent)}</p>
          <div className="mt-4 flex flex-wrap gap-3">
            <button type="button" className="btn btn-primary" onClick={() => decide("approved")}>Approve the payment</button>
            <button type="button" className="btn btn-ghost" onClick={() => decide("rejected")}>Reject and hold it</button>
          </div>
          <p className="mt-3 text-sm text-ink-2">Your decision is recorded as its own step, with what you were shown, and sealed into the chain.</p>
        </div>
      )}

      <div className="mt-6">
        <Workbench
          events={events}
          blobs={run?.blobs}
          active={busy || phase === "waiting" ? events[events.length - 1]?.seq ?? null : null}
          follow={busy}
          broken={check?.bad}
          lineage={finished ? lineageOf(run.events) : null}
          toolbar={
            finished ? (
              <>
                <button type="button" className="btn btn-ghost" onClick={() => verify(tampered ?? run.events)}>Check the seal</button>
                {tampered ? (
                  <button type="button" className="btn btn-ghost" onClick={undo}>Undo the change</button>
                ) : (
                  <button type="button" className="btn btn-ghost" onClick={tamper}>Tamper with a step</button>
                )}
              </>
            ) : null
          }
        />
      </div>

      {finished && check && (
        <div role="status" className={`mt-4 rounded-lg border p-5 ${check.ok ? "border-pass/40 bg-pass-wash" : "border-block/40 bg-block-wash"}`}>
          <p className="flex items-center gap-2 font-medium">
            <span className={check.ok ? "text-pass" : "text-block"}><ToneIcon tone={check.ok ? "pass" : "block"} size={16} /></span>
            {check.ok
              ? `Seal intact: all ${check.checked} steps re-hashed in your browser and every link matches.`
              : `Seal broken at step ${check.first_bad_seq}: ${check.reason}.`}
          </p>
          <p className="mt-1.5 text-ink-2">
            {tampered && target
              ? `We added AED 90,000 to the amount in step ${target.seq} without touching anything else. Re-hashing finds it at once, and every step after it is now untrusted.`
              : `Checked with SHA-256 in this page. ${check.checkpoints.length} signed checkpoint${check.checkpoints.length === 1 ? " also matches" : "s also match"} the chain's Merkle root.`}
          </p>
        </div>
      )}

      {finished && (
        <div className="mt-6 grid gap-4 sm:grid-cols-3">
          <Fact label="Outcome" value={OUTCOME_WORD[run.run.outcome ?? "null"] ?? String(run.run.outcome)} />
          <Fact label="Model cost (simulated tokens)" value={usd(run.run.cost_micros ?? 0)} />
          <Fact label="Safety checks" value={`${run.events.filter((e) => e.type === "guardrail").length} run, ${(run.run.flags ?? 0) + (run.run.blocks ?? 0)} raised`} />
        </div>
      )}

      <p className="mt-8 max-w-[72ch] text-ink-2">
        Every run here uses the same recorder you would attach to your own agent. To see 30 days of runs from three versions of this agent, open{" "}
        <Link className="link" to="/runs">Runs</Link>, or ask the ledger a question in <Link className="link" to="/query">Query</Link>.
      </p>
    </div>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-rule bg-sheet p-4">
      <p className="text-sm text-ink-2">{label}</p>
      <p className="mt-1 font-serif text-2xl font-semibold">{value}</p>
    </div>
  );
}

function describeApproval(e: LedgerEvent): string {
  try {
    const s = JSON.parse(e.input_preview ?? "{}");
    return `Pay ${aed(Number(s.amount))} to ${s.payee} (account ${s.iban})? Reason it needs a person: ${s.reason}.`;
  } catch {
    return title(e);
  }
}
