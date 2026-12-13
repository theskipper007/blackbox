import { useEffect, useMemo, useState, type ReactNode } from "react";
import { api } from "../lib/api";
import { short, time, ms, usd } from "../lib/format";
import { title, tone, TYPE_LABEL, TONE_WORD } from "../lib/model";
import type { LedgerEvent } from "../lib/types";
import { Graph } from "./Graph";
import { Timeline } from "./Timeline";
import { Tag, ToneIcon } from "./ui";

export type View = "graph" | "timeline" | "ledger";
const VIEWS: { id: View; label: string }[] = [
  { id: "graph", label: "Graph" },
  { id: "timeline", label: "Timeline" },
  { id: "ledger", label: "Ledger" },
];

type Props = {
  events: LedgerEvent[];
  blobs?: Record<string, string>;
  active?: number | null;
  follow?: boolean;
  broken?: Set<number>;
  toolbar?: ReactNode;
  lineage?: number[] | null;
};

/** One run, three ways to look at it, and an inspector for the selected step. */
export function Workbench({ events, blobs, active = null, follow = false, broken, toolbar, lineage = null }: Props) {
  const [view, setView] = useState<View>(() => (matchMedia("(max-width: 767px)").matches ? "ledger" : "graph"));
  const [selected, setSelected] = useState<number | null>(null);
  const [showLineage, setShowLineage] = useState(false);
  const shown = selected ?? active ?? events[events.length - 1]?.seq ?? null;
  const ev = events.find((e) => e.seq === shown) ?? null;
  const highlight = useMemo(() => (showLineage && lineage ? new Set(lineage) : null), [showLineage, lineage]);

  useEffect(() => {
    if (selected != null && !events.some((e) => e.seq === selected)) setSelected(null);
  }, [events, selected]);

  return (
    <div className="grid min-w-0 gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
      <div className="min-w-0 rounded-lg border border-rule bg-sheet">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-rule px-3 py-2">
          <div role="tablist" aria-label="View" className="flex">
            {VIEWS.map((v) => (
              <button
                key={v.id}
                role="tab"
                type="button"
                aria-selected={view === v.id}
                onClick={() => setView(v.id)}
                className={`h-11 border-b-2 px-3 text-[0.9375rem] font-medium transition-colors ${
                  view === v.id ? "border-signal text-ink" : "border-transparent text-ink-2 hover:text-ink"
                }`}
              >
                {v.label}
              </button>
            ))}
          </div>
          {lineage && view === "graph" && (
            <label className="flex h-11 cursor-pointer items-center gap-2 text-[0.9375rem] text-ink-2">
              <input type="checkbox" checked={showLineage} onChange={(e) => setShowLineage(e.target.checked)} className="h-4 w-4 accent-[var(--signal)]" />
              Show only what led to the outcome
            </label>
          )}
          <div className="ml-auto flex flex-wrap gap-2">{toolbar}</div>
        </div>
        <div className="min-w-0">
          {events.length === 0 ? (
            <p className="p-8 text-ink-2">Pick a scenario and press Run. Each step appears here as the agent records it.</p>
          ) : view === "graph" ? (
            <Graph events={events} selected={shown} onSelect={setSelected} active={active} highlight={highlight} broken={broken} follow={follow} />
          ) : view === "timeline" ? (
            <Timeline events={events} selected={shown} onSelect={setSelected} />
          ) : (
            <LedgerTable events={events} selected={shown} onSelect={setSelected} broken={broken} />
          )}
        </div>
      </div>
      <Inspector ev={ev} blobs={blobs} broken={ev ? broken?.has(ev.seq) : false} />
    </div>
  );
}

export function LedgerTable({ events, selected, onSelect, broken }: { events: LedgerEvent[]; selected: number | null; onSelect: (s: number) => void; broken?: Set<number> }) {
  return (
    <div className="max-h-[min(72dvh,760px)] overflow-auto">
      <table className="w-full text-left text-[0.9375rem]">
        <caption className="sr-only">Every recorded event with its hash</caption>
        <thead className="sticky top-0 bg-sheet text-sm text-ink-2">
          <tr className="border-b border-rule">
            <th className="px-3 py-2 font-medium">#</th>
            <th className="hidden px-3 py-2 font-medium md:table-cell">Time (Dubai)</th>
            <th className="px-3 py-2 font-medium">Step</th>
            <th className="px-3 py-2 font-medium">Result</th>
            <th className="hidden px-3 py-2 font-medium md:table-cell">Hash</th>
            <th className="px-3 py-2 font-medium">Chain</th>
          </tr>
        </thead>
        <tbody>
          {events.map((e) => {
            const t = tone(e);
            const bad = broken?.has(e.seq);
            return (
              <tr
                key={e.seq}
                onClick={() => onSelect(e.seq)}
                className={`cursor-pointer border-b border-rule last:border-0 ${selected === e.seq ? "bg-signal-wash" : bad ? "bg-block-wash" : "hover:bg-well"}`}
              >
                <td className="px-3 py-2 font-mono text-sm text-ink-2">{e.seq}</td>
                <td className="hidden px-3 py-2 font-mono text-sm whitespace-nowrap md:table-cell">{time(e.ts)}</td>
                <td className="px-3 py-2">
                  <button type="button" className="text-left font-medium" onClick={() => onSelect(e.seq)}>{title(e)}</button>
                  <span className="block text-sm text-ink-2">{TYPE_LABEL[e.type]}</span>
                </td>
                <td className="px-3 py-2">{TONE_WORD[t] ? <Tag tone={t}><ToneIcon tone={t} size={12} />{TONE_WORD[t]}</Tag> : null}</td>
                <td className="hidden px-3 py-2 hash text-ink-2 md:table-cell">{short(e.hash, 12)}</td>
                <td className={`px-3 py-2 text-sm font-medium ${bad ? "text-block" : "text-pass"}`}>{broken ? (bad ? "broken" : "linked") : "not checked"}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

const HIDE = new Set(["latency_ms"]);

function Inspector({ ev, blobs, broken }: { ev: LedgerEvent | null; blobs?: Record<string, string>; broken?: boolean }) {
  const [full, setFull] = useState<Record<string, string>>({});
  useEffect(() => setFull({}), [ev?.run_id]);
  if (!ev) return <aside className="rounded-lg border border-rule bg-sheet p-5 text-ink-2">Select a step to see exactly what was recorded.</aside>;
  const t = tone(ev);
  const word = TONE_WORD[t];
  const load = (ref: string | null) => {
    if (!ref || full[ref]) return;
    if (blobs?.[ref]) return setFull((f) => ({ ...f, [ref]: blobs[ref] }));
    api<{ body: string }>(`/v1/blobs/${ref}`).then((b) => setFull((f) => ({ ...f, [ref]: b.body }))).catch(() => undefined);
  };
  const attrs = Object.entries(ev.attrs).filter(([k]) => !HIDE.has(k) && !k.startsWith("label_"));
  return (
    <aside className="min-w-0 rounded-lg border border-rule bg-sheet" aria-label="Selected step">
      <div className="border-b border-rule p-5">
        <p className="font-mono text-sm text-ink-2">Step {ev.seq} · {TYPE_LABEL[ev.type]}</p>
        <h3 className="mt-1 font-serif text-xl leading-snug font-semibold">{title(ev)}</h3>
        <div className="mt-3 flex flex-wrap gap-2">
          {word && <Tag tone={t}><ToneIcon tone={t} size={12} />{word}</Tag>}
          {broken && <Tag tone="block">chain broken here</Tag>}
          <Tag>{ev.actor}</Tag>
        </div>
      </div>
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 p-5 text-[0.9375rem]">
        <dt className="text-ink-2">Time</dt>
        <dd className="font-mono text-sm">{time(ev.ts)} Dubai</dd>
        {ev.attrs.latency_ms != null && (<><dt className="text-ink-2">Took</dt><dd>{ms(Number(ev.attrs.latency_ms))}</dd></>)}
        {attrs.map(([k, v]) => (
          <Row key={k} k={k} v={k === "cost_micros" ? usd(Number(v)) : typeof v === "number" ? v.toLocaleString("en-US") : String(v)} />
        ))}
      </dl>
      {[["What it was given", ev.input_preview, ev.input_ref], ["What came back", ev.output_preview, ev.output_ref]].map(([label, prev, ref]) =>
        prev ? (
          <div key={label as string} className="border-t border-rule p-5">
            <p className="text-sm font-medium text-ink-2">{label}</p>
            <p className="mt-1.5 font-mono text-[0.8125rem] leading-relaxed break-words whitespace-pre-wrap">{full[ref as string] ?? prev}</p>
            {ref && !full[ref as string] && (prev as string).length >= 200 && (
              <button type="button" onClick={() => load(ref as string)} className="link mt-2 inline-flex h-11 items-center text-sm">Show the full payload</button>
            )}
          </div>
        ) : null,
      )}
      <div className="border-t border-rule p-5">
        <p className="text-sm font-medium text-ink-2">Seal</p>
        <p className="mt-1.5 text-sm text-ink-2">This step's hash covers everything above plus the previous step's hash.</p>
        <p className="mt-2 hash break-all">{ev.hash}</p>
        <p className="mt-2 text-sm text-ink-2">Previous</p>
        <p className="hash break-all text-ink-2">{ev.prev_hash}</p>
      </div>
    </aside>
  );
}

const KEY_LABEL: Record<string, string> = {
  model: "Model", tokens_in: "Tokens in", tokens_out: "Tokens out", cost_micros: "Cost", tool: "Tool", policy: "Rule", result: "Result",
  amount: "Amount", currency: "Currency", payee: "Payee", approver: "Approver", decision: "Decision", outcome: "Outcome", limit: "Limit",
  agent_version: "Agent version", source: "Source", doc_id: "Document", payment_id: "Payment", idempotency_key: "Idempotency key",
};
function Row({ k, v }: { k: string; v: string }) {
  return (
    <>
      <dt className="text-ink-2">{KEY_LABEL[k] ?? k}</dt>
      <dd className="min-w-0 break-words">{v}</dd>
    </>
  );
}
